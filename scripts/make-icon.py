from pathlib import Path

from PIL import Image, ImageDraw


root = Path(__file__).resolve().parent.parent
unit = 32
canvas = Image.new("RGBA", (unit * unit, unit * unit))
pen = ImageDraw.Draw(canvas)
cyan = "#8ee6eb"
ink = "#13222a"
pen.rounded_rectangle((0, 0, unit * unit - 1, unit * unit - 1), radius=8 * unit, fill=cyan)
segments = [
    [(7, 12), (7, 7), (12, 7)],
    [(20, 7), (25, 7), (25, 12)],
    [(7, 20), (7, 25), (12, 25)],
    [(25, 20), (25, 25), (20, 25)],
    [(11, 13), (21, 13)],
    [(16, 13), (16, 21)],
]
radius = 0.925 * unit
for points in segments:
    scaled = [(x * unit, y * unit) for x, y in points]
    pen.line(scaled, fill=ink, width=round(radius * 2), joint="curve")
    for x, y in scaled:
        pen.ellipse((x - radius, y - radius, x + radius, y + radius), fill=ink)

icon = canvas.resize((256, 256), Image.Resampling.LANCZOS)
icon.save(root / "app" / "icon.png")
icon.save(root / "assets" / "icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
