"""
Open houses: the village houses the drone can fly into, with rooms furnished as in old Lebanese houses.
Used by kit.py (Blender), which binds its mesh helpers here first: interior.bind(globals()).

Room styles (after photos of real houses):
    salon   lime-washed hall on cement tiles, a triple-arched screen to the back room, low sofas, a jute rug
    hall    the upper central hall (dar): painted coffered ceiling, chandelier, sofas and armchairs, a Persian rug
    diwan   long red benches with bolsters down both walls, inlaid octagonal tables, marble floor, stained glass
    blue    blue walls and painted blue ceiling, wooden armchairs, a kilim, plants
    liwan   a stone loggia open to the view through three arches, beams, a built-in sofa and cushions
    rustic  a village room: timber beams on a post, mattresses on a raised edge, plastic chairs, a TV
    ruin    abandoned: flaking walls, a cracked painted ceiling, rubble, wrecked sofas, an Iznik fireplace

Everything built here is part of the house's own mesh (so the drone collides with it); the movable
furniture (Poly Haven models) is listed per house variant in interiors.json with the lights and the
tour's viewpoints, in the house mesh's own coordinates (metres, X right, Y back, Z up), and placed by level.py.
"""

import math

import numpy as np

K = None  # kit.py's namespace (MB, Facade, plinth, hipped_roof, flat_roof, balcony, columns)


def bind(ns):
    global K

    class _NS:
        pass
    K = _NS()
    for k, v in ns.items():
        setattr(K, k, v)


# ---------------------------------------------------------------- finishes per style

# walls, floor, ceiling (None: plain plaster with a cornice; else a painted panel), the inside of the window leaves
FINISH = {
    "salon": dict(wall="lime", floor="cement_warm", ceiling=None, leaf="carved"),
    "hall": dict(wall="lime", floor="cement_blue", ceiling="ceiling_teal", leaf="carved"),
    "diwan": dict(wall="lime_white", floor="marble", ceiling="ceiling_cream", leaf="carved"),
    "blue": dict(wall="wall_blue", floor="stonefloor", ceiling="ceiling_blue", leaf="leaf_wood"),
    "liwan": dict(wall="stone", floor="stonefloor", ceiling="beams", leaf="carved"),
    "rustic": dict(wall="whitewash", floor="screed", ceiling="beams", leaf="leaf_green"),
    "ruin": dict(wall="ruin_wall", floor="worn_tiles", ceiling="ceiling_ruin", leaf="leaf_wood"),
    # the ordinary houses: plain rooms, mostly empty, a piece or two of furniture placed per house by level.py
    "plain": dict(wall="lime_white", floor="cement_warm", ceiling=None, leaf="leaf_wood"),
    "bare": dict(wall="whitewash", floor="screed", ceiling=None, leaf="leaf_green"),
}


class Room:
    def __init__(self, x0, x1, y0, y1, z0, z1, style, name):
        self.x0, self.x1, self.y0, self.y1, self.z0, self.z1 = x0, x1, y0, y1, z0, z1
        self.style = style
        self.name = name
        self.doors = {"front": [], "back": [], "left": [], "right": []}  # spans along each wall the drone/people pass through
        self.windows = {"front": [], "back": [], "left": [], "right": []}
        self.holes = []  # stairwells through the floor (x0, x1, y0, y1)
        self.ceil_holes = []  # and through the ceiling
        self.keepout = []  # where no furniture goes (the stairs)

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2

    def contains(self, x, y, z, pad=0.05):
        return self.x0 - pad <= x <= self.x1 + pad and self.y0 - pad <= y <= self.y1 + pad and self.z0 - 0.3 <= z <= self.z1 + 0.6

    def free_spans(self, side, lo, hi, gap=0.25, windows=False):
        """Stretches along a wall (x for front/back, y for left/right) clear of doors (and windows if asked)."""
        blocked = sorted(self.doors[side] + (self.windows[side] if windows else []))
        out, a = [], lo
        for b0, b1 in blocked:
            if b0 - gap > a:
                out.append((a, min(b0 - gap, hi)))
            a = max(a, b1 + gap)
        if a < hi:
            out.append((a, hi))
        return [(p, q) for p, q in out if q - p > 0.3]


def wall_point(f, u, v, d):
    return f.P(u, v, d)


def register_openings(rooms, facades, level_z):
    """Tells each room where its walls have doors and windows (from the facades' openings)."""
    for f in facades:
        for o in f.openings:
            a = f.P(o["u0"], o["v0"], f.depth)
            b = f.P(o["u1"], o["v0"], f.depth)
            z = a[2]
            n = -f.N
            for r in rooms:
                mid = (a + b) / 2
                if not r.contains(mid[0], mid[1], z + 0.5, pad=f.depth + 0.1):
                    continue
                side = ("front" if n[1] > 0.5 else "back" if n[1] < -0.5 else "left" if n[0] > 0.5 else "right")
                lo, hi = (min(a[0], b[0]), max(a[0], b[0])) if side in ("front", "back") else (min(a[1], b[1]), max(a[1], b[1]))
                (r.doors if z - level_z(z) < 0.3 or o["kind"] == "door" else r.windows)[side].append((lo, hi))


# ---------------------------------------------------------------- small builders


def uv01(pts, axes, lo, hi):
    """UVs 0..1 over a rectangle (for pictures laid once): axes picks the two coordinates."""
    return [((p[axes[0]] - lo[0]) / (hi[0] - lo[0]), (p[axes[1]] - lo[1]) / (hi[1] - lo[1])) for p in pts]


def minus(x0, x1, y0, y1, holes):
    """The rectangle less the holes, as rectangles (each hole cut from what is left)."""
    rects = [(x0, x1, y0, y1)]
    for hx0, hx1, hy0, hy1 in holes:
        out = []
        for a0, a1, b0, b1 in rects:
            if hx0 >= a1 or hx1 <= a0 or hy0 >= b1 or hy1 <= b0:
                out.append((a0, a1, b0, b1))
                continue
            cx0, cx1, cy0, cy1 = max(a0, hx0), min(a1, hx1), max(b0, hy0), min(b1, hy1)
            out += [(a0, a1, b0, cy0), (a0, a1, cy1, b1), (a0, cx0, cy0, cy1), (cx1, a1, cy0, cy1)]
        rects = [q for q in out if q[1] - q[0] > 1e-3 and q[3] - q[2] > 1e-3]
    return rects


def floor_face(mb, r, m):
    for x0, x1, y0, y1 in minus(r.x0, r.x1, r.y0, r.y1, r.holes):
        mb.face([(x0, y0, r.z0), (x1, y0, r.z0), (x1, y1, r.z0), (x0, y1, r.z0)], m)


def bar(mb, a, b, t, m):
    """A square iron bar (t wide) from point a to point b."""
    a, b = np.array(a, float), np.array(b, float)
    ax = b - a
    ln = float(np.linalg.norm(ax))
    if ln < 1e-4:
        return
    ax /= ln
    up = np.array((0.0, 0.0, 1.0)) if abs(ax[2]) < 0.9 else np.array((1.0, 0.0, 0.0))
    u = np.cross(ax, up)
    u /= np.linalg.norm(u)
    v = np.cross(u, ax)
    c = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    ra = [a + (u * i + v * j) * t / 2 for i, j in c]
    rb = [b + (u * i + v * j) * t / 2 for i, j in c]
    mid = (a + b) / 2
    for k in range(4):
        K.oface(mb, [ra[k], ra[(k + 1) % 4], rb[(k + 1) % 4], rb[k]], m, mid)
    K.oface(mb, ra, m, mid)
    K.oface(mb, rb, m, mid)


