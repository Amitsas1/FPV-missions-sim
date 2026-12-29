"""The grocer's printed page: packets, tins, bottles, signs, cartons, grain (see PAGES in rooms.ts).

Every print is drawn on its own at 4 times its size, then all are packed on
one 512 by 512 page with a border of their own edge round each. Where each
ended up is written into src/world/town/pieces/grocer.ts, between the
<places> marks, as [left, top, width, height] in points of the page.

    python3 tools/houses/prints/goods.py
"""
import math
import random
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[3]
K = 4  # drawn at this many times the size
PAGE = 512
BLEED = 3
rng = random.Random(7)
noise = np.random.default_rng(7)

DEJA = '/usr/share/fonts/truetype/dejavu/DejaVu'
FONTS = {'ar': DEJA + 'Sans-Bold.ttf', 'arn': DEJA + 'Sans.ttf', 'sans': DEJA + 'Sans-Bold.ttf', 'serif': DEJA + 'Serif-Bold.ttf', 'thin': DEJA + 'Sans.ttf'}

CREAM = (238, 228, 200)
WHITE = (232, 227, 214)
INK = (44, 36, 32)
GOLD = (206, 164, 72)
RED = (170, 40, 32)
GREEN = (52, 104, 58)
BLUE = (38, 74, 128)

art = {}


def font(name, size):
    return ImageFont.truetype(FONTS[name], max(6, int(size)))


