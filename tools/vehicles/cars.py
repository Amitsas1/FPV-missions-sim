"""The four cars. Each is a list of lines (roof, bonnet, waist, wheel arches, doors) that `build` turns into sheet metal, glass, lamps and an inside."""
import numpy as np, math
from kit import *
from parts import *

class Car:
    def __init__(s, **k): s.sweep = .07; s.__dict__.update(k); s.lower, s.house = s._lower(), s._house()
    # the body below the windows
    def _lower(s):
        top, plan, sect0, nose, tail = line(s.top) if s.sharp_top else curve(s.top), curve(s.plan), line(s.section), curve(s.nose), curve(s.tail); s.top_at = top; sect = lambda y: sum(sect0(y + e) for e in (-.012, -.006, 0, .006, .012)) / 5
        def f(p):
            x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
            w = s.hw + plan(z) + sect(y)
            for a in s.axles:
                d = np.hypot(z - a, y - s.R); w = w + s.flare * smooth(s.arch + .085, s.arch + .012, d) * (d > s.arch - .03)
            k = (x / s.hw) ** 2; side = x - w; lid = (y - (top(z) - s.crown * k)) * .985
            f_, r_ = z - (nose(y) - s.bow[0] * k ** 1.3), (tail(y) + s.bow[1] * k ** 1.3) - z
            v = rmax(rmax(rmax(side, f_, s.r_front), r_, s.r_rear), lid, s.r_top); return rmax(v, s.floor + s.sweep * (smooth(s.axles[1] + .25, s.L / 2 - .1, z) + smooth(-s.axles[0] + .25, s.L / 2 - .1, -z)) - y, .03)
        return f
    # the cabin above
    def _house(s):
        (a, b), (c, d), (e, g) = s.screen, s.back, s.lean; ks, kr, kl = (b[0] - a[0]) / (b[1] - a[1]), (d[0] - c[0]) / (d[1] - c[1]), (g[1] - e[1]) / (g[0] - e[0]); roof = curve(s.roof)
        s.screen_z = lambda y, x=0: a[0] + (y - a[1]) * ks - s.bulge[0] * (np.abs(x) / s.hw) ** 2.2; s.back_z = lambda y, x=0: c[0] + (y - c[1]) * kr + s.bulge[1] * (np.abs(x) / s.hw) ** 2.2
        s.side_x = lambda y: e[1] + (y - e[0]) * kl + s.belly * (1 - ((y - (e[0] + g[0]) / 2) / ((g[0] - e[0]) / 2)) ** 2); s.roof_y = roof
        def f(p):
            x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
            side = (x - s.side_x(y)) / math.hypot(1, kl); up = y - (roof(z) - s.roof_crown * (x / s.hw) ** 2); fr = (z - s.screen_z(y, x)) / math.hypot(1, ks); re = (s.back_z(y, x) - z) / math.hypot(1, kr)
            return rmax(rmax(rmax(side, fr, s.r_pillar[0]), re, s.r_pillar[1]), up, s.r_roof)
        return f
    # sheets
    def flank(s):
        """Seen from the side: (z, height); above the shoulder the paper folds over onto the top."""
        r = s.r_top
        def ray(uv):
            z, y = uv[:, 0], uv[:, 1]; yc = s.top_at(z) - s.crown - r; t = y - yc; q = math.pi / 2 * r; a = np.clip(t / r, 0, math.pi / 2); xc = s.hw - .05 - r
            o = np.stack([xc - np.maximum(t - q, 0), yc + np.minimum(t, 0), z], 1); d = np.stack([np.cos(a), np.sin(a), 0 * a], 1); return o + d * .5, -d
        return Patch(s.lower, ray)
    def over(s, z, x): r = s.r_top; return s.top_at(z) - s.crown - r + math.pi / 2 * r + (s.hw - .05 - r - x)
    def lid(s, end, r=.05):
        """Bonnet or boot: (x, how far out from the middle) seen from above; past the edge the paper folds down over the nose or tail."""
        k = 1 if end > 0 else -1; edge = k * (s.nose if k > 0 else s.tail)[-1][1] - r
        def ray(uv):
            x, z = uv[:, 0], uv[:, 1]; t = z - edge; q = math.pi / 2 * r; a = np.clip(t / r, 0, math.pi / 2); yc = s.top_at(k * np.minimum(z, edge)) - r - .02
            o = np.stack([x, yc - np.maximum(t - q, 0), k * np.minimum(z, edge)], 1); d = np.stack([0 * a, np.cos(a), k * np.sin(a)], 1); return o + d * .35, -d
        return Patch(s.lower, ray)
    def face(s, end, form=None, grow=0.0):
        """Seen from the front or back: (x, height); past the corner the paper folds round onto the side, past the top onto the lid."""
        k = 1 if end > 0 else -1; r = s.r_front if k > 0 else s.r_rear; w = s.hw - .06 + grow; zc = k * (s.nose if k > 0 else s.tail)[0][1] - r - .02 + grow; h = s.r_top
        def ray(uv):
            x, y = np.abs(uv[:, 0]), uv[:, 1]; m = np.where(uv[:, 0] < 0, -1, 1); t = x - (w - r); q = math.pi / 2 * r; a = np.clip(t / r, 0, math.pi / 2); z = zc - np.maximum(t - q, 0)
            H = np.stack([m * np.sin(a), 0 * a, k * np.cos(a)], 1); yc = s.top_at(k * z) - s.crown - h; e = y - yc; b = np.clip(e / h, 0, math.pi / 2) if not grow else 0 * e; Q = math.pi / 2 * h
            o = np.stack([m * np.minimum(x, w - r), yc + np.minimum(e, 0) if not grow else y, k * z], 1) - H * (np.maximum(e - Q, 0) if not grow else 0 * e)[:, None]; d = H * np.cos(b)[:, None] + np.sin(b)[:, None] * np.array([0, 1.0, 0]); return o + d * .6, -d
        return Patch(form or s.lower, ray)
    def corner(s, end, z):
        """How far out on the face's paper the side's height z is."""
        k = 1 if end > 0 else -1; r = s.r_front if k > 0 else s.r_rear; return s.hw - .06 - r + math.pi / 2 * r + k * (s.nose if k > 0 else s.tail)[0][1] - r - .02 - k * z
    def fold(s, end, y, r=.05):
        """How far down the bonnet's (or boot's) paper the height y is, on the face."""
        k = 1 if end > 0 else -1; edge = k * (s.nose if k > 0 else s.tail)[-1][1] - r; return edge + math.pi / 2 * r + (s.top_at(k * edge) - r - .02 - y)
    def side(s): return Patch(s.house, lambda uv: (np.stack([0 * uv[:, 0] + 1.6, uv[:, 1], uv[:, 0]], 1), np.repeat([[-1.0, 0, 0]], len(uv), 0)))
    def pane(s, end):
        """Windscreen or rear window: (x, height), looked at square on."""
        (a, b) = s.screen if end > 0 else s.back; t = unit([0, b[1] - a[1], b[0] - a[0]]); n = unit(np.cross([1, 0, 0], t)) * (1 if end > 0 else 1); n = n if n[2] * end > 0 else -n
        return Patch(s.house, lambda uv: (np.stack([uv[:, 0], uv[:, 1], a[0] + (uv[:, 1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])], 1) + n * .5, np.repeat(-n[None], len(uv), 0)))
    def above(s): return Patch(s.house, lambda uv: (np.stack([uv[:, 0], 0 * uv[:, 0] + 3, uv[:, 1]], 1), np.repeat([[0, -1.0, 0]], len(uv), 0)))

SEDAN = Car(name='sedan', hw=.86, L=4.4, floor=.19, axles=(-1.4, 1.35), R=.30, arch=.352, flare=.016, sharp_top=False,
    top=[(-2.14, .895), (-1.6, .925), (-1.2, .925), (.4, .91), (.8, .905), (1.4, .855), (2.0, .785), (2.12, .765)],
    plan=[(-2.2, -.075), (-1.7, -.03), (-.9, 0), (.6, 0), (1.5, -.022), (2.2, -.075)],
    section=[(.15, -.075), (.24, -.045), (.36, -.012), (.52, 0), (.735, -.006), (.75, -.020), (.95, -.045)], crease=(.52, .742),
    nose=[(.15, 2.04), (.45, 2.09), (.62, 2.10), (.80, 2.065)], tail=[(.15, -2.02), (.45, -2.09), (.7, -2.10), (.95, -2.055)], bow=(.055, .045), crown=.022,
    r_top=.05, r_front=.11, r_rear=.10,
    screen=((.745, .90), (.17, 1.365)), back=((-1.60, .93), (-1.10, 1.375)), lean=((.90, .785), (1.37, .615)), belly=.008, bulge=(.13, .10), roof_crown=.045,
    roof=[(-1.3, 1.385), (-1.0, 1.413), (-.45, 1.43), (0, 1.422), (.3, 1.392)], r_pillar=(.045, .06), r_roof=.055)

# ---------------------------------------------------------------- sheet metal
def span(a, b, n=9): return np.linspace(a, b, n)
def path(xs, ys): return [(float(a), float(b)) for a, b in zip(xs, np.broadcast_to(ys, np.shape(xs)))]
def area(*sides): return Polygon([q for s in sides for q in s]).buffer(0)
def both(pts): return list(pts) + [(-x, y) for x, y in reversed(pts) if abs(x) > 1e-9]
SEAL = [(-.010, -.004), (-.009, .005), (-.003, .009), (.006, .008), (.012, -.006)]   # a rubber seal: over the metal, down on the glass

