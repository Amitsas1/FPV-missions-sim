"""
Pictures for the house interiors that no scan library has: Levantine cement tiles, painted ceilings,
stained glass, mother-of-pearl inlay, rugs, Iznik tiles, floral cloth. Drawn with numpy only (no Blender),
so `python interior_tex.py <dir>` previews them anywhere.

Each function returns an (h, w, 3) array of linear colours 0..1; write_all() encodes them to sRGB PNGs.
The tiling ones repeat seamlessly; the others are laid once over a face (UVs 0..1).
"""

import math
import os
import struct
import sys
import zlib

import numpy as np


def srgb(c):
    """A colour written as sRGB bytes (as picked from a photo) to linear."""
    c = np.asarray(c, dtype=np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def write_png(path, lin):
    rgb = np.clip(lin, 0, 1)
    rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055)
    px = np.round(rgb * 255).astype(np.uint8)
    h, w = px.shape[:2]
    raw = b"".join(b"\x00" + px[i].tobytes() for i in range(h))

    def chunk(kind, payload):
        c = struct.pack(">I", len(payload)) + kind + payload
        return c + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


# ---------------------------------------------------------------- noise


def value_noise(n, cells, seed, periodic=True):
    """Smooth noise on an n x n grid, `cells` lattice cells across; periodic so it tiles."""
    rng = np.random.default_rng(seed)
    lat = rng.random((cells + 1, cells + 1))
    if periodic:
        lat[-1, :] = lat[0, :]
        lat[:, -1] = lat[:, 0]
    t = np.arange(n) / n * cells
    i = np.floor(t).astype(int)
    f = t - i
    f = f * f * (3 - 2 * f)
    a = lat[i][:, i] * (1 - f)[None, :] + lat[i][:, i + 1] * f[None, :]
    b = lat[i + 1][:, i] * (1 - f)[None, :] + lat[i + 1][:, i + 1] * f[None, :]
    return a * (1 - f)[:, None] + b * f[:, None]


def fbm(n, base, octaves, seed):
    out = np.zeros((n, n))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * value_noise(n, base * 2 ** o, seed + o)
        tot += amp
        amp *= 0.5
    return out / tot


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def paint(img, mask, col):
    """Lays a colour over img where mask (0..1) says."""
    img[:] = img * (1 - mask[..., None]) + np.asarray(col)[None, None, :] * mask[..., None]


def aa(d, px):
    """A soft-edged mask from a signed distance (negative inside), px wide."""
    return np.clip(0.5 - d / px, 0, 1)


# ---------------------------------------------------------------- floors


