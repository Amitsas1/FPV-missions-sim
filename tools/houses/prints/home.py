"""The page `home` (see PAGES in rooms.ts): paintings and photographs, book spines, plates, faces of clocks and
radios, inlay. Every print is painted on its own at four times its size and set at the place given in PRINTS;
src/world/town/pieces/wood.ts has the same places.

    python3 tools/houses/prints/home.py [out.png]    also writes a big picture to look at
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

K = 4  # painted this many times bigger
SIZE = 512
BLEED = 3
FONTS = '/usr/share/fonts/truetype/'


def font(n, f='dejavu/DejaVuSans-Bold.ttf'):
    return ImageFont.truetype(FONTS + f, int(n))


SERIF = 'dejavu/DejaVuSerif-Bold.ttf'


def fit(d, words, size, wide, face):
    """The biggest letters up to `size` that go in `wide`."""
    while d.textlength(words, font=font(size, face)) > wide:
        size -= 1
    return font(size, face)


def arabic(d, at, words, size, fill, anchor='mm', wide=9999):
    while d.textlength(words, font=font(size), direction='rtl', language='ar') > wide:
        size -= 1
    d.text(at, words, font=font(size), fill=fill, anchor=anchor, direction='rtl', language='ar')


# ---- paint ----------------------------------------------------------------


def noise(w, h, cell, seed, octaves=4):
    """Soft clouds, 0 to 1: `cell` is the size of the biggest lumps."""
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, total = 1.0, 0.0
    for _ in range(octaves):
        n = Image.fromarray((r.random((int(h / cell) + 3, int(w / cell) + 3)) * 255).astype(np.uint8))
        big = n.resize((int(n.width * cell) + 1, int(n.height * cell) + 1), Image.BICUBIC)
        out += np.asarray(big.crop((0, 0, w, h)), np.float32) / 255 * amp
        total += amp
        amp *= 0.5
        cell = max(2, cell / 2)
    return out / total


def mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def rgb(c):
    return np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255], np.float32)


def grad(w, h, stops):
    """Colours from the top to the bottom: [(0..1, colour), ...]."""
    y = np.linspace(0, 1, h)
    pos = [s[0] for s in stops]
    cols = np.stack([np.interp(y, pos, [rgb(s[1])[k] for s in stops]) for k in range(3)], -1)
    return np.repeat(cols[:, None, :], w, 1).astype(np.float32)


def image(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def ridge(w, base, height, seed, cell):
    """The top edge of a range of hills, for every column."""
    n = noise(w, 8, cell, seed, 5)[4]
    return base - (n - 0.5) * 2 * height


def hill(a, line, colour, seed, rough=18, fade=None):
    """Everything under `line`, in a colour that varies."""
    h, w, _ = a.shape
    yy = np.arange(h)[:, None]
    n = noise(w, h, 40, seed)
    body = rgb(colour)[None, None] + ((n - 0.5) * 2 * rough)[..., None]
    if fade is not None:
        deep = np.clip((yy - line[None]) / (h * 0.35), 0, 1)
        body = mix(body, np.broadcast_to(rgb(fade), body.shape), deep)
    return mix(a, body, np.clip((yy - line[None]) / 2 + 0.5, 0, 1))


def brush(img, seed, sizes=(26, 16, 9), count=1.0, jitter=12, along=0.0):
    """Paints a picture over again in dabs of a brush, big ones first."""
    r = random.Random(seed)
    src = img.convert('RGB')
    out = src.filter(ImageFilter.GaussianBlur(sizes[0] / 3))
    d = ImageDraw.Draw(out)
    grey = np.asarray(src.convert('L').filter(ImageFilter.GaussianBlur(4)), np.float32)
    gy, gx = np.gradient(grey)
    w, h = src.size
    for s in sizes:
        soft = np.asarray(src.filter(ImageFilter.GaussianBlur(s / 5)))
        for _ in range(int(count * 2.6 * w * h / (s * s))):
            x, y = r.randrange(w), r.randrange(h)
            # strokes follow the shapes
            g = (float(gx[y, x]), float(gy[y, x]))
            ang = math.atan2(g[0], -g[1]) if math.hypot(*g) > 0.8 else along + r.gauss(0, 0.35)
            c = soft[y, x].astype(int)
            j = r.gauss(0, jitter)
            col = tuple(int(max(0, min(255, v + j + r.gauss(0, 3)))) for v in c)
            dx, dy = math.cos(ang) * s * 0.75, math.sin(ang) * s * 0.75
            d.line((x - dx, y - dy, x + dx, y + dy), fill=col, width=max(2, int(s * 0.42)))
    return out


def aged(img, seed, tint=0xf0dfb4, much=0.12):
    """Varnish, dust and darker corners."""
    a = np.asarray(img.convert('RGB'), np.float32)
    h, w, _ = a.shape
    a = a * (1 - much) + a * (rgb(tint) / 255)[None, None] * much + rgb(tint)[None, None] * much * 0.12
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.hypot((xx / w - 0.5) * 1.25, (yy / h - 0.5) * 1.25)
    a *= (1 - 0.28 * np.clip(r - 0.35, 0, 1) ** 1.2)[..., None]
    a *= (0.96 + 0.08 * noise(w, h, 60, seed))[..., None]
    return image(a)


def house(d, x, y, w, h, roof=0xb4532f, wall=0xe0cda4, side=0xb79f78):
    """A Lebanese house: stone, a red hipped roof and three arches."""
    c = lambda v, k=1.0: tuple(int(max(0, min(255, q * k))) for q in rgb(v))
    s = w * 0.34
    d.polygon([(x + w, y), (x + w + s, y - h * 0.1), (x + w + s, y - h * 0.92), (x + w, y - h)], fill=c(side))
    d.rectangle((x, y - h, x + w, y), fill=c(wall))
    top = y - h - h * 0.52
    d.polygon([(x - 3, y - h), (x + w + 1, y - h), (x + w * 0.78, top), (x + w * 0.38, top)], fill=c(roof))
    d.polygon([(x + w + 1, y - h), (x + w + s + 3, y - h * 0.93), (x + w * 0.78, top)], fill=c(roof, 0.68))
    n = 3
    a = w * 0.1
    for i in range(n):
        cx = x + w * (0.5 + (i - 1) * 0.17)
        d.rectangle((cx - a / 2 * 1.3, y - h * 0.72, cx + a / 2 * 1.3, y - h * 0.36), fill=c(0x3b4650))
        d.ellipse((cx - a / 2 * 1.3, y - h * 0.84, cx + a / 2 * 1.3, y - h * 0.6), fill=c(0x3b4650))
    for fx in (0.13, 0.87):
        cx = x + w * fx
        d.rectangle((cx - a * 0.5, y - h * 0.76, cx + a * 0.5, y - h * 0.42), fill=c(0x55707a))
    d.rectangle((x + w * 0.42, y - h * 0.26, x + w * 0.56, y), fill=c(0x5b3b24))


def tree(d, r, x, y, s, dark=(52, 68, 38), light=(116, 128, 66)):
    """A round tree in dabs, lit from the left."""
    d.line((x, y, x, y - s * 0.7), fill=(74, 54, 36), width=max(2, int(s * 0.12)))
    for _ in range(70):
        a, q = r.uniform(0, 6.28), math.sqrt(r.random())
        px, py = x + math.cos(a) * q * s * 0.55, y - s * 0.95 + math.sin(a) * q * s * 0.5
        t = max(0, min(1, 0.5 - (px - x) / s * 0.7 - (py - y + s * 0.95) / s * 0.8 + r.gauss(0, 0.12)))
        c = tuple(int(dark[k] * (1 - t) + light[k] * t) for k in range(3))
        z = s * r.uniform(0.07, 0.16)
        d.ellipse((px - z, py - z, px + z, py + z), fill=c)


def cypress(d, r, x, y, s):
    for i in range(60):
        t = r.random()
        wide = s * 0.13 * math.sin(math.pi * min(1, t * 0.86 + 0.12)) ** 0.8
        px, py = x + r.uniform(-1, 1) * wide, y - t * s
        lit = 0.5 - (px - x) / (s * 0.2) + r.gauss(0, 0.15)
        c = tuple(int(a * (1 - lit) + b * lit) for a, b in zip((26, 40, 28), (78, 96, 54)))
        z = s * 0.035
        d.ellipse((px - z * 0.7, py - z * 1.6, px + z * 0.7, py + z * 1.6), fill=c)


# ---- pictures --------------------------------------------------------------


def village(w, h):
    a = grad(w, h, [(0, 0x7f9fb8), (0.25, 0xb9c4bf), (0.42, 0xf0dcb0), (1, 0xf0dcb0)])
    cloud = noise(w, h, 90, 3)
    a = mix(a, np.broadcast_to(rgb(0xf6ead0), a.shape), (cloud - 0.55) * 3 * (np.linspace(1, 0, h)[:, None] ** 0.6))
    a = hill(a, ridge(w, h * 0.33, h * 0.13, 11, 190), 0x8b9bab, 1, 8, 0xc4c4b4)
    a = hill(a, ridge(w, h * 0.43, h * 0.09, 12, 150), 0x77867c, 2, 10, 0xb2ae8a)
    a = hill(a, ridge(w, h * 0.55, h * 0.06, 14, 160), 0x7d8450, 3, 18, 0x9a9150)
    img = image(a)
    d = ImageDraw.Draw(img)
    r = random.Random(5)
    # terraces
    for i in range(9):
        y = h * (0.6 + i * 0.045)
        pts = [(x, y + math.sin(x / w * 5 + i) * h * 0.018 + x / w * h * 0.03) for x in range(0, w + 20, 20)]
        d.line(pts, fill=(196, 182, 142), width=5)
        d.line([(p[0], p[1] + 6) for p in pts], fill=(104, 104, 58), width=5)
    for x, y, s in [(0.05, 0.6, 0.12), (0.4, 0.58, 0.1), (0.63, 0.6, 0.11), (0.93, 0.64, 0.14), (0.78, 0.57, 0.09)]:
        tree(d, r, w * x, h * y, h * s)
    house(d, w * 0.1, h * 0.66, w * 0.13, h * 0.13)
    house(d, w * 0.46, h * 0.62, w * 0.1, h * 0.1, wall=0xe8d9b8)
    house(d, w * 0.68, h * 0.68, w * 0.14, h * 0.15, roof=0xa94a2a)
    house(d, w * 0.3, h * 0.8, w * 0.17, h * 0.17, wall=0xd9c08e)
    for x, y, s in [(0.27, 0.79, 0.27), (0.645, 0.71, 0.24), (0.61, 0.72, 0.2), (0.9, 0.76, 0.2)]:
        cypress(d, r, w * x, h * y, h * s)
    for x, y, s in [(0.05, 0.93, 0.26), (0.57, 0.93, 0.19), (0.84, 0.97, 0.24), (0.7, 0.86, 0.13)]:
        tree(d, r, w * x, h * y, h * s, (44, 58, 32), (140, 142, 74))
    # the road up
    d.polygon([(w * 0.36, h), (w * 0.52, h), (w * 0.5, h * 0.88), (w * 0.45, h * 0.8), (w * 0.43, h * 0.81), (w * 0.45, h * 0.89)], fill=(214, 194, 150))
    return aged(brush(img, 1, (20, 12, 7)), 4)


def ship(w, h):
    a = grad(w, h, [(0, 0x5b7488), (0.3, 0xa9a89c), (0.5, 0xf0c98c), (0.56, 0xf6dca4), (0.561, 0x8a9490), (0.75, 0x3f6168), (1, 0x274248)])
    a = mix(a, np.broadcast_to(rgb(0xf6dcb0), a.shape), (noise(w, h, 100, 8) - 0.52) * 3.2 * np.where(np.arange(h)[:, None] < h * 0.55, 1, 0))
    a = hill(a, np.where(np.arange(w) > w * 0.6, ridge(w, h * 0.55, h * 0.05, 4, 120), h * 2), 0x8e9296, 3, 6)
    # (the hill stops at the water)
    sea = grad(w, h, [(0, 0x8a9490), (0.56, 0x8f9a92), (0.75, 0x3f6168), (1, 0x274248)])
    a[int(h * 0.56):] = sea[int(h * 0.56):]
    img = image(a)
    d = ImageDraw.Draw(img)
    r = random.Random(3)
    for _ in range(420):
        t = r.random() ** 0.8
        y = h * (0.565 + 0.43 * t)
        x = r.uniform(0, w)
        l = w * (0.01 + 0.05 * t)
        near = abs(x - w * 0.3) < w * (0.05 + 0.1 * t)
        c = (246, 218, 160) if near and r.random() < 0.7 else r.choice([(110, 134, 132), (52, 84, 92), (34, 58, 66), (146, 160, 148)])
        d.line((x, y, x + l, y + r.uniform(-1, 1)), fill=c, width=int(3 + 6 * t))
    # a coaster with two masts, sails half set
    x, y, s = w * 0.55, h * 0.72, h * 0.62
    hull = [(x - s * 0.5, y - s * 0.13), (x + s * 0.56, y - s * 0.18), (x + s * 0.42, y + s * 0.02), (x - s * 0.38, y + s * 0.02)]
    d.polygon(hull, fill=(70, 38, 28))
    d.line([hull[0], hull[1]], fill=(226, 210, 172), width=8)
    d.rectangle((x - s * 0.36, y - s * 0.02, x + s * 0.4, y + s * 0.03), fill=(120, 48, 34))
    d.rectangle((x - s * 0.36, y - s * 0.24, x - s * 0.18, y - s * 0.13), fill=(214, 196, 156))
    for mx, top in ((-0.1, 0.98), (0.24, 0.84)):
        d.line((x + s * mx, y - s * 0.13, x + s * mx, y - s * top), fill=(66, 46, 32), width=8)
    sail = lambda p, c: d.polygon([(x + s * q, y - s * v) for q, v in p], fill=c)
    sail([(-0.08, 0.22), (0.2, 0.25), (0.14, 0.74), (-0.08, 0.93)], (238, 220, 180))
    sail([(-0.12, 0.24), (-0.12, 0.9), (-0.46, 0.2)], (214, 190, 146))
    sail([(0.26, 0.24), (0.5, 0.28), (0.42, 0.62), (0.26, 0.78)], (226, 204, 160))
    sail([(0.5, 0.26), (0.7, 0.2), (0.27, 0.8)], (244, 230, 194))
    for gx, gy in ((0.2, 0.2), (0.26, 0.15), (0.83, 0.25)):
        d.arc((w * gx, h * gy, w * gx + 30, h * gy + 20), 200, 340, fill=(60, 66, 70), width=5)
        d.arc((w * gx + 26, h * gy, w * gx + 56, h * gy + 20), 200, 340, fill=(60, 66, 70), width=5)
    return aged(brush(img, 2, (18, 11, 6), 1.0, 9), 9, much=0.16)


def bridge(w, h):
    """An old photograph: a stone bridge over a mountain river."""
    a = grad(w, h, [(0, 0xe6e6e6), (0.4, 0xd4d4d4), (1, 0x808080)])
    a = hill(a, ridge(w, h * 0.3, h * 0.16, 31, 150), 0xb4b4b4, 1, 10, 0xc8c8c8)
    xs = np.arange(w) / w
    a = hill(a, h * (0.2 + 0.75 * np.clip(xs, 0, 1) ** 0.8) + ridge(w, 0, h * 0.05, 3, 60), 0x6c6c6c, 4, 44, 0x4c4c4c)
    a = hill(a, h * (0.12 + 0.85 * np.clip(1 - xs, 0, 1) ** 0.7) + ridge(w, 0, h * 0.05, 7, 60), 0x5a5a5a, 5, 44, 0x444444)
    img = image(a)
    d = ImageDraw.Draw(img)
    r = random.Random(8)
    d.polygon([(w * 0.42, h * 0.6), (w * 0.56, h * 0.6), (w * 0.86, h), (w * 0.12, h)], fill=(176, 176, 176))
    for _ in range(150):
        t = r.random()
        y = h * (0.62 + 0.38 * t)
        x = w * 0.49 + r.gauss(0, 1) * w * (0.05 + 0.15 * t)
        v = r.choice([70, 90, 214, 232, 236])
        d.ellipse((x, y, x + 6 + 26 * t, y + 4 + 10 * t), fill=(v, v, v))
    # the bridge: a hump and its arch
    cx, cy, R = w * 0.49, h * 0.66, w * 0.2
    for i in range(int(-w * 0.34), int(w * 0.34)):
        x = cx + i
        top = cy - R * 1.22 + abs(i) * 0.2
        inside = R * R - i * i
        low = cy - math.sqrt(inside) if inside > 0 else cy + abs(i) * 0.12
        g = int(176 + 18 * math.sin(i * 0.9) - (30 if i > 0 else 0))
        d.line((x, top, x, low), fill=(g, g, g))
        d.line((x, top, x, top + 5), fill=(226, 226, 226))
    d.arc((cx - R, cy - R, cx + R, cy + R), 180, 360, fill=(84, 84, 84), width=6)
    for x, y, s in [(0.08, 0.72, 0.4), (0.92, 0.8, 0.46), (0.76, 0.5, 0.2), (0.2, 0.42, 0.22)]:
        tree(d, r, w * x, h * y, h * s, (38, 38, 38), (148, 148, 148))
    v = np.asarray(img.convert('L').filter(ImageFilter.GaussianBlur(1.6)), np.float32) / 255
    v += (np.random.default_rng(2).random(v.shape) - 0.5) * 0.09
    v = np.clip((v - 0.1) * 1.05 + 0.08, 0, 1) ** 1.1
    sepia = mix(np.broadcast_to(rgb(0x2e2218), (h, w, 3)), np.broadcast_to(rgb(0xeadcbc), (h, w, 3)), v)
    out = aged(image(sepia), 5, much=0.1)
    d = ImageDraw.Draw(out)
    m = 14
    for i in range(m):
        d.rectangle((i, i, w - 1 - i, h - 1 - i), outline=(232, 222, 198))
    return out


def cedar(w, h):
    """The old cedar: a short thick trunk that forks low, wide flat shelves of needles, a flat head."""
    a = grad(w, h, [(0, 0x86a9c0), (0.45, 0xdedcc6), (1, 0xdedcc6)])
    a = mix(a, np.broadcast_to(rgb(0xf6efdc), a.shape), (noise(w, h, 110, 21) - 0.5) * 3)
    a = hill(a, ridge(w, h * 0.62, h * 0.1, 24, 170), 0xb9c4c8, 6, 14, 0x9aa6a0)
    a = hill(a, ridge(w, h * 0.8, h * 0.04, 26, 140), 0xb9ab7c, 7, 20, 0x8c7c4c)
    img = image(a)
    d = ImageDraw.Draw(img)
    r = random.Random(12)
    at = lambda x, y: (w * x, h * y)
    bark, dim = (104, 82, 60), (66, 50, 38)
    # (each shelf: its middle, half its width, and where its bough leaves the trunk)
    shelves = [(0.5, 0.17, 0.2, 0.36), (0.3, 0.24, 0.17, 0.42), (0.71, 0.25, 0.17, 0.42), (0.52, 0.3, 0.2, 0.44), (0.19, 0.36, 0.16, 0.54), (0.83, 0.37, 0.14, 0.52), (0.42, 0.4, 0.15, 0.52), (0.64, 0.44, 0.16, 0.56), (0.2, 0.5, 0.19, 0.64), (0.8, 0.52, 0.18, 0.64), (0.41, 0.56, 0.13, 0.66), (0.27, 0.65, 0.2, 0.74), (0.75, 0.66, 0.19, 0.74)]
    d.polygon([at(0.37, 0.94), at(0.43, 0.82), at(0.44, 0.6), at(0.56, 0.58), at(0.57, 0.82), at(0.65, 0.94)], fill=bark)
    d.polygon([at(0.53, 0.94), at(0.52, 0.6), at(0.56, 0.58), at(0.57, 0.82), at(0.65, 0.94)], fill=dim)
    for fork in ([(0.48, 0.66), (0.4, 0.5), (0.36, 0.3)], [(0.5, 0.66), (0.52, 0.45), (0.5, 0.2)], [(0.53, 0.66), (0.62, 0.5), (0.67, 0.3)]):
        d.line([at(*q) for q in fork], fill=dim, width=int(w * 0.046), joint='curve')
    for x, y, half, y0 in shelves:
        d.line([at(0.5 + (x - 0.5) * 0.3, y0), at(x, y + 0.012)], fill=dim, width=int(w * 0.016))
    for x, y, half, _ in shelves:
        for _ in range(int(1500 * half)):
            u = r.uniform(-1, 1)
            v = r.random()
            # flat below, a little rounded above, thinning out to its ends
            tall = 0.05 * math.sqrt(max(0, 1 - u * u)) + 0.006
            px, py = at(x + u * half, y + 0.012 - v * tall + 0.012 * math.sin(u * 7 + x * 20))
            lit = v * 0.85 - u * 0.12 + r.gauss(0, 0.1)
            c = tuple(int(p * (1 - lit) + q * lit) for p, q in zip((26, 42, 32), (112, 132, 80)))
            z = r.uniform(4, 8)
            d.ellipse((px - z * 1.7, py - z * 0.55, px + z * 1.7, py + z * 0.55), fill=c)
    for _ in range(110):
        px, py = r.uniform(0, w), h * r.uniform(0.88, 1)
        z = r.uniform(5, 14)
        c = r.choice([(150, 138, 96), (112, 104, 62), (196, 184, 146), (92, 98, 56)])
        d.ellipse((px - z * 1.4, py - z * 0.5, px + z * 1.4, py + z * 0.5), fill=c)
    return aged(brush(img, 4, (11, 7, 5), 0.9, 7), 6)


def flower(d, r, x, y, s, c, kind=0):
    k = lambda v, m: tuple(int(max(0, min(255, q * m))) for q in v)
    if kind == 0:  # a rose: rings of petals, darker to the middle
        for ring, n in ((1.0, 9), (0.72, 7), (0.45, 5)):
            for i in range(n):
                a = i * 6.283 / n + ring * 3 + r.uniform(-0.2, 0.2)
                px, py = x + math.cos(a) * s * ring * 0.55, y + math.sin(a) * s * ring * 0.5
                z = s * 0.42 * (0.5 + ring * 0.5)
                lit = 0.62 + 0.34 * ring - 0.22 * math.sin(a) * ring - 0.14 * math.cos(a) + r.uniform(-0.06, 0.06)
                d.ellipse((px - z, py - z * 0.85, px + z, py + z * 0.85), fill=k(c, lit))
        d.ellipse((x - s * 0.14, y - s * 0.12, x + s * 0.14, y + s * 0.12), fill=k(c, 0.45))
    else:  # a daisy
        for i in range(12):
            a = i * 6.283 / 12 + r.uniform(-0.1, 0.1)
            px, py = x + math.cos(a) * s * 0.55, y + math.sin(a) * s * 0.5
            d.line((x, y, px + (px - x) * 0.7, py + (py - y) * 0.7), fill=k(c, 0.85 - 0.2 * math.sin(a)), width=int(s * 0.3))
        d.ellipse((x - s * 0.27, y - s * 0.25, x + s * 0.27, y + s * 0.25), fill=(196, 134, 36))


def flowers(w, h):
    a = mix(np.broadcast_to(rgb(0x22352e), (h, w, 3)), np.broadcast_to(rgb(0x5c7258), (h, w, 3)), noise(w, h, 120, 41) * 1.5 - 0.4 + np.linspace(0.3, -0.3, w)[None])
    a[int(h * 0.8):] = mix(np.broadcast_to(rgb(0x6e4a2c), (h - int(h * 0.8), w, 3)), np.broadcast_to(rgb(0xa87a48), (h - int(h * 0.8), w, 3)), noise(w, h, 80, 5)[int(h * 0.8):])
    img = image(a)
    d = ImageDraw.Draw(img)
    r = random.Random(7)
    # the jug
    x, y = w * 0.5, h * 0.9
    d.ellipse((x - w * 0.18, y - h * 0.03, x + w * 0.34, y + h * 0.03), fill=(70, 44, 28))
    for i in range(120):
        t = i / 119
        wide = w * (0.09 + 0.12 * math.sin(math.pi * min(1, 0.18 + t * 0.95)))
        yy = y - h * 0.3 * t
        for j in range(24):
            u = j / 23 * 2 - 1
            lit = max(0.34, 0.95 - abs(u + 0.4) * 0.6)
            band = 0.35 < t < 0.6
            c = (74, 104, 146) if band and int((u + 2) * 9) % 2 == 0 else (222, 214, 194)
            d.rectangle((x + (u - 0.05) * wide, yy - 5, x + (u + 0.05) * wide, yy), fill=tuple(int(q * lit) for q in c))
    for _ in range(80):
        a1 = r.uniform(3.3, 6.1)
        l = w * r.uniform(0.2, 0.42)
        px, py = x + math.cos(a1) * l, h * 0.52 + math.sin(a1) * l * 0.9
        c = r.choice([(84, 104, 56), (60, 80, 46), (122, 136, 76)])
        z = w * 0.04
        d.line((x, h * 0.6, px, py), fill=(66, 84, 46), width=4)
        d.ellipse((px - z * 1.4, py - z * 0.7, px + z * 1.4, py + z * 0.7), fill=c)
    spots = [(0.5, 0.2, 0.09, 1, 'w'), (0.28, 0.27, 0.09, 1, 'w'), (0.74, 0.25, 0.1, 0, 'y'), (0.2, 0.44, 0.1, 0, 'p'), (0.82, 0.43, 0.09, 1, 'w'), (0.39, 0.36, 0.12, 0, 'r'), (0.62, 0.36, 0.12, 0, 'p'), (0.34, 0.54, 0.11, 0, 'y'), (0.67, 0.54, 0.11, 0, 'r'), (0.5, 0.5, 0.12, 0, 'o')]
    cols = {'w': (238, 232, 214), 'y': (226, 176, 74), 'p': (222, 150, 138), 'r': (176, 54, 44), 'o': (232, 206, 172)}
    for fx, fy, s, k, c in spots:
        flower(d, r, w * fx, h * fy, w * s * 1.25, cols[c], k)
    flower(d, r, w * 0.24, h * 0.9, w * 0.08, cols['p'])
    return aged(brush(img, 6, (12, 8, 5), 0.8, 8), 7)


def stilllife(w, h):
    a = mix(np.broadcast_to(rgb(0x3a2a20), (h, w, 3)), np.broadcast_to(rgb(0x8a6a48), (h, w, 3)), noise(w, h, 130, 51) - 0.1 + np.linspace(0.35, -0.3, w)[None])
    k = int(h * 0.62)
    a[k:] = mix(np.broadcast_to(rgb(0xb8a27c), (h - k, w, 3)), np.broadcast_to(rgb(0xe6d8b6), (h - k, w, 3)), noise(w, h, 60, 9)[k:])
    img = image(a)
    d = ImageDraw.Draw(img)
    r = random.Random(4)

    def ball(x, y, s, c, top=None):
        d.ellipse((x - s * 0.8, y + s * 0.7, x + s * 1.7, y + s * 1.05), fill=(120, 98, 68))
        for i in range(26):
            t = i / 25
            m = 0.42 + 0.85 * t
            z = s * (1 - t)
            ox, oy = -s * 0.3 * t, -s * 0.34 * t
            d.ellipse((x + ox - z, y + oy - z, x + ox + z, y + oy + z), fill=tuple(int(min(255, q * m)) for q in c))
        if top:
            for q in (-1, 0, 1):
                d.polygon([(x + q * s * 0.12 - s * 0.1, y - s * 0.86), (x + q * s * 0.12 + s * 0.1, y - s * 0.86), (x + q * s * 0.22, y - s * 1.22)], fill=top)

    # a copper jug behind, fruit in front, one open
    x, y, s = w * 0.7, h * 0.7, h * 0.52
    for i in range(130):
        t = i / 129
        wide = s * (0.3 + 0.12 * math.sin(math.pi * (0.1 + t * 0.8))) * (1 if t < 0.6 else 1 - (t - 0.6) * 1.1)
        for j in range(26):
            u = j / 25 * 2 - 1
            lit = max(0.3, 1.0 - abs(u + 0.35) * 0.75) + (0.45 if abs(u + 0.38) < 0.06 else 0)
            d.rectangle((x + (u - 0.05) * wide, y - s * t - 4, x + (u + 0.05) * wide, y - s * t), fill=tuple(int(min(255, q * lit)) for q in (196, 116, 70)))
    d.arc((x + s * 0.18, y - s * 0.85, x + s * 0.62, y - s * 0.3), 250, 80, fill=(150, 84, 48), width=12)
    ball(w * 0.2, h * 0.68, h * 0.17, (176, 52, 38), (150, 60, 36))
    ball(w * 0.42, h * 0.74, h * 0.18, (190, 66, 40), (156, 66, 38))
    ball(w * 0.55, h * 0.82, h * 0.1, (206, 158, 58))
    ball(w * 0.88, h * 0.78, h * 0.12, (200, 146, 50))
    x, y, s = w * 0.27, h * 0.88, h * 0.09
    d.ellipse((x - s * 1.6, y - s, x + s * 1.6, y + s), fill=(206, 160, 104))
    for _ in range(60):
        q, a1 = math.sqrt(r.random()), r.uniform(0, 6.28)
        px, py = x + math.cos(a1) * q * s * 1.3, y + math.sin(a1) * q * s * 0.75
        d.ellipse((px - 5, py - 5, px + 5, py + 5), fill=r.choice([(150, 24, 30), (190, 40, 44), (120, 16, 26)]))
    for i in range(16):
        ball(w * (0.72 + 0.035 * (i % 5) - 0.02 * (i // 5)), h * (0.9 - 0.05 * (i // 5)), h * 0.035, (74, 58, 92))
    return aged(brush(img, 8, (14, 9, 5), 0.9, 7), 8, much=0.16)


def rocks(w, h):
    """A tinted postcard: the two great rocks off the coast."""
    a = grad(w, h, [(0, 0x86b4c8), (0.45, 0xe2e0c8), (0.451, 0x4f93a4), (1, 0x2b6474)])
    a = mix(a, np.broadcast_to(rgb(0xf6f0de), a.shape), (noise(w, h, 90, 61) - 0.55) * 3 * (np.arange(h)[:, None] < h * 0.44))
    img = image(a)
    d = ImageDraw.Draw(img)
    r = random.Random(9)
    for _ in range(160):
        t = r.random()
        y = h * (0.47 + 0.52 * t)
        x = r.uniform(0, w)
        d.line((x, y, x + w * (0.02 + 0.05 * t), y), fill=r.choice([(120, 176, 182), (60, 124, 140), (200, 220, 208)]), width=int(2 + 5 * t))
    n = noise(w, h, 26, 13)

    def rock(poly, hole=None):
        m = Image.new('L', (w, h), 0)
        q = ImageDraw.Draw(m)
        q.polygon([(w * x, h * y) for x, y in poly], fill=255)
        if hole:
            q.polygon([(w * x, h * y) for x, y in hole], fill=0)
        layers = 0.12 * np.sin(np.arange(h)[:, None] / 9 + n * 6)
        shade = 0.78 + layers + (n - 0.5) * 0.7 - np.linspace(-0.25, 0.3, w)[None]
        body = np.clip(rgb(0xd8bc88)[None, None] * shade[..., None], 0, 255)
        img.paste(image(body), (0, 0), m)

    rock([(0.2, 0.84), (0.22, 0.4), (0.27, 0.22), (0.38, 0.17), (0.5, 0.2), (0.57, 0.3), (0.6, 0.55), (0.62, 0.85)], [(0.36, 0.86), (0.37, 0.6), (0.41, 0.5), (0.46, 0.54), (0.485, 0.7), (0.49, 0.86)])
    rock([(0.72, 0.8), (0.73, 0.5), (0.77, 0.36), (0.83, 0.36), (0.87, 0.52), (0.89, 0.8)])
    d.line((w * 0.18, h * 0.85, w * 0.64, h * 0.86), fill=(222, 232, 222), width=6)
    d.line((w * 0.7, h * 0.805, w * 0.91, h * 0.81), fill=(222, 232, 222), width=5)
    for _ in range(80):
        x = r.uniform(0.25, 0.56)
        d.ellipse((w * x - 9, h * 0.2 - 6 + abs(x - 0.4) * h * 0.5, w * x + 9, h * 0.2 + 6 + abs(x - 0.4) * h * 0.5), fill=r.choice([(110, 130, 74), (86, 106, 60)]))
    x, y = w * 0.67, h * 0.93
    d.polygon([(x - 40, y), (x + 44, y - 4), (x + 32, y + 16), (x - 28, y + 16)], fill=(238, 232, 214))
    d.line((x, y, x, y - 54), fill=(80, 60, 46), width=4)
    d.polygon([(x + 4, y - 52), (x + 4, y - 6), (x + 34, y - 8)], fill=(206, 84, 56))
    out = aged(img, 10, much=0.2)
    d = ImageDraw.Draw(out)
    for i in range(12):
        d.rectangle((i, i, w - 1 - i, h - 1 - i), outline=(236, 228, 206))
    return out


def sampler(w, h):
    """Cross-stitch on linen: cypresses, stars and birds, no words."""
    p = 8  # one stitch
    n, k = w // p, h // p
    a = np.broadcast_to(rgb(0xe6dabc), (h, w, 3)).copy()
    yy, xx = np.mgrid[0:h, 0:w]
    a -= (((xx // 2 + yy // 2) % 2) * 9)[..., None]
    img = image(a)
    d = ImageDraw.Draw(img)
    red, green, blue, gold = (158, 34, 34), (54, 88, 58), (48, 70, 110), (196, 142, 52)

    def stitch(i, j, c):
        if 0 <= i < n and 0 <= j < k:
            x, y = i * p, j * p
            d.line((x + 1, y + 1, x + p - 2, y + p - 2), fill=tuple(int(q * 0.82) for q in c), width=3)
            d.line((x + p - 2, y + 1, x + 1, y + p - 2), fill=c, width=3)

    def draw(rows, x, y, c):
        for j, row in enumerate(rows):
            for i, q in enumerate(row):
                if q != '.':
                    stitch(x + i, y + j, {'#': c, 'o': gold, 'g': green, 'b': blue}[q])

    star = ['....#....', '...###...', '#..###..#', '.###o###.', '..#ooo#..', '.###o###.', '#..###..#', '...###...', '....#....']
    tulip = ['#.#.#', '#####', '.###.', '..g..', 'gggg.']
    tree_ = ['....g....', '....g....', '...ggg...', '...g#g...', '..ggggg..', '..g#g#g..', '.ggggggg.', '.g#g#g#g.', '.ggggggg.', '..ggggg..', '...ggg...', '....#....', '....#....', '..#####..']
    bird = ['..bb....', '.bobb...', 'obbbbb..', '..bbbbbb', '...bbbbb', '....##..', '....##..']
    mir = lambda s: [row[::-1] for row in s]
    for i in range(n):
        for j in range(k):
            e = min(i, j, n - 1 - i, k - 1 - j)
            if e == 1 or (e == 3 and (i + j) % 2 == 0):
                stitch(i, j, red)
            if e == 2 and (i + j) % 4 == 0:
                stitch(i, j, blue)
    c = n // 2
    draw(star, c - 4, 6, red)
    draw(tree_, c - 4, 17, red)
    draw(bird, 5, 8, red)
    draw(mir(bird), n - 13, 8, red)
    draw(bird, c - 4 - 9, 22, red)
    draw(mir(bird), c + 6, 22, red)
    for i in range(5, n - 5):
        z = [0, 1, 2, 1][i % 4]
        stitch(i, k - 18 + z, red)
        stitch(i, k - 14 + (2 - z) - 1, green)
    for i in range(5, n - 8, 6):
        draw(tulip, i, k - 9, blue if i % 4 == 1 else red)
    return aged(img, 12, much=0.08)


def calendar(w, h):
    img = Image.new('RGB', (w, h), (234, 226, 206))
    pic = village(w - 24, int(h * 0.36))
    img.paste(pic, (12, 12))
    d = ImageDraw.Draw(img)
    y = int(h * 0.36) + 12
    d.rectangle((12, y, w - 12, y + 44), fill=(150, 40, 34))
    arabic(d, (w / 2, y + 21), 'مخزن الأرزة', 30, (246, 232, 200))
    arabic(d, (w / 2, y + 66), 'أيار', 34, (40, 52, 84))
    for r in range(5):
        for c in range(7):
            n = r * 7 + c - 1
            if 1 <= n <= 31:
                word = ''.join('٠١٢٣٤٥٦٧٨٩'[int(q)] for q in str(n))
                x = w - 30 - c * (w - 60) / 6
                d.text((x, y + 101 + r * 24), word, font=font(19), fill=(160, 44, 36) if c == 0 else (52, 46, 40), anchor='mm')
    return img


# ---- things -----------------------------------------------------------------


def spines(w, h):
    """Book spines standing side by side: 8 of 22 points, 9 of 16 and 8 of 8 (see SPINES in wood.ts)."""
    img = Image.new('RGB', (w, h), (60, 50, 42))
    r = random.Random(15)
    x = 0
    gold, cream, ink = (206, 168, 92), (228, 214, 182), (52, 42, 36)
    wide = [('تاريخ الجبل', 0x6a2424), ('المعجم الكبير', 0x23402f), ('ديوان الشعر', 0x7a5430), ('ATLAS DU MONDE', 0x274058), ('المعجم الكبير', 0x23402f), ('ENCYCLOPÉDIE', 0x4c2a22), ('ENCYCLOPÉDIE', 0x4c2a22), ('كتاب الطبخ', 0xb08a4c)]
    mid = [('قصص من القرية', 0x9a4030), ('POÉSIES', 0xcabd98), ('الأشجار والنبات', 0x55683e), ('LA MONTAGNE', 0x3e5a72), ('حكايات', 0xb8743c), ('رحلات', 0x6c4a5c), ('ROMANS', 0xd0c4a4), ('النحو الواضح', 0x37504c), ('VOYAGES', 0x8a3a34)]
    thin = [0xb4a27a, 0x7c3a30, 0x3c5468, 0xc0ae86, 0x59683f, 0xa86a34, 0x4a3c36, 0xcdbf9e]
    for px, group in ((22, wide), (16, mid), (8, [('', c) for c in thin])):
        for words, col in group:
            bw = px * K
            c = tuple(int(v) for v in rgb(col))
            u = np.linspace(-1, 1, bw)
            shade = (1.06 - 0.42 * np.abs(u + 0.15) ** 2.4)[None, :, None]
            body = np.repeat(rgb(col)[None, None] * shade, h, 0) + (noise(bw, h, 24, len(words) + col % 97)[..., None] - 0.5) * 22
            tile = image(body)
            d = ImageDraw.Draw(tile)
            light = sum(c) > 420
            mark = ink if light else gold
            if px == 22:
                for t in (0.09, 0.15, 0.85, 0.91):  # raised bands
                    d.rectangle((0, h * t - 5, bw, h * t + 1), fill=tuple(int(v * 1.25) for v in c))
                    d.rectangle((0, h * t + 2, bw, h * t + 5), fill=tuple(int(v * 0.6) for v in c))
                d.rectangle((8, h * 0.2, bw - 8, h * 0.8), fill=tuple(int(v * 0.7) for v in c), outline=gold, width=2)
            else:
                d.rectangle((0, h * 0.06, bw, h * 0.075), fill=mark)
                d.rectangle((0, h * 0.92, bw, h * 0.935), fill=mark)
                if px == 16 and len(words) % 2:
                    d.rectangle((6, h * 0.14, bw - 6, h * 0.8), fill=cream if not light else (150, 62, 48))
                    mark = ink if not light else cream
            if words:
                strip = Image.new('L', (int(h * (0.56 if px == 22 else 0.62)), bw), 0)
                q = ImageDraw.Draw(strip)
                ar = ord(words[0]) > 1000
                size = 46 if ar else 36
                face = fit(q, words, size, strip.width - 4, 'dejavu/DejaVuSans-Bold.ttf' if ar else SERIF)
                kw = {'direction': 'rtl', 'language': 'ar'} if ar else {}
                q.text((strip.width / 2, bw / 2), words, font=face, fill=255, anchor='mm', **kw)
                strip = strip.rotate(90, expand=True)
                at = (0, int(h * (0.5 if px == 22 else 0.47) - strip.height / 2))
                tile.paste(mark, at, strip)
            else:
                d.rectangle((bw * 0.4, h * 0.3, bw * 0.62, h * 0.62), fill=mark)
            d.line((0, 0, 0, h), fill=(30, 24, 20), width=3)
            d.line((bw - 2, 0, bw - 2, h), fill=(30, 24, 20), width=3)
            img.paste(tile, (x, 0))
            x += bw
    return ImageEnhance.Color(img).enhance(0.82)


def dish(w, h, kind):
    """A blue and white plate, seen from above."""
    img = Image.new('RGB', (w, h), (222, 220, 208))
    d = ImageDraw.Draw(img)
    c = w / 2
    r = random.Random(20 + kind)
    ring = lambda q, col, t: d.ellipse((c - c * q, c - c * q, c + c * q, c + c * q), outline=col, width=t)
    blue, pale = (40, 66, 124), (104, 130, 172)
    ring(0.985, blue, 9)
    ring(0.9, pale, 3)
    n = 12 if kind == 0 else 16
    for i in range(n):
        a = i * 2 * math.pi / n
        x, y = c + math.cos(a) * c * 0.78, c + math.sin(a) * c * 0.78
        if kind == 0:
            if i % 2:
                for q in range(6):
                    b = q * math.pi / 3
                    d.ellipse((x + math.cos(b) * 11 - 9, y + math.sin(b) * 11 - 9, x + math.cos(b) * 11 + 9, y + math.sin(b) * 11 + 9), fill=blue)
                d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=(222, 214, 186))
            else:
                for q in (-1, 1):
                    b = a + q * 0.13
                    x2, y2 = c + math.cos(b) * c * 0.8, c + math.sin(b) * c * 0.8
                    d.ellipse((x2 - 10, y2 - 7, x2 + 10, y2 + 7), fill=pale)
        else:
            d.pieslice((x - 22, y - 22, x + 22, y + 22), math.degrees(a) + 90, math.degrees(a) + 270, fill=blue if i % 2 else pale)
    ring(0.64, blue, 5)
    ring(0.59, pale, 2)
    if kind == 0:  # a spray of flowers
        for i in range(7):
            a = -math.pi / 2 + (i - 3) * 0.5
            l = c * (0.42 if i % 2 else 0.34)
            y0 = c + c * 0.36
            x, y = c + math.cos(a) * l, c + math.sin(a) * l + c * 0.06
            d.line((c, y0, x, y), fill=pale, width=5)
            for q in range(5):
                b = q * 6.283 / 5
                d.ellipse((x + math.cos(b) * 12 - 10, y + math.sin(b) * 12 - 10, x + math.cos(b) * 12 + 10, y + math.sin(b) * 12 + 10), fill=blue)
            d.ellipse((x - 5, y - 5, x + 5, y + 5), fill=(224, 200, 130))
    else:  # a bird on a branch
        d.line((c - c * 0.42, c + c * 0.3, c + c * 0.4, c + c * 0.12), fill=blue, width=7)
        for q in range(9):
            x = c - c * 0.42 + q * c * 0.1
            d.ellipse((x - 14, c + c * 0.3 - q * c * 0.022 - (24 if q % 2 else -4), x + 10, c + c * 0.3 - q * c * 0.022 - (8 if q % 2 else -18)), fill=pale)
        d.ellipse((c - 46, c - 30, c + 44, c + 34), fill=blue)
        d.ellipse((c - 70, c - 58, c - 22, c - 12), fill=blue)
        d.polygon([(c + 30, c - 8), (c + 96, c - 46), (c + 84, c - 10), (c + 40, c + 20)], fill=blue)
        d.polygon([(c - 68, c - 42), (c - 88, c - 34), (c - 66, c - 28)], fill=(200, 160, 80))
        d.ellipse((c - 54, c - 44, c - 46, c - 36), fill=(226, 224, 212))
        d.line((c - 18, c - 2, c + 26, c + 8), fill=pale, width=8)
    a = np.asarray(img.filter(ImageFilter.GaussianBlur(1.2)), np.float32)
    return image(a * (0.96 + 0.07 * noise(w, h, 80, 3))[..., None])


def clock(w, h):
    img = Image.new('RGB', (w, h), (232, 222, 196))
    d = ImageDraw.Draw(img)
    c = w / 2
    d.ellipse((6, 6, w - 6, h - 6), outline=(60, 48, 36), width=5)
    for i in range(60):
        a = i * math.pi / 30
        l = 0.86 if i % 5 else 0.82
        d.line((c + math.sin(a) * c * 0.92, c - math.cos(a) * c * 0.92, c + math.sin(a) * c * l, c - math.cos(a) * c * l), fill=(50, 40, 32), width=3 if i % 5 else 7)
    for i in range(1, 13):
        a = i * math.pi / 6
        word = ''.join('٠١٢٣٤٥٦٧٨٩'[int(q)] for q in str(i))
        d.text((c + math.sin(a) * c * 0.66, c - math.cos(a) * c * 0.66), word, font=font(46), fill=(44, 34, 28), anchor='mm')
    # ten past ten, and the maker's flourish
    for a, l, t in ((math.radians(305), 0.44, 13), (math.radians(60), 0.74, 9)):
        x, y = c + math.sin(a) * c * l, c - math.cos(a) * c * l
        d.line((c, c, x, y), fill=(30, 26, 26), width=t)
        d.ellipse((c + (x - c) * 0.7 - 11, c + (y - c) * 0.7 - 11, c + (x - c) * 0.7 + 11, c + (y - c) * 0.7 + 11), fill=(30, 26, 26))
    d.ellipse((c - 12, c - 12, c + 12, c + 12), fill=(176, 138, 66))
    return aged(img, 3, much=0.1)


def doily(w, h):
    """Crochet: rings of loops on brown (what shows through the holes)."""
    wood = (104, 70, 46)
    img = Image.new('RGB', (w, h), wood)
    d = ImageDraw.Draw(img)
    c = w / 2
    thread, dark = (232, 224, 202), (196, 184, 156)
    ring = lambda q, t, col=thread: d.ellipse((c - c * q, c - c * q, c + c * q, c + c * q), outline=col, width=t)
    d.ellipse((c * 0.02, c * 0.02, c * 1.98, c * 1.98), fill=thread)
    for q, n, s in ((0.88, 32, 0.045), (0.7, 24, 0.062), (0.5, 16, 0.07), (0.3, 10, 0.06)):
        for i in range(n):
            a = (i + 0.5) * 2 * math.pi / n
            x, y = c + math.cos(a) * c * q, c + math.sin(a) * c * q
            z = c * s
            d.ellipse((x - z, y - z, x + z, y + z), fill=wood)
            d.line((c + math.cos(a) * c * (q - s), c + math.sin(a) * c * (q - s), c + math.cos(a) * c * (q + s), c + math.sin(a) * c * (q + s)), fill=dark, width=4)
    for q in (0.79, 0.6, 0.41, 0.2):
        ring(q, 5, dark)
    ring(0.985, 8)
    return img


def runner(w, h):
    """A length of crocheted runner: it repeats along its length."""
    wood = (112, 76, 50)
    img = Image.new('RGB', (w, h), (232, 224, 202))
    d = ImageDraw.Draw(img)
    n = 12
    p = w / n
    for i in range(n + 1):
        for y, s in ((h * 0.07, 0.3), (h * 0.93, 0.3)):
            d.ellipse((i * p - p * s, y - p * s, i * p + p * s, y + p * s), fill=wood)
        for j in range(3):
            y = h * (0.32 + j * 0.18)
            x = (i + 0.5 * (j % 2)) * p
            s = 0.33
            d.polygon([(x - p * s, y), (x, y - p * s), (x + p * s, y), (x, y + p * s)], fill=wood)
    for y in (0.16, 0.22, 0.78, 0.84):
        d.line((0, h * y, w, h * y), fill=(190, 178, 150), width=4)
    for k in range(3):  # flowers down the middle
        x, y = w * (k + 0.5) / 3, h / 2
        for q in range(8):
            a = q * math.pi / 4
            d.ellipse((x + math.cos(a) * 20 - 13, y + math.sin(a) * 20 - 13, x + math.cos(a) * 20 + 13, y + math.sin(a) * 20 + 13), fill=(240, 233, 214), outline=(184, 172, 144), width=3)
        d.ellipse((x - 9, y - 9, x + 9, y + 9), fill=(184, 172, 144))
    return img


PEARL = [(226, 222, 208), (206, 210, 204), (232, 222, 200), (190, 198, 196)]


def pearl(d, r, pts):
    """A chip of mother of pearl."""
    d.polygon(pts, fill=r.choice(PEARL), outline=(40, 26, 18))


def star(d, r, x, y, s, n=8, inner=0.42, turn=0.0):
    for i in range(n):
        a = turn + i * 2 * math.pi / n
        b = math.pi / n
        tip = (x + math.cos(a) * s, y + math.sin(a) * s)
        l = (x + math.cos(a - b) * s * inner, y + math.sin(a - b) * s * inner)
        m = (x + math.cos(a + b) * s * inner, y + math.sin(a + b) * s * inner)
        pearl(d, r, [(x, y), l, tip])
        pearl(d, r, [(x, y), tip, m])


def walnut(w, h, seed, c=0x4e3020):
    n = noise(w, h, 40, seed)
    line = 0.5 + 0.5 * np.sin(np.arange(h)[:, None] / 3.2 + n * 14)
    return image(rgb(c)[None, None] * (0.82 + 0.3 * n + 0.1 * line)[..., None])


def inlay(w, h):
    """A band of bone and mother of pearl in walnut: it repeats along its length."""
    img = walnut(w, h, 2)
    d = ImageDraw.Draw(img)
    r = random.Random(1)
    for y in (0.07, 0.93):
        d.line((0, h * y, w, h * y), fill=(214, 200, 166), width=5)
    m = 24
    for i in range(m):
        for y in (0.17, 0.83):
            x = (i + 0.5) * w / m
            d.rectangle((x - 5, h * y - 5, x + 5, h * y + 5), fill=(216, 206, 178) if i % 2 else (28, 20, 16))
    for i in range(4):
        x = (i + 0.5) * w / 4
        star(d, r, x, h / 2, h * 0.27)
        e = (i + 1) * w / 4
        for o in (0, -w if i == 3 else 0):
            pearl(d, r, [(e + o - 14, h / 2), (e + o, h * 0.3), (e + o + 14, h / 2), (e + o, h * 0.7)])
    return img


def medallion(w, h):
    """The top of an octagonal table: a star of pearl in rings (the corners are never seen)."""
    img = walnut(w, h, 4)
    d = ImageDraw.Draw(img)
    r = random.Random(3)
    c = w / 2
    octo = lambda q: [(c + math.cos(math.pi / 8 + i * math.pi / 4) * c * q / math.cos(math.pi / 8), c + math.sin(math.pi / 8 + i * math.pi / 4) * c * q / math.cos(math.pi / 8)) for i in range(8)]
    d.line(octo(0.95) + octo(0.95)[:1], fill=(216, 202, 168), width=6)
    d.line(octo(0.76) + octo(0.76)[:1], fill=(216, 202, 168), width=5)
    for i in range(32):
        a = i * math.pi / 16
        k = 0.855 / max(math.cos(((a + math.pi / 8) % (math.pi / 4)) - math.pi / 8), 0.9)
        x, y = c + math.cos(a) * c * k, c + math.sin(a) * c * k
        z = c * 0.055
        pearl(d, r, [(x + math.cos(a + q * math.pi / 2) * z * (1.1 if q % 2 else 0.9), y + math.sin(a + q * math.pi / 2) * z * (1.1 if q % 2 else 0.9)) for q in range(4)])
    star(d, r, c, c, c * 0.7, 16, 0.6)
    d.ellipse((c - c * 0.4, c - c * 0.4, c + c * 0.4, c + c * 0.4), fill=(66, 40, 26), outline=(216, 202, 168), width=4)
    star(d, r, c, c, c * 0.37, 8, 0.45)
    d.ellipse((c - 12, c - 12, c + 12, c + 12), fill=(150, 48, 36))
    return img


def arcade(w, h):
    """One side of an octagonal table, its arch cut out in the model: lines and stars that follow it."""
    img = walnut(w, h, 6)
    d = ImageDraw.Draw(img)
    r = random.Random(5)
    bone = (216, 202, 168)
    d.rectangle((8, 8, w - 9, h - 1), outline=bone, width=4)
    star(d, r, w / 2, h * 0.125, w * 0.2)
    for x in (0.16, 0.84):
        star(d, r, w * x, h * 0.125, w * 0.1)
    d.line((8, h * 0.225, w - 8, h * 0.225), fill=bone, width=4)
    # the line round the arch: its shape is ARCH in wood.ts
    pts = [arch_at(t, w, h, 0.075) for t in np.linspace(0, 1, 40)]
    d.line([(w * 0.115, h), *pts, (w * 0.885, h)], fill=bone, width=4)
    for i in range(9):
        y = h * (0.6 + i * 0.045)
        for x in (0.055, 0.945):
            pearl(d, r, [(w * x - 6, y), (w * x, y - 11), (w * x + 6, y), (w * x, y + 11)])
    for x in (0.17, 0.83):
        star(d, r, w * x, h * 0.31, w * 0.1)
    return img


def arch_at(t, w, h, grow):
    """A pointed arch over a side of the table, from its left foot to its right: across and down."""
    half, top, spring = 0.31 + grow, 0.33 - grow * 0.35, 0.56
    s = abs(t * 2 - 1)
    # (each side is part of a big circle about the other side's foot)
    a = (1 - s) * math.acos(0.5)
    x = 1 - 2 * half * 0 - (1 - math.cos(a)) * 2
    up = math.sin(a) / math.sin(math.acos(0.5))
    return (w * (0.5 + (half * x) * (-1 if t < 0.5 else 1)), h * (spring - (spring - top) * up))


def dial(w, h):
    """The glass of a radio: wave bands and stations, lit from behind once."""
    a = grad(w, h, [(0, 0x24221c), (0.5, 0x3a3222), (1, 0x211f1a)])
    img = image(a)
    d = ImageDraw.Draw(img)
    gold, cream = (214, 176, 98), (232, 218, 180)
    rows = [('OC', ['PARIS', 'LONDRES', 'ROME', 'ATHÈNES']), ('OM', ['بيروت', 'دمشق', 'القاهرة', 'بغداد', 'عمّان']), ('OL', ['TUNIS', 'ALGER', 'ANKARA', 'NICOSIE'])]
    for i, (band, names) in enumerate(rows):
        y = h * (0.2 + i * 0.29)
        d.text((14, y), band, font=font(24), fill=gold, anchor='lm')
        d.line((70, y + 17, w - 60, y + 17), fill=gold, width=3)
        for q in range(41):
            x = 70 + (w - 130) * q / 40
            d.line((x, y + 17, x, y + (6 if q % 5 == 0 else 11)), fill=gold, width=3)
        for q, name in enumerate(names):
            x = 110 + (w - 210) * (q + 0.5) / len(names)
            if ord(name[0]) > 1000:
                arabic(d, (x, y - 4), name, 26, cream)
            else:
                d.text((x, y - 4), name, font=font(20), fill=cream, anchor='mm')
    d.rectangle((w * 0.62, 6, w * 0.62 + 5, h - 6), fill=(208, 60, 40))
    d.ellipse((w - 48, h * 0.3, w - 14, h * 0.3 + 34), fill=(84, 150, 74), outline=(24, 40, 22), width=3)
    d.pieslice((w - 48, h * 0.3, w - 14, h * 0.3 + 34), 60, 120, fill=(30, 54, 28))
    return img


def machine(w, h):
    """Gold transfers on the arm of a sewing machine."""
    img = Image.new('RGB', (w, h), (30, 28, 27))
    d = ImageDraw.Draw(img)
    gold, dim = (204, 162, 82), (140, 104, 52)
    d.rectangle((6, 6, w - 7, h - 7), outline=dim, width=3)
    d.rectangle((14, 14, w - 15, h - 15), outline=gold, width=3)
    arabic(d, (w / 2, h * 0.44), 'نرجس', 60, gold)
    d.text((w / 2, h * 0.79), 'NARJIS', font=font(20, SERIF), fill=gold, anchor='mm')
    for side in (-1, 1):
        for i in range(3):
            x = w / 2 + side * (w * 0.21 + i * w * 0.085)
            z = h * (0.26 - i * 0.035)
            d.arc((x - z, h / 2 - z, x + z, h / 2 + z), 20 if i % 2 else 200, 290 if i % 2 else 470, fill=gold, width=5)
            d.ellipse((x - 8, h / 2 - 8, x + 8, h / 2 + 8), fill=gold)
            for q in range(3):
                a = q * 2.1 + i
                d.ellipse((x + math.cos(a) * z * 1.25 - 5, h / 2 + math.sin(a) * z * 1.1 - 5, x + math.cos(a) * z * 1.25 + 5, h / 2 + math.sin(a) * z * 1.1 + 5), fill=(178, 60, 46) if q == 0 else dim)
    return img


def oilcloth(w, h):
    """Checked oilcloth with cherries: it repeats both ways."""
    cream, red, mid = (232, 222, 196), (178, 58, 48), (208, 142, 122)
    img = Image.new('RGB', (w, h), cream)
    d = ImageDraw.Draw(img)
    q = w // 4
    for i in range(4):
        for j in range(4):
            c = red if i % 2 and j % 2 else mid if i % 2 or j % 2 else cream
            d.rectangle((i * q, j * q, i * q + q - 1, j * q + q - 1), fill=c)
    for cx, cy in ((q / 2, q / 2), (q * 2.5, q * 2.5)):
        d.line((cx - 9, cy + 6, cx + 2, cy - 18), fill=(74, 98, 52), width=3)
        d.line((cx + 11, cy + 8, cx + 2, cy - 18), fill=(74, 98, 52), width=3)
        d.ellipse((cx + 1, cy - 25, cx + 19, cy - 14), fill=(88, 116, 60))
        d.ellipse((cx - 18, cy, cx - 1, cy + 17), fill=(166, 36, 36))
        d.ellipse((cx + 3, cy + 3, cx + 20, cy + 20), fill=(184, 44, 40))
    return img


def screen(w, h):
    """A television that is off: grey-green glass with a window in it."""
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.hypot((xx / w - 0.45), (yy / h - 0.4))
    a = mix(np.broadcast_to(rgb(0x5c645e), (h, w, 3)), np.broadcast_to(rgb(0x272b2a), (h, w, 3)), r * 1.7)
    img = image(a)
    shine = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(shine)
    for i in range(2):
        x = w * (0.14 + i * 0.1)
        d.polygon([(x, h * 0.2), (x + w * 0.08, h * 0.17), (x + w * 0.085, h * 0.5), (x + 6, h * 0.52)], fill=120)
    img.paste((206, 214, 206), (0, 0), shine.filter(ImageFilter.GaussianBlur(4)))
    return img


def magazine(w, h, kind):
    if kind == 0:
        img = Image.new('RGB', (w, h), (196, 74, 48))
        img.paste(rocks(w - 28, int(h * 0.56)), (14, int(h * 0.27)))
        d = ImageDraw.Draw(img)
        arabic(d, (w / 2, h * 0.12), 'ليالي الجبل', 40, (246, 232, 196), wide=w - 26)
        arabic(d, (w / 2, h * 0.91), 'عدد الصيف', 24, (246, 232, 196))
    else:
        img = Image.new('RGB', (w, h), (222, 206, 164))
        d = ImageDraw.Draw(img)
        img.paste(flowers(w - 28, int(h * 0.68)), (14, int(h * 0.26)))
        d.text((w / 2, h * 0.12), 'SAISONS', font=fit(d, 'SAISONS', 38, w - 26, SERIF), fill=(44, 82, 84), anchor='mm')
        d.line((14, h * 0.21, w - 14, h * 0.21), fill=(44, 82, 84), width=4)
    return img


def newspaper(w, h):
    img = Image.new('RGB', (w, h), (222, 214, 192))
    d = ImageDraw.Draw(img)
    arabic(d, (w / 2, 28), 'صدى الجبل', 42, (36, 32, 30), wide=w - 30)
    d.line((8, 56, w - 8, 56), fill=(50, 46, 42), width=4)
    r = random.Random(4)
    pic = np.asarray(bridge(100, 74).convert('L').convert('RGB'))
    img.paste(Image.fromarray(pic), (12, 96))
    arabic(d, (w / 2, 76), 'موسم التفاح في الجبل', 21, (36, 32, 30), wide=w - 24)
    for c in range(3):
        x0 = 12 + c * (w - 24) / 3
        for y in range(100 if c > 1 else 182, h - 12, 9):
            d.line((x0 + r.choice([0, 0, 0, 14]), y, x0 + (w - 24) / 3 - 8, y), fill=(112, 106, 98), width=3)
    return img


def music(w, h):
    """Two pages of a waltz: few staves, so that they can be told apart from across the room."""
    img = Image.new('RGB', (w, h), (230, 221, 196))
    d = ImageDraw.Draw(img)
    ink = (52, 45, 40)
    r = random.Random(6)
    gap = h * 0.021
    for p in range(2):
        x0, x1 = 22 + p * w / 2, w / 2 - 20 + p * w / 2
        if p == 0:
            d.text(((x0 + x1) / 2, h * 0.075), 'VALSE DU PRINTEMPS', font=fit(d, 'VALSE DU PRINTEMPS', 22, x1 - x0, SERIF), fill=ink, anchor='mm')
        for s in range(4):
            y = h * (0.185 + s * 0.2)
            for k in range(5):
                d.line((x0, y + k * gap, x1, y + k * gap), fill=(168, 158, 138), width=2)
            for x in (x0, x1):
                d.line((x, y, x, y + 4 * gap), fill=ink, width=2)
            # a clef, then bars of a long note and two short ones under a beam
            d.arc((x0 + 5, y - gap, x0 + 5 + gap * 2.2, y + gap * 4.6), 120, 60, fill=ink, width=4)
            bars = 4
            wide = (x1 - x0 - 24) / bars
            for b in range(bars):
                bx = x0 + 24 + b * wide
                if b:
                    d.line((bx, y, bx, y + 4 * gap), fill=(110, 100, 88), width=2)
                k = r.randrange(1, 4)
                stems = []
                for q, dy in ((0.2, 0), (0.52, r.choice([-1, 1])), (0.8, r.choice([0, 1]))):
                    nx, ny = bx + wide * q, y + (k + dy) * gap
                    d.ellipse((nx - 5, ny - 4, nx + 5, ny + 4), fill=ink)
                    d.line((nx + 4, ny, nx + 4, ny - gap * 3.1), fill=ink, width=2)
                    stems.append((nx + 4, ny - gap * 3.1))
                d.line(stems[1:], fill=ink, width=5)
    a = np.asarray(img, np.float32)
    fold = np.abs(np.arange(w) / w - 0.5)
    return image(a * (1 - 0.3 * np.exp(-fold * 26))[None, :, None])


def glass(w, h):
    """What an old looking glass shows: a dim room behind you, out of focus, one tall window in it."""
    a = grad(w, h, [(0, 0xaaa698), (0.16, 0x9d978a), (0.2, 0x8d877a), (0.68, 0x827b6d), (0.72, 0x6a5f50), (1, 0x7f7465)])
    img = image(a)
    d = ImageDraw.Draw(img)
    # the window and its light on the floor, a doorway, the dark shapes of furniture
    x0, x1, y0, y1 = w * 0.16, w * 0.42, h * 0.22, h * 0.6
    d.pieslice((x0, y0 - (x1 - x0) * 0.55, x1, y0 + (x1 - x0) * 0.55), 180, 360, fill=(224, 224, 210))
    d.rectangle((x0, y0, x1, y1), fill=(220, 222, 212))
    d.line(((x0 + x1) / 2, y0 - 20, (x0 + x1) / 2, y1), fill=(120, 112, 98), width=6)
    d.polygon([(w * 0.16, h * 0.78), (w * 0.44, h * 0.78), (w * 0.62, h * 0.94), (w * 0.24, h * 0.94)], fill=(176, 166, 144))
    d.rectangle((w * 0.72, h * 0.3, w * 0.98, h * 0.72), fill=(74, 66, 58))
    d.rectangle((w * 0.44, h * 0.58, w * 0.7, h * 0.76), fill=(70, 50, 38))
    soft = np.asarray(img.filter(ImageFilter.GaussianBlur(w * 0.035)), np.float32)
    # (silver gone grey towards the edges)
    yy, xx = np.mgrid[0:h, 0:w]
    edge = np.minimum(np.minimum(xx, w - xx), np.minimum(yy, h - yy)) / w
    return image(soft * (0.8 + 0.2 * np.clip(edge / 0.1, 0, 1))[..., None])


def bridal(w, h):
    """An end of the front of a bride's chest: walnut, a cypress of pearl under an arch, brass nails; mirrored at the other end."""
    img = walnut(w, h, 9, 0x5a3622)
    d = ImageDraw.Draw(img)
    r = random.Random(7)
    brass, bone = (206, 166, 84), (216, 202, 168)

    def nail(x, y, s=8):
        d.ellipse((x - s + 1, y - s + 2, x + s + 3, y + s + 4), fill=(38, 24, 16))
        d.ellipse((x - s, y - s, x + s, y + s), fill=brass)
        d.ellipse((x - s * 0.6, y - s * 0.7, x, y - s * 0.1), fill=(246, 222, 150))

    for i in range(15):
        x = 14 + i * (w - 28) / 14
        nail(x, 14)
        nail(x, h - 14)
    for i in range(1, 16):
        nail(14, 14 + i * (h - 28) / 16)
        nail(w - 14, 14 + i * (h - 28) / 16)
    for grow, t in ((0.1, 7), (0.055, 3)):
        pts = [arch_at(q, w, h, grow) for q in np.linspace(0, 1, 40)]
        pts = [(x, y - h * 0.13) for x, y in pts]
        low = h * (0.86 - (0.03 if grow < 0.1 else 0))
        d.line([(pts[0][0], low), *pts, (pts[-1][0], low), (pts[0][0], low)], fill=bone, width=t, joint='curve')
    cx = w / 2
    for i in range(11):  # the tree: chips of pearl in a tall flame
        t = i / 10
        y = h * (0.74 - t * 0.46)
        z = w * 0.13 * math.sin(math.pi * (0.2 + t * 0.76)) + 4
        for s in (-1, 1):
            pearl(d, r, [(cx, y + 14), (cx + s * z, y - 2), (cx + s * z * 0.4, y - 17), (cx, y - 8)])
    d.rectangle((cx - 4, h * 0.77, cx + 4, h * 0.82), fill=bone)
    for x in (0.27, 0.73):
        star(d, r, w * x, h * 0.72, w * 0.055)
    for x in (0.18, 0.82):
        star(d, r, w * x, h * 0.17, w * 0.085)
    return img


