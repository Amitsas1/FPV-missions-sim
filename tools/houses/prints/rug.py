"""
Woven and printed things: rugs, kilims, covers, embroidery, cane (see PAGES in
rooms.ts). Used by src/world/town/pieces/seats.ts, which has the same places
(`block` and STRIP there). 512 by 512.

The knotted and woven ones are drawn point by point at the page's own size:
one point is one knot, so they stay as sharp as they can be. The page repeats
left to right, so every strip across the whole width goes on for ever; the
blocks and most strips are laid mirrored, so one drawing makes a whole motif.
"""
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

S = 512
OUT = Path(__file__).resolve().parents[3] / 'public/textures/prints/rug.webp'
rng = np.random.default_rng(7)

INK = {
    'r': (146, 54, 42),    # madder
    'R': (112, 40, 34),    # madder, dipped twice
    'i': (44, 58, 86),     # indigo
    'b': (92, 116, 134),   # faded blue
    'w': (218, 204, 174),  # ivory wool
    'o': (190, 144, 74),   # ochre
    'c': (160, 120, 82),   # camel
    'k': (54, 42, 36),     # brown-black
    'g': (92, 106, 82),    # faded green
    'p': (186, 112, 88),   # faded rose
}
# (forty years of sun and feet)
INK = {k: tuple(0.86 * v + 0.14 * (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) + 9 for v in c) for k, c in INK.items()}
page = np.zeros((S, S, 3), np.float32)


def put(x, y, img, bleed=2):
    """Lays a block on the page at (x, y), its edge points drawn on for `bleed` more, round the page's edges too."""
    img = np.asarray(img, np.float32)
    h, w = img.shape[:2]
    side = 0 if w == S else bleed
    down, over = np.arange(-bleed, h + bleed), np.arange(-side, w + side)
    page[np.ix_((y + down) % S, (x + over) % S)] = img[np.ix_(np.clip(down, 0, h - 1), np.clip(over, 0, w - 1))]


