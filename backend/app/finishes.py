"""One vocabulary for finishes, shared by the sheet's free-text "Type" column and the store's tags."""
import re

# (name, pattern); patterns also absorb the sheet's variants, e.g. "Flakie", "Holgraphic"
FINISHES = [
    ("Magnetic", r"magnetic"),
    ("Multichrome", r"multi-?chrome"),
    ("Colorshift", r"colou?r-?shift"),
    ("Thermal", r"thermal"),
    ("Solar", r"solar"),
    ("Holographic", r"hol[a-z]*graphic"),
    ("Glitter", r"glitter"),
    ("Flakies", r"flakies?"),
    ("Shimmer", r"shimmer"),
    ("Creme", r"cr[eè]me|cream"),
    ("Metallic", r"metallic"),
    ("Matte", r"matte"),
    ("Glow in the dark", r"glow[- ]in[- ]the[- ]dark"),
    ("Topper", r"topper"),
]
_COMPILED = [(name, re.compile(rf"(?<![a-z])(?:{pattern})(?![a-z])", re.I)) for name, pattern in FINISHES]


def parse(text: str) -> list[str]:
    return [name for name, pattern in _COMPILED if pattern.search(text)]
