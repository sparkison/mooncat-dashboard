"""What dash-manager shows about the collection: a few numbers, things worth a look, and news from the store."""
import time
from itertools import groupby

NEWS_DAYS = 14
RESTOCK_DAYS = 7
MANY = {"new": "{} new products", "restocked": "{} products are back in stock", "sold_out": "{} products sold out",
        "price": "{} prices changed"}


def news(events: list[dict], titles: dict[int, str]) -> list[dict]:
    """One line per kind of change in each store check: a release can be dozens of products at once."""
    lines = []
    for (at, kind), group in groupby(sorted(events, key=lambda e: (-e["at"], e["type"])),
                                     key=lambda e: (e["at"], e["type"])):
        changes = list(group)
        event = changes[0]
        title = titles[event["product_id"]]
        text = MANY[kind].format(len(changes)) if len(changes) > 1 else {
            "new": f"New: {title}", "restocked": f"{title} is back in stock", "sold_out": f"{title} sold out",
            "price": f"{title}: ${event['old_price'] or 0:.2f} → ${event['new_price'] or 0:.2f}",
        }[kind]
        lines.append({"at": at, "text": text[:200]})
    return lines


def build(data: dict, status: dict, now: float | None = None) -> dict:
    """From what /api/overview and /api/status return."""
    now = now or time.time()
    products = {p["id"]: p for p in data["shop"]}
    stats = [
        {"label": "Polishes", "value": f"{len(data['polishes']):,}"},
        {"label": "Spent", "value": f"${data['money']['spent']:,.0f}", "hidden": True},
    ]
    if data["points"]:
        stats.append({"label": "Points", "value": f"{data['points']['balance']:,}"})
    notices = []
    seen = set()
    for e in data["events"]:
        p = products.get(e["product_id"])
        if (e["type"] == "restocked" and p and p["wished"] and p["available"] and p["id"] not in seen
                and e["at"] > now - RESTOCK_DAYS * 86400):
            seen.add(p["id"])
            notices.append({"id": f"restocked-{e['id']}", "level": "info",
                            "text": f"On the wishlist and back in stock: {p['title']}"[:200]})
    # before the first check there's nothing to be out of date
    if status["store"]["last_sync"] and status["catalog_stale"]:
        notices.append({"id": "store", "level": "warning", "text": "The store hasn’t answered for two weeks"})
    if status["sheet_connected"] and status["sheet"]["error"]:
        notices.append({"id": "sheet", "level": "warning", "text": "The Google Sheet can’t be read"})
    recent = [e for e in data["events"] if e["at"] > now - NEWS_DAYS * 86400 and e["product_id"] in products]
    return {"stats": stats, "notices": notices[:20],
            "recent": news(recent, {i: p["title"] for i, p in products.items()})[:5]}