class Art:
    """One print, `w` by `h` points of the page; everything on it is measured in those points."""

    def __init__(self, name, w, h, fill):
        self.w, self.h = w, h
        self.im = Image.new('RGB', (w * K, h * K), fill)
        self.d = ImageDraw.Draw(self.im)
        if name:
            art[name] = self

    def box(self, x0, y0, x1, y1, fill=None, line=None, wide=0.5, r=0):
        q = [min(x0, x1) * K, min(y0, y1) * K, max(x0, x1) * K - 1, max(y0, y1) * K - 1]
        self.d.rounded_rectangle(q, r * K, fill=fill, outline=line, width=max(1, int(wide * K)))

    def oval(self, x, y, rx, ry, fill=None, line=None, wide=0.5):
        self.d.ellipse([(x - rx) * K, (y - ry) * K, (x + rx) * K, (y + ry) * K], fill=fill, outline=line, width=max(1, int(wide * K)))

    def poly(self, pts, fill):
        self.d.polygon([(x * K, y * K) for x, y in pts], fill=fill)

    def line(self, pts, fill, wide=0.6):
        self.d.line([(x * K, y * K) for x, y in pts], fill=fill, width=max(1, int(wide * K)), joint='curve')

    def text(self, x, y, s, size, fill, f='sans', fit=None, edge=None, tilt=0):
        """`s` centred on (x, y), `size` points tall, no wider than `fit`."""
        arabic = any('\u0600' <= c <= '\u06ff' for c in s)
        kw = {'direction': 'rtl', 'language': 'ar'} if arabic else {}
        ft = font('ar' if arabic and f == 'sans' else f, size * K)
        wide = self.d.textlength(s, font=ft, **kw)
        if fit and wide > fit * K:
            ft = font('ar' if arabic and f == 'sans' else f, size * K * fit * K / wide)
        if edge:
            kw.update(stroke_width=int(0.7 * K), stroke_fill=edge)
        if not tilt:
            self.d.text((x * K, y * K), s, font=ft, fill=fill, anchor='mm', **kw)
            return
        sheet = Image.new('RGBA', self.im.size, (0, 0, 0, 0))
        ImageDraw.Draw(sheet).text((x * K, y * K), s, font=ft, fill=fill, anchor='mm', **kw)
        sheet = sheet.rotate(tilt, Image.BICUBIC, center=(x * K, y * K))
        self.im.paste(sheet, (0, 0), sheet)

    def shade(self, f):
        """Multiplies the picture by f(x, y) (both 0 to 1 across and down)."""
        a = np.asarray(self.im, float)
        y, x = np.mgrid[0:a.shape[0], 0:a.shape[1]]
        k = f((x + 0.5) / a.shape[1], (y + 0.5) / a.shape[0])
        self.put(a * (k if k.ndim == 3 else k[..., None]))

    def grain(self, amount, size=1):
        """Fine speckle, `size` points across."""
        n = max(2, self.im.size[0] // max(1, int(size * K))), max(2, self.im.size[1] // max(1, int(size * K)))
        g = Image.fromarray((noise.random((n[1], n[0])) * 255).astype('uint8')).resize(self.im.size, Image.BICUBIC)
        self.put(np.asarray(self.im, float) * (1 + amount * (np.asarray(g, float)[..., None] / 127.5 - 1)))

    def put(self, a):
        self.im.paste(Image.fromarray(np.clip(a, 0, 255).astype('uint8')))
        self.d = ImageDraw.Draw(self.im)

    # little drawings

    def leaf(self, x, y, l, a, fill, vein=None, fat=0.32):
        c, s = math.cos(a), math.sin(a)
        pts = [(t * l, math.sin(math.pi * t) * l * fat * e) for e, ts in ((1, range(9)), (-1, range(8, -1, -1))) for t in [q / 8 for q in ts]]
        self.poly([(x + u * c - v * s, y + u * s + v * c) for u, v in pts], fill)
        if vein:
            self.line([(x, y), (x + l * c, y + l * s)], vein, 0.4)

    def rays(self, x, y, r0, r1, n, fill):
        for i in range(n):
            a = 2 * math.pi * i / n
            b = math.pi / n * 0.55
            self.poly([(x + r0 * math.cos(a - b), y + r0 * math.sin(a - b)), (x + r1 * math.cos(a - b), y + r1 * math.sin(a - b)), (x + r1 * math.cos(a + b), y + r1 * math.sin(a + b)), (x + r0 * math.cos(a + b), y + r0 * math.sin(a + b))], fill)

    def ear(self, x, y, l, fill):
        """An ear of wheat standing on (x, y)."""
        self.line([(x, y), (x, y - l)], fill, 0.7)
        for i in range(6):
            q = y - l * (0.35 + 0.11 * i)
            self.leaf(x, q, l * 0.24, -math.pi / 2 + 0.55, fill)
            self.leaf(x, q, l * 0.24, -math.pi / 2 - 0.55, fill)

    def hills(self, y, sky, far, near):
        self.box(0, y - 14, self.w, y + 10, sky)
        self.poly([(0, y + 2)] + [(self.w * t / 12, y - 3 - 5 * abs(math.sin(t * 1.1 + 0.6))) for t in range(13)] + [(self.w, y + 10), (0, y + 10)], far)
        self.poly([(0, y + 4)] + [(self.w * t / 12, y + 2 - 3 * math.sin(t * 0.7)) for t in range(13)] + [(self.w, y + 12), (0, y + 12)], near)

    def ball(self, x, y, r, c):
        """Something round and shaded: a fruit, a sweet."""
        for k in range(6):
            t = k / 5
            q = tuple(int(v * (0.62 + 0.5 * t)) for v in c)
            self.oval(x - r * 0.22 * t, y - r * 0.26 * t, r * (1 - 0.72 * t), r * (1 - 0.72 * t), tuple(min(255, v) for v in q))


# --- packets and boxes -------------------------------------------------------

def packets():
    a = Art('tea', 42, 46, (150, 32, 30))
    a.box(2, 2, 40, 44, None, GOLD, 0.8)
    a.oval(21, 25, 13.5, 11, CREAM, GOLD, 1)
    a.poly([(13, 23), (29, 23), (27, 31), (15, 31)], (176, 90, 40))
    a.box(12, 21.5, 30, 24, (120, 52, 28))
    a.line([(29, 24), (32.5, 25), (32, 28.5), (28, 29.5)], (176, 90, 40), 1)
    a.leaf(17, 20, 8, -0.9, GREEN)
    a.leaf(21, 20, 8, -1.9, (70, 126, 66))
    a.text(21, 8.5, 'شاي الجبل', 9.5, (246, 220, 140), fit=35)
    a.text(21, 40, 'THÉ ROUGE', 5, (246, 220, 140), 'serif', 34)

    a = Art('biscuit', 60, 34, (226, 186, 92))
    a.box(0, 0, 60, 8, (150, 46, 34))
    a.box(0, 30.5, 60, 34, (150, 46, 34))
    a.text(30, 4.2, 'BISCUITS AU SÉSAME', 5, CREAM, fit=52)
    for x, y in ((46, 19), (52, 23), (44, 25)):
        a.oval(x, y, 7, 6.4, (166, 102, 44))
        a.oval(x - 0.4, y - 0.5, 6, 5.4, (206, 146, 72))
        for i in range(9):
            t = i * 2.4
            a.oval(x + math.cos(t) * (1 + i * 0.5), y + math.sin(t) * (1 + i * 0.45), 0.6, 0.4, (246, 226, 170))
    a.text(20, 16, 'بسكويت', 11, (120, 28, 26), fit=33)
    a.text(20, 25.5, 'بالسمسم', 7.5, (120, 28, 26), fit=30)

    a = Art('wash', 52, 74, (42, 92, 156))
    a.rays(26, 34, 6, 50, 16, (72, 128, 186))
    a.oval(26, 34, 22, 17, (238, 206, 78))
    a.oval(26, 34, 20, 15, (214, 78, 40))
    a.text(26, 29, 'نور', 21, WHITE, fit=30, edge=(120, 28, 24))
    a.text(26, 43, 'NOUR', 6.4, (246, 220, 120), fit=22)
    a.box(0, 0, 52, 10, WHITE)
    a.text(26, 5, 'مسحوق غسيل', 7.5, BLUE, fit=46)
    for x, y, r in ((9, 60, 4), (17, 65, 3), (43, 58, 4.5), (36, 66, 2.6), (25, 62, 2)):
        a.oval(x, y, r, r, (112, 164, 210), (214, 230, 238), 0.7)
    a.box(0, 68, 52, 74, (214, 78, 40))
    a.text(26, 71, 'LESSIVE 1 KG', 4.6, CREAM, fit=44)

    a = Art('rice', 44, 66, WHITE)
    a.box(0, 0, 44, 9, (54, 116, 66))
    a.box(0, 58, 44, 66, (54, 116, 66))
    a.box(7, 33, 37, 54, (222, 210, 178), (54, 116, 66), 0.8, 3)
    for _ in range(260):
        x, y, t = rng.uniform(9, 35), rng.uniform(35, 52), rng.uniform(0, 3.14)
        c = rng.choice([(240, 232, 208), (226, 214, 182), (206, 192, 156)])
        a.line([(x, y), (x + 1.7 * math.cos(t), y + 1.7 * math.sin(t))], c, 0.7)
    a.text(22, 20, 'أرز', 19, (150, 34, 30), fit=34)
    a.text(22, 4.7, 'حبة طويلة', 5.5, CREAM, fit=36)
    a.text(22, 62, 'RIZ · 1 KG', 5, CREAM, fit=36)

    a = Art('coffee', 40, 62, (76, 42, 26))
    a.box(0, 9, 40, 12, GOLD)
    a.box(0, 50, 40, 53, GOLD)
    a.text(20, 21, 'بنّ', 17, (236, 192, 92), fit=30)
    a.text(20, 31.5, 'الضيعة', 9, CREAM, fit=33)
    for x, y, t in ((13, 42, 0.5), (21, 40.5, -0.5), (28, 43, 0.9), (19, 45.5, 0.1)):
        a.leaf(x - 3.4 * math.cos(t), y - 3.4 * math.sin(t), 7, t, (150, 92, 50), (60, 32, 20), 0.36)
    a.text(20, 57, 'CAFÉ MOULU', 4.6, GOLD, fit=35)
    a.line([(0, 4), (40, 4)], (50, 26, 16), 0.8)

    a = Art('pasta', 32, 82, (32, 66, 124))
    a.box(6, 33, 26, 74, (222, 172, 78), None, 0, 3)
    for i in range(22):
        a.line([(6.6 + i * 0.9, 34), (6.6 + i * 0.9, 73)], (198, 140, 50) if i % 2 else (238, 196, 108), 0.5)
    a.box(0, 0, 32, 5, RED)
    a.text(16, 15, 'سباغيتي', 9, WHITE, fit=28)
    a.text(16, 25, 'SPAGHETTI', 5, (240, 204, 96), fit=27)
    a.box(0, 77, 32, 82, RED)

    a = Art('starch', 36, 50, (236, 192, 62))
    a.box(0, 0, 36, 5, BLUE)
    a.box(0, 40, 36, 50, BLUE)
    a.text(18, 14, 'نشاء', 13, BLUE, fit=30)
    a.oval(18, 30, 4.2, 8.5, (246, 224, 120), (196, 140, 40), 0.5)
    for i in range(5):
        a.line([(15, 24.5 + i * 2.8), (21, 24.5 + i * 2.8)], (206, 152, 48), 0.5)
    a.leaf(18, 39, 13, -2.2, GREEN)
    a.leaf(18, 39, 13, -0.95, GREEN)
    a.text(18, 45, 'AMIDON', 5.6, CREAM, fit=30)

    a = Art('choc', 50, 24, (88, 44, 66))
    a.box(0, 0, 10, 24, (196, 152, 78))
    a.text(30, 9.5, 'شوكولا', 11, (240, 214, 150), fit=34)
    a.text(30, 18.5, 'AU LAIT', 5, (240, 214, 150), 'serif', 30)
    for i in range(3):
        a.box(2, 2.5 + i * 6.8, 8, 7.6 + i * 6.8, (108, 62, 38), (70, 36, 24), 0.6)

    a = Art('match', 34, 24, (228, 178, 60))
    a.box(0, 0, 34, 3.2, (112, 62, 46))
    a.box(0, 20.8, 34, 24, (112, 62, 46))
    a.leaf(9, 19, 13, -1.57, (206, 62, 34), None, 0.36)
    a.leaf(9, 18.4, 8, -1.57, (246, 204, 88), None, 0.34)
    a.text(23, 12, 'كبريت', 9, (140, 30, 26), fit=18)

    a = Art('soap', 46, 30, (92, 118, 62))
    a.box(2, 2, 44, 28, None, (222, 206, 140), 0.7)
    a.text(23, 10.5, 'صابون الغار', 9, (240, 226, 168), fit=36)
    a.text(23, 24, 'SAVON', 4.8, (240, 226, 168), 'serif', 24)
    for s in (1, -1):
        for i in range(4):
            a.leaf(23 + s * (4 + i * 3.6), 18, 4.6, -0.6 if s > 0 else -2.54, (46, 74, 40))

    a = Art('custard', 36, 50, (222, 142, 146))
    a.box(0, 34, 36, 50, CREAM)
    a.poly([(9, 33), (27, 33), (24, 24), (12, 24)], (240, 208, 116))
    a.oval(18, 24, 6.2, 2, (150, 82, 36))
    a.oval(18, 33.5, 13, 2.6, WHITE, (140, 60, 70), 0.5)
    a.text(18, 10.5, 'كاسترد', 11, (130, 30, 48), fit=31)
    a.text(18, 40, 'CRÈME', 6.5, (130, 30, 48), fit=28)
    a.text(18, 46, 'VANILLE', 4.4, (130, 30, 48), fit=24)

    a = Art('salt', 32, 54, (60, 118, 160))
    for i in range(4):
        y = 37 + i * 4.4
        a.line([(x, y + 1.3 * math.sin(x * 0.6 + i)) for x in range(0, 33)], (204, 222, 226), 1.3)
    a.box(0, 5, 32, 30, WHITE)
    a.text(16, 14, 'ملح', 15, BLUE, fit=26)
    a.text(16, 25, 'SEL FIN', 5.4, RED, fit=26)

    a = Art('tissue', 66, 32, (150, 186, 190))
    a.box(0, 22, 66, 32, WHITE)
    for x, y, c in ((9, 12, (222, 150, 160)), (15, 20, (240, 214, 120)), (57, 10, (222, 150, 160)), (52, 19, (240, 214, 120))):
        for i in range(5):
            a.oval(x + 2.6 * math.cos(i * 1.257), y + 2.6 * math.sin(i * 1.257), 2, 2, c)
        a.oval(x, y, 1.5, 1.5, (206, 120, 50))
    a.text(33, 11, 'محارم', 14, WHITE, fit=30, edge=(56, 100, 112))
    a.text(33, 27, 'MOUCHOIRS', 5.4, (56, 100, 112), fit=44)

    a = Art('chips', 46, 60, (198, 58, 36))
    a.oval(23, 23, 25, 13, (240, 196, 74))
    a.text(23, 19.5, 'بطاطا', 13, (160, 34, 28), fit=36)
    a.text(23, 29, 'CHIPS', 7, (160, 34, 28), fit=28)
    for x, y, t in ((12, 45, 0.4), (23, 42, -0.3), (33, 46, 0.8), (20, 50, 0.2)):
        a.oval(x, y, 7 - t, 4.6 + t, (176, 118, 40))
        a.oval(x, y - 0.4, 6.4 - t, 4 + t, (236, 194, 98))
    a.box(0, 0, 46, 3.4, (214, 172, 80))
    a.box(0, 56.6, 46, 60, (214, 172, 80))
    # crinkled foil
    a.shade(lambda x, y: 1 + 0.10 * np.sin(x * 40 + 5 * np.sin(y * 9)) * np.exp(-np.minimum(y, 1 - y) * 9) - 0.25 * np.abs(x - 0.45) ** 2 * 4 * 0.5)


# --- tins and jars: the paper goes round the front half, with the metal rims on it --------------

def rims(a, metal=(170, 166, 156)):
    a.box(0, 0, a.w, 1.6, metal)
    a.box(0, 1.6, a.w, 2.2, (92, 88, 82))
    a.box(0, a.h - 1.6, a.w, a.h, metal)
    a.box(0, a.h - 2.2, a.w, a.h - 1.6, (92, 88, 82))


def tins():
    a = Art('milk', 72, 58, (226, 220, 202))
    a.hills(44, (150, 190, 206), (96, 142, 98), (120, 160, 78))
    a.box(0, 0, 72, 9, (48, 92, 150))
    a.text(36, 20.5, 'حليب', 19, (48, 92, 150), fit=42)
    a.text(36, 5.7, 'LAIT EN POUDRE', 5.4, WHITE, fit=50)
    a.poly([(27, 46), (29, 41.5), (42, 41.5), (45, 39), (48, 41), (46, 44.5), (43, 45), (43, 50), (41.5, 50), (41, 46.5), (31, 46.5), (30.5, 50), (29, 50)], (238, 230, 214))
    a.oval(34, 43.6, 3, 1.7, (92, 56, 40))
    a.oval(39.5, 44.6, 1.7, 1.3, (92, 56, 40))
    rims(a)

    a = Art('hummus', 56, 46, (232, 208, 140))
    a.box(0, 0, 56, 14, (54, 104, 62))
    a.text(28, 8.3, 'حمّص حبّ', 11, CREAM, fit=38)
    for i in range(34):
        a.ball(28 + rng.uniform(-15, 15), 27 + rng.uniform(-4.5, 5), 3, (214, 172, 100))
    a.box(0, 36, 56, 46, (54, 104, 62))
    a.text(28, 39.6, 'POIS CHICHES', 4.8, CREAM, fit=38)
    rims(a)

    a = Art('foul', 56, 46, (140, 38, 32))
    a.oval(28, 28, 19, 10.5, (238, 222, 176), GOLD, 1)
    for i in range(16):
        x, y, t = 28 + rng.uniform(-11, 11), 28.5 + rng.uniform(-5, 5.5), rng.uniform(0, 3.1)
        a.leaf(x - 2.6 * math.cos(t), y - 2.6 * math.sin(t), 5.2, t, rng.choice([(124, 72, 40), (98, 54, 32), (146, 92, 54)]), None, 0.42)
    a.text(28, 9.5, 'فول مدمّس', 11, (244, 208, 104), fit=40)
    a.text(28, 41.6, 'FÈVES CUITES', 4.4, CREAM, fit=34)
    rims(a)

    a = Art('tomato', 46, 38, (196, 46, 30))
    a.box(0, 26, 46, 38, (46, 98, 54))
    for x in (12, 34):
        a.ball(x, 22, 7, (222, 60, 36))
        for i in range(5):
            a.leaf(x, 15.6, 5, i * 1.257 - 1.57, (52, 108, 54), None, 0.2)
    a.text(23, 9, 'ربّ البندورة', 9, CREAM, fit=36, edge=(120, 22, 18))
    a.text(23, 32, 'TOMATE', 6, CREAM, fit=28)
    rims(a)

    a = Art('sardine', 58, 20, (236, 194, 66))
    for y in (7.5, 14.4):
        a.leaf(6, y, 22, 0, (96, 126, 146), None, 0.13)
        a.poly([(6.6, y), (3, y - 2.4), (3, y + 2.4)], (96, 126, 146))
        a.oval(25, y - 0.4, 0.6, 0.6, INK)
    a.text(43, 8.4, 'سردين', 10, (30, 62, 118), fit=24)
    a.text(43, 15.6, 'SARDINES', 4.4, RED, fit=24)
    rims(a)

    a = Art('ghee', 72, 60, (238, 200, 78))
    a.box(0, 0, 72, 7, (48, 104, 60))
    a.box(0, 50, 72, 60, (48, 104, 60))
    a.oval(36, 28, 23, 18, WHITE, (48, 104, 60), 1.2)
    a.text(36, 23.5, 'سمنة', 18, (168, 40, 30), fit=34)
    a.text(36, 35.5, 'نباتية', 9, (48, 104, 60), fit=24)
    a.ear(8, 48, 34, (178, 116, 30))
    a.ear(64, 48, 34, (178, 116, 30))
    a.text(36, 54, 'GRAISSE VÉGÉTALE', 4.8, CREAM, fit=50)
    rims(a)

    a = Art('halwa', 56, 30, (170, 44, 54))
    a.rays(28, 15, 0, 34, 14, (184, 66, 70))
    a.oval(28, 14.5, 17, 9.5, CREAM, GOLD, 1)
    a.text(28, 12.6, 'حلاوة', 11, (140, 28, 40), fit=26)
    a.text(28, 20.6, 'HALWA', 4.6, (140, 28, 40), 'serif', 20)
    rims(a)

    a = Art('jam', 48, 48, (214, 122, 34))
    a.grain(0.16, 1.6)
    a.box(0, 0, 48, 7, (150, 40, 34))
    a.box(0, 7, 48, 9, (120, 30, 26))
    a.box(0, 15, 48, 41, CREAM, None)
    a.box(0, 16, 48, 17, GREEN)
    a.box(0, 39, 48, 40, GREEN)
    a.text(24, 23.6, 'مربّى مشمش', 8, (156, 60, 20), fit=28)
    a.ball(20, 33, 4.4, (232, 146, 52))
    a.ball(27, 33.4, 4.2, (226, 132, 44))
    a.leaf(24, 30, 6, -0.7, GREEN)
    a.leaf(4, 36, 8, -0.9, GREEN)
    a.leaf(43, 36, 8, -2.2, GREEN)

    a = Art('tahini', 48, 54, (208, 178, 124))
    a.box(0, 0, 48, 8, (56, 96, 66))
    a.box(0, 8, 48, 10, (38, 66, 46))
    a.box(0, 18, 48, 46, (56, 96, 66))
    a.box(0, 19.4, 48, 20.4, GOLD)
    a.box(0, 43.6, 48, 44.6, GOLD)
    a.text(24, 28, 'طحينة', 12, CREAM, fit=28)
    a.text(24, 38, 'TAHINÉ', 5.4, GOLD, fit=24)


# --- bottles: the front half of the whole bottle, unrolled, from the cap down to its foot -------

def glass(a, colour, cap, y_cap=0.07):
    """The glass (or what is in it), darker at the sides as thick glass is, with its cap."""
    a.box(0, 0, a.w, a.h, colour)
    a.shade(lambda x, y: 1.12 - 0.9 * np.abs(x - 0.5) ** 1.6 + 0.25 * np.exp(-((x - 0.3) / 0.035) ** 2))
    a.box(0, 0, a.w, a.h * y_cap, cap)
    a.box(0, a.h * y_cap, a.w, a.h * y_cap + 0.8, tuple(int(v * 0.5) for v in cap))


def bottles():
    for name, colour, cap, back, ink, ar, lat in (
        ('orange', (212, 112, 28), (206, 96, 34), CREAM, (188, 74, 20), 'برتقال', 'ORANGE'),
        ('lemon', (112, 146, 74), (62, 112, 62), (240, 214, 82), (40, 92, 52), 'ليمون', 'CITRON'),
        ('cola', (58, 30, 24), (178, 42, 34), (178, 42, 34), CREAM, 'كازوز', 'GAZEUSE'),
    ):
        a = Art(name, 28, 76, colour)
        glass(a, colour, cap)
        a.box(0, 42, 28, 63, back)
        a.box(0, 43.2, 28, 44, ink)
        a.box(0, 61, 28, 61.8, ink)
        a.text(14, 50, ar, 9, ink, fit=19)
        a.text(14, 58, lat, 4.4, ink, fit=18)

    a = Art('oil', 40, 92, (214, 166, 48))
    glass(a, (214, 166, 48), (46, 98, 58), 0.08)
    a.box(0, 47, 40, 80, (46, 98, 58))
    a.box(0, 48.4, 40, 49.6, (240, 206, 90))
    a.box(0, 77.4, 40, 78.6, (240, 206, 90))
    a.oval(20, 69, 5.6, 5.6, (112, 66, 30))
    a.rays(20, 69, 5, 8.6, 14, (240, 206, 90))
    a.oval(20, 69, 4, 4, (112, 66, 30))
    a.text(20, 55.4, 'زيت دوّار الشمس', 6.6, CREAM, fit=29)

    a = Art('syrup', 36, 88, (74, 22, 42))
    glass(a, (74, 22, 42), (196, 154, 72))
    a.box(0, 46, 36, 76, CREAM)
    a.box(0, 47.4, 36, 48.2, (120, 30, 60))
    a.box(0, 73.6, 36, 74.4, (120, 30, 60))
    a.text(18, 54, 'شراب التوت', 7.4, (120, 30, 60), fit=26)
    for x, y in ((15, 63), (21, 63), (18, 60.6), (18, 66)):
        a.ball(x, y, 2.5, (110, 34, 72))
    a.leaf(19, 59, 6, -0.6, GREEN)
    a.text(18, 70.8, 'SIROP DE MÛRE', 3.6, (120, 30, 60), 'serif', 24)

    a = Art('flower', 30, 76, (176, 198, 190))
    glass(a, (176, 198, 190), (232, 226, 208))
    a.box(0, 40, 30, 66, (74, 122, 160))
    a.box(0, 41, 30, 42, WHITE)
    a.box(0, 64, 30, 65, WHITE)
    a.text(15, 48, 'ماء زهر', 8, WHITE, fit=22)
    for i in range(5):
        a.leaf(15, 57.6, 4.6, i * 1.257 - 1.57, WHITE, None, 0.36)
    a.oval(15, 57.6, 1.2, 1.2, (236, 196, 80))

    a = Art('javel', 40, 80, (216, 218, 208))
    a.box(0, 0, 40, 8, (40, 84, 150))
    a.box(0, 8, 40, 9, (24, 52, 96))
    a.box(0, 34, 40, 70, (40, 84, 150))
    a.box(0, 58, 40, 64, (236, 196, 70))
    a.text(20, 45, 'جافيل', 12, WHITE, fit=27)
    a.text(20, 61, 'JAVEL', 5.6, (40, 84, 150), fit=24)
    a.shade(lambda x, y: 1.06 - 0.5 * np.abs(x - 0.5) ** 2)


# --- rows of the same thing, for the back of a shelf -------------------------

def strips():
    def row(name, wide, tall, things, each, stack=1, round_=False):
        a = Art(name, wide, tall, (52, 40, 32))
        x = 0
        for thing, n in things:
            for _ in range(n):
                for s in range(stack):
                    q = art[thing].im
                    if round_:  # a round tin seen from the front: squeezed towards its sides, and darker there
                        g = np.asarray(q, float)
                        u = np.linspace(-1, 1, int(each * K) - 2)
                        g = g[:, np.clip((np.arcsin(u * 0.98) / math.pi + 0.5) * g.shape[1], 0, g.shape[1] - 1).astype(int)]
                        g *= (1.05 - 0.62 * np.abs(u) ** 3)[None, :, None]
                        q = Image.fromarray(np.clip(g, 0, 255).astype('uint8'))
                    h = tall * K / stack
                    q = q.resize((int(each * K) - 2, int(h) - (1 if stack > 1 else 0)), Image.LANCZOS)
                    a.im.paste(q, (int(x * K) + 1, int(s * h)))
                x += each
        a.shade(lambda u, v: 0.86 - 0.12 * v)

    row('rowBoxes', 252, 46, (('rice', 3), ('coffee', 2), ('starch', 3)), 31.5)
    row('rowTins', 252, 44, (('hummus', 3), ('tomato', 2), ('foul', 3)), 31.5, 2, True)


# --- big things ---------------------------------------------------------------

def signs():
    a = Art('ice', 150, 84, (226, 222, 206))
    a.box(0, 0, 150, 22, (176, 50, 46))
    a.text(75, 11.4, 'بوظة · GLACES', 13, (240, 226, 196), fit=130)
    a.box(0, 22, 150, 24, (52, 108, 148))
    flavours = [('فراولة', 'FRAISE', (206, 104, 110), '25'), ('شوكولا', 'CHOCOLAT', (108, 66, 46), '25'), ('حليب', 'CRÈME', (238, 224, 184), '20'), ('ليمون', 'CITRON', (232, 208, 92), '20')]
    for i, (ar, lat, c, price) in enumerate(flavours):
        x = 20 + i * 37
        dark = tuple(int(v * 0.8) for v in c)
        if i % 2 == 0:  # a cornet
            a.poly([(x - 7, 45), (x + 7, 45), (x, 63)], (196, 142, 74))
            for t in (-3.5, 0, 3.5):
                a.line([(x + t, 45), (x + t * 0.2 + 1.5, 57)], (160, 106, 50), 0.6)
            a.oval(x, 40, 9, 8.4, dark)
            a.oval(x - 0.8, 38.8, 7.6, 6.8, c)
            a.oval(x, 45, 9.4, 2.4, dark)
        else:  # a stick
            a.box(x - 1.6, 54, x + 1.6, 64, (206, 168, 110), None, 0, 1)
            a.box(x - 7.6, 28, x + 7.6, 56, dark, None, 0, 7)
            a.box(x - 6.6, 29, x + 5.4, 54.6, c, None, 0, 6)
            a.line([(x - 2.8, 34), (x - 2.8, 50)], dark, 1)
            a.line([(x + 2.2, 34), (x + 2.2, 50)], dark, 1)
        a.oval(x + 11.4, 30.4, 5.6, 4.6, (232, 192, 66))
        a.text(x + 11.4, 30.6, price, 5.6, (140, 32, 30))
        a.text(x, 69, ar, 6.8, (52, 84, 120), fit=30)
        a.text(x, 77.4, lat, 4.8, (150, 48, 44), fit=32)
    # years of sun: paler, yellower, a few rust spots at the screws
    a.put(np.asarray(a.im, float) * 0.8 + np.array([226, 214, 184]) * 0.2)
    for x, y in ((3, 3), (147, 3), (3, 81), (147, 81)):
        a.oval(x, y, 1.5, 1.7, (128, 78, 46))
        a.oval(x, y, 0.8, 0.8, (90, 84, 78))
    a.grain(0.025, 2.5)


    a = Art('fridge', 116, 26, (34, 84, 138))
    a.poly([(0, 26), (0, 17), (40, 24), (80, 16), (116, 21), (116, 26)], (204, 62, 40))
    a.poly([(0, 17.6), (0, 15.6), (40, 22.4), (80, 14.4), (116, 19.4), (116, 21.4), (80, 16.4), (40, 24.4)], CREAM)
    a.text(83, 9, 'مرطّبات', 13, WHITE, fit=50)
    a.text(30, 9.4, 'FRAÎCHEUR', 7.4, (240, 214, 120), 'serif', 48)

    for i, (n, c) in enumerate((('٧٥٠', WHITE), ('١٢٠٠', (238, 216, 110)), ('٥٠٠', WHITE), ('٢٢٥٠', (232, 180, 150)))):
        a = Art(f'price{i}', 24, 14, c)
        a.box(0.6, 0.6, 23.4, 13.4, None, RED, 0.7)
        a.text(12, 7.2, n, 9, (40, 44, 92), fit=18, tilt=(2, -2, 1, 3)[i])

    a = Art('dial', 68, 68, (228, 222, 204))
    a.oval(34, 34, 33, 33, None, (120, 34, 30), 1.2)
    for i in range(100):
        t = 2 * math.pi * i / 100 - math.pi / 2
        r = 25.6 if i % 10 == 0 else 28 if i % 5 == 0 else 29.4
        a.line([(34 + r * math.cos(t), 34 + r * math.sin(t)), (34 + 31.4 * math.cos(t), 34 + 31.4 * math.sin(t))], INK, 0.8 if i % 10 == 0 else 0.35)
    for i in range(10):
        t = 2 * math.pi * i / 10 - math.pi / 2
        a.text(34 + 21 * math.cos(t), 34 + 21 * math.sin(t), str(i), 7, INK)
    a.text(34, 24, 'ميزان', 6, (120, 34, 30), fit=18)
    a.text(34, 44, '10 KG', 4.4, INK)

    a = Art('keys', 132, 11, (230, 222, 200))
    for i, c in enumerate('1234567890'):
        a.text(i * 11 + 5.5, 5.8, c, 8.6, INK)
    for i, (c, back) in enumerate((('C', (54, 50, 48)), ('+', (172, 52, 42)))):
        a.box(110 + i * 11, 0, 121 + i * 11, 11, back)
        a.text(115.5 + i * 11, 5.7, c, 8, CREAM)
    a = Art('flags', 54, 14, (36, 32, 30))
    for i, c in enumerate('0275'):
        a.box(3 + i * 12.4, 1.4, 14 + i * 12.4, 12.6, (232, 226, 208), None, 0, 0.8)
        a.text(8.5 + i * 12.4, 7.2, c, 10.5, INK)
    a = Art('maker', 54, 12, (150, 116, 56))
    a.box(0.8, 0.8, 53.2, 11.2, None, (222, 190, 112), 0.6)
    a.text(27, 6, 'ORIENTA', 7, (242, 218, 150), 'serif', 40)

    # the debt book, open: names on the right, sums on the left, some crossed out
    a = Art('ledger', 66, 46, (226, 216, 188))
    for x0 in (2, 35):
        for i in range(11):
            y = 6 + i * 3.6
            a.line([(x0, y), (x0 + 29, y)], (150, 166, 186), 0.3)
        a.line([(x0 + 9, 2), (x0 + 9, 44)], (196, 110, 100), 0.4)
        for i in range(10 if x0 > 9 else 6):
            y = 5 + i * 3.6
            x = x0 + 28
            pts = [(x, y)]
            while pts[-1][0] > x0 + 11 + rng.uniform(0, 8):
                pts.append((pts[-1][0] - rng.uniform(0.7, 1.7), y + rng.uniform(-0.9, 0.7)))
            a.line(pts, (44, 54, 110), 0.5)
            a.line([(x0 + 1.5 + k * 1.5, y - rng.uniform(-0.5, 1)) for k in range(4)], (44, 54, 110), 0.5)
            if x0 > 9 and i in (1, 2, 5):
                a.line([(x0 + 2, y + 0.3), (x + 0.5, y - 0.6)], (150, 40, 36), 0.6)
    a.shade(lambda x, y: 1 - 0.34 * np.exp(-((x - 0.5) / 0.05) ** 2))


# --- cardboard, sacks, crates --------------------------------------------------

CARD = (178, 138, 94)


def card(name, w, h):
    a = Art(name, w, h, CARD)
    a.shade(lambda x, y: 1 + 0.025 * np.sin(x * w * 2.2) + 0.03 * np.sin(x * 5 + y * 4))
    a.grain(0.05, 0.7)
    return a


def worn(a, clean, amount=0.66):
    """Stencil ink over `clean` that has not taken everywhere."""
    m = Image.fromarray((noise.random((a.h, a.w)) * 255).astype('uint8')).resize(a.im.size, Image.BICUBIC)
    k = np.clip((np.asarray(m, float) / 255 - amount) * 5, 0, 0.75)[..., None]
    a.put(np.asarray(a.im, float) * (1 - k) + np.asarray(clean, float) * k)


def cards():
    TAPE = (196, 160, 108)
    for name, ink, ar, lat, extra in (('cartonA', (58, 46, 40), 'معلّبات', 'CONSERVES', '24 × 400 g'), ('cartonB', (146, 46, 36), 'بسكويت', 'BISCUITS', '48 PCS'), ('cartonC', (36, 70, 116), 'صابون', 'SAVON', '60 PCS')):
        a = card(name, 84, 58)
        clean = a.im.copy()
        a.text(42, 19, ar, 17, ink, fit=60)
        a.text(42, 35, lat, 8.6, ink, fit=56)
        a.text(26, 48, extra, 5.4, ink, 'thin', 34)
        a.box(3, 3, 81, 55, None, ink, 0.6)
        for i in range(2):  # this way up
            x = 62 + i * 10
            a.poly([(x - 3.4, 46.4), (x, 42), (x + 3.4, 46.4)], ink)
            a.box(x - 1.1, 46, x + 1.1, 52, ink)
        worn(a, clean)
        a.box(37, 0, 47, 7, TAPE)
    a = card('cardSide', 52, 52)
    clean = a.im.copy()
    a.text(26, 30, 'هشّ', 13, (146, 46, 36), fit=26)
    a.text(26, 41, 'FRAGILE', 6, (146, 46, 36), fit=32)
    worn(a, clean)
    a.box(21.5, 0, 30.5, 9, TAPE)
    a = card('cardTop', 52, 52)  # two flaps meeting under the tape; the seam runs down
    a.box(25.6, 0, 26.4, 52, (96, 70, 46))
    a.box(20.5, 0, 31.5, 52, TAPE)
    a.box(25.8, 0, 26.2, 52, (170, 134, 88))
    a.shade(lambda x, y: 1 + 0.03 * np.sin(y * 30 + 3 * np.sin(x * 9)))
    card('card', 24, 24)

    # sackcloth with a mill's stamp
    CLOTH = (184, 164, 126)
    a = Art('sack', 92, 80, CLOTH)
    a.shade(lambda x, y: 1 + 0.07 * np.sign(np.sin(x * 92 * 2.6)) * np.sign(np.sin(y * 80 * 2.6)))
    a.grain(0.1, 1.2)
    clean = a.im.copy()
    RUST = (124, 46, 38)
    a.oval(46, 45, 30, 25, None, RUST, 1.6)
    a.oval(46, 45, 27.6, 22.6, None, RUST, 0.7)
    a.text(46, 38.6, 'مطحنة', 14, RUST, fit=36)
    a.text(46, 52, 'النهر', 13, RUST, fit=26)
    a.text(46, 62.6, '50 KG', 6, RUST)
    worn(a, clean, 0.74)

    WOOD = (190, 154, 106)
    for name, ar, lat in (('stencilA', 'تفّاح الجبل', 'POMMES'), ('stencilB', 'خضار وفواكه', 'FRUITS')):
        a = Art(name, 100, 20, WOOD)
        g = np.repeat(noise.random((20 * K, 1)), 100 * K, 1)
        a.put(np.asarray(a.im, float) * (0.93 + 0.13 * g[..., None]))
        clean = a.im.copy()
        a.text(64, 9.6, ar, 13, (52, 40, 34), fit=58)
        a.text(18, 10.4, lat, 6.4, (140, 44, 34), fit=28)
        worn(a, clean)

    a = Art('drum', 60, 34, (232, 190, 60))
    a.box(1, 1, 59, 33, None, INK, 0.8)
    a.text(30, 11, 'زيت زيتون', 11, INK, fit=46)
    a.text(30, 24, 'HUILE · 60 L', 6.6, INK, fit=46)

    # the side of a plastic crate for bottles, in greys: it takes the crate's own colour
    a = Art('crateSide', 72, 44, (178, 178, 178))
    a.box(0, 0, 72, 1.4, (226, 226, 226))
    a.box(0, 11.4, 72, 12.6, (120, 120, 120))
    a.text(36, 6.6, 'النبع', 10, (248, 246, 240), fit=26)
    for x in (3.2, 58.8):
        a.box(x, 3.6, x + 10, 8.8, (128, 128, 128), None, 0, 1.6)
    for i in range(6):  # windows with the dark of the inside in them, a rib between each two
        x = 4 + i * 10.9
        a.box(x - 0.7, 14.8, x + 9.7, 28.6, (214, 214, 214), None, 0, 1.4)
        a.box(x, 15.8, x + 9, 28, (44, 44, 44), None, 0, 1)
        a.box(x + 2, 15.8, x + 7, 28, (62, 62, 62))
        a.box(x + 9.6, 13, x + 10.4, 41, (206, 206, 206))
        a.box(x - 0.2, 32, x + 9.2, 39.4, (160, 160, 160), (204, 204, 204), 0.5, 0.8)
    a.box(0, 41.4, 72, 44, (206, 206, 206))
    a.box(0, 43.2, 72, 44, (112, 112, 112))
    a.shade(lambda x, y: 1 - 0.12 * y)

    a = Art('tanak', 48, 74, (206, 176, 82))  # a square tin of olive oil
    a.box(0, 0, 48, 74, None, (150, 146, 134), 1.4)
    a.box(3, 3, 45, 71, (64, 96, 48), GOLD, 0.8)
    a.oval(24, 32, 17, 15, (236, 224, 180), GOLD, 1)
    a.line([(13, 38), (24, 32), (36, 25)], (92, 76, 46), 0.9)
    for i in range(6):
        x, y = 14 + i * 3.8, 37.6 - i * 2.2
        a.leaf(x, y, 7.4, -1.7, (84, 116, 66), None, 0.2)
        a.leaf(x, y, 7.4, 0.7, (104, 132, 78), None, 0.2)
    a.ball(21, 38, 2.7, (70, 74, 44))
    a.ball(29, 34, 2.7, (70, 74, 44))
    a.text(24, 11, 'زيت زيتون', 9.6, (240, 214, 120), fit=37)
    a.text(24, 55, "HUILE D'OLIVE", 5.4, CREAM, 'serif', 37)
    a.text(24, 64, 'بكر ممتاز', 6.4, (240, 214, 120), fit=30)


# --- food seen from above -------------------------------------------------------

def heap(name, w, h, r, colours, back):
    """Round things lying on one another; the print carries on from its right edge to its left and from its foot to its top."""
    a = Art(name, w, h, back)
    cols, rows = round(w / (2 * r)), 2 * round(h / (3.4 * r))
    dx, dy = w / cols, h / rows
    for lay in range(2):
        # (the same thing comes back a whole print further on: so its place and colour go by its number within one)
        one = {(i, j): (rng.uniform(-0.3, 0.3) * r, rng.uniform(-0.3, 0.3) * r, rng.choice(colours)) for i in range(cols) for j in range(rows)}
        for j in range(-2, rows + 2):
            for i in range(-2, cols + 2):
                ox, oy, c = one[i % cols, j % rows]
                x, y = (i + (0.5 if j % 2 else 0) + 0.5 * lay) * dx + ox, (j + 0.5 * lay) * dy + oy
                a.oval(x + r * 0.1, y + r * 0.22, r * 1.06, r * 1.06, tuple(int(v * 0.7) for v in back))
                for k in range(5):
                    t = k / 4
                    q = tuple(min(255, int(v * (0.7 + 0.42 * t))) for v in c)
                    a.oval(x - r * 0.2 * t, y - r * 0.24 * t, r * (1 - 0.7 * t), r * (1 - 0.7 * t), q)
    return a


# Each fruit from above on a square of its own: a heap (see grocer.ts) is made of them.
# Four across and four down; the corners of each are the dark between one and the next.
FACE = 28


def fruit():
    a = Art('fruit', 4 * FACE, 4 * FACE, (40, 28, 20))
    n = FACE * K
    y, x = (np.mgrid[0:n, 0:n] + 0.5) / n * 2.1 - 1.05
    r0 = np.hypot(x, y)

    def cloud(size, seed):
        """Soft blotches, about `size` to a side of the picture, 0 to 1."""
        g = np.random.default_rng(seed).random((size + 1, size + 1)) * 255
        return np.asarray(Image.fromarray(g.astype('uint8')).resize((n, n), Image.BICUBIC), float) / 255

    def mix(p, q, k):
        k = np.clip(k, 0, 1)[..., None]
        return np.asarray(p, float) * (1 - k) + np.asarray(q, float) * k

    def orange(i):
        c = mix((222, 122, 30), (236, 148, 48), cloud(4, i))
        c = c * (1 - 0.13 * (cloud(38, 5 + i) > 0.62))[..., None]
        if i == 0:  # where it hung on the tree
            q = np.hypot(x - 0.3, y - 0.18)
            c = mix(c, (190, 110, 36), 1.2 - q / 0.22)
            c = mix(c, (92, 100, 52), 4 - q / 0.022)
        return c, r0, 0.42

    def lemon(i):
        s = np.abs(x)
        wide = 0.76 * np.sqrt(np.clip(1 - (s / 0.86) ** 2.3, 0, 1)) + 0.13 * np.exp(-((s - 0.86) / 0.13) ** 2) * (s < 1)
        r = np.where(wide > 0.02, np.abs(y) / np.maximum(wide, 0.02), 9.0)
        c = mix((240, 204, 62), (246, 220, 100), cloud(4, 20 + i))
        c = mix(c, (170, 166, 62), (s - 0.66) * (3.2 if i else 1.6))
        return c * (1 - 0.09 * (cloud(30, 25 + i) > 0.6))[..., None], np.maximum(r, s * 0.98), 0.4

    def tomato(i):
        px, py = (0.22, 0.16) if i == 0 else (-0.5, 0.3)
        q, t = np.hypot(x - px, y - py), np.arctan2(y - py, x - px)
        c = mix((176, 38, 26), (204, 64, 34), cloud(3, 40 + i))
        c = c * (1 - 0.1 * np.exp(-q * 1.6) * (0.5 + 0.5 * np.cos(5 * t)))[..., None]
        if i == 0:
            c = mix(c, (214, 110, 48), 1.1 - q / 0.36)
            c = mix(c, (84, 116, 52), (0.11 + 0.27 * np.clip(np.cos(5 * t + 0.4), 0, 1) ** 2.4 - q) * 30)
            c = mix(c, (126, 112, 66), (0.055 - q) * 60)
        return c, r0, 0.44

    def potato(i):
        t = np.arctan2(y, x)
        r = r0 / (0.93 + 0.07 * np.cos(2 * t + i) + 0.03 * np.cos(3 * t + 2 * i))
        c = mix((190, 154, 104), (212, 180, 130), cloud(6, 60 + i))
        c = mix(c, (150, 114, 74), (cloud(16, 63 + i) - 0.62) * 3)
        for k in range(4):  # its eyes
            u, v = [(0.3, -0.35), (-0.4, 0.1), (0.1, 0.45), (0.55, 0.2)][k]
            u, v = (u, v) if i else (-v, u)
            c = mix(c, (92, 66, 42), 1.3 - np.hypot((x - u) / 0.09, (y - v) / 0.045))
        return c, r, 0.44

    def onion(i):
        px, py = (0.34, 0.1) if i == 0 else (0.86, -0.2)
        q, t = np.hypot(x - px, y - py), np.arctan2(y - py, x - px)
        c = mix((184, 112, 54), (204, 142, 82), cloud(4, 80 + i))
        c = c * (1 - 0.2 * (np.cos(t * (34 if i == 0 else 62)) * 0.5 + 0.5) ** 3 * np.clip(q * 2.4, 0, 1))[..., None]
        c = mix(c, (222, 184, 128), (cloud(5, 90 + i) - 0.7) * 5)  # where a skin has come away
        c = mix(c, (134, 92, 50), 1.5 - q / 0.13)
        c = mix(c, (92, 62, 36), 1.6 - q / 0.06)
        return c, r0, 0.42

    def apple(i, base, warm, blush):
        px, py = (0.2, 0.24) if i == 0 else (-0.88, 0.2)
        q, t = np.hypot(x - px, y - py), np.arctan2(y - py, x - px)
        c = mix(base, warm, cloud(3, 100 + i) * 0.8)
        streak = np.interp((t + math.pi) / (2 * math.pi), np.linspace(0, 1, 90), np.random.default_rng(110 + i).random(90))
        c = mix(c, blush, (streak - 0.55) * 1.5 * np.clip(1.1 - np.abs(q - 0.6), 0, 1))
        c = mix(c, blush, (cloud(2, 104 + i) - 0.62) * 2.4)
        c = np.where((cloud(34, 120 + i) > 0.8)[..., None], c * 0.75 + 55, c)
        if i == 0:
            c = mix(c, (150, 128, 66), 1.25 - q / 0.2)
            c = c * (1 - 0.6 * np.exp(-(q / 0.13) ** 2))[..., None]
            along, off = (x - px) * 0.8 - (y - py) * 0.6, np.abs((x - px) * 0.6 + (y - py) * 0.8)
            c = np.where(((along > 0) & (along < 0.3) & (off < 0.036))[..., None], (96, 68, 42), c)
        return c, r0, 0.42

    def cucumber(_):  # its length runs down the picture: a skin, not a round face
        t = cloud(9, 130)
        c = mix((62, 92, 44), (92, 120, 62), (np.cos(x * 17 + t) - 0.35) * 1.3)
        c = mix(c, (134, 150, 84), (np.abs(y) - 0.74) * 3.5)
        return np.where((cloud(26, 131) > 0.78)[..., None], c * 1.16, c), None, 0

    def aubergine(_):
        c = mix((54, 32, 52), (72, 42, 62), cloud(3, 140))
        return mix(c, (110, 80, 100), (cloud(3, 141) - 0.7) * 1.4), None, 0

    red = ((156, 38, 32), (184, 66, 44), (206, 150, 78))
    green = ((138, 158, 74), (164, 178, 92), (190, 188, 110))
    faces = [(orange, 0), (orange, 1), (lemon, 0), (lemon, 1), (tomato, 0), (tomato, 1), (potato, 0), (potato, 1), (onion, 0), (onion, 1), (cucumber, 0), (aubergine, 0)]
    faces += [(lambda i, c=c: apple(i, *c), i) for c in (red, green) for i in (0, 1)]
    whole = np.asarray(a.im, float)
    for k, (draw, i) in enumerate(faces):
        c, r, dark = draw(i)
        if r is not None:
            # darker towards the edge, where the next one lies against it; no light from any side, for it is laid any way round
            up = np.sqrt(np.clip(1 - r * r, 0, 1))
            c = c * (dark + (1.06 - dark) * up ** 0.62)[..., None]
            c = mix((40, 28, 20), c, (1.02 - r) * 14)
        row, col = divmod(k, 4)
        whole[row * n:(row + 1) * n, col * n:(col + 1) * n] = c
    a.put(whole)


def food():
    fruit()

    def grains(name, colours, l, thick):
        a = Art(name, 44, 44, colours[-1])
        for _ in range(2600):
            x, y, t = rng.uniform(-1, 45), rng.uniform(-1, 45), rng.uniform(0, 3.14)
            c = rng.choice(colours)
            k = rng.uniform(0.82, 1.08)
            a.line([(x, y), (x + l * math.cos(t), y + l * math.sin(t))], tuple(min(255, int(v * k)) for v in c), thick)

    grains('rices', [(236, 228, 204), (226, 214, 184), (240, 234, 214), (196, 182, 148)], 1.6, 0.6)
    grains('lentils', [(168, 128, 78), (184, 142, 88), (152, 118, 70), (158, 138, 82), (104, 78, 46)], 0.5, 1.5)
    grains('bulgur', [(200, 152, 86), (214, 170, 104), (184, 134, 70), (150, 106, 54)], 0.9, 0.8)

    # the showcase: trays of sweets seen from above and in front
    a = Art('sweets0', 58, 40, (96, 62, 40))  # wrapped sweets
    for _ in range(80):
        x, y, t = rng.uniform(2, 56), rng.uniform(2, 38), rng.uniform(0, 3.14)
        c = rng.choice([(206, 60, 48), (232, 190, 70), (70, 134, 90), (66, 104, 160), (224, 138, 60), (222, 160, 168)])
        dx, dy = math.cos(t) * 4.4, math.sin(t) * 4.4
        a.leaf(x - dx, y - dy, 4.4, t, c, None, 0.4)
        a.leaf(x + dx, y + dy, 4.4, t + math.pi, c, None, 0.4)
        a.ball(x, y, 2.6, c)
    a = Art('sweets1', 58, 40, (120, 76, 40))  # squares of baklawa with green nuts
    for j in range(5):
        for i in range(8):
            x, y = i * 7.4 + (3.4 if j % 2 else 0) - 2, j * 8.2
            a.box(x, y + 0.6, x + 6.8, y + 8, (124, 74, 32))
            a.box(x, y, x + 6.8, y + 7, (206, 144, 66), (166, 104, 44), 0.5)
            a.oval(x + 3.4, y + 3.4, 1.6, 1.3, (116, 142, 60))
    a = Art('sweets2', 58, 40, (224, 208, 190))  # cubes of lokum in sugar
    for j in range(6):
        for i in range(9):
            x, y = i * 6.6 + rng.uniform(-0.6, 0.6), j * 6.9 + rng.uniform(-0.6, 0.6)
            c = [(214, 136, 146), (228, 208, 150), (164, 186, 130)][(i // 3) % 3]
            a.box(x + 0.4, y + 0.9, x + 6, y + 6.6, tuple(int(v * 0.66) for v in c))
            a.box(x, y, x + 5.4, y + 5.4, c, tuple(min(255, int(v * 1.12)) for v in c), 0.7)
    heap('candy', 44, 22, 2.6, [(204, 56, 46), (232, 190, 70), (70, 140, 92), (232, 226, 206), (222, 130, 60)], (120, 70, 50))

    # flat loaves in a clear bag: brown blisters, a printed band, creases that shine
    a = Art('bread', 60, 60, (214, 184, 136))
    a.oval(30, 30, 29, 29, (226, 194, 142), (190, 146, 92), 1.4)
    for _ in range(80):
        x, y, r = rng.uniform(4, 56), rng.uniform(4, 56), rng.uniform(0.6, 2.6)
        a.oval(x, y, r, r * 0.7, rng.choice([(196, 148, 90), (182, 130, 74), (232, 206, 160)]))
    a.im = a.im.filter(ImageFilter.GaussianBlur(1.6))
    a.d = ImageDraw.Draw(a.im)
    a.box(0, 21, 60, 38, (44, 96, 140))
    a.text(30, 26.6, 'خبز الضيعة', 10, WHITE, fit=46)
    a.text(30, 34.4, 'PAIN LIBANAIS', 4.8, (240, 210, 110), fit=40)
    for _ in range(7):
        x, y = rng.uniform(0, 50), rng.uniform(0, 60)
        a.line([(x, y), (x + rng.uniform(4, 12), y + rng.uniform(-9, 9))], (238, 234, 222), 0.5)

    # the edge of a pile of loaves through the bag: eight thin ones, each puffed and scorched its own way
    a = Art('breadSide', 66, 16, (150, 108, 66))
    for i in range(8):
        y = 1 + i * 2
        a.line([(x, y + 0.35 * math.sin(x * 0.23 + i * 2.1)) for x in range(-1, 68)], (228, 198, 148), 1.5)
        for _ in range(7):
            x = rng.uniform(0, 62)
            a.line([(x, y + 0.3), (x + rng.uniform(1, 4), y + 0.3)], (190, 140, 84), 0.8)
    a.im = a.im.filter(ImageFilter.GaussianBlur(0.9))
    a.d = ImageDraw.Draw(a.im)
    for _ in range(12):
        x = rng.uniform(0, 66)
        a.line([(x, rng.uniform(0, 5)), (x + rng.uniform(-3, 3), rng.uniform(10, 16))], (240, 232, 212), 0.45)

    a = Art('cabbage', 44, 44, (142, 168, 96))
    a.line([(22, 44), (22, 2)], (206, 214, 164), 2.2)
    for i in range(5):
        y = 40 - i * 8
        for s in (1, -1):
            a.line([(22, y), (22 + s * 10, y - 7), (22 + s * 21, y - 11)], (196, 208, 150), 1)
            a.line([(22 + s * 10, y - 7), (22 + s * 16, y - 3)], (180, 196, 132), 0.6)
    a.grain(0.07, 2)


for draw in (packets, tins, bottles, strips, signs, cards, food):
    draw()

# what is seen biggest gets more of the page than it was drawn for
for name, k in {'ice': 1.12, 'cartonA': 1.06, 'cartonB': 1.06, 'cartonC': 1.06}.items():
    a = art[name]
    a.w, a.h = round(a.w * k), round(a.h * k)
    a.im = a.im.resize((a.w * K, a.h * K), Image.LANCZOS)

# faded, and a little dusty: nothing in this shop is as bright as its printer meant
page = np.zeros((PAGE * K, PAGE * K, 3))
page[:] = (120, 100, 80)


def pack(order):
    """Puts each print in the free corner it fills best (the "maximal rectangles" way); None if they do not all fit."""
    free = [(0, 0, PAGE, PAGE)]
    got = {}
    for name in order:
        w, h = art[name].w + 2 * BLEED, art[name].h + 2 * BLEED
        room = [(min(q[2] - w, q[3] - h), max(q[2] - w, q[3] - h), q) for q in free if q[2] >= w and q[3] >= h]
        if not room:
            return None
        x, y = min(room)[2][:2]
        got[name] = [x + BLEED, y + BLEED, art[name].w, art[name].h]
        rest = []
        for fx, fy, fw, fh in free:
            if x >= fx + fw or x + w <= fx or y >= fy + fh or y + h <= fy:
                rest.append((fx, fy, fw, fh))
                continue
            rest += [q for q in ((fx, fy, x - fx, fh), (x + w, fy, fx + fw - x - w, fh), (fx, fy, fw, y - fy), (fx, y + h, fw, fy + fh - y - h)) if q[2] > 0 and q[3] > 0]
        free = [q for i, q in enumerate(rest) if not any(i != j and r[0] <= q[0] and r[1] <= q[1] and r[0] + r[2] >= q[0] + q[2] and r[1] + r[3] >= q[1] + q[3] and (r != q or j < i) for j, r in enumerate(rest))]
    return got


names = list(art)
places = None
for key in (lambda n: -max(art[n].w, art[n].h), lambda n: -art[n].h, lambda n: -art[n].w, lambda n: -art[n].w * art[n].h, lambda n: -art[n].w - art[n].h):
    places = places or pack(sorted(names, key=key))
for go in range(4000):
    if places:
        break
    places = pack(sorted(names, key=lambda n: -(art[n].w + art[n].h) * rng.uniform(0.75, 1.25)))
if not places:
    raise SystemExit(f'does not fit: {sum((a.w + 6) * (a.h + 6) for a in art.values()) / PAGE**2:.2f} of the page')
for name, a in art.items():
    x, y, w, h = places[name]
    b = BLEED * K
    q = np.pad(np.asarray(a.im, float), ((b, b), (b, b), (0, 0)), 'edge')
    grey = q.mean(2, keepdims=True)
    q = (q * 0.88 + grey * 0.12) * 0.95 + np.array([12, 9, 5])
    part = page[y * K - b:(y + h) * K + b, x * K - b:(x + w) * K + b]
    part[:] = q[:part.shape[0], :part.shape[1]]
out = Image.fromarray(np.clip(page, 0, 255).astype('uint8')).resize((PAGE, PAGE), Image.LANCZOS)
out.save(ROOT / 'public/textures/prints/goods.webp', quality=88)

lines = ''.join(f'  {n}: [{", ".join(map(str, p))}],\n' for n, p in places.items())
code = ROOT / 'src/world/town/pieces/grocer.ts'
if code.exists():
    s = code.read_text()
    code.write_text(re.sub(r'(// <places>.*?\n).*?(\s*// </places>)', lambda m: m[1] + lines.rstrip('\n') + m[2], s, flags=re.S))