def stairwell(mb, lo, up, side=1):
    """A straight concrete flight from room lo up to room up, against the right (side 1) or left wall, rising
    toward the back; the opening it climbs through cut in lo's ceiling and up's floor, an iron railing round
    it upstairs and along the flight's open side."""
    rise = up.z0 - lo.z0
    n = max(2, int(math.ceil(rise / 0.19)))
    R, T, wd = rise / n, 0.27, 1.0
    ys = lo.y0 + 0.6
    ye = ys + (n - 1) * T
    xw = lo.x1 if side > 0 else lo.x0
    xo = xw - side * wd  # the open side
    xa, xb = sorted((xw, xo))
    m = "screed"
    for k in range(1, n):
        mb.box(xa, xb, ys + (k - 1) * T, ys + k * T, lo.z0, lo.z0 + k * R, m, skip=("-z",))
    hole = (xa, xb, ys, ye)
    lo.ceil_holes.append(hole)
    up.holes.append(hole)
    lo.keepout.append((xa - 0.7, xb + 0.7, ys - 1.0, ye + 0.3))
    up.keepout.append((xa - 0.7, xb + 0.7, ys - 0.7, ye + 0.3))
    # the slab's edge round the opening, seen from inside it
    zc, zf = lo.z1, up.z0
    mb.face([(xo, ys, zc), (xo, ye, zc), (xo, ye, zf), (xo, ys, zf)][::(1 if side > 0 else -1)], "roughcon")
    mb.face([(xa, ys, zf), (xb, ys, zf), (xb, ys, zc), (xa, ys, zc)], "roughcon")
    mb.face([(xb, ye, zf), (xa, ye, zf), (xa, ye, zc), (xb, ye, zc)], "roughcon")
    H, x = 0.95, xo + side * 0.03
    # along the flight: a sloped rail on posts at every other step
    bar(mb, (x, ys + 0.5 * T, lo.z0 + R + H), (x, ye - 0.5 * T, lo.z0 + (n - 1) * R + H), 0.04, "iron")
    for k in range(1, n, 2):
        y = ys + (k - 0.5) * T
        bar(mb, (x, y, lo.z0 + k * R), (x, y, lo.z0 + k * R + H), 0.02, "iron")
    # upstairs, along the opening's open side and its front end
    xe = xw - side * 0.02
    for p, q in (((x, ye, zf + H), (x, ys + 0.03, zf + H)), ((x, ys + 0.03, zf + H), (xe, ys + 0.03, zf + H))):
        bar(mb, p, q, 0.04, "iron")
        L = math.dist(p, q)
        for t in np.linspace(0, 1, max(2, int(L / 0.12) + 1)):
            bx, by = p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t
            bar(mb, (bx, by, zf), (bx, by, zf + H), 0.016, "iron")


def connect_floors(mb, rooms):
    """Stairs between plain rooms one above another (the open ordinary houses)."""
    by_floor = sorted(rooms, key=lambda r: r.z0)
    for k, (lo, up) in enumerate(zip(by_floor, by_floor[1:])):
        if lo.style in ("plain", "bare") and up.style in ("plain", "bare") and up.z0 - lo.z0 > 2.5:
            stairwell(mb, lo, up, 1 if k % 2 == 0 else -1)


def marble_floor(mb, r, tile=0.5, border=0.4):
    """Black-and-white (here white and rose) marble in a checker with an inlaid border, as in image 3."""
    z = r.z0
    bx0, bx1, by0, by1 = r.x0 + border, r.x1 - border, r.y0 + border, r.y1 - border
    # the border strip: its picture runs along each side
    strips = [((r.x0, r.y0), (r.x1, r.y0), (bx1, by0), (bx0, by0)), ((r.x1, r.y0), (r.x1, r.y1), (bx1, by1), (bx1, by0)),
              ((r.x1, r.y1), (r.x0, r.y1), (bx0, by1), (bx1, by1)), ((r.x0, r.y1), (r.x0, r.y0), (bx0, by0), (bx0, by1))]
    for a, b, c, dd in strips:
        L = math.dist(a, b)
        pts = [(a[0], a[1], z), (b[0], b[1], z), (c[0], c[1], z), (dd[0], dd[1], z)]
        uv = [(0, 0), (L / 3.2, 0), ((L - border) / 3.2, 1), (border / 3.2, 1)]
        mb.face(pts, "floor_border", uv=uv)
    nx = max(1, int(round((bx1 - bx0) / tile)))
    ny = max(1, int(round((by1 - by0) / tile)))
    for i in range(nx):
        for j in range(ny):
            x0 = bx0 + (bx1 - bx0) * i / nx
            x1 = bx0 + (bx1 - bx0) * (i + 1) / nx
            y0 = by0 + (by1 - by0) * j / ny
            y1 = by0 + (by1 - by0) * (j + 1) / ny
            mb.face([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], "marble_w" if (i + j) % 2 == 0 else "marble_r")


def ceiling(mb, r, kind, rng):
    """The room's ceiling: plain with a cornice, a painted panel in a coffer, or timber beams."""
    z = r.z1
    if kind == "beams":
        mb.face([(r.x0, r.y0, z), (r.x0, r.y1, z), (r.x1, r.y1, z), (r.x1, r.y0, z)], "planks")
        # beams across the shorter span, every 0.7 m, rough and a little uneven
        along_x = (r.x1 - r.x0) < (r.y1 - r.y0)
        span0, span1 = (r.y0, r.y1) if along_x else (r.x0, r.x1)
        n = int((span1 - span0) / 0.7)
        for k in range(n):
            c = span0 + (k + 0.5) * (span1 - span0) / n + rng.uniform(-0.05, 0.05)
            hb = rng.uniform(0.15, 0.2)
            wb = rng.uniform(0.13, 0.18)
            if along_x:
                mb.box(r.x0, r.x1, c - wb / 2, c + wb / 2, z - hb, z, "beam", skip=("+z",))
            else:
                mb.box(c - wb / 2, c + wb / 2, r.y0, r.y1, z - hb, z, "beam", skip=("+z",))
        return
    inset = 0.55 if kind else 0.0
    if kind:
        # a coffer: a lowered plaster band round the room, the painted panel 0.22 m higher in the middle
        x0, x1, y0, y1 = r.x0 + inset, r.x1 - inset, r.y0 + inset, r.y1 - inset
        zl = z - 0.22
        band = [((r.x0, r.y0), (r.x1, r.y0), (x1, y0), (x0, y0)), ((r.x1, r.y0), (r.x1, r.y1), (x1, y1), (x1, y0)),
                ((r.x1, r.y1), (r.x0, r.y1), (x0, y1), (x1, y1)), ((r.x0, r.y1), (r.x0, r.y0), (x0, y0), (x0, y1))]
        for a, b, c, dd in band:
            mb.face([(a[0], a[1], zl), (dd[0], dd[1], zl), (c[0], c[1], zl), (b[0], b[1], zl)], "ceiling_plain")
        for (ax, ay), (bx, by) in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
            mb.face([(bx, by, zl), (ax, ay, zl), (ax, ay, z), (bx, by, z)], "ceiling_plain")
        pts = [(x0, y0, z), (x0, y1, z), (x1, y1, z), (x1, y0, z)]
        mb.face(pts, kind, uv=uv01(pts, (0, 1), (x0, y0), (x1, y1)))
        # a gilded moulding round the panel
        t = 0.06
        for xa, xb, ya, yb in ((x0 - t, x1 + t, y0 - t, y0), (x0 - t, x1 + t, y1, y1 + t), (x0 - t, x0, y0, y1), (x1, x1 + t, y0, y1)):
            mb.box(xa, xb, ya, yb, zl - 0.05, zl, "gilt", skip=("+z",))
        z = zl
    else:
        for x0, x1, y0, y1 in minus(r.x0, r.x1, r.y0, r.y1, r.ceil_holes):
            mb.face([(x0, y0, z), (x0, y1, z), (x1, y1, z), (x1, y0, z)], "ceiling_plain")
    # the cornice where the walls meet the ceiling
    c = 0.14
    for xa, xb, ya, yb in ((r.x0, r.x1, r.y0, r.y0 + c), (r.x0, r.x1, r.y1 - c, r.y1), (r.x0, r.x0 + c, r.y0 + c, r.y1 - c), (r.x1 - c, r.x1, r.y0 + c, r.y1 - c)):
        mb.box(xa, xb, ya, yb, z - c, z, "ceiling_plain", skip=("+z",))


