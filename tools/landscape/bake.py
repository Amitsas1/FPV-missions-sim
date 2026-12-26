"""Bakes the landscape round the village (python3 bake.py <data folder> <out folder>).

Needs numpy, scipy, numba and opencv. `export.mjs` writes the data folder. Makes
  land-colour.webp   colour of the whole land, seen from above
  land-shape.webp    slope east, slope south, and how open to the light (sun shadow x sky)
  land-height.png    heights for the distant mesh, 16 bits split over red and green
All three are square maps of 24 km, warped so the middle gets most of the pixels (see warp()).
"""
import json, sys
import numpy as np, cv2
from numba import njit, prange
from scipy.ndimage import gaussian_filter, map_coordinates

DATA, OUT = sys.argv[1], sys.argv[2]
QUICK = len(sys.argv) > 3
HALF, S = 12000.0, 900.0
A = np.arcsinh(HALF / S)
SEA = -380.0
SUN = np.array([-0.78, 0.0, 0.62]); SUN /= np.hypot(SUN[0], SUN[2])
el = np.radians(47.86); SUN = np.array([SUN[0] * np.cos(el), np.sin(el), SUN[2] * np.cos(el)])
rng = np.random.default_rng(5)

def warp(t):            # -1..1 across the picture -> metres
    return S * np.sinh(t * A)

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def lin(h):
    c = np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)

@njit(parallel=True, fastmath=True)
def _noise(x, y, seed):
    out = np.empty(x.size, np.float32)
    for k in prange(x.size):
        a, b = x[k], y[k]
        i, j = int(np.floor(a)), int(np.floor(b))
        fx, fy = a - i, b - j
        def g(ii, jj, dx, dy):
            h = (ii * 374761393 + jj * 668265263 + seed * 974634777) & 0xFFFFFFFF
            h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
            t = ((h ^ (h >> 16)) & 0xFFFF) / 65536.0 * 6.2831853
            return np.cos(t) * dx + np.sin(t) * dy
        u = fx * fx * fx * (fx * (fx * 6 - 15) + 10); v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
        p = g(i, j, fx, fy) * (1 - u) + g(i + 1, j, fx - 1, fy) * u
        q = g(i, j + 1, fx, fy - 1) * (1 - u) + g(i + 1, j + 1, fx - 1, fy - 1) * u
        out[k] = (p * (1 - v) + q * v) * 1.5
    return out

def noise(x, z, size, seed, octaves=1, ridged=False):
    x, z = np.broadcast_arrays(x, z)
    s = np.zeros(x.shape, np.float32); amp, tot = 1.0, 0.0
    for o in range(octaves):
        n = _noise((x / size * 2**o + 31.7 * o).ravel().astype(np.float64), (z / size * 2**o - 17.3 * o).ravel().astype(np.float64), seed + o).reshape(x.shape)
        s += amp * ((1 - 2 * np.abs(n)) if ridged else n); tot += amp; amp *= 0.5
    return s / tot

# ------------------------------------------------------------------ the shape of the land
M = 2048; CELL = 2 * HALF / M
ax = -HALF + (np.arange(M) + 0.5) * CELL
X, Z = np.meshgrid(ax, ax); R = np.hypot(X, Z)
base = np.fromfile(f'{DATA}/shape.bin', np.float32).reshape(1024, 1024)
base = cv2.resize(base, (M, M), interpolation=cv2.INTER_CUBIC)

