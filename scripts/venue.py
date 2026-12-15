"""Generate the vector basemap from the two official floor plans in docs/venue.md.

Usage: python3 scripts/venue.py wheelchair_j_facility.pdf C109AppealEnclosure.pdf
Only used when updating the floor plans. No network access or PDF renderer in the app.
"""

import json
import sys
from pathlib import Path

import pymupdf

source, event = map(pymupdf.open, sys.argv[1:3])
plans = [event[1].get_drawings(), *(page.get_drawings() for page in source)]
geometry = []


def ids(*pairs):
    return [
        i
        for v in pairs
        for i in (range(v[0], v[1] + 1) if isinstance(v, tuple) else [v])
    ]


def panel(
    floor,
    key,
    page,
    registration,
    selection,
    *,
    base=(),
    void=(),
    clip=None,
    context=False,
):
    # Paired anchors (PDF points -> map metres), selected on outer wall corners.
    x0, y0, x1, y1, left, top, right, bottom = registration
    sx, sy = (right - left) / (x1 - x0), (bottom - top) / (y1 - y0)

    def xy(p):
        return f"{left + (p.x - x0) * sx:.2f} {top + (p.y - y0) * sy:.2f}"

    def path(d):
        segments = []
        prior = None
        for kind, *points in d["items"]:
            if kind == "re":
                r = points[0]
                segments.append(f"M{xy(r.tl)}L{xy(r.tr)}L{xy(r.br)}L{xy(r.bl)}Z")
                prior = None
            elif kind == "qu":
                q = points[0]
                segments.append(f"M{xy(q.ul)}L{xy(q.ur)}L{xy(q.lr)}L{xy(q.ll)}Z")
                prior = None
            else:
                if points[0] != prior:
                    segments.append("M" + xy(points[0]))
                segments.append(
                    ("C" if kind == "c" else "L") + " ".join(map(xy, points[1:]))
                )
                prior = points[-1]
        if d["closePath"] and prior is not None:
            segments.append("Z")
        return "".join(segments)

    groups = {k: [] for k in ("base", "void", "wall", "fine")}
    for i in selection:
        d = plans[page][i]
        ink = d["color"] or d["fill"]
        if i in base:
            layer = "base"
        elif i in void:
            layer = "void"
        elif d["type"] == "s" and ink and max(ink) < 0.28:
            layer = "wall" if d["width"] >= 1 else "fine"
        elif d["type"] == "f" and d["fill"] and 0.92 < min(d["fill"]) < 0.96:
            layer = "void"
        else:
            continue
        groups[layer].append(path(d))
    geometry.append(
        dict(
            floor=floor,
            key=key,
            clip=clip,
            context=context,
            **{k: "".join(v) for k, v in groups.items() if v},
        )
    )


# The C109 guide's page 2 uses a common frame for the East 1–8, West 1–2
# and South 1–2 wings. Preserve the surrounding plazas, service roads and
# overpass abutments without carrying over printed arrows, logos or legends.
site = (0, 0, 600, 600, -49, -49, 651, 651)
panel(
    1,
    "site",
    0,
    site,
    ids(
        351,
        366,
        (372, 383),
        385,
        386,
        (392, 395),
        (397, 403),
        454,
        463,
        465,
        467,
        468,
        469,
        521,
        562,
        683,
        686,
        687,
        689,
        690,
        691,
        693,
        694,
        695,
        696,
        729,
        730,
        731,
        732,
    ),
    clip=[0, 0, 867, 556],
    context=True,
)
panel(1, "queue", 0, site, ids(346, 348), base=[346, 348], clip=[0, 0, 870, 560])
panel(
    1,
    "east",
    2,
    (254, 468, 541, 565, 220, 271, 495, 375),
    ids(13, (195, 286), (320, 333), (350, 355)),
    base=[13],
)
panel(
    1,
    "eastAnnex",
    2,
    (45, 604, 177, 735, 23, 395, 147, 517),
    ids((356, 361), (364, 370), 374),
    base=[356, 358, 360],
)
panel(
    1,
    "west",
    3,
    (255, 483, 494, 665, 624, 194, 817, 344),
    ids((7, 77)),
    base=[7],
    void=[8],
)
panel(1, "south", 4, (40, 574, 144, 756, 739, 25, 823, 170), ids((1, 88)), base=[7, 8])
panel(
    1,
    "conference",
    1,
    (159, 438, 330, 618, 593, 356, 795, 546),
    ids((182, 284), 730),
    base=[182],
)
# 1F restaurant section is an inset in the facility PDF.
panel(
    1, "restaurant", 1, (22, 448, 114, 547, 550, 367, 597, 416), ids((3, 11)), base=[3]
)

# Upper Galleria plan is offset on the page. Match the same East 1–3 wall ends.
panel(
    2,
    "eastGallery",
    2,
    (212, 284, 498, 338, 220, 374, 495, 422),
    ids((1, 12), (14, 194)),
    base=[1, 10, 11, 12],
    clip=[142, 264, 559, 474],
)
panel(
    2,
    "foyer",
    1,
    (146, 264, 217, 221, 625, 371, 684, 318),
    ids((12, 179)),
    base=[12, 16],
    clip=[538, 216, 810, 506],
)
panel(
    2,
    "southDeck",
    4,
    (169, 443, 273, 644, 739, 25, 823, 168),
    ids((90, 138)),
    base=[90, 91],
    void=[92],
)
panel(
    3,
    "southDining",
    4,
    (309, 289, 413, 490, 739, 25, 823, 168),
    ids((140, 187)),
    base=[140, 141],
    void=[142],
)
# West 4F and South 4F use the same structural columns as their 1F views.
panel(
    4,
    "westRoof",
    3,
    (132, 283, 314, 471, 624, 194, 771, 345),
    ids((1, 6), (78, 169)),
    base=[2, 5],
)
panel(
    4,
    "southRoof",
    4,
    (452, 125, 557, 324, 739, 25, 823, 168),
    ids((192, 289)),
    base=[192],
)

out = Path(__file__).resolve().parents[1] / "src" / "venuePaths.json"
out.write_text(json.dumps(geometry, ensure_ascii=False, separators=(",", ":")) + "\n")
