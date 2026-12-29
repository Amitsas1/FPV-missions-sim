"""
Kfar Zeitoun: the terrain and the layout of the village, generated from a seed.

    python layout.py <out_dir> [--preview]

Writes to <out_dir>:
    heights.png          16-bit landscape heightmap, 2017 x 2017 (0.5 m apart): row = east index, column = north index,
                         the layout Unreal's landscape import reads (value = 32768 + (h - BASE_Z) * 128 for 1 m scale Z steps)
    w_<layer>.png        8-bit weightmaps for the landscape layers (same layout), summing to 255
    layout.json          houses, scattered things (trees, rocks, terrace walls), poles and wires, start spot, tour cameras
    preview.png          (with --preview, needs PIL) a shaded map with the layout drawn on it

Numpy only (Blender's Python runs it too: kit.py imports it).

Village frame: x east, y north, z up, metres; (0, 0) is the landscape's south-west corner. The landscape is centred
on Unreal's origin: Unreal X = (y - SIZE/2) * 100, Y = (x - SIZE/2) * 100, Z = z * 100.
A thing facing direction f (radians from east, counter-clockwise) whose mesh faces Unreal local +Y has yaw -f
(in degrees); layout.json stores that yaw directly.
"""

import json
import math
import os
import struct
import sys
import zlib

import numpy as np

SIZE = 1008.0  # metres along each side of the landscape
RES = 2017  # vertices along each side: 32 components of 63 quads
CELL = SIZE / (RES - 1)  # 0.5 m
BASE_Z = 650.0  # the landscape's Location.Z; it holds heights from BASE_Z - 256 to BASE_Z + 256
CENTER = (560.0, 540.0)  # the church square
STEP = 2.2  # height of one terrace
SEED = 1961
EDGE = 90.0  # outer band (m) where the landscape fades into the smooth far terrain, to meet the far mesh

LAYERS = ["grass", "scrub", "soil", "rock", "road", "gravel", "forest"]

# the building kit: footprint (w along local x, d along local y, metres), as kit.py builds them.
# Local axes: origin at the footprint's centre on the ground floor; the front faces local -y in Blender,
# which is Unreal's local +Y after import.
KIT = {
    "stone_1": dict(w=11.0, d=9.0),
    "stone_2": dict(w=12.0, d=10.0),
    "stone_3": dict(w=9.0, d=8.0),
    "stone_4": dict(w=13.0, d=11.0),
    "concrete_1": dict(w=10.0, d=9.0),
    "concrete_2": dict(w=12.0, d=10.0),
    "concrete_3": dict(w=11.0, d=11.0),
    "concrete_4": dict(w=14.0, d=9.0),
    "concrete_5": dict(w=9.0, d=8.0),
    "concrete_6": dict(w=13.0, d=12.0),
    "shop_1": dict(w=12.0, d=10.0),
    "shop_2": dict(w=16.0, d=10.0),
    "concrete_7": dict(w=11.0, d=10.0),
    "concrete_8": dict(w=10.0, d=12.0),
    "concrete_9": dict(w=13.0, d=11.0),
    "concrete_10": dict(w=9.0, d=9.0),
    # the centre's taller blocks: shops on the ground floor, flats above
    "block_1": dict(w=12.0, d=11.0),
    "block_2": dict(w=14.0, d=10.0),
    "block_3": dict(w=10.0, d=12.0),
    "church": dict(w=12.0, d=24.0),
    "mosque": dict(w=19.0, d=13.0),
}
# storeys (an open, unfinished top floor counts), for where the cables reach a house
FLOORS = {
    "stone_1": 1, "stone_2": 2, "stone_3": 1, "stone_4": 2, "concrete_1": 2, "concrete_2": 3, "concrete_3": 3,
    "concrete_4": 3, "concrete_5": 1, "concrete_6": 4, "shop_1": 2, "shop_2": 3, "concrete_7": 3, "concrete_8": 3,
    "concrete_9": 5, "concrete_10": 2, "block_1": 5, "block_2": 5, "block_3": 4, "church": 2, "mosque": 2,
}
# a farming village's cars: pickups of every kind, old saloons and hatchbacks, an old minibus
CARS = ["sedan", "hatch", "pickup", "van", "pickup_dc", "pickup_load", "pickup_canopy", "suv", "truck", "truck_tarp", "truck_cab"]
CAR_SHARE = [0.14, 0.1, 0.15, 0.06, 0.1, 0.1, 0.1, 0.1, 0.06, 0.05, 0.04]
# farmland: plots on a grid turned FARM_ANG off east, FARM_U by FARM_V metres
FARM_ANG = 0.35
FARM_U, FARM_V = 38.0, 28.0
PLOUGH, STUBBLE, GROVE, GREENHOUSE, FALLOW = range(5)
PAINTS = 10  # level.py's car colours

# houses the drone can fly into: for each kit, its furnished variants (one room style per open floor; kit.py
# and interior.py build them). The open houses are picked near the square, each kit's variants in turn.
OPEN_VARIANTS = {
    "stone_1": [("liwan",), ("rustic",), ("ruin",)],  # its diwan is in the hall houses
    "stone_3": [("rustic",), ("liwan",), ("ruin",), ("diwan",)],
    "stone_2": [("salon", "hall"), ("ruin", "ruin")],
    "stone_4": [("salon", "hall"), ("ruin", "ruin")],
    "concrete_1": [("blue", "rustic"), ("ruin", "ruin")],
    "concrete_2": [("rustic", "blue"), ("ruin",)],
    "concrete_3": [("blue", "salon")],
    "concrete_4": [("ruin", "blue")],
    "concrete_5": [("blue",), ("rustic",)],
    "concrete_6": [("rustic", "blue")],
}
OPEN_COUNT = 16  # how many houses are furnished showcases
# the ordinary houses open to fly into: plain rooms on every floor (from the ground up), mostly empty, stairs between them
PLAIN_OPEN = {
    "stone_1": ("plain",), "stone_2": ("plain", "bare"), "stone_3": ("plain",), "stone_4": ("plain", "bare"),
    "concrete_1": ("plain", "bare"), "concrete_2": ("plain", "bare", "bare"), "concrete_3": ("plain", "bare"),
    "concrete_4": ("bare", "plain", "bare"), "concrete_5": ("plain",), "concrete_6": ("plain", "bare", "plain", "bare"),
    "concrete_7": ("bare", "bare"), "concrete_8": ("plain", "bare", "bare"), "concrete_9": ("plain", "bare", "bare", "plain"),
    "concrete_10": ("plain", "bare"),
}
PLAIN_SHARE = 0.75  # of the houses that could be open, how many are
OPEN_RADIUS = 240.0  # within this distance of the square (m)


def variant_name(kit, styles):
    return f"{kit}__{'_'.join(styles)}"


def choose_open_houses(houses):
    """Marks OPEN_COUNT houses near the square as open (h["variant"], h["styles"]), every other one by distance
    so they spread through the village, each taking its kit's variant whose room styles are open least so far. Its own random stream: the rest of
    the layout stays as it was."""
    rng = np.random.default_rng(SEED + 101)
    near = [h for h in houses if h["kit"] in OPEN_VARIANTS and math.hypot(h["x"] - CENTER[0], h["y"] - CENTER[1]) < OPEN_RADIUS]
    near.sort(key=lambda h: math.hypot(h["x"] - CENTER[0], h["y"] - CENTER[1]))
    picked = near[::2][:OPEN_COUNT]
    if len(picked) < OPEN_COUNT:
        picked += [h for h in near[1::2]][:OPEN_COUNT - len(picked)]
    used = {}  # how often each room style is open already: each house takes its kit's least-used variant
    for h in picked:
        options = OPEN_VARIANTS[h["kit"]]
        # a style not open anywhere yet comes first, then the least-used ones
        score = [sum(used.get(st, 0) for st in set(o)) / len(set(o)) - 3.0 * sum(st not in used for st in set(o)) + rng.uniform(0, 0.1)
                 for o in options]
        styles = options[int(np.argmin(score))]
        for st in styles:
            used[st] = used.get(st, 0) + 1
        h["styles"] = list(styles)
        h["variant"] = variant_name(h["kit"], styles)
    # most other houses open too, with plain rooms (their own stream again)
    rng2 = np.random.default_rng(SEED + 102)
    for h in houses:
        if not h.get("variant") and h["kit"] in PLAIN_OPEN and rng2.random() < PLAIN_SHARE:
            h["styles"] = list(PLAIN_OPEN[h["kit"]])
            h["variant"] = variant_name(h["kit"], h["styles"])
    return picked


# the coast road: from the west edge up the slope in switchbacks to the square, on to the pine ridge
MAIN_ROAD = [
    (-30, 470), (40, 462), (85, 500), (112, 600), (128, 690), (146, 738), (176, 742), (190, 712),
    (204, 610), (222, 500), (240, 410), (262, 372), (292, 374), (306, 410), (322, 510), (338, 610),
    (356, 690), (380, 726), (414, 726), (430, 690), (446, 620), (470, 560), (510, 540), (560, 540),
    (586, 590), (604, 650), (600, 720), (590, 800), (585, 900), (590, 1040),
]
# village lanes (narrow, steeper)
LANES = [
    [(560, 540), (556, 490), (540, 440), (500, 400), (440, 380)],
    [(510, 540), (490, 600), (474, 660), (450, 700)],
    [(604, 650), (570, 680), (530, 720), (480, 760)],
    [(586, 590), (640, 570), (690, 560), (746, 580), (780, 640), (800, 700)],
    [(556, 490), (610, 480), (660, 470), (700, 440)],
    [(470, 560), (430, 520), (400, 470), (390, 420)],
    [(600, 720), (650, 740), (700, 740), (760, 730)],
]
ROAD_HALF = 3.2
LANE_HALF = 1.9

# ------------------------------------------------------------------ noise


def _lattice(ix, iy, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 982451653) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFF) / 32767.5 - 1.0


def vnoise(x, y, scale, seed):
    """Smooth value noise in -1..1 at points (x, y) (broadcastable arrays), features about `scale` metres apart."""
    X = np.asarray(x, dtype=np.float64) / scale
    Y = np.asarray(y, dtype=np.float64) / scale
    X, Y = np.broadcast_arrays(X, Y)
    x0 = np.floor(X)
    y0 = np.floor(Y)
    fx = X - x0
    fy = Y - y0
    ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    x0 = x0.astype(np.int64)
    y0 = y0.astype(np.int64)
    a = _lattice(x0, y0, seed)
    b = _lattice(x0 + 1, y0, seed)
    c = _lattice(x0, y0 + 1, seed)
    d = _lattice(x0 + 1, y0 + 1, seed)
    return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy


def fbm(x, y, octaves, seed):
    out = 0.0
    for i, (scale, amp) in enumerate(octaves):
        out = out + amp * vnoise(x, y, scale, seed + 101 * i)
    return out


