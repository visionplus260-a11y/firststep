"""Make the app icons from the round logo and a small cover for the entry page.

python -I make_icons.py <logo-round.jpg> <cover.jpg> <out_icons_dir>
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

logo_path, cover_path, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)

logo = Image.open(logo_path).convert("RGB")
w, h = logo.size
# the logo is a circle on black corners: cut a perfect circle, corners become transparent
mask = Image.new("L", (w * 4, h * 4), 0)
ImageDraw.Draw(mask).ellipse((0, 0, w * 4 - 1, h * 4 - 1), fill=255)
mask = mask.resize((w, h), Image.LANCZOS)
circle = logo.copy()
circle.putalpha(mask)

# a navy taken from just inside the ring, for the maskable icon background
navy = logo.getpixel((int(w * 0.10), int(h * 0.50)))


def square(size, ratio, bg=None):
    """logo circle centred on a square: ratio = share of the square the circle covers"""
    canvas = Image.new("RGBA", (size, size), bg or (0, 0, 0, 0))
    d = int(size * ratio)
    c = circle.resize((d, d), Image.LANCZOS)
    canvas.alpha_composite(c, ((size - d) // 2, (size - d) // 2))
    return canvas


square(192, 1.0).save(out / "icon-192.png")
square(512, 1.0).save(out / "icon-512.png")
# maskable: full-bleed navy, logo inside the safe zone (about 66%)
square(512, 0.66, navy + (255,)).save(out / "icon-maskable-512.png")
# iOS draws its own rounded corners and wants no transparency
square(180, 0.86, navy + (255,)).convert("RGB").save(out / "apple-touch-icon.png")
square(32, 1.0).save(out / "favicon-32.png")

cover = Image.open(cover_path).convert("RGB")
cw = 360
cover = cover.resize((cw, int(cover.height * cw / cover.width)), Image.LANCZOS)
cover.save(out / "cover-small.jpg", quality=82, optimize=True)
print("icons ok, navy =", navy)
