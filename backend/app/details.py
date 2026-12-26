"""What only a product's own page has: barcode, review score, application advice, ingredients.

The page is Mooncat's to redesign, so each part is optional: a missing one is None, not an error.
"""
import html
import re

_BARCODE = re.compile(r'"barcode":"(\d{8}|\d{12,14})"')
_REVIEWS = re.compile(r'MetafieldReviews\s*=\s*\{"rating":\{[^}]*"value":"([\d.]+)"\},"rating_count":(\d+)\}')


def parse(page: str) -> dict:
    # a page can mention other products too; two different barcodes would be a guess
    barcodes = set(_BARCODE.findall(page))
    reviews = _REVIEWS.search(page)
    advice = next((p for p in _tab(page, "details") if p.lower().startswith("application:")), None)
    return {
        "barcode": barcodes.pop().zfill(14) if len(barcodes) == 1 else None,
        "rating": round(float(reviews[1]), 2) if reviews else None,
        "reviews": int(reviews[2]) if reviews else 0,
        "application": advice and advice.split(":", 1)[1].strip(),
        "ingredients": " ".join(_tab(page, "ingredients")) or None,
    }


def _tab(page: str, name: str) -> list[str]:
    """The paragraphs of one of the page's tabs, as plain text."""
    tab = re.search(rf'data-content="{name}">(.*?)</div>', page, re.S)
    paragraphs = re.split(r"</p>|<br\s*/?>", tab[1]) if tab else []
    texts = (" ".join(html.unescape(re.sub(r"<[^>]+>", " ", p)).split()) for p in paragraphs)
    return [t for t in texts if t]
