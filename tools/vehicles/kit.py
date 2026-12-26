"""A small modelling kit for the vehicles and drones (needs `bpy`, numpy, shapely, scikit-image).

Everything is made from a few ideas:
  Form     a solid given by a function f(points) that is negative inside; its
           surface is found by shooting rays at it, its slope gives the shading
  Patch    a flat sheet of paper laid on a Form: 2D drawings on it become curved
           panels, with real gaps, rolled edges, trims and seals
  Model    collects triangles, each corner with a direction, a material, a place
           on the picture sheet and how much sky it sees (`shade`)
Lengths are metres; x is across, y up, z forward (drones: -z is forward).
"""
import json, math, struct
import bpy  # (first: mathutils comes with it)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
from shapely.geometry import Polygon, MultiPolygon, Point, LineString, box as sbox
from shapely import affinity, contains_xy
from shapely.ops import unary_union

def unit(v):
    v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)

# ---------------------------------------------------------------- forms
def rmax(a, b, r):
    """Where two slopes meet, rounded with radius r (the common inside of both)."""
    return np.minimum(np.maximum(a, b) + r, 0) + np.hypot(np.maximum(a + r, 0), np.maximum(b + r, 0)) - r
def rmin(a, b, r): return -rmax(-a, -b, r)
def smooth(a, b, x): t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def curve(points):
    """A smooth line through (x, y) points, flat outside them (monotone cubic)."""
    from scipy.interpolate import PchipInterpolator
    p = np.array(points, float); f = PchipInterpolator(p[:, 0], p[:, 1])
    return lambda x: f(np.clip(x, p[0, 0], p[-1, 0]))
def line(points): p = np.array(points, float); return lambda x: np.interp(x, p[:, 0], p[:, 1])

def slope(f, p, e=4e-4):
    g = np.stack([f(p + np.eye(3)[k] * e) - f(p - np.eye(3)[k] * e) for k in range(3)], -1); return unit(g)

def shoot(f, o, d, far=6.0):
    """Where rays from o along d first meet the form."""
    o = np.asarray(o, float); d = unit(d); t = np.zeros(len(o)); step = 0.03; hit = np.zeros(len(o), bool); lo = np.zeros(len(o)); v = f(o); best, at = v.copy(), np.zeros(len(o))
    for _ in range(int(far / step)):
        n = np.where(hit, t, t + np.maximum(step, np.minimum(np.abs(v) * .5, .4) * (v > .08))); w = f(o + d * n[:, None]); new = (~hit) & (w <= 0) & (v > 0)
        at = np.where(w < best, n, at); best = np.minimum(best, w); lo = np.where(new, t, lo); t = np.where(hit, t, n); hit |= new; v = np.where(hit, v, w)
        if hit.all() or (t[~hit] > far).all(): break
    a, b = lo.copy(), t.copy()
    for _ in range(26):
        m = (a + b) / 2; inside = f(o + d * m[:, None]) <= 0; b = np.where(inside, m, b); a = np.where(inside, a, m)
    b = np.where(hit, b, at)   # (those that miss stop where they came nearest)
    if (~hit & (best > .03)).any(): print('   (rays that missed by', round(float(best[~hit].max()), 3), ')', np.c_[o, d][~hit][:2].round(3).tolist())
    return o + d * b[:, None]

class Patch:
    """A sheet laid on a form. `ray(uv)` gives where each point of the sheet is shot from, and which way."""
    def __init__(self, form, ray): self.form, self.ray = form, ray
    def __call__(self, uv, lift=0.0):
        uv = np.asarray(uv, float); o, d = self.ray(uv); p = shoot(self.form, o, d); n = slope(self.form, p)
        return p + n * np.reshape(lift, (-1, 1)), n
    def find(self, p, area):
        """Where on the sheet the points p of the form lie, looking inside area (u0, v0, u1, v1): seams are drawn once and found on the next sheet."""
        p = np.asarray(p, float); g = np.stack(np.meshgrid(np.linspace(area[0], area[2], 60), np.linspace(area[1], area[3], 60)), -1).reshape(-1, 2); o, d = self.ray(g)
        def miss(uv): o, d = self.ray(uv); w = p - o; return w - d * (w * d).sum(1, keepdims=True)
        w = p[:, None] - o[None]; along = (w * d).sum(-1); off = np.linalg.norm(w - d * along[..., None], axis=-1) + (along < -.05) * 9; uv = g[off.argmin(1)].copy(); e = 1e-5
        for _ in range(14):
            m = miss(uv); J = np.stack([(miss(uv + [e, 0]) - m) / e, (miss(uv + [0, e]) - m) / e], -1); A = np.einsum('nki,nkj->nij', J, J) + np.eye(2) * 1e-9; uv = uv - np.clip(np.linalg.solve(A, np.einsum('nki,nk->ni', J, m)[..., None])[..., 0], -.03, .03)
        bad = np.linalg.norm(miss(uv), axis=1).max()
        if bad > .003: print('   (a seam is off by', round(float(bad) * 1000, 1), 'mm)')
        return uv

