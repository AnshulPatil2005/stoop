"""Draws the PNG icons (home screen, notifications) from the same shapes as
public/favicon.svg: a door on a step, with a warm doorknob. Run from the repo
root: python scripts/make-icons.py"""

from PIL import Image, ImageDraw

PAPER = (246, 244, 238, 255)
INK = (28, 27, 25, 255)
ACCENT = (178, 58, 22, 255)


def door(size: int, background: bool = True, mono: bool = False) -> Image.Image:
    s = size / 64
    img = Image.new("RGBA", (size, size), PAPER if background else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    ink = (255, 255, 255, 255) if mono else INK
    w = max(1, round(5 * s))
    # door frame: left, top (rounded), right
    d.rounded_rectangle([20 * s, 10 * s, 44 * s, 60 * s], radius=4 * s, outline=ink, width=w)
    # cover the bottom edge of the frame, then draw the step
    d.rectangle([20 * s + w, 54 * s, 44 * s - w, 60 * s], fill=PAPER if background else (0, 0, 0, 0))
    d.line([12 * s, 54 * s, 52 * s, 54 * s], fill=ink, width=w)
    r = 3.6 * s
    d.ellipse([37 * s - r, 34 * s - r, 37 * s + r, 34 * s + r], fill=ink if mono else ACCENT)
    return img


if __name__ == "__main__":
    door(192).save("public/icon-192.png")
    door(512).save("public/icon-512.png")
    door(180).save("public/apple-touch-icon.png")
    door(72, background=False, mono=True).save("public/badge-72.png")
    print("wrote public/icon-192.png, icon-512.png, apple-touch-icon.png, badge-72.png")
