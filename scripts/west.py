"""Extract West and South halls from page 5 of the C109 Appeal enclosure.

Source: https://www.comiket.co.jp/info-c/C109/C109AppealEnclosure.pdf
Run: uv run --with pymupdf python scripts/west.py .cache/ref/plan.pdf
All points use the page's top-left origin. Only numbered physical tables
are exported. Day restrictions and a/b suffixes are handled by the app.
"""

from collections import defaultdict
import json
from pathlib import Path
import re
import sys

import pymupdf


def center(rect):
    return (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2


def coords(*values):
    return [round(v, 2) for v in values]


def plan(bounds):
    return dict(bounds=bounds, size=5.89, cells=[], labels=[], walls=[], lines=[])


def locate(x, y, n, labels):
    # South has horizontal islands lettered in the break between the
    # rightmost two segments. The perimeter belongs to 'a' in both halls.
    if y < 600:
        for block, _, ly in labels:
            if block != "a" and abs(y - ly) < 4 and 535 < x < 705:
                return block, "南2" if block <= "j" else "南1"
        return "a", "南2" if n <= 32 else "南1"

    # West has vertical islands. The dotted aisle divides the top and
    # bottom blocks; perimeter tables 58–61 sit below the short islands.
    hall = "西1" if x < 430 else "西2"
    if 720 < y < 1115 and not (838 < y < 846 and 298 < x < 562):
        for block, lx, ly in labels:
            if block not in "あめ" and abs(x - lx) < 4 and (ly < 915) == (y < 915):
                return block, hall
    return ("め" if hall == "西1" else "あ"), hall


def extract(page):
    west = plan([115, 667, 630, 492])
    south = plan([477, 52, 288, 498])
    numbers = {}
    for word in page.get_text("words"):
        x, y = center(word)
        text = word[4]
        if re.fullmatch(r"[0-9]{2}", text):
            numbers[round(x), round(y)] = int(text)
        elif re.fullmatch("[a-tあ-め]", text):
            target = south if y < 600 else west
            target["labels"].append([text, *coords(x, y)])

    for path in page.get_drawings():
        rect = path["rect"]
        x, y = center(rect)
        target = south if y < 600 else west
        left, top, width, height = target["bounds"]
        if not (left <= x <= left + width and top <= y <= top + height):
            continue
        kind = path["items"][0][0]
        if kind == "re" and path["type"] == "s":
            # Numerals can sit off-center; snap to the vector table frame.
            assert all(abs(v - target["size"]) < .02 for v in (rect.width, rect.height))
            matches = [
                (i, j)
                for i in range(round(x) - 2, round(x) + 3)
                for j in range(round(y) - 2, round(y) + 3)
                if (i, j) in numbers
            ]
            assert len(matches) == 1, (x, y, matches)
            n = numbers.pop(matches[0])
            block, hall = locate(x, y, n, target["labels"])
            target["cells"].append([block, n, *coords(x, y), hall])
        elif kind == "re" and path["fill"][0] < .2:
            target["walls"].append(coords(rect.x0, rect.y0, rect.width, rect.height))
        elif kind == "l" and path["type"] == "s" and rect.width > 80:
            target["lines"].append(coords(*rect))
        elif kind == "l" and abs(rect.y0 - 290.335) < .01:
            # Two notched columns beside the South cross-aisle.
            edge = rect.x0 if x < 620 else rect.x1 - 2.945
            for origin in (rect.y0, rect.y1 - 2.945):
                target["walls"].append(coords(rect.x0, origin, rect.width, 2.945))
            target["walls"].append(coords(edge, rect.y0, 2.945, rect.height))

    assert not numbers
    for target, total, blocks in ((south, 900, 20), (west, 1506, 34)):
        assigned = defaultdict(set)
        target["cells"].sort()
        for block, n, _, _, _ in target["cells"]:
            assert n not in assigned[block]
            assigned[block].add(n)
        assert len(target["cells"]) == total and len(assigned) == blocks
        for block, values in assigned.items():
            missing = set(range(1, max(values) + 1)) - values
            assert missing == {"あ": {16, 17, 18, 19, 20, 21, 35}, "め": {20}}.get(block, set())
    return {"w12": west, "s12": south}


if __name__ == "__main__":
    with pymupdf.open(sys.argv[1]) as doc:
        halls = extract(doc[4])
    output = Path(__file__).resolve().parents[1] / "src/west.json"
    output.write_text(json.dumps(halls, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