class Build:
    """Puts one car together, part by part."""
    def __init__(b, car, detail=1.0, small=True, full=True):
        b.c, b.m, b.full = car, Model(MATERIALS, detail, small), full; b.flank, b.front, b.back, b.side, b.screen, b.rear, b.roof = car.flank(), car.face(1), car.face(-1), car.side(), car.pane(1), car.pane(-1), car.above()
        b.bonnet, b.boot = car.lid(1), car.lid(-1); b.holes = {b.front: [], b.back: []}; c = car; q = math.pi / 2 * c.r_top; z = span(-2.3, 2.3, 24); y0 = c.top_at(z) - c.crown - c.r_top
        b.folds = [path(z, y0 + q * k) for k in (0, .33, .66, 1)] + [[(-2.4, y + e), (2.4, y + e)] for y in c.crease for e in ((-.014, 0, .014) if detail > .9 else (0,))]
        rings_ = [[(a + (c.arch + e) * math.cos(t), c.R + (c.arch + e) * math.sin(t)) for t in np.linspace(-.3, math.pi + .3, 34)] for a in c.axles for e in (.016, .05, .09)]
        if detail > .4: b.folds = b.folds + rings_
        b.arch = unary_union([disc(a, c.R, c.arch, 56) for a in c.axles])
    def both_sides(b, on=True): b.m.mirror = on
    def skin(b, sheet, a, mat='paint', part=0, **k):
        c = b.c
        if sheet in (b.front, b.back): a = a.intersection(sbox(-3, c.floor + c.sweep + .016, 3, 3))
        if sheet is b.flank: z = span(-2.6, 2.6, 60); a = a.intersection(area(path(z, c.floor + .018 + c.sweep * (smooth(c.axles[1] + .25, c.L / 2 - .1, z) + smooth(-c.axles[0] + .25, c.L / 2 - .1, -z))), [(2.6, 3), (-2.6, 3)]))
        b.m.part(part); k.setdefault('gap', (.12, .07)); b.m.panel(sheet, a, mat, **k); b.m.part(0)
    def flanks(b, a, mat='paint', part=0, **k): b.skin(b.flank, a.difference(b.arch), mat, part, creases=b.folds, **{**({'gap': (.068, .055)} if b.m.small else {}), **k})

    def cabin(b, base, front, back, top, header, windows, front_glass, rear_glass, gutter='black', doors=None, seal='rubber', rear_mat='paint', bright=None):
        """Roof, pillars and glass. base: the height the cabin starts at; front(y), back(y): the side's edges; top(z): where side meets roof;
        header: heights where windscreen and rear window meet the roof; windows: outlines on the side; doors: cuts between door frames."""
        c, m = b.c, b.m; ys = span(base, 1, 9)
        zf, zr = front, back; hf = min(header[0], top(front(header[0]))); hr = min(header[1], top(back(header[1])))
        f_edge, r_edge = [(zf(y), y) for y in span(base, hf, 9)], [(zr(y), y) for y in span(base, hr, 9)]; zs = span(zf(hf), zr(hr), 15); t_edge = [(z, hf + (top(z) - top(zs[0])) * 1.0 if 0 else top(z)) for z in zs]; t_edge[0], t_edge[-1] = (zf(hf), hf), (zr(hr), hr)
        side = area(f_edge, t_edge[1:-1], r_edge[::-1]); b.both_sides(); part = 0
        frames = [side] if not doors else pieces(side.difference(unary_union([LineString(d).buffer(.0022, cap_style='flat') for d in doors])))
        glass = [w for w in windows]; hole = unary_union([w.buffer(.001) for w in windows])
        for f in frames: b.skin(b.side, f.difference(hole), cut=0 if not doors else .0, deep=.012, gap=(.12, .10))
        for w in glass:
            m.panel(b.side, w.buffer(.004), 'glass', (.14, .12), 0, 0, 0, -.009); 
            if m.small: m.trim(b.side, w, SEAL, seal, gap=(.10, .08)); None
        if m.small: m.panel(b.side, side.buffer(-.004).difference(unary_union([w.buffer(-.012) for w in glass])), 'card', (.2, .16), 0, 0, 0, -.022, inside=True)
        if bright and m.small:
            for w in bright: m.trim(b.side, w, [(-.014, 0), (-.012, .007), (-.004, .007), (-.002, 0)], 'chrome', gap=(.10, .08))
        P = lambda pts: b.side(np.array(pts))[0]; b.both_sides(False)
        def surround(sheet, edge, header_y, glass_area, end, material):
            p = P(edge); uv = sheet.find(p, (.2, base - .1, 1.0, max(header) + .1)); top_x = span(uv[-1, 0], 0, 16)[1:]; ring_ = [tuple(q) for q in uv] + [(x, uv[-1, 1] + (header_y - uv[-1, 1]) * (1 - (x / uv[-1, 0]) ** 2)) for x in top_x[:-1]] + [(0, header_y)]
            foot = base - (.03 if end > 0 or not getattr(b, 'tall', 0) else -.004); outline = area(both([(0, foot)] + [(uv[0, 0] - .02, foot)] + [q for q in ring_ if q[1] > foot + .002])); b.skin(sheet, outline.difference(glass_area.buffer(.001)), material, cut=0, deep=.012, gap=(.13, .10))
            m.panel(sheet, glass_area.buffer(.004), 'glass', (.13, .11), 0, 0, 0, -.007)
            if m.small: m.trim(sheet, glass_area, [(-.018, -.003), (-.016, .007), (-.004, .011), (.010, .007), (.014, -.006)], seal, gap=(.09, .09)); m.trim(sheet, glass_area.buffer(.006), [(-.005, .006), (-.003, .012), (.003, .012), (.005, .006)], 'chrome' if bright else seal, gap=(.09, .09)); m.panel(sheet, outline.difference(glass_area.buffer(-.02)), 'black', (.13, .10), 0, 0, 0, -.022, inside=True)
            return sheet(np.array(ring_[len(uv) - 1:]))[0]
        hf_line = surround(b.screen, f_edge, header[0], front_glass, 1, 'paint'); hr_line = surround(b.rear, r_edge, header[1], rear_glass, -1, rear_mat)
        t = P(t_edge); right = [(x, z) for x, _, z in t]; lead = [(x, z) for x, _, z in hf_line[1:]]; tail = [(x, z) for x, _, z in hr_line[1:]]
        half = lead[::-1] + right + tail; roof = area(both(half)); b.roof_area = roof; b.skin(b.roof, roof, cut=0, deep=0, roll=0, gap=(.12, .16)); m.panel(b.roof, roof.buffer(-.03), 'headliner', (.2, .2), 0, 0, 0, -.03, inside=True)
        if m.small and gutter:   # the rain gutter over the doors, down the front pillar
            b.both_sides(); line_ = [(z - .016, y) for z, y in f_edge[1:-1]] + [(z, y - .006) for z, y in t_edge[1:-1]] + [(z + .014, y) for z, y in r_edge[-2:-7:-1]]; m.trim(b.side, line_, [(-.010, 0), (-.010, .012), (-.006, .016), (.004, .016), (.007, .010), (.007, 0)], gutter, False, (.07, .07)); b.both_sides(False)

    def hull(b, front_y, rear_y, inside):
        """The dark inside behind the panels' gaps, wheel wells and floor."""
        c, m = b.c, b.m; low_ = lambda z: c.floor + .012 + c.sweep * (smooth(c.axles[1] + .25, c.L / 2 - .1, z) + smooth(-c.axles[0] + .25, c.L / 2 - .1, -z)); zf, zr = c.nose[0][1] - .14, c.tail[0][1] + .14; z = span(zf, zr, 24)
        b.both_sides(); m.panel(b.flank, area(path(z, c.over(z, inside)), [(zr, c.floor + .03 + c.sweep), (zr + .3, c.floor + .03), (zf - .3, c.floor + .03), (zf, c.floor + .03 + c.sweep)]).difference(b.arch.buffer(.004)), 'black', (.2, .12), 0, 0, 0, -.017, creases=b.folds if m.small else ())
        for a in c.axles:
            k = c.arch; x1, x0 = c.hw - .010, c.hw - .33; n = 18; t = np.linspace(-.42, math.pi + .42, n); ring_ = np.stack([0 * t, c.R + k * np.sin(t), a + k * np.cos(t)], 1); ring_[:, 1] = np.maximum(ring_[:, 1], low_(ring_[:, 2]))
            out, inn = ring_ + [x1, 0, 0], ring_ * [1, .985, 1] + [x0, 0, 0]; nrm = np.stack([0 * t, -np.sin(t), -np.cos(t)], 1); i = np.arange(n - 1); m.add(np.concatenate([out, inn]), np.concatenate([nrm, nrm]), np.concatenate([np.stack([i, i + 1, n + 1 + i], 1), np.stack([i, n + 1 + i, n + i], 1)]), 'under')
            m.add(np.concatenate([inn, [[x0, c.R, a]]]), np.repeat([[1.0, 0, 0]], n + 1, 0), np.stack([i, i + 1, 0 * i + n], 1), 'under')
        b.both_sides(False)
        for sheet, end, y in ((b.front, 1, max(front_y, b.lip + .035)), (b.back, -1, rear_y)):
            w = c.corner(end, zf if end > 0 else zr) - .001; m.panel(sheet, sbox(-w, c.floor + .03 + c.sweep, w, y).difference(unary_union(b.holes[sheet]).buffer(-.004) if b.holes[sheet] else Point(9, 9).buffer(.01)), 'black', (.12, .12), 0, 0, 0, -.017)
        floor = sbox(-c.hw + .09, zr - .06, c.hw - .09, zf + .06).difference(unary_union([sbox(s_ * (c.hw - .33) if s_ > 0 else -c.hw, a - c.arch, c.hw if s_ > 0 else -(c.hw - .33), a + c.arch) for a in c.axles for s_ in (1, -1)]))
        m.panel(Patch(lambda p: low_(p[..., 2]) - p[..., 1], lambda uv: (np.stack([uv[:, 0], 0 * uv[:, 0] - 1, uv[:, 1]], 1), np.repeat([[0, 1.0, 0]], len(uv), 0))), floor, 'under', (.5, .5), 0, 0, 0)

    def cap(b, end, x0, z0, y0, pillar=False):
        """The top corner of a wing, where three sheets meet: carved from the body itself. x0, z0: the seams beside it; it tucks in under the panel that ends at y0."""
        c, m = b.c, b.m; k = 1 if end > 0 else -1; shelf = c.top_at(z0) - .062; tip = (c.nose if k > 0 else c.tail); far = max(k * q[1] for q in tip) + .04; f = (lambda p: rmin(c.lower(p), rmax(c.house(p) + .003, shelf - p[..., 1], .02), .018) + .0008) if pillar else (lambda p: c.lower(p) + .0008); b.both_sides(); m.part(4 if end > 0 else 0)
        lo, hi = np.array([x0 + .0022, y0 - .012, k * z0 + .0022]), np.array([c.hw + .08, c.top_at(z0) + (.030 if pillar else .05), far]); m.solid(f, (lo[0], lo[1], min(k * lo[2], k * hi[2])) if k > 0 else (lo[0], lo[1], -hi[2]), hi if k > 0 else (hi[0], hi[1], -lo[2]), .022, 'paint', clip=True); m.part(0); b.both_sides(False)

    def shoulders(b, R_, low, w, er, y1, top):
        """The back of a car with a tall tailgate `w` half wide: up to `top` in the middle, up to y1 beside it, with a carved corner over that."""
        b.tall = 1; b.cap(-1, w, R_, b.back(np.array([(x, y1) for x in span(w, er)]))[0][:, 1].min(), True); return area([(-er, low), (er, low), (er, y1), (w, y1), (w, top), (-w, top), (-w, y1), (-er, y1)])

    def lamp(b, sheet, a, kind='head', depth=.055, flutes=True, part=2):
        """A lamp set into a hole `a`: dark sides, a mirror bowl with a bulb, and a clear or coloured lens."""
        if kind == 'head': b.holes[sheet].append(a)
        m = b.m; m.part(part); x, y = a.centroid.coords[0]; w, h = a.bounds[2] - a.bounds[0], a.bounds[3] - a.bounds[1]
        if kind == 'head':
            if m.small:
                m.trim(sheet, a, [(-.003, .003), (.004, .004), (.007, 0), (.012, -depth * .6), (.03, -depth)], 'bowl', gap=(.05, .05), sharp=.5); m.panel(sheet, a.buffer(-.028), 'bowl', (.05, .05), 0, 0, 0, -depth)
                p, n = sheet([(x, y)], -depth); m.lathe([(0, .013), (.018, .013), (.022, .010), (.023, 0)], 'chrome', 12, p[0], n[0])
            else: m.panel(sheet, a, 'reflector', (.1, .1), 0, 0, 0, -.01)
            m.panel(sheet, a.buffer(-.002), 'lens', (.07, .07), 0, .006 if m.small else 0, .008, .001, uv=lambda q: np.stack([(q[:, 0] - x) / max(w, h) + .5, (q[:, 1] - y) / max(w, h) + .5], 1) * .98 + .01)
        else: m.panel(sheet, a, kind, (.06, .06), 0, .005, .012, .003, uv=lambda q: np.stack([np.clip((q[:, 0] - x) / max(w, h) + .5, 0, 1), np.clip((q[:, 1] - y) / max(w, h) + .5, 0, 1)], 1))
        m.part(0)

    def plate(b, sheet, x, y, w=.52, h=.115, lift=.012, end=1):
        m = b.m; a = rect(x, y, w, h, .008); s = 1 if end > 0 else -1; m.part(3)
        p, n = sheet([(x, y)], lift); f = Patch(lambda q: ((q - p[0]) @ n[0]), lambda uv: (p[0] + n[0] * .3 + np.stack([uv[:, 0] - x, (uv[:, 1] - y) * n[0][2] * s, -(uv[:, 1] - y) * n[0][1] * s], 1), np.repeat(-n, len(uv), 0)))
        m.panel(f, a, 'plate', (.3, .3), 0, .002, .010, uv=lambda q: np.stack([.5 + s * (x - q[:, 0]) / w * (1 if 1 else 0), .5 + (q[:, 1] - y) / h], 1)); m.part(0)

    def bumper(b, end, y, h, out, reach, mat='chrome', rubber=True, ends='plastic'):
        """A bumper bar that wraps round the corners, `reach` metres back along the side."""
        c, m = b.c, b.m; form = lambda p: c.lower(np.stack([p[..., 0], 0 * p[..., 1] + y, p[..., 2]], -1)); sheet = c.face(end, form, .02); k = 1 if end > 0 else -1; r = c.r_front if end > 0 else c.r_rear
        w = c.hw - .04 - r + math.pi / 2 * r + reach; prof = [(-h / 2, .006), (-h / 2 + .004, out * .72), (-h / 2 + .02, out * .95), (-h * .12, out), (h * .12, out), (h / 2 - .02, out * .95), (h / 2 - .004, out * .72), (h / 2, .006)]
        line_ = [(x, y) for x in span(-w, w, 3)]; m.trim(sheet, line_, prof, mat, False, (.07, 1), .72, True)
        if m.small and rubber: m.trim(sheet, [(x, y) for x in span(-w * .995, w * .995, 3)], [(-h * .16, out * .96), (-h * .13, out + .012), (h * .13, out + .012), (h * .16, out * .96)], 'rubber', False, (.07, 1), .5, True)
        return sheet

