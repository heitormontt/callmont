from pathlib import Path

from PIL import Image


root = Path(__file__).resolve().parent.parent

with Image.open(root / "assets" / "callmont.png") as source:
    logo = source.convert("RGBA")
    visible = logo.getchannel("A").point(lambda alpha: 255 if alpha >= 16 else 0)
    left, top, right, bottom = visible.getbbox()
    side = max(right - left, bottom - top) + 32
    center_x = (left + right) // 2
    center_y = (top + bottom) // 2
    start_x = center_x - side // 2
    start_y = center_y - side // 2
    artwork = logo.crop((start_x, start_y, start_x + side, start_y + side))

artwork.resize((512, 512), Image.Resampling.LANCZOS).save(root / "app" / "icon.png", optimize=True)
artwork.save(
    root / "assets" / "icon.ico",
    sizes=[(size, size) for size in (16, 20, 24, 32, 40, 48, 64, 128, 256)],
)
