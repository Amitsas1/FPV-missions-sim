"""The page of kitchen prints (see PAGES in rooms.ts): labels, dials, badges, towels, a tile, a plate.

Each print is drawn at 4 times its size, shrunk, and put on the page with 3
points of its own edge round it, so nothing of its neighbours shows from afar.
Prints where each lies, for the table AT in src/world/town/pieces/kitchen.ts.
  python3 tools/houses/prints/kitchen.py [picture.png to look at]
"""
import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

K = 4
SIZE = 512
BLEED = 3
FONTS = '/usr/share/fonts/truetype/'
random.seed(7)


def font(n, kind='dejavu/DejaVuSans-Bold'):
    return ImageFont.truetype(f'{FONTS}{kind}.ttf', round(n * K))


SERIF = 'dejavu/DejaVuSerif-Bold'
SLANT = 'crosextra/Caladea-BoldItalic'
PLAIN = 'dejavu/DejaVuSans'


class Pen:
    """Draws in points of the finished page."""

    def __init__(self, w, h, ground):
        self.w, self.h = w, h
        self.im = Image.new('RGB', (w * K, h * K), ground)
        self.d = ImageDraw.Draw(self.im)

    def box(self, x0, y0, x1, y1, fill, r=0, line=None, width=1):
        q = tuple(round(v * K) for v in (x0, y0, x1, y1))
        q = (q[0], q[1], q[2] - 1, q[3] - 1)
        self.d.rounded_rectangle(q, r * K, fill=fill, outline=line, width=round(width * K))

    def dot(self, x, y, r, fill, ry=None, line=None, width=1):
        ry = ry or r
        self.d.ellipse([round(v * K) for v in (x - r, y - ry, x + r, y + ry)], fill=fill, outline=line, width=round(width * K))

    def line(self, pts, fill, width=1):
        self.d.line([(x * K, y * K) for x, y in pts], fill=fill, width=max(1, round(width * K)), joint='curve')

    def poly(self, pts, fill):
        self.d.polygon([(x * K, y * K) for x, y in pts], fill=fill)

    def text(self, x, y, s, n, fill, kind='dejavu/DejaVuSans-Bold', anchor='mm', fit=None):
        arab = any('\u0600' <= c <= '\u06ff' for c in s)
        how = {'direction': 'rtl', 'language': 'ar'} if arab else {}
        while fit and self.d.textlength(s, font=font(n, kind), **how) > fit * K:
            n *= 0.95
        self.d.text((x * K, y * K), s, font=font(n, kind), fill=fill, anchor=anchor, **how)


ALL = {}


def art(name, w, h, ground):
    """Marks a function that draws one print."""

    def take(draw):
        p = Pen(w, h, ground)
        draw(p)
        ALL[name] = p.im
        return draw

    return take


# ---------------------------------------------------------------- cloth
def weave(p, amount=9):
    a = np.asarray(p.im).astype(float)
    h, w = a.shape[:2]
    rng = np.random.default_rng(3)
    a += (rng.normal(0, amount, (h, 1, 1)) + rng.normal(0, amount, (1, w, 1)))
    p.im = Image.fromarray(a.clip(0, 255).astype('uint8'))


@art('towelRed', 88, 124, (228, 220, 200))
def _(p):
    red, blue = (158, 52, 44), (52, 72, 104)
    for x0, x1, c in [(6, 14, red), (16, 18, red), (70, 72, red), (74, 82, red), (33, 35, blue), (53, 55, blue)]:
        p.box(x0, 0, x1, 124, c)
    for y0, y1, c in [(98, 106, red), (108, 110, red), (92, 94, blue), (10, 12, red)]:
        p.box(0, y0, 88, y1, c)
    for x0, x1 in [(6, 14), (74, 82)]:
        p.box(x0, 98, x1, 106, (122, 34, 32))
    weave(p)


@art('towelBath', 76, 116, (196, 206, 196))
def _(p):
    # a terry towel with a woven border
    for y0, y1, c in [(84, 104, (92, 128, 122)), (87, 89, (214, 208, 186)), (99, 101, (214, 208, 186))]:
        p.box(0, y0, 76, y1, c)
    for i in range(-1, 9):
        x = i * 9.5 + 4.7
        p.poly([(x, 90.5), (x + 4, 94), (x, 97.5), (x - 4, 94)], (214, 208, 186))
    weave(p, 6)