def flat(form, origin, u, v):
    """Drawn as seen from far away: the sheet's axes are u and v, `origin` outside the form."""
    origin, u, v = (np.array(a, float) for a in (origin, u, v)); d = -unit(np.cross(u, v))
    if (d @ -origin) < 0 and np.linalg.norm(origin) > 0: d = -d
    return Patch(form, lambda uv: (origin + uv[:, :1] * u + uv[:, 1:] * v, np.repeat(d[None], len(uv), 0)))

def wrapped(form, axis, first, second, corner, r, out=1.0):
    """A sheet that lies on one face and folds over a rounded edge onto the next one.
    Its first axis runs along `axis`; the second along the paper: up to 0 it lies on the
    face that looks towards `first`, then round the edge (radius r about the point
    corner(s)), then on over the face that looks towards `second`."""
    A, F, S = (np.array(a, float) for a in (axis, first, second))
    def ray(uv):
        s, t = uv[:, 0], uv[:, 1]; q = math.pi / 2 * r; a = np.clip(t / r, 0, math.pi / 2)
        c = np.asarray(corner(s), float); dirs = np.cos(a)[:, None] * F + np.sin(a)[:, None] * S
        o = c + np.minimum(t, 0)[:, None] * S - np.maximum(t - q, 0)[:, None] * F
        return o + dirs * out, -dirs
    return Patch(form, ray)

# ---------------------------------------------------------------- drawing on sheets
def poly(points, r=0.0, steps=5):
    """A closed outline; its corners rounded with radius r (one number, or one for each corner)."""
    p = [np.array(q[:2], float) for q in points]; n = len(p); rs = [r] * n if np.isscalar(r) else list(r); out = []
    for i in range(n):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]; u, v = unit(a - b), unit(c - b); ang = math.acos(np.clip(u @ v, -1, 1))
        if rs[i] <= 0 or ang > math.pi - .02: out.append(b); continue
        k = min(rs[i] / math.tan(ang / 2), .49 * np.linalg.norm(a - b), .49 * np.linalg.norm(c - b)); s, e = b + u * k, b + v * k
        for j in range(steps + 1): t = j / steps; out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e)
    return Polygon(out)
def rect(x, y, w, h, r=0.0, steps=5): return poly([(x - w / 2, y - h / 2), (x + w / 2, y - h / 2), (x + w / 2, y + h / 2), (x - w / 2, y + h / 2)], r, steps)
def disc(x, y, r, n=32, squash=1.0): return Polygon([(x + r * math.cos(a), y + r * squash * math.sin(a)) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)])
def pieces(g):
    if g.is_empty: return []
    return [p for p in (g.geoms if hasattr(g, 'geoms') else [g]) if isinstance(p, Polygon) and p.area > 1e-7]

def ring(coords, gap):
    """The points of an outline, long sides cut into steps of at most (gap u, gap v)."""
    c = np.array(coords, float)[:, :2]; c = c[:-1] if np.allclose(c[0], c[-1]) else c; out = []
    for a, b in zip(c, np.roll(c, -1, 0)):
        n = max(1, int(math.ceil(np.linalg.norm((b - a) / gap) - 1e-6)))
        out += [a + (b - a) * k / n for k in range(n)]
    out = np.array(out); keep = np.linalg.norm(out - np.roll(out, 1, 0), axis=1) > 1e-5; return out[keep]

def inward(r):
    """For each point of an outline (anticlockwise): the step that moves both of its sides in by one."""
    a, b = unit(r - np.roll(r, 1, 0)), unit(np.roll(r, -1, 0) - r); na, nb = np.stack([-a[:, 1], a[:, 0]], 1), np.stack([-b[:, 1], b[:, 0]], 1)
    m = na + nb; k = np.maximum((m * m).sum(1) / 2, .35); return m / k[:, None]

