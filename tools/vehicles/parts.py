"""Parts the vehicles share: what things are made of, wheels, lamps, seats, plates."""
import numpy as np, math
from kit import *

# name: colour, roughness, metal, and how much of: the car's own paint, clear coat, road dirt it takes, light of its own
def mat(colour, rough, metal=0, paint=0, coat=0, dirt=.5, **k): return dict(colour=colour, rough=rough, metal=metal, paint=paint, coat=coat, dirt=dirt, **k)
MATERIALS = {
    'paint': mat(0xffffff, .27, .0, 1, 1, 1), 'inner paint': mat(0xb8b8b8, .55, 0, 1, .2, .8), 'black': mat(0x0b0b0c, .9, dirt=.3), 'under': mat(0x17150f, .95, dirt=1),
    'plastic': mat(0x1b1c1e, .62, dirt=.8), 'rubber': mat(0x101011, .78, dirt=.35), 'tyre': mat(0x1a1a1b, .88, dirt=1), 'tread': mat(0x161616, .95, dirt=1.4),
    'chrome': mat(0xd9dbdc, .10, 1, dirt=.3), 'steel': mat(0x9a9c9e, .38, 1, dirt=.7), 'alloy': mat(0xb4b7ba, .34, 1, dirt=.8), 'cast': mat(0x4c4842, .7, .8, dirt=.8), 'white steel': mat(0xd8d6cf, .4, 0, 0, .5, 1),
    'led': mat(0xf4f6ff, .3, dirt=0), 'far lamp': mat(0xb9bdc0, .25, .3, dirt=.1), 'reflector': mat(0xeceae2, .22, .55, dirt=0), 'bowl': mat(0xa4a8ab, .13, 1, dirt=0), 'lens': mat(0xe9eef0, .05, 0, dirt=.15), 'bulb': mat(0xfff3d6, .2, dirt=0), 'amber': mat(0xa94a08, .14, 0, 0, 1, .2), 'red': mat(0x6e0705, .14, 0, 0, 1, .2), 'white lens': mat(0xdedcd6, .16, 0, 0, 1, .2),
    'headliner': mat(0x8f897c, .95, dirt=0), 'card': mat(0x4a4238, .85, dirt=0), 'dash': mat(0x232120, .7, dirt=0), 'seat': mat(0x5c4f41, .92, dirt=0, cloth=1), 'carpet': mat(0x2a2622, 1, dirt=0), 'belt': mat(0x141414, .8, dirt=0),
    'plate': mat(0xffffff, .38, dirt=.35, picture=1), 'printed': mat(0xffffff, .55, dirt=.2, picture=2), 'brass': mat(0xb58a3c, .3, 1, dirt=.1), 'wood': mat(0x94795a, .8, dirt=.4), 'blue': mat(0x1f4f86, .55, dirt=.6), 'canvas': mat(0x5d6148, .95, dirt=.6, cloth=1),
    'carbon': mat(0x1d1f22, .34, .1, dirt=.15, picture=3), 'copper': mat(0xb0602c, .35, .9, dirt=0), 'board': mat(0x14281f, .5, dirt=0), 'chip': mat(0x0c0c0e, .4, dirt=0), 'gold': mat(0xd2a24a, .3, 1, dirt=0),
    'tint': mat(0xffffff, .5, 0, 1, 0, .1), 'anodised': mat(0xffffff, .28, .85, 1, 0, .1), 'red wire': mat(0xb81410, .5, dirt=0), 'yellow': mat(0xe0b012, .45, dirt=.1), 'light': mat(0xf4f6ff, .3, dirt=0),
    'shell': mat(0xeceae5, .34, dirt=.35), 'grey shell': mat(0x7d8287, .45, dirt=.3), 'card box': mat(0xb59d80, .88, dirt=.3), 'tape': mat(0xa58f6c, .25, dirt=.1),
    'jacket': mat(0xffffff, .88, 0, 2, 0, .15), 'jeans': mat(0x4a515e, .93, dirt=.3), 'skin': mat(0xb98563, .62, dirt=0), 'hair': mat(0x1c1613, .75, dirt=0), 'shoe': mat(0x26221f, .7, dirt=.6), 'sole': mat(0xcfcabd, .8, dirt=.6), 'glove': mat(0x1d1b1a, .75, dirt=.1), 'helmet': mat(0xffffff, .16, 0, 3, 0, .15), 'leather': mat(0x33241b, .5, dirt=.2),
    'glass': mat(0x0a1010, .03, 0, 0, 0, .5, glass=1), 'dark glass': mat(0x0b0e10, .05, 0, 0, 0, .5),
}

