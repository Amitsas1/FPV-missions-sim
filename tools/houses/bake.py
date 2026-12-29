"""
Works out the light inside the houses with Blender's Cycles, once and for
all: the sky through the windows and doors, sunlight thrown back by floors,
walls and the street, and the lamps. The sun's own light is left out: the
game works that out live. Writes

  rooms-light.webp   the light on every wall, floor and big piece, square-rooted
  rooms-spots.webp   the light round the small things, one point each
  src/world/town/roomsLight.json   which rooms it belongs to (roomsKey)

(open-light.webp and so on for the ordinary houses with a room or two)

  node tools/houses/export.mjs <data> [full|open]
  <python with bpy> tools/houses/bake.py <data> <project> [samples] [house ids]
"""
import json
import os
import sys
import time

import bpy
import numpy as np
from PIL import Image

DATA, ROOT = sys.argv[1], sys.argv[2]
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 64
ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 else None
info = json.load(open(f'{DATA}/houses.json'))
W, H = info['atlas']['width'], info['atlas']['height']
LIGHT_TOP = 6.0
SPOT_W = 256
SPOT_H = (info['spots'] + SPOT_W - 1) // SPOT_W
f32 = lambda n: np.fromfile(f'{DATA}/{n}.bin', np.float32)
u32 = lambda n: np.fromfile(f'{DATA}/{n}.bin', np.uint32)
flip = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)  # the game's y is up; Blender's z is

