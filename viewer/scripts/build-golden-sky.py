"""Grade the home page sky from one CC0 photo: Poly Haven "Kloppenheim 06 (Pure Sky)".

    python -I scripts/build-golden-sky.py <kloppenheim_06_puresky.jpg>

Download the tonemapped JPG from https://polyhaven.com/a/kloppenheim_06_puresky first.
Writes public/sky/golden-{day,night}.{avif,webp} and prints the contrast of white text by band.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
OUT = Path(__file__).resolve().parent.parent / "public" / "sky"
W, H, FOV, YAW, HORIZON = 2560, 1440, 92, 30, 0.86

# (height from the top, color): clear sky, lit cloud, shaded cloud.
DAY = dict(
    sky=[(0, "#12265a"), (.3, "#1f3f80"), (.5, "#3c5890"), (.64, "#86697c"), (.75, "#d58a55"), (.84, "#f0a950"),
         (.862, "#f6bd6a"), (.885, "#a8694a"), (.93, "#5a3c50"), (1, "#1d2348")],
    lit=[(0, "#40609f"), (.34, "#66709f"), (.5, "#a47f8c"), (.66, "#e6a670"), (.82, "#ffd48c"), (1, "#8a5a50")],
    shade=[(0, "#0f1d47"), (.5, "#2f3a66"), (.72, "#6c4a5a"), (.86, "#84503f"), (1, "#161b3a")],
    glow=("#ffb45a", .30))
NIGHT = dict(
    sky=[(0, "#060a1a"), (.3, "#0e1534"), (.52, "#1c1f42"), (.66, "#382846"), (.76, "#643645"), (.83, "#96502f"),
         (.862, "#ad6233"), (.885, "#5a3230"), (.93, "#231c30"), (1, "#090c1b")],
    lit=[(0, "#1b2547"), (.4, "#332f58"), (.62, "#6e4460"), (.82, "#c47a45"), (1, "#3a2630")],
    shade=[(0, "#050815"), (.5, "#121530"), (.75, "#2a1c34"), (.86, "#3a2028"), (1, "#080a16")],
    glow=("#c8662c", .13))

LUMA = np.array([.2126, .7152, .0722])


def linear(c):
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def encoded(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


def rgb(hex_color):
    return linear(np.array([int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]))


def ramp(t, stops):
    at = [s[0] for s in stops]
    colors = np.array([[int(s[1][i:i + 2], 16) / 255 for i in (1, 3, 5)] for s in stops])
    return linear(np.stack([np.interp(t, at, colors[:, k]) for k in range(3)], -1))


def view(path):
    """A level camera view of the panorama. The horizon stays straight."""
    im = np.asarray(Image.open(path).convert("RGB")).astype(np.float32) / 255
    h, w, _ = im.shape
    f = (W / 2) / np.tan(np.radians(FOV / 2))
    x, y = np.meshgrid((np.arange(W) - W / 2) / f, (HORIZON * H - np.arange(H)) / f)
    u = ((np.arctan(x) + np.radians(YAW)) / (2 * np.pi) + .5) * w % w
    v = (.5 - np.arctan2(y, np.sqrt(1 + x * x)) / np.pi) * h
    u0, v0 = np.floor(u).astype(int), np.clip(np.floor(v).astype(int), 0, h - 2)
    fu, fv = (u - u0)[..., None], (v - v0)[..., None]
    u1, u0 = (u0 + 1) % w, u0 % w
    top = im[v0, u0] * (1 - fu) + im[v0, u1] * fu
    bottom = im[v0 + 1, u0] * (1 - fu) + im[v0 + 1, u1] * fu
    return linear(top * (1 - fv) + bottom * fv)


def grade(photo, look):
    t = np.repeat(np.linspace(0, 1, H)[:, None], W, 1)
    sky = ramp(t, look["sky"])
    luma = photo @ LUMA
    clear = np.percentile(luma, 25, axis=1)
    clear = np.convolve(np.pad(clear, 60, "edge"), np.ones(121) / 121, "valid")[:, None]
    stops = np.log2((luma + .004) / (clear + .004))
    lit = np.clip(np.clip(stops, 0, 3) / 2, 0, 1)[..., None]
    shade = np.clip(np.clip(-stops, 0, 3) * .55, 0, 1)[..., None]
    out = sky * (1 - lit) + ramp(t, look["lit"]) * lit
    out = out * (1 - shade) + ramp(t, look["shade"]) * shade
    own = photo / (clear[..., None] + .02) * sky.mean((0, 1))
    out = out * .9 + own * .1 * np.clip((sky @ LUMA)[..., None] * 4 + .3, 0, 1)
    x = np.arange(W)[None, :] / W
    color, amount = look["glow"]
    out += rgb(color) * amount * np.exp(-((x - .56) / .26) ** 2 - ((t - .85) / .11) ** 2)[..., None]
    # Dither before 8 bits, so the gradients do not band.
    pixels = encoded(out) * 255 + np.random.default_rng(1).random(out.shape) * .9
    im = Image.fromarray(pixels.clip(0, 255).astype("uint8"))
    # The source has small remnants of the ground on the waterline. Melt that band.
    band = np.clip(1 - np.abs(t - .868) / .034, 0, 1) ** .7
    return Image.composite(im.filter(ImageFilter.GaussianBlur(16)), im, Image.fromarray((band * 255).astype("uint8")))


photo = view(sys.argv[1])
for name, look in (("day", DAY), ("night", NIGHT)):
    im = grade(photo, look)
    luma = linear(np.asarray(im).astype(np.float32) / 255) @ LUMA
    for lo, hi in ((0, .1), (.1, .3), (.3, .5)):
        worst = 1.05 / (np.percentile(luma[int(lo * H):int(hi * H)], 99.9) + .05)
        print(f"{name} {lo:.0%} to {hi:.0%}: white text at least {worst:.2f}:1")
        assert worst >= 4.5
    im = im.resize((2240, 1260), Image.LANCZOS)
    im.save(OUT / f"golden-{name}.avif", quality=70, speed=2)
    im.resize((1600, 900), Image.LANCZOS).save(OUT / f"golden-{name}.webp", quality=80, method=6)
