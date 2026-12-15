"""Finder layout for dmgbuild. Coordinates are in points."""
from PIL import Image, ImageDraw

files = ["mac/CMComp.app"]
icon = "mac/CMComp.app/Contents/Resources/CMComp.icns"
symlinks = {"Applications": "/Applications"}
icon_locations = {"CMComp.app": (148, 146), "Applications": (452, 146)}
window_rect = ((160, 160), (600, 320))
icon_size = 112
text_size = 14
format = "UDZO"
background = "output/install.png"

# A language-independent drag cue, using the map's purple and coral.
for scale, suffix in [(1, ""), (2, "@2x")]:
    canvas = Image.new("RGB", (2400, 1280), "#f5f5ff")
    pen = ImageDraw.Draw(canvas)
    for x in range(0, 601, 20):
        for y in range(0, 321, 20):
            if y < 64 or y > 256:
                pen.ellipse((4*x-4, 4*y-4, 4*x+4, 4*y+4), "#dcdcfb")
    for x, color in [(256, "#ff805f"), (274, "#aaa8ff")]:
        pen.ellipse((4*x-17, 567, 4*x+17, 601), color)
    pen.line([(1168, 584), (1376, 584)], "#5854eb", 32)
    pen.line([(1296, 504), (1376, 584), (1296, 664)], "#5854eb", 32, joint="curve")
    canvas.resize((600*scale, 320*scale), Image.Resampling.LANCZOS).save(
        f"output/install{suffix}.png"
    )
