"""The scooter and its rider, and the people who drive the cars. z is forward."""
import numpy as np, math
from kit import *
from parts import *
from cars import bar

def limb(points, radii, r=.03):
    """A smooth body through points, each with its own thickness."""
    A, R = np.array(points, float), list(radii)
    def f(p):
        v = None
        for i in range(len(A) - 1):
            a, b = A[i], A[i + 1]; d = b - a; t = np.clip(((p - a) @ d) / (d @ d), 0, 1); w = np.linalg.norm(p - a - t[..., None] * d, axis=-1) - (R[i] + (R[i + 1] - R[i]) * t); v = w if v is None else rmin(v, w, r)
        return v
    return f
def ball(c, r): c, r = np.array(c, float), np.array(r, float); return lambda p: (np.linalg.norm((p - c) / r, axis=-1) - 1) * r.min()
def both_x(f): return lambda p: f(np.concatenate([np.abs(p[..., :1]), p[..., 1:]], -1))
def folds(p, at, axis, size=.0045, every=.045, reach=.13):
    """Creases in cloth round a joint."""
    d = p - np.array(at, float); a = unit(axis); s = d @ a; w = np.linalg.norm(d, axis=-1); return -size * np.exp(-(w / reach) ** 2) * (np.sin(s * 2 * math.pi / every + 2.2 * np.sin(d[..., 0] * 23 + d[..., 1] * 11)) - .4)

