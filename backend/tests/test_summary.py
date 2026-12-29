from app import summary

NOW = 1_000_000_000
STATUS = {"store": {"last_sync": NOW, "error": None}, "sheet": {"last_sync": None, "error": None},
          "catalog_stale": False, "sheet_connected": False}


def data(events=(), **more):
    shop = [{"id": i, "title": t, "wished": i == 1, "available": True} for i, t in ((1, "Raven"), (2, "Moth"))]
    return {"polishes": [{}] * 3, "money": {"spent": 1234.5}, "points": None, "shop": shop, "events": list(events),
            **more}


def event(i, product_id, kind, at=NOW, old=None, new=16):
    return {"id": i, "product_id": product_id, "type": kind, "old_price": old, "new_price": new, "at": at}


def test_numbers():
    assert summary.build(data(), STATUS, NOW) == {
        "stats": [{"label": "Polishes", "value": "3"}, {"label": "Spent", "value": "$1,234", "hidden": True}],
        "notices": [], "recent": []}
    assert summary.build(data(points={"balance": 1500}), STATUS, NOW)["stats"][2]["value"] == "1,500"


def test_restocks_on_the_wishlist():
    events = [event(1, 1, "restocked"), event(2, 2, "restocked"), event(3, 1, "restocked", NOW - 30 * 86400)]
    [notice] = summary.build(data(events), STATUS, NOW)["notices"]
    assert notice["id"] == "restocked-1" and "Raven" in notice["text"]


def test_news_is_one_line_per_kind_and_check():
    events = [event(1, 1, "new"), event(2, 2, "new"), event(3, 1, "price", NOW - 60, old=16, new=12),
              event(4, 99, "new", NOW - 90), event(5, 1, "sold_out", NOW - 60 * 86400)]
    assert [r["text"] for r in summary.build(data(events), STATUS, NOW)["recent"]] == [
        "2 new products", "Raven: $16.00 → $12.00"]


def test_trouble():
    stale = {**STATUS, "catalog_stale": True, "sheet_connected": True, "sheet": {"last_sync": 1, "error": "no"}}
    assert [n["id"] for n in summary.build(data(), stale, NOW)["notices"]] == ["store", "sheet"]
    never = {**stale, "store": {"last_sync": None, "error": None}, "sheet_connected": False}
    assert summary.build(data(), never, NOW)["notices"] == []