def fill(outer, holes, gap, creases=()):
    """Triangles filling an outline with holes: (points, triangles); the outline's points come first."""
    g = np.array(gap, float); area = Polygon(outer, holes); rings = [outer] + list(holes); edge = np.concatenate(rings)
    core = affinity.scale(area, 1 / g[0], 1 / g[1], origin=(0, 0)).buffer(-.45); pts = [edge]
    if not core.is_empty:
        x0, y0, x1, y1 = core.bounds; ys = np.arange(math.ceil(y0), y1, .87); grid = []
        for j, y in enumerate(ys): xs = np.arange(math.floor(x0) + (j % 2) * .5, x1, 1.0); grid.append(np.stack([xs, np.full(len(xs), y)], 1))
        if grid:
            grid = np.concatenate(grid); near = [affinity.scale(LineString(c), 1 / g[0], 1 / g[1], origin=(0, 0)) for c in creases]
            if near: near = unary_union(near).buffer(.42); grid = grid[~contains_xy(near, grid[:, 0], grid[:, 1])]
            if len(grid): grid = grid[contains_xy(core, grid[:, 0], grid[:, 1])]; pts.append(grid * g)
    P = np.concatenate(pts); edges, k = [], 0
    for r in rings: n = len(r); edges += [(k + i, k + (i + 1) % n) for i in range(n)]; k += n
    # creases: lines the triangles must follow, so that light breaks cleanly along them
    core_ = area.buffer(-.007)
    for c in creases:
        for q in getattr(LineString(c).intersection(core_), 'geoms', [LineString(c).intersection(core_)]):
            if q.is_empty or q.geom_type != 'LineString' or q.length < .01: continue
            a = np.array(q.coords); s = np.concatenate([[a[0]]] + [a[i] + (a[i + 1] - a[i]) * np.linspace(0, 1, max(1, math.ceil(np.linalg.norm((a[i + 1] - a[i]) / g))) + 1)[1:, None] for i in range(len(a) - 1)])
            edges += [(len(P) + i, len(P) + i + 1) for i in range(len(s) - 1)]; P = np.concatenate([P, s])
    v, _, f, src, _, _ = delaunay_2d_cdt([Vector(p) for p in P / g], edges, [], 0, 1e-6)
    v = np.array([list(q) for q in v]) * g; tri = np.array([t for t in f if len(t) == 3])
    if not len(tri): return P, np.zeros((0, 3), int)
    c = v[tri].mean(1); tri = tri[contains_xy(area, c[:, 0], c[:, 1])]
    a = np.cross(np.c_[v[tri[:, 1]] - v[tri[:, 0]], np.zeros(len(tri))], np.c_[v[tri[:, 2]] - v[tri[:, 0]], np.zeros(len(tri))])[:, 2]; tri[a < 0] = tri[a < 0][:, ::-1]
    # the outline's points keep their places at the front
    order = {}; 
    for i, s in enumerate(src):
        for q in s: order[q] = i
    if len(v) == len(P) and all(order.get(i) == i for i in range(len(edge))): return v, tri[np.abs(a) > 1e-9]
    where = np.array([order.get(i, i) for i in range(len(edge))]); lead = v[where]; tri = tri + len(edge); back = {int(w) + len(edge): i for i, w in enumerate(where)}
    tri = np.vectorize(lambda i: back.get(int(i), int(i)))(tri); return np.concatenate([lead, v]), tri[np.abs(a) > 1e-9]