def smoothstep(a, b, v):
    t = np.clip((np.asarray(v, dtype=np.float64) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ the land

LARGE = [(900, 30.0), (420, 14.0), (190, 7.0)]  # shapes the far terrain shares
FINE = [(85, 3.2), (38, 1.5), (16, 0.6), (6.5, 0.22), (2.4, 0.07)]


def ravine_centre(x):
    return 215 + 30 * np.sin(np.asarray(x) / 170.0) + 0.04 * (np.asarray(x) - 500)


def far_height(x, y):
    """The smooth land: the long slope from the coast (far west) up to Mount Lebanon (far east), with spurs,
    gullies, the ravine and the pine ridge. Valid anywhere; the far mesh samples it, the landscape adds detail."""
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    h = 900 + 900 * np.tanh((x - 1400) / 3000.0)
    h = h - 140 * smoothstep(-3600, -6200, x)  # the coast and the sea floor
    # spurs and gullies running down the slope
    h = h + 11 * np.sin(2 * np.pi * y / 430 + 0.8 + 0.002 * x) * smoothstep(-900, 300, x)
    # the ravine south of the village, deeper uphill
    d = np.abs(y - ravine_centre(x))
    depth = 42 * (0.45 + 0.55 * smoothstep(-300, 1000, x)) * smoothstep(-1500, -200, x)
    h = h - depth * np.clip(1 - np.sqrt(d * d + 9) / 75.0, 0, 1) ** 1.5
    # the pine ridge north-east of the village
    h = h + 34 * np.exp(-((x - 910) ** 2 + (y - 830) ** 2) / 270.0**2)
    h = h + fbm(x, y, LARGE, SEED)
    return h


def far_detail(x, y):
    """Ridges and gullies for the far land only (the landscape does not see them): nothing at the landscape's
    edge, full strength from 300 m out, none on the sea."""
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    out_d = np.maximum(np.maximum(-x, x - SIZE), np.maximum(-y, y - SIZE))
    w = smoothstep(20, 320, out_d) * smoothstep(-3700, -3000, x)
    # ridged noise: crests and gullies, running more down the slope (east-west) than across it. Rounded at the
    # crest and lower than at first: tall knife-edged ridges lit on one side by the low sun and dark on the other
    # streaked the hills in long beige and green bands, like dunes
    d = 0.0
    for scale, amp, seed in ((700, 26.0, 501), (300, 11.0, 502), (130, 4.5, 503), (60, 1.8, 504)):
        n = wnoise(x * 0.75, y, scale, SEED + seed)
        d = d + amp * (0.45 - np.sqrt(n * n + 0.015))
    # bigger in the mountains to the east
    d = d * (0.6 + 0.8 * smoothstep(-1500, 4000, x))
    return w * d


def wnoise(x, y, scale, seed):
    """vnoise turned off the grid and warped, so its thresholds give natural outlines, not squares."""
    a = 0.6 + 0.37 * (seed % 5)
    u = x * math.cos(a) - y * math.sin(a)
    v = x * math.sin(a) + y * math.cos(a)
    wu = vnoise(u, v, scale * 0.7, seed + 900) * scale * 0.45
    wv = vnoise(u, v, scale * 0.7, seed + 901) * scale * 0.45
    return vnoise(u + wu, v + wv, scale, seed)


def far_colour(X, Y, Z, step):
    """Albedo (linear) of the far land, as Lebanese hills look from afar: dark maquis in clumps, grey-olive
    garrigue, pale limestone on the crests and the steep, dark pine woods, small pale villages on the spurs,
    straw-coloured grass only in small patches low down, sand at the shore."""
    gy, gx = np.gradient(Z, step)
    slope = np.hypot(gx, gy)
    # curvature: crests (negative laplacian) and gullies (positive)
    lap = (np.roll(Z, 1, 0) + np.roll(Z, -1, 0) + np.roll(Z, 1, 1) + np.roll(Z, -1, 1) - 4 * Z) / (step * step)
    crest = smoothstep(0.004, 0.025, -lap)
    gully = smoothstep(0.004, 0.03, lap)
    rng = np.random.default_rng(SEED + 7)
    speck = rng.random(Z.shape)  # one value per 25 m: clumps of shrubs and trees
    # greener than they read on paper: the low, warm sun turns olive and grey-green to khaki on the lit slopes
    maquis = np.array([0.045, 0.068, 0.028])
    garrigue = np.array([0.085, 0.095, 0.058])
    lime = np.array([0.27, 0.26, 0.23])
    pine = np.array([0.025, 0.04, 0.02])
    straw = np.array([0.19, 0.165, 0.11])
    town = np.array([0.33, 0.31, 0.27])
    roof = np.array([0.32, 0.12, 0.06])
    sand = np.array([0.45, 0.41, 0.31])

    def mix(col, c, w):
        return col * (1 - w[..., None]) + c[None, None, :] * w[..., None]
    # the village's outskirts: oak, pine and maquis kept round it, little bare ground. Open garrigue, straw and
    # rock there turned khaki-beige on the slopes facing the low sun, a pale ring right round the village
    # (1 on and next to the landscape, 0 from 900 m out)
    d = np.maximum(np.maximum(-X, X - SIZE), np.maximum(-Y, Y - SIZE))
    near = 1 - smoothstep(150, 900, d)
    col = np.broadcast_to(maquis, Z.shape + (3,)).copy()
    open_ = smoothstep(-0.1, 0.45, wnoise(X, Y, 260, 61) + 0.35 * wnoise(X, Y, 70, 62)) * (1 - 0.7 * near)
    col = mix(col, garrigue, open_ * (0.55 + 0.45 * speck))
    col *= (0.75 + 0.5 * speck)[..., None]
    wood = smoothstep(0.2, 0.55, wnoise(X, Y, 650, 77) + 0.3 * wnoise(X, Y, 120, 78)) * smoothstep(250, 600, Z)
    wood = np.maximum(wood, 0.8 * gully * smoothstep(0.0, 0.4, wnoise(X, Y, 300, 79)))
    wood = np.maximum(wood, 0.75 * near * smoothstep(-0.25, 0.25, wnoise(X, Y, 220, 80)))
    col = mix(col, pine, wood)
    # straw and bare rock only in faint patches: full-strength they stood out as beige ovals on every hillside
    col = mix(col, straw, 0.35 * smoothstep(0.6, 0.95, wnoise(X, Y, 140, 41)) * smoothstep(700, 300, Z) * (1 - wood) * (1 - 0.85 * near))
    rock = np.clip(smoothstep(0.3, 0.75, slope) + 0.7 * crest * smoothstep(-0.2, 0.3, wnoise(X, Y, 180, 43)), 0, 1) * (1 - 0.6 * near)
    col = mix(col, lime, rock * (0.25 + 0.35 * speck))
    # villages: a few dozen, on gentle ground, each a loose cluster of pale houses and red roofs
    vr = np.random.default_rng(SEED + 9)
    for _ in range(46):
        vx, vy = vr.uniform(-6000, 8500), vr.uniform(-6500, 7500)
        if -3200 > vx or (-400 < vx < SIZE + 400 and -400 < vy < SIZE + 400):
            continue
        rad = vr.uniform(70, 200)
        dist = np.hypot(X - vx, Y - vy)
        near = (1 - smoothstep(0.3 * rad, rad, dist)) * (slope < 0.45)
        built = near * (speck < 0.4)
        col = mix(col, town, built * (speck < 0.3))
        col = mix(col, roof, built * (speck >= 0.3) * 0.7)
    col *= (1 - 0.35 * gully)[..., None]  # gullies in shade of their own trees
    col = mix(col, sand, smoothstep(12, 2, Z))
    return np.clip(col, 0, 1)


def village_flatten(x, y, h, hc):
    """Ease the slope on the spur the village sits on."""
    r2 = (x - CENTER[0]) ** 2 + (y - CENTER[1]) ** 2
    return h - 0.42 * (h - hc) * np.exp(-r2 / 200.0**2)


# ------------------------------------------------------------------ roads


def catmull(points, step=1.0):
    P = np.array(points, dtype=np.float64)
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        n = max(2, int(np.linalg.norm(p2 - p1) / step))
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2])
    return np.array(out)


def resample(path, step):
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = max(2, int(s[-1] / step) + 1)
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, path[:, 0]), np.interp(t, s, path[:, 1])], axis=1)


def grade_profile(path, z, max_grade, smooth_m):
    """Smooth the heights along a path and keep its grade under max_grade."""
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1)
    ds = float(np.mean(seg)) if len(seg) else 1.0
    k = max(1, int(smooth_m / ds))
    w = np.exp(-0.5 * (np.arange(-2 * k, 2 * k + 1) / k) ** 2)
    w /= w.sum()
    zp = np.pad(z, 2 * k, mode="edge")
    z = np.convolve(zp, w, mode="valid")
    for _ in range(2):
        for i in range(1, len(z)):
            z[i] = np.clip(z[i], z[i - 1] - max_grade * seg[i - 1], z[i - 1] + max_grade * seg[i - 1])
        for i in range(len(z) - 2, -1, -1):
            z[i] = np.clip(z[i], z[i + 1] - max_grade * seg[i], z[i + 1] + max_grade * seg[i])
    return z


class Grid:
    """Heights and masks on the landscape's vertices: arrays [north index, east index]."""

    def __init__(self):
        self.x = (np.arange(RES) * CELL)[None, :]
        self.y = (np.arange(RES) * CELL)[:, None]

    def sample(self, arr, x, y):
        """Bilinear sample of a grid array at village points."""
        fx = np.clip(np.asarray(x) / CELL, 0, RES - 1.001)
        fy = np.clip(np.asarray(y) / CELL, 0, RES - 1.001)
        i0 = np.floor(fx).astype(int)
        j0 = np.floor(fy).astype(int)
        tx = fx - i0
        ty = fy - j0
        a = arr[j0, i0]
        b = arr[j0, i0 + 1]
        c = arr[j0 + 1, i0]
        d = arr[j0 + 1, i0 + 1]
        return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


def stamp_paths(paths, shape):
    """Distance from every vertex to the nearest path, with that path's height and half width there."""
    D = np.full(shape, np.inf)
    Z = np.zeros(shape)
    HW = np.zeros(shape)
    reach = 40.0
    for pts, zs, hw in paths:
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            x0 = max(0, int((min(a[0], b[0]) - reach) / CELL))
            x1 = min(RES, int((max(a[0], b[0]) + reach) / CELL) + 2)
            y0 = max(0, int((min(a[1], b[1]) - reach) / CELL))
            y1 = min(RES, int((max(a[1], b[1]) + reach) / CELL) + 2)
            if x0 >= x1 or y0 >= y1:
                continue
            X = (np.arange(x0, x1) * CELL)[None, :]
            Y = (np.arange(y0, y1) * CELL)[:, None]
            ab = b - a
            L2 = float(ab @ ab) or 1e-9
            t = np.clip(((X - a[0]) * ab[0] + (Y - a[1]) * ab[1]) / L2, 0, 1)
            dx = X - (a[0] + t * ab[0])
            dy = Y - (a[1] + t * ab[1])
            d = np.sqrt(dx * dx + dy * dy)
            sub = D[y0:y1, x0:x1]
            closer = d < sub
            sub[closer] = d[closer]
            Z[y0:y1, x0:x1][closer] = (zs[i] + t * (zs[i + 1] - zs[i]))[closer]
            HW[y0:y1, x0:x1][closer] = hw
    return D, Z, HW


# ------------------------------------------------------------------ contours (terrace walls)