def wool(img, rows=0.05, knots=0.045):
    """Hand-dyed wool: each few rows a slightly different batch, each knot a little lighter or darker."""
    img = np.asarray(img, np.float32)
    h, w = img.shape[:2]
    step = np.repeat(rng.normal(0, rows, h // 3 + 2), 3)[:h]
    step = (step + np.roll(step, 1) + np.roll(step, 2)) / 3 * 1.6
    return img * (1 + step[:, None, None] + rng.normal(0, knots, (h, w, 1)))


def fill(h, w, c):
    return np.broadcast_to(np.float32(INK[c]), (h, w, 3)).copy()


def art(text):
    """A motif from letters (INK); '.' leaves what is under it."""
    return [l for l in text.strip('\n').split('\n')]


def mirror(rows, down=True):
    """The other half (left to right), and the other half down: the middle line is not doubled."""
    rows = [r + r[-2::-1] for r in rows]
    return rows + rows[-2::-1] if down else rows


def stamp(img, x, y, rows, wrap=False, swap=None):
    """A motif with its top left at (x, y); `wrap`: goes on round the page's edge; `swap`: other colours."""
    h, w = img.shape[:2]
    for j, row in enumerate(rows):
        for i, c in enumerate(row):
            if c == '.':
                continue
            if swap and c in swap:
                c = swap[c]
            u, v = x + i, y + j
            if wrap:
                u %= w
            if 0 <= u < w and 0 <= v < h:
                img[v, u] = INK[c]


def centred(img, cx, cy, rows, **k):
    stamp(img, cx - len(rows[0]) // 2, cy - len(rows) // 2, rows, **k)


def star8(img, cx, cy, rings, r, wrap=False, octagon=False):
    """An eight-pointed star (or an octagon), two knots to a step; `rings`: (how far out, 0 to 1, colour) from the outside in."""
    h, w = img.shape[:2]
    for y in range(int(cy - r * 1.5), int(cy + r * 1.5) + 1):
        for x in range(int(cx - r * 1.5), int(cx + r * 1.5) + 1):
            if not (0 <= y < h and (wrap or 0 <= x < w)):
                continue
            a, b = abs(x - cx) // 1.5 * 1.5, abs(y - cy) // 1.5 * 1.5
            sq, di = max(a, b), (a + b) / 1.42
            q = (max(sq, di) if octagon else min(sq, di) * 1.12) / r
            for k, c in rings:
                if q <= k:
                    img[y, x % w] = INK[c]


STAR = mirror(art("""
....k
...kw
kkkkw
kwwkr
.kwwo
"""))
STAR = [''.join(r) for r in STAR]
ROSE = mirror(art("""
...kkk
..kooo
.kowwo
kowrrw
kowrio
kooiok
"""))
BUD = mirror(art("""
..k
.ko
koo
.kr
"""))
HOOK = art("""
kkkk
k..k
kk.k
...k
""")

# --- the medallion rug: a quarter of its field, its middle in the top left corner ---------------------------
MW, MH = 160, 224


def medallion():
    img = fill(MH, MW, 'r')
    y, x = np.mgrid[0:MH, 0:MW]
    # stepped lozenges: four knots across for every six down
    n = x // 4 + y // 6
    far = (MW - 1 - x) // 4 + (MH - 1 - y) // 6
    band = lambda a, b, c: img.__setitem__((n >= a) & (n < b), INK[c])
    band(0, 30, 'k'); band(0, 29, 'w'); band(0, 27, 'k'); band(0, 26, 'i')
    band(0, 17, 'k'); band(0, 16, 'o'); band(0, 15, 'k'); band(0, 14, 'w'); band(0, 9, 'k'); band(0, 8, 'r')
    band(0, 4, 'k'); band(0, 3, 'o'); band(0, 1, 'i')
    # latch hooks standing on the steps of the big lozenge
    hook = art("""
..kkkkk
..k...k
..k.kkk
..k....
kkk....
""")
    for i in range(1, 30, 3):
        cx, cy = i * 4 + 2, (30 - i) * 6
        stamp(img, cx, cy - 4, hook)
        stamp(img, cx, cy - 2, art('w\nw'))
    # in the indigo: small roses along its middle; in the ivory: buds
    for i in range(1, 22, 5):
        centred(img, i * 4 + 2, (21 - i) * 6 + 3, ROSE)
    for i in range(0, 12, 4):
        centred(img, i * 4 + 4, (11 - i) * 6 + 3, BUD)
    centred(img, 0, 0, STAR)
    # the corners
    for a, c in ((18, 'k'), (17, 'w'), (16, 'k'), (15, 'g'), (8, 'k'), (7, 'o'), (6, 'k'), (5, 'R')):
        img[far < a] = INK[c]
    for i in range(1, 13, 4):
        centred(img, MW - 1 - (i * 4 + 2), MH - 1 - ((11 - i) * 6 + 5), BUD, swap={'r': 'w', 'o': 'w'})
    # stars and octagons standing in the red, and small flowers between them
    for fx, fy, r, c in ((130, 62, 13, 'i'), (92, 122, 13, 'g'), (54, 180, 13, 'i')):
        star8(img, fx, fy, ((1, 'k'), (0.88, 'w'), (0.7, 'k'), (0.6, c), (0.3, 'o'), (0.14, 'k')), r)
    for fx, fy, c in ((134, 20, 'g'), (26, 208, 'o'), (122, 104, 'o'), (88, 160, 'b')):
        star8(img, fx, fy, ((1, 'k'), (0.8, c), (0.42, 'w'), (0.2, 'R')), 9, octagon=True)
    for fx, fy, m in ((144, 40, BUD), (104, 78, BUD), (110, 96, BUD), (146, 84, ROSE), (72, 144, BUD), (76, 162, BUD), (106, 140, BUD), (72, 198, ROSE), (38, 194, BUD), (8, 206, BUD), (150, 112, BUD), (48, 204, BUD), (150, 10, BUD), (114, 40, BUD)):
        centred(img, fx, fy, m)
    # a zigzag line down the long side
    for j in range(MH):
        k = abs(j % 12 - 6)
        if far[j, MW - 1 - 3] >= 19:
            img[j, MW - 1 - k // 2 - 1] = INK['w']
            img[j, MW - 1 - k // 2] = INK['o']
    return wool(img)


put(0, 0, medallion())

# --- strips across the whole page ---------------------------------------------------------------------------
Y = 227


def strip(img, gap=2):
    global Y
    y = Y
    put(0, y, img, 1)
    Y += img.shape[0] + gap
    print(f'  strip at y {y} to {y + img.shape[0]}')
    return y


def row(img, y, h, c):
    img[y:y + h] = INK[c]


def reciprocal(img, y, h, a, b, p):
    """Teeth of `a` against teeth of `b`, `p` knots each."""
    x = np.arange(S)
    for j in range(h):
        img[y + j] = np.where((np.abs(x % p - p / 2 + 0.5) < (j + 0.5) * p / 2 / h)[:, None], INK[a], INK[b])


# the main border of the knotted rugs: from its outer edge (top) in; two stars take turns,
# so that a side with an even number of steps has the same one on both corners
b = fill(46, S, 'w')
row(b, 0, 2, 'R'); row(b, 2, 1, 'k')
reciprocal(b, 3, 6, 'o', 'i', 8)
row(b, 9, 1, 'k'); row(b, 10, 25, 'w'); row(b, 35, 1, 'k')
reciprocal(b, 36, 6, 'r', 'w', 8)
row(b, 42, 1, 'k'); row(b, 43, 2, 'o'); row(b, 45, 1, 'k')
for k in range(8):
    c, e = (('i', 'r'), ('r', 'g'))[k % 2]
    star8(b, k * 64 + 32, 22, ((1, 'k'), (0.86, c), (0.6, 'w'), (0.46, e), (0.2, 'o')), 11, wrap=True)
    # between the stars a stem with four hooks
    HOOKS = mirror(art("""
.......kkk.
......kkrk.
.....kkrrk.
.kkk.krrkk.
kkrk.krk..k
krrk.kkk.kk
krkk....kko
krk..kkkkoo
krkkkkooooo
krrrrkkkkoo
"""))
    centred(b, k * 64, 22, HOOKS, wrap=True, swap={'r': e})
strip(wool(b, 0.03))

# the all-over rug's own border: indigo, a chain of octagons
e = fill(34, S, 'i')
row(e, 0, 2, 'k')
reciprocal(e, 2, 5, 'w', 'R', 8)
row(e, 7, 1, 'k'); row(e, 26, 1, 'k'); row(e, 27, 1, 'o'); row(e, 28, 1, 'k')
reciprocal(e, 29, 4, 'R', 'w', 8)
row(e, 33, 1, 'k')
for k in range(16):
    star8(e, k * 32 + 16, 17, ((1, 'k'), (0.88, 'w'), (0.68, 'k'), (0.56, 'R' if k % 2 else 'c'), (0.25, 'w')), 8, wrap=True, octagon=True)
    centred(e, k * 32, 17, mirror(art("""
o....
.o..k
..okw
...wR
""")), wrap=True)
strip(wool(e, 0.03))

# the all-over rug: from the middle of a row of big guls (top) to the middle of a row of small ones
g = fill(32, S, 'R')
GUL = art("""
............kkkkkkkkkkkkkkk
.........kkkwwwwwwwwwwwwwww
......kkkwwwwwwwwwkkkwwwwww
....kkwwwwwwkkkwwwkokwwwwkk
..kkwwwwwwwwkokwwwkkkwwkkrr
.kwwwkkkwwwwkkkwwwwwwkkrrrr
.kwwwkokwwwwwwwwwwwkkrrrrii
kwwwwkkkwwwwwwwwwkkrrrriiii
kwwwwwwwwwwwwwwkkrrrriiiiii
kiiiiiiiiiiiikkrrrriiiioooo
kiiiiiiiiiiikrrrriiiiooorrr
kiiiookiiiikrrrriiiioorrrww
kiioooookiikrrriiiiioorrwww
kiiiookiiikrrrriiiiiorrwwoo
kiiiiiiiiikrrrriiiiiorrwoow
kkkkkkkkkkkrrrrkkkkkorrwowk
""")
GUL = mirror(GUL)
SMALL = mirror(art("""
........kkk
......kkooo
....kkooowo
..kkoooookk
kkoooookkii
kwwwwwkkiii
kwwoowkiiww
kwwoowkiwrr
kwwwwwkkiwr
"""))
for k in range(8):
    centred(g, k * 64 + 32, 0, GUL, wrap=True)
    centred(g, k * 64, 31, SMALL, wrap=True)
    centred(g, k * 64, 0, mirror(art("""
...k
..kw
.kww
kwoo
""")), wrap=True)
for k in range(0, S, 64):
    # thin lines tie the guls together
    g[0:1, (k + 5) % S:(k + 7) % S] = INK['k']
strip(wool(g, 0.05))

# kilim bands. The big one: hooked lozenges, from their middle (top) to the edge
a = fill(26, S, 'R')
HOOKED = art("""
kwwrrwwkkkkoooooo
kwwrrwwkkkkoooooo
.kwwrrwwkkkkooooo
.kwwrrwwkkkkooooo
..kwwrrwwkkkkoooo
..kwwrrwwkkkkoooo
kkkkwwrrwwkkkkooo
kwwkkwwrrwwkkkooo
kwkwkkwwrrwwkkkko
kwkkwkkwwrrwwkkkk
kwwkwkkwwrrwwkkkk
.kkwwkkkwwrrwwkkk
..kkkkkkkwwrrwwkk
...kwwwkkwwrrwwkk
..kwwkwwkkwwrrwwk
..kwkkkwkkwwrrwww
..kwwkkwwkkwwrrww
...kkwwwkkkkwwrrr
....kkkkk.kkkwwrr
...........kkkwww
.............kkww
...............kk
""")
HOOKED = [r + r[-2::-1] for r in HOOKED]
for k in range(12):
    cx = round((k + 0.5) * S / 12)
    stamp(a, cx - 16, 0, HOOKED, wrap=True, swap={'r': 'i', 'o': 'r'} if k % 2 else {'r': 'r', 'k': 'k', 'o': 'b'})
row(a, 23, 1, 'k'); row(a, 24, 2, 'o')
strip(wool(a))

# running triangles in two colours
t = fill(18, S, 'w')
row(t, 0, 1, 'k')
for j in range(1, 17):
    x = np.arange(S)
    d = np.abs(x % 32 - 15.5)
    t[j] = np.where((d < (j // 2) * 2 * 0.98)[:, None], INK['i'], INK['w'])
    inner = (d < (j // 2 - 3) * 2)
    t[j, inner] = INK['o' if j < 13 else 'r']
row(t, 17, 1, 'k')
strip(wool(t))

# S shapes on indigo, between lines
s = fill(18, S, 'i')
row(s, 0, 2, 'o'); row(s, 2, 1, 'k'); row(s, 15, 1, 'k'); row(s, 16, 2, 'r')
ESS = art("""
wwwwwwwww...
wrrrrrrww...
wrwwwwrww...
wrw..wwww...
wrwwwwwww...
wrrrrrrrw...
wwwwwwrrw...
.wwww.wrw...
.wrwwwwrw...
.wrrrrrrw...
.wwwwwwww...
""")
for k in range(32):
    stamp(s, k * 16 + 2, 3, ESS, wrap=True, swap={'r': 'o', 'w': 'w'} if k % 2 else {'r': 'r', 'w': 'w'})
strip(wool(s))

# plain weft stripes, for the quiet stretches between bands
q = fill(14, S, 'r')
for y0, h, c in ((0, 2, 'k'), (2, 3, 'o'), (5, 1, 'k'), (6, 3, 'w'), (9, 1, 'k'), (10, 4, 'r')):
    row(q, y0, h, c)
strip(wool(q, 0.04))

# diamonds end to end on ivory
z = fill(20, S, 'w')
row(z, 0, 1, 'k'); row(z, 1, 2, 'r'); row(z, 17, 2, 'r'); row(z, 19, 1, 'k')
x = np.arange(S)
for j in range(3, 17):
    n = np.abs(x % 32 - 15.5) // 2 + np.abs(j - 9.5) // 1 * 1.15
    for a, c in ((8.4, 'k'), (7.3, 'g'), (5.2, 'k'), (4.2, 'o'), (2.4, 'R')):
        z[j, n < a] = INK[c]
strip(wool(z))


# the crocheted bedspread: half of a row of squares, from the middle of one (top) to its edge
def crochet():
    k = 4
    h = 32
    # the stuff under it shows through the holes
    im = Image.new('L', (S * k, h * k), 0)
    d = ImageDraw.Draw(im)
    p = 64 * k
    for i in range(-1, 9):
        cx, cy = i * p + p / 2, 0
        # a wheel of petals, a ring, then the mesh of the square
        for a in range(16):
            t = a * np.pi / 8 + np.pi / 16
            for r, s in ((9, 3.2), (12, 3.5), (15, 3.2)):
                x, y = cx + np.cos(t) * r * k, cy + np.sin(t) * r * k * 1.0
                d.ellipse((x - s * k * 0.62, y - s * k * 0.62, x + s * k * 0.62, y + s * k * 0.62), fill=255)
        d.ellipse((cx - 5 * k, cy - 5 * k, cx + 5 * k, cy + 5 * k), fill=255)
        for r in (20, 24.5):
            d.ellipse((cx - r * k, cy - r * k, cx + r * k, cy + r * k), outline=255, width=int(2.2 * k))
        for a in range(32):
            t = a * np.pi / 16
            d.line((cx + np.cos(t) * 19 * k, cy + np.sin(t) * 19 * k, cx + np.cos(t) * 25 * k, cy + np.sin(t) * 25 * k), fill=255, width=int(1.5 * k))
        # solid corners outside the wheel
        for sx in (-1, 1):
            for y in range(12, 32, 4):
                for q in range(0, 9):
                    x = 31 - q * 4
                    if np.hypot(x, y) > 27 and x > 0:
                        d.rectangle((cx + sx * x * k - 1.6 * k, (y - 1.6) * k, cx + sx * x * k + 1.6 * k, (y + 1.6) * k), outline=255, width=int(1.1 * k))
        d.rectangle((i * p - 1.6 * k, 0, i * p + 1.6 * k, h * k), fill=255)
    d.rectangle((0, (h - 1.6) * k, S * k, h * k), fill=255)
    m = np.asarray(im.resize((S, h), Image.LANCZOS), np.float32) / 255
    m = m[..., None]
    under, yarn = np.float32((194, 182, 160)), np.float32((230, 222, 204))
    return under * (1 - m) + yarn * m


strip(crochet() * (1 + rng.normal(0, 0.012, (32, S, 1))))


def stripes(h, list_, scale=1):
    """Woven stripes running down: [width in points, colour] over and over across the page."""
    line = np.concatenate([np.tile(np.float32(c), (w, 1)) for w, c in list_])
    n = len(line)
    assert S % n == 0, n
    img = np.tile(line, (S // n, 1))[None].repeat(h, 0)
    return img * (1 + rng.normal(0, 0.02, (1, S, 1)) + rng.normal(0, 0.012, (h, S, 1)))


cream, blue, sky, sand = (216, 206, 184), (86, 102, 126), (140, 156, 166), (186, 158, 118)
strip(stripes(5, ((22, blue), (4, cream), (4, sand), (4, cream), (22, blue), (18, cream), (4, sky), (6, cream), (12, sky), (6, cream), (4, sky), (22, cream))))
# mattress ticking
strip(stripes(4, ((3, (74, 86, 112)), (2, (214, 204, 184)), (1, (74, 86, 112)), (2, (214, 204, 184)), (1, (74, 86, 112)), (7, (214, 204, 184)))))

# the fringe: cotton warps knotted in bundles, the floor's shadow between them
f = np.zeros((12, S, 3), np.float32)
x = np.arange(S)
for j in range(12):
    c = np.abs(x % 8 - 3.5 + 0.7 * np.sin(x // 8 * 2.4 + j * 0.3))
    body = 3.6 if j < 3 else 2.4 if j < 6 else 2.9
    k = np.clip(body - c, 0, 1)[:, None]
    f[j] = np.float32((132, 116, 92)) * (1 - k) + np.float32((206, 192, 160)) * (0.86 if j in (3, 4) else 1) * (0.94 + 0.06 * (x[:, None] % 2)) * k
strip(f)
print('  strips end at', Y)

# --- blocks, right of the medallion: 82 by 70 points each -----------------------------------------------------
BW, BH = 82, 70
print('blocks at x', [165 + i * 87 for i in range(4)], 'y', [2 + j * 75 for j in range(3)])


def block(i, j, img):
    put(165 + i * 87, 2 + j * 75, img, 2)


def drawn(paint, bg, k=6):
    """A smooth drawing, made k times too big."""
    im = Image.new('RGB', (BW * k, BH * k), bg)
    paint(ImageDraw.Draw(im), k, im)
    return np.asarray(im.resize((BW, BH), Image.LANCZOS), np.float32)


# cane: six by five holes (each about 1.4 cm), the old way: two up, two across, two slanting
def cane(d, k, im):
    px, py = BW * k / 6, BH * k / 5
    wood, dark = (206, 166, 104), (172, 130, 76)
    w = int(k * 1.35)
    for i in range(-6, 13):
        for a, b in (((i * px, 0), ((i + 5) * px, 5 * py)), ((i * px, 5 * py), ((i + 5) * px, 0))):
            d.line((a, b), fill=dark, width=int(w * 1.5))
            d.line((a, b), fill=wood, width=int(w * 0.95))
    for i in range(7):
        for o in (-1.35, 1.35):
            d.line((i * px + o * k, 0, i * px + o * k, BH * k), fill=dark, width=int(w * 1.4))
            d.line((i * px + o * k, 0, i * px + o * k, BH * k), fill=(214, 176, 114), width=w)
    for i in range(6):
        for o in (-1.35, 1.35):
            d.line((0, i * py + o * k, BW * k, i * py + o * k), fill=dark, width=int(w * 1.4))
            d.line((0, i * py + o * k, BW * k, i * py + o * k), fill=(222, 186, 124), width=w)


block(0, 0, drawn(cane, (44, 32, 24)))


# embroidered cushion fronts: a quarter each, the middle in the top left corner; cross stitch on linen
def stitched(ground, motifs, edge):
    img = fill(BH, BW, 'w')
    img[:] = np.float32(ground)
    # (one stitch is two points)
    for x, y, rows, swap in motifs:
        for j, row_ in enumerate(rows):
            for i, c in enumerate(row_):
                c = (swap or {}).get(c, c)
                if c == '.':
                    continue
                u, v = x + i * 2, y + j * 2
                if u < BW and v < BH and u >= 0 and v >= 0:
                    img[max(0, v):v + 2, max(0, u):u + 2] = INK[c]
    edge(img)
    return wool(img, 0.012, 0.035)


def cross_star():
    """The middle of the ivory cushion: an eight-pointed star in a wreath, cypresses along both ways."""
    img = np.full((35, 41), '.', dtype='<U1')
    for y in range(35):
        for x in range(41):
            sq, di = max(x, y), (x + y) / 1.42
            q = min(sq, di) * 1.12
            for r, c in ((10.5, 'r'), (9, '.'), (7.8, 'i'), (6.6, 'r'), (4.4, '.'), (3.2, 'o'), (1.4, 'r')):
                if q <= r:
                    img[y, x] = c
            if q <= 9 and q > 7.8 and (x + y) % 3 == 0:
                img[y, x] = 'g'
            # a cypress each way
            for a, b in ((x - 13, y), (y - 13, x)):
                if 0 <= a <= 8 and b <= (8 - a) * 0.55 + 0.4:
                    img[y, x] = 'g' if (a + b) % 3 else 'r'
            # small buds on the slant
            if abs(x - 15) + abs(y - 14) in (0, 2) or (abs(x - 15) + abs(y - 14) == 1 and x + y == 30):
                img[y, x] = 'r' if abs(x - 15) + abs(y - 14) else 'o'
    return [''.join(r) for r in img]


SPRIG = mirror(art("""
..r...i
.rrr.ii
rroorii
.rrr.ig
..r.ggg
.gg.g.g
..ggg.g
"""), down=False)


def edge_a(img):
    y, x = np.mgrid[0:BH, 0:BW] // 2
    m = np.maximum(x - (BW // 2 - BH // 2), y)
    e = BH // 2
    img[m == e - 9] = INK['r']
    img[(m == e - 8) & ((x + y) % 2 == 0)] = INK['i']
    img[(m == e - 7) & ((x + y) % 4 < 2)] = INK['i']
    img[m == e - 5] = INK['r']


block(1, 0, stitched((214, 200, 170), [(0, 0, cross_star(), None), (40, 36, SPRIG, None)], edge_a))


def edge_b(img):
    y, x = np.mgrid[0:BH, 0:BW] // 2
    m = np.maximum(x - (BW // 2 - BH // 2), y)
    e = BH // 2
    img[m >= e - 9] = INK['i']
    img[(m >= e - 7) & (m < e - 3) & ((x + y) % 6 < 3)] = INK['o']
    img[(m == e - 2)] = INK['w']


OCTA = [r for r in ("""
wwoooiiiiiiikk
wwooiiiiiiiikk
ooooiiiiiiiikk
ooriiiiiiiikk.
iiiiiwwwiiikk.
iiiiwoowiikk..
iiiiwoowikk...
iiiiwwwikk....
iiiiiiikk.....
iiiiikkk......
kkkkkk........
kkkk..........
""").strip().split('\n')]
block(2, 0, stitched((132, 48, 38), [(0, 0, OCTA, None), (37, 33, SPRIG, {'r': 'w', 'i': 'o', 'g': 'o'}), (36, 4, art("""
...oo...
..owwo..
.owiiwo.
owirriwo
.owiiwo.
..owwo..
...oo...
"""), None), (4, 34, art("""
o..ww..o
.owwwwo.
.wwiiww.
wwirriww
.wwiiww.
.owwwwo.
o..ww..o
"""), None)], edge_b))


# flowers for prints: petals round a middle, leaves
def flower(d, x, y, r, petals, colour, mid, dark, spin=0.0):
    for i in range(petals):
        t = spin + 2 * np.pi * i / petals
        px, py = x + np.cos(t) * r * 0.58, y + np.sin(t) * r * 0.58
        d.ellipse((px - r * 0.44, py - r * 0.44, px + r * 0.44, py + r * 0.44), fill=colour)
    for i in range(petals):
        t = spin + 2 * np.pi * i / petals
        d.line((x + np.cos(t) * r * 0.2, y + np.sin(t) * r * 0.2, x + np.cos(t) * r * 0.62, y + np.sin(t) * r * 0.62), fill=dark, width=max(1, int(r * 0.1)))
    d.ellipse((x - r * 0.26, y - r * 0.26, x + r * 0.26, y + r * 0.26), fill=mid)


def leaf(d, x, y, l, t, colour, fat=0.3):
    pts = []
    for s in (1, -1):
        for q in (np.linspace(0, 1, 9) if s > 0 else np.linspace(1, 0, 9)):
            w = np.sin(np.pi * q) * l * fat * s
            pts.append((x + np.cos(t) * l * q - np.sin(t) * w, y + np.sin(t) * l * q + np.cos(t) * w))
    d.polygon(pts, fill=colour)


# the satin eiderdown: old rose, quilted in diamonds. Shaded as the stitching pulls it in
def satin():
    y, x = np.mgrid[0:BH, 0:BW].astype(np.float32)
    u, v = x / (BW - 1), y / (BH - 1)
    # (mirrored: a stitch line from corner to corner)
    e = np.abs(u - v) / np.sqrt(2)
    puff = np.clip(e / 0.42, 0, 1)
    lit = 0.80 + 0.26 * np.sqrt(puff)
    stitch = np.exp(-(e * 82 / 1.1) ** 2)
    # a small sprig woven in the middle of each diamond
    img = np.float32((176, 134, 122)) * lit[..., None]
    img *= 1 - 0.32 * stitch[..., None]
    return img * (1 + rng.normal(0, 0.008, (BH, BW, 1)))


block(3, 0, satin())


# the seventies: rings and big flowers, orange and brown on cream
def seventies(d, k, im):
    W, H = BW * k, BH * k
    cream_, orange, brown, mustard, olive = (214, 200, 172), (174, 106, 68), (104, 76, 58), (190, 154, 92), (134, 130, 94)
    for r, c in ((46, brown), (41, mustard), (33, cream_), (30, orange)):
        d.ellipse((-r * k, -r * k, r * k, r * k), fill=c)
    flower(d, 0, 0, 24 * k, 8, cream_, brown, mustard, np.pi / 8)
    for r, c in ((40, olive), (35, cream_), (31, brown), (26, orange)):
        d.ellipse((W - r * k, H - r * k, W + r * k, H + r * k), fill=c)
    flower(d, W, H, 19 * k, 8, mustard, cream_, brown, np.pi / 8)
    for x, y in ((W, 0), (0, H)):
        d.ellipse((x - 11 * k, y - 11 * k, x + 11 * k, y + 11 * k), fill=mustard)
        d.ellipse((x - 6 * k, y - 6 * k, x + 6 * k, y + 6 * k), fill=brown)


block(0, 1, drawn(seventies, (214, 200, 172)) * (1 + rng.normal(0, 0.015, (BH, BW, 1))))


# a flowered cotton for quilts and covers: small roses on cream
def roses(d, k, im):
    rose, deep, green, blue_ = (176, 104, 94), (142, 74, 70), (122, 130, 100), (124, 138, 152)
    for x, y, r, t in ((20, 18, 10, 0.2), (62, 50, 11, 0.8)):
        for q in (0.4, 2.2, 3.9, 5.2):
            leaf(d, x * k, y * k, 17 * k, q + t, green)
        flower(d, x * k, y * k, r * k, 5, rose, (214, 170, 96), deep, t)
        d.ellipse(((x - 4) * k, (y - 4) * k, (x + 3) * k, (y + 3) * k), fill=deep)
        d.ellipse(((x - 2) * k, (y - 2.5) * k, (x + 2.4) * k, (y + 2) * k), fill=(206, 132, 116))
    for x, y in ((56, 12), (16, 56), (40, 34), (70, 26), (11, 40), (38, 60), (40, 11)):
        for q in (0.8, 2.6):
            leaf(d, x * k, y * k, 7 * k, q + x, green, 0.34)
        flower(d, x * k, y * k, 4.4 * k, 5, blue_, (222, 200, 150), (82, 98, 122), x)


block(1, 1, drawn(roses, (226, 216, 192)) * (1 + rng.normal(0, 0.012, (BH, BW, 1))))


# patchwork for the cot: four squares with their stitching
def patches(d, k, im):
    W, H = BW * k, BH * k
    pale = [(206, 190, 160), (142, 164, 176), (212, 168, 150), (176, 184, 150)]
    for i in range(2):
        for j in range(2):
            c = pale[i + 2 * j]
            x0, y0 = i * W / 2, j * H / 2
            d.rectangle((x0, y0, x0 + W / 2, y0 + H / 2), fill=c)
            tint = tuple(int(v * 0.84) for v in c)
            light = (232, 222, 200)
            if i == j == 0:
                for q in range(5):
                    for p in range(4):
                        d.ellipse((x0 + (q * 9 + 2 + p % 2 * 4) * k, y0 + (p * 9 + 2) * k, x0 + (q * 9 + 5 + p % 2 * 4) * k, y0 + (p * 9 + 5) * k), fill=(170, 100, 88))
            elif i == 1 and j == 0:
                for q in range(6):
                    d.rectangle((x0 + (q * 8 + 1) * k, y0, x0 + (q * 8 + 4) * k, y0 + H / 2), fill=light)
            elif i == 0:
                for q in range(6):
                    d.rectangle((x0 + (q * 8 + 1) * k, y0, x0 + (q * 8 + 4) * k, y0 + H / 2), fill=tint)
                for q in range(5):
                    d.rectangle((x0, y0 + (q * 8 + 1) * k, x0 + W / 2, y0 + (q * 8 + 4) * k), fill=tuple(int(v * 0.93) for v in tint))
            else:
                flower(d, x0 + W / 4, y0 + H / 4, 10 * k, 6, light, (190, 140, 80), tint)
    for i in range(3):
        d.line((i * W / 2, 0, i * W / 2, H), fill=(150, 130, 112), width=int(0.8 * k))
        d.line((0, i * H / 2, W, i * H / 2), fill=(150, 130, 112), width=int(0.8 * k))


block(2, 1, drawn(patches, (206, 190, 160)) * (1 + rng.normal(0, 0.012, (BH, BW, 1))))


# upholstery: a figured silk, tone on tone (its colour comes from the piece: this one is nearly grey)
def damask(d, k, im):
    W, H = BW * k, BH * k
    hi, lo, mid = (212, 204, 190), (176, 168, 154), (200, 192, 178)
    # a net of pointed ovals: a ribbon that swings from corner to corner
    y = np.linspace(-0.05, 1.05, 60)
    swing = W * (0.5 + 0.5 * np.cos(np.pi * y))
    for w, c in ((9, hi), (5.5, (190, 182, 168)), (2, hi)):
        d.line([(float(a), float(b * H)) for a, b in zip(swing, y)], fill=c, width=int(w * k), joint='curve')
    # in each oval a pomegranate among leaves, standing up and down alike
    for cx, cy in ((0, 0), (W, H)):
        for t, l, fat, c in ((0.0, 38, 0.13, hi), (0.42, 42, 0.13, hi), (0.95, 42, 0.12, hi)):
            for q in (t, -t, np.pi + t, np.pi - t):
                leaf(d, cx, cy, l * k * (0.72 if t == 0 else 1), q, c, fat)
        for q in (np.pi / 2, -np.pi / 2):
            leaf(d, cx, cy, 52 * k, q, hi, 0.2)
            leaf(d, cx, cy, 46 * k, q, lo, 0.14)
            leaf(d, cx, cy, 38 * k, q, hi, 0.09)
        d.ellipse((cx - 13 * k, cy - 15 * k, cx + 13 * k, cy + 15 * k), fill=hi)
        d.ellipse((cx - 9.5 * k, cy - 11.5 * k, cx + 9.5 * k, cy + 11.5 * k), fill=lo)
        for a in range(-3, 4):
            for b_ in range(-3, 4):
                x, y_ = cx + a * 4.4 * k, cy + b_ * 4.4 * k
                if np.hypot(a * 4.4 / 8, b_ * 4.4 / 10) < 0.95:
                    d.ellipse((x - 1.4 * k, y_ - 1.4 * k, x + 1.4 * k, y_ + 1.4 * k), fill=mid if (a + b_) % 2 else hi)
    # a small flower where the ribbons cross
    for cx, cy in ((W, 0), (0, H)):
        for i in range(6):
            leaf(d, cx, cy, 11 * k, i * np.pi / 3 + np.pi / 6, hi, 0.34)
        d.ellipse((cx - 3 * k, cy - 3 * k, cx + 3 * k, cy + 3 * k), fill=lo)


block(3, 1, drawn(damask, (190, 182, 168)) * (1 + rng.normal(0, 0.012, (BH, BW, 1))))


# a wool blanket: big faded checks
def checks():
    y, x = np.mgrid[0:BH, 0:BW]
    base = np.float32((142, 124, 104))
    line = lambda t: np.where((t % 41) < 14, 0.0, np.where((t % 41) < 17, 1.0, np.where((t % 41) < 24, 0.35, np.where((t % 41) < 27, 1.0, np.where((t % 41) > 33, 0.7, 0.35)))))[..., None]
    a, b_ = line(x), line(np.round(y * 41 / 35).astype(int))
    dark, warm = np.float32((78, 70, 66)), np.float32((200, 186, 160))
    img = base * (1 - 0.5 * a - 0.5 * b_) + dark * 0.5 * np.minimum(1, a) + warm * 0.5 * b_
    return img * (1 + 0.05 * np.where((x + y) % 4 < 2, 1, -1)[..., None] + rng.normal(0, 0.03, (BH, BW, 1)))


block(0, 2, checks())


# a big kilim lozenge for floor cushions: a quarter
def floor():
    img = fill(BH, BW, 'r')
    y, x = np.mgrid[0:BH, 0:BW]
    n = x // 4 + (y * 82 // 70) // 4
    for a, c in ((19, 'k'), (18, 'w'), (17, 'i'), (13, 'k'), (12, 'o'), (11, 'w'), (9, 'k'), (8, 'r'), (5, 'k'), (4, 'w'), (3, 'i'), (1, 'o')):
        img[n < a] = INK[c]
    m = np.maximum(x - 12, y)
    far = (BW - 1 - x) // 4 + ((BH - 1 - y) * 82 // 70) // 4
    for a, c in ((11, 'k'), (10, 'o'), (9, 'g'), (5, 'k'), (4, 'w')):
        img[far < a] = INK[c]
    for i in range(1, 18, 4):
        stamp(img, i * 4 + 1, int((19 - i) * 4 * 70 / 82) - 3, art("""
.kkkkk
.k...k
.k.kkk
kk....
"""))
    img[m >= BH - 5] = INK['i']
    img[(m >= BH - 4) & (m < BH - 2) & ((x + y) % 8 < 4)] = INK['w']
    return wool(img)


block(1, 2, floor())


# white pillow linen with a drawn-thread and embroidered end: from the middle (top) to the end of the pillow
def linen():
    img = np.zeros((BH, BW, 3), np.float32) + np.float32((228, 220, 202))
    y, x = np.mgrid[0:BH, 0:BW]
    img[(y >= 40) & (y < 42)] = (196, 186, 166)
    img[(y >= 60) & (y < 62)] = (196, 186, 166)
    hole = (y >= 63) & (y < 67) & (x % 4 < 2)
    img[hole] = (178, 168, 148)
    for i in range(3):
        cx = 14 + i * 27
        for j, r in enumerate(SPRIG):
            for q, c in enumerate(r):
                if c == '.':
                    continue
                col = {'r': (164, 92, 86), 'o': (196, 150, 88), 'i': (110, 128, 152), 'g': (128, 140, 106)}[c]
                yy, xx = 45 + j * 2, cx - 13 + q * 2
                if 0 <= xx < BW - 1:
                    img[yy:yy + 2, xx:xx + 2] = col
    return img * (1 + rng.normal(0, 0.012, (BH, BW, 1)))


block(2, 2, linen())


def quilted():
    """Indigo cotton quilt cover with small ivory flowers."""
    img = np.zeros((BH, BW, 3), np.float32) + np.float32((92, 102, 120))
    for j in range(5):
        for i in range(6):
            cx, cy = round(i * 16.2 + (8 if j % 2 else 0)), round(j * 17.25)
            # (a round flower of six petals on a sprig with two leaves)
            petal, leaf = (212, 202, 180), (128, 142, 124)
            for dx, dy, c in ((0, 0, (200, 150, 86)), (-1, -1, petal), (0, -1, petal), (1, -1, petal), (-1, 0, petal), (1, 0, petal), (-1, 1, petal), (0, 1, petal), (1, 1, petal), (2, 2, leaf), (3, 2, leaf), (3, 3, leaf), (2, 4, leaf)):
                if 0 <= cx + dx < BW and 0 <= cy + dy < BH:
                    img[cy + dy, cx + dx] = c
    return img * (1 + rng.normal(0, 0.02, (BH, BW, 1)))


block(3, 2, quilted())

Image.fromarray(np.clip(page, 24, 240).astype(np.uint8)).save(OUT, quality=88, method=6)
