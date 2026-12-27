import pytest
from app import points, store
from app.points import PointsError, merge, parse, summary

TABLE = """Date\tAction\tPoints\tStatus
2026/03/09\tLeave a Review\t100\tPending
2026/03/08\tMake 3 Purchases\t0\t1/3
2026/03/08\tMake a purchase\t1,020\tApproved
2026/03/08\tRaven\t-850\tAdded to Cart
2026/03/05\t$12 Off: Punch Card Reward\t0\tABCD12EF34GH\x20
2026/03/05\tLeave a Review\t100\tApproved
2026/03/05\tLeave a Review\t100\tApproved
2026/03/04\tBirthday reward\t300\tApproved
2026/02/01\tEarned Tier BLACK DIAMOND\t300\tApproved
2026/01/10\tEarned Tier CRYSTAL\tnull\tApproved
2026/01/10\tSubscribe to SMS\t100\tApproved
"""
RAVEN = {"id": 1, "title": "Raven", "kind": "polish", "price": 16}


def row(date, action="Leave a Review", points=100, status="Approved"):
    return {"date": date, "action": action, "points": points, "status": status}


def test_parse():
    rows = parse(TABLE)
    assert len(rows) == 11
    assert rows[2] == row("2026-03-08", "Make a purchase", 1020)
    assert rows[4]["status"] == "Coupon" and "ABCD12EF34GH" not in str(rows)
    assert rows[9]["points"] == 0
    assert parse(TABLE.replace("\t", "\n")) == rows  # one cell per line
    assert parse(TABLE.split("\n", 1)[1]) == rows  # without the heading


@pytest.mark.parametrize("text", ["", "hello", "2026/01/10\tOnly an action", "2026/01/10 all in one cell\t5"])
def test_parse_refuses_other_text(text):
    with pytest.raises(PointsError):
        parse(text)


def test_summary():
    s = summary(parse(TABLE), [RAVEN])
    assert (s["earned"], s["spent"], s["balance"], s["pending"]) == (1920, 850, 1070, 100)
    assert {x["kind"]: (x["points"], x["times"]) for x in s["sources"]} == {
        "purchases": (1020, 1), "reviews": (200, 2), "birthday": (300, 1), "tiers": (300, 1), "other": (100, 1),
    }
    assert [r["product"]["id"] for r in s["redeemed"]] == [1]
    assert s["tier"] == "Black Diamond" and s["punches"] == [1, 3]
    assert (s["since"], s["until"]) == ("2026-01-10", "2026-03-09")
    assert summary([], []) is None


def test_refunds_are_not_rewards():
    s = summary([row("2026-02-02", "Make a purchase", -500), row("2026-02-01", "Make a purchase", 500)], [])
    assert (s["earned"], s["spent"], s["balance"]) == (0, 0, 0) and s["redeemed"] == []


def test_merge():
    old = parse(TABLE)
    assert merge([], old) == old
    assert merge(old, old) == old  # the two equal reviews stay two
    newer = [row("2026-04-01"), *old]
    assert merge(old, newer) == newer
    # copying only the top: the older rows stay, also those of the day it stopped in
    assert merge(old, newer[:7]) == [*newer[:7], *old[6:]]
    # a row that changed or went away on Mooncat's side
    approved = [{**old[0], "status": "Approved"}, *old[1:]]
    assert merge(old, approved) == approved
    assert merge(old, [r for r in old if r["action"] != "Raven"])[2]["action"] == "Make a purchase"
    assert len(merge(old, [r for r in old if r["action"] != "Raven"])) == len(old) - 1


def test_rewards_on_offer():
    def widget(i, name, cost, **more):
        fields = {"cost": cost, "hidden": "false", "out-of-stock": "false", **more}
        return f'"product-{i}-displayname": "{name}",' + ",\n".join(
            f'"product-{i}-settings-{k}": "{v}"' for k, v in fields.items())

    page = "\n".join([widget(1, "Raven", 1200), widget(2, "Fig ", 850, **{"out-of-stock": "true"}),
                      widget(3, "Gone", 850, hidden="true")])
    rewards = points.fetch_rewards(lambda url: store.Response(200, "", page.encode()))
    assert [tuple(r.values()) for r in rewards] == [("Fig", 850, False), ("Raven", 1200, True)]
    assert [r["product_id"] for r in points.on_offer(rewards, [RAVEN])] == [None, 1]
    for res in (store.Response(200, "", b"redesigned"), store.Response(503, "", b"")):
        with pytest.raises(store.StoreError):
            points.fetch_rewards(lambda url, res=res: res)