def letter(w, h):
    img = Image.new('RGB', (w, h), (230, 224, 206))
    d = ImageDraw.Draw(img)
    r = random.Random(2)
    d.rectangle((w - 44, 12, w - 14, 48), fill=(70, 106, 134), outline=(238, 234, 220), width=3)
    for i in range(13):
        y = 64 + i * 12
        x = w - 14 - (18 if i % 5 == 0 else 0)
        while x > (16 if i % 5 < 4 else w * 0.4):
            l = r.uniform(9, 24)
            pts = [(x - k * l / 5, y + r.uniform(-3.5, 3.5)) for k in range(6)]
            d.line(pts, fill=(58, 68, 108), width=3)
            x -= l + 7
    return img


def maker(w, h):
    """The maker's name inside a piano's lid."""
    img = Image.new('RGB', (w, h), (44, 28, 22))
    d = ImageDraw.Draw(img)
    d.text((w / 2, h / 2), 'Cèdre & Fils', font=font(27, 'freefont/FreeSerifBoldItalic.ttf'), fill=(210, 170, 92), anchor='mm')
    return img


def octave(w, h):
    """Seven white keys, the gaps between them dark."""
    img = Image.new('RGB', (w, h), (230, 224, 204))
    d = ImageDraw.Draw(img)
    r = random.Random(1)
    for i in range(7):
        k = r.uniform(0.95, 1.0)
        d.rectangle((i * w / 7, 0, (i + 1) * w / 7, h), fill=tuple(int(v * k) for v in (232, 226, 206)))
    for i in range(8):
        d.line((i * w / 7, 0, i * w / 7, h), fill=(70, 60, 50), width=5)
    return img