def person(m, hip, neck, head, shoulder, elbow, hand, knee, ankle, helmet=True, step=.021, keep=.30, sit=.0):
    """Somebody sitting. Points for the right side; the left is its mirror image."""
    hip, neck, head, shoulder, elbow, hand, knee, ankle = (np.array(v, float) for v in (hip, neck, head, shoulder, elbow, hand, knee, ankle)); up = unit(neck - hip); fwd = unit(np.cross([1, 0, 0], up)) * (1 if np.cross([1, 0, 0], up)[2] > 0 else -1)
    lo, hi = lambda *q: np.min(q, 0) - .16, lambda *q: np.max(q, 0) + .16; M = lambda v: v * [-1, 1, 1]
    # jacket: chest, belly, shoulders, sleeves, a collar and a hem
    chest = hip + (neck - hip) * .66; waist = hip + (neck - hip) * .22; back_ = lambda c, w, d: (lambda p: (np.sqrt(((p @ np.array([1, 0, 0]) - c[0]) / w) ** 2 + (((p - c) @ fwd) / d) ** 2 + (((p - c) @ up) / .20) ** 2) - 1) * d)
    torso = union(back_(chest, .185, .125), back_(waist, .165, .108), back_(chest * .6 + waist * .4, .165, .125), r=.06); yoke = limb([M(shoulder) * .80 + [0, .002, 0], neck - up * .040, shoulder * .80 + [0, .002, 0]], [.064, .076, .064], .06)
    arm = both_x(limb([shoulder * [.93, 1, 1] - up * .028, elbow, hand - unit(hand - elbow) * .055], [.060, .054, .041], .02)); hem = lambda p: np.abs((p - hip) @ up - .02) - .035
    def jacket(p):
        q = np.concatenate([np.abs(p[..., :1]), p[..., 1:]], -1); v = rmin(rmin(torso(p), yoke(p), .06), arm(p), .055); v = v + folds(q, elbow, hand - shoulder, .0085, .040, .11) + folds(q, (shoulder + elbow) / 2, elbow - shoulder + [0, .1, .1], .005, .052, .10) + folds(q, waist + [.10, 0, 0], up, .006, .05, .16) + folds(q, shoulder + [-.04, -.10, .03], up + [.6, 0, 0], .004, .05, .10)
        zipd = np.abs(p[..., 0]) + 9 * ((p - chest) @ fwd < 0); return v + .004 * np.exp(-(zipd / .006) ** 2)
    m.solid(lambda p: np.maximum(jacket(p), -((p - hip) @ up) - .075), lo(hip - [.2, 0, 0], neck, elbow, M(elbow), hand, M(hand)), hi(hip + [.2, 0, 0], neck, elbow, M(elbow), hand, M(hand)), step, 'jacket', keep)
    m.solid(lambda p: np.maximum(np.abs(np.linalg.norm((p - neck) - ((p - neck) @ up)[..., None] * up - fwd * .006, axis=-1) - .064) - .008, np.abs((p - neck) @ up - .020) - .040 - .010 * ((p - neck) @ fwd < 0)) - .003, neck - .12, neck + .12, step * .42, 'jacket', keep)
    if m.small:
        front = Patch(jacket, lambda uv: (hip + uv[:, :1] * [1, 0, 0] + uv[:, 1:] * up + fwd * .5, np.repeat(-fwd[None], len(uv), 0))); L = np.linalg.norm(neck - hip); m.trim(front, [(0, .06), (0, L - .05)], [(-.007, -.002), (-.005, .0065), (.005, .0065), (.007, -.002)], 'plastic' if helmet else 'jacket', False, (.03, .03)); m.trim(front, [(0, .06), (0, L - .05)], [(-.0018, .0072), (.0018, .0072)], 'steel' if helmet else 'jacket', False, (.03, .03))
        for s_ in (1, -1): m.trim(front, [(s_ * .125, .10), (s_ * .085, .19)], [(-.004, 0), (-.002, .003), (.002, .003), (.004, 0)], 'jacket', False, (.03, .03)); m.trim(front, [(s_ * .06, L - .15), (s_ * .125, L - .145)], [(-.004, 0), (-.002, .003), (.002, .003), (.004, 0)], 'jacket', False, (.03, .03))
    for s_ in (1, -1): d_ = unit(hand - elbow); w_ = (hand - d_ * .060) * [s_, 1, 1]; m.lathe([(-.020, .036), (-.020, .044), (.016, .043), (.016, .034)], 'jacket', 14, w_, d_ * [s_, 1, 1])
    m.solid(limb([neck - up * .02, head - [0, .05, .01]], [.050, .052]), neck - .1, head + .08, step, 'skin', keep)
    # trousers
    hp = hip + [.085, -.02, 0]; seat_ = ball(hip + [0, -.02, -.01], (.185, .125, .145)); leg = both_x(limb([hp, knee, ankle + unit(knee - ankle) * .035], [.092, .066, .056], .03))
    def jeans(p): q = np.concatenate([np.abs(p[..., :1]), p[..., 1:]], -1); return rmin(seat_(p), leg(p), .04) + folds(q, knee, ankle - hip, .006, .045, .13) + folds(q, hp + [0, .02, .08], knee - hp, .006, .04, .10) + folds(q, ankle + [0, .05, 0], [0, 1, 0], .005, .028, .08)
    m.solid(jeans, lo(hip - [.2, 0, 0], M(knee), M(ankle)), hi(hip + [.2, 0, 0], knee, ankle), step, 'jeans', keep)
    # shoes and hands
    toe = np.array([.02, 0, 1.0]); a = ankle; shoe = both_x(rmin_of(ball(a + [0, -.035, .0], (.043, .058, .062)), ball(a + [.012, -.052, .115], (.046, .038, .075)), .04)); m.solid(lambda p: np.maximum(shoe(p), (a[1] - .078) - p[..., 1]), lo(M(a)), hi(a + [0, 0, .1]), step * .8, 'shoe', keep)
    m.solid(both_x(round_box(a + [.007, -.086, .055], (.046, .011, .125), .010)), lo(M(a)), hi(a + [0, 0, .1]), step * .7, 'sole', keep * .7)
    d = unit(hand - elbow); fist = both_x(rmin_of(ball(hand - d * .012, (.039, .034, .042) if helmet else (.033, .036, .038)), limb([hand - d * .06, hand - d * .01], [.031, .034]), .02)); grip = np.array([1.0, 0, -.2]) if helmet else unit(np.array([.45, 1.0, -.25])); knuckle = lambda p: fist(p) + .0035 * np.cos(((np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1) - hand) @ unit(grip)) * 2 * math.pi / .021) * smooth(.045, .035, np.linalg.norm(np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1) - hand, axis=-1)); m.solid(knuckle if m.small else fist, lo(M(hand)), hi(hand), step * (.42 if m.small else .7), 'glove' if helmet else 'skin', keep)
    if helmet: helmet_(m, head)
    else: face(m, head, step)

