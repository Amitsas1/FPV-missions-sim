"""Draws the leafy twigs the trees are covered with (needs Blender's `bpy`).

  python3 twigs.py <out.png> [cell size]

Every leaf is modelled: a curved blade on a branching stem. The picture holds
4 x 2 cells: olive, olive, oak, oak / pine, cypress, bush, broom in flower.
It stores plain leaf colour, darkened only where leaves crowd together; the
game adds the light.
"""
import sys, math
import numpy as np, bpy, cv2


rng = np.random.default_rng(12)

def lin(h):
    c = np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

class Mesh:
    def __init__(s): s.v, s.f, s.c = [], [], []
    def add(s, v, f, c):
        k = sum(len(a) for a in s.v); s.v.append(np.asarray(v, float)); s.f += [tuple(i + k for i in q) for q in f]; s.c.append(np.asarray(c, float))

def unit(v): return v / (np.linalg.norm(v) + 1e-9)

def blade(m, base, along, face, length, width, top, under, shape='lance', curl=0.25):
    """One leaf: a strip of 5 cross-sections, folded along its midrib and curled."""
    along = unit(along); side = unit(np.cross(along, face)); face = np.cross(side, along)
    prof = {'lance': (0.12, 0.75, 1.0, 0.72, 0.05), 'oval': (0.25, 0.95, 1.0, 0.8, 0.12), 'needle': (0.8, 1, 0.9, 0.6, 0.1), 'scale': (0.7, 1.0, 0.9, 0.6, 0.1)}[shape]
    col = under if face[2] < 0 else top                 # the camera looks down from +z
    v, c = [], []
    for i, w in enumerate(prof):
        t = i / 4; p = base + along * length * t - face * curl * length * t * t
        for sd in (-1, 0, 1):
            v.append(p + side * sd * width * 0.5 * w + face * abs(sd) * width * 0.16)
            c.append(col * (1.0 if sd else (1.28 if shape != 'needle' else 1.0)) * (0.82 + 0.3 * t))
    f = [(3 * i + a, 3 * i + a + 1, 3 * i + a + 4, 3 * i + a + 3) for i in range(4) for a in (0, 1)]
    m.add(v, f, c)

def stem(m, pts, r0, r1, col):
    pts = np.asarray(pts); n = len(pts); v, c = [], []
    for i, p in enumerate(pts):
        d = unit(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]); a = unit(np.cross(d, [0.3, 0.2, 1])); b = np.cross(d, a)
        r = r0 + (r1 - r0) * i / (n - 1)
        for k in range(5):
            q = 2 * math.pi * k / 5; v.append(p + r * (math.cos(q) * a + math.sin(q) * b)); c.append(col * (0.8 + 0.3 * (k in (1, 2))))
    m.add(v, [(5 * i + k, 5 * i + (k + 1) % 5, 5 * i + 5 + (k + 1) % 5, 5 * i + 5 + k) for i in range(n - 1) for k in range(5)], c)

def curve(p, d, length, wander, n=8, lift=0.0):
    pts = [np.array(p, float)]; d = unit(np.array(d, float))
    for _ in range(n):
        d = unit(d + rng.normal(0, wander, 3) * [1, 1, 0.8] + [0, lift, 0]); pts.append(pts[-1] + d * length / n)
    return np.array(pts)

def along(pts, t):
    x = t * (len(pts) - 1); i = min(int(x), len(pts) - 2); return pts[i] + (pts[i + 1] - pts[i]) * (x - i), unit(pts[i + 1] - pts[i])

def tint(c, amount): return c * np.exp(rng.normal(0, amount)) * np.exp(rng.normal(0, amount * 0.4, 3))