wx = X + 420 * noise(X, Z, 2600, 11, 3); wz = Z + 420 * noise(X, Z, 2600, 21, 3)
# the big mountain: one long, broad back like Mount Lebanon, with spurs running down towards the village
crest_z = -6100 + 650 * noise(X, X * 0 + 3.3, 5200, 3, 2)
p = smooth(0, 1, (-(wz * 0.6 + Z * 0.4) - 1900) / (-crest_z - 1900))
top = 1650 * (0.80 + 0.20 * np.exp(-((X + 900) / 3300) ** 2)) + 130 * noise(X, X * 0 + 9.1, 2100, 5, 3)
spur = noise(wx, wz * 0.30, 1050, 40, 4, ridged=True)
mountain = top * (0.30 * p + 0.70 * p ** 1.55) + 300 * (spur - 0.25) * (p * (1 - p) * 4) ** 0.8
mountain -= 120 * smooth(-crest_z + 300, -crest_z + 5000, -Z)
# foothills, higher to the east and west; the valley opens south to the coast
side = smooth(1500, 9000, np.abs(X + 0.12 * Z))
hills = (70 + 430 * side) * (0.35 + noise(wx, wz, 1900, 60, 5, ridged=True)) * smooth(1000, 3200, R)
hills *= 1 - 0.75 * smooth(2500, 7500, Z)
slope = np.where(Z < 0, 165 * np.tanh(-Z / 1500), -np.clip(Z, 0, None) * 0.095 + 30 * smooth(0, 3000, Z))
far = slope + hills + mountain * (1 - 0.35 * smooth(6000, 11000, np.abs(X)))
# the coast, about 5 km down the valley
coast = 5200 + 700 * noise(X, X * 0 + 1.7, 3800, 70, 3) + 900 * smooth(3000, 9000, np.abs(X))
shore = smooth(-1500, 900, Z - coast)
far = far * (1 - shore) + (SEA - 60) * shore
H = base + (far - base) * smooth(1050, 1900, R)

@njit(fastmath=True)
def droplets(h, n, seed, x0, y0, x1, y1):
    """Rain running downhill, cutting gullies and leaving silt on the flats."""
    np.random.seed(seed); W = h.shape[0]; wet = np.zeros_like(h)
    for _ in range(n):
        x = x0 + np.random.random() * (x1 - x0); y = y0 + np.random.random() * (y1 - y0)
        dx = dy = 0.0; v = 1.0; water = 1.0; sed = 0.0
        for _ in range(70):
            i, j = int(x), int(y)
            if i < 2 or j < 2 or i > W - 4 or j > W - 4: break
            fx, fy = x - i, y - j
            a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
            gx = (b - a) * (1 - fy) + (d - c) * fy; gy = (c - a) * (1 - fx) + (d - b) * fx
            y0h = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy
            dx = dx * 0.25 - gx * 0.75; dy = dy * 0.25 - gy * 0.75
            l = (dx * dx + dy * dy) ** 0.5
            if l < 1e-6: break
            dx /= l; dy /= l; x += dx; y += dy
            i2, j2 = int(x), int(y)
            if i2 < 2 or j2 < 2 or i2 > W - 4 or j2 > W - 4: break
            fx2, fy2 = x - i2, y - j2
            hn = h[j2, i2] * (1 - fx2) * (1 - fy2) + h[j2, i2 + 1] * fx2 * (1 - fy2) + h[j2 + 1, i2] * (1 - fx2) * fy2 + h[j2 + 1, i2 + 1] * fx2 * fy2
            dh = hn - y0h
            cap = max(-dh, 0.05) * v * water * 5.0
            if sed > cap or dh > 0:
                dep = min(dh, sed) if dh > 0 else (sed - cap) * 0.25
                sed -= dep
                h[j, i] += dep * (1 - fx) * (1 - fy); h[j, i + 1] += dep * fx * (1 - fy); h[j + 1, i] += dep * (1 - fx) * fy; h[j + 1, i + 1] += dep * fx * fy
            else:
                e = min((cap - sed) * 0.18, -dh * 0.6); sed += e
                for q in range(-1, 3):
                    for r in range(-1, 3):
                        w = max(0.0, 2.0 - ((r - fx) ** 2 + (q - fy) ** 2) ** 0.5) / 12.2
                        h[j + q, i + r] -= e * w
            v = min(6.0, (v * v + max(0.0, -dh) * 0.6) ** 0.5); water *= 0.985
            wet[j, i] += water
    return wet

keep = smooth(1050, 1700, R)          # never touch what you can fly into
rock = noise(wx, wz, 420, 80, 4)
H1 = (H + 26 * rock * smooth(250, 900, H) ).astype(np.float64)
wet = droplets(H1, 250_000 if QUICK else 2_600_000, 7, 0, 0, M - 1, M - 1)
# limestone comes in beds: hard bands stand out as ledges
def tame(h, was, most):   # no gully deeper than `most`, and none of the pits that feed themselves
    return was + most * np.tanh((h - was) / most)
