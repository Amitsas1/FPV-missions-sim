"""Draws a model with Blender's own renderer, to check its shape: python3 preview.py <out.jpg> <what> [views] [detail] [size]."""
import sys, math, time, warnings
warnings.filterwarnings('ignore')
import numpy as np, bpy
import kit, parts

def lin(h): c = np.array([h >> 16 & 255, h >> 8 & 255, h & 255]) / 255; return tuple(np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)) + (1,)
def setup(w, h, samples=24):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = samples; s.cycles.use_denoising = True; s.render.resolution_x, s.render.resolution_y = w, h; s.view_settings.view_transform = 'AgX'; s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 92
    world = bpy.data.worlds.new('w'); s.world = world; world.use_nodes = True; nt = world.node_tree; sky = nt.nodes.new('ShaderNodeTexSky'); 
    for k, v in (('sun_elevation', .85), ('sun_rotation', 2.2), ('sun_disc', False)): 
        if hasattr(sky, k): setattr(sky, k, v)
    nt.links.new(sky.outputs[0], nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value = .10
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.2; sun.data.angle = .01; sun.rotation_euler = (.75, .1, 2.3); s.collection.objects.link(sun)
    return s
def put(name, P, N, M, T, colour=0x8f1d18, ground=True):
    """x across, y up, z forward -> Blender's z up."""
    s = bpy.context.scene; A = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1); me = bpy.data.meshes.new(name); me.from_pydata(A(P).tolist(), [], T.tolist()); names = list(parts.MATERIALS)
    for n in names:
        d = parts.MATERIALS[n]; mt = bpy.data.materials.get(n)
        if not mt:
            mt = bpy.data.materials.new(n); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']; col = lin(d['colour']); k = lin(colour) if d['paint'] else (1, 1, 1, 1); b.inputs['Base Color'].default_value = tuple(col[i] * k[i] for i in range(4)); b.inputs['Roughness'].default_value = d['rough']; b.inputs['Metallic'].default_value = d['metal']; b.inputs['Coat Weight'].default_value = d['coat']; b.inputs['Coat Roughness'].default_value = .04
            if d.get('glass') or n == 'lens':
                nt = mt.node_tree; mix, tr, gl = nt.nodes.new('ShaderNodeMixShader'), nt.nodes.new('ShaderNodeBsdfTransparent'), nt.nodes.new('ShaderNodeBsdfGlossy'); fr = nt.nodes.new('ShaderNodeFresnel'); gl.inputs['Roughness'].default_value = .02; tr.inputs['Color'].default_value = (.62, .70, .66, 1) if n == 'glass' else (.95, .95, .95, 1); fr.inputs[0].default_value = 1.5
                nt.links.new(fr.outputs[0], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(gl.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], nt.nodes['Material Output'].inputs[0])
        me.materials.append(mt)
    me.polygons.foreach_set('material_index', M[T[:, 0]].astype(np.int32)); me.polygons.foreach_set('use_smooth', np.ones(len(T), bool)); me.normals_split_custom_set(A(N)[T].reshape(-1, 3).tolist()); ob = bpy.data.objects.new(name, me); s.collection.objects.link(ob)
    if ground and 'ground' not in bpy.data.objects:
        g = bpy.data.meshes.new('ground'); g.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)]); mt = bpy.data.materials.new('gr'); mt.use_nodes = True; mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.16, .15, .14, 1); g.materials.append(mt); s.collection.objects.link(bpy.data.objects.new('ground', g))
    return ob
VIEWS = {'q': ((3.6, 1.55, 4.6), (0, .62, .1), 34), 'r': ((-3.6, 1.7, -4.6), (0, .62, -.1), 34), 's': ((7.5, .95, 0), (0, .70, 0), 36), 'f': ((0, .95, 7), (0, .68, 0), 20), 'b': ((0, .95, -7), (0, .68, 0), 20), 't': ((.01, 8, 0), (0, 0, 0), 36), 'nose': ((1.2, 1.0, 3.6), (.25, .62, 1.9), 26), 'tail': ((-1.2, 1.1, -3.6), (-.25, .66, -1.9), 26), 'door': ((2.6, 1.25, .9), (.5, .85, -.1), 34), 'in': ((1.5, 1.45, 1.6), (0, .95, -.2), 34), 'wheel': ((1.9, .5, 1.9), (.75, .32, 1.35), 26), 'waist': ((2.2, 1.25, 1.2), (.85, .97, .6), 14), 'hdr': ((1.6, 1.9, 1.4), (.45, 1.36, -.0), 20), 'low': ((2.6, .25, 3.2), (0, .5, .6), 40)}
def shot(out, view, scale=1.0, views=VIEWS):
    s = bpy.context.scene; eye, at, fov = views[view]; A = lambda v: np.array([v[0], -v[2], v[1]]) * scale; cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in s.collection.objects: s.collection.objects.link(cam)
    from mathutils import Vector
    cam.data.angle = math.radians(fov); cam.data.clip_start = .005; e, t = Vector(A(eye)), Vector(A(at)); cam.location = e; cam.rotation_euler = (t - e).to_track_quat('-Z', 'Y').to_euler(); s.camera = cam; s.render.filepath = out; bpy.ops.render.render(write_still=True)