def twig(kind, seed):
    global rng
    rng = np.random.default_rng(seed); m = Mesh(); root = [0.5, 0.0, 0.0]
    def shoots(n, spread, reach, first=0.12, lift=0.02):
        main = curve(root, [rng.normal(0, 0.12), 1, 0], 0.80, 0.10, 10); out = [(main, 1.0)]
        for i in range(n):
            t = first + (0.93 - first) * i / max(1, n - 1); p, d = along(main, t); sd = 1 if i % 2 else -1
            a = spread * rng.uniform(0.75, 1.2); dd = [d[0] * math.cos(a) + sd * d[1] * math.sin(a), d[1] * math.cos(a), rng.normal(0, 0.45)]
            L = reach * (0.55 + 0.45 * math.sin(math.pi * min(1, t * 0.8 + 0.25))) * rng.uniform(0.8, 1.15) * (1.15 - 0.45 * t)
            q = curve(p, dd, L, 0.11, 7, lift); out.append((q, 0.6))
            for _ in range(2 if L > 0.2 else 1):
                u = rng.uniform(0.25, 0.75); pp, d2 = along(q, u); s2 = rng.choice([-1, 1]); a2 = rng.uniform(0.5, 0.9)
                out.append((curve(pp, [d2[0] * math.cos(a2) + s2 * d2[1] * math.sin(a2), d2[1] * math.cos(a2) + 0.2, rng.normal(0, 0.5)], L * rng.uniform(0.35, 0.6), 0.12, 5, lift), 0.4))
        return out
    if kind == 'olive':
        bark = lin(0x8b8474)
        for pts, w in shoots(11, 0.85, 0.44):
            stem(m, pts, 0.0065 * w, 0.0022, bark); L = np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()
            for i in range(int(L / 0.0155)):
                t = (i + 0.7) * 0.0155 / L; p, d = along(pts, min(1, t)); z = rng.normal(0, 0.8)
                for sd in (-1, 1):
                    a = rng.uniform(0.45, 0.95); dirn = d * math.cos(a) + np.array([sd * d[1], -sd * d[0], z * 0.6]) * math.sin(a)
                    face = np.array([rng.normal(0, 0.7), rng.normal(0, 0.7), rng.choice([1, 1, 1, -0.9])])
                    blade(m, p, dirn, face, rng.uniform(0.062, 0.098), rng.uniform(0.014, 0.020), tint(lin(0x71804f), 0.16), tint(lin(0xaab096), 0.08), 'lance', 0.18)
    elif kind == 'oak':
        bark = lin(0x6b5b4a)
        for pts, w in shoots(12, 0.8, 0.42):
            stem(m, pts, 0.0075 * w, 0.003, bark); L = np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()
            for i in range(int(L / 0.0125)):
                t = (i + 0.7) * 0.0125 / L; p, d = along(pts, min(1, t)); sd = 1 if i % 2 else -1; a = rng.uniform(0.4, 1.2)
                dirn = d * math.cos(a) + np.array([sd * d[1], -sd * d[0], rng.normal(0, 0.6)]) * math.sin(a)
                blade(m, p, dirn, [rng.normal(0, 0.75), rng.normal(0, 0.75), 1], rng.uniform(0.055, 0.082), rng.uniform(0.030, 0.044), tint(lin(0x5a7434), 0.20), tint(lin(0x7f8f5e), 0.1), 'oval', 0.3)
    elif kind == 'pine':
        bark = lin(0x7a5a42)
        for pts, w in shoots(9, 0.75, 0.40, 0.2, 0.05):
            stem(m, pts, 0.010 * w, 0.005, bark)
            for i in range(130 if w > 0.9 else 100 if w > 0.5 else 74):
                t = 1 - abs(rng.normal(0, 0.42)); t = max(0.12, min(1, t)); p, d = along(pts, t); a = rng.uniform(0.15, 0.95); q = rng.uniform(0, 2 * math.pi)
                s1 = unit(np.cross(d, [0, 0, 1])); s2 = np.cross(d, s1)
                blade(m, p, d * math.cos(a) + (s1 * math.cos(q) + s2 * math.sin(q)) * math.sin(a) + [0, 0.10, 0], [rng.normal(), rng.normal(), 1], rng.uniform(0.10, 0.16), 0.0062, tint(lin(0x66803d), 0.18), tint(lin(0x6d8748), 0.12), 'needle', 0.10)
    elif kind == 'cypress':
        bark = lin(0x66523f)
        for pts, w in shoots(17, 0.42, 0.42, 0.04, 0.10):
            stem(m, pts, 0.006 * w, 0.003, bark); L = np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()
            for i in range(int(L / 0.0085)):
                p, d = along(pts, min(1, (i + 0.5) * 0.0085 / L)); sd = 1 if i % 2 else -1; a = rng.uniform(0.35, 0.8)
                dirn = d * math.cos(a) + np.array([sd * d[1], -sd * d[0], rng.normal(0, 0.5)]) * math.sin(a) + [0, 0.25, 0]
                blade(m, p, dirn, [rng.normal(0, 0.5), rng.normal(0, 0.5), 1], rng.uniform(0.045, 0.085), 0.0145, tint(lin(0x4a6335), 0.18), tint(lin(0x5a7044), 0.1), 'scale', 0.05)
    else:
        broom = kind == 'broom'; bark = lin(0x6e6a4c) if broom else lin(0x6a5a48)
        for pts, w in shoots(15 if broom else 11, 0.5 if broom else 0.85, 0.5 if broom else 0.42, 0.05 if broom else 0.12, 0.09 if broom else 0.02):
            stem(m, pts, 0.006 * w, 0.0028, bark if not broom else lin(0x67803f)); L = np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()
            gap = 0.016
            for i in range(int(L / gap)):
                p, d = along(pts, min(1, (i + 0.7) * gap / L)); sd = 1 if i % 2 else -1; a = rng.uniform(0.4, 1.2)
                dirn = d * math.cos(a) + np.array([sd * d[1], -sd * d[0], rng.normal(0, 0.7)]) * math.sin(a)
                if broom and p[1] > 0.38 and rng.random() < 0.62:
                    for q in range(3):
                        blade(m, p, dirn + rng.normal(0, 0.5, 3), [rng.normal(0, 0.6), rng.normal(0, 0.6), 1], rng.uniform(0.026, 0.040), 0.026, tint(lin(0xe6bf2c), 0.10), tint(lin(0xd9ac22), 0.08), 'oval', 0.4)
                elif broom: blade(m, p, dirn, [rng.normal(0, 0.6), rng.normal(0, 0.6), 1], rng.uniform(0.04, 0.07), 0.010, tint(lin(0x6d8840), 0.16), tint(lin(0x7c9450), 0.1), 'lance', 0.2)
                else:
                    for q in range(2):
                        blade(m, p, dirn + rng.normal(0, 0.45, 3), [rng.normal(0, 0.8), rng.normal(0, 0.8), 1], rng.uniform(0.045, 0.075), rng.uniform(0.026, 0.036), tint(lin(0x6b7f3f), 0.2), tint(lin(0x8a9763), 0.1), 'oval', 0.3)
    return np.concatenate(m.v), m.f, np.concatenate(m.c)