def integer_contours(q, valid, cell):
    """Segments where q crosses an integer, on a grid of spacing `cell`, kept where `valid` (cell mask).
    Returns chains of points (lists of (x, y)) and their integer levels."""
    ny, nx = q.shape
    fq = np.floor(q)

    def crossings(qa, qb, fa, fb):
        lev = np.maximum(fa, fb)
        c = fa != fb
        t = np.where(c, (lev - qa) / np.where(qb - qa == 0, 1e-9, qb - qa), 0)
        return c, np.clip(t, 0, 1), lev

    # horizontal edges (j, i)-(j, i+1) and vertical edges (j, i)-(j+1, i)
    hc, ht, hl = crossings(q[:, :-1], q[:, 1:], fq[:, :-1], fq[:, 1:])
    vc, vt, vl = crossings(q[:-1, :], q[1:, :], fq[:-1, :], fq[1:, :])
    # per cell: bottom = h[j, i], top = h[j+1, i], left = v[j, i], right = v[j, i+1]
    C = np.stack([hc[:-1, :], vc[:, 1:], hc[1:, :], vc[:, :-1]])
    Lv = np.stack([hl[:-1, :], vl[:, 1:], hl[1:, :], vl[:, :-1]])
    ok = (C.sum(axis=0) == 2) & valid
    J, I = np.nonzero(ok)
    edges_of = []
    for k in range(4):
        edges_of.append(C[k][J, I])
    # the two crossed edges of each cell, as keys ('h' or 'v', j, i)
    keys = []
    levels = []
    for n in range(len(J)):
        j, i = J[n], I[n]
        ks = []
        lv = None
        for k in range(4):
            if C[k][j, i]:
                if k == 0:
                    ks.append(("h", j, i))
                elif k == 1:
                    ks.append(("v", j, i + 1))
                elif k == 2:
                    ks.append(("h", j + 1, i))
                else:
                    ks.append(("v", j, i))
                lv = Lv[k][j, i] if lv is None else lv
        if Lv[[k for k in range(4) if C[k][j, i]][0]][j, i] != Lv[[k for k in range(4) if C[k][j, i]][1]][j, i]:
            continue
        keys.append(tuple(ks))
        levels.append(lv)

    def point(key):
        kind, j, i = key
        if kind == "h":
            return ((i + ht[j, i]) * cell, j * cell)
        return (i * cell, (j + vt[j, i]) * cell)

    # join the segments into chains through their shared edges
    adj = {}
    for n, (a, b) in enumerate(keys):
        adj.setdefault(a, []).append(n)
        adj.setdefault(b, []).append(n)
    used = np.zeros(len(keys), bool)
    chains = []
    for n0 in range(len(keys)):
        if used[n0]:
            continue
        used[n0] = True
        a, b = keys[n0]
        chain = [a, b]
        for direction in (0, 1):
            end = chain[-1] if direction == 0 else chain[0]
            while True:
                nxt = [m for m in adj.get(end, []) if not used[m]]
                if not nxt:
                    break
                m = nxt[0]
                used[m] = True
                p, r = keys[m]
                end = r if p == end else p
                if direction == 0:
                    chain.append(end)
                else:
                    chain.insert(0, end)
        chains.append(([point(k) for k in chain], levels[n0]))
    return chains


# ------------------------------------------------------------------ the build


def build(out_dir, preview=False):
    os.makedirs(out_dir, exist_ok=True)
    rng = np.random.default_rng(SEED)
    G = Grid()
    X, Y = G.x, G.y

    # --- heights: smooth land, eased under the village, fine detail fading out at the edges
    hc = float(far_height(CENTER[0], CENTER[1]))
    smooth = village_flatten(X, Y, far_height(X, Y), hc)
    edge_d = np.minimum(np.minimum(X, SIZE - X), np.minimum(Y, SIZE - Y))
    inner = smoothstep(0, EDGE, edge_d)
    gy, gx = np.gradient(smooth, CELL)
    grade = np.hypot(gx, gy)

    # --- the terraces: steps STEP high where the slope is gentle enough to farm, risers about 0.7 m deep
    rav = np.abs(Y - ravine_centre(X))
    ridge = np.exp(-((X - 910) ** 2 + (Y - 830) ** 2) / 210.0**2)
    r_c = np.hypot(X - CENTER[0], Y - CENTER[1])
    terrace = (
        smoothstep(0.05, 0.10, grade) * (1 - smoothstep(0.55, 0.75, grade))
        * smoothstep(55, 85, rav) * (1 - smoothstep(0.35, 0.55, ridge)) * smoothstep(110, 150, r_c) * inner
    )
    # some hillsides were never terraced
    terrace *= smoothstep(-0.05, 0.2, vnoise(X, Y, 160, SEED + 7))
    W = np.clip(0.7 * grade / STEP, 0.03, 0.35)
    q = smooth / STEP + W / 2  # walls stand where q crosses an integer
    k = np.floor(smooth / STEP)
    frac = smooth / STEP - k
    terraced = STEP * (k + smoothstep(1 - W, 1, frac))
    fine = fbm(X, Y, FINE, SEED + 1)
    h = smooth + fine * inner
    h = h + terrace * (terraced + 0.12 * fine - h)

    # --- roads and lanes, cut and filled into the slope
    road = resample(catmull(MAIN_ROAD, 1.0), 1.0)
    road_z = grade_profile(road, G.sample(smooth, road[:, 0], road[:, 1]), 0.12, 30)
    lanes = []
    for pts in LANES:
        p = resample(catmull(pts, 1.0), 1.0)
        zl = grade_profile(p, G.sample(smooth, p[:, 0], p[:, 1]), 0.17, 12)
        lanes.append((p, zl))
    # lanes start and end on the road: pin their ends to it
    Droad, _, _ = stamp_paths([(road, road_z, ROAD_HALF)], h.shape)
    paths = [(road, road_z, ROAD_HALF)]
    for p, zl in lanes:
        for end in (0, -1):
            dists = np.hypot(road[:, 0] - p[end, 0], road[:, 1] - p[end, 1])
            if dists.min() < 8:
                zl[end] = road_z[int(np.argmin(dists))]
        zl = grade_profile(p, zl, 0.2, 4)
        paths.append((p, zl, LANE_HALF))
    D, ZR, HW = stamp_paths(paths, h.shape)
    cut = road_z - G.sample(smooth, road[:, 0], road[:, 1])
    print(f"road {len(road)} m, cut {cut.min():.1f} m, fill {cut.max():.1f} m")
    shoulder = HW + 1.5
    dz = h - ZR
    bank = 2.5 + 1.1 * np.abs(dz)
    w_road = 1 - smoothstep(shoulder, shoulder + bank, D)
    h = h + w_road * (ZR - h)

    # --- the square in front of the church
    sq_r = np.hypot(X - CENTER[0], Y - CENTER[1])
    sq_z = float(G.sample(h, CENTER[0], CENTER[1]))
    w_sq = 1 - smoothstep(22, 34, sq_r)
    h = h + w_sq * (sq_z - h)

    # --- houses
    houses = place_houses(rng, G, h, D, HW, road, lanes, sq_z)
    opened = choose_open_houses(houses)
    print(f"LAYOUT open houses: {len(opened)}: " + ", ".join(sorted({o['variant'] for o in opened})))
    plain = [h for h in houses if h.get("variant") and h not in opened]
    print(f"LAYOUT plain open houses: {len(plain)} of {len(houses)} ({len({h['variant'] for h in plain})} kinds)")
    for hs in houses:
        flatten_pad(G, h, hs)

    # --- weightmaps
    gy2, gx2 = np.gradient(h, CELL)
    slope = np.hypot(gx2, gy2)
    olive_patch = smoothstep(-0.2, 0.05, vnoise(X, Y, 90, SEED + 11))
    forest = np.clip(smoothstep(0.3, 0.5, ridge) + smoothstep(70, 30, rav) * smoothstep(0.25, 0.45, grade) * 0.9, 0, 1)
    # the outskirts: patchy pine and oak wood over the last 150 m to the edge, as the far land's woods come
    # up to the village. Bare grass there was a pale straw band between the terraces and the dark hills
    outskirts = smoothstep(150, 50, edge_d) * smoothstep(-0.35, 0.15, vnoise(X, Y, 60, SEED + 14))
    forest = np.maximum(forest, outskirts * (1 - smoothstep(0.4, 0.7, terrace)))
    forest *= 1 - w_road
    farm = farm_plots(X, Y, r_c, grade, terrace, rav, inner, ridge, edge_d)
    field, ptype = farm["field"], farm["type"]
    field = field * smoothstep(HW + 1.5, HW + 4.0, D)  # a verge between the fields and the roads
    farm["field"] = field
    forest *= 1 - farm["zone"]
    wt = {name: np.zeros_like(h) for name in LAYERS}
    paved = (1 - smoothstep(HW - 0.3, HW + 0.2, D)) * (HW > ROAD_HALF - 0.1)
    paved = np.maximum(paved, 1 - smoothstep(21, 23, sq_r))
    lane = (1 - smoothstep(HW - 0.2, HW + 0.3, D)) * (HW < ROAD_HALF - 0.1)
    shoulder_w = (1 - smoothstep(HW + 0.5, HW + 2.2, D)) * (1 - paved) * (1 - lane)
    wt["road"] = paved
    track = farm["track"] * smoothstep(HW + 0.5, HW + 2.0, D)
    gh_ground = 0.55 * field * (ptype == GREENHOUSE)
    wt["gravel"] = np.clip(lane + shoulder_w + (smoothstep(6, 2, rav) + track + gh_ground) * (1 - paved), 0, 1)
    rest = 1 - np.clip(wt["road"] + wt["gravel"], 0, 1)
    rock = smoothstep(0.75, 1.15, slope) * (1 - terrace)
    rock = np.maximum(rock, smoothstep(55, 25, rav) * smoothstep(0.35, 0.7, slope))
    rock *= 1 - field
    wt["rock"] = rest * rock
    rest2 = rest * (1 - rock)
    # terra rossa on the worked terraces, the plots' own ground where a field lies on them
    soil = 0.7 * smoothstep(0.4, 0.7, terrace) * olive_patch * (1 - field)
    # ploughed fields, and the worked ground under the olive groves
    soil = np.maximum(soil, field * ((ptype == PLOUGH) + 0.55 * (ptype == GROVE)))
    wt["soil"] = rest2 * soil
    rest3 = rest2 * (1 - soil)
    wt["forest"] = rest3 * forest
    rest4 = rest3 * (1 - forest)
    # mostly grass in spring, stony dry ground in patches and on the steeper slopes
    scrub = np.clip(0.05 + 0.75 * vnoise(X, Y, 45, SEED + 13) + 0.5 * smoothstep(0.4, 0.8, slope), 0, 1)
    # trodden, dusty ground right around the houses, grass again a few metres off
    near_house = village_dust(G, houses, h.shape)
    scrub = np.maximum(scrub, 0.8 * near_house)
    # cut fields of dry stubble; fallow plots green over
    scrub = np.maximum(scrub, field * (ptype == STUBBLE))
    scrub *= 1 - 0.7 * field * (ptype == FALLOW)
    wt["scrub"] = rest4 * scrub
    wt["grass"] = rest4 * (1 - scrub)

    # --- things standing on the land
    occupied = occupancy(G, houses, D, HW)
    scatter = {}
    farm_rows = farm_scatter(rng, G, h, farm, occupied)
    walls = terrace_walls(G, q, terrace, h, slope, smooth, occupied)
    # nothing else grows on the ploughed and covered plots (their terrace walls stay)
    bare = (farm["field"][::2, ::2] > 0.5) & np.isin(farm["type"][::2, ::2], (PLOUGH, GREENHOUSE))
    occupied |= bare[:occupied.shape[0], :occupied.shape[1]]
    scatter["wall"] = walls
    paths_xy = [(road, ROAD_HALF)] + [(p, LANE_HALF) for p, _ in lanes]
    house_access(G, h, houses, occupied)
    yard = yards(rng, G, h, D, HW, terrace, occupied, houses)
    scatter["car"] = cars(rng, G, h, paths_xy, houses, occupied)
    scatter.update(trees(rng, G, h, terrace, q, grade, olive_patch, forest, occupied, rav, slope, houses))
    for k, rows in list(yard.items()) + list(farm_rows.items()):
        scatter.setdefault(k, []).extend(rows)
    scatter["patch"] = road_patches(rng, G, h, road)
    poles, wires = power_lines(rng, G, h, road, road_z)
    wires += house_cables(rng, houses, poles)

    # --- the start: on the square, facing down the slope to the sea (west)
    start = dict(x=CENTER[0] - 6, y=CENTER[1] - 2, z=sq_z, yaw=-90.0)
    tour = tour_cameras(G, h, start, houses, scatter["car"])

    # --- write
    hmax, hmin = float(h.max()), float(h.min())
    assert BASE_Z - 255 < hmin and hmax < BASE_Z + 255, (hmin, hmax)
    stored = np.clip(np.round(32768 + (h - BASE_Z) * 128), 0, 65535).astype(np.uint16)
    write_png(os.path.join(out_dir, "heights.png"), stored.T, 16)
    total = sum(wt.values())
    total = np.where(total <= 1e-6, 1, total)
    for i, name in enumerate(LAYERS):
        v = np.round(wt[name] / total * 255).astype(np.int32)
        write_png(os.path.join(out_dir, f"w_{name}.png"), np.clip(v, 0, 255).astype(np.uint8).T, 8)
    layout = dict(
        size=SIZE, res=RES, cell=CELL, base_z=BASE_Z, seed=SEED, layers=LAYERS,
        houses=houses, scatter=scatter, poles=poles, wires=wires, start=start, tour=tour,
        heights=dict(min=hmin, max=hmax),
        road=[[float(a), float(b), float(c)] for (a, b), c in zip(road[::4], road_z[::4])],
    )
    with open(os.path.join(out_dir, "layout.json"), "w") as f:
        json.dump(layout, f, separators=(",", ":"))
    counts = {k: len(v) for k, v in scatter.items()}
    print(f"LAYOUT heights {hmin:.1f}..{hmax:.1f} m, {len(houses)} houses, {len(poles)} poles, {len(wires)} wires, scatter {counts}")
    if preview:
        draw_preview(os.path.join(out_dir, "preview.png"), h, wt, layout)
    return layout, h