H1 = tame(H1, H + 26 * rock * smooth(250, 900, H), 120)
def beds(h, amt):
    y = h + 0.035 * X + 34 * noise(X, Z, 1500, 90, 2)
    # beds of different thickness: bend the height scale before cutting it into steps
    y = y + 34 * np.sin(y / 47.0) + 21 * np.sin(y / 23.7 + 1.3) + 30 * noise(X, Z, 700, 92, 2)
    s = y / 95.0; f = s - np.floor(s)
    return h + amt * 95 * (smooth(0.22, 0.74, f) - f)
H1 = beds(H1, 0.30 * smooth(350, 900, H1) * (0.55 + 0.45 * np.clip(noise(X, Z, 1300, 95, 2) * 2 + 0.3, 0, 1)))
was = H1.copy()
wet += droplets(H1, 60_000 if QUICK else 700_000, 8, 0, 0, M - 1, M - 1)
H1 = tame(H1, was, 45)
H = H + (H1 - H) * keep
wet = gaussian_filter(np.log1p(wet), 0.8) * keep

# ------------------------------------------------------------------ onto the warped map
N = 1536 if QUICK else 3072
tt = (np.arange(N) + 0.5) / N * 2 - 1
gx = warp(tt); PX, PZ = np.meshgrid(gx, gx); PR = np.hypot(PX, PZ)
def pick(a, order=1):
    return map_coordinates(a, [(PZ + HALF) / CELL - 0.5, (PX + HALF) / CELL - 0.5], order=order, mode='nearest').astype(np.float32)
near = gaussian_filter(np.fromfile(f'{DATA}/near.bin', np.float32).reshape(1101, 1101), 0.8)
dust = np.fromfile(f'{DATA}/dust.bin', np.float32).reshape(1101, 1101)
def pick_near(a):
    return map_coordinates(a, [(PZ + 1100) / 2, (PX + 1100) / 2], order=1, mode='nearest').astype(np.float32)
inside = 1 - smooth(960, 1080, np.maximum(abs(PX), abs(PZ)))
h = pick(H.astype(np.float32), 3)
# finer relief than the 12 m grid holds, on the steep and rocky parts
mt = smooth(300, 800, h)
h += (1 - inside) * (3.0 * mt + 0.8) * noise(PX, PZ, 60, 101, 3)
h = h * (1 - inside) + pick_near(near) * inside
mpp = np.gradient(gx)                   # metres per pixel
sx = np.gradient(h, axis=1) / mpp[None, :]; sz = np.gradient(h, axis=0) / mpp[:, None]
steep = np.hypot(sx, sz); ny = 1 / np.sqrt(1 + steep**2)

def blurm(a, metres):                   # blur by metres on the uniform grid
    return pick(gaussian_filter(a, metres / CELL))
relief = pick(H.astype(np.float32)) - blurm(H.astype(np.float32), 90)
relief2 = pick(H.astype(np.float32)) - blurm(H.astype(np.float32), 260)
wetp = pick(wet.astype(np.float32)); wetp /= np.percentile(wetp[PR > 1500], 98)

# ------------------------------------------------------------------ colour
def mixin(c, col, a):
    c += (col - c) * np.clip(a, 0, 1)[..., None]