def rug(mb, cx, cy, z, w, l, tex, yaw90=False):
    """A rug lying flat: w across x, l along y (turned 90 degrees if asked), its picture once over the top."""
    if yaw90:
        w, l = l, w
    x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - l / 2, cy + l / 2
    t = 0.012
    pts = [(x0, y0, z + t), (x1, y0, z + t), (x1, y1, z + t), (x0, y1, z + t)]
    if yaw90:
        uv = [((p[1] - y0) / (y1 - y0), (p[0] - x0) / (x1 - x0)) for p in pts]
    else:
        uv = uv01(pts, (0, 1), (x0, y0), (x1, y1))
    mb.face(pts, tex, uv=uv)
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        mb.face([(a[0], a[1], z), (b[0], b[1], z), (b[0], b[1], z + t), (a[0], a[1], z + t)], tex, uv=[(0, 0), (0.01, 0), (0.01, 0.01), (0, 0.01)])


def cushion(mb, x0, x1, y0, y1, z0, z1, m, bevel=0.03):
    """A soft box: its top edges chamfered so it reads as upholstery, not a brick."""
    b = min(bevel, (x1 - x0) / 4, (y1 - y0) / 4, (z1 - z0) / 3)
    zt = z1 - b
    mb.box(x0, x1, y0, y1, z0, zt, m, skip=("+z",))
    top = [(x0 + b, y0 + b, z1), (x1 - b, y0 + b, z1), (x1 - b, y1 - b, z1), (x0 + b, y1 - b, z1)]
    mb.face(top, m)
    low = [(x0, y0, zt), (x1, y0, zt), (x1, y1, zt), (x0, y1, zt)]
    for i in range(4):
        j = (i + 1) % 4
        mb.face([low[i], low[j], top[j], top[i]], m)


def bench_run(mb, r, side, lo, hi, seat=0.42, depth=0.75, base_m="bench_base", seat_m="velvet", bolster_m="velvet"):
    """A built-in diwan bench along one wall from lo to hi: a base, a long seat cushion and round bolsters against the wall."""
    if hi - lo < 0.6:
        return
    z = r.z0
    if side in ("left", "right"):
        x_wall = r.x0 if side == "left" else r.x1
        s = 1 if side == "left" else -1
        xa, xb = sorted((x_wall, x_wall + s * depth))
        mb.box(xa, xb, lo, hi, z, z + seat - 0.14, base_m, skip=("-z",))
        cushion(mb, xa, xb, lo, hi, z + seat - 0.14, z + seat, seat_m)
        n = max(1, int((hi - lo) / 1.0))
        for k in range(n):
            y0 = lo + (hi - lo) * k / n + 0.03
            y1 = lo + (hi - lo) * (k + 1) / n - 0.03
            mb.cylinder(x_wall + s * 0.15, z + seat + 0.14, y0, y1, 0.14, bolster_m, segs=14, axis="y")
    else:
        y_wall = r.y0 if side == "front" else r.y1
        s = 1 if side == "front" else -1
        ya, yb = sorted((y_wall, y_wall + s * depth))
        mb.box(lo, hi, ya, yb, z, z + seat - 0.14, base_m, skip=("-z",))
        cushion(mb, lo, hi, ya, yb, z + seat - 0.14, z + seat, seat_m)
        n = max(1, int((hi - lo) / 1.0))
        for k in range(n):
            x0 = lo + (hi - lo) * k / n + 0.03
            x1 = lo + (hi - lo) * (k + 1) / n - 0.03
            mb.cylinder(y_wall + s * 0.15, z + seat + 0.14, x0, x1, 0.14, bolster_m, segs=14, axis="x")


def octagon_table(mb, cx, cy, z, r=0.24, h=0.55):
    """A Damascene side table: an eight-sided stand inlaid with mother-of-pearl, a slightly wider top."""
    mb.cylinder(cx, cy, z, z + h - 0.04, r, "inlay", segs=8)
    mb.cylinder(cx, cy, z + h - 0.04, z + h, r + 0.025, "inlay", segs=8)


def mattress_run(mb, r, side, lo, hi, z, depth=0.8):
    """Floor mattresses (tarrah) in floral covers along a wall, with back cushions."""
    if hi - lo < 0.7:
        return
    if side in ("left", "right"):
        x_wall = r.x0 if side == "left" else r.x1
        s = 1 if side == "left" else -1
        xa, xb = sorted((x_wall, x_wall + s * depth))
        cushion(mb, xa, xb, lo, hi, z, z + 0.16, "floral", bevel=0.04)
        n = max(1, int((hi - lo) / 0.9))
        for k in range(n):
            y0 = lo + (hi - lo) * k / n + 0.02
            y1 = lo + (hi - lo) * (k + 1) / n - 0.02
            xa2, xb2 = sorted((x_wall, x_wall + s * 0.2))
            cushion(mb, xa2, xb2, y0, y1, z + 0.16, z + 0.62, "floral", bevel=0.05)
    else:
        y_wall = r.y0 if side == "front" else r.y1
        s = 1 if side == "front" else -1
        ya, yb = sorted((y_wall, y_wall + s * depth))
        cushion(mb, lo, hi, ya, yb, z, z + 0.16, "floral", bevel=0.04)
        n = max(1, int((hi - lo) / 0.9))
        for k in range(n):
            x0 = lo + (hi - lo) * k / n + 0.02
            x1 = lo + (hi - lo) * (k + 1) / n - 0.02
            ya2, yb2 = sorted((y_wall, y_wall + s * 0.2))
            cushion(mb, x0, x1, ya2, yb2, z + 0.16, z + 0.62, "floral", bevel=0.05)


def shelf(mb, x0, x1, y0, y1, z):
    mb.box(x0, x1, y0, y1, z - 0.04, z, "darkwood")


def fireplace(mb, r, side, c, rng):
    """A tiled fireplace against a wall, its front in Iznik tiles, the hearth sooty (image 7)."""
    w, dpt, h = 1.5, 0.55, 1.35
    z = r.z0
    if side == "right":
        xw = r.x1
        xa = xw - dpt
        mb.box(xa, xw, c - w / 2, c + w / 2, z, z + h, "iznik", skip=("-z", "+x"))
        mb.box(xa - 0.06, xw, c - w / 2 - 0.05, c + w / 2 + 0.05, z + h, z + h + 0.08, "marble_w", skip=("+x",))
        mb.box(xa - 0.01, xw, c - 0.42, c + 0.42, z, z + 0.8, "soot", skip=("-z", "+x"))
        mb.box(xa + 0.1, xw - 0.02, c - 0.4, c + 0.4, z + 0.0, z + 0.78, "soot", skip=("-z", "+x"))
        # a chimney breast above, cracked brick where the tiles fell
        mb.box(xa + 0.1, xw, c - 0.55, c + 0.55, z + h + 0.08, r.z1, "brick", skip=("+x", "+z"))
    else:
        xw = r.x0
        xb = xw + dpt
        mb.box(xw, xb, c - w / 2, c + w / 2, z, z + h, "iznik", skip=("-z", "-x"))
        mb.box(xw, xb + 0.06, c - w / 2 - 0.05, c + w / 2 + 0.05, z + h, z + h + 0.08, "marble_w", skip=("-x",))
        mb.box(xw, xb + 0.01, c - 0.42, c + 0.42, z, z + 0.8, "soot", skip=("-z", "-x"))
        mb.box(xw, xb - 0.1, c - 0.55, c + 0.55, z + h + 0.08, r.z1, "brick", skip=("-x", "+z"))