def bar(m, sheet, a, b_, w, h, mat, **k):
    """A straight moulding on a sheet from a to b, w wide and h high."""
    m.trim(sheet, [a, b_], [(-w / 2, -.002), (-w / 2, h * .7), (-w * .3, h), (w * .3, h), (w / 2, h * .7), (w / 2, -.002)], mat, False, k.get('gap', (.10, .10)), .6, True)

def handle(b, z, y, w=.15, mat='chrome'):
    """A pull-up door handle: a dished plate and a bar across it."""
    m = b.m; p, n = b.flank(np.array([[z - w / 2, y], [z - w / 4, y], [z, y], [z + w / 4, y], [z + w / 2, y]])); h = np.array([.004, .024, .027, .024, .004])[:, None]
    m.tube(p + n * h, .0085, mat, 8, squash=1.0, up=(0, 1, 0)); m.panel(b.flank, rect(z, y, w * .72, .030, .014), 'black', (.05, .05), 0, 0, 0, .0012); q, k = b.flank([(z - w / 2 - .025, y)]); m.lathe([(0, .008), (.004, .008), (.005, .005), (.004, 0)], 'steel', 12, q[0], k[0])

def mirror_(b, z, y, mat='plastic', size=(.10, .058, .045)):
    m = b.m; p, n = b.flank([(z, y)]); x = p[0][0]; c = np.array([x + .115, p[0][1] + .055, z]); f = round_box(c, (size[0] * .78, size[1], size[2]), .034)
    m.solid(lambda q: np.maximum(f(q), (c[2] - size[2] * .55) - q[..., 2]), c - [.12, .08, .08], c + [.12, .08, .08], .013, mat, .5); m.tube([p[0] - [.02, .0, 0], p[0] + [.03, .03, .0], c + [-.03, -.01, .005]], [.022, .016, .018], mat, 8)
    a = rect(0, 0, size[0] * 1.38, size[1] * 1.7, .026); f = Patch(lambda q: c[2] - size[2] * .55 - .001 - q[..., 2], lambda uv: (np.stack([c[0] + uv[:, 0], c[1] + uv[:, 1], 0 * uv[:, 0] + c[2] - .3], 1), np.repeat([[0, 0, 1.0]], len(uv), 0))); m.panel(f, a, 'reflector', (.2, .2), 0, 0, 0)

def wipers(b, pivots, length, lean, base):
    m, s = b.m, b.screen
    for x in pivots:
        a = np.array([x, base]); e = a + length * np.array([math.sin(lean), math.cos(lean) * .8]); mid = a + (e - a) * .62; p, n = s(np.array([a, a + (mid - a) * .3, mid])); m.tube(p + n * np.array([.012, .030, .020])[:, None], [.007, .005, .004], 'plastic', 6)
        d = unit(e - a); bar(m, s, a + (e - a) * .22, e, .010, .013, 'rubber', gap=(.08, .08)); q, k = s([a]); m.lathe([(0, .013), (.02, .012), (.024, 0)], 'plastic', 10, q[0], k[0])

