"""
Makes what the insides of the houses are made of: one picture per material
(see STUFF in src/world/town/rooms.ts), one above the other in a strip.

  rooms.webp       colour, multiplied by each thing's own colour (sRGB)
  rooms-bump.webp  height: 0 low to 1 high (grey)

Everything is drawn here or cut from pictures already in public/textures
(ambientCG and Poly Haven, CC0).

Run: python3 tools/houses/stuff.py public/textures
"""
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/textures'
N = 512
EDGE = N // 32
Y, X = np.mgrid[0:N, 0:N] / N
rng = np.random.default_rng(11)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
rgb = lambda h: (np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255) ** 2.2


def noise(cu, cv=None, spread=0.5, seed=0):
    """Soft noise that repeats: about cu bumps across and cv up, mean 0, about -1 to 1."""
    cv = cv or cu
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((N, N)))
    ky, kx = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N, indexing='ij')
    k = np.hypot(kx / cu, ky / cv)
    g = np.exp(-((k - 1) ** 2) / (2 * spread ** 2)) + 0.0
    g[0, 0] = 0
    out = np.real(np.fft.ifft2(f * g))
    return out / (out.std() * 2.2)


def fbm(c, octaves=5, gain=0.55, seed=0, cv=None):
    return sum(noise(c * 2 ** o, (cv or c) * 2 ** o, seed=seed * 31 + o) * gain ** o for o in range(octaves)) / sum(gain ** o for o in range(octaves)) * 1.4


def soft(a, r):
    """Blurred, and still repeating."""
    k = np.hypot(np.fft.fftfreq(N)[:, None], np.fft.fftfreq(N)[None]) * N
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-((k * r) ** 2) / 2 * (2 * np.pi / N) ** 2)))


def photo(name, box=None):
    im = Image.open(f'{OUT}/{name}.webp').convert('L')
    if box:
        im = im.crop(box)
    a = np.asarray(im.resize((N, N), Image.LANCZOS)) / 255.0
    return a / a.mean()


def paint(a):
    """One colour from a grey: rgb 0 to 1, linear."""
    return np.repeat(a[..., None], 3, 2)


def mix(a, b, t):
    return a + (b - a) * (t[..., None] if np.ndim(t) == 2 and max(np.ndim(a), np.ndim(b)) == 3 or np.ndim(t) == 2 and np.ndim(a) == np.ndim(b) == 1 else t)


L = {}

# 0 smooth paint: roller stipple, slow waves of a hand-floated wall, a few hairlines and touched-up patches
wave = fbm(2.5, 3, 0.5, 1)
stipple = noise(150, spread=0.35, seed=5)
patch = smooth(0.35, 0.5, fbm(3, 4, 0.5, 9))
L[0] = (paint(0.93 + 0.018 * wave + 0.010 * stipple + 0.012 * patch) * np.array([1, 0.998, 0.993]), 0.5 + 0.22 * wave + 0.10 * stipple + 0.05 * patch)

# 1 lime wash on old plaster: a hand-trowelled wall (a photo), the wash thin here and there, hairline cracks
plaster = photo('plaster')
grain = plaster / np.maximum(soft(plaster, 5), 1e-3) - 1
trowel = fbm(4, 4, 0.5, 21)
thin = smooth(-0.1, 0.9, fbm(3, 6, 0.6, 23))
bent = np.abs(fbm(2.2, 6, 0.6, 24))
crack = smooth(0.012, 0.0, bent) * smooth(0.25, 0.7, noise(2.5, seed=25))
c = paint(0.86 + 0.022 * trowel - 0.05 * thin + 0.16 * grain - 0.16 * crack) * np.array([1, 0.975, 0.92])
L[1] = (c, 0.55 + 0.20 * trowel + 0.9 * grain - 0.35 * crack)

