import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from app import collection, finishes, shades, sheet, store
from app.db import Database
from app.sync import Sync

POLISH_TAB = """,,,,,,
Name,Image,Type,Price,Discount,Total,Review
Night Sky,,Magnetic Flakies,$18.00,3.6,$14.40,★★★★☆
\t
,,,,,$0.00,☆☆☆☆☆
Port 666,,Holgraphic Glitter,$17.00,17.0,$0.00,☆☆☆☆☆
Free Gift’s Joy,,Creme,$0.00,0.0,$0.00,
,,,ORIGINALLY,SAVINGS,SUBTOTAL,
,,,"$1,398.81",182.2,"$1,216.61",
"""


def product(id=1, title="Night Sky", price="18.00", available=True, tags=(), type="Nail Polishes"):
    raw = {
        "id": id, "title": title, "handle": title.lower().replace(" ", "-"), "product_type": type,
        "tags": list(tags), "published_at": None, "images": [{"src": "https://cdn/x.jpg"}],
        "variants": [{"price": price, "available": available}],
    }
    return store.parse_product(raw, "https://shop")


def test_sheet_tab_skips_blank_and_total_rows():
    kind, rows = sheet.parse_tab("2026", POLISH_TAB)
    assert kind == "polishes"
    assert [r["name"] for r in rows] == ["Night Sky", "Port 666", "Free Gift’s Joy"]
    assert rows[0]["total"] == 14.4 and rows[0]["rating"] == 4
    assert rows[1]["rating"] is None


def test_other_tabs_recognised_by_header():
    kind, rows = sheet.parse_tab("Plates", "Maniology Plate,Number\nHen House ,M583\n")
    assert (kind, rows) == ("plates", [{"name": "Hen House", "number": "M583", "tab": "Plates"}])
    kind, rows = sheet.parse_tab(
        "Stamping", "Name,Color ,Type,Price,Discount,Total\nPewter,,Metallic,$8.00,$1.20,$6.80\n"
    )
    assert kind == "stamping" and rows[0]["total"] == 6.8
    assert sheet.parse_tab("Notes", "hello\n") == (None, [])


def test_money():
    assert sheet.money("$1,398.81") == 1398.81
    assert sheet.money("") == 0


def test_finishes_absorb_spelling():
    assert finishes.parse("Magnetic Multichrome Glitter Flakies") == ["Magnetic", "Multichrome", "Glitter", "Flakies"]
    assert finishes.parse("Holgraphic Glitter") == ["Holographic", "Glitter"]
    assert finishes.parse("Matte Topper") == ["Matte", "Topper"]


def test_product_kinds_and_collections():
    assert product()["kind"] == "polish"
    assert product(price="139.00")["kind"] == "set"
    assert product(tags=["product-bundle"])["kind"] == "set"
    assert product(title="Speed Demon Top Coat")["kind"] == "care"
    assert product(type="Plush")["kind"] == "other"
    p = product(tags=["collection:lost-in-a-folktale-set", "collection:everything", "technicolor-dreams-collection"])
    assert p["collections"] == ["Lost in a Folktale", "Technicolor Dreams"]


@pytest.mark.parametrize(("typed", "title", "exact"), [
    ("Port 666", "Port 6666", False),
    ("Morning Rain", "Mourning Rain", False),
    ("Glory of Innocence", "The Glory of Innocence", False),
    ("Fool's Gold", "Fool’s Gold Topper", False),
    ("Werewolf’s Bane", "Werewolf's Bane", True),
])
def test_matching(typed, title, exact):
    found, was_exact = collection.Matcher([product(title=title), product(2, "Raven")]).find(typed)
    assert found["title"] == title and was_exact == exact


def test_matching_does_not_guess_wildly():
    assert collection.Matcher([product(title="Raven")]).find("Raven II") == (None, False)


def test_money_values_free_polishes_at_store_price(tmp_path):
    _, rows = sheet.parse_tab("2026", POLISH_TAB)
    products = [product(), product(2, "Port 6666", "17.00"), product(3, "Free Gift's Joy", "15.00")]
    m = collection.money(collection.owned(rows, products, tmp_path))
    assert m == {"spent": 14.4, "discounts": 3.6, "bonus_value": 32.0, "bonus_count": 2, "retail": 50.0, "average": 4.8}