# how light each material is on average: the light it throws back
sheet = np.asarray(Image.open(f'{ROOT}/public/textures/rooms.webp').convert('RGB')) / 255.0
sheet = np.where(sheet <= 0.04045, sheet / 12.92, ((sheet + 0.055) / 1.055) ** 2.4)
LAYER = sheet.reshape(-1, sheet.shape[1] * 17 // 16, sheet.shape[1], 3).mean((1, 2))
# (the printed pages by place: 64 x 64 patches of each)
PAGE = {}
for layer, name in info['pages']:
    p = np.asarray(Image.open(f'{ROOT}/public/textures/prints/{name}.webp').convert('RGB').resize((64, 64), Image.BOX)) / 255.0
    PAGE[layer] = np.where(p <= 0.04045, p / 12.92, ((p + 0.055) / 1.055) ** 2.4)


def albedo(m):
    """The colour of each triangle: its own tint times the picture it wears."""
    layer = m[:, 3].astype(int)
    wear = LAYER[np.minimum(layer, len(LAYER) - 1)].copy()
    for k, p in PAGE.items():
        on = layer == k
        u, v = ((m[on, c] % 1) * 63.99 for c in (5, 6))
        wear[on] = p[v.astype(int), u.astype(int)]
    return np.minimum(m[:, :3] * wear, 0.9)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
c = scene.cycles
c.device = 'CPU'
c.samples = SAMPLES
c.use_adaptive_sampling = False
c.max_bounces = 8
c.diffuse_bounces = 8
c.sample_clamp_indirect = 3
c.caustics_reflective = c.caustics_refractive = False
scene.render.bake.margin = 2
scene.render.bake.margin_type = 'EXTEND'
scene.render.bake.use_clear = False


def sky():
    """The game's sky as a round picture Blender can light with."""
    pic = np.asarray(Image.open(f'{ROOT}/public/village/sky.webp').convert('RGB').resize((1024, 256), Image.BOX)) / 255.0
    s = pic * pic
    light = np.minimum(s / np.maximum(1 - s, 0.03), 10) * info['light']['sky']
    h, w = 256, 512
    phi = ((np.arange(w) + 0.5) / w - 0.5) * 2 * np.pi
    el = ((np.arange(h) + 0.5) / h - 0.5) * np.pi
    P, E = np.meshgrid(phi, el)
    x, y = -np.cos(P) * np.cos(E), np.sin(P) * np.cos(E)
    sun = np.arctan2(0.62, -0.78)
    u = ((np.arctan2(-y, x) - sun) / (2 * np.pi) + 0.5951) % 1
    row = np.clip((1 - np.clip(E, 0, None) / (np.pi / 2)) * 256 - 0.5, 0, 255).astype(int)
    out = light[row, (u * 1024).astype(int) % 1024]
    out[E < 0] = np.array(info['light']['bounce']) * info['light']['sky'] * 0.5
    im = bpy.data.images.new('sky', w, h, float_buffer=True)
    im.pixels.foreach_set(np.concatenate([out, np.ones((h, w, 1))], 2).astype(np.float32).ravel())
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    t = world.node_tree
    n = t.nodes.new('ShaderNodeTexEnvironment')
    n.image = im
    t.links.new(n.outputs[0], t.nodes['Background'].inputs[0])
    world.cycles.sampling_method = 'MANUAL'
    world.cycles.sample_map_resolution = 512
    return t.nodes['Background'].inputs[1]


def material(name, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.cycles.emission_sampling = 'NONE'  # (the bulbs' own light is the lamps': looking for it here only adds grain)
    t = m.node_tree
    b = t.nodes['Principled BSDF']
    t.nodes.remove(b)
    d = t.nodes.new('ShaderNodeBsdfDiffuse')
    a = t.nodes.new('ShaderNodeAttribute')
    a.attribute_name = 'col'
    t.links.new(a.outputs['Color'], d.inputs[0])
    e = t.nodes.new('ShaderNodeEmission')
    g = t.nodes.new('ShaderNodeAttribute')
    g.attribute_name = 'glow'
    t.links.new(g.outputs['Color'], e.inputs[0])
    s = t.nodes.new('ShaderNodeAddShader')
    t.links.new(d.outputs[0], s.inputs[0])
    t.links.new(e.outputs[0], s.inputs[1])
    t.links.new(s.outputs[0], t.nodes['Material Output'].inputs[0])
    if image:
        i = t.nodes.new('ShaderNodeTexImage')
        i.image = image
        i.interpolation = 'Closest'
        t.nodes.active = i
    return m


def mesh(name, points, faces, colour, mat, glow=None, uv=None):
    """`colour` one per face; `uv` one per corner of each face."""
    me = bpy.data.meshes.new(name)
    faces = np.asarray(faces)
    k = faces.shape[1]
    me.vertices.add(len(points))
    me.vertices.foreach_set('co', np.asarray(points, np.float32).ravel())
    me.loops.add(faces.size)
    me.loops.foreach_set('vertex_index', faces.ravel().astype(np.int32))
    me.polygons.add(len(faces))
    me.polygons.foreach_set('loop_start', np.arange(0, faces.size, k, dtype=np.int32))
    for n, v in (('col', colour), ('glow', glow)):
        if v is None:
            continue
        a = me.attributes.new(n, 'FLOAT_COLOR', 'CORNER')
        rgba = np.concatenate([np.asarray(v, np.float32), np.ones((len(v), 1), np.float32)], 1)
        a.data.foreach_set('color', np.repeat(rgba, k, 0).ravel())
    if uv is not None:
        l = me.uv_layers.new(name='uv')
        l.data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    me.update(calc_edges=True)
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


strength = sky()
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy = info['light']['sun']
sun.color = info['light']['sunColour']
sun.angle = np.radians(0.6)
lamp = bpy.data.objects.new('sun', sun)
scene.collection.objects.link(lamp)
from mathutils import Matrix, Vector  # noqa: E402

s = info['sun']
lamp.rotation_euler = Vector((s[0], -s[2], s[1])).to_track_quat('Z', 'Y').to_euler()

atlas = bpy.data.images.new('atlas', W, H, float_buffer=True)
points = bpy.data.images.new('spots', SPOT_W, SPOT_H, float_buffer=True)
plain, onto, dots = material('plain'), material('onto', atlas), material('dots', points)


def bake(o, passes):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes)


def take(image):
    a = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(a)
    image.pixels.foreach_set(np.zeros_like(a))
    return a.reshape(image.size[1], image.size[0], 4)[..., :3] * np.pi


MODELS = {}
# what glows gives no light by itself: the lamps do (a ray finds a small bulb so seldom that it leaves bright specks)
GLOW = 0.0


def thing(k):
    """A 3D model where the game puts it, in its own rough colours; it only blocks and throws back light."""
    f = k['file']
    if f not in MODELS:
        MODELS[f] = f32(f'model-{f}-pos').reshape(-1, 3), u32(f'model-{f}-index').reshape(-1, 3)
    p, t = MODELS[f]
    lo, hi = p.min(0), p.max(0)
    x, y, z = ((p - lo) / np.maximum(hi - lo, 1e-6) - 0.5).T
    a = k['yaw']
    b = np.array(k['box'])
    size, mid = b[3:] - b[:3], (b[3:] + b[:3]) / 2
    # stretched to fill its box once turned
    X, Z = x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a)
    q = np.stack([mid[0] + X * size[0], mid[1] + y * size[1], mid[2] + Z * size[2]], 1)
    s, c0 = k['at'], np.cos(k['turn'])
    s0 = np.sin(k['turn'])
    w = np.stack([s[0] + q[:, 0] * c0 + q[:, 2] * s0, s[1] + q[:, 1], s[2] - q[:, 0] * s0 + q[:, 2] * c0], 1)
    colour = {'plant': [0.1, 0.16, 0.05], 'cementBag': [0.35, 0.32, 0.27]}.get(k['kind'], [0.3, 0.24, 0.18])
    return [mesh('thing', flip(w), t, np.tile([colour], (len(t), 1)), plain)]