# ---------------------------------------------------------------- the model
class Model:
    def __init__(self, materials, detail=1.0, small=True):
        """detail: how finely round things are cut (1 = close up). small: draw the small parts at all."""
        self.materials, self.detail, self.small = materials, detail, small
        self.P, self.N, self.M, self.U, self.T, self.G, self.count = [], [], [], [], [], [], 0
        self.group = 0; self.mirror = False
    def part(self, k): self.group = k; return self

    def add(self, p, n, tri, mat, uv=None):
        p, n, tri = np.asarray(p, float).reshape(-1, 3), np.asarray(n, float).reshape(-1, 3), np.asarray(tri, int).reshape(-1, 3)
        if not len(tri): return
        # every triangle faces the way its corners do
        c = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]); back = (c * n[tri].sum(1)).sum(1) < 0; tri = np.where(back[:, None], tri[:, ::-1], tri)
        uv = np.zeros((len(p), 2)) if uv is None else np.asarray(uv, float)
        for side in ((1, -1) if self.mirror else (1,)):
            f = np.array([side, 1, 1.0]); self.P.append(p * f); self.N.append(n * f); self.T.append((tri if side > 0 else tri[:, ::-1]) + self.count); self.count += len(p)
            self.M.append(np.full(len(p), list(self.materials).index(mat))); self.U.append(uv); self.G.append(np.full(len(p), self.group))

    # -- on sheets
    def panel(self, sheet, area, mat, gap=(.12, .06), cut=.0022, roll=.0035, deep=.016, lift=0.0, uv=None, creases=(), inside=False):
        """A pressed panel: `cut` is taken off all round (half a gap), its edge rolls over and goes `deep` in."""
        g = np.array(gap) / self.detail
        for a in pieces(area.buffer(-cut, join_style='mitre') if cut else area):
            a = a.simplify(.0006 / self.detail); 
            if a.is_empty or not isinstance(a, Polygon): continue
            loops = [ring(np.array(a.exterior.coords) if a.exterior.is_ccw else np.array(a.exterior.coords)[::-1], g)]
            loops += [ring(np.array(h.coords) if h.is_ccw else np.array(h.coords)[::-1], g) for h in a.interiors]
            edge = self.small and roll > 0
            inner = [r + inward(r) * roll * (1 if i == 0 else -1) for i, r in enumerate(loops)] if edge else loops
            q, tri = fill(inner[0], inner[1:], g, creases)
            if not len(tri): continue
            p, n = sheet(q, lift); t = uv(q) if uv else None; self.add(p, -n if inside else n, tri, mat, t)
            if not edge or deep <= 0: continue
            k = 0
            for r, ri in zip(loops, inner):
                m = len(r); top, up = p[k:k + m], n[k:k + m]; k += m; b, bn = sheet(r, lift); out = unit(b - top); low = b - bn * roll * .75; end = b - bn * deep
                P = np.concatenate([top, low, low, end]); N = np.concatenate([up, unit(bn * .55 + out), out, out]); i = np.arange(m); j = (i + 1) % m
                T = np.concatenate([np.stack([o + i, o + j, o + m + j], 1) for o in (0, 2 * m)] + [np.stack([o + i, o + m + j, o + m + i], 1) for o in (0, 2 * m)])
                self.add(P, N, T, mat, None if uv is None else np.tile(uv(r), (4, 1)))

    def trim(self, sheet, path, profile, mat, closed=True, gap=(.08, .08), sharp=.8, caps=False):
        """A moulding that follows a line on a sheet. profile: (across, height) points, from its left side to its right."""
        g = np.array(gap) / self.detail
        for a in (pieces(path) if closed else [path]):
            if closed: r = ring(np.array(a.exterior.coords) if a.exterior.is_ccw else np.array(a.exterior.coords)[::-1], g); side = inward(r)
            else:
                c = np.array(a, float); r = [c[0]]
                for s, e in zip(c, c[1:]): n = max(1, math.ceil(np.linalg.norm((e - s) / g))); r += [s + (e - s) * k / n for k in range(1, n + 1)]
                r = np.array(r); d = np.gradient(r, axis=0); d = unit(d); side = np.stack([-d[:, 1], d[:, 0]], 1)
            at, up = sheet(r, 0)
            if len(r) > 8:   # straight stretches need no steps in between
                keep = straight(at, up, closed, .0008 / self.detail, .035 / self.detail); r, side, up = r[keep], side[keep], up[keep]
            self._sweep([sheet(r + side * x, h)[0] for x, h in profile], mat, closed, sharp, caps, [up])

    def _sweep(self, rows, mat, closed, sharp, caps=False, up=None):
        rows = np.array(rows); m, n = rows.shape[:2]; i = np.arange(n if closed else n - 1); j = (i + 1) % n; face = []
        for a in range(m - 1): 
            c = np.cross(np.roll(rows[a], -1, 0) - rows[a] if closed else np.gradient(rows[a], axis=0), rows[a + 1] - rows[a]); face.append(unit(c))
        mid = rows.mean(0); face = np.array(face); s = 1
        if up is not None: s = np.sign((face * up[0][None]).sum() + 1e-9)
        else: s = np.sign((face * (((rows[:-1] + rows[1:]) / 2) - mid)).sum() + 1e-9)
        face = face * s
        for a in range(m - 1):
            na = unit(face[a] + face[a - 1]) if a > 0 and (face[a] * face[a - 1]).sum(1).mean() > sharp else face[a]
            nb = unit(face[a] + face[a + 1]) if a < m - 2 and (face[a] * face[a + 1]).sum(1).mean() > sharp else face[a]
            self.add(np.concatenate([rows[a], rows[a + 1]]), np.concatenate([na, nb]), np.concatenate([np.stack([i, j, n + j], 1), np.stack([i, n + j, n + i], 1)]), mat)
        if caps and not closed:
            for e, d in ((0, -1), (n - 1, 1)): 
                q = rows[:, e]; t = unit(rows[:, -1].mean(0) - rows[:, 0].mean(0)) * d if n < 3 else unit(rows[:, e].mean(0) - rows[:, e + (1 if e == 0 else -1)].mean(0)); c = q.mean(0); k = np.arange(m - 1)
                self.add(np.concatenate([q, c[None]]), np.repeat(t[None], m + 1, 0), np.stack([k, k + 1, np.full(m - 1, m)], 1), mat)

    # -- free shapes
    def tube(self, path, r, mat, sides=8, closed=False, squash=1.0, up=(0, 1, 0), caps=True, uv=None):
        """A round bar along a line. r: one radius, or one for each point."""
        p = np.array(path, float); n = len(p); sides = max(4, int(round(sides * min(1, .35 + .65 * self.detail)))); rs = np.full(n, r) if np.isscalar(r) else np.array(r, float)
        t = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0)) if closed else unit(np.gradient(p, axis=0)); x = unit(np.cross(np.array(up, float) if abs(t @ np.array(up, float)).max() < .97 else [1.0, .2, .1], t)); y = np.cross(t, x)
        a = np.linspace(0, 2 * math.pi, sides, endpoint=False); d = np.cos(a)[None, :, None] * x[:, None] + np.sin(a)[None, :, None] * y[:, None] * squash
        P = p[:, None] + d * rs[:, None, None]; N = unit(np.cos(a)[None, :, None] * x[:, None] * squash + np.sin(a)[None, :, None] * y[:, None]); idx = np.arange(n * sides).reshape(n, sides); T = []
        for i in range(n if closed else n - 1): A, B = idx[i], idx[(i + 1) % n]; T += [np.stack([A, np.roll(A, -1), np.roll(B, -1)], 1), np.stack([A, np.roll(B, -1), B], 1)]
        self.add(P.reshape(-1, 3), N.reshape(-1, 3), np.concatenate(T), mat, uv)
        if caps and not closed:
            for e, s in ((0, -1), (n - 1, 1)):
                if rs[e] < 1e-5: continue
                k = np.arange(1, sides - 1); self.add(P[e], np.repeat((t[e] * s)[None], sides, 0), np.stack([0 * k, k, k + 1], 1), mat)

    def plate(self, area, y0, y1, mat, bevel=.0004, edge=None, gap=(.06, .06), turn=None, at=(0, 0, 0)):
        """A cut sheet lying flat: an outline (x, z) between two heights, its edges chamfered. turn: a 3x3 matrix, about 0, before moving to `at`."""
        R = np.eye(3) if turn is None else np.array(turn, float); at = np.array(at, float); b = bevel if self.small else 0
        for a in pieces(area):
            loops = [ring(np.array(c.coords) if c.is_ccw else np.array(c.coords)[::-1], np.array(gap) / self.detail) for c in [a.exterior] + list(a.interiors)]; ins = [r + inward(r) * b * (1 if i == 0 else -1) for i, r in enumerate(loops)]
            q, t = fill(ins[0], ins[1:], np.array(gap) * 3)
            put = lambda p, n, tri, m: self.add(np.asarray(p) @ R.T + at, np.asarray(n) @ R.T, tri, m)
            for y, s in ((y1, 1), (y0, -1)): put(np.stack([q[:, 0], 0 * q[:, 0] + y, q[:, 1]], 1), np.repeat([[0, s, 0.0]], len(q), 0), t, mat)
            for k, (r, ri) in enumerate(zip(loops, ins)):
                n = -inward(r) * (1 if k == 0 else -1); n = unit(np.stack([n[:, 0], 0 * n[:, 0], n[:, 1]], 1)); f = lambda c, y: np.stack([c[:, 0], 0 * c[:, 0] + y, c[:, 1]], 1); m = len(r); i = np.arange(m); j = (i + 1) % m; T = np.concatenate([np.stack([i, j, m + j], 1), np.stack([i, m + j, m + i], 1)])
                put(np.concatenate([f(r, y0 + b), f(r, y1 - b)]), np.concatenate([n, n]), T, edge or mat)
                if b: [put(np.concatenate([f(r, ya), f(ri, yb)]), unit(np.concatenate([n, n]) + [0, s, 0]), T, edge or mat) for ya, yb, s in ((y1 - b, y1, 1), (y0 + b, y0, -1))]

    def lathe(self, profile, mat, sides=32, at=(0, 0, 0), axis=(1, 0, 0), sharp=.75, start=0.0, sweep=2 * math.pi, uv=None):
        """Turned on a lathe: (along the axis, radius) points, drawn once round."""
        pr = np.array(profile, float); n = max(6, int(round(sides * min(1, .3 + .7 * self.detail)))); w = unit(np.array(axis, float)); x = unit(np.cross(w, [0, 0, 1] if abs(w[2]) < .9 else [0, 1, 0])); y = np.cross(w, x)
        a = start + np.linspace(0, sweep, n + 1); c = np.cos(a)[:, None] * x + np.sin(a)[:, None] * y; seg = np.diff(pr, axis=0); fn = unit(np.stack([-seg[:, 1], seg[:, 0]], 1)); m = len(pr)
        for k in range(m - 1):
            if np.linalg.norm(seg[k]) < 1e-7: continue
            na = unit(fn[k] + fn[k - 1]) if k > 0 and fn[k] @ fn[k - 1] > sharp else fn[k]; nb = unit(fn[k] + fn[k + 1]) if k < m - 2 and fn[k] @ fn[k + 1] > sharp else fn[k]
            P = [np.array(at) + w * q[0] + c * q[1] for q in (pr[k], pr[k + 1])]; N = [w * q[0] + c * q[1] for q in (na, nb)]; i = np.arange(n); T = []
            if pr[k][1] > 1e-6: T.append(np.stack([i, i + 1, n + 1 + i], 1) if pr[k + 1][1] < 1e-6 else np.stack([i, i + 1, n + 2 + i], 1))
            if pr[k + 1][1] > 1e-6: T.append(np.stack([i, n + 2 + i, n + 1 + i], 1))
            t = None if uv is None else np.concatenate([uv(a, k), uv(a, k + 1)]); self.add(np.concatenate(P), np.concatenate(N), np.concatenate(T), mat, t)

    def block(self, centre, size, mat, r=.004, turn=None, faces=None, uv=None):
        """A box with rounded edges. turn: a 3x3 matrix. uv: {face: (u0, v0, u1, v1)} with faces +x -x +y -y +z -z."""
        h = np.array(size, float) / 2; r = min(r, h.min() * .95) if self.small else 0; R = np.eye(3) if turn is None else np.array(turn, float); c = np.array(centre, float)
        P, N, T, U = [], [], [], []
        for k in range(3):
            for s in (1, -1):
                name = '+-'[s < 0] + 'xyz'[k]
                if faces is not None and name not in faces: continue
                i, j = (k + 1) % 3, (k + 2) % 3; o = len(P)
                for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    q = np.zeros(3); q[k] = s * h[k]; q[i] = a * (h[i] - r); q[j] = b * (h[j] - r); P.append(q); e = np.zeros(3); e[k] = s; N.append(e); 
                    if uv and name in uv:
                        u0, v0, u1, v1 = uv[name]; l = {0: (-s * b, a), 1: (a if 0 else b * 1.0, -s * a), 2: (s * a, b)}[k]; U.append((u0 + (u1 - u0) * (l[0] + 1) / 2, v0 + (v1 - v0) * (l[1] + 1) / 2))
                    else: U.append((0, 0))
                T += [(o, o + 1, o + 2), (o, o + 2, o + 3)]
        if r > 0 and faces is None:
            for k in range(3):
                i, j = (k + 1) % 3, (k + 2) % 3
                for a in (1, -1):
                    for b in (1, -1):
                        o = len(P)
                        for e in (-1, 1):
                            for w in (0, 1): 
                                q = np.zeros(3); q[k] = e * (h[k] - r); q[i] = a * (h[i] - (0 if w == 0 else r)); q[j] = b * (h[j] - (r if w == 0 else 0)); m = np.zeros(3); m[i if w == 0 else j] = a if w == 0 else b; P.append(q); N.append(m); U.append((0, 0))
                        T += [(o, o + 1, o + 3), (o, o + 3, o + 2)]
            for s in np.array(np.meshgrid((1, -1), (1, -1), (1, -1))).T.reshape(-1, 3):
                o = len(P)
                for k in range(3): q = s * (h - r); q[k] = s[k] * h[k]; e = np.zeros(3); e[k] = s[k]; P.append(q); N.append(e); U.append((0, 0))
                T.append((o, o + 1, o + 2))
        self.add(np.array(P) @ R.T + c, np.array(N) @ R.T, T, mat, U)

    def slab(self, centre, size, mat, step=.16, faces=('+x', '-x', '+y', '-y', '+z', '-z')):
        """A sharp box whose faces have points in the middle too, so that light can change across them."""
        h = np.array(size, float) / 2; c = np.array(centre, float)
        for k in range(3):
            i, j = (k + 1) % 3, (k + 2) % 3; e = min(.03, h[i] * .5), min(.03, h[j] * .5); a, b = (np.unique(np.r_[-h[q], np.linspace(-h[q] + w, h[q] - w, max(2, int(2 * h[q] / step * self.detail) + 1)), h[q]]) for q, w in ((i, e[0]), (j, e[1])))
            for s in (1, -1):
                if '+-'[s < 0] + 'xyz'[k] not in faces: continue
                P = np.zeros((len(a), len(b), 3)); P[..., k] = s * h[k]; P[..., i] = a[:, None]; P[..., j] = b[None]; n = np.zeros(3); n[k] = s; o = np.arange(len(a) * len(b)).reshape(len(a), len(b))
                self.add(P.reshape(-1, 3) + c, np.repeat(n[None], o.size, 0), np.concatenate([np.stack([o[:-1, :-1], o[1:, :-1], o[1:, 1:]], -1).reshape(-1, 3), np.stack([o[:-1, :-1], o[1:, 1:], o[:-1, 1:]], -1).reshape(-1, 3)]), mat)

    def solid(self, f, low, high, step, mat, keep=1.0, uv=None, clip=False):
        """The surface of a form, for organic shapes; `keep`: the share of triangles kept where it is smooth. `clip`: only the piece inside the box, cut off straight at its sides."""
        from skimage.measure import marching_cubes
        step = step / self.detail ** .5; low, high = np.minimum(low, high).astype(float), np.maximum(low, high).astype(float); n = np.ceil((high - low) / step).astype(int) + 1; ax = [low[k] + np.arange(n[k]) * step for k in range(3)]
        g = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3); v = np.concatenate([f(c) for c in np.array_split(g, max(1, len(g) // 200000))]).reshape(n)
        if v.min() >= 0 or v.max() <= 0: return   # too thin for so coarse a grid: not seen from there
        p, t, _, _ = marching_cubes(v, 0.0, spacing=(step,) * 3); p = p + low
        if keep * self.detail < 1: p, t = thin(p, t, keep * min(1, self.detail))
        for _ in range(3):   # settle on the form itself
            d = f(p); g = np.stack([f(p + np.eye(3)[k] * 1e-3) - f(p - np.eye(3)[k] * 1e-3) for k in range(3)], -1) / 2e-3; move = g * (d / np.maximum((g * g).sum(1), .05))[:, None]; p = p - move * np.minimum(1, step * .5 / np.maximum(np.linalg.norm(move, axis=1), 1e-9))[:, None]
        if clip: p = np.clip(p, low, high)
        n = slope(f, p, 1e-3)
        if callable(mat):
            name = np.array(mat(p[t].mean(1)))
            for k in np.unique(name): self.add(p, n, t[name == k], str(k), None if uv is None else uv(p))
        else: self.add(p, n, t, mat, None if uv is None else uv(p))

    # -- finishing
    def arrays(self):
        P, N, M, U, G, T = (np.concatenate(a) for a in (self.P, self.N, self.M, self.U, self.G, self.T)); N = unit(N)
        a = np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1); T = T[a > 1e-10]
        key = np.concatenate([np.round(P * 2e4), np.round(N * 60), M[:, None], np.round(U * 4096), G[:, None]], 1).astype(np.int64)
        _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True); T = back.reshape(-1)[T]; T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
        used, T = np.unique(T, return_inverse=True); f = first[used]; return P[f], N[f], M[f], U[f], G[f], T.reshape(-1, 3)

def straight(p, n, closed, off, turn):
    """Which points of a line in space are needed: the others lie on a straight stretch with the same slope."""
    m = len(p); start = 0; keep = [0]
    while start < m - 1:
        end = start + 1
        while end + 1 < m:
            e = end + 1; d = p[e] - p[start]; L = np.linalg.norm(d); w = p[start + 1:e] - p[start]
            if L < 1e-6 or np.linalg.norm(np.cross(w, d / L), axis=1).max() > off or (n[start:e + 1] @ n[start]).min() < math.cos(turn * 3): break
            end = e
        keep.append(end); start = end
    return np.array(keep if len(keep) > 3 or not closed else range(m))

def thin(p, t, share):

    me = bpy.data.meshes.new('m'); me.from_pydata(p.tolist(), [], t.tolist()); ob = bpy.data.objects.new('m', me); bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new('d', 'DECIMATE'); mod.ratio = share; ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); ev.calc_loop_triangles()
    q = np.array([v.co[:] for v in ev.vertices]); f = np.array([x.vertices[:] for x in ev.loop_triangles]); bpy.data.objects.remove(ob); return q, f

def _dirs(n): i = np.arange(n) + .5; a = np.pi * (1 + 5 ** .5) * i; r = np.sqrt(i / n); return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - i / n)], 1)