# ------------------------------------------------------------------ houses


def facing_yaw(f):
    return -math.degrees(f)


def house_corners(x, y, f, w, d):
    """Footprint corners of a house at (x, y) whose front faces direction f."""
    fx, fy = math.cos(f), math.sin(f)  # front
    sx, sy = math.sin(f), -math.cos(f)  # its right-hand side seen from the front... any side axis will do
    out = []
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        out.append((x + fx * b * d / 2 + sx * a * w / 2, y + fy * b * d / 2 + sy * a * w / 2))
    return out


def choose_kit(rng, r, near_road):
    # the centre: shops along the streets, and blocks of four or five storeys with shops under the flats
    if r < 130 and near_road and rng.random() < 0.6:
        return rng.choice(["shop_1", "shop_2", "block_1", "block_2", "block_3"], p=[0.2, 0.2, 0.2, 0.2, 0.2])
    if r < 120 and rng.random() < 0.4:
        return rng.choice(["block_1", "block_2", "block_3", "concrete_6", "concrete_9"])
    # mostly concrete houses of every age, plastered or bare, some unfinished; old stone ones a minority
    p_stone = 0.3 if r < 150 else 0.12
    if rng.random() < p_stone:
        return rng.choice(["stone_1", "stone_2", "stone_3", "stone_4"])
    return rng.choice(["concrete_1", "concrete_2", "concrete_3", "concrete_4", "concrete_5", "concrete_6",
                       "concrete_7", "concrete_8", "concrete_9", "concrete_10"],
                      p=[0.12, 0.12, 0.1, 0.1, 0.1, 0.08, 0.1, 0.1, 0.08, 0.1])


