"""Grows the village's trees (needs Blender's `bpy`).

  python3 grow.py <twigs.exr> <out folder>

Each tree fills the canopy the game already knows (TREE_SHAPES in
src/world/town/trees.ts), so leaves are where the drone feels them:
lumps of foliage make up the canopy, a trunk splits into limbs that reach
every lump, and twig cut-outs cover the lumps. Writes
  trees.bin          each shape close up and a lighter version for mid range
  tree-leaves.webp   the twig sheet
  tree-far.webp      every shape seen from 8 sides at 3 heights (colour, cut-out)
  tree-far-n.webp    which way each of those pixels faces
"""
import sys, math, json, struct
import numpy as np, bpy, cv2
from PIL import Image
from pictures import read, srgb, fill
from twigs import scene, lin, unit

TWIGS, OUT = sys.argv[1], sys.argv[2]
SHAPES = {'olive': (1.5, .20, 2.7, 2.5, 1.6), 'cypress': (1.2, .16, 5.6, 1.0, 5.0), 'pine': (6.4, .26, 8.0, 4.2, 1.7), 'oak': (2.4, .26, 4.8, 3.3, 2.8), 'bush': (0, 0, .75, 1.1, .85)}
CELLS = {'olive': (0, 1), 'oak': (2, 3), 'pine': (4,), 'cypress': (5,), 'bush': (6,), 'broom': (7,)}
BARK = {'olive': lin(0x8a8172), 'oak': lin(0x6f6152), 'pine': lin(0x7d6a5a), 'cypress': lin(0x746655), 'bush': lin(0x6d5f4c), 'broom': lin(0x6d6a4c)}
LIST = [('olive', 'olive', 11), ('olive', 'olive', 12), ('cypress', 'cypress', 13), ('pine', 'pine', 14), ('pine', 'pine', 25), ('oak', 'oak', 16), ('oak', 'oak', 17), ('bush', 'bush', 18), ('bush', 'broom', 19)]

def ellipsoid(p, cy, rx, ry): return np.sqrt((p[..., 0] / rx) ** 2 + ((p[..., 1] - cy) / ry) ** 2 + (p[..., 2] / rx) ** 2)

def lumps(kind, look, rng):
    """Centres and sizes of the lumps, and points on their outsides: (point, outward, lump size)."""
    _, _, cy, rx, ry = SHAPES[kind]; pts = []
    if kind == 'cypress':
        for i in range(120):
            t = ((i + rng.random()) / 120) ** 0.92; y = cy - ry + 0.35 + t * (2 * ry - 1.3); r = rx * 0.62 * math.sin(math.pi * min(0.95, 0.20 + 0.76 * t)) ** 0.75 * rng.uniform(0.75, 1.15)
            a = i * 2.399 + rng.normal(0, 0.3); pts.append((np.array([r * math.cos(a), y, r * math.sin(a)]), unit(np.array([math.cos(a), 0.35, math.sin(a)])), 0.4))
        return pts
    n = {'olive': 9, 'oak': 13, 'pine': 12, 'bush': 7}[kind]; size = {'olive': .44, 'oak': .40, 'pine': .36, 'bush': .46}[kind]; per = {'olive': 9, 'oak': 9, 'pine': 9, 'bush': 5}[kind]
    centres = []
    for i in range(400):
        d = unit(rng.normal(0, 1, 3))
        if kind == 'pine': d = np.array([math.cos(i * 2.399), 0, math.sin(i * 2.399)]) * math.sqrt(rng.random()); c = np.array([d[0] * rx * .72, cy + ry * (.10 + .30 * (1 - (d[0] ** 2 + d[2] ** 2)) + rng.normal(0, .10)), d[2] * rx * .72])
        else:
            if d[1] < -0.55: continue
            k = 1 - size * 0.95; c = np.array([d[0] * rx * k, cy + d[1] * ry * k, d[2] * rx * k]) * rng.uniform(.86, 1.05)
        if all(np.linalg.norm((c - o) / [rx, ry * (1.0 if kind != 'pine' else 2), rx]) > size * (0.95 if kind != 'pine' else .92) for o in centres): centres.append(c)
        if len(centres) == n: break
    for c in centres:
        s = size * rng.uniform(.8, 1.15); r = np.array([rx * s, (ry * s) if kind != 'pine' else ry * .40, rx * s])
        for j in range(per):
            y = 1 - 2 * (j + .5) / per * (.80 if kind != 'pine' else .55); a = j * 2.399 + rng.random(); h = math.sqrt(max(0, 1 - y * y)); d = np.array([h * math.cos(a), y, h * math.sin(a)])
            p = c + d * r * rng.uniform(.60, .85); e = ellipsoid(p, cy, rx, ry)
            if e > .90: p = np.array([0, cy, 0]) + (p - [0, cy, 0]) * .90 / e
            if p[1] < .15: continue
            pts.append((p, unit(d + 1e-6), s))
    return pts