n70 = noise(PX, PZ, 70, 120, 3); n260 = noise(PX, PZ, 260, 124, 3); n900 = noise(PX, PZ, 900, 128, 3)
n14 = noise(PX, PZ, 14, 132, 2); n5 = noise(PX, PZ, 6, 134, 1)
C = np.empty((N, N, 3), np.float32)
# spring grass drying out: green in the hollows, straw on the crests and south slopes
C[:] = lin(0x6c7c3c)
mixin(C, lin(0x4f6a2a), smooth(-0.05, 0.45, n260 + 0.25 * n70))
mixin(C, lin(0x9c9458), smooth(0.05, 0.6, -n260 * 0.9 + n70 * 0.5) * 0.7)
mixin(C, lin(0x8d6c4a), smooth(0.28, 0.6, n70 + 0.3 * n14) * 0.55)   # bare reddish earth
C *= (1 + 0.22 * n14 + 0.16 * n5)[..., None]
# farmed plots: each its own crop, ploughed earth or fallow, between hedges
def cells(px, pz, size, seed):
    qx = px + 0.3 * size * noise(px, pz, size * 1.7, seed); qz = pz + 0.3 * size * noise(px, pz, size * 1.7, seed + 1)
    gx_, gz_ = np.floor(qx / size), np.floor(qz / (size * 0.62) + 0.5 * (np.floor(qx / size) % 2))
    fx = qx / size - gx_; fz = qz / (size * 0.62) + 0.5 * (gx_ % 2) - gz_
    hsh = np.sin(gx_ * 127.1 + gz_ * 311.7 + seed) * 43758.5453; hsh -= np.floor(hsh)
    edge = np.minimum(np.minimum(fx, 1 - fx) * size, np.minimum(fz, 1 - fz) * size * 0.62)
    return hsh, edge
