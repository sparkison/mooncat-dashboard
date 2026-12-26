"""Mooncat's catalog, from the public product feed every Shopify store has (/products.json)."""
import html
import json
import re
import subprocess
import time
from collections.abc import Callable
from typing import NamedTuple

from . import finishes, shades

USER_AGENT = "collection-tracker/1.0"
PAGE_SIZE = 250
MAX_PAGES = 20
SET_TAGS = {"bundle", "bundle:product", "product-bundle", "collection-set"}
# Bundles are not always tagged; no single bottle costs this much.
SET_PRICE = 24
CARE = re.compile(r"\b(base coat|top coat|nail elixir)\b", re.I)

# "collection:" tags that are store shelves (finishes, sales, promos) rather than a themed release
SHELVES = {
    "everything", "all-products", "trending-now", "whats-new", "best-seller", "dearly-departed", "shimmer",
    "magnetic", "holographic", "thermal", "solar", "glitter", "multichrome", "flakie", "creme", "matte", "topper",
    "glow-in-the-dark", "nail-care", "nail-tool", "top-&-base-coats", "night-owl", "return-of-the-faves",
    "witching-hour",
}
SMALL_WORDS = {"of", "in", "a", "the", "to", "is", "and", "before"}


class StoreError(Exception):
    def __init__(self, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class Response(NamedTuple):
    status: int
    retry_after: str
    body: bytes


def curl(url: str) -> Response:
    """Mooncat's host answers Python's HTTP clients with 429 whatever the rate, but accepts curl."""
    try:
        # no shell, and the address only comes from this server's own settings
        run = subprocess.run(  # noqa: S603
            ["curl", "--silent", "--show-error", "--globoff", "--location", "--max-redirs", "5", "--compressed",  # noqa: S607
             "--proto", "=http,https", "--max-time", "30", "--user-agent", USER_AGENT,
             "--write-out", r"\n%{http_code} %header{retry-after}", "--url", url],
            capture_output=True, timeout=40, check=False,
        )
    except FileNotFoundError as e:
        raise StoreError("curl isn't installed, and the store check needs it") from e
    except subprocess.TimeoutExpired as e:
        raise StoreError("Mooncat's store took too long to answer") from e
    if run.returncode:
        reason = run.stderr.decode(errors="replace").strip() or f"curl error {run.returncode}"
        raise StoreError(f"Couldn't reach Mooncat's store: {reason}")
    body, _, trailer = run.stdout.rpartition(b"\n")
    status, _, retry_after = trailer.decode().partition(" ")
    return Response(int(status), retry_after.strip(), body)


def fetch(base_url: str, get: Callable[[str], Response] = curl) -> list[dict]:
    products: dict[int, dict] = {}
    for page in range(1, MAX_PAGES + 1):
        res = get(f"{base_url}/products.json?limit={PAGE_SIZE}&page={page}")
        if res.status == 429:
            raise StoreError("Mooncat's store isn't taking requests from the dashboard right now",
                             int(res.retry_after) if res.retry_after.isdigit() else 60)
        if res.status != 200:
            raise StoreError(f"Mooncat's store answered with status {res.status}")
        try:
            batch = json.loads(res.body)["products"]
        except (ValueError, KeyError, TypeError) as e:
            raise StoreError("Mooncat's product feed wasn't in the expected format") from e
        products.update((p["id"], parse_product(p, base_url)) for p in batch if p.get("variants"))
        if len(batch) < PAGE_SIZE:
            return list(products.values())
        time.sleep(1)
    raise StoreError("Mooncat's product feed is longer than expected")


def parse_product(p: dict, base_url: str) -> dict:
    tags = p.get("tags") or []
    variants = p["variants"]
    price = min(float(v["price"]) for v in variants)
    colors = sorted({t[6:] for t in tags if t.startswith("color:")})
    description = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", p.get("body_html") or "")).split())
    finish_tags = " ".join(t.removeprefix("finish:") for t in tags if not t.startswith("collection:"))
    images = [i["src"] for i in p.get("images") or []]
    return {
        "id": p["id"],
        "title": p["title"].strip(),
        "url": f"{base_url}/products/{p['handle']}",
        "kind": kind(p["title"], p.get("product_type") or "", tags, price),
        "price": price,
        "available": any(v["available"] for v in variants),
        "image": images[0] if images else None,
        "published_at": p.get("published_at"),
        "colors": colors,
        "color": shades.from_description(description) or shades.from_tags(colors),
        "finishes": finishes.parse(finish_tags),
        "collections": sorted({name for t in tags if (name := collection_name(t))}),
        # Mooncat's own stock labels
        "retired": "status:discontinued" in tags,
        "no_restock": "status:no-restock" in tags,
        "low_stock": "low-stock" in tags,
        "best_seller": "best-seller" in tags or "collection:best-seller" in tags,
    }


def kind(title: str, product_type: str, tags: list[str], price: float) -> str:
    if product_type.lower() not in ("nail polishes", "nail polish"):
        return "other"
    if SET_TAGS & set(tags) or price > SET_PRICE:
        return "set"
    return "care" if CARE.search(title) else "polish"


def collection_name(tag: str) -> str | None:
    if tag.startswith("collection:"):
        slug = tag.removeprefix("collection:").removesuffix("-set")
    elif tag.endswith("-collection"):
        slug = tag.removesuffix("-collection")
    else:
        return None
    if slug in SHELVES or "bundle" in slug or slug.lower().startswith("xtra"):
        return None
    words = slug.split("-")
    return " ".join(
        w.upper() if w == "ii" else w if i and w in SMALL_WORDS else w.capitalize() for i, w in enumerate(words)
    )
