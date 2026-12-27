"""Mooncat's reward points: a customer's history, pasted from the rewards page, and the rewards on offer.

Customers have no way to export the history or let an app read it, but its table can be copied as text.
"""
import re
from collections import Counter
from collections.abc import Callable

from . import store
from .collection import Matcher

# The settings of the widgets on Mooncat's rewards page, which include the rewards of the moment
REWARDS_URL = "https://cdn-widgetsrepository.yotpo.com/v1/loader/0IT5oeeXMR1huqwcbclsrg"
_REWARD = re.compile(r'"product-(\d+)-(?:settings-)?(displayname|cost|hidden|out-of-stock)": "([^"]*)"')
_DATE = re.compile(r"(\d{4})[/-](\d{1,2})[/-](\d{1,2})$")
_POINTS = re.compile(r"[-−+]?\d[\d,]*$|null$")
_CODE = re.compile(r"(?=.*\d)[A-Z0-9-]{6,}$")
_NOT_COUNTED = re.compile(r"pending|reject|declin|den(y|ied)|cancel", re.I)
_CORRECTION = re.compile(r"refund|cancel|expir|adjust|make a purchase", re.I)
_PUNCH_CARD = re.compile(r"make \d+ purchases", re.I)
_TIER = re.compile(r"earned tier (.+)", re.I)
KINDS = (
    ("purchases", re.compile(r"make a purchase", re.I)),
    ("reviews", re.compile(r"review", re.I)),
    ("birthday", re.compile(r"birthday", re.I)),
    ("tiers", _TIER),
)


class PointsError(Exception):
    pass


def parse(text: str) -> list[dict]:
    """The copied table. Cells may be separated by tabs, or each on its own line, as some phones do."""
    cells = [c.strip() for c in re.split(r"[\t\n\r]+", text)]
    rows: list[list[str]] = []
    for cell in filter(None, cells):
        if _DATE.match(cell):
            rows.append([cell])
        elif rows:  # else still in the heading
            rows[-1].append(cell)
    if not rows:
        raise PointsError("No points history found. Copy the whole Activity History table, dates included.")
    return [_row(r) for r in rows]


def _row(cells: list[str]) -> dict:
    date, *rest = cells
    if len(rest) not in (2, 3) or not _POINTS.match(rest[1]):
        raise PointsError(f"Couldn't read the row of {date}. Copy the table again, with all four columns.")
    status = rest[2] if len(rest) == 3 else ""
    year, month, day = _DATE.match(date).groups()
    return {
        "date": f"{year}-{int(month):02}-{int(day):02}",
        "action": rest[0][:200],
        "points": 0 if rest[1] == "null" else int(rest[1].replace(",", "").replace("−", "-")),
        "status": "Coupon" if _CODE.match(status) else status[:40],  # a code can be worth money, so it's not kept
    }


def merge(old: list[dict], new: list[dict]) -> list[dict]:
    """The new rows replace the old ones of the days they cover. Copying may have started or ended partway
    through a day, so for the first and last day nothing is dropped. Equal rows are real: two reviews, one day."""
    first, last = min(r["date"] for r in new), max(r["date"] for r in new)
    seen = Counter(_key(r) for r in new)
    kept = []
    for r in old:
        if first < r["date"] < last:
            continue
        if seen[_key(r)] > 0:
            seen[_key(r)] -= 1
            continue
        kept.append(r)
    return sorted([*new, *kept], key=lambda r: r["date"], reverse=True)


def _key(row: dict) -> tuple:
    return row["date"], row["action"], row["points"]


def summary(rows: list[dict], products: list[dict]) -> dict | None:
    if not rows:
        return None
    matcher = Matcher(products)
    earned: Counter[str] = Counter()
    times: Counter[str] = Counter()
    balance = pending = 0
    redeemed = []
    for r in rows:
        if _NOT_COUNTED.search(r["status"]):
            pending += r["points"] if "pending" in r["status"].lower() else 0
            continue
        balance += r["points"]
        if r["points"] < 0 and not _CORRECTION.search(r["action"]):
            product, _ = matcher.find(r["action"])
            redeemed.append({"date": r["date"], "name": r["action"], "points": -r["points"], "product": product})
        elif r["points"]:
            kind = "corrections" if r["points"] < 0 else next((k for k, p in KINDS if p.search(r["action"])), "other")
            earned[kind] += r["points"]
            times[kind] += 1
    tier = next((m[1] for r in rows if (m := _TIER.match(r["action"]))), None)
    punches = next((r["status"] for r in rows if _PUNCH_CARD.match(r["action"])), "")
    return {
        "balance": balance,
        "pending": pending,
        "earned": sum(earned.values()),
        "spent": sum(r["points"] for r in redeemed),
        "sources": [{"kind": k, "points": n, "times": times[k]} for k, n in earned.most_common()],
        "redeemed": redeemed,
        "tier": tier and tier.title(),
        "punches": [int(n) for n in punches.split("/")] if re.fullmatch(r"\d+/\d+", punches) else None,
        "since": rows[-1]["date"],
        "until": rows[0]["date"],
    }


def fetch_rewards(get: Callable[[str], store.Response] = store.curl) -> list[dict]:
    """What points buy right now. Mooncat changes these every so often."""
    res = get(REWARDS_URL)
    if res.status != 200:
        raise store.StoreError(f"Mooncat's rewards answered with status {res.status}")
    found: dict[str, dict] = {}
    for reward, field, value in _REWARD.findall(res.body.decode(errors="replace")):
        found.setdefault(reward, {})[field] = value
    rewards = [
        {"name": r["displayname"].strip(), "cost": int(r["cost"]), "available": r.get("out-of-stock") != "true"}
        for r in found.values()
        if r.get("displayname") and r.get("cost", "").isdigit() and r.get("hidden") != "true"
    ]
    if not rewards:
        raise store.StoreError("Mooncat's rewards weren't in the expected format")
    return sorted(rewards, key=lambda r: (r["cost"], r["name"]))


def on_offer(rewards: list[dict], products: list[dict]) -> list[dict]:
    matcher = Matcher(products)
    return [{**r, "product_id": p["id"] if (p := matcher.find(r["name"])[0]) else None} for r in rewards]