def rmin_of(f, g, r): return lambda p: rmin(f(p), g(p), r)

def helmet_(m, c):
    """An open-chin road helmet: a glossy shell, a dark visor, rubber edges and a vent."""
    c = np.array(c, float); shell = rmin_of(ball(c + [0, .010, -.012], (.116, .126, .138)), ball(c + [0, -.070, .052], (.082, .056, .092)), .06); eye = lambda uv: None
    front = Patch(shell, lambda uv: (c + np.stack([np.sin(uv[:, 0] / .14) * .4, uv[:, 1], np.cos(uv[:, 0] / .14) * .4], 1), -np.stack([np.sin(uv[:, 0] / .14), 0 * uv[:, 0], np.cos(uv[:, 0] / .14)], 1)))
    slot = poly([(-.185, .052), (-.155, -.022), (-.09, -.040), (.09, -.040), (.155, -.022), (.185, .052), (.09, .066), (-.09, .066)], .02)
    m.solid(shell, c - .2, c + .2, .024, 'helmet', .55); m.panel(front, slot, 'dark glass', (.03, .03), 0, .002, .004, .0035); 
    top = Patch(shell, lambda uv: (c + np.stack([uv[:, 0], np.cos(uv[:, 1] / .13) * .4, np.sin(uv[:, 1] / .13) * .4], 1), -np.stack([0 * uv[:, 0], np.cos(uv[:, 1] / .13), np.sin(uv[:, 1] / .13)], 1))); [m.panel(top, rect(x, -.06, w, .27, .002), 'jacket', (.03, .03), 0, 0, 0, .0036) for x, w in ((.0, .030), (.026, .006), (-.026, .006))]
    if m.small: m.trim(front, slot, [(-.007, .001), (-.004, .0055), (.001, .005), (.002, .003)], 'rubber', gap=(.03, .03)); [m.lathe([(0, .013), (.006, .013), (.008, .009), (.008, 0)], 'plastic', 14, c + [s * .115, .012, .0], (s, 0, 0)) for s in (1, -1)]; m.panel(front, rect(0, .100, .05, .016, .007), 'plastic', (.03, .03), 0, .001, .003, .0025); m.panel(front, rect(0, -.085, .07, .014, .006), 'plastic', (.03, .03), 0, .001, .003, .0025)

def face(m, c, step):
    """A head: jaw, nose, ears, short hair."""
    c = np.array(c, float); skull = rmin_of(ball(c + [0, .015, -.012], (.074, .100, .094)), ball(c + [0, -.052, .030], (.054, .056, .058)), .05); nose = limb([c + [0, .012, .083], c + [0, -.022, .100]], [.009, .014]); brow = ball(c + [0, .030, .070], (.052, .012, .018))
    f = lambda p: rmin(rmin(rmin(skull(p), nose(p), .018), brow(p), .015), both_x(ball(c + [.075, -.002, -.008], (.012, .031, .020)))(p), .008) + .010 * np.exp(-((np.abs(p[..., 0]) - .031) / .014) ** 2 - ((p[..., 1] - c[1] - .010) / .012) ** 2) * (p[..., 2] > c[2])
    m.solid(f, c - .15, c + .15, min(step, .010), 'skin', .5)
    if m.small:   # eyes, brows and a mouth
        look = Patch(f, lambda uv: (c + np.stack([np.sin(uv[:, 0] / .09) * .3, uv[:, 1], np.cos(uv[:, 0] / .09) * .3], 1), -np.stack([np.sin(uv[:, 0] / .09), 0 * uv[:, 0], np.cos(uv[:, 0] / .09)], 1)))
        for k in (1, -1): m.panel(look, disc(k * .031, .008, .0125, 14, .42), 'shell', (.01, .01), 0, 0, 0, .0012); m.panel(look, disc(k * .030, .008, .0052, 10), 'chip', (.01, .01), 0, 0, 0, .0020); m.trim(look, [(k * .014, .024), (k * .032, .029), (k * .052, .023)], [(-.0032, -.001), (-.002, .003), (.002, .003), (.0032, -.001)], 'hair', False, (.02, .02)); m.trim(look, [(k * .017, .0125), (k * .031, .0145), (k * .045, .0115)], [(-.0010, .001), (.0010, .0024)], 'hair', False, (.02, .02))
        m.trim(look, [(-.021, -.050), (0, -.048), (.021, -.050)], [(-.0014, .0008), (.0014, .0008)], 'leather', False, (.02, .02))
        hair = lambda p: np.maximum(ball(c + [0, .026, -.020], (.081, .102, .099))(p), np.maximum(-(p[..., 1] - c[1]) - .035 + .0 * p[..., 0], (p[..., 2] - c[2]) * .9 - (p[..., 1] - c[1]) * .75 - .012)); m.solid(hair, c - .15, c + .15, step * .7, 'hair', .4)

