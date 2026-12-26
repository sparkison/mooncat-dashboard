import pytest
from app.db import Database
from app.items import Items


def row(name, price=18.0, discount=0.0, tab="2026", **extra):
    return {"name": name, "type": "Magnetic", "price": price, "discount": discount, "total": price - discount,
            "rating": None, "tab": tab, **extra}


def sheet(*rows):
    return {"polishes": list(rows), "stamping": [], "plates": []}


@pytest.fixture
def items(tmp_path):
    return Items(Database(tmp_path / "t.db"))


def names(items, **kw):
    return [i["name"] for i in items.all("polishes", **kw)]


def test_edits_win_over_the_sheet_until_reset(items):
    items.sync(sheet(row("Raven"), row("Mutiny")))
    raven = items.all("polishes")[0]
    items.edit(raven["id"], {"rating": 4, "discount": 3.0})
    items.sync(sheet(row("Raven", price=20.0), row("Mutiny")))
    now = items.get(raven["id"])
    assert (now["rating"], now["discount"], now["price"]) == (4, 3.0, 20.0)
    assert now["edited"] == ["discount", "rating", "total"]
    items.reset(raven["id"])
    assert items.get(raven["id"])["rating"] is None


def test_editing_back_to_the_sheets_value_is_not_an_edit(items):
    items.sync(sheet(row("Raven")))
    [raven] = items.all("polishes")
    items.edit(raven["id"], {"rating": 4})
    items.edit(raven["id"], {"rating": None})
    assert items.get(raven["id"])["edited"] == []


def test_removed_items_stay_removed(items):
    items.sync(sheet(row("Raven"), row("Mutiny")))
    raven = items.all("polishes")[0]["id"]
    items.set_hidden(raven, True)
    items.sync(sheet(row("Raven"), row("Mutiny")))
    assert names(items) == ["Mutiny"] and names(items, hidden=True) == ["Raven"]
    items.set_hidden(raven, False)
    assert names(items) == ["Raven", "Mutiny"]


def test_manual_items_survive_sync_and_get_a_total(items):
    new = items.add("polishes", {"name": "Mine", "price": 16.0, "discount": 4.0})
    items.sync(sheet(row("Raven")))
    assert items.get(new)["total"] == 12.0 and "Mine" in names(items)


def test_fixing_a_typo_in_the_sheet_keeps_edits(items):
    items.sync(sheet(row("Morning Rain"), row("Mutiny")))
    first = items.all("polishes")[0]["id"]
    items.edit(first, {"rating": 5})
    items.sync(sheet(row("Mourning Rain"), row("Mutiny")))
    assert items.get(first)["name"] == "Mourning Rain" and items.get(first)["rating"] == 5
    assert len(names(items)) == 2


def test_rows_deleted_from_the_sheet(items):
    items.sync(sheet(row("Raven"), row("Mutiny"), row("Raven")))  # two bottles of Raven
    assert names(items) == ["Raven", "Mutiny", "Raven"]
    items.edit(items.all("polishes")[1]["id"], {"rating": 3})
    items.sync(sheet(row("Raven")))
    # untouched rows go; the one rated here is kept as a dashboard item
    assert sorted(names(items)) == ["Mutiny", "Raven"]


def test_item_added_by_hand_then_to_the_sheet_is_one_item(items):
    mine = items.add("polishes", {"name": "Raven", "type": "", "price": 16.0, "discount": 0.0, "rating": 5})
    items.sync(sheet(row("Raven", price=16.0, discount=3.2)))
    items.sync(sheet(row("Raven", price=16.0, discount=3.2)))
    [raven] = items.all("polishes")
    assert raven["id"] == mine and raven["from_sheet"]
    assert (raven["type"], raven["total"], raven["rating"]) == ("Magnetic", 12.8, 5)
    # a second row in the sheet is a second bottle
    items.sync(sheet(row("Raven"), row("Raven")))
    assert names(items) == ["Raven", "Raven"]