# 2 wood, lengthwise: growth rings cut along the board, long fibres, pores, two small knots
u, v = X, Y
bend = 0.013 * noise(1.2, 2, seed=31) + 0.004 * noise(3, 6, seed=32)
rings = v + bend
for (kx, ky, r) in [(0.27, 0.3, 0.05), (0.78, 0.74, 0.035)]:
    dx = (u - kx + 0.5) % 1 - 0.5
    dy = (v - ky + 0.5) % 1 - 0.5
    rings = rings + 0.045 * np.sign(dy) * np.exp(-((dx / 0.07) ** 2)) * np.exp(-np.abs(dy) / 0.07)
# (each ring: pale early wood rising slowly to a dark line of late wood; rings of uneven width)
ring = lambda q: smooth(0.15, 0.93, q % 1) * smooth(1.0, 0.95, q % 1)
band = 0.62 - 1.0 * ring(rings * 13 + 0.5 * noise(0.6, 3, seed=36)) - 0.55 * ring(rings * 37 + 0.3) + 0.35 * noise(0.8, 9, seed=37)
fibre = 0.6 * noise(3, 130, 0.5, 33) + 0.6 * noise(6, 230, 0.4, 38)
pore = smooth(0.75, 1.1, noise(7, 190, 0.4, 34))
g = 0.66 + 0.10 * band + 0.055 * fibre - 0.07 * pore + 0.05 * noise(1.2, 3, seed=35)
for (kx, ky, r) in [(0.27, 0.3, 0.02), (0.78, 0.74, 0.013)]:
    d = np.hypot(((u - kx + 0.5) % 1 - 0.5) * 2.2, ((v - ky + 0.5) % 1 - 0.5))
    g = g * (1 - 0.5 * np.exp(-((d / r) ** 2)))
warm = np.clip(g, 0.2, 1)
L[2] = (np.stack([warm ** 0.92, warm ** 1.06, warm ** 1.24], 2), 0.6 + 0.05 * fibre + 0.05 * band - 0.08 * pore)

# 3 honed limestone slab: clouds, thin veins, tiny shells
cloud = fbm(3, 5, 0.55, 41)
vein = np.abs(fbm(2.5, 5, 0.55, 42))
line = smooth(0.035, 0.0, vein) * smooth(-0.2, 0.5, noise(3, seed=43))
shell = smooth(1.2, 1.5, noise(60, seed=44))
c = paint(0.80 + 0.045 * cloud - 0.10 * line - 0.05 * shell) * np.array([1, 0.965, 0.895])
L[3] = (c, 0.6 + 0.05 * cloud - 0.25 * line - 0.15 * shell)


def scan(name):
    """A photo with its colours (linear, average 1)."""
    a = (np.asarray(Image.open(f'{OUT}/{name}.webp').convert('RGB').resize((N, N), Image.LANCZOS)) / 255.0) ** 2.2
    return a / a.mean((0, 1))


# 4 squared stone in courses (a photo): the grey stone made pale limestone, brushed clean, in lime mortar
a = scan('stone')
# (splashes of dark mortar on a few of the stones: an eye finds them again every two metres, so each is covered
# with a piece of the same course from further along, the piece that fits best at its edge)
for x, y, r in ((352, 122, 34), (425, 188, 30), (453, 230, 34), (346, 84, 22), (290, 459, 14), (183, 341, 40), (238, 334, 30), (412, 312, 24), (272, 250, 22), (460, 392, 34)):
    d = np.hypot((X * N - x + N / 2) % N - N / 2, ((Y * N - y + N / 2) % N - N / 2) * 1.5)
    rim, hole = np.abs(d - r) < 4, d < r
    fits = lambda s: np.abs(np.roll(a, s, 1) - a)[rim].mean() + 2 * np.clip(0.75 - np.roll(a, s, 1)[hole], 0, None).mean()
    take = smooth(r + 4, r - 4, d)[..., None]
    a = a * (1 - take) + np.roll(a, min(range(60, N - 60, 3), key=fits), 1) * take