def test_color_prefers_hand_picked_then_swatch_then_tag(tmp_path):
    raven = {"name": "Raven", "type": "", "price": 16, "total": 16}
    products = [product(title="Raven", tags=["color:blue"])]

    def color(row):
        return collection.owned([row], products, tmp_path)[0]["color"]

    assert color(raven) == shades.COLORS["blue"]
    (tmp_path / "colors.json").write_text('{"raven": "#101020"}')
    assert color(raven) == "#101020"
    assert color({**raven, "color": "#ff0000"}) == "#ff0000"


def test_picked_stamping_color_replaces_the_swatch(tmp_path):
    (tmp_path / "pewter.webp").touch()
    (tmp_path / "colors.json").write_text('{"pewter": "#c0c0c0"}')
    [auto, picked] = collection.stamping(
        [{"name": "Pewter", "color": None}, {"name": "Pewter", "color": "#ff0000"}], tmp_path
    )
    assert (auto["swatch"], auto["color"]) == ("/api/swatches/pewter.webp", "#c0c0c0")
    assert (picked["swatch"], picked["color"]) == (None, "#ff0000")


@pytest.mark.parametrize(("text", "color"), [
    ("BLOODHOUND is a deep cranberry red lacquer. From the SUNDOG SET.", "red"),
    ("MARTIAN FROST is a reddish pink lacquer jam-packed with iridescent icy blue flakies.", "pink"),
    ("THE FIREBIRD is a black to deep plum thermal lacquer filled with orange shimmer", "black"),
    ("a duochrome lacquer with glitter that shifts between shades of deep teal and turquoise.", "teal"),
    ("filled with silver micro holographic glitter", None),
])
def test_color_from_description(text, color):
    assert shades.from_description(text) == (shades.COLORS[color] if color else None)


def test_events_only_after_first_sync(tmp_path):
    db = Database(tmp_path / "t.db")
    db.save_products([product(), product(2, "Raven")])
    assert db.events() == []
    db.save_products([product(available=False), product(3, "New One")])
    assert {(e["product_id"], e["type"]) for e in db.events()} == {(1, "sold_out"), (3, "new")}
    assert [p["listed"] for p in db.products() if p["id"] == 2] == [False]
    db.save_products([product(price="16.00"), product(3, "New One")])
    assert {(e["type"], e["old_price"]) for e in db.events()} >= {("restocked", None), ("price", 18.0)}


def test_store_errors_are_reported():
    with pytest.raises(store.StoreError) as e:
        store.fetch("https://shop", lambda url: store.Response(429, "90", b""))
    assert e.value.retry_after == 90
    with pytest.raises(store.StoreError, match="expected format"):
        store.fetch("https://shop", lambda url: store.Response(200, "", b"<html>"))


def test_curl(monkeypatch):
    """The real curl against a local server: body, status, retry-after and connection errors."""
    raw = {"id": 1, "title": "Shärk\nBait", "handle": "x", "variants": [{"price": "18.00", "available": True}]}

    class Shop(BaseHTTPRequestHandler):
        def do_GET(self):
            ok = self.path == "/products.json?limit=250&page=1" and self.headers["User-Agent"] == store.USER_AGENT
            self.send_response(200 if ok else 429)
            if not ok:
                self.send_header("Retry-After", "90")
            self.end_headers()
            self.wfile.write(json.dumps({"products": [raw]}, indent=1).encode() if ok else b"slow\ndown")

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Shop)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    try:
        assert [p["price"] for p in store.fetch(url)] == [18.0]
        assert store.curl(f"{url}/other") == (429, "90", b"slow\ndown")
    finally:
        server.shutdown()
        server.server_close()
    with pytest.raises(store.StoreError, match="Couldn't reach"):
        store.curl(url)
    monkeypatch.setenv("PATH", "")
    with pytest.raises(store.StoreError, match="isn't installed"):
        store.curl(url)


def test_rate_limit_backs_off(tmp_path, monkeypatch):
    s = Sync(Database(tmp_path / "t.db"))
    calls = []

    def limited(client):
        calls.append(1)
        raise store.StoreError("slow down", 90)

    s._run("store", limited)
    s._run("store", limited)  # still inside the wait: must not contact the store
    assert len(calls) == 1 and s.errors["store"] == "slow down" and not s._due("store")