def groove(b, sheet, pts, w=.006): b.m.trim(sheet, pts, [(-w / 2, .0006), (w / 2, .0006)], 'black', False, (.06, .06))
def mir(a, s): return a if s > 0 else affinity.scale(a, -1, 1, origin=(0, 0))

def front_end(b, F, xb, lip, bow, lamps, grille, low, cowl, valance='paint'):
    """Nose, bonnet and cowl. F: where the wing ends and the nose begins; xb: half the bonnet's width; lip: how low its front edge comes."""
    b.lip = lip; c, m, o = b.c, b.m, c_over(b.c); ec = c.corner(1, F); end = c.nose[-1][1]
    zz = span(F, end - .045, 6); f1 = b.front.find(b.bonnet(np.stack([0 * zz + xb, zz], 1))[0], (xb - .25, .4, c.hw + .2, 1.3)); cut = b.front.find(b.bonnet(np.array([[xb, c.fold(1, lip)]]))[0], (xb - .25, .4, c.hw + .2, 1.3))[0]
    y1 = max(a.bounds[3] for a, _ in lamps if a.bounds[2] > xb - .1) + .016; edge = cut[0]; xs = span(xb, 0, 9); up_ = [b.front.find(b.bonnet(np.array([[x, c.fold(1, lip)]]))[0], (x - .15, .4, x + .2, 1.3))[0] for x in xs]; up_ = [(max(q[0], 0), max(q[1], y1)) for q in up_]; up_[-1] = (0, up_[-1][1]); nose_ = area([(-ec, low), (ec, low), (ec, y1), (edge, y1)], up_, [(-x, y) for x, y in up_[-2::-1]], [(-edge, y1), (-ec, y1)]); b.cap(1, xb, F, b.front(np.array([(x, y1) for x in span(edge, ec)]))[0][:, 1].min())
    b.skin(b.front, nose_.difference(unary_union([mir(a, k) for a, _ in lamps for k in (1, -1)] + [grille])), gap=(.07, .06)); ya = c.top_at(end - .05) - .07
    xs = span(-xb, xb, 11); b.skin(b.bonnet, area(path(xs, bow(xs)), [(xb, end - .1), (xb, c.fold(1, lip)), (-xb, c.fold(1, lip)), (-xb, end - .1)]), part=7, gap=(.12, .10), creases=[[(-.95, c.fold(1, ya) - .078 * k), (.95, c.fold(1, ya) - .078 * k)] for k in (0, .33, .66, 1)])
    m.panel(b.bonnet, sbox(-xb - .045, F - .5, xb + .045, c.fold(1, lip) - .004), 'black', (.12, .12), 0, 0, 0, -.013)
    w = c.hw - .11; xs = span(-w, w, 13); b.skin(b.bonnet, area(path(xs, bow(xs) + .012), path(xs[::-1], cowl - .1 * np.abs(xs / w) ** 2)), 'plastic', lift=-.012, deep=0, cut=0)
    if m.small:
        for x in np.linspace(-.52, .52, 23): z = bow(x) ; bar(m, b.bonnet, (x, z - .075), (x, z - .018), .006, .004, 'black')
    if m.small: b.skin(b.front, rect(0, (c.floor + low) / 2 - .01, .9, .05, .02), 'black', lift=.0015, roll=0, deep=0, cut=0)
    b.skin(b.front, area([(-ec, c.floor + .03), (ec, c.floor + .03), (ec, low), (-ec, low)]), valance, roll=0, deep=0)
    for a, k in lamps: [b.lamp(b.front, mir(a, s_), k) for s_ in (1, -1)]
    m.panel(b.front, grille, 'black', (.1, .1), 0, 0, 0, -.03)
    return ec, y1
def c_over(c): return lambda z, x: c.over(z, x)

def grille_bars(b, g, rows, frame='chrome', bars='chrome', thick=.004, post=True):
    m = b.m; x0, y0, x1, y1 = g.bounds
    if not m.small:   # from far off: the bars run together
        m.panel(b.front, g, 'steel' if bars == 'chrome' else 'black', (.2, .2), 0, 0, 0, .001); return
    m.trim(b.front, g, [(-.012, 0), (-.012, .010), (-.006, .014), (.004, .014), (.008, .008), (.008, -.028)], frame, gap=(.08, .08), sharp=.6)
    for y in np.linspace(y0 + .02, y1 - .02, rows): m.trim(b.front, [(x0 + .008, y), (x1 - .008, y)], [(-thick, -.026), (-thick, -.004), (thick, -.004), (thick, -.026)], bars, False, (.1, .1), .3)
    if post: bar(m, b.front, (0, y0 + .006), (0, y1 - .006), .022, .012, frame)

GLYPHS = {'C': [[(1, .82), (.8, 1), (.2, 1), (0, .8), (0, .2), (.2, 0), (.8, 0), (1, .18)]], 'E': [[(1, 1), (0, 1), (0, 0), (1, 0)], [(0, .5), (.8, .5)]], 'D': [[(0, 0), (0, 1), (.6, 1), (1, .7), (1, .3), (.6, 0), (0, 0)]], 'A': [[(0, 0), (.5, 1), (1, 0)], [(.2, .36), (.8, .36)]], 'R': [[(0, 0), (0, 1), (.75, 1), (1, .8), (1, .6), (.75, .46), (0, .46)], [(.5, .46), (1, 0)]],
    '1': [[(.2, .8), (.55, 1), (.55, 0)]], '2': [[(0, .8), (.2, 1), (.8, 1), (1, .8), (1, .6), (0, 0), (1, 0)]], '0': [[(.2, 0), (0, .2), (0, .8), (.2, 1), (.8, 1), (1, .8), (1, .2), (.8, 0), (.2, 0)]], '4': [[(.8, 0), (.8, 1), (0, .3), (1, .3)]], ' ': []}
def letters(b, sheet, text, at, high, thick, mat, end=1, wide=.72, up=None):
    """Raised letters on a sheet, at their middle; `end` -1: read from behind."""
    step_ = high * wide * 1.42; x0 = -(len(text) * step_ - step_ + high * wide) / 2; up = up or (-1 if sheet in (b.boot, b.bonnet) else 1)
    for i, ch in enumerate(text):
        for g in GLYPHS[ch]: b.m.trim(sheet, [(at[0] + end * (x0 + i * step_ + x * high * wide), at[1] + up * (y - .5) * high) for x, y in g], [(-thick, -.001), (-thick * .8, thick * .9), (thick * .8, thick * .9), (thick, -.001)], mat, False, (.03, .03), .5, True)

def arches(b, mat):
    for a in b.c.axles:
        k, R = b.c.arch, b.c.R; e = max(-.05, math.asin((b.c.floor + .05 - R) / k)); t = np.linspace(e, math.pi - e, 30); p = np.stack([a + (k - .003) * np.cos(t), R + (k - .003) * np.sin(t)], 1); b.m.trim(b.flank, p, [(-.010, -.004), (-.009, .005), (-.001, .006), (.004, -.012)] if mat == 'chrome' else [(-.034, -.002), (-.030, .010), (-.006, .014), (.004, -.012)], mat, False, (.09, .09))

def under(b, z0, z1, x=.42):
    """Exhaust, axles and springs, seen from low down."""
    c, m = b.c, b.m; f = c.floor
    if not m.small: return
    m.tube([(x, f + .02, .6), (x, f + .02, -.6), (x, f + .035, z1 + .3), (x, f + .025, z1 + .10), (x, f + .015, z1 + .03)], .024, 'cast', 10); m.tube([(x, f - .01, -.2), (x, f - .01, -.24), (x, f - .01, -.66), (x, f - .01, -.70)], [.03, .075, .075, .03], 'cast', 12)
    a = c.axles[0]; m.tube([(-c.hw + .2, c.R, a), (c.hw - .2, c.R, a)], .035, 'cast', 10); m.solid(lambda p: np.linalg.norm((p - [0, c.R, a]) / [.13, .11, .13], axis=-1) - 1, (-.16, c.R - .14, a - .16), (.16, c.R + .14, a + .16), .05, 'cast', .5)
    for s in (1, -1): m.block((s * .71, .20 if c.floor < .3 else .30, c.axles[0] - c.arch - .02), (.17, .16, .008), 'rubber', .002); m.block((s * .71, .20 if c.floor < .3 else .30, c.axles[1] - c.arch - .02), (.18, .15, .008), 'rubber', .002)

def fittings(b, handles, mirror_at, wipe, aerial=True, hmat='chrome'):
    m = b.m
    if not m.small: 
        b.both_sides(); p = b.flank([mirror_at])[0][0]; m.block(p + [.09, .055, 0], (.18, .11, .06), 'plastic', 0, faces=('+x', '-x', '+y', '-y', '+z', '-z')); b.both_sides(False); return
    b.both_sides(); [handle(b, z, y, mat=hmat) for z, y in handles]; mirror_(b, *mirror_at); b.both_sides(False); wipers(b, *wipe)
    if aerial: x = -b.c.hw + .2; z = mirror_at[0] + .36; y = b.c.top_at(z); m.tube([(x, y, z), (x - .04, y + .34, z - .08), (x - .06, y + .70, z - .18)], [.004, .0028, .0018], 'steel', 6); m.lathe([(0, .012), (.02, .010), (.03, .004)], 'plastic', 8, (x, y - .004, z), (0, 1, 0))