def skeleton(kind, pts, rng):
    """Limbs from the trunk to every point: nodes with a parent and a thickness."""
    h, r0, cy, rx, ry = SHAPES[kind]; P, par, dirs = [], [], []
    def add(p, q, d): P.append(np.asarray(p, float)); par.append(q); dirs.append(unit(np.asarray(d, float))); return len(P) - 1
    if kind == 'bush':
        k = add([0, -.15, 0], -1, [0, 1, 0]); k = add([0, .1, 0], k, [0, 1, 0]); trunk_top = k
    else:
        steps = {'olive': 7, 'oak': 7, 'pine': 12, 'cypress': 16}[kind]; top = {'olive': 1.25, 'oak': 2.5, 'pine': 6.2, 'cypress': 9.6}[kind]; k = add([0, -.4, 0], -1, [0, 1, 0]); a, b = rng.uniform(0, 6, 2); wob = {'olive': .17, 'oak': .12, 'pine': .20, 'cypress': .02}[kind]
        for i in range(1, steps + 1):
            t = i / steps; p = [wob * (math.sin(a + 3.1 * t) - math.sin(a)), -.4 + (top + .4) * t, wob * (math.sin(b + 2.6 * t) - math.sin(b))]; k = add(p, k, np.array(p) - P[k])
        trunk_top = k
    ends = []; order = sorted(range(len(pts)), key=lambda i: np.linalg.norm(pts[i][0] - P[trunk_top]) * rng.uniform(.8, 1.2))
    low = {'olive': .85, 'oak': 1.5, 'pine': 4.6, 'cypress': .2, 'bush': -.1}[kind]
    depth = [0] * len(P)
    for i in order:
        p, d, s = pts[i]; goal = p - d * .12; best, bc = 0, 1e9
        for j in range(len(P)):
            if P[j][1] < low: continue
            v = goal - P[j]; L = np.linalg.norm(v) + 1e-6; turn = 1 - v.dot(dirs[j]) / L; c = L * (1 + .55 * turn + .8 * max(0, -v[1] / L)) + .10 * depth[j]
            if c < bc: best, bc = j, c
        a = P[best]; L = np.linalg.norm(goal - a); n = max(2, int(L / .30)); m1 = a + dirs[best] * L * .33 + [0, L * .05, 0]; m2 = goal - unit(d + [0, .5, 0]) * L * .28; k = best; pr = a
        for q in range(1, n + 1):
            t = q / n; w = (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * m1 + 3 * (1 - t) * t * t * m2 + t ** 3 * goal
            if q < n: w = w + rng.normal(0, .018 + .012 * L, 3)
            k = add(w, k, w - pr); depth.append(depth[best] + 1); pr = w
        ends.append((k, i))
    load = np.zeros(len(P))
    for k, _ in ends:
        while k >= 0: load[k] += 1; k = par[k]
    tip = {'olive': .013, 'oak': .015, 'pine': .017, 'cypress': .008, 'bush': .008}[kind]; rad = tip * np.maximum(load, .6) ** .5
    if r0:
        want = r0 * .92; base = rad[trunk_top] if trunk_top < len(rad) else rad.max(); rad *= 1 + (want / rad.max() - 1) * (load / load.max()) ** .5
        for j in range(len(P)):
            if P[j][1] < .55 and load[j] > .8 * load.max(): rad[j] *= 1 + .45 * (max(0, .55 - P[j][1]) / .95) ** 1.5
    return P, par, rad

class Out:
    def __init__(s): s.p, s.n, s.c, s.uv, s.i = [], [], [], [], []
    def verts(s, p, n, c, uv): k = len(s.p); s.p += list(p); s.n += list(n); s.c += list(c); s.uv += list(uv); return k

def shade(p, kind):
    _, _, cy, rx, ry = SHAPES[kind]; e = ellipsoid(p, cy, rx, ry); up = np.clip((p[1] - cy) / ry * .5 + .5, 0, 1); t = np.clip((e - .30) / .62, 0, 1)
    return (.42 + .58 * t ** 1.2) * (.74 + .26 * up)

def limbs(o, kind, look, sk, thin, sides):
    P, par, rad = sk; kids = {}
    for j, q in enumerate(par): kids.setdefault(q, []).append(j)
    col = BARK[look]; ring = {}
    def make(j, d, u, v, ns):
        a = unit(np.cross(d, u)); b = np.cross(d, a); pts, nn, cc, uv = [], [], [], []
        for k in range(ns + 1):
            q = 2 * math.pi * k / ns; w = math.cos(q) * a + math.sin(q) * b; bump = 1 + (.10 * math.sin(3 * q + v * 5) if rad[j] > .08 else 0)
            pts.append(P[j] + w * rad[j] * bump); nn.append(w); s = shade(P[j], kind) if P[j][1] > SHAPES[kind][0] * .8 else .82; cc.append([*(col * (s * .8 + .2)), 0 if rad[j] > .05 else .35]); uv.append((2 + k / ns * max(1, round(rad[j] * 12)), v))
        return o.verts(pts, nn, cc, uv)
    def walk(j, prev, ref, v, ns):
        while True:
            nxt = sorted([k for k in kids.get(j, []) if rad[k] > thin], key=lambda k: -rad[k])
            if not nxt: return
            for k in nxt[1:]:
                d = unit(P[k] - P[j]); m = max(3, sides if rad[k] > .07 else sides - 2); r0 = rad[j]; rad[j] = rad[k]; s = make(j, d, ref, v, m); rad[j] = r0; walk2(k, s, ref, v, m, j)
            k = nxt[0]; d = unit(P[k] - P[par[k]]); g = kids.get(k); d2 = unit(d + (unit(P[max(g, key=lambda q: rad[q])] - P[k]) if g else d)); v += np.linalg.norm(P[k] - P[j]) / 1.1; s = make(k, d2, ref, v, ns); join(prev, s, ns); prev, j = s, k
    def join(a, b, ns):
        for k in range(ns): o.i += [a + k, b + k, b + k + 1, a + k, b + k + 1, a + k + 1]
    def walk2(k, s, ref, v, m, j):
        d = unit(P[k] - P[j]); v += np.linalg.norm(P[k] - P[j]) / 1.1; e = make(k, d, ref, v, m); join(s, e, m); walk(k, e, ref, v, m)
    ref = np.array([.31, .17, .93]); root = make(0, np.array([0, 1., 0]), ref, 0, sides); walk(0, root, ref, 0, sides)

def leaves(o, kind, look, pts, rng, per, size, keep=1.0):
    _, _, cy, rx, ry = SHAPES[kind]; C = np.array([0, cy, 0])
    for p, d, s in pts:
        if rng.random() > keep: continue
        glob = unit((p - C) / np.array([rx, ry, rx]) ** 1.5) if kind != 'cypress' else unit(np.array([p[0], .25, p[2]]))
        for q in range(per):
            if kind == 'cypress': up = unit(d * .42 + [0, 1, 0] + rng.normal(0, .15, 3))
            elif kind == 'pine': up = unit(d * .75 + [0, .55, 0] + rng.normal(0, .55, 3))
            else: up = unit(d * .9 + [0, .18, 0] + rng.normal(0, .62, 3))
            if look == 'broom': up = unit(up + [0, .9, 0])
            f = unit(rng.normal(0, 1, 3) + (d * .9 if kind != 'cypress' else d * .5)); side = unit(np.cross(up, f)); L = size * rng.uniform(.78, 1.18); W = L * rng.uniform(.88, 1.05); base = p - up * L * .42 + rng.normal(0, .05 if per < 4 else .16 * size + .05, 3)
            cell = CELLS[look][rng.integers(len(CELLS[look]))]; flip = rng.random() < .5; tone = np.exp(rng.normal(0, .06)); warm = rng.normal(0, .03); pos, nn, cc, uv = [], [], [], []
            for a, b in ((-.5, 0), (.5, 0), (.5, 1), (-.5, 1)):
                w = base + side * a * W + up * b * L; e = ellipsoid(w, cy, rx, ry)
                if e > 1.06: w = C + (w - C) * (1.06 + (e - 1.06) * .25) / e
                w[1] = max(w[1], .02); pos.append(w); nn.append(unit(glob * .78 + unit(w - (p - d * .6)) * .42)); k = shade(w, kind) * tone; cc.append([k * (1 + warm), k, k * (1 - warm), .4 + .6 * b])
                u = a + .5; u = 1 - u if flip else u; uv.append(((cell % 4 + .006 + .988 * u) / 4, (cell // 4 + .996 - .992 * b) / 2))
            k = o.verts(pos, nn, cc, uv); o.i += [k, k + 1, k + 2, k, k + 2, k + 3]

SETUP = {'olive': (8, .66, 7), 'cypress': (5, .74, 5), 'pine': (8, .92, 7), 'oak': (10, .86, 7), 'bush': (6, .56, 4)}  # sprays at each point, their length, sides of the trunk
built = []; blob = b''; index = []
for kind, look, seed in LIST:
    rng = np.random.default_rng(seed); pts = lumps(kind, look, rng); sk = skeleton(kind, pts, rng); per, size, sides = SETUP[kind]
    entry = {'kind': kind}
    for name in ('near', 'mid'):
        o = Out(); near = name == 'near'
        if not (kind == 'bush' and not near): limbs(o, kind, look, (sk[0], sk[1], sk[2].copy()), {'olive': .017, 'oak': .02, 'pine': .022, 'cypress': .03, 'bush': .008}[kind] if near else .05, sides if near else 4)
        nb = len(o.i) // 3; leaves(o, kind, look, pts, np.random.default_rng(seed + 50), per if near else 3, size if near else size * 1.5)
        p = np.array(o.p); n = np.array(o.n); c = np.clip(np.array(o.c), 0, 1); uv = np.array(o.uv); idx = np.array(o.i, np.uint16); assert len(p) < 65536
        q = np.zeros((len(p), 16), np.uint8); q[:, 0:6] = np.round(p / 12 * 32767).astype('<i2').view(np.uint8).reshape(-1, 6); q[:, 6:9] = np.round(n * 127).clip(-127, 127).astype(np.int8).view(np.uint8).reshape(-1, 3)
        q[:, 9:12] = np.round(np.sqrt(c[:, :3]) * 255); q[:, 12:16] = np.round(uv * 3000).clip(0, 65535).astype('<u2').view(np.uint8).reshape(-1, 4)
        flex = np.round(c[:, 3] * 255).astype(np.uint8)
        entry[name] = {'v': len(p), 'i': len(idx), 'at': len(blob)}; blob += q.tobytes() + flex.tobytes(); blob += b'\0' * (-len(blob) % 4); entry[name]['ix'] = len(blob); blob += idx.astype('<u2').tobytes(); blob += b'\0' * (-len(blob) % 4)
        if near: built.append((p, n, c, uv, idx.reshape(-1, 3), kind))
        print(kind, look, name, 'triangles', len(idx) // 3, 'wood', nb)
    P = built[-1][0]; hgt = max(P[:, 1].max(), .1); half = max(np.linalg.norm(P - [0, hgt / 2, 0], axis=1).max() * .97, .1); entry['centre'] = round(hgt / 2, 3); entry['half'] = round(float(half), 3); index.append(entry)

# ---- the far pictures: all shapes, all views, in one render
AZ, EL = 8, (6, 36, 70); CELL = 128 if len(sys.argv) < 4 else int(sys.argv[3]); COLS, ROWS = 16, math.ceil(len(LIST) * AZ * 3 / 16)
s = scene(); s.cycles.samples = 24; s.cycles.transparent_max_bounces = 48; s.render.resolution_x = COLS * CELL; s.render.resolution_y = ROWS * CELL
img = bpy.data.images.load(TWIGS); img.colorspace_settings.name = 'Non-Color'; img.alpha_mode = 'STRAIGHT'
def material(normals):
    m = bpy.data.materials.new('n' if normals else 'c'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N = t.nodes.new; K = t.links.new
    tex = N('ShaderNodeTexImage'); tex.image = img; vc = N('ShaderNodeVertexColor'); vc.layer_name = 'n' if normals else 'c'; bark = N('ShaderNodeVertexColor'); bark.layer_name = 'bark'; o = N('ShaderNodeOutputMaterial'); em = N('ShaderNodeEmission'); tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); mxf = N('ShaderNodeMath'); mxf.operation = 'MAXIMUM'
    if normals: K(vc.outputs[0], em.inputs[0])
    else:
        dv = N('ShaderNodeVectorMath'); dv.operation = 'DIVIDE'; al = N('ShaderNodeMath'); al.operation = 'MAXIMUM'; al.inputs[1].default_value = .02; K(tex.outputs[1], al.inputs[0]); K(tex.outputs[0], dv.inputs[0]); K(al.outputs[0], dv.inputs[1])
        w = N('ShaderNodeMix'); w.data_type = 'VECTOR'; fs = [i for i in w.inputs if i.type == 'VECTOR' and i.name in 'AB']; K(bark.outputs[0], w.inputs[0]); K(tex.outputs[0], fs[0]); fs[1].default_value = (1, 1, 1)
        mu = N('ShaderNodeVectorMath'); mu.operation = 'MULTIPLY'; K([q for q in w.outputs if q.type == 'VECTOR'][0], mu.inputs[0]); K(vc.outputs[0], mu.inputs[1]); K(mu.outputs[0], em.inputs[0])
    K(tex.outputs[1], mxf.inputs[0]); K(bark.outputs[0], mxf.inputs[1]); K(mxf.outputs[0], mx.inputs[0]); K(tr.outputs[0], mx.inputs[1]); K(em.outputs[0], mx.inputs[2]); K(mx.outputs[0], o.inputs[0]); return m
mats = material(False), material(True); from mathutils import Matrix
for k, (p, n, c, uv, tri, kind) in enumerate(built):
    me = bpy.data.meshes.new(str(k)); me.from_pydata(p.tolist(), [], tri.tolist()); ul = me.uv_layers.new(name='u'); loop = tri.ravel(); isb = uv[:, 0] >= 1.9; u2 = np.where(isb[:, None], .5, np.c_[uv[:, 0], 1 - uv[:, 1]]); ul.data.foreach_set('uv', u2[loop].astype(np.float32).ravel())
    for nm, val in (('c', c[:, :3]), ('n', n * .5 + .5), ('bark', np.repeat(isb[:, None], 3, 1))):
        at = me.color_attributes.new(nm, 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.c_[val, np.ones(len(p))].astype(np.float32).ravel())
    me.materials.append(mats[0]); cy, half = index[k]['centre'], index[k]['half']
    for e, el in enumerate(EL):
        for a in range(AZ):
            ph, q = 2 * math.pi * a / AZ, math.radians(el); D = np.array([math.cos(q) * math.sin(ph), math.sin(q), math.cos(q) * math.cos(ph)]); R = np.array([math.cos(ph), 0, -math.sin(ph)]); U = np.cross(D, R)
            cell = (k * 3 + e) * AZ + a; cx, cyy = cell % COLS + .5, ROWS - 1 - cell // COLS + .5; sc = .5 / (half * 1.03); M = np.eye(4); M[:3, :3] = np.array([R, U, D]) * sc; M[:3, 3] = np.array([cx, cyy, 0]) - M[:3, :3] @ [0, cy, 0]
            ob = bpy.data.objects.new(f'{k}{e}{a}', me); ob.matrix_world = Matrix(M.tolist()); s.collection.objects.link(ob)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = max(COLS, ROWS); co = bpy.data.objects.new('c', cam); co.location = (COLS / 2, ROWS / 2, 20); s.collection.objects.link(co); s.camera = co
for i, nm in enumerate(('far', 'far-n')):
    for me in bpy.data.meshes: me.materials[0] = mats[i]
    s.render.filepath = f'{OUT}/{nm}.exr'; bpy.ops.render.render(write_still=True)
def save(name, rgb, alpha, q):
    a = (np.dstack([rgb, alpha[..., None]]) if alpha is not None else rgb).clip(0, 1); Image.fromarray((a * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, exact=True, method=6, alpha_quality=90)
    im = Image.fromarray((a * 255 + .5).astype(np.uint8)); im.resize((im.width // 2, im.height // 2), Image.BOX).save(f'{OUT}/{name}-low.webp', quality=q, exact=True, method=6, alpha_quality=85)
for src, name, q in ((TWIGS, 'tree-leaves', 86), (f'{OUT}/far.exr', 'tree-far', 86), (f'{OUT}/far-n.exr', 'tree-far-n', 82)):
    a = read(src); al = a[..., 3].clip(0, 1); rgb = fill(a[..., :3] / np.maximum(al, 1e-3)[..., None], al); save(name, rgb if name.endswith('-n') else srgb(rgb), None if name.endswith('-n') else al, q)
head = json.dumps({'shapes': index, 'cols': COLS, 'rows': ROWS, 'elevations': EL}).encode(); head += b' ' * (-(len(head) + 4) % 4)
open(f'{OUT}/trees.bin', 'wb').write(struct.pack('<I', len(head)) + head + blob); print('bytes', len(blob))