hs, edge = cells(PX, PZ, 74, 150)
farm = smooth(0.02, 0.22, noise(PX, PZ, 780, 154, 2) + 0.18 - 0.5 * smooth(2600, 5200, PR)) * (1 - smooth(0.22, 0.4, steep * (1 - inside))) * (1 - smooth(330, 520, h)) * smooth(140, 320, PR)
farm *= (h > SEA + 6)
crops = np.stack([lin(c) for c in (0x5f7a36, 0x788444, 0xa98f5a, 0x8a5f41, 0x6b7a3e, 0xb3a06c, 0x4e6a30, 0x94704e)])
ci = np.minimum((hs * 8).astype(int), 7)
C += (crops[ci] * (0.9 + 0.25 * n14)[..., None] - C) * (farm * 0.72 * smooth(0, 3, edge))[..., None]
rows = 0.5 + 0.5 * np.sin((PX * np.cos(hs * 3.1) + PZ * np.sin(hs * 3.1)) * 2 * np.pi / 7.5)
C *= (1 - 0.10 * rows * farm * (ci % 2) * (mpp[None, :] < 3) * (mpp[:, None] < 3))[..., None]
# rough grazing round the village: patches of straw and dry weeds in the green, not a lawn
mixin(C, lin(0x8f8656), inside * 0.42 * smooth(-0.25, 0.45, 0.9 * n14 + 0.6 * n70 + 0.4 * n5))
# garrigue and oak scrub: dark, clumpy, thick in the gullies and on the north sides
north = np.clip(sz * 2.0, -0.4, 0.5)
forest = 0.95 * n260 + 0.55 * n900 + 0.35 * n70 + 0.35 * wetp + 0.35 * north + 0.42 * smooth(0.18, 0.6, steep) + 0.10
forest -= 0.9 * smooth(700, 1050, h + 160 * n260) + 0.5 * farm + 0.34 * inside * smooth(1.2, 0, PR / 480)
fz = smooth(0.10, 0.36, forest + 0.26 * n14 + 0.08 * n5)
hedge = farm * smooth(4.0, 1.2, edge) * (hs > 0.35) * smooth(-0.15, 0.1, n70) * (1 - inside)   # (near the village a painted hedge is only a blur)
fz = np.maximum(fz, hedge * 0.9)
crownsz = noise(PX, PZ, 9, 160, 2)
tone = (0.80 + 0.55 * crownsz + 0.30 * n70)
wood = lin(0x3a4a27)[None, None] * tone[..., None]
wood = wood + (lin(0x515a30) - wood) * (np.clip(n900 + 0.35, 0, 1) * 0.5)[..., None]
C += (wood - C) * (fz * 0.93)[..., None]
# limestone: outcrops, the terrace walls, then the bare heights
grey = lin(0xa79f8f)[None, None] * (0.92 + 0.30 * noise(PX, PZ, 33, 170, 4) + 0.10 * n5)[..., None]
grey = grey + (lin(0x8d7c66) - grey) * (np.clip(noise(PX, PZ, 210, 174, 2) + 0.15, 0, 1) * 0.6)[..., None]
band = noise((h + 0.035 * PX) * 1.0, PX * 0.02, 17, 178, 3)
grey *= (1 + 0.28 * band * mt)[..., None]
rockA = smooth(0.62, 1.0, steep + 0.25 * n70) * (1 - 0.75 * inside)
rockA = np.maximum(rockA, smooth(0.30, 0.55, n70 * 0.7 + n14 * 0.6 + 0.12) * 0.55 * (1 - farm) * (1 - fz) * (1 - 0.6 * inside))
rockA = np.maximum(rockA, smooth(640, 980, h + 190 * n260 + 60 * n70))
C += (grey - C) * rockA[..., None]
# the village's own terrace walls: limestone faces with grass on their edges
wallA = np.clip(pick_near(np.fromfile(f'{DATA}/wall.bin', np.float32).reshape(1101, 1101)) * 1.5 * (0.85 + 0.5 * n14), 0, 1) * inside
C += (lin(0xa59a86) * (0.72 + 0.35 * n5 + 0.2 * n14)[..., None] - C) * (wallA * 0.85)[..., None]
# alpine turf hangs on in the hollows between rock and snow
turf = smooth(0.0, 0.5, wetp - 0.15 + 0.4 * n70) * smooth(600, 800, h) * (1 - smooth(1000, 1250, h)) * (1 - smooth(0.7, 1.0, steep))
mixin(C, lin(0x7c7a4c), turf * 0.7)
# old farm terraces far beyond the village: thin walls along the contours, their shadow below
ter = (1 - inside) * smooth(0.06, 0.14, steep) * (1 - smooth(0.5, 0.75, steep)) * (1 - smooth(420, 620, h)) * smooth(-0.1, 0.25, noise(PX, PZ, 640, 180, 2) + 0.1) * (1 - fz)
k = (h + 1.2 * n14) / 5.5; f = k - np.floor(k); wpx = np.clip(steep * np.maximum(mpp[None, :], mpp[:, None]) / 5.5, 0.05, 0.5)
wall = np.exp(-((f - 0.5) / (0.10 + 0.35 * wpx)) ** 2) * (1 - smooth(0.22, 0.5, wpx))
C *= (1 - 0.42 * ter * wall)[..., None]
# snow on top: smooth fields, broken by ledges and blown-clear ribs, longest in the gullies
line = 1010 + 170 * n900 + 90 * n260 - 170 * np.clip(wetp, 0, 1.2) - 60 * np.clip(sz, -1, 1) + 1.6 * np.clip(relief, -40, 60)
# (wind and small slides draw it out into streaks down the slope)
streak = noise(PX, PZ * 0.16, 26, 190, 3)
snow = smooth(0, 190, h - line + 55 * n70 + 130 * streak) * (1 - 0.9 * smooth(0.86, 1.30, steep + 0.16 * band + 0.15 * n70))
snowc = lin(0xeef1f5)[None, None] * (0.97 + 0.05 * n70)[..., None]
C += (snowc - C) * (snow * 0.96)[..., None]
# lying snow fills the small hollows: light it as a smoother surface than the rock under it
soft = blurm(H.astype(np.float32), 26)
fill = snow * 0.85 * (1 - 0.7 * smooth(0.75, 1.1, steep))
sx += (np.gradient(soft, axis=1) / mpp[None, :] - sx) * fill; sz += (np.gradient(soft, axis=0) / mpp[:, None] - sz) * fill
ny = 1 / np.sqrt(1 + sx**2 + sz**2)
# bare trodden earth and road edges round the village
d = pick_near(dust) * inside
mixin(C, lin(0x9a8262), d * 0.62)

# far roads and villages (tiny pale houses with orange roofs), painted
def paint(points, width, col, a):
    px = (np.arcsinh(np.asarray(points) / S) / A + 1) / 2 * N
    layer = np.zeros((N, N), np.uint8)
    cv2.polylines(layer, [np.round(px * 16).astype(np.int32)], False, 255, max(1, int(round(width))), cv2.LINE_AA, 4)
    mixin(C, col, layer.astype(np.float32) / 255 * a)
def h_at(x, z):
    i = int(np.clip((x + HALF) / CELL, 0, M - 1)); j = int(np.clip((z + HALF) / CELL, 0, M - 1)); return H[j, i]
