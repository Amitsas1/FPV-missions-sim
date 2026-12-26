"""The racing quad and the delivery drone. -z is forward."""
import numpy as np, math
from kit import *
from parts import *
from cars import bar
from people import ball, limb, both_x, rmin_of
L_ = LineString
LED, PORT, STARBOARD, STROBE = 10, 11, 12, 13   # parts that shine

def twist(root, tip, a): return root + (tip - root) * a
def blade(m, R, hub, chord, pitch, mat, bend=.0, n=14, thick=.055, sweep=.18, spin=1):
    """A propeller blade along +x: a thin wing section, twisted, wide near the root and round at the tip."""
    rs = np.linspace(hub, R, n); t = (rs - hub) / (R - hub); c = chord * np.interp(t, [0, .12, .35, .7, .92, 1], [.55, .8, 1, .82, .55, .16]); a = np.radians(np.interp(t, [0, .3, 1], pitch)); prof = [(-.5, 0), (-.25, .7), (.1, 1), (.35, .7), (.5, 0), (.2, -.35), (-.2, -.35)]
    rows = []
    for u, v in prof: x = u * c - sweep * c * t; y = v * thick * c; rows.append(np.stack([rs, y * np.cos(a) - x * np.sin(a) * spin + bend * t ** 2, (x * np.cos(a) * spin + y * np.sin(a))], 1))
    m._sweep(np.array(rows + rows[:1]), mat, False, .2)

def motor(m, r, h, bell='anodised', at=(0, 0, 0), poles=9):
    """An outrunner: base, copper windings behind the gap, a bell with spokes, the shaft."""
    A = lambda pr, mt, n=28: m.lathe(pr, mt, n, at, (0, 1, 0)); A([(0, 0), (0, r * .92), (h * .16, r * .92), (h * .2, r * .8)][::-1][::-1], 'plastic')
    A([(h * .18, r * .74), (h * .52, r * .74)], 'copper', 24)
    if m.small: [m.block(np.array(at) + [r * .80 * math.cos(b), h * .34, r * .80 * math.sin(b)], (r * .16, h * .30, r * .24), 'copper', 0, [[math.cos(b), 0, -math.sin(b)], [0, 1, 0], [math.sin(b), 0, math.cos(b)]]) for b in np.linspace(0, 2 * math.pi, 2 * poles + 1)[:-1]]
    A([(h * .40, r * .93), (h * .40, r), (h * .82, r), (h * .92, r * .90), (h * .94, r * .72)], bell); A([(h * .94, r * .72), (h * .90, r * .60)], 'chip', 24)
    for b in np.linspace(0, 2 * math.pi, 7)[:-1]: d = np.array([math.cos(b), 0, math.sin(b)]); m.tube([np.array(at) + d * r * .25 + [0, h * .96, 0], np.array(at) + d * r * .78 + [0, h * .90, 0]], r * .085, bell, 6)
    A([(h * .86, r * .34), (h * 1.0, r * .32), (h * 1.02, r * .20)], bell, 18); A([(h * .60, 0), (h * .60, r * .66), (h * .75, r * .66)], 'chip', 16)