grey = np.maximum(a.mean(2), 0.02)
mortar = smooth(0.12, 0.42, soft((a[..., 0] - a[..., 2]) / grey, 2.2) + 0.05 * noise(60, seed=55)) * smooth(1.25, 0.95, grey)
even = grey / soft(grey, 40)
face = 0.60 * np.clip(even, 0.42, 1.5) ** 0.5 * (1 + 0.10 * noise(5, 9, seed=52) + 0.05 * fbm(4, 4, 0.6, 54))
c = np.stack([face, face * 0.925, face * (0.79 + 0.05 * noise(4, 8, seed=53))], 2)
lime = paint(0.47 * np.clip(even, 0.4, 1.4) ** 0.7 * (1 + 0.10 * noise(90, seed=56) + 0.08 * noise(200, seed=57))) * np.array([1, 0.90, 0.74])
L[4] = (mix(c, lime, mortar), np.clip(0.36 + (1 - mortar) * 0.26 + 0.30 * (np.clip(even, 0.2, 1.6) - 1), 0, 1))

def courses(rows, joint, seed, wobble=0.004, least=0.55):
    """Blocks in rows: which block each spot is in, and how far it is from a joint (0 to 1 is `joint` wide)."""
    r = np.random.default_rng(seed)
    e1 = wobble * noise(5, seed=seed + 1) + wobble * 0.22 * noise(22, seed=seed + 2)
    e2 = wobble * noise(5, seed=seed + 3) + wobble * 0.22 * noise(22, seed=seed + 4)
    xx, yy = (X + e1) % 1, (Y + e2) % 1
    edges = np.concatenate([[0], np.cumsum(rows) / np.sum(rows)])
    dist = np.full((N, N), 9.0)
    ident = np.zeros((N, N), int)
    k = 0
    for j in range(len(rows)):
        y0, y1 = edges[j], edges[j + 1]
        h = y1 - y0
        cuts = [0.0]
        while cuts[-1] < 1 - h * least * 1.6:
            cuts.append(cuts[-1] + h * r.uniform(least * 1.9, 2.4))
        cuts = np.array(cuts[:-1]) if 1 - cuts[-1] < h * least else np.array(cuts)
        cuts = cuts / 1.0
        cuts = np.append(cuts[cuts < 1], 1.0)
        off = r.uniform(0, 1)
        inrow = (yy >= y0) & (yy < y1)
        x1 = (xx + off) % 1
        for a, b in zip(cuts[:-1], cuts[1:]):
            inside = inrow & (x1 >= a) & (x1 < b)
            d = np.minimum(np.minimum(x1 - a, b - x1), np.minimum(yy - y0, y1 - yy))
            # softly rounded corners
            dist[inside] = d[inside]
            ident[inside] = k
            k += 1
    return ident, dist / joint, k


# 5 flagstones worn by feet: big slabs, hollowed and rounded at the edges, sand in the joints
ident, d, k = courses([1.15, 0.95, 1.2, 0.9], 0.0026, 60, 0.0018, 0.6)
r = np.random.default_rng(61)
tone, hue = r.normal(0, 0.045, k)[ident], r.normal(0, 0.02, k)[ident]
stone = smooth(0.4, 2.2, d)
rough = photo('concrete') - 1
pits = smooth(0.9, 1.5, noise(70, spread=0.6, seed=67)) * smooth(-0.3, 0.8, noise(4, seed=68))
hollow = np.clip(d / 26, 0, 1) ** 0.6
body = 0.45 + tone + 0.045 * fbm(4, 6, 0.6, 62) + 0.16 * np.clip(rough, -0.5, 0.5) + 0.07 * hollow - 0.12 * pits
c = np.stack([body * (1 + hue), body * 0.935, body * (0.82 - hue)], 2)
L[5] = (mix(paint(0.27 + 0.03 * noise(70, seed=65)) * np.array([1, 0.92, 0.78]), c, stone), np.clip(0.34 + stone * (0.22 + 0.10 * fbm(5, 5, 0.6, 66) + 0.5 * np.clip(rough, -0.4, 0.4)) + 0.06 * smooth(1, 14, d) - 0.2 * pits, 0, 1))