def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 48; s.cycles.use_denoising = False; s.cycles.max_bounces = 0
    s.render.film_transparent = True; s.view_settings.view_transform = 'Raw'; s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_mode = 'RGBA'
    s.cycles.filter_width = 1.0
    return s

if __name__ == '__main__':
    OUT = sys.argv[1]; CELL = int(sys.argv[2]) if len(sys.argv) > 2 else 512
    kinds = [('olive', 1), ('olive', 2), ('oak', 3), ('oak', 4), ('pine', 5), ('cypress', 6), ('bush', 7), ('broom', 8)]
    s = scene(); s.render.resolution_x = CELL * 4; s.render.resolution_y = CELL * 2; s.render.filepath = OUT + '.exr'
    mat = bpy.data.materials.new('leaf'); mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear()
    col = nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'c'; ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 0.09; ao.samples = 8
    pw = nt.nodes.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 0.8
    mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'; em = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(ao.outputs['AO'], pw.inputs[0]); nt.links.new(col.outputs['Color'], mul.inputs[0]); nt.links.new(pw.outputs[0], mul.inputs['Scale']); nt.links.new(mul.outputs[0], em.inputs['Color']); nt.links.new(em.outputs[0], o.inputs['Surface'])
    for i, (k, seed) in enumerate(kinds):
        v, f, c = twig(k, seed)
        lo, hi = np.percentile(v[:, :2], 0.05, axis=0), np.percentile(v[:, :2], 99.95, axis=0)
        sc = 0.965 / max(hi[0] - lo[0], hi[1] - lo[1]); v = v * sc; v[:, 0] += 0.5 - (lo[0] + hi[0]) / 2 * sc; v[:, 1] += 0.004 - min(0, lo[1]) * sc
        v += [i % 4, 1 - i // 4, 0]
        me = bpy.data.meshes.new(k); me.from_pydata(v.tolist(), [], f); at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT')
        at.data.foreach_set('color', np.c_[np.clip(c, 0, 1), np.ones(len(c))].astype(np.float32).ravel()); me.materials.append(mat)
        ob = bpy.data.objects.new(k, me); s.collection.objects.link(ob); print(k, len(f))
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 4; co = bpy.data.objects.new('c', cam); co.location = (2, 1, 10); s.collection.objects.link(co); s.camera = co
    bpy.ops.render.render(write_still=True)
