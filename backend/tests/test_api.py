import importlib

import pytest
from app import config
from fastapi.testclient import TestClient


@pytest.fixture
def make_client(tmp_path, monkeypatch):
    def make(password="meow", private=False):  # noqa: S107
        monkeypatch.setattr(config, "DATA_DIR", tmp_path)
        monkeypatch.setattr(config, "ADMIN_PASSWORD", password)
        monkeypatch.setattr(config, "PRIVATE", private)
        from app import main
        importlib.reload(main)
        return TestClient(main.app)  # not entered, so no background sync
    return make


def unlock(client):
    assert client.post("/api/auth/login", json={"password": "meow"}).status_code == 200


def test_changes_need_the_password_but_viewing_does_not(make_client):
    client = make_client()
    assert client.get("/api/overview").json()["polishes"] == []
    new = {"kind": "polishes", "name": "Raven"}
    assert client.post("/api/items", json=new).status_code == 401
    assert client.put("/api/wishlist/1", json={"wished": True}).status_code == 401
    assert client.get("/api/sheet").status_code == 401
    unlock(client)
    assert client.post("/api/items", json=new).status_code == 200
    assert client.put("/api/wishlist/1", json={"wished": True}).status_code == 404  # unlocked, no such product


def test_private_mode_hides_everything(make_client):
    client = make_client(private=True)
    open_paths = {"/api/auth", "/api/auth/login", "/api/auth/logout", "/api/health"}
    for route in client.app.routes:
        path = getattr(route, "path", "")
        if not path.startswith("/api/") or path in open_paths:
            continue
        for method in route.methods:
            url = path.format(item_id=1, product_id=1, skittle_id=1, name="x.webp", code="12345678")
            assert client.request(method, url).status_code == 401, (method, path)
    assert client.get("/openapi.json").status_code == 404
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/auth").json() == {"required": True, "authenticated": False, "private": True}
    assert client.post("/api/auth/login", json={"password": "woof"}).status_code == 401
    unlock(client)
    assert client.get("/api/overview").status_code == 200


def test_item_lifecycle(make_client):
    client = make_client(password="")
    raven = {"kind": "polishes", "name": " Raven ", "price": 16, "discount": 16}
    new = client.post("/api/items", json=raven).json()["id"]
    url = f"/api/items/{new}"
    assert client.patch(url, json={"rating": 5}).status_code == 200
    [polish] = client.get("/api/overview").json()["polishes"]
    assert (polish["name"], polish["rating"], polish["bonus"]) == ("Raven", 5, True)
    client.patch(url, json={"rating": None})
    assert client.get("/api/overview").json()["polishes"][0]["rating"] is None
    client.delete(url)
    data = client.get("/api/overview").json()
    assert data["polishes"] == [] and data["removed"][0]["name"] == "Raven"
    client.post(f"{url}/restore")
    assert len(client.get("/api/overview").json()["polishes"]) == 1


@pytest.mark.parametrize("bad", [{"name": " "}, {"price": -1}, {"rating": 6}, {"price": "NaN"}])
def test_bad_values_are_rejected(make_client, bad):
    client = make_client(password="")
    new = client.post("/api/items", json={"kind": "polishes", "name": "Raven"}).json()["id"]
    assert client.patch(f"/api/items/{new}", json=bad).status_code == 422


def test_catalog_upload(make_client):
    client = make_client(password="")
    raw = {"id": 1, "title": "Raven", "handle": "raven", "product_type": "Nail Polishes", "tags": [],
           "images": [], "variants": [{"price": "16.00", "available": True}]}
    assert client.post("/api/catalog", json={"products": [raw]}).json() == {"count": 1}
    assert client.get("/api/overview").json()["shop"][0]["title"] == "Raven"
    assert client.get("/api/status").json()["store"]["last_sync"]
    assert client.put("/api/barcodes/810065566867", json={"product_id": 1}).status_code == 200
    assert client.get("/api/overview").json()["barcodes"] == {"00810065566867": 1}
    assert client.put("/api/barcodes/810065566867", json={"product_id": 9}).status_code == 404
    assert client.put("/api/barcodes/abc", json={"product_id": 1}).status_code == 422
    assert client.post("/api/catalog", json={"products": [{"nope": 1}]}).status_code == 422
    assert client.post("/api/catalog", json={"products": []}).status_code == 422


def test_unknown_item(make_client):
    assert make_client(password="").patch("/api/items/99", json={"rating": 1}).status_code == 404


def test_swatch_names_are_restricted(make_client):
    assert make_client().get("/api/swatches/..%2Fmooncat-dashboard.db").status_code == 404


def test_saved_skittles(make_client):
    client = make_client()
    five = {"style": "fade", "polishes": [f"item:{i}" for i in range(1, 5)] + ["product:9"]}
    assert client.post("/api/skittles", json=five).status_code == 401
    unlock(client)
    saved = client.post("/api/skittles", json=five).json()["id"]
    assert client.post("/api/skittles", json=five).json()["id"] == saved  # no duplicates
    assert client.get("/api/overview").json()["skittles"] == [{"id": saved, "name": None, **five}]
    assert client.post("/api/skittles", json={**five, "polishes": ["x"] * 5}).status_code == 422
    client.delete(f"/api/skittles/{saved}")
    assert client.get("/api/overview").json()["skittles"] == []


def test_chatgpt_needs_a_password_to_exist_and_to_be_entered(make_client):
    routes = [("post", "connect", {}), ("post", "finish", {"address": "x"}), ("post", "ask", {})]
    client = make_client(password="")
    assert client.get("/api/chatgpt").json()["needs_password"]
    assert {getattr(client, m)(f"/api/chatgpt/{p}", json=b).status_code for m, p, b in routes} == {403}
    assert client.delete("/api/chatgpt").status_code == 403
    client = make_client()
    assert {getattr(client, m)(f"/api/chatgpt/{p}", json=b).status_code for m, p, b in routes} == {401}
    assert client.delete("/api/chatgpt").status_code == 401
    unlock(client)
    assert client.post("/api/chatgpt/connect", json={}).json()["url"].startswith("https://auth.openai.com/")
    assert client.post("/api/chatgpt/finish", json={"address": "nonsense"}).status_code == 422
    assert client.post("/api/chatgpt/ask", json={}).status_code == 409  # not connected


def test_points(make_client):
    client = make_client()
    text = {"text": "2026/03/05\tLeave a Review\t100\tApproved\n2026/03/05\tLeave a Review\t100\tApproved"}
    assert client.get("/api/overview").json()["points"] is None
    assert client.post("/api/points", json=text).status_code == 401
    unlock(client)
    assert client.post("/api/points", json={"text": "hello"}).status_code == 422
    assert client.post("/api/points", json=text).json() == {"rows": 2, "added": 2}
    assert client.post("/api/points", json=text).json() == {"rows": 2, "added": 0}
    assert client.get("/api/overview").json()["points"]["balance"] == 200
    assert client.delete("/api/points").status_code == 200
    assert client.get("/api/overview").json()["points"] is None