# ---------------------------------------------------------------- dials and badges
def ticks(p, x, y, r0, r1, a0, a1, n, fill, width):
    for i in range(n):
        a = math.radians(a0 + (a1 - a0) * i / (n - 1))
        p.line([(x + r0 * math.sin(a), y - r0 * math.cos(a)), (x + r1 * math.sin(a), y - r1 * math.cos(a))], fill, width)


INK = (44, 42, 40)


@art('cookerPanel', 240, 52, (226, 222, 210))
def _(p):
    # the whole front of a cooker's dials: four gas taps (shut, a big flame, a small one), the oven, the name
    for i in range(4):
        x = 25 + i * 33.5
        ticks(p, x, 27, 10.6, 12.8, 45, 315, 8, INK, 1)
        p.dot(x, 11.5, 2, (164, 40, 34))
        for dx, dy, s in [(-15.2, -7, 0.95), (-14.6, 9, 0.6)]:
            q, y = x + dx, 27 + dy
            p.poly([(q, y - 5 * s), (q + 3 * s, y), (q + 1.8 * s, y + 3 * s), (q - 1.8 * s, y + 3 * s), (q - 3 * s, y)], INK)
        # which of the four rings it feeds
        for k, (a, b) in enumerate([(0, 1), (0, 0), (1, 0), (1, 1)]):
            p.dot(x - 2.4 + a * 4.8, 44.5 + b * 4 - 0.8, 1.5, INK if k == i else (168, 164, 152))
    ticks(p, 166, 27, 10.6, 12.8, 40, 320, 9, INK, 1)
    for i, s in enumerate(['1', '3', '5', '7', '8']):
        a = math.radians(40 + 280 * i / 4)
        p.text(166 + 17.6 * math.sin(a), 27 - 17.6 * math.cos(a), s, 7, INK)
    p.dot(166, 11.5, 2, (164, 40, 34))
    p.box(190, 19, 236, 33, (174, 176, 174), 1.5)
    p.box(190.8, 19.8, 235.2, 32.2, (188, 190, 187), 1)
    p.text(213, 26, 'Vestalux', 10, (44, 44, 46), SLANT)


@art('gauge', 48, 48, (226, 222, 210))
def _(p):
    # how hot the water is
    p.dot(24, 24, 22, (238, 234, 222), line=(84, 82, 78), width=2)
    for i in range(24):
        a0 = -120 + 10 * i
        c = (70, 104, 140) if i < 9 else (196, 150, 60) if i < 17 else (168, 48, 38)
        p.d.arc([5.5 * K, 5.5 * K, 42.5 * K, 42.5 * K], a0 - 90, a0 - 79, fill=c, width=3 * K)
    ticks(p, 24, 24, 11, 14, -120, 120, 7, INK, 1)
    a = math.radians(34)
    p.line([(24 - 4 * math.sin(a), 24 + 4 * math.cos(a)), (24 + 14 * math.sin(a), 24 - 14 * math.cos(a))], (150, 34, 28), 1.6)
    p.dot(24, 24, 2.4, INK)
    p.text(24, 35, '°C', 6, INK)


def chrome(p):
    a = np.asarray(p.im).astype(float)
    y = np.linspace(0, 1, a.shape[0])[:, None, None]
    p.im = Image.fromarray((a * (0.86 + 0.22 * np.cos(y * 5))).clip(0, 255).astype('uint8'))
    p.d = ImageDraw.Draw(p.im)


@art('fridgeBadge', 104, 28, (176, 178, 176))
def _(p):
    chrome(p)
    p.box(1.5, 1.5, 102.5, 26.5, (146, 32, 34), 4, (206, 206, 200), 1.2)
    p.text(52, 13, 'Glacina', 21, (236, 230, 214), SLANT)
    p.line([(20, 23.2), (84, 22)], (236, 230, 214), 0.9)


@art('barBadge', 104, 28, (60, 86, 112))
def _(p):
    p.box(1.5, 1.5, 102.5, 26.5, (38, 62, 92), 1, (214, 216, 212), 0.9)
    p.text(12, 14, '❄', 15, (222, 228, 228), PLAIN, 'lm')
    p.text(62, 14, 'NORDIVAL', 13, (232, 234, 228), fit=68)