def tiles(n, joint, seed, uneven=0.03):
    """n by n square tiles: x, y inside each (-0.5 to 0.5), how near a joint, and a random number for each."""
    tx, ty = np.floor(X * n).astype(int), np.floor(Y * n).astype(int)
    x, y = X * n - tx - 0.5, Y * n - ty - 0.5
    edge = 0.5 - np.maximum(np.abs(x), np.abs(y))
    r = np.random.default_rng(seed).normal(0, uneven, (n, n))
    return x, y, smooth(joint * 0.5, joint, edge), r[ty, tx], tx, ty


# 6 cement tiles, 20 cm: a star and a leaf cross, in pigments that have faded with washing
x, y, on, luck, tx, ty = tiles(4, 0.012, 70, 0.02)
CREAM, INK, RUST, SAGE = rgb(0xDCD0B8), rgb(0x4A5560), rgb(0xA5654E), rgb(0x8E9C8C)
soft = 1.4 / (N / 4)
on_if = lambda f: smooth(soft, -soft, f)
c = np.ones((N, N, 3)) * CREAM
ax, ay = np.abs(x), np.abs(y)
rr, th = np.hypot(x, y), np.arctan2(y, x)
corner = np.hypot(0.5 - ax, 0.5 - ay)
c = mix(c, np.ones(3) * SAGE, on_if(np.abs(corner - 0.30) - 0.028))
star = 0.255 + 0.085 * np.cos(8 * th)
c = mix(c, np.ones(3) * INK, on_if(rr - star))
c = mix(c, np.ones(3) * CREAM, on_if(rr - star * 0.70))
c = mix(c, np.ones(3) * RUST, on_if(rr - star * 0.52))
c = mix(c, np.ones(3) * CREAM, on_if(rr - 0.035))
petal = np.abs(np.arctan2(0.5 - ay, 0.5 - ax) - np.pi / 4)
c = mix(c, np.ones(3) * RUST, on_if(np.maximum(corner - 0.235, petal * corner - 0.05)))
c = mix(c, np.ones(3) * INK, on_if(corner - 0.07))
wear = 0.10 * smooth(-0.2, 1.0, fbm(4, 6, 0.65, 71)) + 0.03 * noise(120, seed=72)
c = mix(c, np.ones(3) * CREAM * 0.98, np.clip(wear * 2.2, 0, 0.5)) * (1 + luck + 0.03 * fbm(3, 5, 0.6, 73))[..., None]
L[6] = (mix(np.ones(3) * rgb(0x8F8473), c, on), 0.2 + 0.62 * on + 0.02 * noise(60, seed=74))

# 7 white marble squares, 60 cm, with thin black strips between (your photo)
x, y, on, luck, tx, ty = tiles(2, 0.004, 80, 0.018)
strip = smooth(0.4885 - soft * .5, 0.4885 + soft * .5, np.maximum(np.abs(x), np.abs(y)))
shift = (tx * 0.37 + ty * 0.61)
v1 = np.abs(fbm(2.2, 6, 0.6, 81) + 0.25 * np.sin(2 * np.pi * (X + Y)))
v2 = np.abs(fbm(3.5, 6, 0.6, 82))
vein = 0.65 * smooth(0.09, 0.0, v1) + 0.4 * smooth(0.05, 0.0, v2)
white = paint(0.86 + luck + 0.02 * fbm(3, 4, 0.5, 83)) * np.array([1, 0.985, 0.955]) * (1 - 0.22 * vein)[..., None]
black = paint(0.045 + 0.05 * smooth(0.05, 0, np.abs(fbm(8, 4, 0.6, 84))))
L[7] = (mix(rgb(0x6A6358) * np.ones(3), mix(white, black, strip), on), 0.3 + 0.5 * on)