def quad(detail=1.0, small=True):
    """A five-inch freestyle quad: carbon X frame, camera, stack, battery on top."""
    m = Model(MATERIALS, detail, small); M_ = .08; rot = lambda a, d: affinity.rotate(a, d, origin=(0, 0)); arms = []
    y0 = -.004
    # four arms, a sandwich plate, bottom and top plates
    for sx, sz in ((1, -1), (1, 1), (-1, 1), (-1, -1)):
        d = unit([sx, sz]); n = np.array([-d[1], d[0]]); e = np.array([sx * M_, sz * M_]); P = [d * .018 + n * .0085, d * .045 + n * .0060, d * .080 + n * .0062, e - d * .012 + n * .0100, e + n * .0142, e + d * .012 + n * .010, e + d * .0165, e + d * .012 - n * .010, e - n * .0142, e - d * .012 - n * .0100, d * .080 - n * .0062, d * .045 - n * .0060, d * .018 - n * .0085]
        a = poly(P, .006, 4); holes = [disc(*(e + .008 * np.array([math.cos(b), math.sin(b)])), .0016, 8) for b in np.arange(4) * math.pi / 2 + .78] + [disc(*e, .003, 10)]; m.plate(a.difference(unary_union(holes)) if small else a, y0, y0 + .005, 'carbon', .0006, 'black', (.02, .02))
        m.solid(round_box((e + d * .0135)[0:1].tolist() + [y0 + .001] + (e + d * .0135)[1:].tolist(), (.0085, .0050, .0085), .004), np.r_[e + d * .0135, 0][[0, 2, 1]] - [.012, .012, .012], np.r_[e + d * .0135, 0][[0, 2, 1]] + [.012, .012, .012], .0028, 'tint', .4)
        motor(m, .0139, .0175, 'chip' if 0 else 'steel', (e[0], y0 + .005, e[1])); m.lathe([(0, .0036), (.006, .0036), (.0072, .0025), (.0072, 0)], 'anodised', 6, (e[0], y0 + .0295, e[1]), (0, 1, 0))
        for k in (-1, 0, 1): b0, b1 = d * .026 + n * .0022 * k, e - d * .012 + n * .0022 * k; m.tube([(b0[0], y0 + .0065, b0[1]), (b1[0], y0 + .0065, b1[1]), (b1[0] + d[0] * .004, y0 + .0085, b1[1] + d[1] * .004)], .0011, 'black' if k else 'red wire', 5)
        if small: q = d * .062; m.block((q[0], y0 + .0064, q[1]), (.0098, .0035, .012), 'tint', .001, [[d[1], 0, d[0]], [0, 1, 0], [-d[0], 0, d[1]]])
    hull = poly([(-.0195, -.066), (-.011, -.072), (.011, -.072), (.0195, -.066), (.0195, .052), (.013, .066), (-.013, .066), (-.0195, .052)], .003, 3)
    cut = [poly([(-.010, z0), (.010, z0), (.006, z1), (-.006, z1)], .003, 3) for z0, z1 in ((.030, .046), (-.026, -.040))]; m.plate(hull.difference(unary_union([rect(0, 0, .022, .022, .004)] + cut)) if small else hull, y0 - .0022, y0, 'carbon', .0004, 'black', (.03, .03)); m.plate(rect(0, 0, .040, .040, .005), y0 + .005, y0 + .007, 'carbon', .0004, 'black', (.03, .03))
    top = y0 + .030; tp = poly([(-.0195, -.048), (-.012, -.060), (.012, -.060), (.0195, -.048), (.0195, .050), (.012, .064), (-.012, .064), (-.0195, .050)], .003, 3); slots = [rect(s * .0125, z, .005, .022, .002) for s in (1, -1) for z in (-.022, .022)] + [rect(0, z, .010, .016, .003) for z in (-.040, .046)]; m.plate(tp.difference(unary_union(slots)) if small else tp, top, top + .002, 'carbon', .0004, 'black', (.03, .03))
    for x in (.0155, -.0155):
        for z in (-.046, .024, .048): m.lathe([(0, .0026), (.004, .0026), (.0045, .0021), (.0205, .0021), (.021, .0026), (.025, .0026)], 'anodised', 10, (x, y0 + .005, z), (0, 1, 0)); m.lathe([(0, .0027), (.0014, .0024), (.0018, 0)], 'steel', 8, (x, top + .002, z), (0, 1, 0))
    # flight stack
    for y, mt in ((y0 + .010, 'board'), (y0 + .0165, 'chip')): m.block((0, y, 0), (.034, .0016, .034), mt, 0)
    if small:
        rng = np.random.default_rng(5)
        for y in (y0 + .011, y0 + .0175):
            for i in range(16): m.block((rng.uniform(-.013, .013), y + .0012, rng.uniform(-.013, .013)), (rng.uniform(.0025, .008), .0016, rng.uniform(.0025, .007)), ('chip', 'steel', 'gold', 'plastic')[i % 4], 0)
        [m.lathe([(0, .0016), (.018, .0016)], 'plastic', 8, (sx * .0145, y0 + .007, sz * .0145), (0, 1, 0)) for sx in (1, -1) for sz in (1, -1)]
    m.lathe([(0, 0), (0, .005), (.018, .005), (.0188, .0042), (.0188, 0)], 'chip', 16, (0, y0 + .013, .034), (0, 0, 1)); m.block((0, y0 + .013, .060), (.022, .012, .014), 'chip', .001)
    # camera in its cradle, tilted up
    t = math.radians(28); tl = np.array([[1, 0, 0], [0, math.cos(t), math.sin(t)], [0, -math.sin(t), math.cos(t)]]); c = np.array([0, y0 + .0175, -.060]); m.block(c, (.019, .019, .016), 'chip', .0016, tl); f = tl @ np.array([0, 0, -1.0]); m.lathe([(.007, .0082), (.013, .0082), (.014, .0072), (.0205, .0072), (.0215, .0062), (.0205, .0052), (.019, 0)], 'plastic', 24, c, f); m.lathe([(.0204, .0052), (.0216, .0030), (.0220, 0)], 'dark glass', 18, c, f)
    side = poly([(-.0505, -.012), (-.072, -.012), (-.075, .002), (-.068, .0135), (-.0505, .0135)], .003, 3)
    for s in (1, -1): m.plate(side, -.001, .001, 'carbon', .0003, 'black', (.03, .03), [[0, 1, 0], [0, 0, 1], [1, 0, 0]], (s * .0125, y0 + .0165, 0)); m.lathe([(0, .0028), (.0018, .0024), (.002, 0)], 'steel', 8, c + [s * .0135, 0, 0], (s, 0, 0))
    m.solid(lambda p: np.maximum(round_box((0, y0 + .0165, -.0665), (.0165, .0150, .0070), .004)(p), -round_box((0, y0 + .0175, -.068), (.0128, .0118, .020), .003)(p)), (-.02, y0 - .002, -.078), (.02, y0 + .036, -.055), .0022, 'tint', .4)
    # battery, strap, lead
    b0 = top + .003; bz = .001; m.block((0, b0 + .0185, bz), (.0365, .037, .076), 'chip', .003); lab = {'+x': (0, .5, .5, 1), '-x': (0, .5, .5, 1), '+y': (0, .5, .5, .8)}
    m.slab((0, b0 + .0185, bz), (.0369, .031, .070), 'printed', .05, ('+x', '-x')); fix_uv(m, 2, (0, .5, .5, 1)); m.slab((0, b0 + .0373, bz), (.030, .0002, .070), 'printed', .05, ('+y',)); fix_uv(m, 1, (0, .5, .5, 1), True)
    for z in (-.016, .018) if small else (0,): m.tube([(sx * .0196, y, z + bz) for sx, y in ((-1, top - .001), (-1, b0 + .035), (-.92, b0 + .0386), (.92, b0 + .0386), (1, b0 + .035), (1, top - .001))], [.0011] * 6, 'black', 4, squash=1, caps=False) if 0 else [m.block(q, s_, 'belt', .0006) for q, s_ in (((0, b0 + .0385, z), (.041, .0016, .016)), ((.0200, b0 + .018, z), (.0016, .042, .016)), ((-.0200, b0 + .018, z), (.0016, .042, .016)))]
    if small: m.block((.004, b0 + .0398, .018), (.014, .0014, .0168), 'tint', .0006)
    for k, mt in ((-1, 'red wire'), (1, 'black')): m.tube([(k * .004, b0 + .028, .038), (k * .005, b0 + .029, .052), (k * .004, b0 + .016, .066), (k * .0035, b0 - .001, .069)], .0021, mt, 6)
    m.block((0, b0 - .004, .071), (.016, .010, .008), 'yellow', .0012); [m.tube([(k * .0035, b0 - .008, .071), (k * .0035, y0 + .016, .064)], .0021, mt, 6) for k, mt in ((-1, 'red wire'), (1, 'black'))]
    if small: [m.tube([(-.012 + .0016 * i, b0 + .030, .038), (-.013 + .0016 * i, b0 + .031, .046), (-.014 + .0016 * i, b0 + .024, .050)], .0006, ('red wire', 'yellow', 'black', 'chrome', 'black')[i], 4) for i in range(5)]; m.block((-.0108, b0 + .021, .050), (.011, .008, .003), 'white lens', .0005)
    # aerials on a printed mount, tail light
    m.solid(union(round_box((0, top - .010, .070), (.013, .011, .005), .003), limb([(0, top - .004, .070), (0, top + .003, .083)], [.0055, .0048]), r=.004), (-.018, top - .025, .058), (.018, top + .012, .094), .0026, 'tint', .4); s0, s1 = np.array([0, top + .002, .080]), np.array([0, top + .030, .106]); m.tube([s0, s1], .0014, 'black', 6); m.lathe([(0, 0), (0, .0062), (.002, .0076), (.010, .0076), (.013, .0055), (.0138, 0)], 'tint', 18, s1, unit(s1 - s0))
    for k in (1, -1): m.tube([(k * .014, top - .002, .058), (k * .034, top + .030, .072), (k * .036, top + .034, .073)], .0011, 'plastic', 5)
    m.part(LED); m.block((0, y0 + .010, .0675), (.024, .006, .0014), 'led', .0004); m.part(0); 
    if small: m.block((0, y0 + .006, .0668), (.027, .0165, .001), 'chip', 0)
    return m