@art('cookerBadge', 68, 16, (176, 178, 176))
def _(p):
    chrome(p)
    p.text(34, 8, 'Vestalux', 13, (40, 40, 42), SLANT)


@art('washerPanel', 240, 52, (206, 210, 208))
def _(p):
    p.box(0, 45, 240, 52, (52, 86, 118))
    p.box(0, 43.6, 240, 45, (176, 182, 182))
    p.text(70, 15, 'Lavomira 5', 13, (40, 58, 86), SLANT, 'lm')
    p.text(70, 27, 'automatique', 7, (80, 84, 88), PLAIN, 'lm')
    for i, s in enumerate(['A  coton 90°', 'B  couleurs 60°', 'C  délicat 40°', 'D  laine 30°']):
        p.text(140, 8 + 9.2 * i, s, 6.6, INK, PLAIN, 'lm')
    p.dot(216, 22, 18, (228, 228, 222))
    ticks(p, 216, 22, 14, 17, 0, 337.5, 16, INK, 1)


@art('mirror', 88, 96, (150, 156, 150))
def _(p):
    # what a mirror shows of a bathroom: the far wall, its tiles, a door ajar, a bright window; soft, as nobody looks straight in
    p.box(0, 0, 88, 12, (196, 194, 184))
    p.box(0, 12, 88, 52, (168, 170, 160))
    p.box(0, 52, 88, 96, (178, 182, 174))
    for i in range(12):
        p.box(i * 8, 52, i * 8 + 0.7, 96, (156, 158, 150))
    for i in range(6):
        p.box(0, 52 + i * 8, 88, 52.7 + i * 8, (156, 158, 150))
    p.box(50, 20, 80, 96, (128, 118, 98))
    p.box(53, 23, 77, 96, (148, 138, 116))
    p.box(76, 23, 80, 96, (84, 80, 72))
    p.box(10, 14, 34, 46, (150, 146, 134))
    p.box(12.5, 16.5, 31.5, 43.5, (226, 230, 224))
    p.box(21.2, 16, 22.8, 44, (150, 146, 134))
    p.im = p.im.filter(ImageFilter.GaussianBlur(1.5 * K))
    a = np.asarray(p.im).astype(float)
    y, x = np.mgrid[0 : a.shape[0], 0 : a.shape[1]]
    a += 16 * np.exp(-(((x - y * 0.6) / K - 20) ** 2) / 160)[..., None]
    p.im = Image.fromarray((a * (0.97, 1.0, 0.99)).clip(0, 255).astype('uint8'))


@art('plate', 72, 72, (226, 221, 206))
def _(p):
    # a dinner plate: a blue wreath round the rim
    blue = (62, 92, 134)
    p.dot(36, 36, 35.4, (232, 227, 213))
    p.dot(36, 36, 34, None, line=blue, width=1.3)
    p.dot(36, 36, 24, None, line=(168, 176, 178), width=0.8)
    for i in range(20):
        a = 2 * math.pi * i / 20
        x, y = 36 + 29.3 * math.cos(a), 36 + 29.3 * math.sin(a)
        p.dot(x, y, 1.9, blue if i % 2 else (166, 68, 52))
        b = a + math.pi / 20
        x, y = 36 + 29.3 * math.cos(b), 36 + 29.3 * math.sin(b)
        c, s = math.cos(b + 0.6) * 3, math.sin(b + 0.6) * 3
        p.line([(x - c, y - s), (x + c, y + s)], (88, 122, 92), 1.3)
    for i in range(6):
        a = 2 * math.pi * i / 6
        p.dot(36 + 4.4 * math.cos(a), 36 + 4.4 * math.sin(a), 2.5, blue)
    p.dot(36, 36, 2.2, (204, 160, 70))


