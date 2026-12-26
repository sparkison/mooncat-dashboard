"""Reads the collection from a link-shared Google Sheet.

Tabs are recognised by their headers, so a new yearly tab laid out like "2026" is picked up by itself.
"""
import csv
import io
import re

import httpx

BASE = "https://docs.google.com/spreadsheets/d"
SHEET_ID = re.compile(r"/spreadsheets/d/([A-Za-z0-9_-]{20,})")
TAB = re.compile(r'items\.push\(\{name: "((?:[^"\\]|\\.)*)".*?gid: "(\d+)"', re.S)


class SheetError(Exception):
    pass


def sheet_id(url: str) -> str | None:
    m = SHEET_ID.search(url)
    return m[1] if m else None


def fetch(client: httpx.Client, url: str) -> dict:
    sid = sheet_id(url)
    if not sid:
        raise SheetError("That doesn't look like a Google Sheets link")
    page = client.get(f"{BASE}/{sid}/htmlview")
    if page.status_code != 200 or "accounts.google.com" in str(page.url):
        raise SheetError("Couldn't open the sheet. Is it shared as “anyone with the link can view”?")
    tabs = TAB.findall(page.text)
    if not tabs:
        raise SheetError("Couldn't find any tabs in the sheet")
    result: dict = {"polishes": [], "stamping": [], "plates": []}
    for name, gid in tabs:
        res = client.get(f"{BASE}/{sid}/export", params={"format": "csv", "gid": gid})
        if res.status_code != 200 or "text/csv" not in res.headers.get("content-type", ""):
            raise SheetError(f"Couldn't read the “{name}” tab")
        kind, rows = parse_tab(name, res.content.decode("utf-8"))
        if kind:
            result[kind] += rows
    if not result["polishes"]:
        raise SheetError("No polishes found: expected a tab with Name, Type, Price, Discount, Total and Review columns")
    return result


def parse_tab(tab: str, text: str) -> tuple[str | None, list[dict]]:
    rows = list(csv.reader(io.StringIO(text)))
    for i, row in enumerate(rows[:10]):
        header = [c.strip().lower() for c in row]
        records = [dict(zip(header, (c.strip() for c in r), strict=False)) for r in rows[i + 1:]]
        if "maniology plate" in header:
            return "plates", [
                {"name": r["maniology plate"], "number": r.get("number", ""), "tab": tab}
                for r in records if r["maniology plate"]
            ]
        if {"name", "price", "total"} <= set(header):
            kind = "polishes" if "review" in header else "stamping"
            return kind, [_purchase(r, tab) for r in records if r["name"]]
    return None, []


def _purchase(r: dict, tab: str) -> dict:
    price, discount = money(r["price"]), money(r.get("discount", ""))
    return {
        "name": r["name"],
        "type": r.get("type", ""),
        "price": price,
        "discount": discount,
        "total": money(r["total"]) if r["total"] else round(price - discount, 2),
        "rating": rating(r.get("review", "")),
        "tab": tab,
    }


def money(text: str) -> float:
    cleaned = re.sub(r"[^\d.\-]", "", text)
    try:
        return round(float(cleaned), 2)
    except ValueError:
        return 0.0


def rating(text: str) -> int | None:
    """Google exports its star chips as "★★★☆☆". No stars filled in means not rated yet."""
    return text.count("★") or None
