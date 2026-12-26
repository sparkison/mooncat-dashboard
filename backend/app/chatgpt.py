"""Uses a ChatGPT plan for ideas, through OpenAI's "Sign in with ChatGPT" for open-source apps:
https://developers.openai.com/siwc/token-sharing-open-source

OpenAI only returns the browser to 127.0.0.1, which on a server is the wrong machine. So nothing listens
there: the page fails to load, and its address, which holds a one-time code, is pasted into Settings.
"""
import base64
import hashlib
import json
import logging
import os
import secrets
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
import jwt

log = logging.getLogger("mooncat-dashboard")
ISSUER = "https://auth.openai.com"
AUTHORIZE = f"{ISSUER}/api/accounts/authorize"
TOKEN = f"{ISSUER}/api/accounts/oauth/token"
REVOKE = f"{ISSUER}/api/accounts/oauth/revoke"
JWKS = f"{ISSUER}/.well-known/jwks.json"
API = "https://api.openai.com/v1"
REDIRECT = "http://127.0.0.1:18010/auth/callback"
NEW_CLIENT = "dynamic_agent_client"
PLAN_SCOPE = "chatgpt.tokens.use.direct"
SCOPES = f"openid profile email offline_access resource.invoke {PLAN_SCOPE}"
SIGN_IN_TTL = 1800
KEEP_FRESH = 7 * 86400  # a sign-in unused for 30 days expires, so it's renewed weekly
MAX_SECONDS = 300
TOKENS = ("access_token", "refresh_token", "id_token")
SIGNED_OUT = {
    "invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired",
    "refresh_token_invalidated", "refresh_token_reused",
}
SIGN_IN_AGAIN = "The ChatGPT sign-in has ended. Connect it again in Settings."
MESSAGES = {
    "subscription_sharing_usage_limit_exceeded": "The ChatGPT plan, or Minecat's share of it, has reached its limit.",
    "subscription_sharing_user_not_eligible": "This ChatGPT account can't use its plan in other apps.",
    "subscription_sharing_usage_unavailable": "ChatGPT couldn't check the plan's usage. Try again in a few minutes.",
    "subscription_sharing_user_unavailable": "ChatGPT is having trouble with the account. Try again in a few minutes.",
}


class ChatGPTError(Exception):
    def __init__(self, message: str, code: str | None = None):
        super().__init__(message)
        self.code = code