def wheel(m, kind, R, W):
    """A wheel standing at 0, outside towards +x, radius 1 when drawn at scale R. W: tyre width."""
    s = 1 / R; h = W / 2 * s; rim = {'sedan': .635, 'hatchback': .63, 'pickup': .565, 'van': .66}[kind]; a = m.detail
    # the tyre: tread with grooves, round shoulders, a bulging side wall, down to the rim
    side = [(h * .78, 1), (h * .93, .985), (h * 1.02, .945), (h * 1.09, .86), (h * 1.10, .78), (h * 1.03, .70), (h * .96, rim + .02), (h * .90, rim)]
    tread = [(-h * .78, 1), (h * .78, 1)]
    if m.small:
        g = []; 
        for c in (-.42, 0, .42): g += [(h * (c - .09), 1), (h * (c - .07), .975), (h * (c + .07), .975), (h * (c + .09), 1)]
        tread = [tread[0]] + g + [tread[1]]
    m.lathe(tread, 'tread', 56); m.lathe(side, 'tyre', 56); m.lathe([(-x, r) for x, r in side][::-1], 'tyre', 56 if m.small else 24)
    if m.small:
        n, high, long_ = (44, .028, .062) if kind == 'pickup' else (64, .013, .050)   # (coarse for the hills, fine for the road)
        for i in range(n):  # tread blocks cut across the shoulder
            b = 2 * math.pi * i / n
            for k in (1, -1): R3 = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]]); m.block(R3 @ [k * h * .87, .985, 0], (h * .24, high, long_), 'tyre', 0, R3, ('+x', '+y', '-x', '+z', '-z'))
        for r_ in (.80, .885): m.lathe([(h * (1.10 if r_ < .85 else 1.075) - .004, r_ + .008), (h * (1.10 if r_ < .85 else 1.075) + .006, r_), (h * (1.10 if r_ < .85 else 1.075) - .004, r_ - .008)], 'tyre', 56)
    metal = {'sedan': 'steel', 'hatchback': 'alloy', 'pickup': 'white steel', 'van': 'steel'}[kind]
    lip = [(h * .84, rim + .012), (h * .93, rim + .02), (h * .97, rim), (h * .93, rim - .03), (h * .55, rim - .05), (h * .50, rim - .075)]
    m.lathe(lip, metal, 48)
    if m.detail > .6: m.lathe([(h * .5, rim - .075), (-h * .9, rim - .06)], 'under', 32); m.lathe([(h * .02, 0), (h * .02, rim * .84), (-h * .05, rim * .84)], 'cast', 40); m.lathe([(h * .16, 0), (h * .16, rim * .42), (h * .02, rim * .42)], 'cast', 24)
    m.lathe([(-h * .3, 0), (-h * .3, rim - .07), (-h * .95, rim)], 'under', 24)   # the back, seen from under the car
    # the disc of the wheel, drawn flat and pressed into shape
    def form(profile): p = curve(profile); return lambda q: (q[..., 0] - p(np.hypot(q[..., 1], q[..., 2]))) * .8
    def sheet(f): return Patch(f, lambda uv: (np.stack([0 * uv[:, 0] + h * 2.2, uv[:, 1], -uv[:, 0]], 1), np.repeat([[-1.0, 0, 0]], len(uv), 0)))
    ro = rim - .05; g = (.10, .10); bolts = 5
    if kind == 'sedan':   # pressed steel with a chrome hub cap
        q = sheet(form([(0, h * .78), (.30, h * .78), (.36, h * .70), (.47, h * .60), (ro, h * .62)])); hole = unary_union([disc(.475 * math.cos(b), .475 * math.sin(b), .036, 12) for b in np.linspace(0, 2 * math.pi, 14)[:-1]])
        m.panel(q, disc(0, 0, ro + .02, 48).difference(hole if m.detail > .5 else Point(9, 9).buffer(.01)), metal, g, 0, .008, .05)
        m.lathe([(h * .66, .385), (h * .80, .375), (h * .86, .34), (h * .92, .20), (h * .93, .12), (h * 1.0, .115), (h * 1.01, 0)], 'chrome', 40)
    elif kind == 'hatchback':   # a wheel trim with slots
        q = sheet(form([(0, h * .88), (.16, h * .90), (.32, h * .82), (ro, h * .78)])); slots = []
        for i in range(8):
            b = 2 * math.pi * i / 8; w = affinity.rotate(poly([(-.045, .33), (.045, .33), (.092, .53), (-.092, .53)], .02), math.degrees(b), origin=(0, 0)); slots.append(w)
        m.panel(q, disc(0, 0, ro + .035, 48).difference(unary_union(slots)), metal, g, 0, .012, .10); m.lathe([(h * .86, .125), (h * .98, .115), (h * 1.0, .09), (h * 1.0, 0)], 'plastic', 28)
    elif kind == 'pickup':   # white steel, round holes, an open hub
        q = sheet(form([(0, h * .55), (.17, h * .55), (.22, h * .42), (.34, h * .20), (.44, h * .36), (ro, h * .5)])); hole = unary_union([disc(.415 * math.cos(b), .415 * math.sin(b), .062, 16) for b in np.linspace(0, 2 * math.pi, 9)[:-1]])
        m.panel(q, disc(0, 0, ro + .02, 48).difference(hole if m.detail > .5 else Point(9, 9).buffer(.01)), metal, g, 0, .014, .06); m.lathe([(h * .5, .135), (h * 1.02, .125), (h * 1.12, .105), (h * 1.12, .06), (h * 1.2, .055), (h * 1.2, 0)], 'cast', 24); bolts = 6
    else:   # plain steel with a small cap
        q = sheet(form([(0, h * .60), (.20, h * .60), (.27, h * .74), (.40, h * .70), (.50, h * .50), (ro, h * .55)])); hole = unary_union([affinity.rotate(disc(0, .49, .05, 14, .7), 30 * i, origin=(0, 0)) for i in range(12)])
        m.panel(q, disc(0, 0, ro + .02, 48).difference(hole if m.detail > .5 else Point(9, 9).buffer(.01)), metal, g, 0, .012, .05); m.lathe([(h * .60, .15), (h * .84, .142), (h * .90, .11), (h * .90, 0)], 'plastic', 24)
    if m.small and kind in ('pickup', 'van', 'hatchback'):
        rb, x0 = {'pickup': (.20, .5), 'van': (.225, .62), 'hatchback': (.19, .86)}[kind]
        for i in range(bolts): b = 2 * math.pi * (i + .5) / bolts; m.lathe([(h * x0, .028), (h * x0 + .05, .026), (h * x0 + .058, .018), (h * x0 + .058, 0)], 'steel', 6, (0, rb * math.cos(b), rb * math.sin(b)))
    if m.small: m.tube([(h * .80, rim - .045, .0), (h * 1.05, rim - .075, 0)], .011, 'rubber', 6)   # the valve

