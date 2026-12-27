"""The "works" page (see PAGES in rooms.ts): sacks, crates, jars, tins, bricks and bread for the cellars, the bakery and
the building site. 512 by 512, drawn four times as big and shrunk.

  python3 tools/houses/prints/works.py

PLACES says where each print lies (left, top, width, height in points of the finished page); works.ts has the same table.
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

K = 4
BLEED = 3
OUT = os.path.join(os.path.dirname(__file__), '../../../public/textures/prints/works.webp')
PLACES = {
    'clay': (3, 3, 160, 160),
    'wheat': (169, 3, 160, 128),
    'lentils': (335, 3, 160, 128),
    'crateA': (169, 137, 160, 26),
    'crateB': (335, 137, 160, 26),
    'brick': (3, 169, 128, 128),
    'sooty': (137, 169, 128, 64),
    'cement': (137, 239, 96, 58),
    'copper': (239, 239, 22, 58),
    'flour': (271, 169, 128, 82),
    'flourEnd': (271, 257, 128, 24),
    'oilA': (405, 169, 68, 98),
    'oilSideA': (479, 169, 30, 98),
    'oilB': (405, 273, 68, 98),
    'oilSideB': (479, 273, 30, 98),
    'bread': (3, 303, 60, 60),
    'zaatar': (69, 303, 60, 60),
    'cheese': (135, 303, 60, 60),
    'meat': (201, 303, 60, 60),
    'sand': (267, 287, 92, 92),
    'bark': (365, 287, 34, 84),
    'makdous': (3, 369, 38, 36),
    'olives': (47, 369, 38, 36),
    'tomato': (91, 369, 38, 36),
    'honey': (135, 369, 38, 36),
    'turnip': (179, 369, 38, 36),
    'apricot': (223, 369, 38, 36),
    **{f'label{i}': (3 + 66 * (i % 4), 411 + 40 * (i // 4), 60, 34) for i in range(8)},
    'splash': (3, 491, 258, 18),
    'wicker': (267, 385, 60, 60),
    'concrete': (333, 385, 60, 60),
    'round': (399, 385, 40, 40),
    'split': (445, 385, 40, 40),
    'dial': (267, 451, 38, 38),
    'scale': (311, 451, 38, 38),
    'dialHot': (355, 451, 38, 38),
    'gauge': (491, 385, 18, 42),
    'plate': (399, 431, 68, 30),
    'press': (473, 431, 36, 30),
    'carton': (399, 467, 74, 42),
    'mazout': (479, 467, 30, 42),
}
rng = np.random.default_rng(7)
page = Image.new('RGB', (512 * K, 512 * K), (120, 110, 96))


def noise(w, h, cx, cy=None, wrap=False):
    """Soft noise, -1 to 1, with `cx` by `cy` waves across the picture."""
    cy = cy or max(1, round(cx * h / w))
    g = rng.uniform(-1, 1, (cy, cx))
    if wrap:
        g = np.tile(g, (3, 3))
        big = np.asarray(Image.fromarray(g.astype('f4')).resize((w * 3, h * 3), Image.BICUBIC))
        return big[h : 2 * h, w : 2 * w]
    return np.asarray(Image.fromarray(g.astype('f4')).resize((w, h), Image.BICUBIC))


def fbm(w, h, c, n=4, wrap=False):
    return sum(noise(w, h, c * 2**i, max(1, round(c * 2**i * h / w)), wrap) * 0.55**i for i in range(n))


step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
rgb = lambda c: np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255], 'f4')
flat = lambda w, h, c: np.ones((h, w, 1), 'f4') * rgb(c)
mix = lambda a, b, t: a + (b - a) * np.asarray(t)[..., None]
pic = lambda a: Image.fromarray(np.clip(a, 0, 255).astype('u1'))
arr = lambda im: np.asarray(im).astype('f4')


def size(name):
    return PLACES[name][2] * K, PLACES[name][3] * K


def grid(w, h):
    return np.meshgrid(np.arange(w), np.arange(h))


def put(name, a, wrap=False):
    """Lays a picture in its place, with its edge (or its other side, if it repeats) carried on round it."""
    x, y, w, h = PLACES[name]
    b = BLEED * K
    a = np.clip(arr(a) if isinstance(a, Image.Image) else a, 0, 255).astype('u1')
    assert a.shape[:2] == (h * K, w * K), (name, a.shape)
    page.paste(Image.fromarray(np.pad(a, ((b, b), (b, b), (0, 0)), 'wrap' if wrap else 'edge')), (x * K - b, y * K - b))


SANS = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
THIN = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
LATIN = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
SERIF = '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf'


def write(d, at, text, n, fill=255, font=None, wide=None):
    """Text centred on `at`; Arabic by itself runs from the right. `wide`: shrunk to fit."""
    arabic = any('\u0600' <= c <= '\u06ff' for c in text)
    opt = dict(direction='rtl', language='ar') if arabic else {}
    name = font or (SANS if arabic else LATIN)
    f = ImageFont.truetype(name, round(n))
    while wide and d.textlength(text, font=f, **opt) > wide:
        n *= 0.96
        f = ImageFont.truetype(name, round(n))
    d.text(at, text, font=f, fill=fill, anchor='mm', **opt)


def ink(w, h, draw, worn=0.35, blur=1.2, small=1.0):
    """What `draw` draws in white, as ink that did not take everywhere: 0 to 1."""
    im = Image.new('L', (w, h), 0)
    draw(ImageDraw.Draw(im))
    if small < 1:  # (shrunk towards a point above the middle)
        im = im.transform((w, h), Image.AFFINE, (1 / small, 0, w / 2 * (1 - 1 / small), 0, 1 / small, h * 0.3 * (1 - 1 / small)), Image.BICUBIC)
    a = arr(im.filter(ImageFilter.GaussianBlur(blur))) / 255
    gone = step(0.1, 0.9, fbm(w, h, 24, 3) + 0.25)
    return a * (1 - worn * gone)


# --- clay: a storage jar from its rim (top) to its foot: glaze run down from the neck, turning marks, salt bloom ---
w, h = size('clay')
x, y = grid(w, h)
t = y / h
rings = noise(w, h, 2, 90) * 0.5 + noise(w, h, 3, 34) * 0.5
base = mix(flat(w, h, 0xB98E70), flat(w, h, 0x9C7760), step(-0.8, 0.9, fbm(w, h, 4)))
base = mix(base, flat(w, h, 0xCDB092), 0.6 * step(0.2, 1.1, fbm(w, h, 3, 5)))
base *= 1 + 0.055 * rings[..., None] + 0.035 * noise(w, h, 160)[..., None]
bloom = step(0.25, 1.0, fbm(w, h, 5, 5) + 1.3 * step(0.66, 1.0, t) - 0.35)
base = mix(base, flat(w, h, 0xDCCDB4), 0.62 * bloom)
damp = step(0.93, 1.0, t + 0.03 * noise(w, h, 9, 1))
base = mix(base, flat(w, h, 0x6B4A36), 0.6 * damp)
run = np.interp(np.arange(w), np.arange(0, w + 40, 40), 0.2 + 0.03 * rng.uniform(-1, 1, len(np.arange(0, w + 40, 40))))
for cx, long, r in [(60, 0.05, 30), (170, 0.09, 13), (262, 0.03, 40), (372, 0.12, 12), (440, 0.03, 26), (540, 0.06, 15), (610, 0.02, 24)]:
    q = np.clip(1 - ((np.arange(w) - cx) / (r * 1.7)) ** 2, 0, 1)
    run = np.maximum(run, 0.2 + long * q**0.55)
glaze = step(0.006, -0.004, t - run[None, :])
lip = step(0.03, 0.0, np.abs(t - run[None, :] + 0.012))
green = mix(flat(w, h, 0x4F4A2E), flat(w, h, 0x6F5E38), step(-0.6, 0.8, fbm(w, h, 6)))
green = mix(green, flat(w, h, 0x37301F), 0.6 * lip)
green *= 1 + 0.05 * noise(w, h, 40, 60)[..., None]
put('clay', mix(base, green, glaze))


# --- sacks of hessian ---
def hessian(w, h, c=0xB59A6C):
    # (threads thinner than a point of the page would come out as a tartan: only their flecks, both ways)
    a = np.ones((h, w), 'f4') * 0.9 + 0.05 * noise(w, h, w // 6, h // 26) + 0.05 * noise(w, h, w // 26, h // 6)
    a += 0.05 * rng.uniform(-1, 1, (h // K, w // K)).repeat(K, 0).repeat(K, 1) + 0.05 * fbm(w, h, 5)
    return mix(flat(w, h, c) * a[..., None], flat(w, h, 0x86683F), 0.25 * step(0.2, 1.2, fbm(w, h, 3, 4)))


def stencil(d, boxes, c=0):
    """The bridges that hold a stencil together."""
    for b in boxes:
        d.rectangle(b, fill=c)


w, h = size('wheat')


def wheat(d):
    m = w // 2
    write(d, (m, 150), 'قمح', 190)
    write(d, (m, 292), 'سهل البقاع', 62)
    d.rectangle((m - 170, 345, m + 170, 351), fill=255)
    write(d, (m, 392), 'BLÉ DUR', 58)
    write(d, (m, 448), '50 KG', 44)
    stencil(d, [(m - 122, 60, m - 115, 240), (m + 92, 60, m + 99, 240)])


put('wheat', mix(hessian(w, h), flat(w, h, 0x2C3444), 0.85 * ink(w, h, wheat, 0.3, 2, 0.8)))


def lentils(d):
    m = w // 2
    d.ellipse((m - 175, 40, m + 175, 390), outline=255, width=9)
    write(d, (m, 170), 'عدس', 150)
    write(d, (m, 290), 'حبوب الجبل', 48, wide=250)
    write(d, (m, 440), 'LENTILLES · 40 KG', 40)
    stencil(d, [(m - 6, 30, m + 6, 60), (m - 6, 370, m + 6, 400), (m - 190, 205, m - 160, 217), (m + 160, 205, m + 190, 217)])


put('lentils', mix(hessian(w, h, 0xAE9468), flat(w, h, 0x7E2F24), 0.82 * ink(w, h, lentils, 0.3, 2, 0.8)))


# --- crate boards: rough pale poplar with a stencil ---
def board(w, h, c, dark, grain=1.0):
    x, y = grid(w, h)
    lines = 0.5 * noise(w, h, 5, max(4, h // 5)) + 0.5 * noise(w, h, 9, max(6, h // 2))
    return mix(flat(w, h, c), flat(w, h, dark), np.clip(0.42 + 0.5 * grain * lines + 0.2 * noise(w, h, 4, 1), 0, 1))


for name, words, c in [('crateA', ('تفاح الجبل', 'POMMES DU LIBAN'), 0x23412E), ('crateB', ('بساتين العين', 'VERGERS EL AÏN'), 0x6E2620)]:
    w, h = size(name)

    def crate(d):
        write(d, (w * 0.71, h * 0.46), words[0], 62, wide=w * 0.44)
        write(d, (w * 0.27, h * 0.5), words[1], 40, wide=w * 0.42)

    a = board(w, h, 0xD2B98D, 0x9A7F57)
    put(name, mix(a, flat(w, h, c), 0.85 * ink(w, h, crate, 0.3)))


# --- bricks: 3 across by 8 courses, 66 cm by 64 cm; `sooty` is the top half of the same wall, blackened from below ---
def bricks(w, h, courses):
    x, y = grid(w, h)
    bh, bw = h / courses, w / 3
    row = np.floor(y / bh).astype(int)
    sx = x + (row % 2) * bw / 2
    col = np.floor(sx / bw).astype(int) % 3
    fx, fy = sx % bw, y % bh
    wob = 1.6 * noise(w, h, 24, 24, True)
    edge = np.minimum(np.minimum(fx, bw - fx), np.minimum(fy, bh - fy)) + wob
    face = step(3.6, 6.4, edge)
    tone = rng.uniform(0, 1, (courses, 3))[row, col]
    a = mix(flat(w, h, 0x96604C), flat(w, h, 0xB58C6E), tone)
    a = mix(a, flat(w, h, 0x6E4A3E), 0.6 * (rng.uniform(0, 1, (courses, 3)) > 0.78)[row, col])
    a *= (1 + 0.09 * fbm(w, h, 12, 4, True) + 0.06 * noise(w, h, 128, 128, True))[..., None]
    a *= (0.86 + 0.14 * step(5, 13, edge))[..., None]
    joint = flat(w, h, 0xAFA592) * (0.86 + 0.1 * noise(w, h, 100, 100, True))[..., None]
    return mix(joint, a, face)


w, h = size('brick')
put('brick', bricks(w, h, 8), True)
w, h = size('sooty')
x, y = grid(w, h)
soot = np.clip(1.35 * (y / h) ** 0.9 * (1 - 0.8 * np.abs(2 * x / w - 1) ** 2) + 0.16 * fbm(w, h, 6), 0, 1)
soot *= step(0.98, 0.55, np.abs(2 * x / w - 1)) * step(0.0, 0.3, y / h)
# (it ends beside a mouth, not under it)
soot *= 1 - step(0.28, 0.46, np.abs(2 * x / w - 1)) * step(0.45, 1.0, y / h)
put('sooty', mix(bricks(w, h, 4), flat(w, h, 0x1E1A17), 0.93 * soot))


# --- paper sacks ---
def paper(w, h, c):
    folds = fbm(w, h, 5, 5)
    return flat(w, h, c) * (1 + 0.045 * folds + 0.02 * noise(w, h, 80))[..., None]


w, h = size('flour')


def flour_red(d):
    d.rectangle((0, 22, w, 40), fill=255)
    d.rectangle((0, h - 40, w, h - 22), fill=255)
    write(d, (w / 2, 118), 'طحين', 118)


def flour_blue(d):
    write(d, (w / 2, 212), 'مطاحن الوادي', 42)
    write(d, (w / 2, 252), 'FARINE DE BLÉ · TYPE 65 · 50 KG', 24)
    # an ear of wheat each side
    for s in (-1, 1):
        cx = w / 2 + s * 226
        d.line((cx, 60, cx, 250), fill=255, width=5)
        for k in range(6):
            for q in (-1, 1):
                yy = 66 + k * 20
                d.ellipse((cx + q * 12 - 8, yy, cx + q * 12 + 8, yy + 24), fill=255)


a = mix(paper(w, h, 0xE2D9C2), flat(w, h, 0xA83A2E), 0.88 * ink(w, h, flour_red, 0.15))
put('flour', mix(a, flat(w, h, 0x2E4B78), 0.88 * ink(w, h, flour_blue, 0.15)))
w, h = size('flourEnd')


def end_red(d):
    d.rectangle((0, h * 0.44, w, h * 0.56), fill=255)
    for k in (0.5,):
        d.rectangle((w * k - 120, 0, w * k + 120, h), fill=0)
        write(d, (w * k, h * 0.5), 'طحين', 62)


put('flourEnd', mix(paper(w, h, 0xDED4BC), flat(w, h, 0xA83A2E), 0.88 * ink(w, h, end_red, 0.15)))

w, h = size('cement')


def cement_band(d):
    d.rectangle((0, 0, w, h * 0.2), fill=255)
    d.rectangle((0, h * 0.86, w, h), fill=255)
    write(d, (w / 2, h * 0.42), 'إسمنت', 80)


def cement_words(d):
    write(d, (w / 2, h * 0.68), 'CIMENT PORTLAND', 32)
    write(d, (w / 2, h * 0.79), 'إسمنت الساحل · 50 كغ', 20)


a = mix(paper(w, h, 0xC9B48F), flat(w, h, 0x3E5B49), 0.9 * ink(w, h, cement_band, 0.2))
a = mix(a, flat(w, h, 0x33302B), 0.85 * ink(w, h, cement_words, 0.2))
put('cement', mix(a, flat(w, h, 0xBDB9AE), 0.45 * step(0.1, 0.9, fbm(w, h, 4))))


# --- beaten copper: hammer marks, tarnish, and the light of a window and the dark of a room painted into it (nothing in the game reflects) ---
w, h = size('copper')
x, y = grid(w, h)
s = x / w
a = mix(flat(w, h, 0x9A614A), flat(w, h, 0x6A4436), step(0.45, 0.02, s) * 0.8)
a = mix(a, flat(w, h, 0xD9A583), 0.75 * np.exp(-(((s - 0.72 + 0.03 * noise(w, h, 2, 3)) / 0.13) ** 2)) * (0.92 + 0.08 * noise(w, h, 8, 6)))
a = mix(a, flat(w, h, 0x584337), 0.32 * step(0.0, 1.0, noise(w, h, 7, 5) + 0.5 * noise(w, h, 15, 11) + 0.5 * (y / h) - 0.2))
put('copper', a * (1 + 0.05 * noise(w, h, 22, 18))[..., None])


# --- olive oil tins ---
def olive(d, cx, cy, s, leaf, fruit):
    """A sprig: a stem, leaves in pairs, olives."""
    at = lambda f: (cx + s * (f - 0.5) * 1.15, cy + s * (0.3 * np.cos(f * 2.8) - 0.02))
    d.line([at(k / 12) for k in range(12)], fill=leaf, width=max(3, round(s * 0.025)))
    for k in range(6):
        px, py = at(0.08 + k * 0.17)
        for up in (-1, 1):
            a = up * 1.0 - 0.35
            long = s * (0.4 - 0.025 * k)
            side = [(px + np.cos(a) * long * t - np.sin(a) * w_, py + np.sin(a) * long * t + np.cos(a) * w_) for q in (1, -1) for t in np.linspace(0, 1, 9)[:: q] for w_ in [q * long * 0.13 * np.sin(np.pi * t) ** 0.8]]
            d.polygon(side, fill=leaf)
        if k in (1, 2, 4):
            q = s * 0.09
            d.ellipse((px - q, py + s * 0.2 - q * 1.3, px + q, py + s * 0.2 + q * 1.3), fill=fruit)


def tin(name, side, field, band, gold, words, latin):
    w, h = size(name)
    im = pic(flat(w, h, field) * (1 + 0.03 * fbm(w, h, 4))[..., None])
    d = ImageDraw.Draw(im)
    g, b = tuple(int(v) for v in rgb(gold)), tuple(int(v) for v in rgb(band))
    d.rectangle((10, 10, w - 11, h - 11), outline=g, width=4)
    d.ellipse((w * 0.1, h * 0.11, w * 0.9, h * 0.58), fill=(233, 222, 184), outline=g, width=5)
    olive(d, w / 2, h * 0.33, w * 0.5, (84, 104, 52), (52, 44, 40))
    d.rectangle((0, h * 0.6, w, h * 0.79), fill=b)
    d.line((0, h * 0.6, w, h * 0.6), fill=g, width=4)
    d.line((0, h * 0.79, w, h * 0.79), fill=g, width=4)
    write(d, (w / 2, h * 0.69), words[0], 60, fill=(240, 228, 190), wide=w * 0.86)
    write(d, (w / 2, h * 0.84), words[1], 25, fill=g, wide=w * 0.8)
    write(d, (w / 2, h * 0.91), latin, 19, fill=g, wide=w * 0.8)
    put(name, im)
    w, h = size(side)
    im = pic(flat(w, h, field) * (1 + 0.03 * fbm(w, h, 2))[..., None])
    d = ImageDraw.Draw(im)
    d.rectangle((0, h * 0.6, w, h * 0.79), fill=b)
    d.line((0, h * 0.6, w, h * 0.6), fill=g, width=4)
    d.line((0, h * 0.79, w, h * 0.79), fill=g, width=4)
    write(d, (w / 2, h * 0.69), '16 L', 34, fill=(240, 228, 190))
    olive(d, w / 2, h * 0.33, w * 0.62, g, g)
    put(side, im)


tin('oilA', 'oilSideA', 0x4B6B3C, 0x7C2B22, 0xC9A24A, ('زيت زيتون', 'معصرة التلال'), "HUILE D'OLIVE VIERGE")
tin('oilB', 'oilSideB', 0xC8993A, 0x2F4A33, 0x5A3A1C, ('زيت بلدي', 'كروم الضيعة'), "HUILE D'OLIVE · 16 L")

# --- breads, seen from above; the disc fills its square ---
w, h = size('bread')
x, y = grid(w, h)
far = np.hypot(x - w / 2, y - h / 2) / (w / 2)


def crust(c, brown):
    rim = step(0.72, 0.98, far + 0.05 * noise(w, h, 7))
    a = mix(flat(w, h, c), flat(w, h, brown), 0.55 * rim + 0.12 * fbm(w, h, 8))
    return a


spots = step(0.35, 0.8, fbm(w, h, 9, 3) + 0.1)
a = crust(0xE2C594, 0xB98348)
put('bread', mix(a, flat(w, h, 0x8A5328), 0.75 * spots * step(1.0, 0.8, far)))
inside = step(0.88, 0.82, far + 0.035 * noise(w, h, 14))
herb = mix(flat(w, h, 0x545A2A), flat(w, h, 0x34391B), step(-0.4, 0.5, noise(w, h, 60)))
herb = mix(herb, flat(w, h, 0xC2A868), 0.9 * step(0.62, 0.8, noise(w, h, 80)))
herb = mix(herb, flat(w, h, 0x6E3A22), 0.5 * step(0.5, 0.8, noise(w, h, 40)))
put('zaatar', mix(crust(0xDDBB84, 0xAF773D), herb, inside * (0.9 + 0.1 * noise(w, h, 20))))
curd = mix(flat(w, h, 0xEFE0B4), flat(w, h, 0xE0BE77), step(-0.2, 0.8, fbm(w, h, 10)))
curd = mix(curd, flat(w, h, 0xA9682F), 0.85 * step(0.55, 0.95, fbm(w, h, 8, 3) + 0.15))
put('cheese', mix(crust(0xDDBB84, 0xAF773D), curd, inside))
mince = mix(flat(w, h, 0x8C4A2E), flat(w, h, 0x5E2D1E), step(-0.4, 0.6, noise(w, h, 48)))
mince = mix(mince, flat(w, h, 0xB4412C), 0.8 * step(0.5, 0.75, noise(w, h, 34)))
mince = mix(mince, flat(w, h, 0xD9B98C), 0.8 * step(0.66, 0.85, noise(w, h, 50)))
put('meat', mix(crust(0xDDBB84, 0xAF773D), mince, inside))

# --- sand (and, tinted, grain), repeats by mirroring ---
w, h = size('sand')
grit = noise(w, h, 184)
a = flat(w, h, 0xBFAA88) * (1 + 0.10 * fbm(w, h, 6) + 0.13 * grit + 0.07 * noise(w, h, 92))[..., None]
put('sand', mix(a, flat(w, h, 0x7A6248), 0.6 * step(0.72, 0.85, noise(w, h, 120))))

# --- bark, up the picture ---
w, h = size('bark')
ridge = np.abs(noise(w, h, 9, 7) + 0.5 * noise(w, h, 18, 14))
a = mix(flat(w, h, 0x54453A), flat(w, h, 0x8A7867), step(0.0, 0.42, ridge + 0.12 * noise(w, h, 34, 12)))
put('bark', mix(a, flat(w, h, 0x9CA08A), 0.45 * step(0.4, 1.0, fbm(w, h, 3, 4))) * (1 + 0.12 * noise(w, h, 40))[..., None])


# --- what is in the glass jars, as seen through the glass from the front: half of the jar's round ---
def glass(name, a, top, level=0.13):
    """Oil or brine up to `level` from the top, the bright edge of the glass at both sides."""
    w, h = size(name)
    x, y = grid(w, h)
    a = mix(a, flat(w, h, top), step(level + 0.02, level - 0.02, y / h + 0.01 * noise(w, h, 5, 1)))
    a = mix(a, flat(w, h, top) * 1.15, 0.5 * step(0.025, 0.0, np.abs(y / h - level)))
    side = np.abs(2 * x / w - 1)
    a = a * (1.06 - 0.42 * side**3)[..., None]
    put(name, mix(a, flat(w, h, 0xDDE2D6), 0.35 * step(0.03, 0.0, np.abs(x / w - 0.22))))


def lumps(name, back, colours, rx, ry, count, shine=0.35):
    """Fruit packed in a jar: overlapping ovals, each lit from above."""
    w, h = size(name)
    a = flat(w, h, back)
    x, y = grid(w, h)
    for k in range(count):
        cx, cy = rng.uniform(-0.05, 1.05) * w, (0.1 + 1.0 * (k + 0.5) / count) * h
        t = rng.uniform(-0.6, 0.6)
        dx, dy = (x - cx) * np.cos(t) + (y - cy) * np.sin(t), -(x - cx) * np.sin(t) + (y - cy) * np.cos(t)
        q = np.hypot(dx / rx, dy / ry)
        c = rgb(colours[k % len(colours)]) * rng.uniform(0.85, 1.12)
        body = c * (1.0 - 0.5 * step(0.35, 1.0, q) + shine * step(0.5, 0.0, np.hypot(dx / rx + 0.25, dy / ry + 0.35)))[..., None]
        a = mix(a, body, step(1.0, 0.93, q))
    return a


glass('makdous', lumps('makdous', 0x2A1C18, [0x4A2A36, 0x3A2230, 0x5B3228, 0x46303E], 30, 21, 34), 0xB08A34)
glass('olives', lumps('olives', 0x3E4320, [0x7C8238, 0x8D8B42, 0x6A7030, 0x9A9450], 15, 12, 95), 0xA7A560)
w, h = size('tomato')
a = mix(flat(w, h, 0x9A2A1A), flat(w, h, 0x7A1D13), step(-0.6, 0.8, fbm(w, h, 5)))
glass('tomato', a, 0xA9762F, 0.1)
a = mix(flat(w, h, 0xA8661C), flat(w, h, 0xC98A2C), step(-0.5, 0.9, fbm(w, h, 3)) * 0.7)
glass('honey', a, 0xCDA258, 0.09)
glass('turnip', lumps('turnip', 0x7E3046, [0xB95A72, 0xC87F8E, 0xA3445E, 0xD09AA2], 34, 10, 55, 0.2), 0xB4657A)
glass('apricot', lumps('apricot', 0xA85A18, [0xCF7D22, 0xC46E1C, 0xD88F32], 22, 18, 40, 0.25), 0xCF9242, 0.1)

# --- labels, written by hand ---
WORDS = [('مكدوس', '١٩٩٤'), ('زيتون', 'تشرين'), ('رب البندورة', 'آب'), ('عسل', 'سنديان'), ('كبيس لفت', 'أيلول'), ('مربى مشمش', '١٩٩٥'), ('دبس العنب', '١٩٩٤'), ('عرق', 'بلدي')]
for i, (what, when) in enumerate(WORDS):
    w, h = size(f'label{i}')
    a = arr(pic(paper(w, h, 0xE9DFC6)))
    im = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(im)
    write(d, (w * 0.5, h * 0.38), what, 68, font=THIN, wide=w * 0.8)
    write(d, (w * 0.5, h * 0.74), when, 26, font=THIN)
    # a hand's slant and wobble
    im = im.transform((w, h), Image.AFFINE, (1, 0.16, -0.16 * h * 0.5, 0.045, 1, -0.045 * w * 0.5), Image.BICUBIC)
    m = arr(im) / 255
    xs, ys = grid(w, h)
    m = m[np.clip(ys + 2.4 * noise(w, h, 5), 0, h - 1).astype(int), np.clip(xs + 2.4 * noise(w, h, 5), 0, w - 1).astype(int)]
    a = mix(a, flat(w, h, [0x25365E, 0x2A2A2E][i % 2]), 0.92 * m)
    im = pic(a)
    d = ImageDraw.Draw(im)
    c = [(168, 62, 48), (66, 92, 130)][i // 2 % 2]
    d.rectangle((9, 9, w - 10, h - 10), outline=c, width=4)
    d.rectangle((17, 17, w - 18, h - 18), outline=c, width=2)
    put(f'label{i}', im)

# --- a decorator's board: old pale wood splashed with paint ---
w, h = size('splash')
im = pic(board(w, h, 0xBFA57C, 0x8A6E4B))
d = ImageDraw.Draw(im)
for k in range(46):
    cx, cy, r = rng.uniform(0, w), rng.uniform(0, h), abs(rng.normal(0, 6)) + 1.5
    c = [(226, 221, 208), (226, 221, 208), (118, 150, 158), (196, 172, 116), (150, 84, 66)][rng.integers(0, 5)]
    d.ellipse((cx - r * rng.uniform(0.6, 1), cy - r, cx + r * rng.uniform(0.6, 1), cy + r), fill=c)
for cx, ww in [(90, 14), (330, 24), (800, 18)]:
    d.rounded_rectangle((cx, -10, cx + ww, rng.uniform(30, 60)), 8, fill=(226, 221, 208))
put('splash', im)

# --- woven willow, repeats ---
w, h = size('wicker')
x, y = grid(w, h)
rows, cols = 12, 6
fy = y * rows / h
row = np.floor(fy).astype(int)
wave = np.cos(np.pi * (x * cols / w + row))
round_ = np.sqrt(np.clip(1 - (2 * (fy % 1) - 1) ** 2, 0, 1))
tone = rng.uniform(0.82, 1.1, rows)[row]
a = flat(w, h, 0xB08A54) * (tone * (0.3 + 0.7 * round_) * (0.74 + 0.26 * wave) * (1 + 0.06 * noise(w, h, 60, 12, True)))[..., None]
put('wicker', a, True)

# --- concrete blocks: grey, full of little holes ---
w, h = size('concrete')
a = flat(w, h, 0xAFACA4) * (1 + 0.05 * fbm(w, h, 5) + 0.09 * noise(w, h, 120))[..., None]
a = mix(a, flat(w, h, 0x706C65), 0.75 * step(0.55, 0.8, noise(w, h, 120) + 0.25 * noise(w, h, 9)))
put('concrete', mix(a, flat(w, h, 0xC6C2B8), 0.6 * step(0.62, 0.8, noise(w, h, 74))))


# --- the ends of logs: a whole round (heart in the middle) and a split one (heart at the middle of the bottom edge) ---
def rings_of(name, cx, cy, reach):
    w, h = size(name)
    x, y = grid(w, h)
    dx, dy = x - cx, y - cy
    r = np.hypot(dx, dy) / reach + 0.02 * noise(w, h, 4)
    a = np.arctan2(dy, dx)
    q = (r * 11) % 1
    c = mix(flat(w, h, 0xD0AC78), flat(w, h, 0xA97F4E), 0.75 * step(0.45, 0.95, q))
    c = mix(c, flat(w, h, 0xA57B52), 0.4 * step(0.55, 0.1, r))
    c *= (1 + 0.05 * noise(w, h, 80))[..., None]
    for t in rng.uniform(-np.pi, np.pi, 5):
        off = np.abs(np.arctan2(np.sin(a - t), np.cos(a - t))) * np.hypot(dx, dy)
        c = mix(c, flat(w, h, 0x5E4631), 0.6 * step(2.6, 0.6, off + 2.5 * r) * step(0.05, 0.15, r))
    return mix(c, flat(w, h, 0x4B3A2D), step(0.93, 0.97, r))


w, h = size('round')
put('round', rings_of('round', w / 2, h / 2, w / 2))
put('split', rings_of('split', w / 2, h, h * 1.12))


# --- dials and plates ---
def dial(name, marks, words, red=None, needle=0.3, face=(233, 228, 212)):
    w, h = size(name)
    im = Image.new('RGB', (w, h), (58, 54, 50))
    d = ImageDraw.Draw(im)
    c, r = w / 2, w / 2 - 3
    d.ellipse((c - r, c - r, c + r, c + r), fill=face)
    if red:
        d.arc((c - r * 0.9, c - r * 0.9, c + r * 0.9, c + r * 0.9), red[0], red[1], fill=(184, 52, 38), width=9)
    n = len(marks)
    for k in range((n - 1) * 5 + 1):
        a = np.radians(135 + 270 * k / ((n - 1) * 5))
        big = k % 5 == 0
        q = 0.78 if big else 0.86
        d.line((c + np.cos(a) * r * q, c + np.sin(a) * r * q, c + np.cos(a) * r * 0.95, c + np.sin(a) * r * 0.95), fill=(40, 38, 36), width=5 if big else 2)
        if big:
            write(d, (c + np.cos(a) * r * 0.58, c + np.sin(a) * r * 0.58), marks[k // 5], 19, fill=(40, 38, 36))
    write(d, (c, c + r * 0.72), words, 17, fill=(40, 38, 36))
    a = np.radians(135 + 270 * needle)
    d.line((c - np.cos(a) * r * 0.2, c - np.sin(a) * r * 0.2, c + np.cos(a) * r * 0.78, c + np.sin(a) * r * 0.78), fill=(150, 34, 26), width=6)
    d.ellipse((c - 9, c - 9, c + 9, c + 9), fill=(44, 42, 40))
    put(name, im)


dial('dial', ['0', '20', '40', '60', '80', '100', '120'], '°C', (0, 45), 0.56)
dial('dialHot', ['0', '100', '200', '300', '400', '500'], '°C', None, 0.68)
dial('scale', ['0', '2', '4', '6', '8', '10'], 'كغ', None, 0.02, (238, 233, 220))
w, h = size('gauge')
im = Image.new('RGB', (w, h), (214, 208, 190))
d = ImageDraw.Draw(im)
for k in range(9):
    yy = h * (0.1 + 0.8 * k / 8)
    d.line((w * 0.55, yy, w * (0.8 if k % 2 else 0.95), yy), fill=(40, 38, 36), width=4)
write(d, (w * 0.28, h * 0.12), 'F', 24, fill=(40, 38, 36))
write(d, (w * 0.28, h * 0.88), 'E', 24, fill=(168, 40, 30))
put('gauge', im)
w, h = size('plate')
im = pic(flat(w, h, 0xB9B4A6) * (1 + 0.05 * noise(w, h, 6, 60))[..., None])
d = ImageDraw.Draw(im)
ink_ = (36, 35, 34)
d.rectangle((6, 6, w - 7, h - 7), outline=ink_, width=3)
d.rectangle((6, 6, w - 7, h * 0.4), fill=(122, 38, 30))
write(d, (w * 0.5, h * 0.23), 'نرجس · NARJISS', 30, fill=(232, 224, 204), wide=w * 0.8)
for k, s in enumerate(['CHAUDIÈRE  TYPE K4', '35 000 kcal/h · 3 bar', 'N° 20417']):
    write(d, (w * 0.5, h * (0.52 + 0.16 * k)), s, 17, fill=ink_)
put('plate', im)
w, h = size('press')
im = pic(flat(w, h, 0xB9B4A6) * (1 + 0.05 * noise(w, h, 4, 60))[..., None])
d = ImageDraw.Draw(im)
d.rectangle((5, 5, w - 6, h - 6), outline=ink_, width=3)
write(d, (w * 0.5, h * 0.3), 'PÉTRIN', 26, fill=(122, 38, 30))
write(d, (w * 0.5, h * 0.58), 'عجّانة', 28, fill=ink_)
write(d, (w * 0.5, h * 0.82), '380 V · 2 CV', 15, fill=ink_)
put('press', im)
w, h = size('mazout')
im = pic(flat(w, h, 0xD8D2BE) * (1 + 0.05 * fbm(w, h, 3))[..., None])
d = ImageDraw.Draw(im)
d.rectangle((6, 6, w - 7, h - 7), outline=(150, 40, 30), width=6)
write(d, (w * 0.5, h * 0.36), 'مازوت', 40, fill=(150, 40, 30), wide=w * 0.8)
write(d, (w * 0.5, h * 0.66), 'MAZOUT', 26, fill=ink_, wide=w * 0.8)
write(d, (w * 0.5, h * 0.82), '900 L', 20, fill=ink_)
put('mazout', im)
w, h = size('carton')
a = flat(w, h, 0xB28D5E) * (1 + 0.04 * fbm(w, h, 4) + 0.035 * noise(w, h, 90, 1))[..., None]


def carton(d):
    d.rectangle((0, h * 0.68, w, h * 0.86), fill=255)
    write(d, (w * 0.3, h * 0.34), 'بلاط', 74)
    d.rectangle((w * 0.62, h * 0.1, w * 0.62 + 90, h * 0.1 + 90), outline=255, width=7)
    d.line((w * 0.62 + 45, h * 0.1, w * 0.62 + 45, h * 0.1 + 90), fill=255, width=5)
    d.line((w * 0.62, h * 0.1 + 45, w * 0.62 + 90, h * 0.1 + 45), fill=255, width=5)


a = mix(a, flat(w, h, 0x7A3226), 0.85 * ink(w, h, carton, 0.2))
put('carton', mix(a, flat(w, h, 0xDCC9A2), 0.9 * ink(w, h, lambda d: write(d, (w * 0.5, h * 0.77), 'CARRELAGE 30 × 30 · 1,44 m²', 20), 0.1)))

# (a room's light makes colours stronger than they are on the page)
page = ImageEnhance.Color(page).enhance(0.8)
page.resize((512, 512), Image.LANCZOS).save(OUT, quality=88, method=6)
