from pathlib import Path

from PIL import Image, ImageChops, ImageOps


root = Path(__file__).resolve().parent.parent

with Image.open(root / "assets" / "callmont.jpg") as source:
    logo = ImageOps.exif_transpose(source).convert("RGB")
    profile = source.info.get("icc_profile")
    red, green, blue = logo.split()
    cyan = ImageChops.darker(ImageChops.subtract(green, red), ImageChops.subtract(blue, red))
    visible = cyan.point(lambda strength: 255 if strength >= 72 else 0)
    left, top, right, bottom = visible.getbbox()
    # Keep the original mark and black background with enough margin for small icons.
    side = round(max(right - left, bottom - top) / 0.76)
    start_x = (left + right - side) // 2
    start_y = (top + bottom - side) // 2
    artwork = logo.crop((start_x, start_y, start_x + side, start_y + side))

artwork.resize((512, 512), Image.Resampling.LANCZOS).save(
    root / "app" / "icon.png", optimize=True, icc_profile=profile
)
artwork.save(
    root / "assets" / "icon.ico",
    sizes=[(size, size) for size in (16, 20, 24, 32, 40, 48, 64, 128, 256)],
)