def rubble(mb, r, rng, n=60, piles=3):
    """Fallen plaster, broken tiles and lath: piles near the walls and scattered chunks."""
    z = r.z0
    centres = [(rng.uniform(r.x0 + 0.6, r.x1 - 0.6), rng.uniform(r.y0 + 0.6, r.y1 - 0.6)) for _ in range(piles)]
    for k in range(n):
        if k < n * 0.6:
            cx, cy = centres[k % piles]
            x = cx + rng.normal(0, 0.45)
            y = cy + rng.normal(0, 0.45)
        else:
            x = rng.uniform(r.x0 + 0.2, r.x1 - 0.2)
            y = rng.uniform(r.y0 + 0.2, r.y1 - 0.2)
        if not (r.x0 + 0.1 < x < r.x1 - 0.1 and r.y0 + 0.1 < y < r.y1 - 0.1):
            continue
        sx, sy = rng.uniform(0.03, 0.18), rng.uniform(0.03, 0.14)
        sz = rng.uniform(0.015, 0.06)
        a = rng.uniform(0, math.pi)
        ca, sa = math.cos(a), math.sin(a)
        m = ["plaster_chunk", "plaster_chunk", "plaster_chunk", "worn_tiles", "brick"][int(rng.integers(0, 5))]
        corners = [(-sx, -sy), (sx, -sy), (sx, sy), (-sx, sy)]
        lift = rng.uniform(0, 0.06)
        bot = [(x + ca * u - sa * v, y + sa * u + ca * v, z + lift * 0.3) for u, v in corners]
        top = [(px + rng.uniform(-0.02, 0.02), py + rng.uniform(-0.02, 0.02), z + sz + lift + rng.uniform(-0.02, 0.02)) for px, py, _ in bot]
        mb.face(top, m)
        for i in range(4):
            j = (i + 1) % 4
            mb.face([bot[i], bot[j], top[j], top[i]], m)
    # a few fallen laths
    for _ in range(5):
        x, y = rng.uniform(r.x0 + 0.5, r.x1 - 0.5), rng.uniform(r.y0 + 0.5, r.y1 - 0.5)
        a = rng.uniform(0, math.pi)
        L = rng.uniform(0.8, 1.8)
        dx, dy = math.cos(a) * L / 2, math.sin(a) * L / 2
        nx, ny = -math.sin(a) * 0.04, math.cos(a) * 0.04
        zz = z + rng.uniform(0.0, 0.05)
        p = [(x - dx - nx, y - dy - ny, zz), (x + dx - nx, y + dy - ny, zz + 0.03), (x + dx + nx, y + dy + ny, zz + 0.03), (x - dx + nx, y - dy + ny, zz)]
        mb.face(p, "beam")
        mb.face(p[::-1], "beam")


def ceiling_holes(mb, r, rng):
    """Where the plaster fell: lath and dark voids showing in the ruined ceiling (drawn just under it)."""
    for _ in range(3):
        cx, cy = rng.uniform(r.x0 + 1, r.x1 - 1), rng.uniform(r.y0 + 1, r.y1 - 1)
        w, l = rng.uniform(0.5, 1.2), rng.uniform(0.4, 0.9)
        z = r.z1 - 0.005
        mb.face([(cx - w / 2, cy - l / 2, z), (cx - w / 2, cy + l / 2, z), (cx + w / 2, cy + l / 2, z), (cx + w / 2, cy - l / 2, z)], "soot")
        for k in range(int(w / 0.06)):
            x = cx - w / 2 + k * 0.06
            mb.box(x, x + 0.03, cy - l / 2 - 0.05, cy + l / 2 + 0.05, z - 0.03, z - 0.008, "beam", skip=("+z",))


def arcade_screen(mb, r, y, z0, z1, arches=3, pointed=False, low_walls=True, wall_m="lime", t=0.3):
    """A wall across the room at y with three arches on slim columns (images 5 and 7): the middle one a
    passage, the side ones over low walls (or glazed lattice panels)."""
    w = r.x1 - r.x0
    H = z1 - z0
    f = K.Facade(mb, (r.x0, y - t / 2, z0), (1, 0, 0), w, H, wall_m, depth=t, inner=wall_m)
    span = min(1.9, (w - 1.2) / arches - 0.35)
    gap = (w - arches * span) / (arches + 1)
    top = min(H - 0.35, 3.1 if not pointed else 3.4)
    for k in range(arches):
        u0 = gap + k * (span + gap)
        mid = k == arches // 2
        v0 = 0.0 if mid or not low_walls else 0.95
        f.add(u0, u0 + span, v0, top, kind="door", arch="pointed" if pointed else True, fill="none")
    f.build()
    spring = f.spring(f.openings[0])
    # capitals: a slim marble block under the springing on each pier between the arches
    for k in range(1, arches):
        xc = r.x0 + k * span + k * gap + gap / 2
        mb.box(xc - gap / 2 - 0.03, xc + gap / 2 + 0.03, y - t / 2 - 0.04, y + t / 2 + 0.04, z0 + spring - 0.09, z0 + spring, wall_m)
    if pointed:
        # lattice panels in the side bays over the low walls (image 7)
        for k in range(arches):
            if k == arches // 2:
                continue
            u0 = gap + k * (span + gap)
            lattice(mb, r.x0 + u0, r.x0 + u0 + span, y, z0 + 0.95, z0 + spring, "leaf_wood")
    return f, [(r.x0 + gap + k * (span + gap), r.x0 + gap + k * (span + gap) + span) for k in range(arches)]


def lattice(mb, x0, x1, y, z0, z1, m="leaf_wood"):
    """A wooden lattice panel (mashrabiya-like grid) standing in a bay."""
    mb.box(x0, x1, y - 0.03, y + 0.03, z0, z0 + 0.05, m)
    mb.box(x0, x1, y - 0.03, y + 0.03, z1 - 0.05, z1, m)
    mb.box(x0, x0 + 0.05, y - 0.03, y + 0.03, z0, z1, m)
    mb.box(x1 - 0.05, x1, y - 0.03, y + 0.03, z0, z1, m)
    k = 0.12
    x = x0 + k
    while x < x1 - 0.06:
        mb.box(x - 0.012, x + 0.012, y - 0.015, y + 0.015, z0, z1, m)
        x += k
    z = z0 + k
    while z < z1 - 0.06:
        mb.box(x0, x1, y - 0.015, y + 0.015, z - 0.012, z + 0.012, m)
        z += k


# ---------------------------------------------------------------- furnishing per style


class Out:
    """What a house variant adds besides its mesh: Poly Haven props, lights and tour viewpoints."""

    def __init__(self):
        self.props = []
        self.lights = []
        self.cams = []
        self.spots = []  # where level.py may put a piece of furniture: [kind, x, y, z, yaw, room]
        self.rooms = []  # each room's box and its doors and windows (for indoor stages)

    def room(self, r):
        self.rooms.append(dict(name=r.name, style=r.style, box=[round(float(v), 3) for v in (r.x0, r.x1, r.y0, r.y1, r.z0, r.z1)],
                               doors={k: [[round(a, 3), round(b, 3)] for a, b in v] for k, v in r.doors.items() if v},
                               windows={k: [[round(a, 3), round(b, 3)] for a, b in v] for k, v in r.windows.items() if v}))

    def spot(self, kind, x, y, z, yaw, room, keepout=()):
        """kind: wall (x, y on the wall's inner face, yaw facing into the room), corner or centre."""
        if any(a <= x <= b and c <= y <= d for a, b, c, d in keepout):
            return
        self.spots.append([kind, round(float(x), 3), round(float(y), 3), round(float(z), 3), round(float(yaw), 1), room])

    def prop(self, key, x, y, z, yaw=0.0):
        """yaw: degrees, counter-clockwise seen from above; 0 = the model's front faces -Y (the house front)."""
        self.props.append([key, round(float(x), 3), round(float(y), 3), round(float(z), 3), round(float(yaw), 1)])

    def light(self, x, y, z, radius, candela, colour=(1.0, 0.85, 0.65), shadows=True):
        self.lights.append([round(float(x), 3), round(float(y), 3), round(float(z), 3), radius, candela, list(colour), shadows])

    def cam(self, name, x, y, z, tx, ty, tz):
        names = {c[0] for c in self.cams}
        k, base = 2, name
        while name in names:
            name, k = f"{base}{k}", k + 1
        self.cams.append([name, *(round(float(v), 3) for v in (x, y, z, tx, ty, tz))])