def fix_uv(m, axis, box_, flip=False):
    """Lays a piece of the picture sheet over the last faces added (axis: the one that runs along the picture's width)."""
    n = 2 if not flip else 1
    for i in range(1, n + 1):
        P, N = m.P[-i], m.N[-i]; u = P[:, 2]; v = P[:, 1] if axis == 2 else P[:, 0]; s = -np.sign(N[0, 0]) if axis == 2 else 1; a = (u - u.min()) / np.ptp(u); a = a if s > 0 else 1 - a; b = (v - v.min()) / max(np.ptp(v), 1e-9); m.U[-i] = np.stack([box_[0] + (box_[2] - box_[0]) * a, box_[1] + (box_[3] - box_[1]) * b], 1)

def quad_prop(detail=1.0, small=True):
    m = Model(MATERIALS, detail, small); m.lathe([(-.0032, 0), (-.0032, .0062), (.0032, .0062), (.0036, .0055), (.0036, 0)], 'tint', 16, (0, 0, 0), (0, 1, 0))
    for i in range(3):
        k = len(m.P); blade(m, .0635, .0050, .0125, (30, 24, 12), 'tint', .0, 12 if small else 6); a = 2 * math.pi * i / 3; R3 = np.array([[math.cos(a), 0, -math.sin(a)], [0, 1, 0], [math.sin(a), 0, math.cos(a)]])
        for j in range(k, len(m.P)): m.P[j], m.N[j] = m.P[j] @ R3.T, m.N[j] @ R3.T
    return m

