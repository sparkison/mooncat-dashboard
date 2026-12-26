"""Combines the sheet (what she owns and paid) with the store catalog (photos, stock, sets)."""
import difflib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

from . import finishes

MIN_COLLECTION = 3
# Stand-ins for the store's color tags, for polishes without a swatch
TAG_COLORS = {
    "red": "#c62828", "orange": "#ef6c00", "yellow": "#f2c230", "green": "#2e8b57", "blue": "#2f6fd0",
    "purple": "#7b3fb5", "pink": "#e667a8", "brown": "#7a4a2b", "gold": "#c9a227", "silver": "#c0c0c0",
    "gray": "#808080", "white": "#f5f5f5", "black": "#111111",
}


def slug(name: str) -> str:
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()  # also drops curly quotes
    text = text.replace("'", "").lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def _loose(name: str) -> str:
    return slug(name).removeprefix("the-").removesuffix("-topper")


class Matcher:
    """Finds the store product for a name typed by hand."""

    def __init__(self, products: list[dict]):
        singles = [p for p in products if p["kind"] in ("polish", "care")]
        self.exact = {slug(p["title"]): p for p in reversed(singles)}
        self.loose = {_loose(p["title"]): p for p in reversed(singles)}

    def find(self, name: str) -> tuple[dict | None, bool]:
        """Returns (product, exact)."""
        if p := self.exact.get(slug(name)):
            return p, True
        close = difflib.get_close_matches(_loose(name), self.loose, n=1, cutoff=0.88)
        return (self.loose[close[0]], False) if close else (None, False)


def swatch(name: str, folder: Path) -> str | None:
    key = slug(name)
    return f"/api/swatches/{key}.webp" if (folder / f"{key}.webp").is_file() else None


def swatch_colors(folder: Path) -> dict[str, str]:
    file = folder / "colors.json"
    return json.loads(file.read_text()) if file.is_file() else {}


def _color(row: dict, product: dict | None, sampled: dict[str, str]) -> str | None:
    """Picked by hand, else sampled from the swatch, else the store's color tag."""
    tags = [TAG_COLORS[c] for c in product["colors"] if c in TAG_COLORS] if product else []
    return row.get("color") or sampled.get(slug(row["name"])) or next(iter(tags), None)


def owned(items: list[dict], products: list[dict], swatches: Path) -> list[dict]:
    matcher = Matcher(products)
    sampled = swatch_colors(swatches)
    result = []
    for i, row in enumerate(items):
        product, exact = matcher.find(row["name"])
        bonus = row["total"] == 0
        retail = row["price"] or (product["price"] if product else 0)
        result.append({
            **row,
            "index": i,
            "finishes": finishes.parse(row["type"]),
            "bonus": bonus,
            "retail": retail,
            "saved": round(retail - row["total"], 2),
            "swatch": swatch(row["name"], swatches),
            "color": _color(row, product, sampled),
            "product": product,
            "exact": exact,
        })
    return result


def stamping(items: list[dict], swatches: Path) -> list[dict]:
    """These are flat colors, so one picked by hand replaces the picture from the sheet."""
    sampled = swatch_colors(swatches)
    return [
        {**s, "swatch": None if s["color"] else swatch(s["name"], swatches), "color": _color(s, None, sampled)}
        for s in items
    ]


def money(polishes: list[dict]) -> dict:
    paid = [p for p in polishes if not p["bonus"]]
    bonuses = [p for p in polishes if p["bonus"]]
    spent = sum(p["total"] for p in paid)
    discounts = sum(p["saved"] for p in paid)
    bonus_value = sum(p["retail"] for p in bonuses)
    return {
        "spent": round(spent, 2),
        "discounts": round(discounts, 2),
        "bonus_value": round(bonus_value, 2),
        "bonus_count": len(bonuses),
        "retail": round(spent + discounts + bonus_value, 2),
        "average": round(spent / len(polishes), 2) if polishes else 0,
    }


def collections(polishes: list[dict], products: list[dict]) -> list[dict]:
    """Progress through each themed release, counting single bottles only."""
    have = {p["product"]["id"] for p in polishes if p["product"]}
    members: dict[str, list[dict]] = {}
    for p in products:
        if p["kind"] == "polish":
            for name in p["collections"]:
                members.setdefault(name, []).append(p)
    result = []
    for name, items in members.items():
        if len(items) < MIN_COLLECTION:
            continue
        missing = [p for p in items if p["id"] not in have]
        result.append({
            "name": name,
            "total": len(items),
            "owned": len(items) - len(missing),
            "missing": sorted(missing, key=lambda p: (not p["available"], p["title"])),
        })
    return sorted(result, key=lambda c: (-c["owned"] / c["total"], -c["total"], c["name"]))


def finish_counts(polishes: list[dict]) -> list[dict]:
    counts = Counter(f for p in polishes for f in p["finishes"])
    return [{"finish": f, "count": n} for f, n in counts.most_common()]


def checks(polishes: list[dict]) -> list[dict]:
    """Things in the sheet that look like typos."""
    found = []
    for p in polishes:
        product = p["product"]
        if not product:
            found.append({"name": p["name"], "message": "Not found in Mooncat's store"})
            continue
        if not p["exact"]:
            found.append({"name": p["name"], "message": f"Mooncat spells it “{product['title']}”"})
        if p["price"] and p["price"] != product["price"]:
            found.append({
                "name": p["name"],
                "message": f"Price is ${p['price']:.2f} in the sheet and ${product['price']:.2f} in the store",
            })
    names = Counter(slug(p["name"]) for p in polishes)
    found += [{"name": n, "message": f"Listed {c} times"} for n, c in names.items() if c > 1]
    return found