def furnish(mb, r, rng, out, hid):
    f = FINISH[r.style]
    z = r.z0
    # floor
    if f["floor"] == "marble":
        marble_floor(mb, r)
    else:
        floor_face(mb, r, f["floor"])
    ceiling(mb, r, f["ceiling"], rng)
    out.room(r)
    W, Dp = r.x1 - r.x0, r.y1 - r.y0
    # every room: a soft shadowless fill, the daylight a real room gets through its windows off the sunlit
    # ground and walls (some 20-60 lux), which Lumen gives only in part through thick walls and small windows
    # (600 cd, up from 250: some 1.3 stops brighter, the corners still dim)
    out.light(r.cx, r.cy, r.z1 - 0.6, max(W, Dp) * 0.85, 200 if r.style == "ruin" else 600, (1.0, 0.95, 0.88), shadows=False)
    hang = r.z1 - (0.22 if f["ceiling"] not in (None, "beams") else 0.0) - (0.18 if f["ceiling"] == "beams" else 0.0)
    style = r.style
    if style in ("plain", "bare"):
        # places for a sofa, a cabinet or a table against the walls (not across a door), plants or boxes in the
        # corners, a chair or a table in the middle; level.py fills a few of them, differently in every house
        for side, yaw, lo, hi in (("back", 0, r.x0 + 0.6, r.x1 - 0.6), ("front", 180, r.x0 + 0.6, r.x1 - 0.6),
                                  ("left", 90, r.y0 + 0.6, r.y1 - 0.6), ("right", -90, r.y0 + 0.6, r.y1 - 0.6)):
            for a, b in r.free_spans(side, lo, hi, gap=0.4):
                if b - a < 2.2:
                    continue
                c = (a + b) / 2
                x, y = {"back": (c, r.y1), "front": (c, r.y0), "left": (r.x0, c), "right": (r.x1, c)}[side]
                out.spot("wall", x, y, z, yaw, r.name, r.keepout)
        for x, y in ((r.x0 + 0.45, r.y1 - 0.45), (r.x1 - 0.45, r.y1 - 0.45), (r.x0 + 0.45, r.y0 + 0.45), (r.x1 - 0.45, r.y0 + 0.45)):
            out.spot("corner", x, y, z, rng.uniform(0, 360), r.name, r.keepout)
        if W > 4 and Dp > 4:
            out.spot("centre", r.cx + rng.uniform(-0.5, 0.5), r.cy + rng.uniform(-0.5, 0.5), z, rng.uniform(0, 360), r.name, r.keepout)
        if z < 1.0:
            out.cam(style, r.x0 + 0.9, r.y0 + 0.9, z + 1.5, r.x1 - 0.8, r.y1 - 0.6, z + 0.9)
    elif style == "diwan":
        for side in ("left", "right"):
            for lo, hi in r.free_spans(side, r.y0 + 0.05, r.y1 - 0.05):
                bench_run(mb, r, side, lo, hi)
        for k in range(2):
            y = r.y0 + Dp * (0.33 + 0.34 * k)
            octagon_table(mb, r.cx - W * 0.17, y, z)
            octagon_table(mb, r.cx + W * 0.17, y, z)
            out.prop("tea_set" if k == 0 else "brass_pot", r.cx - W * 0.17, y, z + 0.55, rng.uniform(0, 360))
        if W > 5:
            rug(mb, r.cx, r.cy, z, min(3.0, W - 3.2), min(4.0, Dp - 3.0), "rug_persian")
            out.prop("coffee_round", r.cx, r.cy, z, 0)
            out.prop("jug", r.cx, r.cy, z + 0.49, 0)
        out.prop("chandelier", r.cx, r.cy, hang)
        out.light(r.cx, r.cy, hang - 0.6, max(W, Dp) * 0.9, 40)
        out.cam("diwan", r.cx, r.y0 + 1.3, z + 1.5, r.cx, r.y1, z + 1.3)
    elif style == "hall":
        rug(mb, r.cx, r.cy, z, min(2.4, W - 1.6), min(3.4, Dp - 2.6), "rug_persian")
        out.prop("coffee_round", r.cx, r.cy, z, 0)
        out.prop("vase_brass", r.cx + 0.2, r.cy - 0.1, z + 0.49, 0)
        # two sofas facing each other across the rug, armchairs at the ends
        out.prop("sofa_c", r.x0 + 0.55, r.cy, z, 90)
        out.prop("sofa_c", r.x1 - 0.55, r.cy, z, -90)
        out.prop("armchair", r.cx - 0.7, r.y1 - 0.7, z, -15)
        out.prop("armchair", r.cx + 0.7, r.y1 - 0.7, z, 15)
        out.prop("plant_a", r.x0 + 0.45, r.y1 - 0.45, z, rng.uniform(0, 360))
        out.prop("plant_b", r.x1 - 0.45, r.y0 + 0.9, z, rng.uniform(0, 360))
        out.prop("side_table", r.x1 - 0.45, r.y1 - 0.4, z, 0)
        out.prop("oil_lamp", r.x1 - 0.45, r.y1 - 0.4, z + 0.55, 0)
        out.prop("mirror", r.cx, r.y1, z + 1.9, 0)
        out.prop("chandelier", r.cx, r.cy, hang)
        out.light(r.cx, r.cy, hang - 0.6, max(W, Dp) * 0.9, 60)
        out.cam("hall", r.cx - 0.4, r.y1 - 0.5, z + 1.6, r.cx + 0.2, r.y0, z + 1.6)
        out.cam("hall_ceiling", r.cx, r.y0 + 1.2, z + 1.2, r.cx, r.cy + 1.0, r.z1)
    elif style == "salon":
        cy = r.cy
        rug(mb, r.cx + 0.3, cy, z, min(2.4, W - 3.0), min(2.8, Dp - 0.8), "rug_jute")
        out.prop("sofa_a", r.x1 - 0.5, cy, z, -90)
        out.prop("lounge", r.x0 + 1.0, cy - 0.75, z, 60)
        out.prop("lounge", r.x0 + 1.0, cy + 0.75, z, 120)
        out.prop("coffee_low", r.cx + 0.3, cy, z, 0)
        out.prop("books", r.cx - 0.2, cy, z + 0.39, 90)
        out.prop("vase_ceramic", r.cx + 0.2, cy + 0.3, z + 0.39, 0)
        out.prop("lantern_hang", r.cx, cy, r.z1)
        out.light(r.cx, cy, r.z1 - 1.0, max(W, Dp) * 0.8, 30)
        out.cam("salon", r.x0 + 1.4, r.y0 + 1.2, z + 1.4, r.x1 - 1.0, r.y1 - 0.5, z + 1.2)
    elif style == "blue":
        rug(mb, r.cx, r.cy, z, min(2.2, W - 1.4), min(3.0, Dp - 1.6), "rug_kilim")
        out.prop("sofa_wood", r.cx, r.y1 - 0.5, z, 0)
        out.prop("chair_painted", r.x0 + 0.5, r.cy - 0.5, z, 90)
        out.prop("chair_painted", r.x0 + 0.5, r.cy + 0.4, z, 90)
        out.prop("armchair", r.x1 - 0.6, r.cy, z, -90)
        out.prop("coffee_a", r.cx, r.cy, z, 0)
        out.prop("tea_set", r.cx, r.cy, z + 0.53, 0)
        out.prop("plant_a", r.x0 + 0.4, r.y1 - 0.4, z, rng.uniform(0, 360))
        out.prop("plant_b", r.x1 - 0.4, r.y1 - 0.45, z, rng.uniform(0, 360))
        out.prop("side_table", r.x0 + 0.45, r.y0 + 0.5, z, 0)
        out.prop("oil_lamp", r.x0 + 0.45, r.y0 + 0.5, z + 0.55, 0)
        out.prop("frame_b", r.x1, r.cy + 1.2, z + 1.7, -90)
        out.prop("clock", r.cx + 1.2, r.y1, z + 2.0, 0)
        out.light(r.cx, r.cy, r.z1 - 0.5, max(W, Dp) * 0.8, 25)
        out.cam("blue", r.cx - W * 0.25, r.y0 + 1.3, z + 1.5, r.cx + 0.3, r.y1, z + 1.2)
    elif style == "liwan":
        # an L of built-in sofa along the back and one side, cushions against the wall
        back = r.free_spans("back", r.x0 + 0.05, r.x1 - 0.05)
        for lo, hi in back:
            bench_run(mb, r, "back", lo, hi, seat=0.4, depth=0.85, base_m="stone", seat_m="linen", bolster_m="cushion_navy")
        for lo, hi in r.free_spans("left", r.y0 + 1.2, r.y1 - 0.9):
            bench_run(mb, r, "left", lo, hi, seat=0.4, depth=0.85, base_m="stone", seat_m="linen", bolster_m="cushion_navy")
        rug(mb, r.cx, r.cy + 0.3, z, min(2.4, W - 2.2), min(3.0, Dp - 2.2), "rug_kilim", yaw90=True)
        out.prop("coffee_a", r.cx, r.cy + 0.3, z, 0)
        out.prop("tea_set", r.cx - 0.2, r.cy + 0.3, z + 0.53, 0)
        out.prop("jug", r.cx + 0.45, r.cy + 0.25, z + 0.53, 0)
        out.prop("books", r.cx + 0.1, r.cy + 0.45, z + 0.53, 0)
        # a carved chest and niches with lanterns and pots on the back wall
        out.prop("cabinet_painted", r.x1 - 0.75, r.y1 - 0.3, z, 0)
        out.prop("vase_brass", r.x1 - 1.05, r.y1 - 0.3, z + 1.18, 0)
        out.prop("diya", r.x1 - 0.45, r.y1 - 0.3, z + 1.18, 0)
        for k, x in enumerate((r.x0 + W * 0.3, r.x0 + W * 0.7)):
            shelf(mb, x - 0.45, x + 0.45, r.y1 - 0.28, r.y1, z + 1.75)
            out.prop("lantern" if k == 0 else "vase_small", x, r.y1 - 0.14, z + 1.75, 0)
        out.prop("plant_a", r.x0 + 0.5, r.y0 + 0.5, z, rng.uniform(0, 360))
        out.prop("lantern_hang", r.cx, r.cy, hang)
        out.light(r.cx, r.cy, hang - 1.0, max(W, Dp) * 0.8, 25)
        out.cam("liwan", r.x1 - 0.7, r.y0 + 0.3, z + 1.4, r.x0 + 1.5, r.y1, z + 0.9)
    elif style == "rustic":
        # the edge raised 25 cm round three walls, with mattresses on it
        ledge = 0.25
        for side, lo, hi in (("left", r.y0 + 0.1, r.y1 - 0.1), ("back", r.x0 + 0.85, r.x1 - 0.85), ("right", r.y0 + 0.1, r.y1 - 0.1)):
            for a, b in r.free_spans(side, lo, hi):
                if side in ("left", "right"):
                    xw = r.x0 if side == "left" else r.x1
                    xa, xb = sorted((xw, xw + (0.85 if side == "left" else -0.85)))
                    mb.box(xa, xb, a, b, z, z + ledge, "screed", skip=("-z",))
                else:
                    mb.box(a, b, r.y1 - 0.85, r.y1, z, z + ledge, "screed", skip=("-z",))
                mattress_run(mb, r, side, a, b, z + ledge)
        # a wooden post holding the middle beam
        mb.box(r.cx - 0.12, r.cx + 0.12, r.cy - 0.12, r.cy + 0.12, z, r.z1, "beam")
        mb.box(r.cx - 0.13, r.cx + 0.13, r.y0, r.y1, r.z1 - 0.3, r.z1 - 0.15, "beam", skip=("+z",))
        out.prop("chair", r.cx - 1.0, r.y0 + 1.0, z, 160)
        out.prop("chair", r.cx + 0.8, r.y0 + 0.9, z, 205)
        out.prop("side_table", r.x0 + 1.2, r.y1 - 1.2, z, 0)
        out.prop("tv", r.x1 - 1.3, r.y1 - 0.4, z + ledge, 0)
        out.prop("frame_a", r.cx - 0.8, r.y1, z + 1.9, 0)
        out.prop("frame_b", r.cx + 0.4, r.y1, z + 1.85, 0)
        out.prop("frame_a", r.x0, r.cy + 0.6, z + 1.9, 90)
        out.prop("suitcase", r.x1 - 0.5, r.y0 + 0.4, z, 90)
        out.prop("plant_b", r.x0 + 0.5, r.y0 + 0.5, z, 0)
        # bare bulbs on flexes
        for x in (r.cx - W * 0.25, r.cx + W * 0.25):
            mb.box(x - 0.004, x + 0.004, r.cy - 0.004, r.cy + 0.004, r.z1 - 0.85, r.z1 - 0.18, "wire_in")
            mb.cylinder(x, r.cy, r.z1 - 0.95, r.z1 - 0.85, 0.035, "bulb", segs=10)
            out.light(x, r.cy, r.z1 - 1.0, max(W, Dp) * 0.7, 25, (1.0, 0.8, 0.55))
        out.cam("rustic", r.x0 + 1.2, r.y0 + 1.3, z + 1.5, r.x1 - 1.0, r.y1, z + 0.9)
    elif style == "ruin":
        rubble(mb, r, rng, n=int(W * Dp * 2.5))
        ceiling_holes(mb, r, rng)
        out.prop("sofa_b", r.cx - 0.6, r.cy + 0.6, z, 170)
        out.prop("sofa_a", r.x0 + 0.6, r.cy - 0.3, z, 100)
        out.prop("box", r.x1 - 0.7, r.y1 - 0.5, z, 30)
        out.prop("box", r.x1 - 1.1, r.y1 - 0.6, z, -20)
        out.prop("chair", r.cx + 1.0, r.y0 + 1.0, z, 140)
        out.prop("frame_a", r.x0, r.cy + 1.0, z + 1.8, 75)
        fireplace(mb, r, "right", r.cy, rng)
        out.light(r.cx, r.cy, r.z1 - 0.4, max(W, Dp) * 0.6, 4, (0.9, 0.9, 1.0))
        out.cam("ruin", r.x0 + 1.2, r.y0 + 1.3, z + 1.5, r.x1 - 1.5, r.y1, z + 0.6)