def sedan(detail=1.0, small=True):
    """A boxy four-door saloon with chrome, forty years old."""
    c = SEDAN; b = Build(c, detail, small); m = b.m; o = c.over; F, R_, xb, xt, A, B_, D = 1.90, -1.90, .69, .665, .665, -.31, -1.10
    b.both_sides(); fl = b.flanks
    fl(area([(A, .30), (1.0, .30), (1.0, .205), (F, .235)], path(span(F, A), o(span(F, A), xb))), part=4)
    fl(area([(A, .30)], path(span(A, B_), o(span(A, B_), .715)), [(B_, .30)]), part=5)
    fl(area([(B_, .30)], path(span(B_, D - .05), o(span(B_, D - .05), .715)), [(D - .03, .80), (-1.05, .62), (-1.025, .30)]), part=6)
    fl(area([(-1.025, .30), (-1.05, .62), (D - .03, .80)], path(span(D - .05, R_), o(span(D - .05, R_), xt)), [(R_, .235), (-1.7, .21), (-1.4, .205), (-1.05, .205), (-1.05, .30)]))
    fl(area([(1.0, .205), (-1.05, .205), (-1.05, .30), (1.0, .30)]), roll=.003); b.both_sides(False); ec = c.corner(1, F)
    head, turn, grille = rect(.565, .645, .285, .165, .022), poly([(.722, .5625), (ec - .004, .5625), (ec - .004, .7275), (.722, .7275)], .012), rect(0, .634, .80, .178, .012); lip = .751
    front_end(b, F, xb, lip, lambda x: .87 - .10 * (np.abs(x) / xb) ** 2, [(head, 'head'), (turn, 'amber')], grille, .36, .645)
    # the tail: boot lid between the lamps
    er = c.corner(-1, R_); sh, sill = .800, .585; ly = lambda y: c.fold(-1, y); zz = span(-R_, 2.0, 6); r1 = b.back.find(b.boot(np.stack([0 * zz + xt, zz], 1))[0], (.4, .5, 1.0, 1.2)); low = b.back.find(b.boot(np.array([[xt, ly(sh)]]))[0], (.4, .5, 1.0, 1.0))[0]
    y1 = .775 + .016; edge = low[0]; b.cap(-1, xt, R_, b.back(np.array([(x, y1) for x in span(edge, er)]))[0][:, 1].min()); tail_ = area([(-er, .36), (er, .36), (er, y1), (edge, y1), (edge, max(low[1], y1))], [(.45, sh), (.45, sill), (-.45, sill), (-.45, sh)], [(-edge, max(low[1], y1)), (-edge, y1), (-er, y1)])
    red, white, amb = [poly([(x0, .60), (x1, .60), (x1, .775), (x0, .775)], .008) for x0, x1 in ((.462, .625), (.629, .70), (.704, er - .006))]; lamps = [(red, 'red'), (white, 'white lens'), (amb, 'amber')]; allr = unary_union([l for l, _ in lamps]).buffer(.006).buffer(-.004)
    b.skin(b.back, tail_.difference(unary_union([mir(allr, k) for k in (1, -1)])), gap=(.07, .06)); b.skin(b.back, area([(-er, .225), (er, .225), (er, .36), (-er, .36)]), roll=0, deep=0)
    b.skin(b.boot, area([(-xt, 1.69), (xt, 1.69), (xt, ly(sh)), (.45, ly(sh)), (.45, ly(sill)), (-.45, ly(sill)), (-.45, ly(sh)), (-xt, ly(sh))]), part=8, gap=(.12, .08), creases=[[(-.8, ly(.875) - .078 * k), (.8, ly(.875) - .078 * k)] for k in (0, .33, .66, 1)]); b.skin(b.boot, area([(-xt, 1.52), (xt, 1.52), (xt, 1.69), (-xt, 1.69)]), gap=(.14, .1))
    for a, k in lamps: [b.lamp(b.back, mir(a, s_), k, part=9 if k == 'red' else 2) for s_ in (1, -1)]
    # cabin
    base = .89; front = lambda y: c.screen_z(y, .74) - .030; back = lambda y: c.back_z(y, .70) + .045; gut = lambda z: c.roof_y(z) - .058
    w1 = poly([(.51, .935), (.045, 1.33), (-.02, 1.345), (B_ + .045, 1.345), (B_ + .045, .935)], [.03, .05, .0, .02, .015]); w2 = poly([(B_ - .045, .935), (B_ - .045, 1.345), (-.84, 1.345), (-.99, 1.26), (-.99, .935)], [.015, .02, .04, .05, .015]); w3 = poly([(-1.03, .935), (-1.03, 1.225), (-1.23, .985), (-1.23, .935)], [.012, .02, .03, .02])
    screen = area(both([(0, .925), (.655, .925), (.70, .945), (.565, 1.325), (.50, 1.345), (0, 1.355)])); rear = area(both([(0, .965), (.60, .965), (.645, .985), (.545, 1.315), (.48, 1.335), (0, 1.342)]))
    b.cabin(base, front, back, gut, (1.378, 1.378), [w1, w2, w3], screen.buffer(-.05, 8).buffer(.05, 8), rear.buffer(-.05, 8).buffer(.05, 8), 'chrome', [[(B_, .8), (B_, 1.5)]], bright=[w1.buffer(.016), w2.union(w3).buffer(.026).buffer(-.010)]); b.hull(.70, .74, .60)
    if small:
        grille_bars(b, grille, 7); bar(m, b.front, (-.413, .732), (.413, .732), .026, .017, 'chrome'); letters(b, b.boot, 'CEDAR', (.50, c.fold(-1, .845)), .024, .0035, 'chrome', -1); letters(b, b.boot, '200 E', (-.40, c.fold(-1, .845)), .022, .0035, 'chrome', -1)
        for s_ in (1, -1): m.trim(b.front, mir(head, s_), [(-.010, 0), (-.009, .008), (-.002, .009), (.002, .002)], 'chrome', gap=(.05, .05)); m.trim(b.back, mir(allr, s_), [(-.008, 0), (-.007, .006), (0, .006), (.002, -.002)], 'chrome', gap=(.05, .05))
    fb = b.bumper(1, .435, .125, .072, .13); b.bumper(-1, .455, .125, .072, .17); b.plate(fb, 0, .435, end=1, lift=.092); b.plate(b.back, 0, .690, end=-1, lift=.010)
    if small:
        b.both_sides()
        for z0, z1 in ((A + .015, .985), (A - .015, B_ + .015), (B_ - .015, -1.008)): bar(m, b.flank, (z0, .495), (z1, .495), .034, .013, 'rubber', gap=(.10, .1)); bar(m, b.flank, (z0, .515), (z1, .515), .007, .012, 'chrome', gap=(.10, .1))
        arches(b, 'chrome'); b.both_sides(False); m.panel(b.flank, rect(-1.72, .73, .16, .15, .02), 'paint', (.1, .1), 0, .003, .004, .0008)
    fittings(b, [(B_ + .10, .765), (D + .10, .775)], (.55, .865), ((-.46, .12), .46, .98, .932)); under(b, 0, -2.1)
    inside(b, base, front_z=-.06, rear_z=-.88, bench=True, dash=(.54, .90), left=.37, floor=.30, shelf=(-1.08, -1.6)); return m

HATCHBACK = Car(name='hatchback', hw=.83, L=3.8, floor=.20, axles=(-1.25, 1.25), R=.29, arch=.338, flare=.022, sharp_top=False,
    top=[(-1.9, .925), (-1.4, .930), (-.5, .915), (.45, .895), (.85, .865), (1.4, .795), (1.80, .725)], plan=[(-1.9, -.065), (-1.4, -.018), (-.6, 0), (.6, 0), (1.3, -.022), (1.9, -.08)],
    section=[(.15, -.07), (.25, -.040), (.36, -.012), (.50, 0), (.68, -.004), (.70, -.014), (.93, -.040)], crease=(.50, .69), nose=[(.15, 1.72), (.42, 1.775), (.58, 1.785), (.75, 1.745)], tail=[(.15, -1.74), (.45, -1.795), (.70, -1.80), (.95, -1.765)], bow=(.075, .045), crown=.022,
    r_top=.055, r_front=.13, r_rear=.11, screen=((.66, .885), (-.02, 1.385)), back=((-1.735, .93), (-1.44, 1.385)), lean=((.89, .765), (1.39, .60)), belly=.010, bulge=(.13, .07), roof_crown=.045, roof=[(-1.6, 1.392), (-1.3, 1.425), (-.7, 1.45), (-.2, 1.436), (.05, 1.405)], r_pillar=(.05, .07), r_roof=.06)