def shade(P, N, T, skip=None, reach=.9, rays=40, ground=None, extra=None):
    """How much open sky each corner sees, 0..1 (things nearer than `reach` get in the way)."""
    t = T if skip is None else T[~skip[T].any(1)]; V, F = [P], [t]; n = len(P)
    if ground is not None: a, b, c, d = ground; V.append(np.array([[-a, b, c], [a, b, c], [a, b, d], [-a, b, d]], float)); F.append(np.array([[0, 2, 1], [0, 3, 2]]) + n); n += 4
    for p, f in extra or []: V.append(p); F.append(np.asarray(f) + n); n += len(p)
    tree = BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(F).tolist()); D = _dirs(rays); out = np.ones(len(P))
    key = np.round(np.c_[P * 500, N * 5]).astype(np.int64); _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True); val = np.ones(len(first)); rng = np.random.default_rng(3)
    for i, k in enumerate(first):
        n_ = N[k]; x = unit(np.cross(n_, [.3, .9, .1] if abs(n_[1]) < .8 else [1, 0, 0])); y = np.cross(n_, x); a = rng.random() * 6.28; c, s = math.cos(a), math.sin(a)
        d = (D[:, :1] * c - D[:, 1:2] * s) * x + (D[:, :1] * s + D[:, 1:2] * c) * y + D[:, 2:] * n_; o = P[k] + n_ * .0025; hit = 0.0
        for q in d:
            h = tree.ray_cast(Vector(o), Vector(q), reach)
            if h[3] is not None: hit += 1 - (h[3] / reach) ** 2 * .6
        val[i] = 1 - hit / rays
    out = val[back.reshape(-1)]
    # neighbours average out the noise
    for _ in range(2):
        s, c = out.copy(), np.ones(len(P))
        for a, b in ((0, 1), (1, 2), (2, 0)): np.add.at(s, T[:, a], out[T[:, b]]); np.add.at(c, T[:, a], 1); np.add.at(s, T[:, b], out[T[:, a]]); np.add.at(c, T[:, b], 1)
        out = s / c
    return np.clip(out, 0, 1)