# ---------------------------------------------------------------- the open houses


def wall_finish(rooms, default):
    def f(p):
        for r in rooms:
            if r.contains(p[0], p[1], p[2] - 0.01, pad=0.6):
                return FINISH[r.style]["wall"]
        return default
    return f


def open_stone_house(name, w, d, floors, rng, styles):
    """A cut-stone house with rooms: thick walls, open windows and doors, furnished rooms.
    styles: one per floor; an upper floor of a two-storey house is a central hall between two rooms
    (styles[1] is the hall, the side rooms are diwan and blue; or ruins throughout)."""
    mb = K.MB((rng.uniform(0, 2), rng.uniform(0, 2)))
    inside = K.MB()
    fh = 4.0
    H = fh * floors
    D = 0.5
    z0 = 0.08
    K.plinth(mb, w, d, "stone")
    shutter = "shutter_green" if rng.random() < 0.6 else "shutter_blue"
    xi0, xi1, yi0, yi1 = -w / 2 + D, w / 2 - D, -d / 2 + D, d / 2 - D
    rooms = []
    for fl in range(floors):
        zf = z0 + fl * fh + 0.02
        zc = z0 + (fl + 1) * fh - 0.35
        st = styles[fl]
        if fl == 1 and st == "hall":
            pt = 0.3
            hx = 2.2
            rooms.append(Room(xi0, -hx - pt / 2, yi0, yi1, zf, zc, "diwan", f"f{fl}_left"))
            rooms.append(Room(-hx + pt / 2, hx - pt / 2, yi0, yi1, zf, zc, "hall", f"f{fl}_hall"))
            rooms.append(Room(hx + pt / 2, xi1, yi0, yi1, zf, zc, "blue", f"f{fl}_right"))
        else:
            rooms.append(Room(xi0, xi1, yi0, yi1, zf, zc, st, f"f{fl}"))
    finish = wall_finish(rooms, "lime")
    vb = [fl * fh for fl in range(1, floors)]
    xb = sorted({round(x, 3) for r in rooms for x in (r.x0 - 0.15, r.x1 + 0.15) if xi0 + 0.1 < x < xi1 - 0.1})
    fs = [
        K.Facade(mb, (-w / 2, -d / 2, z0), (1, 0, 0), w, H, "stone", depth=D, inner=finish, clip=(D, D), breaks=([x + w / 2 for x in xb], vb)),
        K.Facade(mb, (w / 2, -d / 2, z0), (0, 1, 0), d, H, "stone", depth=D, inner=finish, clip=(D, D), breaks=((), vb)),
        K.Facade(mb, (w / 2, d / 2, z0), (-1, 0, 0), w, H, "stone", depth=D, inner=finish, clip=(D, D), breaks=([w / 2 - x for x in xb], vb)),
        K.Facade(mb, (-w / 2, d / 2, z0), (0, -1, 0), d, H, "stone", depth=D, inner=finish, clip=(D, D), breaks=((), vb)),
    ]
    front, right, back, left = fs
    for fl in range(floors):
        v = fl * fh
        leaf = FINISH[styles[fl]]["leaf"]
        if fl == 0 and styles[0] == "liwan":
            # the loggia: three tall arches across the front instead of a door and windows
            n = 3
            span = min(2.6, (w - 1.6) / n - 0.6)
            gap = (w - n * span) / (n + 1)
            for k in range(n):
                u0 = gap + k * (span + gap)
                front.add(u0, u0 + span, v, v + 3.5, kind="door", arch=True, fill="none")
        elif fl == 0:
            front.add(w / 2 - 0.75, w / 2 + 0.75, v, v + 3.2, kind="door", arch=True, fill="door_open", leaf="door_green" if shutter == "shutter_green" else "wood")
            for u in (w / 2 - 3.4, w / 2 + 2.2):
                front.add(u, u + 1.2, v + 0.9, v + 3.0, arch=True, shutters=shutter, fill="open", leaf=leaf)
        else:
            cw = 0.95
            for k in (-1, 0, 1):
                uc = w / 2 + k * (cw + 0.18)
                front.add(uc - cw / 2, uc + cw / 2, v + 0.6, v + 3.4, arch=True, fill="open", leaf=leaf)
            K.balcony(mb, front, w / 2 - 1.9, w / 2 + 1.9, v + 0.6, depth=0.9)
            for u in (1.0, w - 2.2):
                front.add(u, u + 1.2, v + 0.9, v + 3.0, arch=True, shutters=shutter, fill="open", leaf=leaf)
        # the sides: two windows each, open; the back: two, one of them stained glass in a diwan
        for f, length in ((right, d), (left, d)):
            for uc in (length * 0.3, length * 0.7):
                f.add(uc - 0.6, uc + 0.6, v + 0.9, v + 3.0, arch=True, shutters=shutter if rng.random() < 0.7 else None, fill="open", leaf=leaf)
        stained = set()
        for uc in (w * 0.18, w * 0.82):
            # back wall seen from outside: u runs from x = w/2 to -w/2; the diwan is on the left (x < 0), i.e. at large u
            x = w / 2 - uc
            room = next((r for r in rooms if r.contains(x, (yi0 + yi1) / 2, z0 + v + 1.0)), None)
            if room is not None and room.style == "diwan" and room.name not in stained:
                stained.add(room.name)
                f_u0 = w / 2 - (room.x1)
                f_u1 = w / 2 - (room.x0)
                c = (f_u0 + f_u1) / 2
                back.add(c - 0.65, c + 0.65, v + 0.5, v + 3.3, arch=True, fill="stained")
            else:
                back.add(uc - 0.6, uc + 0.6, v + 0.9, v + 3.0, arch=True, shutters=shutter, fill="open", leaf=leaf)
    for f in fs:
        f.build()
    # the floor slab's underside and the ground floor's footing are hidden; the plinth stands as before
    mb.box(-w / 2 - 0.12, w / 2 + 0.12, -d / 2 - 0.12, d / 2 + 0.12, H + 0.08 - 0.25, H + 0.08, "stone", skip=("-z",))
    K.hipped_roof(mb, w, d, H + 0.08)
    # partitions between the upper rooms, each with an arched doorway to the hall
    for r in rooms:
        if r.style == "hall":
            for x, a_m, b_m, hall_side in ((r.x0 - 0.15, "lime_white", "lime", "left"), (r.x1 + 0.15, "lime", "wall_blue", "right")):
                # a 30 cm wall along y centred on x. With right = -y the facade's outer face (a_m) looks to -x,
                # at its origin, and its inner face (b_m) to +x, 30 cm further; u runs from the back (yi1) forward
                f = K.Facade(inside, (x - 0.15, yi1, r.z0 - 0.02), (0, -1, 0), yi1 - yi0, r.z1 - r.z0 + 0.4, a_m, depth=0.3, inner=b_m)
                dc = (yi1 - yi0) * 0.65
                f.add(dc - 0.6, dc + 0.6, 0.0, 2.7, kind="door", arch=True, fill="none")
                f.build()
                span = (yi1 - dc - 0.6, yi1 - dc + 0.6)
                for rr in rooms:
                    if rr is not r and abs(rr.z0 - r.z0) < 0.1 and abs((rr.x1 if hall_side == "left" else rr.x0) - (r.x0 if hall_side == "left" else r.x1)) < 0.4:
                        rr.doors["right" if hall_side == "left" else "left"].append(span)
                r.doors[hall_side].append(span)
    register_openings(rooms, fs, lambda z: z0 + math.floor((z - z0 + 0.5) / fh) * fh)
    connect_floors(inside, rooms)
    out = Out()
    for r in rooms:
        if r.style == "salon" or (r.style == "ruin" and r.z0 < 1):
            # the arched screen two-fifths of the way back (images 5 and 7)
            ys = r.y0 + (r.y1 - r.y0) * 0.58
            front_part = Room(r.x0, r.x1, r.y0, ys - 0.15, r.z0, r.z1, r.style, r.name + "_front")
            front_part.doors, front_part.windows = r.doors, r.windows
            arcade_screen(inside, r, ys, r.z0 - 0.02, r.z1 + 0.3, pointed=r.style == "ruin", wall_m=FINISH[r.style]["wall"])
            if r.style == "ruin":
                ceiling(inside, Room(r.x0, r.x1, ys + 0.15, r.y1, r.z0, r.z1, "ruin", ""), "ceiling_ruin", rng)
            back_part = Room(r.x0, r.x1, ys + 0.15, r.y1, r.z0, r.z1, r.style, r.name + "_back")
            furnish(inside, front_part, rng, out, name)
            floor_face(inside, Room(r.x0, r.x1, ys - 0.15, ys + 0.15, r.z0, r.z1, r.style, ""), FINISH[r.style]["floor"])
            floor_face(inside, back_part, FINISH[r.style]["floor"])
            if r.style == "salon":
                ceiling(inside, Room(r.x0, r.x1, ys - 0.15, r.y1, r.z0, r.z1, "salon", ""), None, rng)
                out.prop("table_round", back_part.cx, back_part.cy, back_part.z0, 0)
                for a in range(4):
                    ang = a * 90 + 45
                    # at (sin a, -cos a) from the table, facing back to it
                    out.prop("chair_painted", back_part.cx + 0.85 * math.sin(math.radians(ang)), back_part.cy - 0.85 * math.cos(math.radians(ang)), back_part.z0, ang + 180)
                out.prop("cabinet", back_part.x0 + 0.42, back_part.cy, back_part.z0, 90)
                out.prop("lantern_hang", back_part.cx, back_part.cy, r.z1)
                out.light(back_part.cx, back_part.cy, r.z1 - 1.0, 5, 20)
            else:
                rubble(inside, back_part, rng, n=40, piles=2)
                out.prop("box", back_part.cx, back_part.cy, back_part.z0, 15)
        else:
            furnish(inside, r, rng, out, name)
    mb.extend(inside)
    return mb.build(name), out