@art('tile', 56, 56, (224, 217, 198))
def _(p):
    blue, green = (58, 84, 122), (92, 122, 96)
    p.box(0, 0, 56, 56, (178, 170, 152))
    p.box(1, 1, 55, 55, (226, 220, 202), 1)
    p.box(1, 5, 55, 8, blue)
    p.box(1, 48, 55, 51, blue)
    for i in range(8):
        a = 2 * math.pi * i / 8
        for r, s, c in [(9.5, 4.2, blue if i % 2 == 0 else (178, 96, 58)), (14.5, 1.6, green)]:
            p.dot(28 + r * math.cos(a), 28 + r * math.sin(a), s, c)
    p.dot(28, 28, 5, (206, 164, 76))
    p.dot(28, 28, 2.2, (150, 60, 44))
    for x in (1, 55):
        p.dot(x, 28, 5, green)
        p.dot(x, 28, 2.4, (206, 164, 76))


@art('enamelBand', 124, 40, (232, 222, 196))
def _(p):
    # the flowers round an enamel pot of the 1970s; joins up with itself
    for i in range(4):
        x = 15.5 + i * 31
        c = (196, 92, 42) if i % 2 == 0 else (170, 56, 44)
        p.line([(x - 15.5, 30), (x - 8, 34), (x, 30), (x + 8, 34), (x + 15.5, 30)], (96, 112, 62), 1.4)
        for k in range(8):
            a = 2 * math.pi * k / 8
            p.dot(x + 6.4 * math.cos(a), 17 + 6.4 * math.sin(a), 3.8, c)
        p.dot(x, 17, 4, (222, 168, 66))
        p.dot(x, 17, 1.8, (110, 62, 34))
        p.dot(x + 15.5, 20, 2.6, (222, 168, 66))
        for s in (-1, 1):
            p.dot(x + s * 10, 28, 3.4, (112, 128, 72), 1.7)
    p.box(0, 0, 124, 2.4, (150, 60, 40))
    p.box(0, 37.6, 124, 40, (150, 60, 40))


# ---------------------------------------------------------------- tins and packets
def tin(p, main, band, ar, latin, small, ink=(246, 236, 210), fit=0.72):
    w, h = p.w, p.h
    p.box(0, 0, w, h, main)
    p.box(0, h * 0.6, w, h * 0.83, band)
    for y in (0.58, 0.83):
        p.box(0, h * y, w, h * y + 1, (206, 172, 92))
    p.text(w * 0.5, h * 0.3, ar, h * 0.36, ink, fit=w * fit)
    p.text(w * 0.5, h * 0.715, latin, h * 0.17, ink, SERIF, fit=w * 0.82)
    p.text(w * 0.5, h * 0.93, small, h * 0.088, ink, PLAIN)


@art('tomato', 88, 58, (150, 36, 30))
def _(p):
    tin(p, (158, 38, 30), (44, 84, 52), 'رب البندورة', 'TOMATES', '400 g', fit=0.6)
    for x in (7.5, 80.5):
        p.dot(x, 19, 6, (206, 66, 42))
        p.dot(x - 2, 16.6, 1.6, (232, 150, 110))
        p.poly([(x - 5, 12), (x, 14.6), (x + 5, 12), (x + 1, 16), (x - 1, 16)], (84, 122, 62))


@art('ghee', 88, 66, (212, 164, 52))
def _(p):
    tin(p, (214, 170, 62), (36, 84, 72), 'سمن المرج', 'SAMNEH', '1 kg', (246, 238, 214))
    p.text(44, 20, 'سمن المرج', 23, (110, 36, 28), fit=66)


@art('tea', 72, 66, (34, 62, 50))
def _(p):
    tin(p, (36, 66, 54), (128, 34, 30), 'شاي', 'THÉ DE CEYLAN', '250 g', (232, 206, 138))


@art('coffee', 88, 66, (86, 48, 30))
def _(p):
    tin(p, (92, 50, 32), (32, 28, 26), 'بن الضيعة', 'CAFÉ MOULU', 'بن مع هيل', (240, 216, 160))


@art('chickpea', 88, 58, (222, 206, 160))
def _(p):
    tin(p, (218, 204, 164), (52, 84, 116), 'حمص حب', 'POIS CHICHES', '400 g', (246, 238, 214))
    p.text(44, 17.4, 'حمص حب', 21, (52, 70, 96), fit=62)
    for x, y in [(8, 26), (14, 29), (76, 28), (81, 24), (80, 31), (10, 32)]:
        p.dot(x, y, 3.2, (198, 158, 92))


