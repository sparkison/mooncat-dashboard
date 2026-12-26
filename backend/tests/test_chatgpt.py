import base64
import hashlib
import json
import stat
import time
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from app import chatgpt as gpt
from app.chatgpt import ChatGPT, ChatGPTError
from app.db import Database
from app.ideas import Ideas, check, describe
from cryptography.hazmat.primitives.asymmetric import rsa

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class OpenAI:
    """Stands in for OpenAI, and is as strict as its documentation."""

    def __init__(self):
        self.asked: dict = {}
        self.refresh = 0
        self.scope = gpt.SCOPES
        self.key = KEY
        self.sub = "user-1"
        self.reply = httpx.Response(200)
        self.bodies: list[dict] = []
        self.revoked: list[str] = []
        self.refresh_error: httpx.Response | None = None

    def browser(self, url: str, **changes) -> str:
        """Signs in, and returns the address the browser lands on."""
        self.asked = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
        answer = {"code": "the-code", "state": self.asked["state"], "client_id": "oaiapp_1", **changes}
        return f"{self.asked['redirect_uri']}?{httpx.QueryParams({k: v for k, v in answer.items() if v})}"

    def __call__(self, req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        if url == gpt.JWKS:
            jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key()))
            return httpx.Response(200, json={"keys": [{**jwk, "kid": "k1", "use": "sig", "alg": "RS256"}]})
        if url == gpt.REVOKE:
            self.revoked.append(parse_qs(req.content.decode())["token"][0])
            return httpx.Response(200)
        if url == gpt.TOKEN:
            return self.token({k: v[0] for k, v in parse_qs(req.content.decode()).items()})
        assert req.headers["authorization"] == f"Bearer access-{self.refresh}"
        if url == f"{gpt.API}/models":
            listed = [("hidden", "hide"), ("best", "list"), ("small", "list")]
            return httpx.Response(200, json={"models": [{"slug": s, "visibility": v} for s, v in listed]})
        assert url == f"{gpt.API}/responses"
        self.bodies.append(json.loads(req.content))
        return self.reply

    def token(self, form: dict) -> httpx.Response:
        assert form["client_id"] == "oaiapp_1" and form["resource"] == gpt.API
        if form["grant_type"] == "refresh_token":
            if self.refresh_error:
                return self.refresh_error
            if form["refresh_token"] != f"refresh-{self.refresh}":
                return httpx.Response(400, json={"error": "refresh_token_reused"})
        else:
            challenge = base64.urlsafe_b64encode(hashlib.sha256(form["code_verifier"].encode()).digest())
            assert challenge.rstrip(b"=").decode() == self.asked["code_challenge"]
            assert form["redirect_uri"] == self.asked["redirect_uri"] and form["code"] == "the-code"
        self.refresh += 1
        claims = {"iss": gpt.ISSUER, "aud": "oaiapp_1", "sub": self.sub, "email": "a@example.com",
                  "exp": time.time() + 600, "nonce": self.asked["nonce"]}
        return httpx.Response(200, json={
            "access_token": f"access-{self.refresh}", "refresh_token": f"refresh-{self.refresh}",
            "id_token": jwt.encode(claims, self.key, "RS256", headers={"kid": "k1"}),
            "scope": self.scope, "expires_in": 3600,
        })


@pytest.fixture
def openai():
    return OpenAI()


@pytest.fixture
def chat(tmp_path, openai):
    return ChatGPT(tmp_path, httpx.MockTransport(openai))


@pytest.fixture
def connected(chat, openai):
    chat.finish(openai.browser(chat.start()))
    return chat


def stream(*events) -> httpx.Response:
    return httpx.Response(200, text="".join(f"event: x\ndata: {json.dumps(e)}\n\n" for e in events))


def test_sign_in(connected, openai, tmp_path):
    assert connected.connected and connected.email == "a@example.com"
    assert openai.asked["client_id"] == gpt.NEW_CLIENT and openai.asked["agent_name_hint"] == "Minecat"
    file = tmp_path / "chatgpt.json"
    assert stat.S_IMODE(file.stat().st_mode) == 0o600
    # after a restart, and when connecting again, the same registration is used
    again = ChatGPT(tmp_path, httpx.MockTransport(openai))
    assert again.connected
    host = openai.asked["ext_agent_host_id"]
    again.finish(openai.browser(again.start(), client_id=None))
    assert openai.asked["client_id"] == "oaiapp_1" and openai.asked["ext_agent_host_id"] == host
    openai.browser(again.start(other_account=True))
    assert openai.asked["client_id"] == gpt.NEW_CLIENT