def open_concrete_house(name, w, d, floors, rng, styles, finish_mat="plaster", unfinished=0, rebar=False):
    """A concrete house whose lower floors (one per style) are open and furnished; the rest stay closed."""
    mb = K.MB((rng.uniform(0, 2), rng.uniform(0, 2)))
    inside = K.MB()
    fh = 3.05
    D = 0.3
    z0 = 0.08
    K.plinth(mb, w, d, "roughcon")
    H = fh * floors
    xi0, xi1, yi0, yi1 = -w / 2 + D, w / 2 - D, -d / 2 + D, d / 2 - D
    rooms = [Room(xi0, xi1, yi0, yi1, z0 + fl * fh + 0.02, z0 + (fl + 1) * fh - 0.25, st, f"f{fl}") for fl, st in enumerate(styles)]
    finish = wall_finish(rooms, "lime")
    vb = [fl * fh for fl in range(1, floors)]
    fs = [
        K.Facade(mb, (-w / 2, -d / 2, z0), (1, 0, 0), w, H, finish_mat, depth=D, inner=finish, clip=(D, D), breaks=((), vb)),
        K.Facade(mb, (w / 2, -d / 2, z0), (0, 1, 0), d, H, finish_mat, depth=D, inner=finish, clip=(D, D), breaks=((), vb)),
        K.Facade(mb, (w / 2, d / 2, z0), (-1, 0, 0), w, H, finish_mat, depth=D, inner=finish, clip=(D, D), breaks=((), vb)),
        K.Facade(mb, (-w / 2, d / 2, z0), (0, -1, 0), d, H, finish_mat, depth=D, inner=finish, clip=(D, D), breaks=((), vb)),
    ]
    front, right, back, left = fs
    shutter = rng.choice(["shutter_green", "alu", "shutter_blue"])
    for fl in range(floors):
        v = fl * fh
        open_ = fl < len(styles)
        leaf = FINISH[styles[fl]]["leaf"] if open_ else None
        wf = dict(fill="open", leaf=leaf) if open_ else {}
        if fl == 0:
            front.add(w / 2 - 0.6, w / 2 + 0.6, v + 0.1, v + 2.3, kind="door", fill="door_open" if open_ else "door_green", leaf="leaf_green")
            front.add(1.0, 2.6, v + 0.9, v + 2.3, shutters=shutter if rng.random() < 0.5 else None, **wf)
            front.add(w - 2.6, w - 1.0, v + 0.9, v + 2.3, **wf)
        else:
            if rng.random() < 0.8:
                K.balcony(mb, front, 0.6, w - 0.6, v + 0.02, depth=rng.uniform(1.1, 1.5))
                front.add(w / 2 - 1.3, w / 2 + 1.3, v + 0.1, v + 2.3, kind="door", **(dict(fill="door_open", leaf=leaf) if open_ else dict(fill="glass")))
            else:
                front.add(w / 2 - 0.8, w / 2 + 0.8, v + 0.9, v + 2.3, **wf)
            front.add(0.9, 2.3, v + 0.9, v + 2.3, shutters=shutter if rng.random() < 0.35 else None, ac="ac" if rng.random() < 0.35 else None, **wf)
            front.add(w - 2.3, w - 0.9, v + 0.9, v + 2.3, **wf)
        for f, length in ((right, d), (left, d), (back, w)):
            n = max(1, int(length / 3.8))
            for k in range(n):
                u = (k + 0.5) * length / n - 0.65
                f.add(u, u + 1.3, v + 0.9, v + 2.3, ac="ac" if rng.random() < 0.15 else None, **wf)
    for f in fs:
        f.build()
    for fl in range(1, floors + 1):
        z = 0.08 + fl * fh
        mb.box(-w / 2 - 0.04, w / 2 + 0.04, -d / 2 - 0.04, d / 2 + 0.04, z - 0.22, z, "roughcon", skip=("-z", "+z"))
    zt = 0.08 + H
    if unfinished:
        mb.box(-w / 2, w / 2, -d / 2, d / 2, zt - 0.22, zt, "roughcon", skip=("-z",))
        K.columns(mb, w, d, zt, fh - 0.25, rebar_len=0)
        K.flat_roof(mb, w, d, zt + fh, rng, parapet=0, tanks=int(rng.integers(1, 3)), solar=False, rebar=True)
    else:
        K.flat_roof(mb, w, d, zt, rng, tanks=int(rng.integers(2, 5)), solar=rng.random() < 0.7, rebar=rebar, wall_mat=finish_mat)
    # a ceiling sealing the last open floor from the closed ones above
    register_openings(rooms, fs, lambda z: z0 + math.floor((z - z0 + 0.5) / fh) * fh)
    connect_floors(inside, rooms)
    out = Out()
    for r in rooms:
        furnish(inside, r, rng, out, name)
    mb.extend(inside)
    return mb.build(name), out


def variant_name(kit, styles):
    return f"{kit}__{'_'.join(styles)}"


def build_open(kit, styles, w, d, rng):
    name = f"House_{variant_name(kit, styles)}"
    if kit.startswith("stone"):
        floors = {"stone_1": 1, "stone_2": 2, "stone_3": 1, "stone_4": 2}[kit]
        return open_stone_house(name, w, d, floors, rng, list(styles))
    floors, fin, unfinished, rebar = {
        "concrete_1": (2, "plaster", 0, False),
        "concrete_2": (3, "render", 0, True),
        "concrete_3": (2, "plaster", 1, False),
        "concrete_4": (3, "concrete", 0, False),
        "concrete_5": (1, "plaster", 0, True),
        "concrete_6": (4, "render", 0, False),
        "concrete_7": (2, "block", 1, False),
        "concrete_8": (3, "plaster", 0, True),
        "concrete_9": (4, "plaster", 1, False),
        "concrete_10": (2, "block", 0, True),
    }[kit]
    return open_concrete_house(name, w, d, floors, rng, list(styles), finish_mat=fin, unfinished=unfinished, rebar=rebar)