@art('biscuit', 88, 58, (60, 88, 122))
def _(p):
    tin(p, (58, 88, 124), (196, 168, 108), 'معمول العيد', 'BISCUITS FINS', '500 g', (240, 228, 196))
    p.text(44, 41.5, 'BISCUITS FINS', 9.6, (70, 44, 30), SERIF, fit=72)


@art('soap', 78, 104, (52, 92, 138))
def _(p):
    # washing powder
    p.box(0, 0, 78, 104, (46, 92, 146))
    for i in range(18):
        a = 2 * math.pi * i / 18
        b = a + math.pi / 18
        p.poly([(39, 46), (39 + 90 * math.cos(a), 46 + 90 * math.sin(a)), (39 + 90 * math.cos(b), 46 + 90 * math.sin(b))], (66, 112, 164))
    p.dot(39, 46, 31, (240, 234, 218), 24)
    p.dot(39, 46, 28.6, (198, 52, 38), 21.6)
    p.text(39, 40, 'لمّاع', 24, (246, 238, 220), fit=46)
    p.text(39, 57, 'LAMMA\'', 11, (244, 214, 110), SLANT)
    p.text(39, 9, 'مسحوق غسيل', 10.5, (246, 238, 220), fit=70)
    p.box(0, 82, 78, 104, (238, 230, 210))
    p.text(39, 89.5, 'LESSIVE EN POUDRE', 7, (46, 76, 120), fit=70)
    p.text(39, 98.4, '1,5 kg', 7.5, (170, 44, 34))
    for x, y, r in [(12, 72, 4.6), (18, 77, 3), (66, 71, 5), (59, 77, 3), (8, 24, 3.4), (70, 22, 4)]:
        p.dot(x, y, r, None, line=(206, 222, 230), width=0.9)


SPICES = [('زعتر', (92, 112, 66)), ('سماق', (134, 44, 46)), ('كمون', (138, 104, 60)), ('كركم', (190, 134, 36)), ('قرفة', (126, 74, 44)), ('نعناع', (74, 104, 74)), ('هيل', (118, 126, 84)), ('بهار', (96, 64, 46))]
for i, (name, colour) in enumerate(SPICES):

    @art(f'spice{i}', 46, 30, (230, 222, 200))
    def _(p, name=name, colour=colour):
        p.box(1.6, 1.6, 44.4, 28.4, None, 2, colour, 1.3)
        p.text(23, 13.4, name, 17, (58, 44, 36), fit=36)


# ---------------------------------------------------------------- small papers
@art('list', 64, 88, (232, 226, 206))
def _(p):
    # a page from an exercise book: what to buy
    for i in range(9):
        p.line([(0, 17 + i * 8.4), (64, 17 + i * 8.4)], (168, 184, 196), 0.5)
    p.line([(56, 0), (56, 88)], (196, 120, 110), 0.6)
    p.text(53, 9, 'للسوق', 10, (40, 56, 104), PLAIN, 'rm')
    for i, s in enumerate(['خبز', 'لبنة', 'بندورة ٢ ك', 'بقدونس', 'حامض', 'بن', 'صابون']):
        p.text(53, 20 + i * 8.4, s, 8, (44, 58, 100), PLAIN, 'rm')
    for i in (0, 1, 3):
        w = [15, 16, 0, 26][i]
        p.line([(54, 21 + i * 8.4), (52 - w, 20 + i * 8.4)], (60, 70, 108), 0.8)


@art('drawing', 80, 58, (236, 230, 212))
def _(p):
    # a child's house with a red roof
    p.box(0, 44, 80, 58, (128, 156, 88))
    p.poly([(0, 44), (16, 24), (32, 40), (52, 20), (80, 44)], (140, 164, 178))
    p.box(26, 30, 54, 48, (232, 206, 142), line=(80, 60, 50), width=0.8)
    p.poly([(22, 31), (40, 16), (58, 31)], (196, 66, 46))
    p.box(37, 38, 43, 48, (110, 70, 46))
    for x in (29, 47):
        p.box(x, 34, x + 5, 39, (120, 160, 190), line=(80, 60, 50), width=0.6)
    p.dot(68, 11, 6, (236, 184, 60))
    ticks(p, 68, 11, 8, 11, 0, 330, 12, (236, 184, 60), 1)
    p.box(10, 34, 13, 48, (112, 78, 50))
    p.dot(11.5, 30, 7, (86, 130, 70))