sites = [(-2100, -900), (2300, -1300), (-1500, 1900), (1700, 1700), (-3600, 600), (3700, 300), (600, 3100), (-900, -2350), (1500, -2700), (-2700, 3000), (3300, 2700), (-5200, 1900), (5400, 1700), (0, 4500), (-1700, 4700), (2000, 4700), (-4200, 4300), (4200, 4500), (-4600, -1500), (5200, -1600)]
def road(a, b):
    pts = [np.array(a, float)]; b = np.array(b, float)
    while np.hypot(*(b - pts[-1])) > 60 and len(pts) < 400:
        g = (b - pts[-1]) / np.hypot(*(b - pts[-1])); best = None
        for ang in np.linspace(-1.3, 1.3, 19):
            q = pts[-1] + 45 * np.array([g[0] * np.cos(ang) - g[1] * np.sin(ang), g[0] * np.sin(ang) + g[1] * np.cos(ang)])
            climb = abs(h_at(*q) - h_at(*pts[-1])) / 45
            cost = np.hypot(*(b - q)) / 45 + 14 * max(0, climb - 0.05)
            if best is None or cost < best[0]: best = (cost, q)
        pts.append(best[1])
    pts.append(b); return np.array(pts)
village = json.load(open(f'{DATA}/village.json'))
for r in village['roads']:
    e = r['p'][-1]
    if np.hypot(*e) > 700:
        t = min(sites, key=lambda q: np.hypot(q[0] - e[0], q[1] - e[1])); paint(road(e, t), 2, lin(0x9d9486), 0.75)
for i, s in enumerate(sites):
    for t in sorted(sites, key=lambda q: np.hypot(q[0] - s[0], q[1] - s[1]))[1:3]: paint(road(s, t), 1, lin(0xa39a8a), 0.65)
for (vx, vz) in sites:
    n = rng.integers(55, 150); spread = rng.uniform(130, 260)
    for _ in range(n):
        x, z = vx + rng.normal() * spread * 1.5, vz + rng.normal() * spread * 0.8
        px, pz = (np.arcsinh(np.array([x, z]) / S) / A + 1) / 2 * N; i, j = int(px), int(pz)
        if not (4 < i < N - 5 and 4 < j < N - 5) or h_at(x, z) < SEA + 4: continue
        m = mpp[i], mpp[j]; w = max(1, int(round(rng.uniform(9, 17) / m[0]))); dd = max(1, int(round(rng.uniform(9, 15) / m[1])))
        roof = lin(0xa9583a) if rng.random() < 0.4 else lin(0xd9d3c6) * rng.uniform(0.75, 1.05)
        C[j:j + dd, i:i + w] = roof; C[j + dd:j + dd + 1, i:i + w] = lin(0xcfc6b4) * rng.uniform(0.6, 1.0)
        C[max(0, j - 1):j, i:i + w + 1] *= 0.55
# the sea is drawn as its own surface; a pale beach at its edge
mixin(C, lin(0xc9b78f), smooth(SEA + 9, SEA + 2, h) * (PR > 2000))

# ------------------------------------------------------------------ light: sky visibility and the sun's shadows
Hf = H.astype(np.float32); shade = np.ones((M, M), np.float32)
hs2 = np.hypot(SUN[0], SUN[2])
for st in range(1, 160):
    dist = st * CELL * (1 + st * 0.012); y = Hf + dist * SUN[1] / hs2
    sh = map_coordinates(Hf, [np.clip((Z + SUN[2] / hs2 * dist + HALF) / CELL - 0.5, 0, M - 1), np.clip((X + SUN[0] / hs2 * dist + HALF) / CELL - 0.5, 0, M - 1)], order=1)
    shade = np.minimum(shade, np.clip((y - sh) / 14 + 1, 0, 1))
    if QUICK and st > 50: break