# ---------------------------------------------------------------- the scooter
R, FRONT, BACK = .215, .62, -.60
def scooter_wheel(detail=1.0, small=True):
    m = Model(MATERIALS, detail, small); s = 1 / R; h = .043 * s
    m.lathe([(-h * .55, .60), (-h * .95, .68), (-h * 1.05, .80), (-h * .85, .92), (-h * .4, .985), (0, 1), (h * .4, .985), (h * .85, .92), (h * 1.05, .80), (h * .95, .68), (h * .55, .60)], 'tyre', 40)
    if small: 
        for i in range(46):
            b = 2 * math.pi * i / 46
            for k in (1, -1): R3 = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]]); m.block(R3 @ [k * h * .58, .953, 0], (h * .5, .012, .070), 'tyre', 0, R3, ('+x', '-x', '+y', '+z', '-z'))
    for k in (1, -1): m.lathe([(k * h * .55, .60), (k * h * .62, .615), (k * h * .66, .59), (k * h * .5, .55), (k * h * .35, .40), (k * h * .55, .28), (k * h * .6, .20), (k * h * 1.1, .19), (k * h * 1.2, .14), (k * h * 1.2, 0)][::k], 'white steel', 32)
    if small: [m.lathe([(k * h * .5, .024), (k * h * .72, .022), (k * h * .74, 0)][::k], 'steel', 6, (0, .30 * math.cos(b), .30 * math.sin(b)), (1, 0, 0)) for b in np.linspace(0, 2 * math.pi, 6)[:-1] for k in (1, -1)]; [m.lathe([(-h * .8, .075), (h * .8, .075)], 'black', 12, (0, .455 * math.cos(b), .455 * math.sin(b)), (1, 0, 0)) for b in np.linspace(.3, 2 * math.pi + .3, 8)[:-1]]
    return m