SMALL = {'q': ((2.2, 1.1, 3.4), (0, 0, 0), 34), 'r': ((-2.2, 1.2, -3.4), (0, 0, 0), 34), 's': ((4.2, .3, 0), (0, 0, 0), 32), 'f': ((0, .3, 4.2), (0, 0, 0), 32), 'b': ((0, .3, -4.2), (0, 0, 0), 32), 't': ((.01, 4.2, 0), (0, 0, 0), 32), 'u': ((1.6, -2.4, 3), (0, 0, 0), 32), 'c': ((1.0, .6, 1.7), (0, .12, .45), 34), 'e': ((-1.0, .7, -1.7), (0, .12, -.45), 34)}   # around the middle, in half-lengths
def pieces_of(what, d):
    """What to draw for the smaller models: [(arrays, move, turn, size)], the middle, the half-length."""
    import people, drones
    small = d > .5; A = lambda m: m.arrays(); W = lambda: A(people.scooter_wheel(d, small))
    if what in ('scooter', 'bike'): return [(A(people.scooter(d, small, what == 'scooter')), (0, 0, 0), 1)] + [(W(), (0, people.R, z), people.R) for z in (people.FRONT, people.BACK)], (0, .85, 0), 1.0
    if what == 'driver': return [(A(people.driver('sedan', d, small)), (0, 0, 0), 1)], (.37, .85, -.1), .6
    back = lambda a: (a[0] * [-1, 1, -1], a[1] * [-1, 1, -1]) + tuple(a[2:])   # drones face the other way
    if what == 'quad': p = A(drones.quad_prop(d, small)); return [(back(A(drones.quad(d, small))), (0, 0, 0), 1)] + [(p, (x * .08, .0225, z * .08), 1) for x in (1, -1) for z in (1, -1)], (0, .025, 0), .125
    p = A(drones.delivery_prop(d, small)); return [(back(A(drones.delivery(d, small))), (0, 0, 0), 1), (back(A(drones.parcel(d, small))), (0, 0, 0), 1)] + [(p, (x * .4, .098, z * .4), 1) for x in (1, -1) for z in (1, -1)], (0, -.12, 0), .75

if __name__ == '__main__':
    out, what = sys.argv[1:3]; views = (sys.argv[3] if len(sys.argv) > 3 else 'q,r,s,f').split(','); detail = float(sys.argv[4]) if len(sys.argv) > 4 else 1; w = int(sys.argv[5]) if len(sys.argv) > 5 else 900
    if what not in ('sedan', 'hatchback', 'pickup', 'van'):
        P_, mid, half = pieces_of(what, detail); setup(w, int(w * .75), 32); hue = {'scooter': 0x7e1b17, 'bike': 0x7e1b17, 'quad': 0xe06a10, 'delivery': 0xf07818, 'driver': 0x35506e}[what]; n = 0
        for a, at, size in P_: put('x', a[0] * size + at, a[1], a[2], a[5], hue, ground=what in ('scooter', 'bike')); n += len(a[5])
        print(what, n, 'triangles'); files = []; vs = {k: (np.array(e) * half + mid, np.array(t) * half + mid, f) for k, (e, t, f) in SMALL.items()}
        for v in views: f = f'{out[:-4]}-{v}.jpg'; shot(f, v, 1, vs); files.append(f)
        import cv2; im = [cv2.imread(f) for f in files]; k = 2 if len(im) > 1 else 1; im += [np.zeros_like(im[0])] * (-len(im) % k); cv2.imwrite(out, np.vstack([np.hstack(im[i:i + k]) for i in range(0, len(im), k)]), [1, 90]); sys.exit()
    import cars; t = time.time(); m = cars.CARS[what](detail, detail > .5); a = m.arrays(); P, N, M, U, G, T = a; print(what, len(T), 'triangles', round(time.time() - t, 1), 's'); names = list(parts.MATERIALS); c = np.bincount(M[T[:, 0]], minlength=len(names)); print({names[i]: int(c[i]) for i in np.argsort(-c)[:14]}, P.min(0).round(2), P.max(0).round(2))
    setup(w, int(w * .62)); put(what, P, N, M, T); car = getattr(cars, what.upper(), None)
    if car:
        wm = kit.Model(parts.MATERIALS, detail, detail > .5); parts.wheel(wm, car.name, car.R, .185); p, n, mt, _, _, t_ = wm.arrays(); print('wheel', len(t_))
        for z in car.axles:
            for s in (1, -1): f = np.array([s, 1, s]); put('w', p * f * car.R + [s * (car.hw - .115), car.R, z], n * f, mt, t_)
    files = []
    for v in views: f = f'{out[:-4]}-{v}.jpg'; shot(f, v); files.append(f)
    import cv2; im = [cv2.imread(f) for f in files]; k = 2 if len(im) > 1 else 1; im += [np.zeros_like(im[0])] * (-len(im) % k); cv2.imwrite(out, np.vstack([np.hstack(im[i:i + k]) for i in range(0, len(im), k)]), [1, 90])