# 8 terrazzo, 30 cm tiles: chips of white, ochre, grey and rust in a pale cement
x, y, on, luck, tx, ty = tiles(4, 0.008, 90, 0.015)
c = paint(0.62 + luck + 0.02 * noise(90, seed=91)) * np.array([1, 0.965, 0.90])
im = Image.new('L', (N * 3, N * 3), 0)
draw = ImageDraw.Draw(im)
r = np.random.default_rng(92)
CHIPS = [rgb(h) for h in (0xEFE9DC, 0xD6C7A8, 0xA39E96, 0xB08A74, 0x77726D, 0xE6DBC7)]
for q in range(15000):
    s = r.gamma(2.2, 0.55) + 0.7
    cx, cy = r.uniform(0, N * 3, 2)
    a0 = r.uniform(0, 7)
    pts = [(s * r.uniform(0.7, 1.35) * 1.0 * np.cos(a0 + a), s * r.uniform(0.6, 1.2) * np.sin(a0 + a)) for a in np.linspace(0, 2 * np.pi, r.integers(4, 7), endpoint=False)]
    for ox in (-N * 3, 0, N * 3):
        for oy in (-N * 3, 0, N * 3):
            if -30 < cx + ox < N * 3 + 30 and -30 < cy + oy < N * 3 + 30:
                draw.polygon([(cx + ox + p * 3, cy + oy + w * 3) for p, w in pts], fill=1 + int(r.choice(6, p=[0.3, 0.22, 0.17, 0.09, 0.07, 0.15])))
marks = np.asarray(im)
chip = np.zeros((N * 3, N * 3, 4))
for i, h in enumerate(CHIPS):
    chip[marks == i + 1] = [*h, 1]
chip = chip.reshape(N, 3, N, 3, 4).mean((1, 3))
c = c * (1 - chip[..., 3:]) + chip[..., :3]
L[8] = (mix(rgb(0x6F685C) * np.ones(3), c, on), 0.25 + 0.6 * on)

# 9 glazed wall tiles, 10 cm: pillowed edges, each fired a little differently
x, y, on, luck, tx, ty = tiles(8, 0.022, 100, 0.035)
pillow = smooth(0.0, 0.10, 0.5 - np.maximum(np.abs(x), np.abs(y)))
c = paint(0.88 + luck + 0.015 * fbm(5, 4, 0.5, 101)) * np.array([1, 0.99, 0.965])
L[9] = (mix(rgb(0xA39A8A) * np.ones(3), c, on), 0.15 + 0.55 * pillow * on + 0.12 * on + 0.03 * noise(14, seed=102))

# 10 linen: over and under, slubs
warp, weft = np.sin(2 * np.pi * X * 96), np.sin(2 * np.pi * Y * 96)
over = np.sign(np.sin(np.pi * X * 96) * np.sin(np.pi * Y * 96))
slub = 0.6 * noise(3, 140, seed=111) + 0.6 * noise(140, 3, seed=112)
g = 0.80 + 0.045 * np.where(over > 0, np.abs(warp), np.abs(weft)) + 0.06 * slub + 0.03 * fbm(3, 4, 0.5, 113)
L[10] = (paint(g) * np.array([1, 0.99, 0.97]), 0.5 + 0.2 * np.where(over > 0, np.abs(warp), np.abs(weft)) + 0.15 * slub)

# 11 smooth: enamel and metal, only the faintest unevenness
L[11] = (paint(0.93 + 0.012 * fbm(3, 5, 0.6, 121)), 0.5 + 0.03 * fbm(4, 3, 0.5, 122))
# (the printed pages after these are drawn one by one: see prints/)

if __name__ == '__main__':
    code = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055)
    # (each layer goes on for EDGE rows beyond its top and bottom, so what a picture file smears between neighbours is cut off when it is read)
    strip = lambda one: np.concatenate([np.concatenate([a[-EDGE:], a, a[:EDGE]]) for a in map(one, range(len(L)))])
    colour = strip(lambda k: code(np.clip(L[k][0], 0, 1)))
    bump = strip(lambda k: np.clip(L[k][1], 0, 1))
    Image.fromarray((colour * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/rooms.webp', quality=84, method=6)
    Image.fromarray((bump * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/rooms-bump.webp', quality=80, method=6)
    print('mean colour of each layer (linear):')
    for k in range(len(L)):
        print(k, np.round(np.clip(L[k][0], 0, 1).mean((0, 1)), 3).tolist())