@art('lemon', 30, 30, (214, 182, 60))
def _(p):
    p.box(0, 0, 30, 30, (218, 180, 54))
    p.dot(15, 15, 12, (236, 214, 120))
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        p.line([(15, 15), (15 + 11 * math.cos(a), 15 + 11 * math.sin(a))], (246, 234, 190), 1.2)


@art('gasBand', 112, 40, (206, 204, 192))
def _(p):
    p.box(0, 0, 112, 40, (208, 206, 194))
    p.text(56, 14, 'غاز الجبل', 21, (150, 36, 30), fit=88)
    p.text(56, 32, 'BUTANE  10 kg', 8.6, (44, 56, 72))
    p.im = Image.blend(p.im, p.im.filter(ImageFilter.GaussianBlur(3)), 0.25)


# ---------------------------------------------------------------- what shines
# Rooms keep no picture of themselves to mirror, so polished things wear these: how bright the room is in every
# direction, from behind on the left (-180 degrees) round by the front to behind on the right, and from above to below.
def step(v, a, b):
    t = ((v - a) / (b - a)).clip(0, 1)
    return t * t * (3 - 2 * t)


def lump(v, at, wide):
    return np.exp(-(((v - at + 180) % 360 - 180) / wide) ** 2)


def ball(name, w, h, shade):
    ALL[name] = im = Image.new('RGB', (w * K, h * K))
    az, el = np.meshgrid(np.linspace(-180, 180, w * K), np.linspace(90, -90, h * K))
    im.paste(Image.fromarray(shade(az, el).clip(0, 255).astype('uint8')))


def polished(az, el):
    # the pale ceiling, a dark far side at the height of the eye, the floor; two windows on the left, a door on the right
    # (the dark line lies a little below the level, so upright things catch the wall above it)
    t = step(el, -14, -3)
    g = (120 + 62 * lump(el, -44, 20) - 30 * step(-el, 55, 90)) * (1 - t) + (184 + 50 * lump(el, 32, 22) + 14 * step(el, 55, 90)) * t - 74 * lump(el, -17, 9)
    tall = step(el, -26, -4) * (1 - step(el, 38, 54))
    g += 90 * lump(az, -52, 13) * tall + 55 * lump(az, -84, 8) * tall + 26 * lump(az, 92, 16) + 74 * lump(az, 136, 12) * tall + 55 * lump(az, -148, 10) * tall
    g -= 44 * lump(az, 42, 15) * (1 - step(el, 30, 60)) + 18 * lump(az, 4, 12) * (1 - step(np.abs(el), 20, 50))
    return g[..., None] * np.array([1, 0.99, 0.965]) + (1 - t)[..., None] * np.array([9, 0, -12])


def satin(az, el):
    # the same room in metal that was scoured for years: only where it is light and where it is not
    g = 168 + 34 * step(el, -30, 50) - 20 * lump(el, -8, 26)
    g += 46 * lump(az, -50, 30) - 40 * lump(az, 34, 26) + 22 * lump(az, 92, 22) + 34 * lump(az, 142, 26) - 26 * lump(az, -115, 26)
    return g[..., None] * np.array([1, 0.995, 0.975])


def glassy(az, el):
    # glazed or behind glass: its own colour, a window mirrored high on the left, thin light down both sides
    g = 188 + 16 * step(el, 0, 70) - 24 * step(-el, 10, 70)
    flat = 1 - step(np.abs(el), 50, 75)
    pane = step(az, -66, -60) * (1 - step(az, -42, -36)) * step(el, -34, -28) * (1 - step(el, 30, 40))
    g += (80 * pane + 30 * lump(az, 62, 7) + 40 * lump(az, 118, 9) + 60 * lump(az, -150, 10) - 34 * lump(az, 24, 22) - 30 * lump(az, -96, 14)) * flat
    return g[..., None] * np.array([1, 1, 0.985])


ball('polished', 72, 48, polished)
ball('satin', 72, 48, satin)
ball('glassy', 72, 48, glassy)


