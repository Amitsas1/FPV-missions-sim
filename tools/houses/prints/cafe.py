"""The coffee house's printed page (see PAGES in rooms.ts): labels, cards, boards, pictures, and what polished metal and
glass mirror. Drawn at four times its size and shrunk. All names are invented.

The places here (AT, in points of the finished 512 by 512 page) are the ones cafe.ts uses.
"""
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

N = 512
K = 4  # drawn this many times bigger
AT = {
    'menu': (0, 0, 160, 220),
    'pic0': (166, 2, 112, 87), 'pic1': (282, 2, 112, 87), 'pic2': (398, 2, 112, 87),
    'pic3': (166, 93, 112, 87), 'pic4': (282, 93, 112, 87), 'news': (398, 93, 112, 87),
    'script': (166, 184, 160, 36), 'maker': (330, 184, 84, 30), 'keys': (418, 184, 92, 36),
    'board': (0, 224, 168, 160), 'clock': (172, 224, 112, 112),
    'glass': (172, 341, 52, 43), 'clear': (290, 367, 104, 18), 'flags': (400, 367, 62, 18), 'chrome': (228, 341, 56, 43),
    'tin0': (2, 389, 88, 58), 'tin1': (2, 452, 88, 58),
    'inlay': (96, 484, 158, 24),
    'sweet0': (260, 389, 98, 60), 'sweet1': (260, 452, 98, 58),
    'end0': (362, 389, 46, 46), 'end1': (412, 389, 46, 46), 'gauge': (462, 389, 48, 46),
    'crate': (362, 440, 96, 36), 'tag0': (362, 481, 46, 28), 'tag1': (412, 481, 46, 28),
    'disc0': (463, 440, 22, 22), 'disc1': (488, 440, 22, 22),
    'ledger': (463, 466, 47, 43),
}
for i in range(8):
    AT[f'label{i}'] = (289 + (i % 4) * 56, 225 + (i // 4) * 71, 52, 67)
for i in range(10):
    AT[f'card{i}'] = (95 + (i % 5) * 32, 389 + (i // 5) * 47, 29, 42)

DEJA = '/usr/share/fonts/truetype/dejavu/'
LIB = '/usr/share/fonts/truetype/liberation/'
CAL = '/usr/share/fonts/truetype/crosextra/'
FONTS = {
    'ar': DEJA + 'DejaVuSans-Bold.ttf', 'ar-thin': DEJA + 'DejaVuSans.ttf', 'serif': LIB + 'LiberationSerif-Bold.ttf',
    'italic': LIB + 'LiberationSerif-BoldItalic.ttf', 'script': CAL + 'Caladea-BoldItalic.ttf', 'sans': LIB + 'LiberationSans-Bold.ttf',
}
page = Image.new('RGB', (N * K, N * K), (120, 104, 84))


def text(d, xy, s, font, size, fill, anchor='mm', **more):
    f = ImageFont.truetype(FONTS[font], round(size * K))
    if font.startswith('ar'):
        more.update(direction='rtl', language='ar')
    d.text((xy[0] * K, xy[1] * K), s, font=f, fill=fill, anchor=anchor, **more)


class Art:
    """One print: drawn in its own points (0, 0 at its top left), then put on the page with a bleed of its own edge."""

    def __init__(self, name, ground):
        self.name = name
        self.x, self.y, self.w, self.h = AT[name]
        self.im = Image.new('RGB', (self.w * K, self.h * K), ground)
        self.d = ImageDraw.Draw(self.im)

    def rect(self, x0, y0, x1, y1, fill=None, line=None, width=1.0):
        self.d.rectangle((x0 * K, y0 * K, x1 * K - 1, y1 * K - 1), fill=fill, outline=line, width=round(width * K))

    def oval(self, x, y, rx, ry, fill=None, line=None, width=1.0):
        self.d.ellipse(((x - rx) * K, (y - ry) * K, (x + rx) * K, (y + ry) * K), fill=fill, outline=line, width=round(width * K))

    def poly(self, pts, fill):
        self.d.polygon([(x * K, y * K) for x, y in pts], fill=fill)

    def line(self, pts, fill, width=1.0):
        self.d.line([(x * K, y * K) for x, y in pts], fill=fill, width=max(1, round(width * K)), joint='curve')

    def text(self, xy, s, font, size, fill, anchor='mm', **more):
        text(self.d, xy, s, font, size, fill, anchor, **more)

    def fit(self, xy, s, font, size, fill, width):
        """As big as `size`, or smaller so it is no wider than `width`."""
        more = dict(direction='rtl', language='ar') if font.startswith('ar') else {}
        f = ImageFont.truetype(FONTS[font], round(size * K))
        long = f.getlength(s, **more) / K
        self.text(xy, s, font, size * min(1, width / long), fill)

    def age(self, seed, grain=5, stain=9):
        """Old print: a fine grain and broad soft stains."""
        r = np.random.default_rng(seed)
        a = np.asarray(self.im).astype(np.float32)
        h, w = a.shape[:2]
        a += r.normal(0, grain, (h, w, 1))
        coarse = Image.fromarray((r.random((6, 7)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        a *= 1 - (np.asarray(coarse).astype(np.float32)[..., None] / 255) * stain / 100 * np.array([0.7, 1.0, 1.5])
        self.im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        self.d = ImageDraw.Draw(self.im)

    def soft(self, r):
        self.im = self.im.filter(ImageFilter.GaussianBlur(r * K))
        self.d = ImageDraw.Draw(self.im)

    def put(self, bleed=2):
        a = np.pad(np.asarray(self.im), ((bleed * K,) * 2, (bleed * K,) * 2, (0, 0)), mode='edge')
        page.paste(Image.fromarray(a), ((self.x - bleed) * K, (self.y - bleed) * K))


def mix(a, b, t):
    return tuple(round(p + (q - p) * t) for p, q in zip(a, b))


def fade(a, top, low, y0, y1):
    for y in range(round(y0 * K), round(y1 * K)):
        t = (y / K - y0) / (y1 - y0)
        a.d.line((0, y, a.w * K, y), fill=mix(top, low, t))


# --- the menu: chalk on a black board ---------------------------------------------------------------------------------
def menu():
    a = Art('menu', (40, 46, 42))
    r = np.random.default_rng(3)
    # wiped chalk: broad pale sweeps
    smear = Image.new('L', a.im.size, 0)
    s = ImageDraw.Draw(smear)
    for _ in range(46):
        x, y = r.integers(-100, a.w * K), r.integers(0, a.h * K)
        s.line((x, y, x + r.integers(120, 400), y + r.integers(-60, 60)), fill=int(r.integers(14, 40)), width=int(r.integers(20, 60)))
    a.im.paste((150, 158, 148), mask=smear.filter(ImageFilter.GaussianBlur(14)))
    a.d = ImageDraw.Draw(a.im)
    chalk, yellow, pink = (232, 230, 216), (238, 212, 128), (232, 168, 148)
    chalked = Art('menu', (0, 0, 0))
    c = chalked
    c.text((80, 20), 'قهوة الساحة', 'ar', 23, yellow)
    c.text((80, 41), 'Café de la Place', 'script', 14.5, chalk)
    c.line([(22, 53), (60, 54), (80, 51), (100, 54), (138, 53)], pink, 1.2)
    rows = [('قهوة تركية', 'Café turc', '٢٥'), ('شاي', 'Thé', '٢٥'), ('زهورات', 'Tisane', '٣٠'), ('يانسون', 'Anis', '٣٠'), ('ليموناضة', 'Citronnade', '٥٠'),
            ('عرق', 'Arak', '٧٥'), ('نبيذ', 'Vin', '١٠٠'), ('نرجيلة', 'Narguilé', '١٥٠')]
    for i, (ar, fr, price) in enumerate(rows):
        y = 66 + i * 17
        c.text((152, y), ar, 'ar', 12.5, chalk, 'rm')
        c.text((34, y + 0.5), fr, 'italic', 11, mix(chalk, (150, 160, 150), 0.25), 'lm')
        c.text((7, y), price, 'ar', 12, yellow, 'lm')
    c.line([(20, 199), (140, 198)], pink, 1.0)
    c.text((80, 209), 'أهلاً وسهلاً', 'ar', 13, pink)
    # (chalk catches only on the board's grain)
    ink = np.asarray(chalked.im).astype(np.float32)
    grain = np.asarray(Image.fromarray((r.random((a.h * 2, a.w * 2)) * 255).astype(np.uint8)).resize(a.im.size, Image.BICUBIC)).astype(np.float32)[..., None] / 255
    base = np.asarray(a.im).astype(np.float32)
    t = np.clip(ink.max(axis=2, keepdims=True) / 235, 0, 1) * (0.72 + 0.4 * grain).clip(0, 1)
    a.im = Image.fromarray((base * (1 - t) + ink * t).clip(0, 255).astype(np.uint8))
    a.put()


# --- framed pictures ---------------------------------------------------------------------------------------------------
def ridge(a, y, rise, colour, seed, step=3):
    r = random.Random(seed)
    pts, h = [(0, a.h), (0, y)], 0.0
    n = a.w // step + 1
    waves = [(r.uniform(0.5, 1) / (k + 1), r.uniform(0, 7), (k + 1) * r.uniform(0.8, 1.6)) for k in range(5)]
    for i in range(n + 1):
        h = sum(p * math.sin(q + f * i / n * math.tau) for p, q, f in waves)
        pts.append((i * step, y - h * rise))
    a.poly(pts + [(a.w, a.h)], colour)


def house(a, x, y, w, h, wall, roof, dark):
    a.rect(x, y - h, x + w, y, wall)
    a.rect(x + w * 0.72, y - h, x + w, y, mix(wall, dark, 0.35))
    a.poly([(x - 1, y - h), (x + w * 0.2, y - h - w * 0.32), (x + w * 0.8, y - h - w * 0.32), (x + w + 1, y - h)], roof)
    n = max(2, round(w / 5))
    for i in range(n):
        cx = x + w * (i + 0.5) / n
        a.rect(cx - w * 0.07, y - h * 0.72, cx + w * 0.07, y - h * 0.32, dark)


def pine(a, x, y, h, colour):
    a.rect(x - h * 0.03, y - h * 0.5, x + h * 0.03, y, mix(colour, (60, 40, 30), 0.6))
    a.oval(x, y - h * 0.72, h * 0.34, h * 0.2, colour)
    a.oval(x - h * 0.08, y - h * 0.8, h * 0.2, h * 0.14, mix(colour, (220, 220, 150), 0.18))


def pictures():
    # 0: the village in the hills, red roofs, painted
    a = Art('pic0', (180, 206, 214))
    fade(a, (138, 178, 200), (232, 226, 200), 0, 46)
    ridge(a, 34, 9, (150, 168, 178), 5)
    ridge(a, 46, 7, (126, 146, 128), 8)
    ridge(a, 58, 5, (104, 126, 84), 2)
    for i in range(5):
        a.line([(0, 62 + i * 5), (40, 60 + i * 5), (112, 66 + i * 5)], (186, 170, 122), 1.1)
    for x, y, w, h in [(12, 60, 15, 8), (34, 56, 12, 7), (52, 63, 18, 10), (78, 58, 14, 8), (94, 66, 16, 9), (24, 73, 18, 11), (66, 77, 20, 12)]:
        house(a, x, y, w, h, (236, 218, 180), (188, 82, 52), (74, 62, 56))
    for x, y, h in [(8, 70, 16), (48, 72, 18), (92, 78, 20), (104, 60, 12), (46, 86, 20)]:
        pine(a, x, y, h, (58, 88, 52))
    a.soft(0.35)
    a.age(1, 7, 8)
    a.put()
    # 1: an old photograph: a street with arcades, a tram, long shadows
    a = Art('pic1', (206, 184, 146))
    fade(a, (222, 206, 172), (240, 226, 196), 0, 50)
    ink = lambda t: mix((236, 220, 188), (66, 46, 32), t)
    a.poly([(0, 87), (0, 60), (48, 50), (66, 50), (112, 60), (112, 87)], ink(0.28))
    a.poly([(0, 0), (46, 30), (46, 52), (0, 68)], ink(0.5))
    a.poly([(112, 10), (70, 33), (70, 52), (112, 66)], ink(0.36))
    for i in range(4):
        x = 4 + i * 11.5
        t = (x + 4) / 46
        top, low = 26 + t * 13, 66 - t * 15
        a.rect(x, top + 6, x + 7 - t * 2, low, ink(0.85))
        a.oval(x + 3.5 - t, top + 6, 3.5 - t, 4, ink(0.85))
        a.rect(x + 1, 8 + t * 24, x + 5, 16 + t * 20, ink(0.8))
    for i in range(4):
        x = 74 + i * 9.6
        t = (x - 70) / 42
        a.rect(x, 40 - t * 6, x + 5, 53 + t * 10, ink(0.74))
        a.rect(x, 34 - t * 14, x + 4.5, 36 - t * 9, ink(0.7))
    a.rect(50, 40, 66, 57, ink(0.72))
    a.rect(51.5, 42, 64.5, 48, ink(0.12))
    a.rect(48.5, 38, 67.5, 40.5, ink(0.9))
    a.oval(58, 53, 1.8, 1.8, ink(0.05))
    for s in (-1, 1):
        a.line([(58 + s * 5, 58), (58 + s * 26, 87)], ink(0.62), 0.9)
    a.line([(58, 12), (58, 38)], ink(0.7), 0.6)
    for x, y, h in [(24, 74, 9), (28, 75, 9), (88, 70, 8), (76, 62, 5)]:
        a.rect(x - h * 0.13, y - h * 0.8, x + h * 0.13, y, ink(0.88))
        a.oval(x, y - h * 0.9, h * 0.12, h * 0.13, ink(0.8))
    a.soft(0.5)
    a.age(2, 11, 16)
    a.put()
    # 2: a poster: the coffee pot and two cups
    a = Art('pic2', (206, 92, 48))
    fade(a, (222, 146, 62), (186, 70, 42), 0, 87)
    for i in range(18):
        t = i / 18 * math.tau
        a.poly([(56, 44), (56 + 90 * math.cos(t), 44 + 90 * math.sin(t)), (56 + 90 * math.cos(t + 0.17), 44 + 90 * math.sin(t + 0.17))], (228, 164, 82))
    a.oval(56, 45, 27, 27, (240, 214, 156))
    a.poly([(47, 32), (61, 32), (65, 56), (42, 56)], (150, 82, 38))
    a.poly([(47, 32), (51, 32), (49, 56), (42, 56)], (214, 140, 72))
    a.poly([(61, 34), (88, 21), (90, 24), (62, 39)], (74, 46, 32))
    a.poly([(47, 32), (42, 30), (48, 37)], (150, 82, 38))
    a.oval(54, 32, 7, 1.8, (58, 34, 24))
    for x in (30, 80):
        a.oval(x, 65, 11, 2.6, (238, 230, 212))
        a.poly([(x - 6.5, 54), (x + 6.5, 54), (x + 4, 64), (x - 4, 64)], (246, 240, 226))
        a.oval(x, 54, 6.5, 1.6, (62, 36, 24))
        a.line([(x - 5.8, 58), (x + 5.8, 58)], (52, 96, 132), 1.4)
    for x in (52, 57):
        a.line([(x, 28), (x + 2, 23), (x - 1, 18), (x + 1, 13)], (250, 240, 214), 1.0)
    a.rect(0, 70, 112, 87, (72, 34, 28))
    a.text((56, 78.5), 'قهوة ع المهل', 'ar', 11.5, (246, 220, 160))
    a.age(4, 5, 8)
    a.put()
    # 3: the sea stacks off the city, evening
    a = Art('pic3', (230, 170, 110))
    fade(a, (110, 142, 168), (244, 196, 132), 0, 48)
    fade(a, (190, 158, 128), (44, 88, 108), 48, 87)
    a.oval(82, 41, 5, 5, (252, 226, 160))
    for i in range(16):
        y = 50 + i * 2.2
        a.line([(82 - i * 1.6, y), (82 + i * 1.4, y)], mix((250, 214, 150), (90, 120, 130), i / 18), 0.8)
    rock, lit = (92, 72, 62), (176, 130, 92)
    a.poly([(20, 58), (22, 24), (34, 19), (50, 22), (52, 58), (44, 58), (42, 46), (37, 41), (32, 46), (31, 58)], rock)
    a.poly([(44, 22), (50, 22), (52, 58), (44, 58)], lit)
    a.poly([(60, 60), (62, 36), (67, 31), (70, 38), (71, 60)], rock)
    a.poly([(67, 31), (70, 38), (71, 60), (67, 60)], lit)
    a.line([(16, 59), (56, 59)], (228, 214, 190), 0.9)
    a.line([(57, 61), (74, 61)], (228, 214, 190), 0.9)
    a.poly([(88, 66), (102, 66), (99, 70), (91, 70)], (62, 44, 40))
    a.poly([(94, 65), (94, 52), (102, 63)], (236, 222, 194))
    a.soft(0.35)
    a.age(6, 7, 10)
    a.put()
    # 4: cedars in the snow
    a = Art('pic4', (190, 204, 214))
    fade(a, (120, 156, 186), (222, 226, 224), 0, 44)
    ridge(a, 34, 10, (206, 214, 222), 21)
    ridge(a, 40, 7, (176, 190, 204), 13)
    ridge(a, 60, 4, (238, 238, 234), 4)
    for x, y, h in [(28, 74, 52), (78, 80, 60), (52, 64, 26), (100, 66, 24)]:
        a.poly([(x - h * 0.05, y), (x + h * 0.05, y), (x + h * 0.02, y - h * 0.9), (x - h * 0.02, y - h * 0.9)], (78, 60, 48))
        # (a cedar spreads in flat shelves, widest half-way up, and its top is flat too)
        for k, w in enumerate((0.3, 0.44, 0.5, 0.42, 0.3, 0.2)):
            w, yy, lean = h * w, y - h * (0.34 + 0.115 * k), h * 0.05 * (1 if k % 2 else -1)
            a.poly([(x - w + lean, yy), (x - w * 0.7 + lean, yy - h * 0.045), (x + w * 0.75 + lean, yy - h * 0.05), (x + w + lean, yy - h * 0.005), (x + w * 0.5 + lean, yy + h * 0.02), (x - w * 0.5 + lean, yy + h * 0.025)], (42, 72, 56))
            a.poly([(x - w * 0.8 + lean, yy - h * 0.025), (x - w * 0.6 + lean, yy - h * 0.052), (x + w * 0.65 + lean, yy - h * 0.058), (x + w * 0.85 + lean, yy - h * 0.03)], (232, 236, 236))
        a.poly([(x, y), (x + h * 0.6, y + 3), (x + h * 0.6, y + 5), (x - 3, y + 2)], (190, 204, 220))
    a.soft(0.35)
    a.age(8, 6, 8)
    a.put()


def news():
    """A newspaper: columns nobody can read."""
    a = Art('news', (216, 208, 186))
    r = random.Random(4)
    a.rect(4, 4, 108, 15, (58, 54, 50))
    a.text((56, 9), 'جريدة الجبل', 'ar', 9.5, (226, 218, 198))
    a.line([(4, 17.5), (108, 17.5)], (70, 66, 60), 0.6)
    grey = (112, 106, 96)
    a.rect(40, 32, 74, 56, (120, 114, 104))
    a.poly([(40, 56), (40, 48), (52, 38), (60, 46), (66, 42), (74, 50), (74, 56)], (78, 74, 68))
    for x0, x1 in [(4, 21), (22, 38), (40, 56), (58, 74), (76, 91), (93, 108)]:
        y = 21.0
        while y < 84:
            if 38 < x0 < 75 and y < 58:
                if y < 30:
                    a.rect(40, 21, 74, 24, (64, 60, 56))
                    a.rect(46, 26, 74, 29, (64, 60, 56))
                y = 59.0
                continue
            head = r.random() < 0.07
            a.rect(x0 + (0 if r.random() > 0.15 else 5), y, x1, y + (1.9 if head else 0.75), (72, 68, 62) if head else grey)
            y += 3.4 if head else 1.75
    a.age(9, 4, 10)
    a.put()


# --- metal and glass: what they mirror, by the way each point faces (across: round; down: from up to down) ---------------
def mirrors():
    def ball(name, f):
        a = Art(name, (0, 0, 0))
        h, w = a.h * K, a.w * K
        v, u = np.mgrid[0:h, 0:w]
        el = 90 - 180 * (v + 0.5) / h
        az = -180 + 360 * (u + 0.5) / w
        a.im = Image.fromarray(np.clip(f(az, el), 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2 * K / 2))
        a.put()

    step = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
    lump = lambda x, c, w: np.exp(-(((x - c) / w) ** 2))

    def chrome(az, el):
        # the ceiling, a bright band of wall, the dark line of the room's far side, the floor
        up = 186 + 58 * lump(el, 30, 20) + 14 * step(el, 55, 90)
        low = 128 + 60 * lump(el, -34, 22) - 34 * step(-el, 55, 90)
        t = step(el, 0, 10)
        g = low * (1 - t) + up * t - 84 * lump(el, -5, 8)
        # two windows to the left, a dark doorway to the right
        tall = step(el, -26, -4) * (1 - step(el, 38, 54))
        g += 95 * lump(az, -52, 13) * tall + 60 * lump(az, -84, 8) * tall
        g -= 46 * lump(az, 42, 15) * (1 - step(el, 30, 60)) + 20 * lump(az, 4, 12) * (1 - step(np.abs(el), 20, 50))
        # (and behind: a doorway's light either side)
        g += 26 * lump(az, 92, 16) + 80 * lump(az, 136, 12) * tall + 60 * lump(az, -148, 10) * tall
        warm = (1 - t)[..., None] * np.array([10, 0, -14])
        return g[..., None] * np.array([1.0, 0.99, 0.965]) + warm

    def glass(az, el):
        # dark in the middle, a window's streak, light coming through at the edges
        g = 92 + 34 * step(np.abs(az), 40, 120) + 40 * step(el, 20, 80)
        g += 150 * lump(az, -44, 9) * (1 - step(np.abs(el - 4), 34, 60)) + 44 * lump(az, 60, 12) + 90 * lump(az, 150, 8) * (1 - step(np.abs(el - 4), 34, 60))
        return np.repeat(g[..., None], 3, axis=2)

    def clear(az, el):
        # clear glass: mostly the light room behind it, with streaks down its sides
        g = 198 + 8 * np.cos(np.radians(az * 2)) + 16 * step(el, 20, 80)
        for at, wide, much in ((-52, 11, 78), (-20, 8, -46), (24, 7, 30), (58, 10, -58), (96, 12, 44), (-104, 12, -40), (142, 11, 66), (-150, 10, -44)):
            g += 0.62 * much * lump(az, at, wide)
        return g[..., None] * np.array([0.97, 1.0, 0.99])

    ball('clear', clear)
    ball('chrome', chrome)
    ball('glass', glass)


# --- the espresso machine's name, plates, dials ------------------------------------------------------------------------
def plates():
    a = Art('script', (150, 30, 26))
    fade(a, (170, 38, 30), (128, 22, 20), 0, 36)
    cream = (242, 230, 200)
    f = ImageFont.truetype(FONTS['script'], 31 * K)
    # a leaning, joined-up hand: drawn upright and pushed over
    big = Image.new('L', (a.w * K, a.h * K), 0)
    ImageDraw.Draw(big).text((78 * K, 16 * K), 'Aurelina', font=f, fill=255, anchor='mm')
    lean = big.transform(big.size, Image.AFFINE, (1, 0.22, -0.22 * 16 * K, 0, 1, 0), Image.BICUBIC)
    a.im.paste((70, 10, 10), (round(0.8 * K), round(0.9 * K)), lean)
    a.im.paste(cream, mask=lean)
    a.d = ImageDraw.Draw(a.im)
    a.poly([(28, 30.2), (70, 28.2), (134, 29.6), (72, 31.2)], cream)
    a.put()

    a = Art('maker', (176, 138, 62))
    a.rect(1.5, 1.5, 82.5, 28.5, None, (72, 50, 22), 1.0)
    a.text((42, 9.5), 'خزائن الصخرة', 'ar', 11, (58, 38, 18))
    a.fit((42, 21), 'SAKHRA · BEYROUTH', 'serif', 8, (58, 38, 18), 74)
    a.age(5, 5, 14)
    a.put()

    # the till's keys, in rows, seen square on
    a = Art('keys', (112, 78, 36))
    for j in range(3):
        for i in range(8):
            x, y = 6.6 + i * 11.3, 6.4 + j * 11.6
            a.oval(x + 0.5, y + 0.9, 4.9, 4.9, (52, 34, 18))
            a.oval(x, y, 4.7, 4.7, (190, 160, 92))
            a.oval(x, y, 3.7, 3.7, (236, 228, 206) if i < 6 else (160, 44, 34))
            a.text((x, y), '١٢٣٤٥٦٧٨٩'[(i + j * 3) % 9], 'ar', 5.4, (50, 40, 34) if i < 6 else (240, 226, 200))
    a.put()

    # the sum in the till's window, on three flags
    a = Art('flags', (30, 27, 25))
    for i, n in enumerate('٧٥٠'):
        a.rect(9 + i * 15.5, 1.5, 22 + i * 15.5, 16.5, (232, 224, 202))
        a.text((15.5 + i * 15.5, 9), n, 'ar', 13, (40, 32, 28))
    a.put()

    a = Art('gauge', (196, 194, 186))
    a.oval(24, 23, 22.5, 22.5, (72, 68, 62))
    a.oval(24, 23, 20, 20, (238, 232, 214))
    for i in range(11):
        t = math.radians(-135 + 27 * i)
        s, c = math.sin(t), -math.cos(t)
        a.line([(24 + 14 * s, 23 + 14 * c), (24 + 18 * s, 23 + 18 * c)], (170, 40, 32) if i > 7 else (40, 38, 36), 1.4)
    a.line([(24 - 3, 23 + 4), (24 + 9, 23 - 12)], (30, 28, 26), 1.7)
    a.oval(24, 23, 2.6, 2.6, (60, 50, 40))
    a.put()


def clock():
    a = Art('clock', (226, 214, 184))
    a.oval(56, 56, 60, 60, (226, 214, 184))
    a.oval(56, 56, 53, 53, None, (60, 44, 34), 1.4)
    a.oval(56, 56, 49, 49, None, (60, 44, 34), 0.6)
    for i in range(60):
        t = math.radians(i * 6)
        s, c = math.sin(t), -math.cos(t)
        a.line([(56 + 49 * s, 56 + 49 * c), (56 + 53 * s, 56 + 53 * c)], (60, 44, 34), 1.8 if i % 5 == 0 else 0.6)
    for i, n in enumerate(['١٢', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '١٠', '١١']):
        t = math.radians(i * 30)
        a.text((56 + 40 * math.sin(t), 56 - 40 * math.cos(t)), n, 'ar', 14, (46, 34, 28))
    a.text((56, 77), 'BEYROUTH', 'serif', 5.5, (110, 84, 60))
    a.age(12, 3, 12)
    a.put()


# --- bottles and tins ---------------------------------------------------------------------------------------------------
def grapes(a, x, y, s, colour, leaf):
    for j, n in enumerate((4, 3, 2, 1)):
        for i in range(n):
            a.oval(x + (i - (n - 1) / 2) * s * 1.7, y + j * s * 1.5, s, s, colour)
            a.oval(x + (i - (n - 1) / 2) * s * 1.7 - s * 0.3, y + j * s * 1.5 - s * 0.3, s * 0.3, s * 0.3, mix(colour, (255, 255, 255), 0.5))
    a.poly([(x, y - s), (x + s * 3, y - s * 3.2), (x + s * 4, y - s * 1.4), (x + s * 1.6, y - s * 0.6)], leaf)


def labels():
    ink = (44, 36, 34)
    # 0, 1: arak
    a = Art('label0', (236, 230, 210))
    a.rect(1.5, 1.5, 50.5, 65.5, None, (28, 74, 120), 2)
    grapes(a, 25, 9, 2.6, (92, 132, 84), (54, 92, 54))
    a.fit((26, 31), 'عرق', 'ar', 20, (28, 74, 120), 38)
    a.rect(4, 41, 48, 51, (28, 74, 120))
    a.fit((26, 46), 'NASMA', 'sans', 9.5, (240, 234, 214), 36)
    a.text((26, 56), 'نسمة', 'ar', 8.5, (150, 40, 34))
    a.put()
    a = Art('label1', (166, 36, 30))
    a.oval(26, 24, 21, 19, (238, 222, 176))
    a.oval(26, 24, 18.5, 16.5, None, (178, 134, 52), 1)
    a.fit((26, 23), 'عرق', 'ar', 20, (120, 24, 22), 32)
    a.fit((26, 50), 'الغيمة', 'ar', 14, (242, 224, 170), 40)
    a.fit((26, 61), 'ARAK 50°', 'serif', 7.5, (242, 224, 170), 42)
    a.put()
    # 2, 3: wine
    a = Art('label2', (234, 226, 204))
    a.rect(2, 2, 50, 65, None, (120, 96, 60), 0.7)
    for i in range(6):
        a.line([(8 - i * 0.6, 27 - i * 2.4), (26, 24.5 - i * 2.4), (44 + i * 0.6, 27 - i * 2.4)], (126, 104, 78), 0.7)
    house(a, 19, 15, 14, 6, (222, 206, 170), (150, 70, 50), (90, 70, 56))
    a.fit((26, 35), 'Domaine', 'italic', 11, (110, 24, 34), 40)
    a.fit((26, 44), 'des Terrasses', 'italic', 9, (110, 24, 34), 43)
    a.fit((26, 53), 'كروم الجلالي', 'ar', 7.5, ink, 40)
    a.fit((26, 60), '1964', 'serif', 7, ink, 40)
    a.put()
    a = Art('label3', (52, 60, 48))
    a.rect(2.5, 2.5, 49.5, 64.5, None, (196, 160, 84), 1)
    a.oval(26, 20, 10, 10, (178, 48, 42))
    a.oval(23, 17, 3, 3, (216, 110, 90))
    a.poly([(22, 11), (23, 6), (25, 9), (26, 5), (27, 9), (29, 6), (30, 11)], (178, 48, 42))
    a.fit((26, 41), 'رمانة', 'ar', 15, (232, 214, 160), 38)
    a.fit((26, 53), 'Clos Roummane', 'italic', 8, (232, 214, 160), 43)
    a.fit((26, 60), 'VIN DE MONTAGNE', 'serif', 5, (200, 176, 120), 38)
    a.put()
    # 4, 5: soda
    a = Art('label4', (240, 232, 212))
    a.oval(26, 27, 21, 21, (222, 116, 34))
    a.oval(26, 27, 18, 18, None, (246, 190, 96), 1.2)
    a.fit((26, 26), 'كوكو', 'ar', 18, (250, 240, 214), 32)
    a.rect(0, 51, 52, 67, (30, 92, 66))
    a.fit((26, 59), 'KOUKOU', 'sans', 11, (246, 238, 214), 42)
    a.put()
    a = Art('label5', (238, 204, 70))
    for i in range(-3, 6):
        a.poly([(i * 14, 67), (i * 14 + 7, 67), (i * 14 + 33, 0), (i * 14 + 26, 0)], (244, 224, 130))
    a.rect(0, 19, 52, 44, (28, 96, 76))
    a.fit((26, 31), 'فرفورة', 'ar', 17, (246, 238, 210), 44)
    a.fit((26, 53), 'LIMONADE', 'sans', 8.5, (28, 96, 76), 42)
    a.text((26, 10), 'غازوزة', 'ar', 9, (150, 40, 30))
    a.put()
    # 6: brandy; 7: rose syrup
    a = Art('label6', (30, 28, 28))
    a.rect(2.5, 2.5, 49.5, 64.5, None, (198, 156, 72), 1.2)
    for i in range(7):
        t = math.radians(-60 + 20 * i)
        a.line([(26, 24), (26 + 14 * math.sin(t), 24 - 14 * math.cos(t))], (198, 156, 72), 1.1)
    a.oval(26, 24, 5, 5, (198, 156, 72))
    a.fit((26, 37), 'Vieux', 'italic', 11, (224, 190, 110), 40)
    a.fit((26, 48), 'NOYER', 'serif', 12, (224, 190, 110), 40)
    a.fit((26, 59), 'V.S.O.P.', 'serif', 6.5, (224, 190, 110), 40)
    a.put()
    a = Art('label7', (236, 214, 204))
    a.rect(2, 2, 50, 65, None, (172, 64, 84), 1.2)
    for k, c in ((11, (196, 78, 98)), (8, (214, 110, 124)), (5, (186, 60, 84)), (2.2, (228, 146, 150))):
        a.oval(26 + (11 - k) * 0.16, 19 - (11 - k) * 0.14, k, k * 0.92, c)
    a.poly([(34, 27), (44, 24), (46, 30), (38, 33)], (84, 116, 72))
    a.poly([(18, 27), (8, 24), (6, 30), (14, 33)], (84, 116, 72))
    a.fit((26, 41), 'شراب الورد', 'ar', 12, (142, 40, 62), 42)
    a.fit((26, 54), 'SIROP DE ROSE', 'serif', 8, (142, 40, 62), 42)
    a.put()


def tins():
    for name, ground, band, words in (('tin0', (150, 34, 28), (240, 222, 172), ('بن الغيمة', 'CAFÉ GHAYMA')), ('tin1', (28, 84, 78), (238, 226, 190), ('بن الساحة', 'MOULU · 500 g'))):
        a = Art(name, ground)
        gold = (206, 160, 74)
        a.rect(0, 2, 88, 4, gold)
        a.rect(0, 54, 88, 56, gold)
        a.oval(44, 28, 25, 22, band)
        a.oval(44, 28, 22.8, 19.8, None, gold, 1)
        a.fit((44, 24), words[0], 'ar', 14, mix(ground, (20, 10, 10), 0.3), 39)
        a.fit((44, 37), words[1], 'serif', 6.8, (60, 40, 30), 34)
        for x in (9, 79):
            a.oval(x, 28, 5, 9, band)
            a.poly([(x - 3, 22), (x + 3, 22), (x + 2, 33), (x - 2, 33)], (100, 58, 34))
        a.put()


def ends():
    """The end of a bottle lying in the cellar: its hollow foot, dust, a glint."""
    for name, glass, seed in (('end0', (48, 66, 40), 1), ('end1', (74, 54, 34), 2)):
        a = Art(name, mix(glass, (0, 0, 0), 0.45))
        for k, t in ((22, 0.0), (20.5, 0.22), (18.5, 0.42), (16.5, 0.12), (14, -0.4), (10, -0.55), (6, -0.3), (3, 0.1)):
            a.oval(23, 23, k, k, mix(glass, (214, 206, 180), t) if t > 0 else mix(glass, (8, 8, 6), -t))
        a.soft(0.7)
        for r0, t0, t1, c, w in ((19.4, 195, 290, (206, 208, 178), 2.0), (12.5, 20, 100, (132, 140, 100), 1.6)):
            a.d.arc(((23 - r0) * K, (23 - r0) * K, (23 + r0) * K, (23 + r0) * K), t0, t1, fill=c, width=round(w * K))
        a.soft(0.5)
        a.age(seed, 6, 20)
        a.put()


# --- games ----------------------------------------------------------------------------------------------------------------
def board():
    a = Art('board', (120, 72, 40))
    r = np.random.default_rng(5)
    walnut = np.asarray(Image.fromarray((r.random((a.h, 5)) * 255).astype(np.uint8)).resize(a.im.size, Image.BICUBIC)).astype(np.float32)[..., None] / 255
    a.im = Image.fromarray((np.array([104, 60, 34]) + walnut * np.array([44, 30, 20])).astype(np.uint8))
    a.d = ImageDraw.Draw(a.im)
    ivory, ebony, red = (230, 210, 166), (46, 30, 24), (146, 52, 34)
    for x0 in (3, 87):
        x1 = x0 + 78
        a.rect(x0, 3, x1, 157, None, ivory, 1)
        a.rect(x0 + 2, 5, x1 - 2, 155, None, ebony, 1.2)
        w = (78 - 9) / 6
        for i in range(6):
            x = x0 + 4.5 + i * w
            for top in (True, False):
                y0, tip = (6.5, 66) if top else (153.5, 94)
                c = ivory if (i + top) % 2 else ebony
                a.poly([(x + 0.5, y0), (x + w - 0.5, y0), (x + w / 2, tip)], c)
                a.poly([(x + w * 0.3, y0), (x + w * 0.7, y0), (x + w / 2, y0 + (tip - y0) * 0.62)], red if c == ivory else (196, 152, 84))
        # the star in the middle of each half
        cx, cy = x0 + 39, 80
        for k, c in ((10.5, ebony), (9.2, ivory), (6.6, red), (4.4, ivory), (2.2, ebony)):
            pts = [(cx + k * (1 if i % 2 else 0.62) * math.sin(math.radians(i * 22.5)), cy - k * (1 if i % 2 else 0.62) * math.cos(math.radians(i * 22.5))) for i in range(16)]
            a.poly(pts, c)
        for s in (-1, 1):
            a.poly([(cx + s * 14, cy), (cx + s * 20, cy - 4), (cx + s * 28, cy), (cx + s * 20, cy + 4)], ivory)
            a.poly([(cx + s * 17, cy), (cx + s * 20, cy - 2), (cx + s * 24, cy), (cx + s * 20, cy + 2)], red)
    a.rect(82, 0, 86, 160, (58, 36, 24))
    a.age(7, 4, 6)
    a.put()

    a = Art('inlay', (60, 38, 26))
    ivory = (226, 206, 164)
    a.rect(0, 0, 158, 1.6, ivory)
    a.rect(0, 22.4, 158, 24, ivory)
    for i in range(8):
        x = 158 * (i + 0.5) / 8
        for k, c in ((9.4, ivory), (7.2, (150, 56, 36)), (4.6, ivory), (2.4, (52, 34, 26))):
            a.poly([(x + k * (1 if q % 2 else 0.6) * math.sin(math.radians(q * 30)), 12 - k * (1 if q % 2 else 0.6) * math.cos(math.radians(q * 30))) for q in range(12)], c)
        a.poly([(x + 9.9, 6), (x + 7.4, 12), (x + 9.9, 18), (x + 12.4, 12)], (192, 146, 78))
    a.age(3, 4, 6)
    a.put()

    for name, c in (('disc0', (226, 208, 168)), ('disc1', (66, 38, 30))):
        a = Art(name, c)
        for k, t in ((10.6, -0.25), (9.2, 0.1), (6.6, -0.3), (5.4, 0.12), (2, -0.2)):
            a.oval(11, 11, k, k, mix(c, (255, 240, 210), t) if t > 0 else mix(c, (30, 18, 12), -t))
        a.put()

    red, black = (176, 36, 32), (34, 32, 34)
    faces = [('A', '♠', black), ('K', '♥', red), ('10', '♦', red), ('7', '♣', black), ('Q', '♠', black), ('5', '♥', red), ('9', '♣', black), ('3', '♦', red), ('J', '♥', red)]
    for i, (n, suit, c) in enumerate(faces):
        a = Art(f'card{i}', (238, 232, 216))
        a.rect(0, 0, 29, 42, None, (170, 160, 140), 0.5)
        suitf = ImageFont.truetype(FONTS['ar'], 9 * K)
        a.text((6, 7), n, 'serif', 10 if len(n) == 1 else 8.5, c)
        a.d.text((6 * K, 15 * K), suit, font=suitf, fill=c, anchor='mm')
        if n in 'KQJ':
            a.rect(10.5, 5, 25.5, 37, (226, 196, 110), c, 0.7)
            a.poly([(11, 5.5), (25, 5.5), (18, 21), (11, 36.5), (25, 36.5), (18, 21)], (176, 44, 38))
            a.poly([(11, 12), (18, 21), (11, 30)], (34, 74, 120))
            a.poly([(25, 12), (18, 21), (25, 30)], (34, 74, 120))
            a.oval(18, 21, 3.6, 3.6, (238, 226, 190))
        else:
            big = ImageFont.truetype(FONTS['ar'], (21 if n == 'A' else 9) * K)
            count = {'A': 1, '10': 6, '7': 6, '5': 5, '9': 6, '3': 3}[n]
            spots = {1: [(18, 22)], 3: [(18, 10), (18, 21), (18, 32)], 5: [(14, 10), (22, 10), (18, 21), (14, 32), (22, 32)], 6: [(14, 10), (22, 10), (14, 21), (22, 21), (14, 32), (22, 32)]}[count]
            for x, y in spots:
                a.d.text((x * K, y * K), suit, font=big, fill=c, anchor='mm')
        a.put()
    a = Art('card9', (238, 232, 216))
    a.rect(2, 2, 27, 40, (150, 40, 36))
    for i in range(-10, 12):
        a.line([(2 + i * 4, 2), (2 + i * 4 + 38, 40)], (214, 150, 130), 0.7)
        a.line([(27 - i * 4, 2), (27 - i * 4 - 38, 40)], (214, 150, 130), 0.7)
    a.rect(0, 0, 29, 2, (238, 232, 216))
    a.rect(0, 40, 29, 42, (238, 232, 216))
    a.rect(0, 0, 2, 42, (238, 232, 216))
    a.rect(27, 0, 29, 42, (238, 232, 216))
    a.put()


# --- sweets, tags, a crate --------------------------------------------------------------------------------------------------
def sweets():
    # baklawa cut in lozenges, a pinch of green pistachio on each
    a = Art('sweet0', (128, 76, 30))
    r = random.Random(11)
    w, h = 12.2, 10
    for j in range(-1, 14):
        for i in range(-1, 10):
            x, y = i * w + (j % 2) * w / 2, j * h / 2 + 2
            c = mix((214, 148, 62), (180, 106, 38), r.random())
            a.poly([(x - w * 0.46, y), (x, y - h * 0.46), (x + w * 0.46, y), (x, y + h * 0.46)], mix(c, (90, 48, 18), 0.4))
            a.poly([(x - w * 0.4, y - 0.4), (x, y - h * 0.43), (x + w * 0.4, y - 0.4), (x, y + h * 0.34)], c)
            a.poly([(x - w * 0.32, y - 0.8), (x, y - h * 0.38), (x + w * 0.1, y - h * 0.2), (x - w * 0.2, y)], mix(c, (250, 216, 140), 0.55))
            for _ in range(5):
                a.oval(x + r.uniform(-1.7, 1.7), y + r.uniform(-1.3, 1.2), 0.7, 0.6, mix((112, 138, 50), (70, 96, 34), r.random()))
    a.age(1, 5, 6)
    a.put()
    # rolled fingers side by side, their ends showing nuts
    a = Art('sweet1', (120, 70, 28))
    for j in range(3):
        for i in range(17):
            x, y = 3.2 + i * 5.75, 1 + j * 19.2
            c = mix((222, 164, 76), (190, 116, 44), r.random())
            a.rect(x - 2.6, y, x + 2.6, y + 17.6, mix(c, (90, 48, 18), 0.3))
            a.rect(x - 2.1, y, x + 1.3, y + 17.6, c)
            a.rect(x - 1.6, y, x - 0.5, y + 17.6, mix(c, (252, 222, 150), 0.6))
            for _ in range(4):
                yy = y + r.uniform(1, 16)
                a.line([(x - 2.2, yy), (x + 2.2, yy + 1)], mix(c, (120, 66, 24), 0.35), 0.4)
            a.oval(x, y + 17, 2.2, 1.3, (120, 136, 56))
    a.age(2, 5, 6)
    a.put()
    for name, ar, fr in (('tag0', 'بقلاوة', 'Baklawa'), ('tag1', 'معمول', 'Maamoul')):
        a = Art(name, (240, 232, 210))
        a.rect(1, 1, 45, 27, None, (160, 48, 38), 1)
        a.fit((23, 10), ar, 'ar', 12, (60, 40, 34), 38)
        a.fit((23, 21), fr, 'italic', 9, (150, 44, 36), 38)
        a.put()
    # the side of a soda crate
    a = Art('crate', (184, 132, 72))
    for i in range(3):
        a.rect(0, i * 12, 96, i * 12 + 11.4, mix((190, 140, 80), (166, 114, 60), i / 2))
        a.rect(0, i * 12 + 11.4, 96, i * 12 + 12, (70, 46, 26))
    a.text((48, 17), 'غازوزة فرفورة', 'ar', 12.5, (150, 40, 30))
    a.age(6, 7, 14)
    a.put()
    a = Art('ledger', (52, 62, 58))
    a.rect(8, 9, 39, 25, (222, 208, 172), (140, 100, 50), 0.8)
    a.fit((23.5, 16.5), 'دفتر الحساب', 'ar', 6, (60, 44, 36), 27)
    a.rect(0, 0, 4, 43, (120, 38, 32))
    a.age(8, 6, 14)
    a.put()


menu(), pictures(), news(), mirrors(), plates(), clock(), labels(), tins(), ends(), board(), sweets()
out = page.resize((N, N), Image.LANCZOS)
out.save(Path(__file__).resolve().parents[3] / 'public/textures/prints/cafe.webp', quality=88)
