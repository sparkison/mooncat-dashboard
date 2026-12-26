"""A representative color for a store product, for the rainbow sort.

A third of Mooncat's polishes have no color tag, but nearly every description names the color
("a deep cranberry red lacquer"), usually more precisely than the tag does.
"""
import re

COLORS = {
    # reds, pinks
    "red": "#c62828", "crimson": "#b01030", "cranberry": "#9b1535", "burgundy": "#6d1a2d", "maroon": "#6b1c24",
    "wine": "#6b2037", "berry": "#8e2457", "terracotta": "#c0573a", "rust": "#a4451f", "pink": "#e667a8",
    "magenta": "#c9238e", "fuchsia": "#d1289b", "rose": "#d9708a", "blush": "#eeb5b5", "salmon": "#f08a76",
    # oranges, yellows, browns
    "coral": "#f4694f", "orange": "#ef6c00", "tangerine": "#f28118", "peach": "#f8b38a", "apricot": "#f5a765",
    "copper": "#b06a3b", "bronze": "#96682f", "amber": "#e39a1c", "gold": "#c9a227", "golden": "#c9a227",
    "yellow": "#f2c230", "mustard": "#c99a1e", "brown": "#7a4a2b", "chocolate": "#523020", "tan": "#c49a6c",
    "beige": "#d9c4a5", "nude": "#d8b09a", "champagne": "#e3cfa4", "taupe": "#8f7d70",
    # greens
    "chartreuse": "#a8c81e", "lime": "#9bd41c", "olive": "#6f7328", "moss": "#5f7a34", "sage": "#93a78a",
    "green": "#2e8b57", "emerald": "#0f8a5a", "jade": "#1f9a72", "celadon": "#a5cfb0", "mint": "#96dcbc",
    "seafoam": "#8fd9c4",
    # blues
    "teal": "#12807f", "turquoise": "#22b5b0", "aqua": "#2cc0c6", "cyan": "#22b8d6", "blue": "#2f6fd0",
    "cobalt": "#1f49c0", "navy": "#1b2a5c", "sapphire": "#1d45a8", "cerulean": "#2a86c8", "denim": "#4a6d99",
    "periwinkle": "#8590e6", "indigo": "#3b2fa0",
    # purples
    "violet": "#7a3fd0", "purple": "#7b3fb5", "lavender": "#b39ae0", "lilac": "#c3a2de", "amethyst": "#8a4fc0",
    "plum": "#5e2a5c", "mauve": "#a9748f", "eggplant": "#42204a", "orchid": "#c070cc",
    # neutrals
    "white": "#f5f5f5", "ivory": "#f3eee2", "cream": "#f3e9d2", "silver": "#c0c0c0", "gray": "#808080",
    "grey": "#808080", "charcoal": "#3d3d40", "black": "#111111",
}
_WORD = re.compile(rf"\b({'|'.join(COLORS)})\b")
_NOUN = r"(?:lacquer|topper|tincture|brew|elixir|polish|jelly)"
_PHRASE = re.compile(rf"\b(?:an?|of)\s((?:(?!\b{_NOUN}\b)[^.!?]){{0,110}}?)\b{_NOUN}\b")
_SHIFT = re.compile(r"\bshifts? (?:between|from)\b([^.!?]{0,90})")


def from_description(text: str) -> str | None:
    text = text.lower()
    for phrase in _PHRASE.findall(text):
        # "black to deep plum", "black-to-red": sort by where it starts
        for part in re.split(r"[\s-]to[\s-]", phrase):
            if words := _WORD.findall(part):
                return COLORS[words[-1]]  # "cranberry red", "reddish pink": the last word is the color
    if (shift := _SHIFT.search(text)) and (words := _WORD.findall(shift[1])):
        return COLORS[words[0]]
    return None


def from_tags(colors: list[str]) -> str | None:
    return next((COLORS[c] for c in colors if c in COLORS), None)