def round_box(c, h, r, turn=0.0):
    """A soft box: half sizes h, rounding r, leaning back by `turn` (about the x axis)."""
    c, h = np.array(c, float), np.array(h, float) - r; co, si = math.cos(turn), math.sin(turn)
    def f(p): q = p - c; y, z = q[..., 1] * co - q[..., 2] * si, q[..., 1] * si + q[..., 2] * co; d = np.abs(np.stack([q[..., 0], y, z], -1)) - h; return np.linalg.norm(np.maximum(d, 0), axis=-1) + np.minimum(d.max(-1), 0) - r
    return f
def union(*fs, r=.02):
    def f(p):
        v = fs[0](p)
        for g in fs[1:]: v = rmin(v, g(p), r)
        return v
    return f

def seat(m, x, y, z, wide=.25, bench=False):
    """A front seat (or half a bench): cushion, back, head rest. y: the cushion's top, z: its front edge."""
    back = round_box((x, y + .27, z - .52), (wide, .31, .065), .05, .22)
    f = union(round_box((x, y - .05, z - .24), (wide, .085, .26), .055), back, r=.03)
    ribs = lambda p: f(p) - .006 * np.cos((p[..., 0] - x) * 2 * math.pi / .085) * smooth(wide * .8, wide * .55, np.abs(p[..., 0] - x))
    m.solid(ribs if m.small else f, (x - wide - .03, y - .2, z - .8), (x + wide + .03, y + .64, z + .06), .03, 'seat', .22)
    if not bench:
        m.solid(round_box((x, y + .68, z - .60), (.125, .075, .05), .04, .15), (x - .16, y + .57, z - .72), (x + .16, y + .79, z - .50), .024, 'seat', .3)
        if m.small: [m.tube([(x + k * .05, y + .5, z - .60), (x + k * .05, y + .64, z - .605)], .006, 'chrome', 6) for k in (1, -1)]

def steering(m, x, y, z, r=.19, tilt=.55):
    c = np.array([x, y, z]); n = np.array([0, math.sin(tilt), -math.cos(tilt)]); u = np.array([1.0, 0, 0]); v = np.cross(n, u); a = np.linspace(0, 2 * math.pi, 28, endpoint=False)
    m.tube(c + r * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v), .0125, 'dash', 8, True, up=n)
    for b in (.35, math.pi - .35, 1.5 * math.pi): d = math.cos(b) * u - math.sin(b) * v * (1 if b > 4 else -1); m.tube([c - n * .03, c - n * .02 + d * r * .5, c + d * r], [.022, .016, .011], 'dash', 6)
    m.lathe([(-.03, .06), (.015, .055), (.022, .03), (.022, 0)], 'dash', 16, c, n); m.tube([c, c - n * .32], .024, 'dash', 8)