def hatchback(detail=1.0, small=True):
    """A small five-door from the eighties, plastic bumpers and square lamps."""
    c = HATCHBACK; b = Build(c, detail, small); m = b.m; o = c.over; F, R_, xb, A, B_ = 1.58, -1.60, .655, .56, -.36; xi = .685; b.both_sides(); fl = b.flanks
    fl(area([(A, .30), (.92, .30), (.92, .22), (F, .22)], path(span(F, A), o(span(F, A), xb))), part=4); fl(area([(A, .30)], path(span(A, B_), o(span(A, B_), xi)), [(B_, .30)]), part=5)
    edge = [(-.885, .30), (-.90, .50), (-.96, .63), (-1.05, .76), (-1.08, .88)]; fl(area([(B_, .30)], path(span(B_, -1.08), o(span(B_, -1.08), xi)), edge[::-1]), part=6)
    fl(area(edge, path(span(-1.08, R_), o(span(-1.08, R_), xi - .02)), [(R_, .22), (-1.25, .22), (-.92, .22), (-.92, .30)])); fl(area([(.92, .22), (-.92, .22), (-.92, .30), (.92, .30)]), 'plastic', roll=.003); b.both_sides(False); ec, er = c.corner(1, F), c.corner(-1, R_); lip = .708
    head, turn, grille = poly([(.40, .535), (.665, .535), (.665, .695), (.40, .695)], .018), poly([(.675, .535), (ec - .03, .545), (ec - .03, .68), (.675, .695)], .012), poly(both([(0, .535), (.39, .535), (.39, .695), (0, .695)])[:], .012)
    front_end(b, F, xb, lip, lambda x: .815 - .10 * (np.abs(x) / xb) ** 2, [(head, 'head'), (turn, 'amber')], grille, .50, .57); grille_bars(b, grille, 5, 'plastic', 'plastic', .007, False)
    # the tail: a lift-up door between tall lamps
    yt = o(np.array([R_]), xi - .02)[0]; hw_ = .56; lamp_ = poly([(hw_ + .02, .545), (er - .05, .545), (er - .05, .80), (hw_ + .02, .80)], .014); gate = area([(-hw_, .50), (hw_, .50), (hw_, yt - .001), (-hw_, yt - .001)])
    whole = b.shoulders(R_, .40, hw_, er, .816, yt); b.skin(b.back, whole.difference(gate).difference(unary_union([mir(lamp_, k) for k in (1, -1)])), gap=(.07, .06)); b.skin(b.back, gate, part=8, gap=(.10, .06)); b.skin(b.back, area([(-er, .22), (er, .22), (er, .40), (-er, .40)]), 'plastic', roll=0, deep=0)
    x0, y0, x1, y1 = lamp_.bounds
    for k, (ya, yb) in (('amber', (.715, y1)), ('red', (.603, .712)), ('white lens', (y0, .60))): [b.lamp(b.back, mir(sbox(x0, ya, x1, yb).intersection(lamp_), s_), k, part=9 if k == 'red' else 2) for s_ in (1, -1)]
    base = .885; front = lambda y: c.screen_z(y, .72) - .030; back = lambda y: c.back_z(y, .66) + .055; gut = lambda z: c.roof_y(z) - .062
    w1 = poly([(.415, .93), (-.13, 1.345), (-.18, 1.36), (B_ + .04, 1.36), (B_ + .04, .93)], [.03, .05, 0, .02, .015]); w2 = poly([(B_ - .04, .93), (B_ - .04, 1.36), (-.98, 1.36), (-1.01, .93)], [.015, .02, .03, .02]); w3 = poly([(-1.08, .94), (-1.05, 1.355), (-1.27, 1.34), (-1.50, .96), (-1.48, .94)], [.02, .03, .05, .03, 0])
    screen = area(both([(0, .915), (.63, .915), (.675, .935), (.545, 1.34), (.48, 1.362), (0, 1.372)])); rear = area(both([(0, .975), (.58, .975), (.615, .995), (.54, 1.325), (.48, 1.345), (0, 1.352)])); gl = lambda a: a.buffer(-.05, 8).buffer(.05, 8)
    b.cabin(base, front, back, gut, (1.392, 1.385), [w1, w2, w3], gl(screen), gl(rear), 'black', [[(B_, .8), (B_, 1.5)], [(-1.045, .8), (-1.03, 1.5)]]); b.hull(.68, .84, .62)
    if small: [groove(b, b.rear, [(s_ * .563, .893), (s_ * .600, .912), (s_ * .650, .950), (s_ * .600, 1.33), (s_ * .55, 1.372)]) for s_ in (1, -1)]; letters(b, b.back, 'CEDAR', (.40, .765), .026, .0035, 'chrome', -1); letters(b, b.back, '1.3', (-.42, .765), .024, .0035, 'chrome', -1) if 0 else None; bar(m, b.rear, (-.0, .972), (-.16, .962), .016, .02, 'plastic'); bar(m, b.rear, (-.03, .985), (.34, 1.02), .010, .013, 'rubber')
    fb = b.bumper(1, .415, .175, .075, .13, 'plastic', False); b.bumper(-1, .405, .185, .075, .13, 'plastic', False); b.plate(fb, 0, .415, end=1, lift=.082); b.plate(b.back, 0, .640, end=-1, lift=.010)
    if small:
        for k in (1, -1): b.lamp(fb, rect(k * .56, .425, .17, .05, .008), 'amber') if 0 else None
        b.both_sides()
        for z0, z1 in ((A + .012, .90), (A - .012, B_ + .012), (B_ - .012, -.905)): bar(m, b.flank, (z0, .475), (z1, .475), .045, .014, 'plastic', gap=(.10, .1))
        arches(b, 'plastic'); b.both_sides(False); m.panel(b.flank, disc(-1.40, .76, .07, 24), 'plastic', (.03, .03), 0, .003, .004, .004); m.lathe([(0, .02), (.012, .02), (.014, .012), (.010, 0)], 'plastic', 12, b.back([(0, .845)])[0][0], (0, 0, -1))
    fittings(b, [(B_ + .10, .745), (-.93, .755)], (.43, .865), ((-.44, .10), .44, 1.0, .925), hmat='plastic'); under(b, 0, -1.80)
    inside(b, base, front_z=-.16, rear_z=-.90, bench=True, dash=(.42, .90), left=.35, floor=.31, shelf=(-1.32, -1.68), wide=.67); return m

PICKUP = Car(name='pickup', hw=.88, L=4.9, floor=.36, axles=(-1.6, 1.55), R=.36, arch=.425, flare=.030, sharp_top=False,
    top=[(-2.45, 1.03), (-.7, 1.03), (.9, 1.035), (1.2, 1.02), (1.8, .985), (2.32, .925)], plan=[(-2.4, -.02), (-1.6, -.012), (-.5, 0), (.8, 0), (1.6, -.012), (2.4, -.055)],
    section=[(.30, -.05), (.42, -.02), (.52, -.004), (.68, 0), (.80, -.002), (.82, -.014), (1.04, -.034)], crease=(.66, .81), nose=[(.30, 2.26), (.55, 2.295), (.8, 2.295), (.95, 2.255)], tail=[(.30, -2.36), (.6, -2.38), (.8, -2.38), (1.05, -2.37)], bow=(.05, .008), crown=.018,
    r_top=.045, r_front=.10, r_rear=.045, screen=((.98, 1.03), (.40, 1.68)), back=((-.63, 1.03), (-.57, 1.68)), lean=((1.03, .805), (1.70, .665)), belly=.008, bulge=(.10, .02), roof_crown=.045, roof=[(-.8, 1.715), (-.5, 1.745), (-.1, 1.762), (.25, 1.745), (.5, 1.70)], r_pillar=(.05, .07), r_roof=.06)

def crate(m, x, y, z, w, h, d, mat_, turn=0.0):
    """A slatted fruit crate."""
    ct, st = math.cos(turn), math.sin(turn); R3 = np.array([[ct, 0, st], [0, 1, 0], [-st, 0, ct]]); put = lambda c, s: m.block(R3 @ np.array(c) + [x, y, z], s, mat_, .002, R3)
    n = 3; g = h / n
    for i in range(n): [put((0, g * (i + .5), k * d / 2), (w, g * .78, .010)) for k in (1, -1)]; [put((k * w / 2, g * (i + .5), 0), (.010, g * .78, d)) for k in (1, -1)]
    for a in (1, -1): [put((a * (w / 2 - .016), h / 2 + .01, k * (d / 2 - .016)), (.024, h + .02, .024)) for k in (1, -1)]
    put((0, .008, 0), (w, .012, d))