def scooter(detail=1.0, small=True, rider=True):
    m = Model(MATERIALS, detail, small); keep = .38 if small else .10; st = .024 if small else .04
    # the back: a tunnel under the seat and two round cowls
    cowl = both_x(lambda p: rmin(ball((.135, .50, -.50), (.092, .185, .335))(p), ball((.10, .55, -.32), (.09, .16, .20))(p), .06)); tunnel = round_box((0, .56, -.42), (.125, .185, .335), .06); tail = ball((0, .60, -.68), (.13, .13, .17))
    body = lambda p: rmin(rmin(tunnel(p), cowl(p), .035), tail(p), .06); hole = lambda p: np.maximum(np.hypot(p[..., 1] - R, p[..., 2] - BACK) - .262, np.abs(p[..., 0]) - .075)
    m.solid(lambda p: rmax(body(p), -hole(p), .008), (-.30, .28, -.90), (.30, .80, -.02), st, 'paint', keep)
    if small:
        flank = Patch(body, lambda uv: (np.stack([0 * uv[:, 0] + .6, uv[:, 1], uv[:, 0]], 1), np.repeat([[-1.0, 0, 0]], len(uv), 0))); m.mirror = True
        seam = poly([(-.82, .50), (-.70, .655), (-.45, .69), (-.20, .62), (-.17, .47), (-.28, .355), (-.55, .33), (-.76, .37)], .5, 6); m.trim(flank, seam, [(-.0022, .0006), (.0022, .0006)], 'black', gap=(.018, .018)); m.trim(flank, seam.buffer(-.028), [(-.004, 0), (-.002, .005), (.002, .005), (.004, 0)], 'chrome', gap=(.02, .02)); [bar(m, flank, (-.42 + .035 * i, .545), (-.40 + .035 * i, .455), .010, .0045, 'black') for i in range(5)]; m.mirror = False
    # floor, legshield, mudguard, the neck and the headset
    m.slab((0, .325, .085), (.31, .035, .43), 'paint', .12); 
    if small: [m.block((x, .347, .10), (.022, .010, .42), 'rubber', .003) for x in (-.12, -.075, -.03, .03, .075, .12)]
    lean = curve([(.28, .315), (.34, .365), (.55, .405), (.80, .395), (.93, .375)]); shield = lambda p: (p[..., 2] - (lean(p[..., 1]) - 1.7 * p[..., 0] ** 2 - 14 * np.maximum(np.abs(p[..., 0]) - .15, 0) ** 2 + .045 * np.exp(-(p[..., 0] / .062) ** 2))) * .8
    out = poly([(-.15, .30), (.15, .30), (.215, .42), (.232, .62), (.20, .82), (.12, .925), (-.12, .925), (-.20, .82), (-.232, .62), (-.215, .42)], .4, 6)
    for sgn, mt in ((1, 'paint'), (-1, 'paint')):
        f = lambda p, k=sgn: k * shield(p) - .007; sh = Patch(f, lambda uv, k=sgn: (np.stack([uv[:, 0], uv[:, 1], 0 * uv[:, 0] + (.9 if k > 0 else -.3)], 1), np.repeat([[0, 0, -1.0 * k]], len(uv), 0))); m.panel(sh, out, mt, (.03, .055), 0, 0, 0)
        if sgn > 0: front_ = sh
    m.trim(front_, out, [(-.006, -.016), (-.009, -.007), (-.006, .003), (.001, .004), (.004, 0)], 'chrome', gap=(.022, .022))
    neck = limb([(0, .40, .545), (0, .60, .455), (0, .93, .380)], [.036, .050, .046]); m.solid(neck, (-.12, .28, .28), (.12, .98, .66), st, 'paint', keep)
    if small: m.panel(front_, poly([(-.030, .50), (.030, .50), (.018, .80), (-.018, .80)], .012), 'black', (.05, .05), 0, .002, .006, .008); [m.trim(front_, [(-.026 + .003 * i, .53 + .035 * i), (.026 - .003 * i, .53 + .035 * i)], [(-.004, .008), (-.003, .014), (.003, .014), (.004, .008)], 'chrome', False) for i in range(7)]
    guard = [(-.070, .185), (-.071, .215), (-.066, .240), (-.050, .258), (0, .268), (.050, .258), (.066, .240), (.071, .215), (.070, .185)]; m.lathe(guard, 'paint', 64, (0, R, FRONT), (1, 0, 0), start=1.20, sweep=3.0); m.lathe([(x * .96, r_ - .004) for x, r_ in guard][::-1], 'under', 64, (0, R, FRONT), (1, 0, 0), start=1.20, sweep=3.0)
    # one arm down the left side to the hub, as these scooters have, with its spring
    m.tube([(.0, .60, .462), (.012, .52, .500), (.070, .455, .530), (.090, .40, .545), (.092, .30, .555), (.088, R + .005, .575), (.080, R, FRONT)], [.030, .028, .026, .024, .022, .022, .024], 'steel', 12); m.lathe([(-.030, .062), (.012, .058), (.020, .046), (.024, .020), (.024, 0)], 'cast', 28, (.050, R, FRONT)); m.lathe([(0, .013), (.012, .013), (.014, .008), (.014, 0)], 'steel', 6, (.074, R, FRONT))
    if small: q = np.linspace(0, 1, 60); c0, c1 = np.array([.106, .385, .585]), np.array([.096, R + .03, FRONT + .015]); ax = unit(c1 - c0); e1 = unit(np.cross(ax, [0, 0, 1])); e2 = np.cross(ax, e1); m.tube([c0 + (c1 - c0) * t + .017 * (math.cos(t * 44) * e1 + math.sin(t * 44) * e2) for t in q], .0036, 'black', 5); m.tube([c0, c1], .008, 'steel', 8); m.tube([c0 + [0, .012, .004], (.090, .392, .546)], [.013, .013], 'steel', 8); m.lathe([(-.008, 0), (-.008, .021), (.008, .021), (.010, 0)], 'steel', 14, c0, ax); m.lathe([(-.008, 0), (-.008, .021), (.008, .021), (.010, 0)], 'steel', 14, c1, ax)
    hs = rmin_of(ball((0, 1.00, .385), (.095, .070, .100)), limb([(-.24, 1.005, .35), (-.08, 1.0, .375), (.08, 1.0, .375), (.24, 1.005, .35)], [.024, .034, .034, .024], .01), .04)
    cup = lambda p: rmax(np.hypot(p[..., 0], p[..., 1] - 1.0) - .0635, .415 - p[..., 2], .004); cuff = lambda p: rmax(np.hypot(p[..., 0], p[..., 1] - 1.0) - .069, np.abs(p[..., 2] - .425) - .035, .008)
    m.solid(lambda p: rmax(rmin(hs(p), cuff(p), .02), -cup(p), .002), (-.28, .90, .24), (.28, 1.09, .50), st * .5, 'paint', keep * .8)
    L_ = lambda pr, mt, n=36: m.lathe(pr, mt, n, (0, 1.0, .455), (0, 0, 1)); m.part(2); L_([(.004, .060), (-.012, .054), (-.028, .036), (-.036, .016), (-.037, 0)], 'bowl'); L_([(-.036, .009), (-.020, .009), (-.016, .006), (-.016, 0)], 'chrome', 14); L_([(.004, .060), (.011, .050), (.016, .034), (.019, .016), (.0195, 0)], 'lens'); m.part(0); L_([(-.016, .0735), (.003, .0755), (.011, .071), (.011, .062), (.002, .0585)], 'chrome')
    if small: top = Patch(hs, lambda uv: (np.stack([uv[:, 0], 0 * uv[:, 0] + 1.4, uv[:, 1]], 1), np.repeat([[0, -1.0, 0]], len(uv), 0))); m.panel(top, disc(0, .345, .036, 24), 'white lens', (.03, .03), 0, .001, .004, .004); m.trim(top, disc(0, .345, .036, 24), [(-.005, 0), (-.004, .007), (.002, .006)], 'chrome', gap=(.03, .03)); m.trim(top, [(0, .345), (.018, .365)], [(-.0015, .0052), (.0015, .0052)], 'red', False)
    m.mirror = True; m.tube([(.235, 1.005, .35), (.345, 1.005, .325)], .0165, 'rubber', 10); m.lathe([(0, .021), (.008, .021), (.01, .012), (.01, 0)], 'rubber', 12, (.345, 1.005, .325), (1, 0, -.22))
    if small:
        m.tube([(.20, 1.0, .385), (.25, .995, .400), (.335, .985, .385)], [.006, .005, .006], 'chrome', 6); m.tube([(.17, 1.02, .355), (.20, 1.12, .36), (.255, 1.19, .345)], .005, 'chrome', 6); mirror = ball((.265, 1.205, .345), (.052, .036, .014)); m.solid(mirror, (.19, 1.15, .31), (.34, 1.26, .38), .012, 'chrome', .6); g = Patch(lambda p: .333 - p[..., 2], lambda uv: (np.stack([uv[:, 0], uv[:, 1], 0 * uv[:, 0] + .1], 1), np.repeat([[0, 0, 1.0]], len(uv), 0))); m.panel(g, disc(.265, 1.205, .040, 20, .68), 'reflector', (.2, .2), 0, 0, 0)
    m.part(2); m.solid(ball((.205, .70, .392 - .045), (.026, .022, .030)), (.17, .67, .30), (.24, .73, .40), .012, 'amber', .5); m.solid(ball((.105, .62, -.80), (.024, .024, .030)), (.07, .58, -.85), (.14, .66, -.75), .012, 'amber', .5); m.part(0); m.mirror = False
    # seat, rack, tail lamp, plate, exhaust, engine, stand
    pad = lambda p: rmin(round_box((0, .775, -.18), (.128, .042, .18), .036)(p), round_box((0, .795, -.50), (.118, .044, .19), .036)(p), .02) + .0; m.solid(lambda p: pad(p) - .0035 * np.cos(p[..., 2] * 2 * math.pi / .055) * smooth(.12, .07, np.abs(p[..., 0])), (-.16, .71, -.72), (.16, .86, .03), st * .8, 'leather', keep)
    if small:
        m.tube([(-.115, .755, .0), (-.12, .75, -.35), (-.10, .752, -.70), (0, .752, -.715), (.10, .752, -.70), (.12, .75, -.35), (.115, .755, 0)], .005, 'chrome', 6); m.mirror = True; m.tube([(.085, .73, -.66), (.09, .80, -.72), (.09, .80, -.88), (.0, .80, -.89)], .008, 'chrome', 6); m.mirror = False; [m.tube([(-.09, .803, z), (.09, .803, z)], .006, 'chrome', 6) for z in (-.76, -.82)]
        m.tube([(-.10, .235, -.14), (-.135, .215, -.20), (-.145, .205, -.46), (-.165, .200, -.50)], [.012, .010, .010, .009], 'steel', 6)   # the stand, folded back
        m.solid(round_box((-.02, .27, -.36), (.10, .075, .16), .035), (-.16, .15, -.56), (.12, .38, -.16), .024, 'cast', .5)
    m.solid(both_or(limb([(.135, .215, -.38), (.140, .225, -.66)], [.045, .042])), (.05, .14, -.46), (.22, .30, -.74), st, 'steel', keep); m.tube([(.06, .22, -.20), (.12, .19, -.32), (.135, .215, -.40)], .016, 'cast', 8); m.tube([(.140, .225, -.69), (.140, .222, -.745)], .013, 'cast', 8); m.tube([(-.085, R, BACK), (-.095, .33, -.42), (-.08, .36, -.28)], [.03, .036, .04], 'cast', 8)
    m.part(9); m.solid(ball((0, .635, -.845), (.052, .032, .026)), (-.08, .59, -.89), (.08, .68, -.81), .014, 'red', .5); m.part(3); t = -.32; turn = np.array([[1, 0, 0], [0, math.cos(t), -math.sin(t)], [0, math.sin(t), math.cos(t)]]); m.block((0, .50, -.865), (.20, .115, .003), 'plate', 0, turn, uv={'-z': (1, 0, .0, 1)}); m.part(0); m.block((0, .56, -.835), (.05, .09, .03), 'plastic', .006)
    if rider: person(m, (0, .895, -.28), (0, 1.365, -.175), (0, 1.532, -.112), (.185, 1.315, -.185), (.285, 1.085, .055), (.292, 1.02, .325), (.165, .800, .185), (.115, .445, .075), True, .022 if small else .04, .26 if small else .10)
    return m
def both_or(f): return f

SEATS = {'sedan': (.37, .57, -.04, .54), 'hatchback': (.35, .58, -.14, .42), 'pickup': (.38, .73, .20, .78), 'van': (.42, .69, 1.04, 1.52)}   # x, cushion's top, its front edge, the dashboard
def driver(kind, detail=1.0, small=True):
    """Somebody at the wheel of a car, in the car's own frame."""
    x, y, z, dash = SEATS[kind]; m = Model(MATERIALS, detail, small); h = np.array([0, y + .075, z - .36]); wheel = np.array([0, y + (.30 if kind != 'van' else .315), dash - .30])
    roof = .0; neck = h + [0, .43, -.095]; person(m, h, neck, neck + [0, .150, .040], neck + [.18, -.05, -.005], (neck + wheel) / 2 + [.25, -.17, -.02], wheel + [.158, .093, .050], h + [.13, .07, .44], h + [.13, -.27, .62], False, .024 if small else .04, .22 if small else .08); m.P = [p + [x, 0, 0] for p in m.P]; return m