# ---------------------------------------------------------------- the file
def octa(n):
    n = n / np.abs(n).sum(1, keepdims=True); xy = n[:, :2].copy(); low = n[:, 2] < 0; s = np.where(xy >= 0, 1, -1); xy[low] = ((1 - np.abs(n[:, ::-1][:, 1:])) * s)[low]; return np.round(np.clip(xy, -1, 1) * 127).astype(np.int8)

class File:
    """One binary file: a header (JSON), then for each shape its places, directions, materials, shade, picture places and triangles."""
    def __init__(self, materials): self.head, self.body, self.materials = [], b'', materials
    def _put(self, a): 
        self.body += b'\0' * (-len(self.body) % 4); at = len(self.body); self.body += a.tobytes(); return at
    def shape(self, name, P, N, M, U, G, T, S):
        low, high = P.min(0), P.max(0); size = max((high - low).max(), 1e-6); q = np.round((P - low) / size * 65535).astype(np.uint16)
        # triangles close together in the file, for the graphics card's memory
        side = np.c_[M, np.clip(np.round(S * 255), 0, 255), G, np.zeros(len(P))].astype(np.uint8); it = np.uint16 if len(P) < 65536 else np.uint32
        self.head.append(dict(name=name, count=len(P), triangles=len(T), low=[round(float(v), 6) for v in low], size=round(float(size), 6), wide=int(it == np.uint32),
            place=self._put(q), way=self._put(octa(N)), side=self._put(side), picture=self._put(np.round(np.clip(U, 0, 1) * 65535).astype(np.uint16)), corners=self._put(T.astype(it))))
        print(f'  {name}: {len(T)} triangles, {len(P)} corners')
    def write(self, path):
        h = json.dumps(dict(materials=self.materials, shapes=self.head), separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 4)
        with open(path, 'wb') as f: f.write(struct.pack('<I', len(h)) + h + self.body)
        print(path, round((len(h) + len(self.body)) / 1e6, 2), 'MB')