@pytest.mark.parametrize(("changes", "message"), [
    ({"state": "wrong"}, "earlier attempt"),
    ({"state": None}, "right address"),
    ({"code": None, "error": "access_denied"}, "access_denied"),
    ({"client_id": None}, "registering"),
])
def test_wrong_addresses(chat, openai, changes, message):
    with pytest.raises(ChatGPTError, match=message):
        chat.finish(openai.browser(chat.start(), **changes))
    assert not chat.signed_in


def test_sign_in_must_be_genuine_current_and_allow_the_plan(chat, openai, monkeypatch):
    with pytest.raises(ChatGPTError, match="No sign-in"):
        chat.finish("http://127.0.0.1:18010/auth/callback?code=x&state=y")
    openai.key = OTHER_KEY
    with pytest.raises(ChatGPTError, match="verify"):
        chat.finish(openai.browser(chat.start()))
    openai.key = KEY
    address = openai.browser(chat.start())
    openai.asked["nonce"] = "from another sign-in"
    with pytest.raises(ChatGPTError, match="match this attempt"):
        chat.finish(address)
    spent = openai.refresh
    with pytest.raises(ChatGPTError, match="match this attempt"):
        chat.finish(address)  # says why again, without trying the spent code
    assert openai.refresh == spent
    openai.scope = "openid email offline_access"
    with pytest.raises(ChatGPTError, match="permission"):
        chat.finish(openai.browser(chat.start()))
    assert chat.signed_in and not chat.connected
    openai.scope = gpt.SCOPES
    address = openai.browser(chat.start())
    assert openai.asked["prompt"] == "consent"
    openai.sub = "user-2"
    with pytest.raises(ChatGPTError, match="different"):
        chat.finish(address)


def test_sign_in_survives_a_restart_and_lost_keys(chat, openai, tmp_path):
    address = openai.browser(chat.start())
    again = ChatGPT(tmp_path, httpx.MockTransport(openai))
    again._transport = httpx.MockTransport(lambda req: httpx.Response(503))
    with pytest.raises(ChatGPTError, match="keys"):
        again.finish(address)
    again._transport = httpx.MockTransport(openai)
    again.finish(address)
    assert again.connected and "pending" not in again._saved
    address = openai.browser(again.start())
    again._saved["pending"]["started"] -= gpt.SIGN_IN_TTL + 1
    with pytest.raises(ChatGPTError, match="30 minutes"):
        again.finish(address)


def test_refused_code_says_why(chat, openai, monkeypatch):
    monkeypatch.setattr(openai, "token", lambda form: httpx.Response(400, json={"error": "invalid_grant"}))
    address = openai.browser(chat.start())
    for _ in range(2):
        with pytest.raises(ChatGPTError, match="invalid_grant"):
            chat.finish(address)


def test_refused_first_sign_in_continues_with_the_issued_registration(chat, openai, tmp_path, monkeypatch):
    accept, refuse = openai.token, lambda form: httpx.Response(400, json={"error": "invalid_grant"})

    def refused(chat):
        with pytest.raises(ChatGPTError, match="invalid_grant"):
            chat.finish(openai.browser(chat.start()))

    monkeypatch.setattr(openai, "token", refuse)
    refused(chat)
    assert openai.asked["client_id"] == gpt.NEW_CLIENT
    chat = ChatGPT(tmp_path, httpx.MockTransport(openai))
    refused(chat)
    assert openai.asked["client_id"] == "oaiapp_1" and "agent_name_hint" not in openai.asked
    refused(chat)  # repeating it didn't help either, so this one was new again
    assert openai.asked["client_id"] == gpt.NEW_CLIENT

    openai.browser(chat.start())  # continues, but OpenAI's page refuses and never comes back
    assert openai.asked["client_id"] == "oaiapp_1"
    refused(chat)
    assert openai.asked["client_id"] == gpt.NEW_CLIENT

    monkeypatch.setattr(openai, "token", accept)
    chat.finish(openai.browser(chat.start(), client_id=None))
    assert openai.asked["client_id"] == "oaiapp_1"
    assert chat.connected and "unfinished" not in chat._saved


def test_renewal_and_disconnecting(connected, openai):
    connected.keep_fresh()
    assert openai.refresh == 1  # recent enough
    connected._saved["saved_at"] -= 8 * 86400
    connected.keep_fresh()
    assert openai.refresh == 2
    connected._saved["expires_at"] = 0
    openai.refresh_error = httpx.Response(503)
    with pytest.raises(ChatGPTError, match="few minutes"):
        connected._access_token()
    assert connected.connected  # a hiccup doesn't sign anyone out
    openai.refresh_error = None
    assert connected._access_token() == "access-3"
    assert connected.disconnect() and openai.revoked == ["refresh-3"] and not connected.signed_in
    assert set(connected._saved) == {"host_id", "client_id", "subject", "email"}