# name: its place on the page (across, down, width, height), who paints it, and the size it is painted for if that is another
PRINTS = {
    'village': (3, 89, 134, 97, village, (144, 104)),
    'ship': (329, 89, 124, 92, ship, (132, 98)),
    'bridge': (323, 227, 100, 76, bridge, (108, 82)),
    'cedar': (143, 135, 84, 106, cedar),
    'flowers': (233, 135, 84, 106, flowers, (92, 116)),
    'sampler': (3, 314, 80, 90, sampler, (92, 104)),
    'fruit': (89, 324, 100, 78, stilllife, (108, 84)),
    'rocks': (95, 408, 100, 72, rocks, (108, 78)),
    'calendar': (3, 192, 80, 116, calendar, (62, 90)),
    'spines': (3, 3, 384, 80, spines),
    'plateA': (289, 425, 66, 66, lambda w, h: dish(w, h, 0), (72, 72)),
    'plateB': (371, 309, 66, 66, lambda w, h: dish(w, h, 1), (72, 72)),
    'clock': (199, 295, 90, 90, clock, (76, 76)),
    'doily': (295, 309, 70, 70, doily, (84, 84)),
    'runner': (199, 247, 112, 42, runner),
    'inlay': (289, 391, 112, 28, inlay),
    'medallion': (3, 410, 86, 86, medallion, (80, 80)),
    'arcade': (459, 3, 44, 130, arcade),
    'dial': (143, 89, 180, 40, dial, (190, 42)),
    'machine': (323, 187, 140, 34, machine),
    'oilcloth': (443, 227, 64, 64, oilcloth),
    'screen': (89, 192, 48, 36, screen, (56, 42)),
    'magA': (393, 3, 52, 70, lambda w, h: magazine(w, h, 0), (46, 62)),
    'magB': (361, 425, 52, 70, lambda w, h: magazine(w, h, 1), (46, 62)),
    'newspaper': (443, 297, 48, 62, newspaper, (54, 70)),
    'music': (89, 247, 104, 71, music),
    'bridal': (201, 391, 82, 88, bridal, (92, 98)),
    'letter': (469, 139, 40, 54, letter),
    'maker': (407, 381, 96, 16, maker, (72, 12)),
    'octave': (95, 486, 66, 22, octave),
    'glass': (419, 403, 42, 64, glass),
}


def main():
    page = Image.new('RGB', (SIZE * K, SIZE * K), (90, 70, 54))
    for name, (x, y, w, h, paint, *own) in PRINTS.items():
        pw, ph = own[0] if own else (w, h)
        img = paint(pw * K, ph * K)
        assert img.size == (pw * K, ph * K), name
        img = img.resize((w * K, h * K), Image.LANCZOS)
        # its edge goes on a little way all round, so nothing of its neighbours shows when it is seen small
        wide = np.pad(np.asarray(img), ((BLEED * K, BLEED * K), (BLEED * K, BLEED * K), (0, 0)), 'edge')
        page.paste(Image.fromarray(wide), ((x - BLEED) * K, (y - BLEED) * K))
    here = os.path.dirname(os.path.abspath(__file__))
    page.resize((SIZE, SIZE), Image.LANCZOS).save(f'{here}/../../../public/textures/prints/home.webp', quality=88, method=6)
    if len(sys.argv) > 1:
        page.resize((1536, 1536), Image.LANCZOS).save(sys.argv[1])


if __name__ == '__main__':
    main()