@art('brushed', 190, 96, (190, 190, 186))
def _(p):
    # flat sheet steel: fine lines along it, the lights of the room drawn out across them
    rng = np.random.default_rng(11)
    h, w = 96 * K, 190 * K
    s, t = np.meshgrid(np.linspace(0, 1, w), np.linspace(0, 1, h))
    g = 196 + 8 * np.sin(s * 8.3 + 0.7) + 5 * np.sin(s * 19 + 2.1) + 14 * (0.5 - t)
    # (each line fades in and out along its length, but slowly)
    line = Image.fromarray(rng.normal(128, 40, (h // K, 5)).clip(0, 255).astype('uint8')).resize((w, h // K), Image.BICUBIC)
    g += (np.asarray(line).astype(float).repeat(K, 0) - 128) * 0.12
    p.im = Image.fromarray((g[..., None] * np.array([1, 0.995, 0.98])).clip(0, 255).astype('uint8'))


@art('spun', 72, 72, (180, 180, 178))
def _(p):
    # the bottom of something turned: fine rings, and the light drawn out to a cross over them
    n = 72 * K
    y, x = np.mgrid[0:n, 0:n] / (n / 2) - 1
    a, r = np.degrees(np.arctan2(-y, x)), np.hypot(x, y)
    rings = np.random.default_rng(5).normal(0, 1, 40)
    g = 158 + 62 * lump(a, 128, 24) + 50 * lump(a, -52, 24) + 20 * lump(a, 38, 18) + 18 * lump(a, -142, 18)
    g += 6 * np.interp(r * 39, np.arange(40), rings) - 34 * step(r, 0.9, 0.99) + 14 * lump(r * 100, 0, 12)
    p.im = Image.fromarray((g[..., None] * np.array([1, 0.995, 0.98])).clip(0, 255).astype('uint8'))


@art('garlic', 64, 44, (226, 216, 200))
def _(p):
    # a head of garlic unrolled: papery skin over its cloves, ribs that run together at the neck (above)
    n, h = 64 * K, 44 * K
    s, t = np.meshgrid(np.arange(n) / n, np.arange(h) / h)
    rng = np.random.default_rng(9)
    ribs = np.interp(s * 64, np.arange(65), np.append(rng.normal(0, 1, 64), 0))
    cloves = np.abs(np.sin(s * np.pi * 7))
    g = np.stack([s * 0 + v for v in (232, 223, 208)], -1)
    g -= (30 * (1 - cloves) ** 3 * step(t, 0.12, 0.45))[..., None] * np.array([0.8, 1, 0.9])
    g += (ribs * 7)[..., None] * np.array([0.7, 1, 0.8])
    g -= (34 * step(t, 0.7, 1))[..., None] * np.array([0.6, 0.9, 1.2]) + (36 * (1 - step(t, 0, 0.3)))[..., None] * np.array([0.6, 0.8, 1.2])
    p.im = Image.fromarray(g.clip(0, 255).astype('uint8'))


# ---------------------------------------------------------------- laying it out
def place():
    """Fills rows from the top, tallest prints first."""
    at = {}
    x = y = row = 0
    for name, im in sorted(ALL.items(), key=lambda e: (-e[1].height, -e[1].width)):
        w, h = im.width // K + 2 * BLEED, im.height // K + 2 * BLEED
        if x + w > SIZE:
            x, y, row = 0, y + row, 0
        if y + h > SIZE:
            raise SystemExit(f'the page is full at {name}')
        at[name] = (x + BLEED, y + BLEED, w - 2 * BLEED, h - 2 * BLEED)
        x += w
        row = max(row, h)
    print(f'// {y + row} of {SIZE} rows used', file=sys.stderr)
    return at


page = np.zeros((SIZE, SIZE, 3), 'uint8') + np.array([200, 196, 184], 'uint8')
spots = place()
for name, (x, y, w, h) in spots.items():
    small = np.asarray(ALL[name].resize((w, h), Image.LANCZOS))
    page[y - BLEED : y + h + BLEED, x - BLEED : x + w + BLEED] = np.pad(small, ((BLEED, BLEED), (BLEED, BLEED), (0, 0)), 'edge')
picture = Image.fromarray(page)
picture.save(Path(__file__).parents[3] / 'public/textures/prints/kitchen.webp', quality=88, method=6)
if len(sys.argv) > 1:
    picture.resize((1536, 1536), Image.LANCZOS).save(sys.argv[1])
for name, q in spots.items():
    print(f'  {name}: [{", ".join(map(str, q))}],')