ao = np.clip(1 + relief / 130, 0.45, 1.1) * np.clip(1 + relief2 / 520, 0.6, 1.1)
ao = np.clip(ao, 0.4, 1) * (1 - 0.30 * fz * (1 - 0.6 * inside))
open_ = np.clip(pick(shade), 0, 1)
light = np.clip(open_ * np.sqrt(ao), 0, 1)
# near the village: the shadows of the trees and houses on the ground (for where the game's own shadows don't reach)
cast = np.zeros((2048, 2048), np.uint8)                      # 1 m squares
def to_px(x, z): return int(round((x + 1024) * 16)), int(round((z + 1024) * 16))
TREE = {'olive': (2.7, 2.5, 1.6), 'cypress': (5.6, 1.0, 5.0), 'pine': (8.0, 4.2, 1.7), 'oak': (4.8, 3.3, 2.8), 'bush': (0.75, 1.1, 0.85)}
sd = -np.array([SUN[0], SUN[2]]) / SUN[1]                    # shadow drift per metre of height
ang = np.degrees(np.arctan2(sd[1], sd[0]))
for kind, x, z, sc in village['trees']:
    cy, rx, ry = (v * sc for v in TREE[kind]); c = np.array([x, z]) + sd * cy
    cv2.ellipse(cast, to_px(*c), (int(np.hypot(rx, ry * np.hypot(*sd)) * 16), int(rx * 16)), ang, 0, 360, 225, -1, cv2.LINE_AA, 4)
for b in village['buildings']:
    if not b['place']: continue
    yaw = b['place']['yaw']; cs, sn = np.cos(yaw), np.sin(yaw)
    pts = [np.array([b['place']['x'] + px * cs + pz * sn, b['place']['z'] - px * sn + pz * cs]) for px, pz in ((b['x0'], b['z0']), (b['x1'], b['z0']), (b['x1'], b['z1']), (b['x0'], b['z1']))]
    pts = np.array(pts + [q + sd * 3.1 * b['floors'] for q in pts], np.float32)
    cv2.fillPoly(cast, [np.round((cv2.convexHull(pts)[:, 0] + 1024) * 16).astype(np.int32)], 255, cv2.LINE_AA, 4)
cast = cv2.GaussianBlur(cast.astype(np.float32) / 255, (0, 0), 0.9)
cast = map_coordinates(cast, [np.clip(PZ + 1023.5, 0, 2047), np.clip(PX + 1023.5, 0, 2047)], order=1)
light = light * (1 - inside) + (1 - cast) * inside

srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
def save(name, rgb, q):
    a = (np.clip(rgb, 0, 1) * 255 + rng.random(rgb.shape) * 0.9 - 0.45).round().clip(0, 255).astype(np.uint8)
    cv2.imwrite(f'{OUT}/{name}', a[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, q]); return a
col = save('land-colour.webp', srgb(np.clip(C, 0, 1)), 84)
nx, nz = -sx * ny, -sz * ny                 # the surface's lean east and south
shp = np.stack([nx * 0.5 + 0.5, nz * 0.5 + 0.5, light], -1)
save('land-shape.webp', cv2.resize(shp.astype(np.float32), (N * 2 // 3, N * 2 // 3), interpolation=cv2.INTER_AREA), 88)
cv2.imwrite(f'{OUT}/land-colour-low.webp', cv2.resize(col, (1536, 1536), interpolation=cv2.INTER_AREA)[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 82])
cv2.imwrite(f'{OUT}/land-shape-low.webp', (cv2.resize(shp.astype(np.float32), (1024, 1024), interpolation=cv2.INTER_AREA)[..., ::-1] * 255).clip(0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 86])
# heights for the distant mesh: 513 x 513 on the warped map, 0.1 m steps from -600 m
G = 513; t = np.linspace(-1, 1, G); q = warp(t); QX, QZ = np.meshgrid(q, q)
hm = map_coordinates(gaussian_filter(H, 0.6), [np.clip((QZ + HALF) / CELL - 0.5, 0, M - 1), np.clip((QX + HALF) / CELL - 0.5, 0, M - 1)], order=1)
v = np.round((hm + 600) * 10).clip(0, 65535).astype(np.uint16)
img = np.zeros((G, G, 3), np.uint8); img[..., 2] = v >> 8; img[..., 1] = v & 255
cv2.imwrite(f'{OUT}/land-height.png', img, [cv2.IMWRITE_PNG_COMPRESSION, 9])
print('heights', H.min(), H.max(), 'near', near.min(), near.max())