def pickup(detail=1.0, small=True):
    """A single-cab pickup with round lamps and a loaded bed."""
    c = PICKUP; b = Build(c, detail, small); m = b.m; o = c.over; F, xb, A, B_, C1, C2 = 2.06, .70, .90, -.40, -.665, -.70; R_ = -2.29; xi = .745; b.both_sides(); fl = b.flanks
    fl(area([(A, .46), (1.13, .46), (1.13, .39), (F, .39)], path(span(F, A), o(span(F, A), xb))), part=4); fl(area([(A, .46)], path(span(A, B_), o(span(A, B_), xi)), [(B_, .46)]), part=5); fl(area([(B_, .39)], path(span(B_, C1, 4), o(span(B_, C1, 4), xi)), [(C1, .39)])); fl(area([(1.13, .39), (B_, .39), (B_, .46), (1.13, .46)]), roll=.003)
    fl(area([(C2, .46)], path(span(C2, R_), o(span(C2, R_), .80)), [(R_, .46)]), part=6); b.both_sides(False); ec, er = c.corner(1, F), c.corner(-1, R_); lip = .905
    head, turn, grille = disc(.62, .765, .098, 32), poly([(.745, .69), (ec - .03, .69), (ec - .03, .84), (.745, .84)], .012), poly(both([(0, .665), (.50, .665), (.50, .865), (0, .865)]), .02)
    front_end(b, F, xb, lip, lambda x: 1.115 - .09 * (np.abs(x) / xb) ** 2, [(head, 'head'), (turn, 'amber')], grille, .56, .90); grille_bars(b, grille, 5, 'chrome', 'plastic', .008, False)
    if small: [m.trim(b.front, mir(head, s_), [(-.016, 0), (-.013, .012), (-.004, .014), (.002, .002)], 'chrome', gap=(.05, .05)) for s_ in (1, -1)]
    # the bed: tailgate, walls inside, floor with ribs, wheel boxes, a load
    yt = o(np.array([R_]), .80)[0]; gw = .70; gate = area([(-gw, .56), (gw, .56), (gw, yt), (-gw, yt)]); lamp_ = poly([(gw + .025, .70), (er - .025, .70), (er - .025, .92), (gw + .025, .92)], .01)
    b.skin(b.back, area([(-er, .46), (er, .46), (er, yt), (-er, yt)]).difference(gate).difference(unary_union([mir(lamp_, k) for k in (1, -1)])), gap=(.07, .06)); emb = rect(0, .80, 1.12, .20, .02); b.skin(b.back, gate.difference(emb), part=8, gap=(.10, .06)); b.skin(b.back, emb, gap=(.2, .1), part=8, lift=-.008); small and (letters(b, b.back, 'CEDAR', (0, .795), .098, .010, 'paint', -1, .95), m.block(b.back([(0, .955)])[0][0] - [0, 0, .006], (.19, .042, .018), 'plastic', .006), m.block(b.back([(0, .950)])[0][0] - [0, 0, .016], (.13, .018, .010), 'black', .004))
    for k, ya, yb in (('amber', .85, .92), ('red', .765, .847), ('white lens', .70, .762)): [b.lamp(b.back, mir(sbox(gw, ya, 1, yb).intersection(lamp_), s_), k, part=9 if k == 'red' else 2) for s_ in (1, -1)]
    z0, z1, fy, xw = -2.315, C2 - .02, .66, .775; b.both_sides(); m.slab((xw + .012, (fy + 1.0) / 2 + .005, (z0 + z1) / 2), (.02, 1.0 - fy + .02, z1 - z0), 'inner paint', faces=('-x', '+y')); m.block((.665, fy + .10, c.axles[0]), (.23, .22, .78), 'inner paint', .03); b.both_sides(False)
    m.slab((0, fy - .01, (z0 + z1) / 2), (2 * xw, .02, z1 - z0), 'inner paint', faces=('+y',)); m.slab((0, (fy + 1.0) / 2 + .005, z0 - .008), (2 * xw, 1.0 - fy + .02, .02), 'inner paint', faces=('+y', '+z')); m.slab((0, (fy + 1.02) / 2, z1 + .006), (2 * xw + .06, 1.04 - fy, .02), 'inner paint', faces=('+y', '-z', '+z'))
    if small:
        for x in np.linspace(-.5, .5, 9): m.slab((x, fy + .004, (z0 + z1) / 2), (.05, .012, z1 - z0 - .02), 'inner paint', .3, ('+x', '-x', '+y'))
        b.both_sides(); m.tube([(.70, 1.03, C2 - .04), (.70, 1.60, C2 - .04), (.62, 1.68, C2 - .04), (0, 1.69, C2 - .04)], .021, 'plastic', 8); m.tube([(.70, 1.04, C2 - .52), (.70, 1.56, C2 - .06)], .016, 'plastic', 8); [m.lathe([(0, .014), (.012, .014), (.016, .008), (.012, 0)], 'steel', 8, b.flank([(z, .985)])[0][0], (1, 0, 0)) for z in (-1.0, -1.6, -2.15)]; b.both_sides(False)
        crate(m, .28, fy + .012, -1.02, .50, .28, .34, 'wood', .08); crate(m, .30, fy + .31, -1.04, .50, .28, .34, 'wood', -.12); crate(m, -.33, fy + .012, -1.05, .50, .28, .34, 'blue', .16)
        w = Model(MATERIALS, .6, False); w.lathe([(x * .36, r_ * .36) for x, r_ in ((-.2, .57), (-.27, .75), (-.25, .92), (-.18, 1), (.18, 1), (.25, .92), (.27, .75), (.2, .57), (-.2, .57))], 'tyre', 40, (-.18, fy + .10, -1.80), (0.05, 1, .03)); m.P += w.P; m.N += w.N; m.M += w.M; m.U += w.U; m.G += w.G; m.T += [t + m.count for t in w.T]; m.count += w.count
    base = 1.025; front = lambda y: c.screen_z(y, .76) - .032; back = lambda y: c.back_z(y, .72) + .055; gut = lambda z: c.roof_y(z) - .062; gl = lambda a: a.buffer(-.05, 8).buffer(.05, 8)
    w1 = poly([(.755, 1.075), (.29, 1.635), (.24, 1.655), (B_ + .045, 1.655), (B_ + .045, 1.075)], [.03, .05, 0, .03, .02]); screen = area(both([(0, 1.07), (.66, 1.07), (.705, 1.09), (.605, 1.63), (.54, 1.655), (0, 1.665)])); rear = area(both([(0, 1.12), (.60, 1.12), (.64, 1.14), (.58, 1.60), (.53, 1.62), (0, 1.625)]))
    b.cabin(base, front, back, gut, (1.69, 1.685), [w1], gl(screen), gl(rear), 'chrome', [[(B_, .9), (B_, 1.9)]]); b.hull(.80, .60, .72)
    fb = b.bumper(1, .575, .15, .075, .20, 'chrome', False); rb = b.bumper(-1, .50, .11, .055, .03, 'chrome', False); b.plate(fb, 0, .575, end=1, lift=.082); b.plate(b.back, 0, .625, end=-1, lift=.010)
    if small: b.both_sides(); arches(b, 'plastic'); [bar(m, b.flank, q[0], q[1], .035, .013, 'rubber', gap=(.1, .1)) for q in (((A - .012, .665), (B_ + .012, .665)),)]; b.both_sides(False)
    fittings(b, [(B_ + .10, .90)], (.78, 1.00), ((-.48, .10), .50, .95, 1.078)); under(b, 0, -2.34)
    if small: [m.block((s_ * .40, .47, -.4), (.07, .13, 3.6), 'under', .005) for s_ in (1, -1)]
    inside(b, base, front_z=.18, rear_z=-.3, bench=False, dash=(.78, 1.04), left=.38, floor=.46, shelf=None, wide=.73, end=-.58); return m

VAN = Car(name='van', hw=.90, L=4.5, floor=.24, axles=(-1.45, 1.45), R=.30, arch=.350, flare=.018, sharp_top=False,
    top=[(-2.25, 1.0), (0, 1.0), (1.7, 1.0), (1.95, .985), (2.14, .93)], plan=[(-2.2, -.035), (-1.8, -.010), (-1, 0), (1.0, 0), (1.7, -.022), (2.2, -.09)],
    section=[(.20, -.05), (.30, -.024), (.42, -.006), (.56, 0), (.80, -.001), (.82, -.012), (1.0, -.018)], crease=(.56, .81), nose=[(.2, 2.10), (.5, 2.165), (.75, 2.165), (.95, 2.11)], tail=[(.2, -2.13), (.5, -2.17), (.8, -2.17), (1.0, -2.16)], bow=(.09, .02), crown=.012,
    r_top=.04, r_front=.16, r_rear=.08, screen=((1.98, .975), (1.33, 1.86)), back=((-2.155, .98), (-2.10, 1.86)), lean=((.98, .862), (1.90, .785)), belly=.012, bulge=(.16, .03), roof_crown=.05, roof=[(-2.3, 1.905), (-1.9, 1.94), (-.5, 1.965), (.8, 1.945), (1.4, 1.885)], r_pillar=(.08, .08), r_roof=.085)

