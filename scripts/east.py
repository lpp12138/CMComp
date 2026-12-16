"""Extract the C109 East numbered tables from the organizer's vector plan.

Source https://www.comiket.co.jp/info-c/C109/C109AppealEnclosure.pdf
Run from repository root with uv run --with pymupdf python scripts/east.py [pdf].
"""

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import pymupdf


def center(rect):
    x0, y0, x1, y1 = rect
    return (x0 + x1) / 2, (y0 + y1) / 2


def coords(*values):
    return [round(x, 2) for x in values]


def geometry(drawings, bottom):
    walls, lines = [], []
    for shape in drawings:
        rect = shape["rect"]
        ink = shape["fill"]
        if (
            not ink
            or ink[0] > 0.2
            or rect.y1 > bottom
            or min(rect.width, rect.height) < 4
        ):
            continue
        if shape["items"][0][0] == "re" or (bottom < 500 and rect.width > 20):
            walls.append(coords(rect.x0, rect.y0, rect.width, rect.height))
        elif bottom > 500 and shape["items"][0][0] == "l":
            if len(shape["items"]) == 4:
                # The tilted walls are quadrilaterals. Keep their center lines.
                points = [item[1] for item in shape["items"]]
                if abs(points[0] - points[1]) > abs(points[1] - points[2]):
                    points = points[1:] + points[:1]
                lines.append(
                    coords(
                        *((points[0] + points[1]) / 2), *((points[2] + points[3]) / 2)
                    )
                )
            elif rect.x0 < 50 and rect.y0 < 330:
                # Restroom alcoves along the left side of East 7.
                x, y, w, h = rect.x0, rect.y0, rect.width, rect.height
                walls.extend(
                    [
                        coords(x, y, w, 5.7),
                        coords(x, y, 5.7, h),
                        coords(x, y + h - 5.7, w, 5.7),
                    ]
                )
                for kind, a, b in shape["items"]:
                    if a.x > x + w - 1 and b.x == a.x:
                        walls.append(
                            coords(a.x - 5.7, min(a.y, b.y), 5.7, abs(b.y - a.y))
                        )
    return walls, lines


def locate(x, y, labels, e7, number):
    if e7:
        if y < 150 or x < 133 or (y > 490 and x > 549) or (y > 640 and x > 444):
            return "A", "东7"
        row = [v for v in labels if v[0] != "A" and (v[2] > 500) == (y > 480)]
        block, cx, _ = min(row, key=lambda v: abs(v[1] - x))
        assert abs(x - cx) < 8
        return block, "东7"
    if x < 65 or x > 950 or y < 103:
        return "ア", "东1" if number <= 39 else "东2" if number <= 56 else "东3"
    block, cx, _ = min((v for v in labels if v[0] != "ア"), key=lambda v: abs(v[1] - x))
    assert abs(x - cx) < 6
    # The page 3 legend assigns each aisle by block, including the aisles
    # straddling the structural boundaries ハ (East 2) and ス (East 2).
    return block, "东1" if block <= "シ" else "东2" if block <= "ハ" else "东3"


def extract(page, e7):
    bounds = [20, 97, 804, 801] if e7 else [20, 48, 978, 379]
    size = 11.4 if e7 else 7.75
    labels, words = [], {}
    for *bbox, text, _, _, _ in page.get_text("words"):
        if not bounds[1] <= center(bbox)[1] <= bounds[1] + bounds[3]:
            continue
        if re.fullmatch(r"[A-W]" if e7 else r"[ア-ユ]", text):
            labels.append([text, *coords(*center(bbox))])
        if re.fullmatch(r"[0-9]{2}", text):
            words[center(bbox)] = int(text)
    expected = 1014 if e7 else 2187
    assert len(words) == expected
    drawings = page.get_drawings()
    walls, lines = geometry(drawings, bounds[1] + bounds[3])
    cells = []
    numbers = defaultdict(set)
    for shape in drawings:
        rect = shape["rect"]
        if (
            shape["type"] != "s"
            or abs(rect.width - size) > 0.01
            or abs(rect.height - size) > 0.01
        ):
            continue
        x, y = center(rect)
        # Cell centers come from the vector grid; glyph positions are used for
        # matching only, to avoid text baseline drift in the rendered map.
        key = min(words, key=lambda pos: (pos[0] - x) ** 2 + (pos[1] - y) ** 2)
        assert abs(key[0] - x) < size / 3 and abs(key[1] - y) < size / 3
        n = words.pop(key)
        block, hall = locate(x, y, labels, e7, n)
        assert n not in numbers[block], (block, n)
        numbers[block].add(n)
        cells.append([block, n, *coords(x, y), hall])
    assert not words and len(cells) == expected
    assert len(labels) == (25 if e7 else 39)
    assert set(numbers) == {label[0] for label in labels}
    for block, ids in sorted(numbers.items()):
        unused = {89, 90, 91, 92} if block == "ア" else set()
        assert ids == set(range(1, max(ids) + 1)) - unused, (block, sorted(ids))
    print(
        page.number + 1,
        len(cells),
        {block: len(ids) for block, ids in sorted(numbers.items())},
    )
    return dict(
        bounds=bounds,
        cells=sorted(cells),
        size=size,
        labels=labels,
        walls=walls,
        lines=lines,
    )


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    with pymupdf.open(
        sys.argv[1] if len(sys.argv) > 1 else root / ".cache/ref/plan.pdf"
    ) as pdf:
        data = {"e123": extract(pdf[2], False), "e7": extract(pdf[3], True)}
    (root / "src/east.json").write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