def seg_dist(px, py, ax, ay, bx, by):
    """Distance from a point to the segment a-b."""
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / max(dx * dx + dy * dy, 1e-9)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def place_houses(rng, G, h, D, HW, road, lanes, sq_z):
    houses = []
    # the church: east of the square, its front facing the square (west)
    cx, cy = CENTER[0] + 36, CENTER[1] - 4
    houses.append(dict(kit="church", x=cx, y=cy, z=sq_z, yaw=facing_yaw(math.pi), f=math.pi))

    def fits(x, y, f, kit, z):
        w, d = KIT[kit]["w"], KIT[kit]["d"]
        rad = 0.5 * math.hypot(w, d)
        if not (40 < x < SIZE - 40 and 40 < y < SIZE - 40):
            return False
        if abs(y - float(ravine_centre(x))) < 60:
            return False
        # the square stays open, and nothing stands between it and the church's front
        if kit != "church":
            if math.hypot(x - CENTER[0], y - CENTER[1]) < 34 + rad:
                return False
            if seg_dist(x, y, CENTER[0] - 34, CENTER[1], cx - KIT["church"]["d"] / 2, cy) < rad + 9:
                return False
        # packed close in the centre, spread out further off
        tight = math.hypot(x - CENTER[0], y - CENTER[1]) < 140
        for o in houses:
            ow, od = KIT[o["kit"]]["w"], KIT[o["kit"]]["d"]
            if math.hypot(o["x"] - x, o["y"] - y) < rad + 0.5 * math.hypot(ow, od) * (0.8 if tight else 0.92) + (0.6 if tight else 1.5):
                return False
        pts = house_corners(x, y, f, w * 1.05, d * 1.05)
        pts += [(x, y)] + [((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for a, b in zip(pts, pts[1:] + pts[:1])]
        px = np.array([p[0] for p in pts])
        py = np.array([p[1] for p in pts])
        if np.any(G.sample(D, px, py) < G.sample(HW, px, py) + 1.2):
            return False
        hz = G.sample(h, px, py)
        if hz.min() < z - 5.0 or hz.max() > z + 7.0:
            return False
        return True

    # the mosque: on the square's edge, its front to the square, beside the church
    mk = KIT["mosque"]
    mrad = 0.5 * math.hypot(mk["w"], mk["d"])
    for ang in (math.pi / 2, 2.0, 1.1, 2.6, -math.pi / 2, -2.0, -1.1, -2.6):
        rr = 34 + mrad + 2
        x, y = CENTER[0] + rr * math.cos(ang), CENTER[1] + rr * math.sin(ang)
        f = ang + math.pi
        z = float(G.sample(h, x, y))
        if fits(x, y, f, "mosque", z):
            houses.append(dict(kit="mosque", x=float(x), y=float(y), z=z, yaw=facing_yaw(f), f=f))
            break
    else:
        print("no room for the mosque")

    def try_side(p, tangent, side, r, base):
        n = np.array([-tangent[1], tangent[0]]) * side
        kit = choose_kit(rng, r, True)
        d = KIT[kit]["d"]
        setback = base + 2.0 + d / 2 + rng.uniform(0, 2.0 if kit.startswith(("shop", "block")) else (4 if r < 130 else 7))
        x, y = p + n * setback
        f = math.atan2(-n[1], -n[0])  # facing the road
        f += rng.normal(0, 0.06)
        z = float(G.sample(h, x, y))
        if fits(x, y, f, kit, z):
            houses.append(dict(kit=kit, x=float(x), y=float(y), z=z, yaw=facing_yaw(f), f=f))

    for pts, half, spacing, radius in [(road, ROAD_HALF, 17, 270)] + [(p, LANE_HALF, 15, 270) for p, _ in lanes]:
        s = rng.uniform(0, spacing)
        seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
        cum = np.concatenate([[0], np.cumsum(seg)])
        while s < cum[-1]:
            i = int(np.searchsorted(cum, s)) - 1
            i = max(0, min(i, len(pts) - 2))
            p = pts[i]
            tangent = (pts[i + 1] - pts[i]) / max(seg[i], 1e-6)
            r = math.hypot(p[0] - CENTER[0], p[1] - CENTER[1])
            if r < radius or rng.random() < 0.12:
                for side in (1, -1):
                    if rng.random() < (0.9 if r < 180 else 0.6):
                        try_side(p, tangent, side, r, half)
            s += spacing * rng.uniform(0.75, 1.3)
    # a second row behind the first, up and down the slope, in the village; the centre filled in close
    for k in range(620):
        a = rng.uniform(0, 2 * math.pi)
        r = 60 + 170 * math.sqrt(rng.random()) if k < 320 else 45 + 95 * rng.random()
        x, y = CENTER[0] + r * math.cos(a), CENTER[1] + r * math.sin(a)
        gy = float(G.sample(h, x, y + 1) - G.sample(h, x, y - 1))
        gx = float(G.sample(h, x + 1, y) - G.sample(h, x - 1, y))
        f = math.atan2(-gy, -gx) + rng.normal(0, 0.25)  # facing down the slope, to the view
        kit = choose_kit(rng, r, False)
        z = float(G.sample(h, x, y))
        if fits(x, y, f, kit, z):
            houses.append(dict(kit=kit, x=float(x), y=float(y), z=z, yaw=facing_yaw(f), f=f))
    return houses


def flatten_pad(G, h, hs):
    """Cut the slope down to the floor level under a house (the downhill side stays: the plinth covers it)."""
    w, d = KIT[hs["kit"]]["w"], KIT[hs["kit"]]["d"]
    f = hs["f"]
    reach = 0.5 * math.hypot(w, d) + (18 if hs["kit"] == "church" else 7)
    x0, x1 = int((hs["x"] - reach) / CELL), int((hs["x"] + reach) / CELL) + 2
    y0, y1 = int((hs["y"] - reach) / CELL), int((hs["y"] + reach) / CELL) + 2
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(RES, x1), min(RES, y1)
    Xs = (np.arange(x0, x1) * CELL)[None, :] - hs["x"]
    Ys = (np.arange(y0, y1) * CELL)[:, None] - hs["y"]
    u = Xs * math.cos(f) + Ys * math.sin(f)  # along the front direction (depth)
    v = Xs * math.sin(f) - Ys * math.cos(f)  # across (width)
    ex = np.maximum(np.abs(v) - w / 2 - 0.6, 0)
    ey = np.maximum(np.abs(u) - d / 2 - 0.6, 0)
    dist = np.hypot(ex, ey)
    # the church's bank is eased out much further, so it does not stand in a pit
    wgt = 1 - smoothstep(0, 16 if hs["kit"] == "church" else 5, dist)
    sub = h[y0:y1, x0:x1]
    cut = np.maximum(sub - (hs["z"] - 0.05), 0)
    sub -= wgt * cut


def village_dust(G, houses, shape):
    out = np.zeros(shape)
    for hs in houses:
        w, d = KIT[hs["kit"]]["w"], KIT[hs["kit"]]["d"]
        r = 0.5 * math.hypot(w, d) + 6
        x0, x1 = max(0, int((hs["x"] - r) / CELL)), min(RES, int((hs["x"] + r) / CELL) + 2)
        y0, y1 = max(0, int((hs["y"] - r) / CELL)), min(RES, int((hs["y"] + r) / CELL) + 2)
        Xs = (np.arange(x0, x1) * CELL)[None, :] - hs["x"]
        Ys = (np.arange(y0, y1) * CELL)[:, None] - hs["y"]
        v = 1 - smoothstep(r - 8, r - 3, np.hypot(Xs, Ys))
        out[y0:y1, x0:x1] = np.maximum(out[y0:y1, x0:x1], v)
    return out


def occupancy(G, houses, D, HW):
    """1 m grid: True where nothing may be planted (roads, houses)."""
    n = int(SIZE) + 1
    occ = (D[::2, ::2] < HW[::2, ::2] + 1.8)[:n, :n].copy()
    for hs in houses:
        w, d = KIT[hs["kit"]]["w"], KIT[hs["kit"]]["d"]
        r = 0.5 * math.hypot(w, d) + 1.5
        x0, x1 = max(0, int(hs["x"] - r)), min(n, int(hs["x"] + r) + 2)
        y0, y1 = max(0, int(hs["y"] - r)), min(n, int(hs["y"] + r) + 2)
        Xs = np.arange(x0, x1)[None, :] - hs["x"]
        Ys = np.arange(y0, y1)[:, None] - hs["y"]
        occ[y0:y1, x0:x1] |= np.hypot(Xs, Ys) < r
    r = 24
    Xs = np.arange(n)[None, :] - CENTER[0]
    Ys = np.arange(n)[:, None] - CENTER[1]
    occ |= np.hypot(Xs, Ys) < r
    return occ


# ------------------------------------------------------------------ terrace walls, trees, rocks


def terrace_walls(G, q, terrace, h, slope, smooth, occ):
    """Dry-stone walls along each terrace riser, their face to the valley: pieces 3 m long,
    [x, y, z, yaw, length scale, height scale]. The risers are traced on the hillside before the
    houses, roads and square are cut into it, so each piece is checked against the finished ground:
    it stays only where a step is still there (lower ground in front, higher behind) and nothing
    was built, and stands on the ground in front, as tall as the step."""
    sgy, sgx = np.gradient(smooth, CELL)
    s = 2  # every 2nd vertex: a 1 m grid
    qq = q[::s, ::s]
    tt = terrace[::s, ::s]
    valid = (tt[:-1, :-1] > 0.5) & (tt[1:, 1:] > 0.5) & (tt[1:, :-1] > 0.5) & (tt[:-1, 1:] > 0.5)
    chains = integer_contours(qq, valid, CELL * s)
    out = []
    piece = 3.0
    n_occ = occ.shape[0]
    dropped = 0

    def built(x, y):
        # a house, road or the square within 2 m
        i, j = int(round(x)), int(round(y))
        return occ[max(0, j - 2):min(n_occ, j + 3), max(0, i - 2):min(n_occ, i + 3)].any()

    for pts, level in chains:
        P = np.array(pts)
        if len(P) < 3:
            continue
        seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
        L = seg.sum()
        if L < 2.0:
            continue
        n = max(1, int(round(L / piece)))
        R = resample(P, L / n)
        for a, b in zip(R[:-1], R[1:]):
            m = (a + b) / 2
            length = float(np.linalg.norm(b - a))
            f = math.atan2(b[1] - a[1], b[0] - a[0])
            # face down the slope
            down = (-float(G.sample(sgx, m[0], m[1])), -float(G.sample(sgy, m[0], m[1])))
            front = f + math.pi / 2
            if math.cos(front) * down[0] + math.sin(front) * down[1] < 0:
                front += math.pi
            # the ground the finished land has in front of (below) and behind (above) the riser
            fx, fy = math.cos(front), math.sin(front)
            z_front = min(float(G.sample(h, m[0] + 1.2 * fx, m[1] + 1.2 * fy)), float(G.sample(h, m[0] + 0.6 * fx, m[1] + 0.6 * fy)))
            z_back = max(float(G.sample(h, m[0] - 1.2 * fx, m[1] - 1.2 * fy)), float(G.sample(h, m[0] - 0.6 * fx, m[1] - 0.6 * fy)))
            rise = z_back - z_front
            if built(m[0], m[1]) or rise < 0.5 * STEP or rise > 1.8 * STEP:
                dropped += 1
                continue
            # top a little proud of the upper terrace (the model is STEP + 0.22 tall)
            zs = float(np.clip((rise + 0.22) / (STEP + 0.22), 0.4, 1.5))
            out.append([round(float(m[0]), 2), round(float(m[1]), 2), round(z_front - 0.05, 2), round(facing_yaw(front), 1),
                        round(length / piece, 3), round(zs, 3)])
    print(f"terrace walls: {len(out)} pieces, {dropped} dropped (built over, or no step left)")
    return out


STAIR_RISE, STAIR_TREAD = 0.17, 0.28
# a storey under a house the slope left standing high at the front (a qabu, storeroom or garage), with its own
# door to the downhill side: storey height by kit family
BASEMENT_H = {"stone": 3.2, "concrete": 2.9}


def house_access(G, h, houses, occ):
    """Steps up to every front door the slope left above the ground: a landing at the door, then a flight
    straight out (a low door) or along the front wall to the side where the ground is higher (a high one),
    with an iron railing. hs['stair'] = dict(kind, n steps, side, mat, half width, y of the front wall)."""
    n_occ = occ.shape[0]

    def world(hs, x, y):  # house-local (x right, y back) to the village
        f = hs["f"]
        return hs["x"] - x * math.sin(f) - y * math.cos(f), hs["y"] + x * math.cos(f) - y * math.sin(f)

    counts = {}
    for hs in houses:
        kit = hs["kit"]
        if kit in ("church", "mosque"):
            continue
        w, d = KIT[kit]["w"], KIT[kit]["d"]
        floor = hs["z"] + 0.08
        drop = floor - float(G.sample(h, *world(hs, 0.0, -d / 2 - 0.9)))
        if drop < 0.22:
            continue
        mat = "stone" if kit.startswith("stone") else "roughcon"
        wide = kit.startswith(("shop", "block"))
        n = max(2, int(math.ceil(drop / STAIR_RISE)))
        if wide or drop <= 0.65:
            kind, side, hwid = "front", 1, (round(w / 2 - 0.3, 1) if wide else 0.9)
            foot = [(0.0, -d / 2 - 1.1 - k * STAIR_TREAD) for k in range(n)]
        else:
            # down along the front, toward the side whose ground is higher (the shorter flight)
            run = 0.9 + (n - 1) * STAIR_TREAD
            g = {sd: float(G.sample(h, *world(hs, sd * run, -d / 2 - 0.9))) for sd in (1, -1)}
            side = 1 if g[1] >= g[-1] else -1
            kind, hwid = "side", 0.9
            # the ground where the flight lands decides how many steps it needs
            n = max(2, int(math.ceil((floor - g[side]) / STAIR_RISE))) if floor - g[side] > 0.3 else n
            foot = [(side * (0.9 + k * STAIR_TREAD), -d / 2 - 0.7) for k in range(n)]
        hs["stair"] = dict(kind=kind, n=n, side=side, mat=mat, hw=hwid, y=round(-d / 2, 3))
        counts[kind] = counts.get(kind, 0) + 1
        if kind == "side":
            # one or two storeys under the house, their door on the other half of the front from the steps
            hb = BASEMENT_H["stone" if kit.startswith("stone") else "concrete"]
            xd = -side * round(max(1.9, w / 4 + 0.3), 1)
            gd = float(G.sample(h, *world(hs, xd, -d / 2 - 1.0)))
            k = min(2, int((floor - gd + 0.15) // hb))
            if k >= 1:
                gap = floor - k * hb - gd
                n2 = int(math.ceil(gap / STAIR_RISE)) if gap > 0.25 else 0
                hs["basement"] = dict(k=k, xd=xd, n2=min(n2, 12), h=hb)
                counts["basement"] = counts.get("basement", 0) + 1
                for y in [-d / 2 - 0.6 - 0.3 * q for q in range(5 + n2)]:
                    for dx in (-1.2, 0.0, 1.2):
                        i, j = (int(round(c)) for c in world(hs, xd + dx, y))
                        if 0 <= i < n_occ and 0 <= j < n_occ:
                            occ[max(0, j - 1):j + 2, max(0, i - 1):i + 2] = True
        # nothing grows or parks on the steps
        for x, y in foot + [(0.0, -d / 2 - 0.7)]:
            for dx in (-0.9, 0.0, 0.9) if kind == "front" else (0.0,):
                i, j = (int(round(c)) for c in world(hs, x + dx, y))
                if 0 <= i < n_occ and 0 <= j < n_occ:
                    occ[max(0, j - 1):j + 2, max(0, i - 1):i + 2] = True
    print(f"access: steps at {counts.get('side', 0) + counts.get('front', 0)} doors {counts}")


def basement_name(hs):
    b = hs["basement"]
    return f"basement_{hs['kit']}_{b['k']}_{'r' if b['xd'] > 0 else 'l'}_{b['n2']}"


def house_mesh(hs):
    """The house's mesh: its kit or open variant, without the plinth when a basement stands in for it."""
    return (hs.get("variant") or hs["kit"]) + ("_np" if hs.get("basement") else "")


def stair_name(st):
    return f"stair_{st['kind']}_{st['n']}_{'r' if st['side'] > 0 else 'l'}_{st['mat']}_{int(round(st['hw'] * 10))}"


def yards(rng, G, h, D, HW, terrace, occ, houses):
    """Yards round most houses: walls of concrete block or rough stone (3 m pieces, [x, y, z, yaw, length
    scale, height scale]) with a gate gap at the front, and in the yard a fruit tree or two and bushes.
    Returns scatter rows: yard_wall_block, yard_wall_stone, and garden olive_b / olive_c / shrub."""
    out = {k: [] for k in ("yard_wall_block", "yard_wall_stone", "olive_b", "olive_c", "shrub")}
    n = occ.shape[0]
    foot = [(hs, house_corners(hs["x"], hs["y"], hs["f"], KIT[hs["kit"]]["w"] + 1.0, KIT[hs["kit"]]["d"] + 1.0)) for hs in houses]

    def inside(px, py, poly):
        c = False
        for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]):
            if (ay > py) != (by > py) and px < ax + (py - ay) * (bx - ax) / (by - ay):
                c = not c
        return c

    def clear(x, y, own):
        if not (2 < x < SIZE - 2 and 2 < y < SIZE - 2):
            return False
        if float(G.sample(D, x, y)) < float(G.sample(HW, x, y)) + 1.0 or float(G.sample(terrace, x, y)) > 0.35:
            return False
        for o, poly in foot:
            if abs(o["x"] - x) < 20 and abs(o["y"] - y) < 20 and inside(x, y, poly):
                return False
        return True

    def mark(x, y):
        i, j = int(round(x)), int(round(y))
        if 0 <= i < n and 0 <= j < n:
            occ[max(0, j - 1):j + 2, max(0, i - 1):i + 2] = True

    for hs in houses:
        kit = hs["kit"]
        if kit in ("church", "mosque") or kit.startswith(("shop", "block")) or hs.get("basement"):
            continue
        w, d = KIT[kit]["w"], KIT[kit]["d"]
        f = hs["f"]
        fx, fy = math.cos(f), math.sin(f)  # front
        sx, sy = -fy, fx  # side
        a = w / 2 + float(rng.uniform(2.5, 5.0))
        st = hs.get("stair")
        reach = 0.9 + st["n"] * STAIR_TREAD if st and st["kind"] == "side" else 0.0
        a = max(a, reach + 1.5)
        front, back = d / 2 + float(rng.uniform(3.0, 6.0)), -(d / 2 + float(rng.uniform(2.0, 4.0)))

        def at(u, v):  # u along the side, v along the front
            return hs["x"] + sx * u + fx * v, hs["y"] + sy * u + fy * v
        if rng.random() < 0.65:
            key = "yard_wall_block" if rng.random() < 0.7 else "yard_wall_stone"
            hscale = float(rng.uniform(0.75, 1.15))
            gate = float(rng.uniform(-a * 0.4, a * 0.4))
            if st:
                # the gate where the steps come down
                gate = float(np.clip(st["side"] * reach if st["kind"] == "side" else 0.0, -a + 1.7, a - 1.7))
            edges = [((-a, front), (gate - 1.6, front)), ((gate + 1.6, front), (a, front)), ((a, front), (a, back)),
                     ((a, back), (-a, back)), ((-a, back), (-a, front))]
            for (u0, v0), (u1, v1) in edges:
                ln = math.hypot(u1 - u0, v1 - v0)
                if ln < 1.0:
                    continue
                k = max(1, int(math.ceil(ln / 3.0)))
                for i in range(k):
                    t0, t1 = i / k, (i + 1) / k
                    pa, pb = at(u0 + (u1 - u0) * t0, v0 + (v1 - v0) * t0), at(u0 + (u1 - u0) * t1, v0 + (v1 - v0) * t1)
                    cx, cy = (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2
                    if not (clear(cx, cy, hs) and clear(*pa, hs) and clear(*pb, hs)):
                        continue
                    z = min(float(G.sample(h, *pa)), float(G.sample(h, *pb)), float(G.sample(h, cx, cy)))
                    phi = math.atan2(pb[1] - pa[1], pb[0] - pa[0])
                    out[key].append([round(cx, 2), round(cy, 2), round(z - 0.05, 2), round(facing_yaw(phi - math.pi / 2), 1),
                                     round(ln / k / 3.0, 3), round(hscale, 3)])
                    for t in np.linspace(0, 1, 4):
                        mark(pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t)
        # the garden: a fruit tree or two and some bushes, between the house and the wall
        for _ in range(int(rng.integers(1, 4))):
            u = float(rng.uniform(-a + 1.2, a - 1.2))
            v = float(rng.uniform(d / 2 + 1.2, front - 0.8) if rng.random() < 0.6 else rng.uniform(back + 0.6, -d / 2 - 1.0))
            x, y = at(u, v)
            if clear(x, y, hs):
                out[str(rng.choice(["olive_b", "olive_c"]))].append([round(x, 2), round(y, 2), round(float(G.sample(h, x, y)) - 0.1, 2),
                                                                     round(float(rng.uniform(-180, 180)), 1), round(float(rng.uniform(0.5, 0.75)), 3)])
                mark(x, y)
        for _ in range(int(rng.integers(2, 7))):
            u = float(rng.choice([-1, 1])) * float(rng.uniform(w / 2 + 0.8, a - 0.5))
            v = float(rng.uniform(back + 0.5, front - 0.5))
            x, y = at(u, v)
            if clear(x, y, hs):
                out["shrub"].append([round(x, 2), round(y, 2), round(float(G.sample(h, x, y)) - 0.05, 2),
                                     round(float(rng.uniform(-180, 180)), 1), round(float(rng.uniform(1.5, 3.2)), 3)])
    print(f"yards: {len(out['yard_wall_block']) + len(out['yard_wall_stone'])} wall pieces, "
          f"{len(out['olive_b']) + len(out['olive_c'])} fruit trees, {len(out['shrub'])} bushes")
    return out


def cars(rng, G, h, paths, houses, occ):
    """Cars parked at the roadside by the houses, and round the square: [x, y, z, yaw, kind, paint]."""
    out = []
    n = occ.shape[0]

    def room(x, y):
        return all(math.hypot(x - c[0], y - c[1]) > 6.5 for c in out)

    def fits(x, y, heading, kind):
        """Room to park: clear of every house by a person's width, and the ground under the car near level
        across it (no bank beside the road) and not too steep along it. Trucks are longer and wider."""
        big = CARS[kind].startswith("truck")
        half_l, half_w = (3.4, 1.25) if big else (2.5, 1.0)
        cx, cy = math.cos(heading), math.sin(heading)
        for hs in houses:
            sp = KIT[hs["kit"]]
            fx, fy = math.cos(hs["f"]), math.sin(hs["f"])
            # the car's corners against the house's footprint, in the house's own frame
            for a2, b2 in ((half_l, half_w), (half_l, -half_w), (-half_l, half_w), (-half_l, -half_w), (0, half_w), (0, -half_w)):
                px, py = x + a2 * cx - b2 * cy - hs["x"], y + a2 * cy + b2 * cx - hs["y"]
                u, v = px * fx + py * fy, px * fy - py * fx
                if math.hypot(max(abs(u) - sp["d"] / 2, 0), max(abs(v) - sp["w"] / 2, 0)) < 0.8:
                    return False
        z = lambda a2, b2: float(G.sample(h, x + a2 * cx - b2 * cy, y + a2 * cy + b2 * cx))  # noqa: E731
        across = max(abs(z(a2, half_w) - z(a2, -half_w)) for a2 in (-half_l, 0, half_l))
        along = abs(z(half_l, 0) - z(-half_l, 0))
        return across < 0.3 and along < 2 * half_l * 0.2

    def add(x, y, heading):
        kind = int(rng.choice(len(CARS), p=CAR_SHARE))
        paint = int(rng.integers(0, PAINTS))
        if not fits(x, y, heading, kind):
            # too tight for a truck: a car may still fit; else no one parks here
            kind = int(rng.choice(8, p=np.array(CAR_SHARE[:8]) / sum(CAR_SHARE[:8])))
            if not fits(x, y, heading, kind):
                return False
        # the ground under the axles and the sides, so the car can lie on the slope: [.., z front, z back, z left, z right]
        cx, cy = math.cos(heading), math.sin(heading)
        zs = [round(float(G.sample(h, x + a * cx - b * cy, y + a * cy + b * cx)), 3) for a, b in ((1.4, 0), (-1.4, 0), (0, 0.8), (0, -0.8))]
        out.append([round(x, 2), round(y, 2), round(float(G.sample(h, x, y)), 2), round(facing_yaw(heading), 1), kind, paint] + zs)
        i, j = int(round(x)), int(round(y))
        occ[max(0, j - 3):j + 4, max(0, i - 3):i + 4] = True
        return True

    for hs in houses:
        kit = hs["kit"]
        if kit == "church" or rng.random() > (0.9 if kit.startswith(("shop", "block")) else 0.5):
            continue
        d = KIT[kit]["d"]
        fx, fy = math.cos(hs["f"]), math.sin(hs["f"])
        qx, qy = hs["x"] + fx * (d / 2 + 3), hs["y"] + fy * (d / 2 + 3)
        best = None
        for pts, half in paths:
            dist = np.hypot(pts[:, 0] - qx, pts[:, 1] - qy)
            i = int(np.argmin(dist))
            if dist[i] < 16 and (best is None or dist[i] < best[0]):
                best = (float(dist[i]), pts, i, half)
        if best is None:
            continue
        _, pts, i, half = best
        i = min(max(i, 1), len(pts) - 2)
        t = pts[i + 1] - pts[i - 1]
        t = t / max(np.linalg.norm(t), 1e-6)
        nrm = np.array([-t[1], t[0]])
        if np.dot(np.array([qx, qy]) - pts[i], nrm) < 0:
            nrm = -nrm
        u = float(rng.uniform(-3, 3))
        heading = math.atan2(t[1], t[0]) + (math.pi if rng.random() < 0.5 else 0.0)
        # along the road from there until there is room (the road bends: a straight shift is near enough)
        for du in (0, 5, -5, 10, -10):
            p = pts[i] + nrm * (half + 1.0) + t * (u + du)
            if room(*p) and add(float(p[0]), float(p[1]), heading):
                break
    # round the square, along its edge, leaving the way to the church and the start open
    for ang in np.linspace(0, 2 * math.pi, 15, endpoint=False):
        if abs(math.atan2(math.sin(ang), math.cos(ang))) < 0.6 or abs(abs(ang - math.pi)) < 0.5 or rng.random() < 0.4:
            continue
        x, y = CENTER[0] + 19.5 * math.cos(ang), CENTER[1] + 19.5 * math.sin(ang)
        if room(x, y):
            add(x, y, ang + math.pi / 2)  # the square is flat and open: it fits
    print(f"cars: {len(out)}")
    return out


# ------------------------------------------------------------------ farmland, road patches, street cables


def farm_plots(X, Y, r_c, grade, terrace, rav, inner, ridge, edge_d):
    """The farmland round the village: plots on a turned grid on the gentler open ground between the houses
    and the woods. Each plot is ploughed, cut to stubble, an olive grove, under plastic tunnels or fallow.
    Returns grids: zone (where farming is), field (inside a plot, its margins left wild), type (per plot)
    and track (dirt tracks along some plot edges)."""
    c, s = math.cos(FARM_ANG), math.sin(FARM_ANG)
    u = X * c + Y * s
    v = -X * s + Y * c
    iu, iv = np.floor(u / FARM_U), np.floor(v / FARM_V)
    # most of the slope is steep: fields lie on the terraces where there are any (the walls stay between them)
    zone = (smoothstep(140, 180, r_c) * (1 - smoothstep(400, 450, r_c)) * (1 - smoothstep(0.42, 0.55, grade))
            * smoothstep(60, 85, rav) * (1 - smoothstep(0.3, 0.5, ridge))
            * smoothstep(60, 110, edge_d) * inner)
    pick = (_lattice(iu, iv, SEED + 21) + 1) / 2
    kind = np.select([pick < 0.25, pick < 0.43, pick < 0.63, pick < 0.85], [PLOUGH, STUBBLE, GROVE, GREENHOUSE], FALLOW)
    used = _lattice(iu, iv, SEED + 24) > -0.6  # some plots left to the scrub
    eu = np.minimum(u / FARM_U - iu, 1 - (u / FARM_U - iu)) * FARM_U
    ev = np.minimum(v / FARM_V - iv, 1 - (v / FARM_V - iv)) * FARM_V
    field = smoothstep(0.55, 0.75, zone) * used * smoothstep(0.8, 2.0, np.minimum(eu, ev))
    # tracks on some plot edges, in stretches two plots long
    ie = np.round(v / FARM_V)
    along = (_lattice(np.floor(u / (2 * FARM_U)), ie, SEED + 22) > -0.2) * (1 - smoothstep(0.9, 1.7, np.abs(v - ie * FARM_V)))
    je = np.round(u / FARM_U)
    across = (_lattice(je, np.floor(v / (2 * FARM_V)), SEED + 23) > 0.4) * (1 - smoothstep(0.9, 1.7, np.abs(u - je * FARM_U)))
    track = np.maximum(along, across) * smoothstep(0.35, 0.6, zone)
    return dict(zone=zone, field=field, type=kind, track=track)


def farm_scatter(rng, G, h, farm, occ):
    """What stands on the farmland: olive trees in rows, plastic greenhouse tunnels (the ground under each
    levelled), and hay bales on the stubble. Marks the ploughed and greenhouse plots as taken.
    Returns scatter rows [x, y, z, yaw, scale] by kind."""
    out = {k: [] for k in ("olive_a", "olive_b", "olive_c", "greenhouse_a", "greenhouse_b", "hay_round", "hay_stack")}
    n = occ.shape[0]
    field, kind = farm["field"], farm["type"]
    c, s = math.cos(FARM_ANG), math.sin(FARM_ANG)

    def xy(u, v):
        return u * c - v * s, u * s + v * c

    def free(x, y, pad=0):
        i, j = int(round(x)), int(round(y))
        if not (pad <= i < n - pad and pad <= j < n - pad):
            return False
        return not occ[j - pad:j + pad + 1, i - pad:i + pad + 1].any()

    def mark(x, y, pad=1):
        i, j = int(round(x)), int(round(y))
        occ[max(0, j - pad):j + pad + 1, max(0, i - pad):i + pad + 1] = True

    # the plots in reach, by their grid index
    us = [p[0] * c + p[1] * s for p in [(0, 0), (SIZE, 0), (0, SIZE), (SIZE, SIZE)]]
    vs = [-p[0] * s + p[1] * c for p in [(0, 0), (SIZE, 0), (0, SIZE), (SIZE, SIZE)]]
    plots = 0
    flat_jobs = []
    for iu in range(int(min(us) // FARM_U) - 1, int(max(us) // FARM_U) + 1):
        for iv in range(int(min(vs) // FARM_V) - 1, int(max(vs) // FARM_V) + 1):
            cx, cy = xy((iu + 0.5) * FARM_U, (iv + 0.5) * FARM_V)
            if not (5 < cx < SIZE - 5 and 5 < cy < SIZE - 5) or float(G.sample(field, cx, cy)) < 0.5:
                continue
            k = int(kind[int(cy / CELL), int(cx / CELL)])
            plots += 1
            u0, v0 = iu * FARM_U, iv * FARM_V
            if k == GROVE:
                for a in np.arange(4.0, FARM_U - 3.0, 7.0):
                    for b in np.arange(3.5, FARM_V - 3.0, 6.5):
                        x, y = xy(u0 + a + rng.uniform(-0.6, 0.6), v0 + b + rng.uniform(-0.6, 0.6))
                        if float(G.sample(field, x, y)) < 0.6 or not free(x, y) or rng.random() < 0.08:
                            continue
                        key = str(rng.choice(["olive_a", "olive_b", "olive_c"], p=[0.45, 0.4, 0.15]))
                        out[key].append([round(x, 2), round(y, 2), round(float(G.sample(h, x, y)) - 0.1, 2),
                                         round(float(rng.uniform(-180, 180)), 1), round(float(rng.uniform(0.6, 0.85)), 3)])
                        mark(x, y)
            elif k == GREENHOUSE:
                # tunnels 14 m long, 7.5 m wide, in a block of two by three
                for a in (2.5 + 7.0, 2.5 + 7.0 + 15.0):
                    for b in (2.0 + 3.75, 2.0 + 3.75 + 8.3, 2.0 + 3.75 + 16.6):
                        pts = [xy(u0 + a + du, v0 + b + dv) for du in (-7.2, 0, 7.2) for dv in (-3.9, 0, 3.9)]
                        if any(float(G.sample(field, *p)) < 0.4 or not free(*p) for p in pts):
                            continue
                        zs = [float(G.sample(h, *p)) for p in pts]
                        if max(zs) - min(zs) > 4.5:  # pads are bulldozed out of the slope, but not deep ones
                            continue
                        x, y = xy(u0 + a, v0 + b)
                        z = float(np.mean(zs))
                        key = "greenhouse_a" if rng.random() < 0.65 else "greenhouse_b"
                        out[key].append([round(x, 2), round(y, 2), round(z, 2), round(facing_yaw(FARM_ANG + math.pi / 2), 1), 1.0])
                        flat_jobs.append((u0 + a, v0 + b, z))
                        for p in pts:
                            mark(*p, pad=4)
            elif k == STUBBLE:
                # round bales left where the baler dropped them, some gathered in a row, now and then a stack
                for _ in range(int(rng.integers(3, 14))):
                    x, y = xy(u0 + rng.uniform(3, FARM_U - 3), v0 + rng.uniform(3, FARM_V - 3))
                    if float(G.sample(field, x, y)) > 0.6 and free(x, y):
                        out["hay_round"].append([round(x, 2), round(y, 2), round(float(G.sample(h, x, y)) - 0.05, 2),
                                                 round(float(rng.uniform(-180, 180)), 1), round(float(rng.uniform(0.9, 1.1)), 3)])
                        mark(x, y)
                if rng.random() < 0.45:
                    x, y = xy(u0 + rng.uniform(4, FARM_U - 4), v0 + rng.uniform(4, FARM_V - 4))
                    if float(G.sample(field, x, y)) > 0.6 and free(x, y, 2):
                        out["hay_stack"].append([round(x, 2), round(y, 2), round(float(G.sample(h, x, y)) - 0.05, 2),
                                                 round(facing_yaw(FARM_ANG) + float(rng.uniform(-10, 10)), 1), 1.0])
                        mark(x, y, 3)
    # the ground levelled under each tunnel, eased out over 2.5 m
    X, Y = np.meshgrid(np.arange(h.shape[1]) * CELL, np.arange(h.shape[0]) * CELL)
    for uc, vc, z in flat_jobs:
        x, y = xy(uc, vc)
        i0, i1 = max(0, int((x - 14) / CELL)), min(h.shape[1], int((x + 14) / CELL))
        j0, j1 = max(0, int((y - 14) / CELL)), min(h.shape[0], int((y + 14) / CELL))
        xs, ys = X[j0:j1, i0:i1], Y[j0:j1, i0:i1]
        du = np.abs((xs * c + ys * s) - uc) - 7.3
        dv = np.abs((-xs * s + ys * c) - vc) - 4.0
        w = 1 - smoothstep(0.0, 2.5, np.maximum(du, dv))
        h[j0:j1, i0:i1] += w * (z - h[j0:j1, i0:i1])
    counts = {k: len(v) for k, v in out.items()}
    print(f"farmland: {plots} plots, {counts}")
    return out


def road_patches(rng, G, h, road):
    """Patched asphalt on the main road and the square: squares of newer, darker tarmac and grey old repairs,
    and long trench repairs along the edge. Rows [x, y, z, yaw, length, width, kind (0 new, 1 old)]."""
    out = []
    seg = np.linalg.norm(np.diff(road, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)])
    s = 2.0
    while s < cum[-1]:
        i = max(0, min(int(np.searchsorted(cum, s)) - 1, len(road) - 2))
        p = road[i]
        t = (road[i + 1] - road[i]) / max(seg[i], 1e-6)
        nrm = np.array([-t[1], t[0]])
        r = math.hypot(p[0] - CENTER[0], p[1] - CENTER[1])
        if 3 < p[0] < SIZE - 3 and 3 < p[1] < SIZE - 3 and rng.random() < (0.75 if r < 250 else 0.35):
            along = math.atan2(t[1], t[0])
            if rng.random() < 0.15:  # a trench filled along the road's edge
                ln, wd = float(rng.uniform(6, 16)), float(rng.uniform(0.45, 0.8))
                off = float(rng.choice([-1, 1])) * (ROAD_HALF - wd / 2 - 0.25)
            else:
                ln, wd = float(rng.uniform(0.8, 4.0)), float(rng.uniform(0.6, 2.6))
                off = float(rng.uniform(-(ROAD_HALF - wd / 2 - 0.2), ROAD_HALF - wd / 2 - 0.2))
            x, y = p + nrm * off
            yaw = facing_yaw(along + math.pi / 2) + float(rng.uniform(-6, 6))
            out.append([round(float(x), 2), round(float(y), 2), round(float(G.sample(h, x, y)), 3), round(yaw, 1),
                        round(ln, 2), round(wd, 2), int(rng.random() < 0.45)])
        s += float(rng.uniform(4, 11))
    for _ in range(14):
        a, rr = rng.uniform(0, 2 * math.pi), 20 * math.sqrt(rng.random())
        x, y = CENTER[0] + rr * math.cos(a), CENTER[1] + rr * math.sin(a)
        out.append([round(x, 2), round(y, 2), round(float(G.sample(h, x, y)), 3), round(float(rng.uniform(-180, 180)), 1),
                    round(float(rng.uniform(1, 3.5)), 2), round(float(rng.uniform(0.8, 2.4)), 2), int(rng.random() < 0.5)])
    print(f"road patches: {len(out)}")
    return out


def house_anchor(hs, tx, ty):
    """Where a cable meets a house: on its wall facing (tx, ty), at first- or second-floor height."""
    w, d = KIT[hs["kit"]]["w"], KIT[hs["kit"]]["d"]
    f = hs["f"]
    fx, fy = math.cos(f), math.sin(f)
    sx, sy = -fy, fx
    dx, dy = tx - hs["x"], ty - hs["y"]
    a, b = dx * fx + dy * fy, dx * sx + dy * sy  # along the front, along the side
    k = min((d / 2 + 0.15) / max(abs(a), 1e-6), (w / 2 + 0.15) / max(abs(b), 1e-6))
    z = hs["z"] + min(FLOORS.get(hs["kit"], 2) * 3.05 - 0.5, 6.6)
    return [round(hs["x"] + dx * k, 2), round(hs["y"] + dy * k, 2), round(z, 2)]


def house_cables(rng, houses, poles):
    """The tangle over the centre's streets: cables from the poles to the houses near them, and from house to
    house (a generator's line, a neighbour's feed), some in twos and threes."""
    out = []
    hs = [o for o in houses if o["kit"] not in ("church", "mosque") and math.hypot(o["x"] - CENTER[0], o["y"] - CENTER[1]) < 200]
    for p in poles:
        near = [o for o in hs if 6 < math.hypot(o["x"] - p[0], o["y"] - p[1]) < 26]
        rng.shuffle(near)
        for o in near[:3]:
            if rng.random() < 0.7:
                top = pole_top(p, float(rng.choice([-0.9, 0.0, 0.9])))
                top[2] -= float(rng.uniform(0.6, 1.4))
                out.append([*top, *house_anchor(o, p[0], p[1])])
    for i, a in enumerate(hs):
        r = math.hypot(a["x"] - CENTER[0], a["y"] - CENTER[1])
        others = sorted((math.hypot(b["x"] - a["x"], b["y"] - a["y"]), j) for j, b in enumerate(hs) if j > i)
        links = 0
        for dist, j in others:
            if dist > 30 or links >= (2 if r < 130 else 1):
                break
            if rng.random() > (0.75 if r < 130 else 0.35):
                continue
            b = hs[j]
            pa, pb = house_anchor(a, b["x"], b["y"]), house_anchor(b, a["x"], a["y"])
            if math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < 4:
                continue
            for k in range(int(rng.choice([1, 1, 2, 3]))):
                out.append([pa[0], pa[1], round(pa[2] - 0.3 * k, 2), pb[0], pb[1], round(pb[2] - 0.3 * k + float(rng.uniform(-0.4, 0.4)), 2)])
            links += 1
    print(f"house cables: {len(out)}")
    return out


def trees(rng, G, h, terrace, q, grade, olive_patch, forest, occ, rav, slope, houses):
    out = {k: [] for k in ("olive_a", "olive_b", "olive_c", "pine", "cypress", "boulder", "boulders", "shrub", "chair")}
    n = occ.shape[0]

    def free(x, y):
        i, j = int(round(x)), int(round(y))
        return 0 <= i < n and 0 <= j < n and not occ[j, i]

    def put(kind, x, y, scale, sink=0.0):
        z = float(G.sample(h, x, y)) - sink
        out[kind].append([round(x, 2), round(y, 2), round(z, 2), round(float(rng.uniform(-180, 180)), 1), round(scale, 3)])
        i, j = int(round(x)), int(round(y))
        occ[max(0, j - 1):j + 2, max(0, i - 1):i + 2] = True

    # olives in rows on the terraces, away from the risers
    spacing = 6.5
    for gy in np.arange(20, SIZE - 20, spacing):
        for gx in np.arange(20, SIZE - 20, spacing):
            x = gx + rng.uniform(-1.6, 1.6)
            y = gy + rng.uniform(-1.6, 1.6)
            t = float(G.sample(terrace, x, y))
            if t < 0.6 or float(G.sample(olive_patch, x, y)) < 0.5:
                continue
            qv = float(G.sample(q, x, y))
            fq = qv - math.floor(qv)
            if not free(x, y):
                continue
            # metres to the nearest riser, from the terrace's own run length
            gr = max(float(G.sample(grade, x, y)), 0.04)
            run_m = STEP / gr
            if min(fq, 1 - fq) * run_m < 2.4:
                continue
            kind = rng.choice(["olive_a", "olive_b", "olive_c"], p=[0.45, 0.4, 0.15])
            put(kind, x, y, float(rng.uniform(0.75, 1.1)), 0.1)
    # pines on the ridge and down the ravine sides
    for gy in np.arange(10, SIZE - 10, 7.0):
        for gx in np.arange(10, SIZE - 10, 7.0):
            x = gx + rng.uniform(-3, 3)
            y = gy + rng.uniform(-3, 3)
            p = float(G.sample(forest, x, y))
            if rng.random() > p * 0.85 or not free(x, y):
                continue
            put("pine", x, y, float(rng.uniform(0.8, 1.3)), 0.2)
    # cypresses beside houses and the church
    for hs in houses:
        w, d = KIT[hs["kit"]]["w"], KIT[hs["kit"]]["d"]
        count = 3 if hs["kit"] == "church" else (1 if rng.random() < 0.35 else 0) + (1 if rng.random() < 0.15 else 0)
        for c in range(count):
            f = hs["f"] + math.pi + rng.uniform(-1.2, 1.2)
            r = 0.5 * math.hypot(w, d) + rng.uniform(2.5, 5)
            x, y = hs["x"] + r * math.cos(f), hs["y"] + r * math.sin(f)
            if free(x, y):
                put("cypress", x, y, float(rng.uniform(0.8, 1.25)), 0.1)
    # boulders on the steep and rocky ground
    for _ in range(2600):
        x, y = rng.uniform(15, SIZE - 15, 2)
        s = float(G.sample(slope, x, y))
        if s < 0.6 and float(G.sample(rav, x, y)) > 40:
            continue
        if not free(x, y):
            continue
        put("boulder" if rng.random() < 0.6 else "boulders", x, y, float(rng.uniform(0.4, 1.4)), 0.35)
    # shrubs on the open slopes
    for _ in range(9000):
        x, y = rng.uniform(15, SIZE - 15, 2)
        if float(G.sample(terrace, x, y)) > 0.6 and float(G.sample(olive_patch, x, y)) > 0.5:
            continue
        if not free(x, y):
            continue
        put("shrub", x, y, float(rng.uniform(0.8, 2.2)), 0.05)
    # white plastic chairs by some front doors
    for hs in houses:
        if hs["kit"] == "church" or rng.random() > 0.3:
            continue
        d = KIT[hs["kit"]]["d"]
        f = hs["f"]
        for c in range(int(rng.integers(1, 4))):
            side = rng.uniform(-3, 3)
            x = hs["x"] + math.cos(f) * (d / 2 + 1.6) + math.sin(f) * side
            y = hs["y"] + math.sin(f) * (d / 2 + 1.6) - math.cos(f) * side
            z = hs["z"]
            out["chair"].append([round(x, 2), round(y, 2), round(z, 2), round(facing_yaw(f) + float(rng.uniform(-40, 40)), 1), 1.0])
    return out


def power_lines(rng, G, h, road, road_z):
    """Poles beside the main road every ~38 m, and the sagging cables between them."""
    poles = []
    seg = np.linalg.norm(np.diff(road, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)])
    s = 10.0
    while s < cum[-1]:
        i = max(0, min(int(np.searchsorted(cum, s)) - 1, len(road) - 2))
        p = road[i]
        t = (road[i + 1] - road[i]) / max(seg[i], 1e-6)
        n = np.array([-t[1], t[0]])
        x, y = p + n * (ROAD_HALF + 2.3)
        if 3 < x < SIZE - 3 and 3 < y < SIZE - 3:
            z = float(G.sample(h, x, y))
            f = math.atan2(t[1], t[0])
            poles.append([round(float(x), 2), round(float(y), 2), round(z, 2), round(facing_yaw(f), 1)])
        s += rng.uniform(34, 42)
    wires = []
    for a, b in zip(poles[:-1], poles[1:]):
        if math.hypot(a[0] - b[0], a[1] - b[1]) > 60:
            continue
        for k, off in enumerate((-0.9, 0.0, 0.9)):
            pa = pole_top(a, off)
            pb = pole_top(b, off)
            wires.append([*pa, *pb])
    return poles, wires


POLE_HEIGHT = 9.0


def pole_top(p, off):
    """Where a cable hangs on the pole's cross-arm: off metres along the arm."""
    yaw = math.radians(-p[3])  # back to the village frame direction the road runs
    # the cross-arm runs across the road
    ax, ay = -math.sin(yaw), math.cos(yaw)
    return [round(p[0] + ax * off, 2), round(p[1] + ay * off, 2), round(p[2] + POLE_HEIGHT - 0.35, 2)]


def tour_cameras(G, h, start, houses=(), cars=()):
    """Viewpoints for the screenshot tour: [name, x, y, z, yaw, pitch] (Unreal yaw and pitch, degrees)."""
    def cam(name, x, y, above, look_x, look_y, look_z_above):
        z = float(G.sample(h, x, y)) + above
        lz = float(G.sample(h, look_x, look_y)) + look_z_above
        dx, dy, dz = look_x - x, look_y - y, lz - z
        f = math.atan2(dy, dx)
        yaw = math.degrees(math.atan2(math.cos(f), math.sin(f)))  # Unreal yaw of a camera looking along f
        pitch = math.degrees(math.atan2(dz, math.hypot(dx, dy)))
        return dict(name=name, x=round(x, 2), y=round(y, 2), z=round(z, 2), yaw=round(yaw, 2), pitch=round(pitch, 2))

    cx, cy = CENTER
    extra = []
    # a house's steps up to its door, seen from out in front and to the side the flight runs down to
    steps = [hs for hs in houses if hs.get("stair") and hs["stair"]["kind"] == "side" and 9 <= hs["stair"]["n"] <= 16]
    if steps:
        hs = min(steps, key=lambda o: abs(math.hypot(o["x"] - cx, o["y"] - cy) - 90))
        d, f, sd = KIT[hs["kit"]]["d"], hs["f"], hs["stair"]["side"]
        fx, fy, sx, sy = math.cos(f), math.sin(f), -math.sin(f) * sd, math.cos(f) * sd
        door = (hs["x"] + fx * d / 2, hs["y"] + fy * d / 2)
        extra.append(cam("09_steps", door[0] + fx * 10 + sx * 5, door[1] + fy * 10 + sy * 5, 3.0,
                         door[0] + sx * 2, door[1] + sy * 2, 1.0))
    # a farmer's pickup at the roadside, from its front quarter
    picks = [c for c in cars if c[4] in (2, 5)]
    if picks:
        c = min(picks, key=lambda o: math.hypot(o[0] - cx, o[1] - cy))
        hd = -math.radians(c[3])
        extra.append(cam("09_pickup", c[0] + 5.5 * math.cos(hd + 0.7), c[1] + 5.5 * math.sin(hd + 0.7), 1.7, c[0], c[1], 0.6))
    # a truck and a 4x4 the same way
    for tag, ks, r in (("09_truck", (8, 9, 10), 7.5), ("09_suv", (6, 7), 5.5)):
        picks = [c for c in cars if c[4] in ks]
        if picks:
            c = min(picks, key=lambda o: math.hypot(o[0] - cx, o[1] - cy))
            hd = -math.radians(c[3])

            def clear(a, c=c, r=r):
                # how far the camera stands from the nearest house wall (roughly): the open side of the road wins
                px, py = c[0] + r * math.cos(a), c[1] + r * math.sin(a)
                return min(math.hypot(px - o["x"], py - o["y"]) - max(KIT[o["kit"]]["w"], KIT[o["kit"]]["d"]) / 2 for o in houses)
            a = max((hd + 0.7, hd - 0.7, hd + math.pi - 0.7, hd + math.pi + 0.7), key=clear)
            extra.append(cam(tag, c[0] + r * math.cos(a), c[1] + r * math.sin(a), 2.0, c[0], c[1], 0.9))
    # a storey under a house on the slope, from below its door
    under = [hs for hs in houses if hs.get("basement")]
    if under:
        hs = min(under, key=lambda o: math.hypot(o["x"] - cx, o["y"] - cy))
        d, f, xd = KIT[hs["kit"]]["d"], hs["f"], hs["basement"]["xd"]
        fx, fy = math.cos(f), math.sin(f)
        door = (hs["x"] + fx * d / 2 - math.sin(f) * xd, hs["y"] + fy * d / 2 + math.cos(f) * xd)
        extra.append(cam("09_basement", door[0] + fx * 11 - fy * 3, door[1] + fy * 11 + fx * 3, 2.0, door[0], door[1], 0.5))
    return [
        cam("01_square", cx - 14, cy - 6, 1.6, cx + 36, cy - 4, 8),
        cam("02_over_village", cx - 230, cy - 120, 70, cx + 20, cy + 20, 0),
        cam("03_fpv_low", cx - 60, cy + 40, 6, cx - 200, cy + 10, -10),
        cam("04_terraces", 300, 700, 12, 430, 760, 0),
        cam("05_aerial", cx + 260, cy - 60, 160, cx - 120, cy + 20, 0),
        cam("06_ravine", 380, 205, 25, 620, 230, 10),
        cam("07_ridge", 880, 760, 30, 560, 540, 0),
        cam("08_farms", cx + 160, cy - 330, 45, cx - 20, cy - 120, 0),
    ] + extra




# ------------------------------------------------------------------ files


def write_png(path, arr, bits):
    arr = np.ascontiguousarray(arr)
    hgt, wid = arr.shape
    if bits == 16:
        raw = arr.astype(">u2").tobytes()
        row = wid * 2
    else:
        raw = arr.astype(np.uint8).tobytes()
        row = wid
    data = b"".join(b"\x00" + raw[i * row:(i + 1) * row] for i in range(hgt))

    def chunk(kind, payload):
        c = struct.pack(">I", len(payload)) + kind + payload
        return c + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", wid, hgt, bits, 0, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(data, 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def draw_preview(path, h, wt, layout):
    from PIL import Image, ImageDraw

    s = 2  # 1 m per pixel
    hh = h[::s, ::s]
    gy, gx = np.gradient(hh, 1.0)
    light = np.clip(0.55 + 0.9 * (-gx * 0.7 + gy * 0.5) / np.sqrt(1 + gx * gx + gy * gy), 0, 1)
    colours = dict(grass=(196, 178, 128), scrub=(160, 140, 100), soil=(150, 80, 50), rock=(205, 200, 190),
                   road=(60, 60, 60), gravel=(170, 160, 140), forest=(60, 80, 50))
    rgb = np.zeros(hh.shape + (3,))
    tot = sum(w[::s, ::s] for w in wt.values()) + 1e-6
    for name, w in wt.items():
        rgb += (w[::s, ::s] / tot)[..., None] * np.array(colours[name])
    band = (np.floor(hh / 10) % 2) * 0.06
    rgb = rgb * (light[..., None] * 0.85 + 0.15) * (1 - band[..., None])
    img = Image.fromarray(np.clip(rgb[::-1], 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    N = img.size[1]

    def P(x, y):
        return (x, N - 1 - y)

    for wl in layout["scatter"]["wall"]:
        d.point(P(wl[0], wl[1]), fill=(240, 230, 210))
    tree_col = dict(olive_a=(90, 110, 60), olive_b=(90, 110, 60), olive_c=(90, 110, 60), pine=(30, 60, 30), cypress=(10, 40, 20))
    for kind, col in tree_col.items():
        for t in layout["scatter"][kind]:
            x, y = P(t[0], t[1])
            d.ellipse([x - 1.5, y - 1.5, x + 1.5, y + 1.5], fill=col)
    for hs in layout["houses"]:
        k = KIT[hs["kit"]]
        pts = [P(*p) for p in house_corners(hs["x"], hs["y"], hs["f"], k["w"], k["d"])]
        col = (200, 90, 60) if hs["kit"].startswith("stone") else (235, 235, 225) if hs["kit"].startswith("conc") else (120, 170, 220) if hs["kit"].startswith("shop") else (255, 220, 120)
        d.polygon(pts, fill=col, outline=(40, 40, 40))
        fx, fy = math.cos(hs["f"]), math.sin(hs["f"])
        d.line([P(hs["x"], hs["y"]), P(hs["x"] + fx * 6, hs["y"] + fy * 6)], fill=(0, 0, 0))
    for p in layout["poles"]:
        x, y = P(p[0], p[1])
        d.rectangle([x - 1, y - 1, x + 1, y + 1], fill=(20, 20, 20))
    for c in layout["tour"]:
        x, y = P(c["x"], c["y"])
        d.ellipse([x - 4, y - 4, x + 4, y + 4], outline=(255, 0, 255), width=2)
        d.text((x + 5, y - 5), c["name"][:2], fill=(255, 0, 255))
    img.save(path)


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    build(args[0] if args else "village_out", preview="--preview" in sys.argv)