def cement_tiles(n=1024, tiles=4, palette="warm", seed=1):
    """Encaustic cement tiles, 20 cm each (4 x 4 per picture = 80 cm): a star in a ring, quarter
    circles in the corners that make circles across the joints, a thin border; worn and a little uneven."""
    pal = {
        # cream ground, terracotta star, brown ring and corners, grey-blue accents (as in old Beirut floors)
        "warm": dict(bg=(222, 208, 180), star=(150, 72, 46), ring=(96, 66, 46), corner=(122, 88, 60), dot=(84, 98, 104), line=(96, 66, 46)),
        "grey": dict(bg=(214, 210, 200), star=(60, 62, 64), ring=(128, 122, 112), corner=(82, 84, 86), dot=(156, 70, 52), line=(70, 70, 70)),
        "blue": dict(bg=(226, 220, 204), star=(52, 82, 118), ring=(168, 146, 102), corner=(64, 96, 128), dot=(176, 88, 58), line=(64, 92, 124)),
    }[palette]
    pal = {k: srgb(v) for k, v in pal.items()}
    t = n // tiles
    yy, xx = np.mgrid[0:t, 0:t]
    s = (xx + 0.5) / t * 2 - 1  # -1..1 across one tile
    u = (yy + 0.5) / t * 2 - 1
    px = 2.0 / t
    r = np.hypot(s, u)
    ang = np.arctan2(u, s)
    tile = np.zeros((t, t, 3)) + pal["bg"]
    # corner quarter circles (whole circles across four tiles)
    rc = np.hypot(1 - np.abs(s), 1 - np.abs(u))
    paint(tile, aa(rc - 0.42, px), pal["corner"])
    paint(tile, aa(np.abs(rc - 0.3) - 0.035, px), pal["bg"])
    paint(tile, aa(rc - 0.12, px), pal["dot"])
    # a ring
    paint(tile, aa(np.abs(r - 0.62) - 0.05, px), pal["ring"])
    # an eight-pointed star: two squares, one turned 45 degrees
    sq1 = np.maximum(np.abs(s), np.abs(u)) - 0.36
    sq2 = (np.abs(s) + np.abs(u)) / math.sqrt(2) - 0.36
    paint(tile, aa(np.minimum(sq1, sq2), px), pal["star"])
    # a flower of eight petals inside the star
    petal = r - (0.2 + 0.06 * np.cos(8 * ang))
    paint(tile, aa(petal, px), pal["bg"])
    paint(tile, aa(r - 0.07, px), pal["dot"])
    # little diamonds on the ring's axes
    for a in range(4):
        cx, cy = math.cos(a * math.pi / 2) * 0.82, math.sin(a * math.pi / 2) * 0.82
        paint(tile, aa((np.abs(s - cx) + np.abs(u - cy)) - 0.09, px), pal["star"])
    # the border line just inside the edge
    edge = np.maximum(np.abs(s), np.abs(u))
    paint(tile, aa(np.abs(edge - 0.93) - 0.012, px), pal["line"])
    img = np.tile(tile, (tiles, tiles, 1))
    rng = np.random.default_rng(seed)
    # each tile its own shade, worn patches, fine grain, dark joints
    for i in range(tiles):
        for j in range(tiles):
            img[i * t:(i + 1) * t, j * t:(j + 1) * t] *= rng.uniform(0.93, 1.05)
    wear = fbm(n, 4, 4, seed + 3)
    grain = fbm(n, 64, 2, seed + 4)
    img *= (0.88 + 0.16 * wear)[..., None] * (0.95 + 0.08 * grain)[..., None]
    img = img * (1 - 0.25 * smooth(0.62, 0.8, wear)[..., None]) + srgb((205, 196, 176)) * 0.25 * smooth(0.62, 0.8, wear)[..., None]
    g = np.arange(n) % t
    joint = ((g < 2) | (g > t - 3)).astype(float)
    joint = np.maximum(joint[None, :], joint[:, None])
    paint(img, joint * 0.8, srgb((70, 64, 56)))
    return img


def marble(n=1024, base=(236, 233, 226), vein=(140, 134, 128), seed=7, cells=3):
    """White marble with soft grey veins (tiles seamlessly)."""
    w = fbm(n, cells, 6, seed)
    w2 = fbm(n, cells * 2, 5, seed + 9)
    yy, xx = np.mgrid[0:n, 0:n] / n
    v = np.sin((xx * 2 + yy * 1) * 2 * math.pi + w * 9.0)
    veins = smooth(0.9, 1.0, 1 - np.abs(v)) * (0.4 + 0.6 * w2)
    fine = smooth(0.97, 1.0, 1 - np.abs(np.sin((xx * 3 - yy * 2) * 2 * math.pi + w2 * 14)))
    img = np.zeros((n, n, 3)) + srgb(base)
    img *= (0.93 + 0.1 * w)[..., None]
    paint(img, np.clip(veins * 0.75 + fine * 0.35, 0, 1), srgb(vein))
    return img


