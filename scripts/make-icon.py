from pathlib import Path

from PIL import Image, ImageOps


root = Path(__file__).resolve().parent.parent


def save_brand_image(source_name, output_name, margin, max_width):
    with Image.open(root / "assets" / source_name) as source:
        artwork = source.convert("RGBA")
    alpha = artwork.getchannel("A")
    left, top, right, bottom = alpha.point(lambda value: 255 if value >= 16 else 0).getbbox()
    artwork = artwork.crop((left - margin, top - margin, right + margin, bottom + margin))
    artwork.thumbnail((max_width, max_width), Image.Resampling.LANCZOS)
    artwork.save(root / "app" / output_name, optimize=True)


save_brand_image("callmont-mark.png", "brand-mark.png", 2, 680)
save_brand_image("callmont-wordmark.png", "wordmark.png", 16, 960)

with Image.open(root / "assets" / "callmont-icon.png") as source:
    artwork = ImageOps.exif_transpose(source).convert("RGBA")

artwork.resize((512, 512), Image.Resampling.LANCZOS).save(root / "app" / "icon.png", optimize=True)
artwork.save(
    root / "assets" / "icon.ico",
    sizes=[(size, size) for size in (16, 20, 24, 32, 40, 48, 64, 128, 256)],
)
