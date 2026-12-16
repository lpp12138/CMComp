"""Generate C109's offline company map and cuts from the official pamphlet."""

from io import BytesIO
import json
import sys
from pathlib import Path

import pymupdf
from PIL import Image

SOURCE = "https://www.comiket.co.jp/info-a/C109/C109kigyou/C109_Kigyou_Booth_Pamphlet.pdf"
OUTPUT = Path(__file__).resolve().parents[1] / ".cmcomp/exports/corporate.json"
SCALE = 1.4
# Tiny booths are marked by leader lines in the PDF. Assign the numbers
# following those lines, in reading order for each row of squares.
CALLOUTS = {
    10: ("1931", "1932", "1933", "1923", "1922", "1921", "1914", "1913", "1912", "1911"),
    11: ("1941", "1942", "1943"),
    12: ("2916", "2915", "2914", "2913", "2912", "2911", "911", "912", "913"),
}
WEST = {(72, 131, 196), (242, 150, 0), (150, 197, 25), (233, 84, 93), (144, 92, 162)}
SOUTH = {
    (151, 198, 25),
    (234, 84, 93),
    (243, 152, 0),
    (238, 135, 180),
    (0, 175, 236),
    (145, 93, 163),
    (73, 132, 197),
    (0, 176, 151),
}


def names(page):
    """Match table numbers with the name spans to their right, including wraps."""
    rows = {}
    spans = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                x, y = (v * SCALE for v in span["origin"])
                if y < 610 or span["size"] * SCALE > 11:
                    continue
                text = span["text"].strip().replace("ﬀ", "ff").replace("ﬂ", "fl")
                if text.isdigit() and len(text) in (3, 4):
                    rows[text] = (x, y)
                elif text:
                    spans.append((x, y, text))
    result = {}
    for number, (x, y) in rows.items():
        parts = sorted((round(b - y), a, t) for a, b, t in spans if 31 < a - x < 176 and -2 < b - y < 13)
        result[number] = "".join((" " if dy > 6 else "") + t for dy, _, t in parts)
    return result


def group(doc, west):
    start = 10 if west else 12
    directory = names(doc[start])
    hall = "西3·4" if west else "南3·4"
    labels = (
        [(570, 750, "西3"), (1008, 490, "西4"), (737, 383, "问讯处"), (218, 109, "学校展示")]
        if west
        else [(346, 64, "南4"), (361, 781, "南3"), (197, 1009, "少女区"), (480, 1094, "问讯处")]
    )
    booths = {}
    obstacles = []
    outline = []
    for n in [10, 11] if west else [12]:
        page = doc[n - 1]
        offset = page.rect.width if n == 11 else 0
        numbers = {
            (x0 + x1, y0 + y1): text
            for x0, y0, x1, y1, text, *_ in page.get_text("words")
            if text in directory and (n != 11 or y0 < 320)
        }
        tiny = []
        for drawing in page.get_drawings():
            color = tuple(round(c * 255) for c in (drawing["fill"] or []))
            path = drawing["items"]
            r = drawing["rect"]
            if n == 11 and (r.x0 < 0 or r.x0 > 289 or r.y0 > 320):
                continue
            if color in {(234, 245, 252), (240, 246, 223)}:
                outline = [[round(v * SCALE, 1) for v in item[1]] for item in path]
            rect = [round(v * SCALE, 1) for v in (r.x0 + offset, r.y0, r.width, r.height)]
            if color in {(165, 162, 161), (165, 163, 162)}:
                obstacles.append(rect)
            if len(path) == 10 and color in {(231, 82, 151), (232, 82, 152)}:
                x, y, w, h = rect
                labels.append((round(x + w / 2), round(y + h / 2), "↔" if w > h else "↕"))
            if len(path) != 8 or color not in (WEST if west else SOUTH):
                continue
            if r.width * SCALE < 15:
                tiny.append(rect)
                continue
            (space,) = {t for (x, y), t in numbers.items() if (x / 2, y / 2) in r}
            booths[space] = rect
        tiny.sort(key=lambda r: (round(r[1]), r[0]))
        booths.update(zip(CALLOUTS[n], tiny, strict=True))

    if booths.keys() != directory.keys() or not all(directory.values()):
        raise ValueError(f"Map and directory differ: {booths.keys() ^ directory.keys()}")
    return {
        "id": "w34" if west else "s34",
        "name": "西 3·4" if west else "南 3·4",
        "width": 1250 if west else 680,
        "height": 1179,
        "outline": outline,
        "obstacles": obstacles,
        "labels": [{"x": x, "y": y, "text": text} for x, y, text in labels],
        "booths": [
            {"hall": hall, "space": s, "x": x, "y": y, "w": w, "h": h, "name": directory[s]}
            for s, (x, y, w, h) in sorted(booths.items(), key=lambda item: int(item[0]))
        ],
    }


def export_cuts(doc, groups):
    """Match the number printed over each cut, independent of PDF object order."""
    spaces = {b["space"] for g in groups for b in g["booths"]}
    cuts = {}
    for page in doc.pages(15, 37):
        numbers = [(w[1], w[4]) for w in page.get_text("words") if 30 < w[0] < 40 and w[4] in spaces]
        for image in page.get_image_info(xrefs=True):
            _, top, right, _ = image["bbox"]
            if 195 < right < 200:
                space, = [s for y, s in numbers if abs(top - y) < 2]
                cuts[space] = image["xref"]
    if cuts.keys() != spaces:
        raise ValueError(f"Missing company cuts: {spaces - cuts.keys()}")
    folder = OUTPUT.parent / "companies/C109"
    folder.mkdir(parents=True, exist_ok=True)
    for space, xref in cuts.items():
        with Image.open(BytesIO(doc.extract_image(xref)["image"])) as cut:
            cut.save(folder / f"{space}.webp", quality=90)


if __name__ == "__main__":
    with pymupdf.open(sys.argv[1]) as doc:
        data = {"source": SOURCE, "groups": [group(doc, True), group(doc, False)]}
        export_cuts(doc, data["groups"])
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