def around(form, c=(0, 0), r=.2): return Patch(form, lambda uv: (np.stack([c[0] + np.sin(uv[:, 0] / r) * 1.0, uv[:, 1], c[1] + np.cos(uv[:, 0] / r) * 1.0], 1), -np.stack([np.sin(uv[:, 0] / r), 0 * uv[:, 0], np.cos(uv[:, 0] / r)], 1)))

def delivery(detail=1.0, small=True):
    """The village's delivery drone: a moulded shell, folding arms, winch, camera and lights. 1.3 m across the propellers."""
    m = Model(MATERIALS, detail, small); D = .40; keep = .5 if small else .12; st = .017 if small else .035
    # shell: a flattened egg, narrower at the back, with a raised lid
    def body(p):
        x, y, z = p[..., 0], p[..., 1], p[..., 2]; w = .205 - .045 * smooth(-.05, .30, z) - .035 * smooth(-.12, -.34, z); h = .072 + .012 * smooth(.2, -.1, z)
        q = (np.abs(x / w) ** 2.7 + np.abs((y + .004) / h) ** 2.5 + np.abs(z / .315) ** 2.9) ** (1 / 2.7); return (q - 1) * .068
    lid = lambda p: ((np.abs(p[..., 0] / .118) ** 3 + np.abs((p[..., 1] - .060) / .046) ** 2.4 + np.abs((p[..., 2] + .015) / .205) ** 3) ** (1 / 2.8) - 1) * .042; shell = rmin_of(body, lid, .018)
    m.solid(shell, (-.24, -.10, -.35), (.24, .13, .35), st, 'shell', keep); rim = around(shell); above = Patch(shell, lambda uv: (np.stack([uv[:, 0], 0 * uv[:, 0] + .6, uv[:, 1]], 1), np.repeat([[0, -1.0, 0]], len(uv), 0))); right = Patch(shell, lambda uv: (np.stack([0 * uv[:, 0] + .8, uv[:, 1], uv[:, 0]], 1), np.repeat([[-1.0, 0, 0]], len(uv), 0)))
    a = np.linspace(-math.pi, math.pi, 121)[:-1] * .2; m.trim(rim, [(x, -.018) for x in a] + [(math.pi * .2, -.018)], [(-.0016, .0008), (.0016, .0008)], 'black', False, (.03, .03)); 
    m.mirror = True; band = poly([(-.255, -.004), (.215, .018), (.255, .018), (.255, .004), (.215, .002), (-.255, -.012)], .003); m.panel(right, band, 'paint', (.03, .03), 0, 0, 0, .0009); m.panel(right, poly([(.02, -.052), (.20, -.050), (.20, -.030), (.02, -.028)], .004), 'grey shell', (.04, .04), 0, 0, 0, .0009); m.mirror = False
    if small:
        hatch = rect(0, .0, .165, .27, .03); m.trim(above, hatch, [(-.0016, .0008), (.0016, .0008)], 'black', gap=(.03, .03)); m.panel(above, rect(0, .115, .055, .018, .007), 'plastic', (.03, .03), 0, .0015, .004, .0015); m.mirror = True; [bar(m, right, (-.17 + .017 * i, .030), (-.18 + .017 * i, .046), .006, .0010, 'black') for i in range(6)]; m.mirror = False
        for x, z in ((.066, -.115), (-.066, -.115), (.066, .115), (-.066, .115)): p, n = above([(x, z)]); m.lathe([(0, .0042), (.0012, .0036), (.0010, 0)], 'steel', 10, p[0], n[0])
    m.panel(above, rect(0, -.055, .115, .115, .003), 'printed', (.05, .05), 0, 0, 0, .0010, uv=lambda q: np.stack([.5 + (.5 - (q[:, 0] + .0575) / .115 * .5) * 1, (q[:, 1] + .1125) / .115 * .5], 1))
    # positioning pucks, aerials, a beacon
    for x, z, r_, h_ in ((0, .150, .030, .014), (0, .235, .017, .010)): p, n = above([(x, z)]); m.lathe([(-.004, r_), (h_ * .7, r_), (h_, r_ * .8), (h_, 0)], 'grey shell' if r_ > .02 else 'shell', 24, p[0], (0, 1, 0))
    m.mirror = True; m.tube([(.070, .058, .20), (.082, .098, .222), (.086, .132, .234)], [.005, .0042, .0036], 'plastic', 8); m.mirror = False; p, n = above([(0, -.215)]); m.part(STROBE); m.lathe([(-.002, .011), (.006, .010), (.011, .006), (.012, 0)], 'led', 14, p[0], (0, 1, 0)); m.part(0)
    # arms with folding joints, motor pods, lights underneath
    for sx, sz in ((1, -1), (1, 1), (-1, 1), (-1, -1)):
        d = np.array([sx, 0, sz]) / math.sqrt(2); e = np.array([sx * D, 0, sz * D]); s0 = d * (.185 if sz < 0 else .19); up = np.array([0, 1.0, 0]); m.tube([s0 + [0, -.006, 0], e + [0, .012, 0]], .0125, 'carbon', 12); m.tube([s0 + d * -.03 + [0, -.008, 0], s0 + d * .035 + [0, -.004, 0]], [.026, .020], 'plastic', 14); m.lathe([(-.024, 0), (-.024, .017), (.026, .017), (.029, .013), (.029, 0)], 'grey shell', 18, s0 + d * .05 + [0, -.002, 0], (0, 1, 0)); m.tube([s0 + d * .065 + [0, -.002, 0], s0 + d * .095 + [0, 0, 0]], [.0185, .0145], 'plastic', 14)
        m.lathe([(-.026, 0), (-.026, .016), (-.018, .026), (.018, .034), (.028, .034), (.030, .030), (.030, 0)], 'shell', 28, e + [0, .012, 0], (0, 1, 0)); m.lathe([(.0165, .0345), (.0195, .0350), (.0245, .0350), (.0275, .0345)], 'paint', 28, e + [0, .012, 0], (0, 1, 0)); motor(m, .031, .034, 'chip', e + [0, .042, 0], 12); m.lathe([(0, .012), (.012, .012), (.016, .009), (.017, 0)], 'steel', 14, e + [0, .078, 0], (0, 1, 0))
        m.part({(1, -1): STARBOARD, (-1, -1): PORT}.get((sx, sz), STROBE)); q = e + d * .034 + [0, .008, 0]; m.lathe([(-.004, .010), (.003, .009), (.006, .005), (.007, 0)], 'led', 12, q, d); m.part(0)
        if small: m.tube([s0 + d * .10 + [0, .015, 0], e - d * .035 + [0, .026, 0]], .0022, 'black', 5)
    # landing legs on rubber feet
    m.mirror = True; m.tube([(.115, -.050, -.150), (.175, -.150, -.165), (.205, -.222, -.170)], [.012, .009, .009], 'plastic', 10); m.tube([(.115, -.050, .150), (.175, -.150, .165), (.205, -.222, .170)], [.012, .009, .009], 'plastic', 10); m.tube([(.206, -.226, -.240), (.206, -.229, -.225), (.206, -.229, .225), (.206, -.226, .240)], .0085, 'carbon', 10); [m.tube([(.206, -.229, z - .022), (.206, -.229, z + .022)], .0125, 'rubber', 10) for z in (-.17, .17)]; m.mirror = False
    # camera on a gimbal under the nose, and two eyes that watch for walls
    c = np.array([0, -.100, -.235]); m.lathe([(0, 0), (0, .032), (.010, .032), (.013, .026), (.013, 0)], 'plastic', 20, (0, -.070, -.215), (0, -1, 0)); m.tube([(.034, -.078, -.215), (.040, -.090, -.225), (.038, -.102, -.235)], .008, 'grey shell', 8); m.solid(round_box(c, (.029, .026, .029), .018), c - .04, c + .04, .009, 'grey shell', .5); m.lathe([(.022, .020), (.036, .020), (.038, .017), (.034, .014)], 'plastic', 22, c, (0, -.12, -1)); m.lathe([(.033, .0145), (.036, .008), (.037, 0)], 'dark glass', 18, c, (0, -.12, -1)); front = Patch(shell, lambda uv: (np.stack([uv[:, 0], uv[:, 1], 0 * uv[:, 0] - .8], 1), np.repeat([[0, 0, 1.0]], len(uv), 0)))
    vis = rect(0, .006, .145, .030, .014); m.panel(front, vis, 'dark glass', (.02, .02), 0, .002, .004, .0015)
    if small: m.trim(front, vis, [(-.004, 0), (-.003, .003), (.001, .003), (.002, .001)], 'plastic', gap=(.02, .02)); [m.lathe([(0, .011), (.004, .011), (.005, .009), (.002, .007), (.003, 0)], 'plastic', 16, front([(x, .006)])[0][0] - [0, 0, .001], (0, 0, -1)) for x in (.045, -.045)]
    # the winch and its hook, down to the parcel
    m.solid(round_box((0, -.082, .02), (.060, .024, .075), .014), (-.08, -.115, -.07), (.08, -.05, .11), .014, 'grey shell', .5); m.lathe([(0, .022), (.010, .020), (.012, 0)], 'plastic', 16, (0, -.105, .02), (0, -1, 0)); m.tube([(0, -.11, .02), (0, -.20, .02)], [.013, .011], 'plastic', 14)
    m.slab((0, -.214, .0), (.215, .014, .150), 'plastic', .10); m.mirror = True; [m.tube([(.050, -.095, z * .7 + .01), (.092, -.206, z)], .0065, 'carbon', 8) for z in (-.058, .058)]; [m.block((.098, -.226, z), (.012, .028, .030), 'paint', .003) for z in (-.040, .040)]; m.mirror = False   # the carrier: a plate on struts, with four catches
    if small: m.panel(right, rect(-.215, -.030, .040, .022, .002), 'printed', (.05, .05), 0, 0, 0, .0010, uv=lambda q: np.stack([.02 + ((q[:, 0] + .235) / .040) * .45, .02 + (q[:, 1] + .041) / .022 * .20], 1))
    return m

