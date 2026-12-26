"""Saves the nail close-ups embedded in the Google Sheet as small thumbnails in data/swatches,
along with each one's main color (colors.json), which the rainbow sort uses.

The sheet's CSV export has no pictures, and the full download is large (170 MB), so this is run by hand
after adding pictures to the sheet. Polishes without a swatch show Mooncat's own photo.

    backend/.venv/bin/python tools/import_swatches.py path/to/sheet.xlsx
    backend/.venv/bin/python tools/import_swatches.py https://docs.google.com/spreadsheets/d/...
"""
import colorsys
import json
import sys
import tempfile
from pathlib import Path

import httpx
from openpyxl import load_workbook
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from app.collection import slug  # noqa: E402
from app.sheet import BASE, sheet_id  # noqa: E402

SIZE = 360


def main(source: str) -> None:
    out = ROOT / "data" / "swatches"
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(source)
        if sid := sheet_id(source):
            path = Path(tmp) / "sheet.xlsx"
            print("Downloading the sheet…")
            with httpx.stream("GET", f"{BASE}/{sid}/export?format=xlsx", follow_redirects=True, timeout=300) as r:
                r.raise_for_status()
                with path.open("wb") as f:
                    for chunk in r.iter_bytes():
                        f.write(chunk)
        colors_file = out / "colors.json"
        colors = json.loads(colors_file.read_text()) if colors_file.is_file() else {}
        saved = 0
        for ws in load_workbook(path).worksheets:
            for picture in ws._images:
                cell = picture.anchor._from
                name = ws.cell(row=cell.row + 1, column=1).value
                if cell.col != 1 or not name:  # pictures sit in column B; the header art doesn't count
                    continue
                key = slug(str(name))
                colors[key] = main_color(save(picture, out / f"{key}.webp"))
                saved += 1
        colors_file.write_text(json.dumps(colors, indent=1, sort_keys=True))
    print(f"Saved {saved} swatches to {out}")


def save(picture, target: Path) -> Image.Image:
    img = Image.open(picture.ref).convert("RGBA")
    if box := img.getchannel("A").getbbox():
        img = img.crop(box)
    # most pictures are a round close-up on a flat gray square: trim to the circle
    flat = Image.new("RGB", img.size, img.convert("RGB").getpixel((2, 2)))
    diff = ImageChops.difference(img.convert("RGB"), flat).convert("L").point(lambda v: 255 if v > 12 else 0)
    if box := diff.getbbox():
        img = img.crop(box)
    img.thumbnail((SIZE, SIZE))
    img.save(target, "WEBP", quality=82)
    return img


def main_color(img: Image.Image) -> str:
    """The most colorful hue in the middle of the nail, away from skin, shadow and glare."""
    small = img.convert("RGB").resize((90, 90))
    pixels = sorted((small.getpixel((x, y)) for x in range(31, 59) for y in range(25, 72)), key=sum)
    pixels = pixels[len(pixels) // 5 : len(pixels) * 17 // 20]
    hues: list[list] = [[] for _ in range(24)]
    for p in pixels:
        hues[int(colorsys.rgb_to_hsv(*(v / 255 for v in p))[0] * 24) % 24].append(p)
    weight = [sum(max(p) - min(p) for p in group) for group in hues]
    best = max(range(24), key=lambda i: weight[i] + 0.6 * (weight[i - 1] + weight[(i + 1) % 24]))
    chosen = hues[best - 1] + hues[best] + hues[(best + 1) % 24]
    return "#" + "".join(f"{sum(p[i] for p in chosen) // len(chosen):02x}" for i in range(3))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