def box(b):
    (x0, y0, z0, x1, y1, z1) = b
    p = np.array([[x, -z, y] for y in (y0, y1) for z in (z0, z1) for x in (x0, x1)])
    return p, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]


for h in info['houses']:
    if ONLY and h['id'] not in ONLY:
        continue
    began = time.time()
    light = np.zeros((H, W, 3), np.float32)
    spot = np.zeros((SPOT_H, SPOT_W, 3), np.float32)
    i, made = h['id'], []
    pos, uv = flip(f32(f'{i}-pos').reshape(-1, 3)), f32(f'{i}-uv').reshape(-1, 2)
    shades = None
    for part, mat in (('chart', onto), ('loose', plain)):
        t = u32(f'{i}-{part}').reshape(-1, 3)
        m = f32(f'{i}-{part}-mat').reshape(-1, 7)
        if not len(t):
            continue
        col = albedo(m)
        made.append(mesh(part, pos, t, col, mat, m[:, :3] * m[:, 4:5] * GLOW, uv[t.ravel()] if part == 'chart' else None))
        if part == 'loose':
            # thin bars (railings) throw shadows too fine for the light's picture: they would come out as blotches
            e = pos[t] - pos[np.roll(t, 1, 1)]
            side = np.linalg.norm(e, axis=2).max(1)
            thin = np.linalg.norm(np.cross(e[:, 0], e[:, 1]), axis=1) / np.maximum(side, 1e-6)
            bar = (side > 0.25) & (thin < 0.024)
            bpy.data.meshes.remove(made.pop().data)
            # the shades over lamps whose light goes past them, by themselves (see RoomMesh.lamp)
            mid, shade = pos[t].mean(1), np.zeros(len(t), bool)
            for q in h['lamps']:
                if q['past']:
                    d = mid - np.array([q['at'][0], -q['at'][2], q['at'][1]])
                    shade |= (np.hypot(d[:, 0], d[:, 1]) < 0.25) & (d[:, 2] > 0) & (d[:, 2] < 1.1)
            glow = m[:, :3] * m[:, 4:5] * GLOW
            made.append(mesh('loose', pos, t[~bar & ~shade], col[~bar & ~shade], mat, glow[~bar & ~shade]))
            if shade.any():
                shades = mesh('shades', pos, t[shade], col[shade], mat, glow[shade])
    charted = made[0]
    if shades:
        made.append(shades)
    town = flip(f32(f'{i}-town').reshape(-1, 3))
    made.append(mesh('town', town, np.arange(len(town)).reshape(-1, 3), np.minimum(f32(f'{i}-town-colour').reshape(-1, 3, 3)[:, 0], 0.85), plain))
    # the land, cut open where a cellar is dug
    g = h['ground']
    n = g['n']
    y = f32(f'{i}-ground').reshape(n, n)
    gx, gz = np.meshgrid(g['x'] + np.arange(n) * g['step'], g['z'] + np.arange(n) * g['step'])
    quads = (np.arange(n - 1)[None] + np.arange(n - 1)[:, None] * n)[..., None] + np.array([0, n, n + 1, 1])
    mx, mz = gx[:-1, :-1] + g['step'] / 2, gz[:-1, :-1] + g['step'] / 2
    keep = np.ones_like(mx, bool)
    for p in h['pits']:
        lx, lz = mx, mz
        if p.get('turn'):
            q = p['turn']
            dx, dz = mx - q['x'], mz - q['z']
            lx, lz = dx * q['cos'] - dz * q['sin'], dx * q['sin'] + dz * q['cos']
        keep &= ~((lx > p['x0'] - 0.25) & (lx < p['x1'] + 0.25) & (lz > p['z0'] - 0.25) & (lz < p['z1'] + 0.25))
    q = quads[keep]
    made.append(mesh('land', np.stack([gx, -gz, y], 2).reshape(-1, 3), q, np.tile([[0.27, 0.225, 0.15]], (len(q), 1)), plain))
    for t in h['trees']:
        if t['trunk']:
            p, q = box(t['trunk'])
            made.append(mesh('trunk', p, q, np.tile([[0.12, 0.09, 0.06]], (6, 1)), plain))
    # what stands about: boxes a little smaller than the thing
    for k in h['furniture']:
        for q in thing(k):
            # (its arms, so near its own bulbs, would throw smears all over the ceiling)
            q.visible_shadow = k['kind'] != 'chandelier'
            made.append(q)
    sp = f32(f'{i}-spots').reshape(-1, 6)
    dot = None
    if len(sp):
        p, nn = flip(sp[:, :3]), flip(sp[:, 3:])
        a = np.cross(nn, np.where(np.abs(nn[:, 2:]) > 0.9, [[1.0, 0, 0]], [[0, 0, 1.0]]))
        a /= np.linalg.norm(a, axis=1, keepdims=True)
        b = np.cross(nn, a)
        r = 0.006
        pts = np.stack([p - a * r - b * r, p + a * r - b * r, p + a * r + b * r, p - a * r + b * r], 1).reshape(-1, 3)
        k = np.arange(len(p)) + h['first']
        cx, cy = k % SPOT_W, SPOT_H - 1 - k // SPOT_W
        uvs = np.stack([np.stack([(cx + dx) / SPOT_W, (cy + dy) / SPOT_H], 1) for dx, dy in ((0, 0), (1, 0), (1, 1), (0, 1))], 1).reshape(-1, 2)
        dot = mesh('dots', pts, np.arange(len(pts)).reshape(-1, 4), np.ones((len(p), 3)), dots, None, uvs)
        for v in ('camera', 'diffuse', 'glossy', 'transmission', 'volume_scatter', 'shadow'):
            setattr(dot, f'visible_{v}', False)
        made.append(dot)
    # the sky is looked for through the doors and windows, not all round
    ports = []
    for q in h['portals']:
        u, v, way = (Vector((w[0], -w[2], w[1])) for w in (q['u'], q['v'], q['into']))
        o = Vector((q['at'][0], -q['at'][2], q['at'][1])) + u / 2 + v / 2
        a = bpy.data.lights.new('portal', 'AREA')
        a.shape, a.size, a.size_y = 'RECTANGLE', u.length, v.length
        a.cycles.is_portal = True
        p = bpy.data.objects.new('portal', a)
        z = -way.normalized()
        y = v.normalized()
        x = y.cross(z)
        p.matrix_world = Matrix(((x[0], y[0], z[0], o[0]), (x[1], y[1], z[1], o[1]), (x[2], y[2], z[2], o[2]), (0, 0, 0, 1)))
        scene.collection.objects.link(p)
        ports.append(a)
    bulbs = []
    for q in h['lamps']:
        a = bpy.data.lights.new('bulb', 'POINT')
        a.energy, a.color, a.shadow_soft_size = q['power'], q['colour'], 0.05
        p = bpy.data.objects.new('bulb', a)
        p.location = (q['at'][0], -q['at'][2], q['at'][1])
        scene.collection.objects.link(p)
        bulbs.append(p)
        if q['past']:
            free = bpy.data.collections.new('past')
            free.objects.link(shades)
            free.collection_objects[0].light_linking.link_state = 'EXCLUDE'
            p.light_linking.blocker_collection = free
    # the sky and the lamps, whole; then the sun, only once it has bounced
    for sky_on, passes in ((1, {'DIRECT', 'INDIRECT'}), (0, {'INDIRECT'})):
        strength.default_value = sky_on
        lamp.hide_render = bool(sky_on)
        for p in bulbs:
            p.hide_render = not sky_on
        for o in made[:2]:
            for link in o.data.materials[0].node_tree.nodes:
                if link.type == 'EMISSION':
                    link.inputs[1].default_value = sky_on
        scene.render.bake.margin = 2
        bake(charted, passes)
        light += take(atlas)
        if dot:
            scene.render.bake.margin = 0
            bake(dot, passes)
            spot += take(points)
    for o in made:
        bpy.data.meshes.remove(o.data)
    for a in ports + [p.data for p in bulbs]:
        bpy.data.lights.remove(a)
    np.savez_compressed(f'{DATA}/{i}-light.npz', light=light[::-1], spots=spot[::-1])
    print(f'{i}: {time.time() - began:.0f} s', flush=True)

os.system(f'{sys.executable} {os.path.dirname(os.path.abspath(__file__))}/finish.py {DATA} {ROOT}')