def delivery_prop(detail=1.0, small=True):
    """Two folding blades on a hub."""
    m = Model(MATERIALS, detail, small); m.lathe([(-.006, 0), (-.006, .016), (.004, .016), (.008, .011), (.008, 0)], 'plastic', 18, (0, 0, 0), (0, 1, 0))
    for s in (1, -1):
        k = len(m.P); blade(m, .248, .020, .034, (20, 15, 7), 'carbon', .006, 18 if small else 8, .05, .1); m.lathe([(-.005, .009), (.006, .009), (.007, 0)], 'steel', 10, (.020, 0, 0), (0, 1, 0))
        for j in range(k, len(m.P)): m.P[j], m.N[j] = m.P[j] * [s, 1, s], m.N[j] * [s, 1, s]
    return m

def parcel(detail=1.0, small=True):
    """A cardboard box, a little bulged, taped shut, with an address label. Its top hangs at -.24, its bottom at -.50."""
    m = Model(MATERIALS, detail, small); w, h, d, y = .150, .130, .128, -.370; f0 = round_box((0, y, 0), (w, h, d), .006)
    f = lambda p: f0(p) - .0045 * np.clip(1 - (p[..., 0] / w) ** 2, 0, 1) * np.clip(1 - (p[..., 2] / d) ** 2, 0, 1) - .003 * np.clip(1 - ((p[..., 1] - y) / h) ** 2, 0, 1); far = .6
    S = {'top': ((0, y + far, 0), (1, 0, 0), (0, 0, -1), w, d), 'bottom': ((0, y - far, 0), (1, 0, 0), (0, 0, 1), w, d), 'left': ((-far, y, 0), (0, 0, 1), (0, 1, 0), d, h), 'right': ((far, y, 0), (0, 0, -1), (0, 1, 0), d, h), 'back': ((0, y, far), (1, 0, 0), (0, 1, 0), w, h), 'front': ((0, y, -far), (-1, 0, 0), (0, 1, 0), w, h)}
    for k, (o, u, v, a, b) in S.items():
        o, u, v = (np.array(q, float) for q in (o, u, v)); n = unit(np.cross(u, v)); sh = Patch(f, lambda uv, o=o, u=u, v=v, n=n: (o + uv[:, :1] * u + uv[:, 1:] * v, np.repeat(-n[None], len(uv), 0))); m.panel(sh, rect(0, 0, 2 * a - .004, 2 * b - .004, .002, 2), 'card box', (.07, .07), 0, .0035, .004)
        if k in ('top', 'bottom'): m.trim(sh, [(-a, 0), (a, 0)], [(-.0012, .0012), (.0012, .0012)], 'black', False); m.panel(sh, rect(0, 0, 2 * a - .003, .050), 'tape', (.05, .05), 0, 0, 0, .0009)
        if k in ('left', 'right'): m.panel(sh, poly([(-.025, b - .055), (-.018, b - .057), (-.010, b - .054), (0, b - .058), (.012, b - .054), (.025, b - .056), (.025, b - .003), (-.025, b - .003)]), 'tape', (.05, .05), 0, 0, 0, .0009)
        if k in ('front', 'back'): m.panel(sh, rect(-.028, -.012, .150, .150), 'printed', (.05, .05), 0, 0, 0, .0010, uv=lambda q: np.stack([.5 + (q[:, 0] + .103) / .150 * .5, .5 + (q[:, 1] + .087) / .150 * .5], 1))
        if k in ('left', 'right'): m.panel(sh, rect(.060, -.075, .070, .070), 'printed', (.05, .05), 0, 0, 0, .0010, uv=lambda q: np.stack([(q[:, 0] - .025) / .070 * .5, .25 + (q[:, 1] + .11) / .070 * .25], 1))
    for x in (-.088, .088):   # two straps round it, that the carrier's catches hold
        q = [(x, y + h + .001, -d + .004), (x, y + h + .001, d - .004), (x, y + h - .004, d + .001), (x, y - h + .004, d + .001), (x, y - h - .001, d - .004), (x, y - h - .001, -d + .004), (x, y - h + .004, -d - .001), (x, y + h - .004, -d - .001)]
        for a, b in zip(q, q[1:] + q[:1]): c = (np.array(a) + b) / 2; s = np.abs(np.array(a) - b) + [.020, .003, .003]; m.block(c, s, 'belt', 0)
    return m