def test_ended_sign_in(connected, openai):
    connected._saved["expires_at"] = 0
    openai.refresh_error = httpx.Response(400, json={"error": "invalid_grant"})
    with pytest.raises(ChatGPTError, match="has ended"):
        connected._access_token()
    assert not connected.signed_in


def test_ask(connected, openai):
    openai.reply = stream(
        {"type": "response.output_text.delta", "delta": '{"a":'}, {"type": "response.output_text.delta", "delta": "1}"},
        {"type": "response.completed", "response": {}},
    )
    assert connected.ask("Be nice", "Hi", {"type": "object"}) == {"a": 1}
    body = openai.bodies[0]
    assert (body["model"], body["store"], body["stream"]) == ("best", False, True) and isinstance(body["input"], list)


@pytest.mark.parametrize(("reply", "message"), [
    (stream({"type": "response.failed", "response": {"error": {
        "code": "subscription_sharing_usage_limit_exceeded", "message": "x"}}}), "limit"),
    (httpx.Response(429, json={"error": {"code": "subscription_sharing_usage_limit_exceeded"}}), "limit"),
    (httpx.Response(503, json={"detail": "nope"}), "503"),
    (httpx.Response(401, text="?"), "sign-in"),
    (stream({"type": "response.output_text.delta", "delta": '{"a"'}), "too long"),
    (stream({"type": "response.output_text.delta", "delta": "sorry"}, {"type": "response.completed"}), "usable"),
])
def test_ask_errors(connected, openai, reply, message):
    openai.reply = reply
    with pytest.raises(ChatGPTError, match=message):
        connected.ask("", "", {})


def polish(i, **over):
    return {"id": i, "name": f"P{i}", "title": f"P{i}", "color": "#112233", "finishes": ["Creme"], "rating": 5,
            "kind": "polish", "available": True, "listed": True, "owned": False, "price": 18.0, "total": 13.37, **over}


OWNED = [polish(i) for i in range(1, 7)] + [polish(7, finishes=["Topper"]), polish(8, color=None)]
SHOP = [polish(i) for i in (20, 21, 22)]
SHOP += [polish(23, available=False), polish(24, owned=True), polish(25, kind="care")]
FIVE = [f"item:{i}" for i in range(1, 6)]


def test_question_has_what_is_needed_and_not_prices():
    text, owned, store = describe(OWNED, SHOP, "sparkly", [FIVE, ["item:99", *FIVE[:4]]])
    assert owned == {f"item:{i}" for i in range(1, 7)} and store == {"product:20", "product:21", "product:22"}
    assert "REQUEST: sparkly" in text and " ".join(FIVE) in text and "item:99" not in text
    assert "13.37" not in text and "18" not in text


def test_only_real_suggestions_are_kept():
    _, owned, store = describe(OWNED, SHOP, "", [])

    def hand(*polishes):
        return {"name": "N", "why": "W", "polishes": list(polishes)}

    answer = {
        "skittles": [
            hand(*FIVE), hand(*FIVE[:4]), hand(*FIVE[:4], "item:1"), hand(*FIVE[:4], "item:99"),
            hand(*FIVE[:4], "product:20"), hand(*FIVE[:2], "product:20", "product:21", "product:22"),
        ],
        "buy": [{"polish": p, "why": "W"} for p in ("product:20", "product:20", "product:23", "item:1")],
    }
    kept = check(answer, owned, store, buying=False)
    assert [s["polishes"] for s in kept["skittles"]] == [FIVE] and [b["polish"] for b in kept["buy"]] == ["product:20"]
    assert len(check(answer, owned, store, buying=True)["skittles"]) == 2
    with pytest.raises(ChatGPTError):
        check({"skittles": [], "buy": []}, owned, store, buying=False)


def test_answers_are_kept_and_errors_leave_the_last_one(tmp_path, connected, openai):
    ideas = Ideas(Database(tmp_path / "t.db"), connected)
    answer = {"skittles": [{"name": "N", "why": "W", "polishes": FIVE}], "buy": []}
    openai.reply = stream(
        {"type": "response.output_text.delta", "delta": json.dumps(answer)}, {"type": "response.completed"},
    )
    question = describe(OWNED, SHOP, "red", [])
    ideas.run(question, "red", False)
    assert ideas.latest()["request"] == "red" and ideas.latest()["skittles"] == answer["skittles"]
    openai.reply = httpx.Response(429, json={"error": {"code": "subscription_sharing_usage_limit_exceeded"}})
    ideas.run(question, "blue", False)
    assert ideas.error["limit"] and not ideas.running and ideas.latest()["request"] == "red"