def floor_border(n=1024, h=128, seed=2):
    """A 40 cm-wide strip of marble inlay: interlaced dark and red stones on white (repeats along u)."""
    t = h
    yy, xx = np.mgrid[0:t, 0:n]
    s = ((xx % t) + 0.5) / t * 2 - 1
    u = (yy + 0.5) / t * 2 - 1
    px = 2.0 / t
    img = np.zeros((t, n, 3)) + srgb((232, 228, 218))
    paint(img, aa(np.abs(np.abs(u) - 0.86) - 0.05, px), srgb((72, 66, 62)))
    d = np.abs(s) + np.abs(u) * 1.0 - 0.72
    paint(img, aa(d, px), srgb((158, 72, 60)))
    paint(img, aa(np.abs(s) + np.abs(u) - 0.45, px), srgb((236, 230, 220)))
    paint(img, aa(np.maximum(np.abs(s), np.abs(u)) - 0.18, px), srgb((60, 70, 74)))
    # half diamonds between them, in grey
    s2 = (((xx + t // 2) % t) + 0.5) / t * 2 - 1
    paint(img, aa(np.abs(s2) * 1.6 + np.abs(np.abs(u) - 0.55) * 3 - 0.5, px), srgb((120, 118, 112)))
    img *= (0.94 + 0.1 * fbm(n, 8, 3, seed)[:t, :])[..., None]
    return img


# ---------------------------------------------------------------- ceilings


def painted_ceiling(n=1024, scheme="teal", damage=0.0, seed=5):
    """A painted ceiling panel laid once over a room's ceiling: a frame of scrolls, corner fans and a central
    rosette on a ground of small stars, as in the old houses of Beirut and the mountain."""
    pal = {
        "teal": dict(ground=(226, 214, 186), band=(58, 112, 118), gold=(186, 150, 82), red=(150, 62, 52), dark=(40, 64, 70), star=(200, 186, 150)),
        "blue": dict(ground=(70, 118, 182), band=(232, 226, 210), gold=(196, 160, 90), red=(170, 70, 60), dark=(36, 62, 110), star=(96, 142, 198)),
        "cream": dict(ground=(232, 224, 204), band=(200, 182, 140), gold=(178, 146, 86), red=(132, 80, 60), dark=(120, 100, 70), star=(214, 204, 180)),
    }[scheme]
    pal = {k: srgb(v) for k, v in pal.items()}
    yy, xx = np.mgrid[0:n, 0:n]
    s = (xx + 0.5) / n * 2 - 1
    u = (yy + 0.5) / n * 2 - 1
    px = 2.0 / n
    img = np.zeros((n, n, 3)) + pal["ground"]
    # the field: a lattice of small eight-pointed stars
    k = 14
    fs = ((s + 1) * k / 2) % 1 * 2 - 1
    fu = ((u + 1) * k / 2) % 1 * 2 - 1
    star = np.minimum(np.maximum(np.abs(fs), np.abs(fu)) - 0.3, (np.abs(fs) + np.abs(fu)) / math.sqrt(2) - 0.3)
    paint(img, aa(star, px * k) * 0.85, pal["star"])
    edge = np.maximum(np.abs(s), np.abs(u))
    # the frame: a broad band with a running scroll, gold lines either side
    band = aa(np.abs(edge - 0.86) - 0.075, px)
    paint(img, band, pal["band"])
    along = np.where(np.abs(s) > np.abs(u), u, s)
    across = (edge - 0.86) / 0.075
    scroll = np.abs(across - 0.55 * np.sin(along * 26)) - 0.18
    paint(img, aa(scroll, px * 14) * band, pal["gold"])
    leaf = np.hypot(((along * 26 / math.pi) % 2) - 1, across * 1.4) - 0.3
    paint(img, aa(leaf, px * 14) * band, pal["red"])
    for e in (0.775, 0.945):
        paint(img, aa(np.abs(edge - e) - 0.006, px), pal["gold"])
    paint(img, aa(np.abs(edge - 0.985) - 0.015, px), pal["dark"])
    # corner fans
    for cx in (-0.7, 0.7):
        for cy in (-0.7, 0.7):
            dx, dy = s - cx, u - cy
            rr = np.hypot(dx, dy)
            aa_ = np.arctan2(dy, dx)
            fan = rr - (0.11 + 0.03 * np.cos(10 * aa_))
            paint(img, aa(fan, px), pal["band"])
            paint(img, aa(rr - 0.05, px), pal["gold"])
            paint(img, aa(np.abs(rr - 0.16) - 0.008, px), pal["gold"])
    # the rosette
    r = np.hypot(s, u)
    a = np.arctan2(u, s)
    paint(img, aa(r - 0.42, px), pal["ground"])
    paint(img, aa(np.abs(r - 0.42) - 0.012, px), pal["gold"])
    paint(img, aa(r - (0.34 + 0.05 * np.cos(16 * a)), px), pal["band"])
    paint(img, aa(r - (0.26 + 0.04 * np.cos(12 * a + 0.3)), px), pal["ground"])
    petals = r - (0.13 + 0.11 * np.abs(np.cos(4 * a)) ** 0.6)
    paint(img, aa(petals, px), pal["red"])
    paint(img, aa(np.abs(r - 0.2) - 0.008, px), pal["gold"])
    paint(img, aa(r - 0.07, px), pal["gold"])
    paint(img, aa(r - 0.035, px), pal["dark"])
    # age: soot toward the middle, slight fading, hairline cracks
    w = fbm(n, 6, 5, seed)
    img *= (0.9 + 0.12 * w)[..., None] * (1 - 0.12 * smooth(0.6, 0.0, r))[..., None]
    if damage > 0:
        # flaked paint showing grey plaster, water stains
        flake = smooth(0.62 - 0.25 * damage, 0.66 - 0.25 * damage, fbm(n, 9, 5, seed + 1))
        stain = smooth(0.55, 0.8, fbm(n, 3, 4, seed + 2)) * damage
        img = img * (1 - 0.35 * stain[..., None]) + srgb((120, 104, 80)) * 0.35 * stain[..., None]
        paint(img, flake * min(1, damage * 1.3), srgb((168, 164, 156)) * (0.8 + 0.3 * fbm(n, 40, 2, seed + 3))[..., None])
    return img


def stained_glass(w=512, h=1024, seed=3):
    """Leaded stained glass for one tall window: lozenges up the sides, an eight-pointed star rose in the
    middle, red, green, blue, amber and clear panes in lead cames (laid once, UVs 0..1)."""
    yy, xx = np.mgrid[0:h, 0:w]
    s = (xx + 0.5) / w * 2 - 1  # -1..1 across
    v = (yy + 0.5) / h  # 0 (top) .. 1 (bottom)
    px = 2.0 / w
    cols = [srgb(c) for c in ((196, 34, 30), (30, 150, 60), (40, 70, 190), (236, 176, 30), (236, 230, 200), (150, 30, 120))]
    img = np.zeros((h, w, 3)) + cols[4]
    lead = np.zeros((h, w))
    rng = np.random.default_rng(seed)
    # a grid of lozenges over the whole light
    gx, gy = 3, 9
    a = (s + 1) / 2 * gx
    b = v * gy
    du = (a + b) % 1
    dv = (a - b) % 1
    cell = (np.floor(a + b) * 7 + np.floor(a - b) * 13).astype(int)
    pal_idx = rng.integers(0, 4, 512)
    img = np.array(cols)[pal_idx[cell % 512]]
    lead = np.maximum(lead, aa(np.minimum(np.minimum(du, 1 - du), np.minimum(dv, 1 - dv)) - 0.02, 0.01))
    # a clear-and-amber rose with an eight-pointed star in the middle third
    cy = 0.5
    r = np.hypot(s, (v - cy) * h / w * 1.0)
    an = np.arctan2((v - cy), s / (h / w))
    rose = r < 0.85
    img[rose] = cols[4]
    ringm = (r > 0.62) & rose
    seg = (np.floor((an + math.pi) / (2 * math.pi) * 12)).astype(int)
    img[ringm] = np.array([cols[0], cols[3]])[seg[ringm] % 2]
    lead = np.where(rose, 0, lead)
    lead = np.maximum(lead, aa(np.abs(r - 0.85) - 0.018, px))
    lead = np.maximum(lead, aa(np.abs(r - 0.62) - 0.012, px))
    lead = np.maximum(lead, aa(np.abs(((an + math.pi) / (2 * math.pi) * 12) % 1 - 0.5) * r * 0.52 - 0.0 - 0.006, px) * ringm)
    sq1 = np.maximum(np.abs(s), np.abs((v - cy) * h / w)) - 0.36
    sq2 = (np.abs(s) + np.abs((v - cy) * h / w)) / math.sqrt(2) - 0.36
    st = np.minimum(sq1, sq2)
    img[st < 0] = cols[2]
    img[(st < 0) & (r < 0.18)] = cols[3]
    lead = np.maximum(lead, aa(np.abs(st) - 0.012, px))
    lead = np.maximum(lead, aa(np.abs(r - 0.18) - 0.01, px) * (st < 0))
    # the frame of the light
    lead = np.maximum(lead, aa(np.minimum(np.minimum(np.abs(s + 1), np.abs(s - 1)), np.minimum(v, 1 - v) * h / w * 2) - 0.03, px))
    # cathedral glass: uneven thickness
    img = img * (0.75 + 0.4 * fbm(w, 12, 3, seed + 5)[np.minimum(yy, w - 1) % w, xx][..., None])
    paint(img, lead, srgb((20, 20, 18)))
    return img


# ---------------------------------------------------------------- furniture


def inlay(n=512, seed=4):
    """Damascene mother-of-pearl inlay: pale shell stars and lines in dark walnut (tiles every 25 cm)."""
    yy, xx = np.mgrid[0:n, 0:n]
    k = 2
    s = ((xx + 0.5) / n * k) % 1 * 2 - 1
    u = ((yy + 0.5) / n * k) % 1 * 2 - 1
    px = 2.0 * k / n
    wood = srgb((62, 38, 24)) * (0.8 + 0.4 * fbm(n, 6, 4, seed))[..., None]
    img = wood.copy()
    shell = srgb((236, 230, 214)) * (0.85 + 0.25 * fbm(n, 30, 2, seed + 1))[..., None]
    r = np.hypot(s, u)
    sq1 = np.maximum(np.abs(s), np.abs(u)) - 0.5
    sq2 = (np.abs(s) + np.abs(u)) / math.sqrt(2) - 0.5
    star = np.minimum(sq1, sq2)
    m = aa(np.abs(star) - 0.05, px)
    m = np.maximum(m, aa(np.abs(r - 0.25) - 0.04, px))
    m = np.maximum(m, aa(r - 0.08, px))
    # interlace lines from star to star
    m = np.maximum(m, aa(np.minimum(np.abs(np.abs(s) - np.abs(u)), 1) - 0.035, px) * (r > 0.7))
    edge = np.maximum(np.abs(s), np.abs(u))
    m = np.maximum(m, aa(np.abs(edge - 0.97) - 0.03, px))
    img = img * (1 - m[..., None]) + shell * m[..., None]
    return img


def rug(w=1024, h=1536, kind="persian", seed=6):
    """A rug laid once over its own face: borders and a medallion (persian), stripes and lozenges (kilim),
    or plain woven jute with a dark edge."""
    yy, xx = np.mgrid[0:h, 0:w]
    s = (xx + 0.5) / w * 2 - 1
    u = (yy + 0.5) / h * 2 - 1
    asp = h / w
    px = 2.0 / w
    weave = (0.9 + 0.1 * np.sin(xx * 1.7) * np.sin(yy * 1.7))
    if kind == "jute":
        base = srgb((176, 150, 108))
        img = np.zeros((h, w, 3)) + base
        rows = np.sin(yy * 0.9) * 0.5 + 0.5
        img *= (0.8 + 0.25 * rows * (0.7 + 0.3 * np.sin(xx * 0.45)))[..., None]
        edge = np.minimum(1 - np.abs(s), (1 - np.abs(u)) * asp)
        paint(img, aa(edge - 0.06, px) - aa(edge - 0.03, px), srgb((70, 56, 40)))
        img *= (0.92 + 0.12 * fbm(w, 8, 3, seed)[np.minimum(yy, w - 1) % w, xx])[..., None]
        return img
    if kind == "kilim":
        cols = [srgb(c) for c in ((196, 182, 150), (44, 64, 96), (150, 62, 44), (90, 110, 120), (220, 206, 176))]
        band = np.floor((u + 1) / 2 * 18).astype(int)
        img = np.array(cols)[np.array([0, 1, 0, 4, 2, 4, 0, 3, 0, 1, 0, 3, 0, 4, 2, 4, 0, 1])[np.clip(band, 0, 17)]]
        fv = ((u + 1) / 2 * 18) % 1
        loz = np.abs(((s + 1) * 4) % 1 - 0.5) * 2 + np.abs(fv - 0.5) * 2 - 0.7
        paint(img, aa(loz, px * 6) * (band % 3 == 1), cols[4])
        edge = np.minimum(1 - np.abs(s), (1 - np.abs(u)) * asp)
        paint(img, aa(edge - 0.04, px), cols[1])
        img *= weave[..., None] * (0.9 + 0.15 * fbm(w, 6, 3, seed)[np.minimum(yy, w - 1) % w, xx])[..., None]
        return img
    red, navy, cream, gold, green = (srgb(c) for c in ((128, 26, 28), (28, 36, 70), (224, 206, 170), (186, 140, 70), (40, 80, 70)))
    img = np.zeros((h, w, 3)) + red
    edge = np.minimum(1 - np.abs(s), (1 - np.abs(u)) * asp)
    paint(img, aa(edge - 0.2, px) * 0 + (edge < 0.2), navy)
    # a scroll in the main border
    t = np.where(np.abs(s) > 1 - 0.2, u * asp, s)
    scr = np.abs((edge - 0.1) / 0.1 - 0.5 * np.sin(t * 22)) - 0.2
    paint(img, aa(scr, px * 10) * (edge < 0.2), gold)
    for e in (0.2, 0.22, 0.05):
        paint(img, aa(np.abs(edge - e) - 0.008, px), cream)
    # field: small flowers in a lattice
    fs = ((s + 1) * 6) % 1 * 2 - 1
    fu = ((u + 1) * 6 * asp) % 1 * 2 - 1
    fl = np.hypot(fs, fu) - (0.25 + 0.08 * np.cos(6 * np.arctan2(fu, fs)))
    paint(img, aa(fl, px * 12) * (edge > 0.25), navy)
    paint(img, aa(np.hypot(fs, fu) - 0.08, px * 12) * (edge > 0.25), cream)
    # the medallion
    md = np.abs(s) / 0.55 + np.abs(u * asp) / 0.85
    rr = np.hypot(s / 0.55, u * asp / 0.85)
    paint(img, aa(md - 1, px * 2), navy)
    paint(img, aa(md - 0.86, px * 2), cream)
    paint(img, aa(rr - (0.45 + 0.08 * np.cos(12 * np.arctan2(u * asp / 0.85, s / 0.55))), px * 2), red)
    paint(img, aa(rr - 0.18, px * 2), green)
    paint(img, aa(rr - 0.08, px * 2), gold)
    # corner quarter medallions
    cr = np.hypot((1 - np.abs(s)) / 0.55, (1 - np.abs(u)) * asp / 0.85) - 0.55
    paint(img, aa(cr, px * 2) * (edge > 0.22), navy)
    img *= weave[..., None]
    img *= (0.85 + 0.2 * fbm(w, 6, 4, seed)[np.minimum(yy, w - 1) % w, xx])[..., None]
    return img


def iznik(n=512, seed=8):
    """Iznik-style tiles, 20 cm (2 x 2 per picture): cobalt and turquoise flowers on white."""
    k = 2
    yy, xx = np.mgrid[0:n, 0:n]
    s = ((xx + 0.5) / n * k) % 1 * 2 - 1
    u = ((yy + 0.5) / n * k) % 1 * 2 - 1
    px = 2.0 * k / n
    white, cobalt, turq, red = (srgb(c) for c in ((236, 236, 228), (28, 52, 140), (40, 140, 150), (176, 52, 40)))
    img = np.zeros((n, n, 3)) + white
    r = np.hypot(s, u)
    a = np.arctan2(u, s)
    paint(img, aa(r - (0.34 + 0.12 * np.cos(8 * a)), px), cobalt)
    paint(img, aa(r - (0.2 + 0.05 * np.cos(8 * a + math.pi / 8)), px), turq)
    paint(img, aa(r - 0.07, px), red)
    # saz leaves from the corners
    for cx, cy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        dx, dy = s - cx, u - cy
        rot = math.atan2(-cy, -cx)
        along = dx * math.cos(rot) + dy * math.sin(rot)
        acr = -dx * math.sin(rot) + dy * math.cos(rot)
        leaf = np.abs(acr) - 0.16 * np.sin(np.clip(along / 0.75, 0, 1) * math.pi) + 0.01
        paint(img, aa(leaf, px) * (along > 0), cobalt)
        paint(img, aa(np.abs(acr) - 0.012, px) * (along > 0.05) * (along < 0.7), turq)
    edge = np.maximum(np.abs(s), np.abs(u))
    paint(img, aa(np.abs(edge - 0.985) - 0.015, px), srgb((150, 150, 140)))
    img *= (0.94 + 0.08 * fbm(n, 10, 3, seed))[..., None]
    return img


def floral_cloth(n=512, seed=9):
    """Cotton print for floor mattresses and cushions: pink and rust flowers, green leaves on cream (repeats every 40 cm)."""
    yy, xx = np.mgrid[0:n, 0:n]
    img = np.zeros((n, n, 3)) + srgb((222, 200, 176))
    rng = np.random.default_rng(seed)
    px = 1.0
    for _ in range(46):
        cx, cy = rng.uniform(0, n, 2)
        rad = rng.uniform(14, 30)
        col = srgb([(200, 110, 120), (176, 80, 60), (214, 150, 150), (150, 60, 80)][rng.integers(0, 4)])
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                dx, dy = xx - cx - ox, yy - cy - oy
                if abs(cx + ox - n / 2) > n / 2 + 40 or abs(cy + oy - n / 2) > n / 2 + 40:
                    continue
                r = np.hypot(dx, dy)
                a = np.arctan2(dy, dx)
                for lk in range(2):
                    la = rng.uniform(0, 2 * math.pi)
                    lx, ly = dx - math.cos(la) * rad * 1.3, dy - math.sin(la) * rad * 1.3
                    paint(img, aa(np.hypot(lx * 0.6, ly) - rad * 0.45, px * 2), srgb((96, 120, 70)))
                paint(img, aa(r - rad * (0.75 + 0.25 * np.cos(5 * a)), px * 2), col)
                paint(img, aa(r - rad * 0.25, px * 2), srgb((236, 200, 120)))
    img *= (0.92 + 0.1 * np.sin(xx * 2.1) * np.sin(yy * 2.1))[..., None]
    return img


def carved_panel(n=512, seed=10):
    """Walnut shutter panels with a carved key pattern (as in image 3's window shutters), tiles every 50 cm."""
    yy, xx = np.mgrid[0:n, 0:n]
    k = 4
    s = ((xx + 0.5) / n * k) % 1
    u = ((yy + 0.5) / n * k) % 1
    wood = srgb((92, 58, 34)) * (0.75 + 0.45 * fbm(n, 5, 4, seed))[..., None]
    img = wood.copy()
    # a fret: grooves along a meander
    g = np.zeros((n, n))
    g = np.maximum(g, (np.abs(s - 0.5) < 0.06) * (u < 0.7))
    g = np.maximum(g, (np.abs(u - 0.7) < 0.06) * (s > 0.5))
    g = np.maximum(g, (np.abs(u - 0.2) < 0.06) * (s < 0.5))
    g = np.maximum(g, (np.minimum(s, 1 - s) < 0.04) | (np.minimum(u, 1 - u) < 0.04))
    img = img * (1 - 0.55 * g[..., None])
    return img


def white(n=16):
    """Plain white, for light bulbs (the material's emissive does the rest)."""
    return np.ones((n, n, 3))


TEXTURES = {
    # name: (function, args) -> tex_<name>.png
    "white": (white, {}),
    "cement_warm": (cement_tiles, dict(palette="warm", seed=1)),
    "cement_grey": (cement_tiles, dict(palette="grey", seed=2)),
    "cement_blue": (cement_tiles, dict(palette="blue", seed=3)),
    "marble_w": (marble, dict(base=(238, 236, 230), vein=(150, 146, 140), seed=7)),
    "marble_r": (marble, dict(base=(176, 164, 160), vein=(110, 96, 92), seed=8)),
    "floor_border": (floor_border, {}),
    "ceiling_teal": (painted_ceiling, dict(scheme="teal")),
    "ceiling_blue": (painted_ceiling, dict(scheme="blue", seed=6)),
    "ceiling_ruin": (painted_ceiling, dict(scheme="teal", damage=1.0, seed=11)),
    "ceiling_cream": (painted_ceiling, dict(scheme="cream", seed=12)),
    "stained": (stained_glass, {}),
    "inlay": (inlay, {}),
    "rug_persian": (rug, dict(kind="persian")),
    "rug_kilim": (rug, dict(kind="kilim", seed=13)),
    "rug_jute": (rug, dict(kind="jute", seed=14)),
    "iznik": (iznik, {}),
    "floral": (floral_cloth, {}),
    "carved": (carved_panel, {}),
}


def write_all(out_dir, names=None):
    os.makedirs(out_dir, exist_ok=True)
    for name, (fn, kw) in TEXTURES.items():
        if names and name not in names:
            continue
        write_png(os.path.join(out_dir, f"tex_{name}.png"), fn(**kw))
        print("TEX", name)


if __name__ == "__main__":
    write_all(sys.argv[1] if len(sys.argv) > 1 else "interior_tex", sys.argv[2:] or None)