def van(detail=1.0, small=True):
    """A snub-nosed minibus, the village's taxi, with a roof rack."""
    c = VAN; b = Build(c, detail, small); m = b.m; o = c.over; F, xb, A, B_, C_ = 1.93, .72, 1.60, .60, -.62; R_ = -2.05; xi = .76; b.both_sides(); fl = b.flanks
    fl(area([(A, .34), (A, .26), (F, .26)], path(span(F, A), o(span(F, A), xb + .06 * 0)))); fl(area([(A, .34)], path(span(A, B_), o(span(A, B_), xi)), [(B_, .34)]), part=5); fl(area([(B_, .34)], path(span(B_, C_), o(span(B_, C_), xi)), [(C_, .34)]), part=6); fl(area([(C_, .34)], path(span(C_, R_), o(span(C_, R_), xi)), [(R_, .34)])); fl(area([(A, .26), (R_, .26), (R_, .34), (A, .34)]), roll=.003); b.both_sides(False)
    ec, er = c.corner(1, F), c.corner(-1, R_); lip = .885; head, turn, grille = rect(.575, .70, .25, .165, .02), poly([(.712, .6175), (ec - .02, .6175), (ec - .02, .7825), (.712, .7825)], .012), poly(both([(0, .6175), (.44, .6175), (.44, .7825), (0, .7825)]), .015)
    front_end(b, F, xb, lip, lambda x: 2.03 - .12 * (np.abs(x) / xb) ** 2, [(head, 'head'), (turn, 'amber')], grille, .47, 1.88); grille_bars(b, grille, 4, 'plastic', 'plastic', .009, False)
    yt = o(np.array([R_]), xi)[0]; lamp_ = poly([(.70, .60), (er - .03, .60), (er - .03, .93), (.70, .93)], .012); gate = area([(-.675, .47), (.675, .47), (.675, yt - .005), (-.675, yt - .005)]); b.skin(b.back, b.shoulders(R_, .40, .675, er, .944, yt).difference(gate).difference(unary_union([mir(lamp_, k) for k in (1, -1)])), gap=(.07, .06)); b.skin(b.back, gate, part=8, gap=(.12, .07)); b.skin(b.back, area([(-er, .26), (er, .26), (er, .40), (-er, .40)]), 'plastic', roll=0, deep=0)
    for k, ya, yb in (('amber', .82, .93), ('red', .687, .817), ('white lens', .60, .684)): [b.lamp(b.back, mir(sbox(.6, ya, 1.2, yb).intersection(lamp_), s_), k, part=9 if k == 'red' else 2) for s_ in (1, -1)]
    base = .975; front = lambda y: c.screen_z(y, .80) - .055; back = lambda y: c.back_z(y, .80) + .06; gut = lambda z: c.roof_y(z) - .080; gl = lambda a: a.buffer(-.06, 8).buffer(.06, 8); y0, y1 = 1.075, 1.79
    w1 = poly([(1.66, y0), (1.20, 1.715), (1.12, 1.77), (1.02, y1), (B_ + .06, y1), (B_ + .06, y0)], [.04, .05, .05, 0, .04, .03]); w2 = rect((B_ + C_) / 2, (y0 + y1) / 2, B_ - C_ - .12, y1 - y0, .06); w3 = rect((C_ - 2.02) / 2 , (y0 + y1) / 2, 1.28, y1 - y0, .06)
    screen = area(both([(0, 1.03), (.70, 1.03), (.755, 1.06), (.665, 1.79), (.60, 1.815), (0, 1.825)])); rear = area(both([(0, 1.12), (.63, 1.12), (.66, 1.14), (.62, 1.72), (.57, 1.75), (0, 1.755)]))
    b.cabin(base, front, back, gut, (1.868, 1.86), [w1, w2, w3], gl(screen), gl(rear), 'paint', [[(B_, .8), (B_, 2.1)], [(C_, .8), (C_, 2.1)]]); b.hull(.86, .90, .74)
    fb = b.bumper(1, .42, .16, .055, .16, 'plastic', False); b.bumper(-1, .385, .15, .055, .10, 'plastic', False); b.plate(fb, 0, .42, end=1, lift=.062); b.plate(b.back, 0, .60, end=-1, lift=.010)
    if small:
        [groove(b, b.rear, [(s_ * .678, .985), (s_ * .705, 1.0), (s_ * .714, 1.03), (s_ * .665, 1.78), (s_ * .62, 1.832)]) for s_ in (1, -1)]; groove(b, b.rear, [(-.62, 1.832), (0, 1.842), (.62, 1.832)]); handle_ = b.back([(0, .80)])[0][0]; m.block(handle_ - [0, 0, .008], (.22, .045, .022), 'plastic', .008); b.both_sides(); arches(b, 'plastic'); [bar(m, b.flank, p, q, .05, .013, 'plastic', gap=(.12, .1)) for p, q in (((1.09, .60), (B_ + .012, .60)), ((B_ - .012, .60), (C_ + .012, .60)), ((C_ - .012, .60), (-1.09, .60)))]
        bar(m, b.flank, (C_ - .02, .90), (-1.95, .90), .022, .010, 'black', gap=(.2, .1)); b.both_sides(False)
        # the rack on the roof, with a rolled tarpaulin
        for z in (.75, -.05, -.85, -1.65): m.tube([(-.70, 1.885, z), (-.70, 2.015, z), (.70, 2.015, z), (.70, 1.885, z)], .011, 'steel', 6)
        for x in (-.70, -.35, 0, .35, .70): m.tube([(x, 2.03, .85), (x, 2.03, -1.75)], .010, 'steel', 6)
        for x in (-.70, .70): m.tube([(x, 2.10, .85), (x, 2.10, -1.75)], .010, 'steel', 6); [m.tube([(x, 2.02, z), (x, 2.10, z)], .009, 'steel', 6) for z in (.85, -.05, -.9, -1.75)]
        for z in (.85, -1.75): m.tube([(-.70, 2.10, z), (.70, 2.10, z)], .010, 'steel', 6)
        roll = lambda p: np.hypot(p[..., 1] - 2.125, p[..., 2] + 1.30 - .02 * np.sin(p[..., 0] * 5)) - .085 - .008 * np.sin(p[..., 0] * 23 + 3 * np.arctan2(p[..., 1] - 2.125, p[..., 2] + 1.3)) + .022 * np.exp(-((np.abs(p[..., 0]) - .33) / .02) ** 2); m.solid(lambda p: np.maximum(roll(p), np.abs(p[..., 0]) - .60), (-.63, 2.0, -1.45), (.63, 2.25, -1.15), .026, 'canvas', .5); [m.tube(np.stack([0 * t + x, 2.125 + .083 * np.sin(t), -1.30 + .083 * np.cos(t)], 1), .006, 'belt', 5, True, up=(1, 0, 0)) for x in (.33, -.33) for t in (np.linspace(0, 6.28, 16, endpoint=False),)]
    else:   # the rack, plainly
        for x in (-.70, 0, .70): m.block((x, 2.06, -.45), (.03, .05, 2.6), 'steel', 0)
        for z in (.85, -.45, -1.75): m.block((0, 2.05, z), (1.4, .04, .03), 'steel', 0)
        m.block((0, 2.125, -1.30), (1.2, .15, .16), 'canvas', 0); b.both_sides(); [bar(m, b.flank, p, q, .05, .013, 'plastic', gap=(1, .2)) for p, q in (((1.09, .60), (-1.09, .60)),)]; b.both_sides(False)
    fittings(b, [(B_ + .10, .87), (C_ + .12, .87)], (1.50, 1.02), ((-.52, .10), .60, .85, 1.045), hmat='plastic', aerial=False); under(b, 0, -2.15)
    inside(b, base, front_z=1.02, rear_z=.10, bench=True, dash=(1.52, 1.02), left=.42, floor=.42, shelf=None, wide=.78, end=-2.0, rows=(-.95,)); return m

CARS = {'hatchback': hatchback, 'sedan': sedan, 'pickup': pickup, 'van': van}

def inside(b, base, front_z, rear_z, bench, dash, left, floor, shelf=None, wide=.70, end=None, rows=()):
    c, m = b.c, b.m; z0, z1 = dash[0], shelf[0] if shelf else end if end is not None else rear_z - .75
    m.panel(Patch(lambda p: p[..., 1] - floor, lambda uv: (np.stack([uv[:, 0], 0 * uv[:, 0] + 2, uv[:, 1]], 1), np.repeat([[0, -1.0, 0]], len(uv), 0))), sbox(-wide, z1 - (.4 if shelf else 0), wide, z0 + .3), 'carpet', (.6, .6), 0, 0, 0)
    m.block((0, base - .10, z0 + .02), (2 * wide - .02, .22, .42), 'dash', .05)
    for s in (1, -1): m.block((s * (wide + .005), (floor + base) / 2, (z0 + z1) / 2), (.03, base - floor - .01, z0 - z1), 'card', .01)
    if shelf: m.block((0, base - .02, (shelf[0] + shelf[1]) / 2), (2 * wide - .04, .03, shelf[0] - shelf[1]), 'carpet', .005)
    if not m.small:
        for x in (left, -left): m.block((x, base + .0, front_z - .5), (.44, .56, .12), 'seat', .04)
        if bench: m.block((0, base - .08, rear_z - .42), (1.2, .5, .12), 'seat', .04)
        return
    for x in (left, -left): seat(m, x, floor + .27, front_z + .02)
    if bench:
        for z in (rear_z,) + tuple(rows): [seat(m, x, floor + .27, z + .12, .31, True) for x in (.31, -.31)]
    m.solid(round_box((left, base + .045, z0 - .06), (.17, .05, .10), .035), (left - .2, base - .03, z0 - .2), (left + .2, base + .12, z0 + .08), .025, 'dash', .5); steering(m, left, base - .015, z0 - .30)
    m.tube([(0, floor, front_z + .28), (0, floor + .30, front_z + .20)], [.012, .010], 'steel', 6); m.lathe([(0, .02), (.03, .026), (.05, 0)], 'dash', 10, (0, floor + .29, front_z + .20), (0, 1, 0))
    y = c.roof_y(c.screen_z(1.33)) - .13; m.block((0, y, c.screen_z(y) - .10), (.24, .055, .02), 'dash', .009); m.block((0, y, c.screen_z(y) - .1105), (.22, .043, .002), 'reflector', 0)
