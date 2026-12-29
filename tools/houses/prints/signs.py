"""The page `signs` (see PAGES in rooms.ts): the painted boards over the shops' doors, enamel house numbers and
street names, an old soda advert. 512 by 512, drawn four times as big and shrunk; houseSigns.ts has the same places.

  python3 tools/houses/prints/signs.py
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

K = 4
OUT = os.path.join(os.path.dirname(__file__), '../../../public/textures/prints/signs.webp')
AR = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
LATIN = '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf'
SCRIPT = '/usr/share/fonts/truetype/crosextra/Caladea-BoldItalic.ttf'
PLACES = {
    'cafe': (0, 0, 512, 88),
    'grocer': (0, 92, 512, 88),
    'bakery': (0, 184, 512, 88),
    'n12': (3, 279, 66, 50), 'n7': (75, 279, 66, 50), 'n3': (147, 279, 66, 50), 'n21': (219, 279, 66, 50), 'n9': (291, 279, 66, 50),
    'square': (3, 335, 170, 56), 'lane': (179, 335, 170, 56), 'valley': (3, 397, 170, 56), 'main': (179, 397, 170, 56),
    'soda': (363, 279, 146, 230),
}
rng = np.random.default_rng(3)
page = Image.new('RGB', (512 * K, 512 * K), (70, 66, 58))


def words(d, xy, s, size, fill, arabic=False, face=None, anchor='mm', **more):
    f = ImageFont.truetype(face or (AR if arabic else LATIN), round(size * K))
    if arabic:
        more.update(direction='rtl', language='ar')
    d.text((xy[0] * K, xy[1] * K), s, font=f, fill=fill, anchor=anchor, **more)


def noise(w, h, cx, cy):
    g = rng.uniform(-1, 1, (cy, cx)).astype('f4')
    return np.asarray(Image.fromarray(g).resize((w, h), Image.BICUBIC))


def worn(im, dirt, chips, under):
    """Years of sun and rain: the paint faded in clouds, run with dirt from the top, lost along the edges."""
    a = np.asarray(im).astype('f4')
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    cloud = 0.5 * noise(w, h, 9, 4) + 0.3 * noise(w, h, 24, 10) + 0.2 * noise(w, h, 90, 40)
    runs = np.clip(noise(w, h, 70, 2) * 0.6 + noise(w, h, 160, 3) * 0.4, 0, 1) * (1 - y / h) ** 0.7
    a = a * (1 + 0.07 * cloud)[..., None]
    a = a + (np.array([96, 82, 62]) - a) * (runs * dirt)[..., None]
    edge = np.minimum.reduce([x, y, w - 1 - x, h - 1 - y]) / (4.0 * K)
    fine = 0.55 * noise(w, h, 60, 60 * h // w + 2) + 0.45 * noise(w, h, 220, 220 * h // w + 2)
    lost = np.clip((fine + chips * np.exp(-edge) * 1.6 - 0.72) * 9, 0, 1)
    a = a + (np.array(under) - a) * (lost * 0.9)[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype('u1'))


def board(name, ground, line, arabic, latin, colour, second, shadow, under=(118, 92, 64)):
    x, y, w, h = PLACES[name]
    im = Image.new('RGB', (w * K, h * K), ground)
    d = ImageDraw.Draw(im)
    d.rectangle((5 * K, 5 * K, (w - 5) * K, (h - 5) * K), outline=line, width=round(1.6 * K))
    d.rectangle((8 * K, 8 * K, (w - 8) * K, (h - 8) * K), outline=line, width=round(0.6 * K))
    for sx in (24, w - 24):
        for r, c in ((9, line), (6.4, ground), (3.2, line)):
            d.regular_polygon((sx * K, h / 2 * K, r * K), 8, rotation=22, fill=c)
    # (sign writers give every letter a shadow, down and to the left)
    for dx, dy, c in ((-1.6, 1.6, shadow), (0, 0, colour)):
        words(d, (w * 0.5 + dx, h * 0.38 + dy), arabic, 42, c, True)
    words(d, (w * 0.5, h * 0.80), latin, 13.5, second)
    page.paste(worn(im, 0.35, 0.5, under), (x * K, y * K))


def enamel(name, arabic, latin=None, blue=(24, 58, 122)):
    x, y, w, h = PLACES[name]
    im = Image.new('RGB', (w * K, h * K), blue)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((2.5 * K, 2.5 * K, (w - 2.5) * K, (h - 2.5) * K), radius=4 * K, outline=(236, 234, 224), width=round(1.5 * K))
    if latin:
        words(d, (w / 2, h * 0.38), arabic, 19, (240, 238, 230), True)
        words(d, (w / 2, h * 0.76), latin, 9.5, (240, 238, 230))
    else:
        words(d, (w / 2, h * 0.47), arabic, 34, (240, 238, 230), True)
    a = worn(im, 0.22, 0.32, (92, 52, 30))
    page.paste(a, (x * K, y * K))


def soda():
    x, y, w, h = PLACES['soda']
    im = Image.new('RGB', (w * K, h * K), (242, 190, 52))
    d = ImageDraw.Draw(im)
    for i in range(24):  # rays from behind the bottle
        a = np.radians([i * 15, i * 15 + 7.5])
        r = 300 * K
        c = (w / 2 * K, h * 0.55 * K)
        d.polygon([c, *[(c[0] + r * np.cos(q), c[1] + r * np.sin(q)) for q in a]], fill=(248, 214, 104))
    px = lambda pts: [((w / 2 + u) * K, v * K) for u, v in pts]
    half = [(7, 66), (7, 84), (9, 96), (17, 114), (20, 128), (20, 190), (17, 196)]
    d.polygon(px(half + [(-u, v) for u, v in reversed(half)]), fill=(66, 124, 62))
    d.polygon(px([(11, 118), (15, 128), (15, 190), (11, 190)]), fill=(128, 178, 96))
    d.rounded_rectangle([q for p in px([(-9, 59), (9, 68)]) for q in p], radius=2 * K, fill=(196, 40, 34))
    d.rectangle([q for p in px([(-20, 138), (20, 172)]) for q in p], fill=(246, 240, 224))
    words(d, (w / 2, 153), 'فرفورة', 11, (196, 40, 34), True)
    d.rectangle((0, 0, w * K, 48 * K), fill=(184, 34, 32))
    words(d, (w / 2, 22), 'فرفورة', 32, (250, 240, 214), True)
    d.rectangle((0, 203 * K, w * K, h * K), fill=(24, 92, 66))
    words(d, (w / 2, 216), 'LIMONADE', 17, (250, 240, 214))
    d.rectangle((2 * K, 2 * K, (w - 2) * K, (h - 2) * K), outline=(250, 240, 214), width=round(1.4 * K))
    page.paste(worn(im, 0.25, 0.55, (96, 54, 32)), (x * K, y * K))


board('cafe', (30, 66, 50), (206, 170, 92), 'قهوة الساحة', 'CAFÉ  DE  LA  PLACE', (232, 202, 124), (226, 214, 180), (12, 30, 22))
board('grocer', (232, 224, 200), (38, 92, 120), 'سمانة الضيعة', 'ÉPICERIE  DU  VILLAGE', (164, 38, 32), (32, 78, 104), (206, 190, 150))
board('bakery', (120, 34, 26), (232, 206, 150), 'فرن الصنوبر', 'BOULANGERIE  ·  MANAKICH', (244, 226, 180), (244, 226, 180), (58, 14, 10))
for n, t in (('n12', '١٢'), ('n7', '٧'), ('n3', '٣'), ('n21', '٢١'), ('n9', '٩')):
    enamel(n, t)
enamel('square', 'ساحة الضيعة', 'PLACE  DU  VILLAGE')
enamel('lane', 'الحي القديم', 'VIEUX  QUARTIER')
enamel('valley', 'طريق الوادي', 'ROUTE  DE  LA  VALLÉE')
enamel('main', 'الطريق العام', 'GRANDE  ROUTE')
soda()
page.resize((512, 512), Image.LANCZOS).filter(ImageFilter.UnsharpMask(0.8, 60, 0)).save(OUT, quality=90, method=6)
print(os.path.getsize(OUT))