class ChatGPT:
    def __init__(self, folder: Path, transport: httpx.BaseTransport | None = None):
        self._file = folder / "chatgpt.json"
        self._transport = transport
        self._lock = threading.RLock()  # a refresh token works once, so renewals must not overlap
        self._saved: dict = json.loads(self._file.read_text()) if self._file.is_file() else {}

    # --- the account -------------------------------------------------------------------
    @property
    def email(self) -> str | None:
        return self._saved.get("email")

    @property
    def signed_in(self) -> bool:
        return bool(self._saved.get("refresh_token"))

    @property
    def connected(self) -> bool:
        """Signed in, and allowed to use the plan. The second is a separate choice on ChatGPT's page."""
        return self.signed_in and PLAN_SCOPE in self._saved.get("scopes", [])

    def start(self, other_account: bool = False) -> str:
        """The address to open in a browser."""
        with self._lock:
            if "host_id" not in self._saved:
                self._save({"host_id": f"urn:uuid:{uuid.uuid4()}"})
            client_id = None if other_account else self._saved.get("client_id")
            unfinished = self._saved.get("unfinished") or {}
            # Continued once only: OpenAI's page may refuse it for good, without ever coming back here.
            tried = (self._saved.get("pending") or {}).get("client_id") == unfinished.get("client_id")
            if unfinished.get("other_account") == other_account and not tried:
                client_id = unfinished["client_id"]
            verifier = secrets.token_urlsafe(64)
            pending = {
                "state": secrets.token_urlsafe(32), "nonce": secrets.token_urlsafe(32), "verifier": verifier,
                "client_id": client_id, "started": time.time(), "other_account": other_account,
            }
            self._save({**self._saved, "pending": pending})  # survives a restart
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
            query = {
                "client_id": client_id or NEW_CLIENT, "ext_agent_host_id": self._saved["host_id"],
                "response_type": "code", "redirect_uri": REDIRECT, "scope": SCOPES, "resource": API,
                "state": pending["state"], "nonce": pending["nonce"],
                "code_challenge": challenge, "code_challenge_method": "S256",
            }
            if not client_id:
                query["agent_name_hint"] = "Minecat"
            elif client_id == self._saved.get("client_id"):
                query["login_hint"] = self._saved.get("email") or ""
                if self.signed_in and not self.connected:
                    query["prompt"] = "consent"  # signed in before without allowing plan use
            return f"{AUTHORIZE}?{urlencode({k: v for k, v in query.items() if v})}"

    def finish(self, address: str) -> None:
        """Takes the address the browser ended up on."""
        with self._lock:
            pending = self._saved.get("pending")
            if not pending:
                raise ChatGPTError("No sign-in is under way. Choose Continue with ChatGPT first.")
            answer = {k: v[0] for k, v in parse_qs(urlsplit(address.strip()).query).items()}
            if not answer.get("state"):
                raise ChatGPTError("That isn't the right address. It starts with http://127.0.0.1:18010/ and is long.")
            if not secrets.compare_digest(answer["state"].encode(), pending["state"].encode()):
                raise ChatGPTError("That address is from an earlier attempt. Use the newest page, or start again.")
            if pending.get("failed"):
                raise ChatGPTError(pending["failed"])  # the code is spent, so repeat why it didn't work
            if time.time() - pending["started"] > SIGN_IN_TTL:
                raise ChatGPTError("That sign-in is more than 30 minutes old. Start again.")
            keys = self._keys()  # before using the code, which only works once
            try:
                self._exchange(answer, pending, keys)
            except ChatGPTError as e:
                self._save({
                    **self._saved, "pending": {**pending, "failed": str(e)},
                    "unfinished": self._to_continue(answer, pending) if e.code == "invalid_grant" else None,
                })
                raise
        if not self.connected:
            raise ChatGPTError("Signed in, but without permission to use the ChatGPT plan. Connect again and allow it.")

    def _to_continue(self, answer: dict, pending: dict) -> dict | None:
        """OpenAI wants a refused first sign-in repeated with the registration it just issued, not a new one.
        If that was already a repeat, the next attempt starts from scratch."""
        if pending["client_id"]:
            return None
        return {"client_id": answer["client_id"], "other_account": pending.get("other_account", False)}

    def _exchange(self, answer: dict, pending: dict, keys: jwt.PyJWKSet) -> None:
        if "error" in answer or not answer.get("code"):
            raise ChatGPTError(f"ChatGPT didn't complete the sign-in ({answer.get('error', 'no code')}). Start again.")
        client_id = pending["client_id"] or answer.get("client_id")
        if not client_id or client_id == NEW_CLIENT or answer.get("client_id", client_id) != client_id:
            raise ChatGPTError("ChatGPT didn't finish registering Minecat. Start again.")
        tokens = self._token_request({
            "grant_type": "authorization_code", "client_id": client_id, "code": answer["code"],
            "code_verifier": pending["verifier"], "redirect_uri": REDIRECT, "resource": API,
        })
        if missing := [k for k in TOKENS if not isinstance(tokens.get(k), str)]:
            log.warning("ChatGPT sign-in: the answer had no %s", ", ".join(missing))
            raise ChatGPTError(f"OpenAI's answer was incomplete (no {', '.join(missing)}). Start again.")
        identity = self._verify(tokens["id_token"], client_id, pending["nonce"], keys)
        if client_id == self._saved.get("client_id") and identity["sub"] != self._saved.get("subject"):
            raise ChatGPTError("That's a different ChatGPT account. Choose “Use a different account” to switch.")
        self._store(tokens, client_id=client_id, subject=identity["sub"], email=identity.get("email"))

    def disconnect(self) -> bool:
        """Forgets the sign-in here either way; returns whether OpenAI confirmed ending it."""
        with self._lock:
            token = self._saved.get("refresh_token")
            confirmed = not token
            if token:
                try:
                    with self._client() as c:
                        res = c.post(REVOKE, data={
                            "token": token, "token_type_hint": "refresh_token", "client_id": self._saved["client_id"],
                        })
                    confirmed = res.status_code == 200
                except httpx.HTTPError:
                    pass
            self._sign_out()
            return confirmed

    def keep_fresh(self) -> None:
        if self.signed_in and time.time() - self._saved.get("saved_at", 0) > KEEP_FRESH:
            self._access_token(renew=True)

    # --- tokens ------------------------------------------------------------------------
    def _client(self, timeout: float = 30) -> httpx.Client:
        return httpx.Client(transport=self._transport, timeout=timeout)

    def _token_request(self, form: dict) -> dict:
        try:
            with self._client() as c:
                res = c.post(TOKEN, data=form, headers={"Accept": "application/json"})
        except httpx.HTTPError as e:
            raise ChatGPTError("Couldn't reach OpenAI. Try again in a moment.") from e
        if res.status_code == 200:
            return res.json()
        code, detail = _error(res.content)
        log.warning(
            "ChatGPT sign-in (%s): status %s, %s: %s (request %s)",
            form["grant_type"], res.status_code, code, detail, res.headers.get("x-request-id"),
        )
        if code == "invalid_grant":
            raise ChatGPTError(
                "OpenAI refused the sign-in (invalid_grant). Start again once. If it's refused again, check in "
                "ChatGPT's settings that the account has Plus or Pro, and use its personal workspace when signing in.",
                code,
            )
        raise ChatGPTError(f"OpenAI refused the sign-in ({code or res.status_code}). Start again.", code)

    def _keys(self) -> jwt.PyJWKSet:
        try:
            with self._client() as c:
                return jwt.PyJWKSet.from_dict(c.get(JWKS).raise_for_status().json())
        except (jwt.PyJWTError, httpx.HTTPError, ValueError) as e:
            log.warning("ChatGPT sign-in: couldn't load OpenAI's keys: %r", e)
            raise ChatGPTError("Couldn't load OpenAI's keys. Press Connect again in a moment.") from e

    def _verify(self, id_token: str, client_id: str, nonce: str, keys: jwt.PyJWKSet) -> dict:
        try:
            claims = jwt.decode(
                id_token, keys[jwt.get_unverified_header(id_token)["kid"]].key,
                algorithms=["RS256"], audience=client_id, issuer=ISSUER, leeway=60,
                options={"require": ["exp", "sub", "aud", "iss", "nonce"]},
            )
        except (jwt.PyJWTError, KeyError) as e:
            log.warning("ChatGPT sign-in: identity check failed: %r", e)
            raise ChatGPTError(f"Couldn't verify that the sign-in came from OpenAI ({e}). Start again.") from e
        if not secrets.compare_digest(str(claims["nonce"]).encode(), nonce.encode()):
            raise ChatGPTError("The sign-in didn't match this attempt. Start again.")
        return claims

    def _access_token(self, renew: bool = False) -> str:
        with self._lock:
            if not self.signed_in:
                raise ChatGPTError(SIGN_IN_AGAIN)
            if renew or time.time() > self._saved["expires_at"] - 300:
                try:
                    tokens = self._token_request({
                        "grant_type": "refresh_token", "client_id": self._saved["client_id"],
                        "refresh_token": self._saved["refresh_token"], "resource": API,
                    })
                except ChatGPTError as e:
                    if e.code in SIGNED_OUT:
                        self._sign_out()
                        raise ChatGPTError(SIGN_IN_AGAIN) from e
                    raise ChatGPTError("OpenAI didn't renew the sign-in. Try again in a few minutes.", e.code) from e
                self._store(tokens)
            return self._saved["access_token"]

    def _store(self, tokens: dict, **account) -> None:
        now = int(time.time())
        scopes = tokens["scope"].split() if tokens.get("scope") else self._saved.get("scopes", [])
        kept = {k: v for k, v in self._saved.items() if k not in ("pending", "unfinished")}
        self._save({
            **kept, **account, **{k: tokens[k] for k in TOKENS if tokens.get(k)},
            "scopes": scopes, "saved_at": now, "expires_at": now + int(tokens.get("expires_in", 3600)),
        })

    def _sign_out(self) -> None:
        """Keeps which registration belongs to the account, so connecting again reuses it."""
        self._save({k: v for k, v in self._saved.items() if k in ("host_id", "client_id", "subject", "email")})

    def _save(self, data: dict) -> None:
        """Readable by this user only, and never half-written."""
        self._file.parent.mkdir(parents=True, exist_ok=True)
        new = self._file.with_suffix(".new")
        new.unlink(missing_ok=True)
        with os.fdopen(os.open(new, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
            json.dump(data, f)
        new.replace(self._file)
        self._saved = data

    # --- asking ------------------------------------------------------------------------
    def ask(self, instructions: str, content: str, schema: dict) -> dict:
        """One question, answered as JSON in the shape of `schema`."""
        body = {
            "model": self._model(), "instructions": instructions, "store": False, "stream": True,
            "input": [{"role": "user", "content": content}],
            "text": {"format": {"type": "json_schema", "name": "answer", "strict": True, "schema": schema}},
        }
        text = self._stream(body)
        try:
            return json.loads(text[text.index("{"):text.rindex("}") + 1])
        except ValueError as e:
            raise ChatGPTError("ChatGPT's answer wasn't usable. Try again.") from e

    def _model(self) -> str:
        """The account's first choice: OpenAI lists its recommended model first."""
        try:
            with self._client() as c:
                res = c.get(f"{API}/models", headers=self._auth())
        except httpx.HTTPError as e:
            raise ChatGPTError("Couldn't reach ChatGPT. Try again in a moment.") from e
        if res.status_code != 200:
            raise self._refused(res.status_code, res.content)
        models = [m["slug"] for m in res.json().get("models", []) if m.get("visibility") == "list"]
        if not models:
            raise ChatGPTError("This ChatGPT account has no models available to Minecat.")
        return models[0]

    def _auth(self) -> dict:
        return {"Authorization": f"Bearer {self._access_token()}"}

    def _stream(self, body: dict) -> str:
        text = []
        deadline = time.monotonic() + MAX_SECONDS
        try:
            with self._client(120) as c, c.stream("POST", f"{API}/responses", json=body, headers=self._auth()) as res:
                if res.status_code != 200:
                    raise self._refused(res.status_code, res.read())
                for line in res.iter_lines():
                    if time.monotonic() > deadline:
                        break
                    if not line.startswith("data:") or line[5:].strip() == "[DONE]":
                        continue
                    event = json.loads(line[5:])
                    kind = event.get("type")
                    if kind == "response.output_text.delta":
                        text.append(event["delta"])
                    elif kind == "response.completed":
                        return "".join(text)
                    elif kind in ("response.failed", "response.incomplete", "error"):
                        raise self._refused(200, json.dumps(event.get("response") or {"error": event}).encode())
        except (httpx.HTTPError, ValueError) as e:
            raise ChatGPTError("The connection to ChatGPT was interrupted. Try again.") from e
        raise ChatGPTError("ChatGPT took too long to answer. Try again.")

    def _refused(self, status: int, body: bytes) -> ChatGPTError:
        code, detail = _error(body)
        log.warning("ChatGPT: status %s, %s: %s", status, code, detail)
        if code in MESSAGES:
            return ChatGPTError(MESSAGES[code], code)
        if status == 401:
            return ChatGPTError("ChatGPT didn't accept the sign-in. Connect it again in Settings.", code)
        return ChatGPTError(f"ChatGPT couldn't answer ({code or status}). Try again later.", code)


def _error(body: bytes) -> tuple[str | None, str]:
    """(code, text) from any of the shapes OpenAI's errors come in."""
    try:
        data = json.loads(body)
    except ValueError:
        return None, ""
    error = data.get("error") if isinstance(data, dict) else None
    if isinstance(error, dict):
        return error.get("code"), str(error.get("message") or "")[:300]
    if isinstance(error, str):
        return error, str(data.get("error_description") or "")[:300]
    return None, str(data.get("detail") or "")[:300] if isinstance(data, dict) else ""
