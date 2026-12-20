"""
Builds the player's quad: a realistic 5-inch freestyle FPV drone, modelled by script.

    blender -b --factory-startup -P unreal/art/drone/build_drone.py -- <out_dir> [--preview]

Writes to <out_dir>:
    drone_body.glb       everything that does not spin (frame, stack, camera, battery, motor stators)
    drone_rotor_cw.glb   motor bell + 5.1" tri-blade prop + nut, spins clockwise seen from above
    drone_rotor_ccw.glb  the mirror image, spins counter-clockwise
    drone_prop_disc.glb  the blur disc shown instead of the blades when they spin fast
    calibration.glb      a marker for checking the axes after import into Unreal
    drone_preview.png    (with --preview) a Cycles render to look at

Axes: X forward, Y left, Z up, metres. The body's origin is its centre of mass;
a rotor's origin is on its motor axis at the top of the arm.
Motors (as the flight core numbers them): 0 front-right CW, 1 rear-right CCW,
2 rear-left CW, 3 front-left CCW, at (+-0.08, +-0.08) m.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(ARGS[0] if ARGS else "drone_out")
PREVIEW = "--preview" in ARGS
os.makedirs(OUT, exist_ok=True)

ARM = 0.08  # motor offset from the centre along x and y (the flight core's armLength)
ARM_TOP = 0.007  # top of the 5 mm arms (bottom plate is 2 mm)
COM_Z = 0.02  # centre of mass height above the bottom of the frame
PROP_R = 0.065  # 5.1 inch
UPTILT = 25.0

# ---------------------------------------------------------------- scene


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


reset()
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
rng = np.random.default_rng(7)

# ---------------------------------------------------------------- textures


def image(name, rgba, non_color=False):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(rgba, dtype=np.float32).ravel())
    img.file_format = "PNG"
    img.pack()
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def carbon_textures(n=1024, tows=16):
    """2x2 twill weave: base colour and normal map, one tile = 32 mm."""
    t = n // tows
    y, x = np.mgrid[0:n, 0:n]
    ci, cj = x // t, y // t
    fx, fy = (x % t) / t, (y % t) / t
    warp = ((ci + cj) % 4) < 2
    across = np.where(warp, fy, fx)
    h = np.sin(np.pi * across) ** 0.6
    # fine fibre lines along each tow, a little random brightness per tow
    along = np.where(warp, fx, fy)
    fibres = 0.5 + 0.5 * np.sin(across * np.pi * 2 * 9 + rng.normal(0, 0.4, (tows, tows))[cj, ci] * 3)
    tow_tint = rng.normal(0, 0.15, (tows, tows))[cj, ci]
    sheen = np.where(warp, 1.0, 0.55)
    b = 0.012 + 0.03 * sheen * h * (0.75 + 0.25 * fibres) * (1 + tow_tint)
    b *= 1 - 0.15 * (np.abs(along - 0.5) > 0.47)
    base = np.stack([b, b * 1.02, b * 1.06, np.ones_like(b)], -1)
    hh = h + 0.08 * fibres
    gy, gx = np.gradient(hh)
    k = 6.0
    nx, ny, nz = -gx * k, -gy * k, np.ones_like(hh)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    normal = np.stack([(nx / ln + 1) / 2, (ny / ln + 1) / 2, (nz / ln + 1) / 2, np.ones_like(hh)], -1)
    return image("T_Carbon_Base", base), image("T_Carbon_Normal", normal, True)


def battery_texture(w=1024, h=512):
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w]).reshape(2, 1, 1)
    col = np.zeros((h, w, 4))
    col[..., :3] = 0.018
    col[..., 3] = 1
    band = (x + 0.35 * y > 0.55) & (x + 0.35 * y < 0.78)
    col[band, 0], col[band, 1], col[band, 2] = 0.85, 0.22, 0.02
    stripe = (x + 0.35 * y > 0.80) & (x + 0.35 * y < 0.83)
    col[stripe, :3] = 0.8
    # "printing": rows of short white bars, like small text
    for row in range(5):
        y0 = 0.18 + row * 0.1
        xs = 0.08
        while xs < 0.45:
            ln = rng.uniform(0.01, 0.05)
            m = (y > y0) & (y < y0 + (0.05 if row == 0 else 0.03)) & (x > xs) & (x < xs + ln)
            col[m, :3] = 0.85 if row else 0.95
            xs += ln + rng.uniform(0.006, 0.02)
    return image("T_Battery_Wrap", col)


def disc_texture(n=512, rgb=(0.05, 0.55, 0.95)):
    y, x = np.mgrid[0:n, 0:n]
    dx, dy = (x - n / 2 + 0.5) / (n / 2), (y - n / 2 + 0.5) / (n / 2)
    r = np.sqrt(dx * dx + dy * dy)
    a = np.arctan2(dy, dx)
    ghost = 0.12 * np.cos(1.5 * a) ** 8  # three faint blades left in the blur
    alpha = (0.10 + 0.20 * r ** 1.6 + ghost + 0.03 * np.sin(r * 60)) * (r < 0.985) * (r > 0.11)
    alpha = np.where((r > 0.955) & (r < 0.985), alpha + 0.12, alpha)  # the bright tip ring
    col = np.zeros((n, n, 4))
    col[..., 0], col[..., 1], col[..., 2] = rgb
    col[..., 3] = np.clip(alpha, 0, 1)
    return image("T_PropDisc", col)


# ---------------------------------------------------------------- materials


def material(name, color, metallic=0.0, roughness=0.5, alpha=1.0, coat=0.0, base_tex=None, normal_tex=None, alpha_tex=False):
    m = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        m.use_nodes = True  # always on from Blender 5
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    p.inputs["Alpha"].default_value = alpha
    if coat:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.12
    if base_tex:
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = base_tex
        nt.links.new(n.outputs["Color"], p.inputs["Base Color"])
        if alpha_tex:
            nt.links.new(n.outputs["Alpha"], p.inputs["Alpha"])
    if normal_tex:
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = normal_tex
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 0.6
        nt.links.new(n.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    if alpha < 1 or alpha_tex:
        m.surface_render_method = "BLENDED"
    return m


carbon_base, carbon_normal = carbon_textures()
M = {
    "carbon": material("M_Carbon", (0.03, 0.03, 0.032), 0.0, 0.42, coat=0.35, base_tex=carbon_base, normal_tex=carbon_normal),
    "alu_red": material("M_AluRed", (0.62, 0.035, 0.03), 1.0, 0.27),
    "alu_dark": material("M_AluDark", (0.055, 0.055, 0.06), 1.0, 0.3),
    "steel": material("M_Steel", (0.62, 0.62, 0.64), 1.0, 0.2),
    "copper": material("M_Copper", (0.93, 0.52, 0.32), 1.0, 0.3),
    "stator": material("M_Stator", (0.22, 0.22, 0.24), 0.8, 0.45),
    "prop": material("M_Prop", (0.04, 0.5, 0.92), 0.0, 0.18, alpha=0.8),
    "disc": material("M_PropDisc", (0.04, 0.5, 0.92), 0.0, 0.25, base_tex=disc_texture(), alpha_tex=True),
    "tpu": material("M_TPU", (0.018, 0.018, 0.018), 0.0, 0.68),
    "pcb": material("M_PCB", (0.012, 0.045, 0.028), 0.0, 0.35),
    "chip": material("M_Chip", (0.012, 0.012, 0.013), 0.0, 0.45),
    "gold": material("M_Gold", (1.0, 0.74, 0.36), 1.0, 0.25),
    "cam": material("M_CameraBody", (0.02, 0.02, 0.022), 0.6, 0.35),
    "glass": material("M_LensGlass", (0.004, 0.006, 0.01), 0.0, 0.04, coat=1.0),
    "wrap": material("M_BatteryWrap", (1, 1, 1), 0.0, 0.35, coat=0.4, base_tex=battery_texture()),
    "rubber": material("M_Rubber", (0.02, 0.02, 0.02), 0.0, 0.85),
    "strap_red": material("M_StrapRed", (0.6, 0.03, 0.03), 0.0, 0.7),
    "wire_red": material("M_WireRed", (0.65, 0.02, 0.02), 0.0, 0.35),
    "wire_black": material("M_WireBlack", (0.015, 0.015, 0.015), 0.0, 0.35),
    "xt60": material("M_XT60", (0.95, 0.72, 0.04), 0.0, 0.45),
    "white": material("M_WhitePlastic", (0.82, 0.82, 0.8), 0.0, 0.5),
    "red_plastic": material("M_RedPlastic", (0.55, 0.03, 0.03), 0.0, 0.4),
}

# ---------------------------------------------------------------- geometry helpers


def mesh_object(name, verts, faces, mat, smooth_angle=35):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob["smooth_angle"] = smooth_angle
    return ob


def bevel(ob, width, segments=2, angle=40):
    m = ob.modifiers.new("Bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle)
    m.harden_normals = False
    return ob


def prism(name, outline, z0, z1, mat, bev=0.0):
    """A flat shape (x, y outline, counter-clockwise) between heights z0 and z1."""
    n = len(outline)
    verts = [(x, y, z0) for x, y in outline] + [(x, y, z1) for x, y in outline]
    faces = [list(range(n))[::-1], list(range(n, 2 * n))]
    faces += [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    ob = mesh_object(name, verts, faces, mat)
    return bevel(ob, bev) if bev else ob


def box(name, c, size, mat, bev=0.0, rot=None):
    sx, sy, sz = (s / 2 for s in size)
    v = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz), (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    f = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
    ob = mesh_object(name, v, f, mat)
    ob.location = c
    if rot:
        ob.rotation_euler = rot
    return bevel(ob, bev) if bev else ob


def tube(name, r_in, r_out, z0, z1, mat, segs=48, c=(0, 0, 0), bev=0.0):
    """A cylinder along z (r_in = 0 for a solid one)."""
    v, f = [], []
    for z in (z0, z1):
        for r in ((r_out, r_in) if r_in > 0 else (r_out,)):
            for i in range(segs):
                a = 2 * math.pi * i / segs
                v.append((r * math.cos(a), r * math.sin(a), z))
    if r_in > 0:
        oi, ii, ot, it = 0, segs, 2 * segs, 3 * segs
        for i in range(segs):
            j = (i + 1) % segs
            f.append([oi + i, oi + j, ot + j, ot + i])  # outside
            f.append([ii + j, ii + i, it + i, it + j])  # inside
            f.append([oi + j, oi + i, ii + i, ii + j])  # bottom
            f.append([ot + i, ot + j, it + j, it + i])  # top
    else:
        b, t = 0, segs
        f.append(list(range(segs))[::-1])
        f.append(list(range(segs, 2 * segs)))
        for i in range(segs):
            j = (i + 1) % segs
            f.append([b + i, b + j, t + j, t + i])
    ob = mesh_object(name, v, f, mat)
    ob.location = c
    return bevel(ob, bev, angle=60) if bev else ob


def cylinder_between(name, p0, p1, r, mat, segs=16):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    ob = tube(name, 0, r, 0, d.length, mat, segs)
    ob.matrix_world = Matrix.Translation(p0) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return ob


def wire(name, points, r, mat):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = 3
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(points) - 1)
    for bp, p in zip(sp.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    cu.use_fill_caps = True
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    cu.materials.append(mat)
    ob["smooth_angle"] = 60
    return ob


def rounded_rect(w, h, r, segs=6, cx=0.0, cy=0.0):
    pts = []
    for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ox, oy = cx + qx * (w / 2 - r), cy + qy * (h / 2 - r)
        for i in range(segs + 1):
            a = math.radians(a0 + 90 * i / segs)
            pts.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return pts


def hull(points):
    pts = sorted(set(points))
    if len(pts) <= 2:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


# ---------------------------------------------------------------- the frame

MOTORS = [(ARM, -ARM, "CW"), (-ARM, -ARM, "CCW"), (-ARM, ARM, "CW"), (ARM, ARM, "CCW")]  # flight-core order
body = []

body.append(prism("BottomPlate", rounded_rect(0.100, 0.044, 0.007), 0.0, 0.002, M["carbon"], 0.0004))

# true-X unibody arm plate: a centre octagon and four arms that taper to round motor pads
ROOT_U, ROOT_W = 0.03, 0.0155
roots = []
for mx, my, _ in MOTORS:
    a = math.atan2(my, mx)
    ux, uy = math.cos(a), math.sin(a)
    wx, wy = -uy, ux
    c0 = (ROOT_U * ux + ROOT_W * wx, ROOT_U * uy + ROOT_W * wy)
    c1 = (ROOT_U * ux - ROOT_W * wx, ROOT_U * uy - ROOT_W * wy)
    roots += [c0, c1]
    pts = [c0, c1]
    for i in range(24):
        t = 2 * math.pi * i / 24
        pts.append((mx + 0.0145 * math.cos(t), my + 0.0145 * math.sin(t)))
    body.append(prism(f"Arm{len(body)}", hull(pts), 0.002, ARM_TOP, M["carbon"], 0.0006))
body.append(prism("ArmCentre", hull(roots), 0.002, ARM_TOP - 0.00005, M["carbon"], 0.0004))

for sx in (1, -1):
    for sy in (1, -1):
        body.append(tube("Standoff", 0, 0.0025, ARM_TOP, 0.032, M["alu_red"], 16, (sx * 0.035, sy * 0.0155, 0)))
        body.append(tube("Screw", 0, 0.0028, 0.034, 0.0355, M["steel"], 12, (sx * 0.035, sy * 0.0155, 0)))
body.append(prism("TopPlate", rounded_rect(0.095, 0.040, 0.006), 0.032, 0.034, M["carbon"], 0.0004))

# camera side plates and the camera
for sy in (1, -1):
    y0, y1 = sy * 0.0105, sy * 0.0125
    outline = [(0.026, 0.002), (0.052, 0.002), (0.057, 0.013), (0.053, 0.034), (0.026, 0.034)]
    v = [(x, y0, z) for x, z in outline] + [(x, y1, z) for x, z in outline]
    n = len(outline)
    f = [list(range(n)), list(range(n, 2 * n))[::-1]] + [[i, n + i, n + (i + 1) % n, (i + 1) % n] for i in range(n)]
    body.append(bevel(mesh_object("CamPlate", v, f, M["carbon"]), 0.0004))
    body.append(cylinder_between("CamScrew", (0.042, sy * 0.0125, 0.019), (0.042, sy * 0.0141, 0.019), 0.0021, M["steel"], 12))
tilt = Matrix.Translation((0.042, 0, 0.019)) @ Matrix.Rotation(math.radians(-UPTILT), 4, "Y")
cam_parts = [
    box("CamBody", (0, 0, 0), (0.019, 0.019, 0.019), M["cam"], 0.0012),
    tube("LensBarrel", 0, 0.0068, 0, 0.009, M["cam"], 32),
    tube("LensRing", 0.0052, 0.0062, 0.009, 0.0098, M["alu_dark"], 32),
    tube("LensGlass", 0, 0.0053, 0.0089, 0.0094, M["glass"], 32),
]
for p in cam_parts[1:]:
    p.matrix_world = Matrix.Translation((0.0095, 0, 0)) @ Matrix.Rotation(math.radians(90), 4, "Y")
for p in cam_parts:
    p.matrix_world = tilt @ p.matrix_world
body += cam_parts

# flight controller and ESC stack
for z0, name in ((0.0105, "ESC"), (0.0195, "FC")):
    body.append(box(name, (-0.004, 0, z0 + 0.0008), (0.036, 0.036, 0.0016), M["pcb"], 0.0003))
    for i in range(6 if name == "ESC" else 3):
        x = -0.016 + rng.uniform(0, 0.024)
        y = -0.012 + rng.uniform(0, 0.024)
        s = rng.uniform(0.003, 0.007)
        body.append(box("Chip", (x, y, z0 + 0.0021), (s, s, 0.001), M["chip"], 0.0002))
    for sy in (1, -1):
        for k in range(4):
            body.append(box("Pad", (-0.019 + k * 0.012, sy * 0.016, z0 + 0.0017), (0.004, 0.0025, 0.0002), M["gold"]))
for sx in (1, -1):
    for sy in (1, -1):
        body.append(tube("StackPost", 0, 0.0016, ARM_TOP, 0.0225, M["chip"], 10, (-0.004 + sx * 0.01525, sy * 0.01525, 0)))
body.append(cylinder_between("Capacitor", (-0.042, -0.011, 0.012), (-0.042, 0.011, 0.012), 0.005, M["wire_black"], 24))
body.append(cylinder_between("CapTop", (-0.042, 0.011, 0.012), (-0.042, 0.0122, 0.012), 0.0049, M["steel"], 24))

# motors: the parts that stay still (base, stator, windings)
for mx, my, _ in MOTORS:
    c = (mx, my, 0)
    body.append(tube("MotorBase", 0, 0.0135, ARM_TOP, 0.0105, M["alu_dark"], 40, c, 0.0005))
    body.append(tube("Stator", 0, 0.0108, 0.0105, 0.0222, M["stator"], 36, c))
    for k in range(12):
        a = 2 * math.pi * (k + 0.5) / 12
        body.append(box("Winding", (mx + 0.0095 * math.cos(a), my + 0.0095 * math.sin(a), 0.0165), (0.0042, 0.0034, 0.0118), M["copper"], 0.0008, (0, 0, a)))
    # motor wires under black heatshrink along the arm
    a = math.atan2(my, mx)
    ux, uy, wx, wy = math.cos(a), math.sin(a), -math.sin(a), math.cos(a)
    for k, w in enumerate((-0.0026, 0, 0.0026)):
        pts = [(0.024 * ux + w * wx, 0.024 * uy + w * wy, 0.0115), (0.04 * ux + w * wx, 0.04 * uy + w * wy, 0.0082), (0.09 * ux + w * wx, 0.09 * uy + w * wy, 0.0082), (0.099 * ux + w * wx, 0.099 * uy + w * wy, 0.009)]
        body.append(wire("MotorWire", pts, 0.0009, M["wire_black"]))
    body.append(cylinder_between("Heatshrink", (0.05 * ux, 0.05 * uy, 0.0084), (0.085 * ux, 0.085 * uy, 0.0084), 0.0042, M["wire_black"], 20))

# battery, pad and strap
body.append(box("BatteryPad", (0, 0, 0.0352), (0.07, 0.03, 0.0024), M["rubber"], 0.0005))
battery = box("Battery", (0, 0, 0.0545), (0.075, 0.035, 0.036), M["wrap"], 0.0025)
body.append(battery)
for name, c, s in (("StrapTop", (0, 0, 0.0731), (0.02, 0.037, 0.0012)), ("StrapUnder", (0, 0, 0.0312), (0.02, 0.03, 0.0012)), ("StrapL", (0, 0.0182, 0.052), (0.02, 0.0012, 0.042)), ("StrapR", (0, -0.0182, 0.052), (0.02, 0.0012, 0.042))):
    body.append(box(name, c, s, M["rubber"], 0.0003))
body.append(box("StrapGrip", (0, 0, 0.0739), (0.016, 0.03, 0.0006), M["strap_red"], 0.0002))
body.append(box("Buckle", (0, -0.012, 0.0742), (0.022, 0.008, 0.0025), M["chip"], 0.0006))
# XT60 leads: battery side and quad side, mated behind the frame
for sy, mat in ((0.004, M["wire_red"]), (-0.004, M["wire_black"])):
    body.append(wire("BatLead", [(-0.036, sy, 0.064), (-0.05, sy, 0.066), (-0.072, sy * 0.7, 0.05), (-0.094, sy * 0.6, 0.036)], 0.0021, mat))
    body.append(wire("FcLead", [(-0.03, sy, 0.0135), (-0.05, sy, 0.016), (-0.062, sy * 0.7, 0.03), (-0.066, sy * 0.6, 0.036)], 0.0021, mat))
body.append(box("XT60Female", (-0.073, 0, 0.036), (0.016, 0.0082, 0.0155), M["xt60"], 0.0008, (0, math.radians(8), 0)))
body.append(box("XT60Male", (-0.087, 0, 0.036), (0.014, 0.0082, 0.0155), M["xt60"], 0.0008, (0, math.radians(8), 0)))
body.append(box("BalancePlug", (-0.042, 0.012, 0.043), (0.006, 0.016, 0.005), M["white"], 0.0005))
for k in range(4):
    body.append(wire("BalanceWire", [(-0.0376, 0.006 + k * 0.0028, 0.06), (-0.043, 0.006 + k * 0.0028, 0.054), (-0.042, 0.006 + k * 0.0028, 0.046)], 0.0006, (M["wire_red"] if k == 0 else M["wire_black"])))

# antennas: VTX pagoda at the back, receiver whips in a V
body.append(box("AntennaMount", (-0.046, 0, 0.0375), (0.012, 0.022, 0.007), M["tpu"], 0.0015))
tip = Vector((-0.046, 0, 0.04)) + Vector((-0.55, 0, 0.83)).normalized() * 0.034
body.append(cylinder_between("VtxAntenna", (-0.046, 0, 0.04), tip, 0.0022, M["tpu"], 16))
body.append(cylinder_between("VtxCap", tip - Vector((-0.55, 0, 0.83)).normalized() * 0.004, tip + Vector((-0.55, 0, 0.83)).normalized() * 0.009, 0.0062, M["red_plastic"], 24))
for sy in (1, -1):
    d = Vector((-0.5, 0.55 * sy, 0.68)).normalized()
    p0 = Vector((-0.046, 0.007 * sy, 0.04))
    body.append(cylinder_between("RxTube", p0, p0 + d * 0.042, 0.0016, M["tpu"], 12))
    body.append(cylinder_between("RxWhip", p0 + d * 0.042, p0 + d * 0.056, 0.0006, M["white"], 8))

# ---------------------------------------------------------------- rotors


def blade(name, direction, z):
    """One prop blade along +x, for a prop spinning clockwise seen from above when direction = 1."""
    R, root = PROP_R, 0.0055
    pitch = 0.0889  # 3.5 inch
    stations = 28
    loop = 14
    verts, faces = [], []
    for i in range(stations):
        s = i / (stations - 1)
        r = root + (R - root) * (1 - (1 - s) ** 1.15)
        rho = r / R
        chord = 0.0105 + 0.0105 * math.sin(math.pi * min(1.0, rho / 0.9) ** 0.8)
        if rho > 0.8:
            chord *= math.sqrt(max(0.0, 1 - ((rho - 0.8) / 0.2) ** 2)) * 0.92 + 0.08
        if rho < 0.18:
            chord = 0.011
        twist = math.atan(pitch / (2 * math.pi * max(r, 0.009)))
        thick = 0.0016 * (1 - rho) + 0.0006
        u = Vector((0, -math.cos(twist), math.sin(twist)))  # trailing edge -> leading edge (leading edge leads, up)
        v = Vector((0, math.sin(twist), math.cos(twist)))
        sweep = 0.004 * rho ** 2  # tips swept back a little
        for k in range(loop * 2):
            if k < loop:  # upper surface, leading edge -> trailing edge
                t = k / (loop - 1)
                side = 1
            else:
                t = 1 - (k - loop) / (loop - 1)
                side = -1
            t = min(max(t, 0.0), 1.0)
            camber = 0.035 * chord * 4 * t * (1 - t)
            half = 0.5 * thick * (4 * t * (1 - t)) ** 0.55
            off = u * chord * (0.3 - t) - u * sweep + v * (camber + side * half)
            verts.append(Vector((r, 0, z)) + off)
    for i in range(stations - 1):
        a, b = i * loop * 2, (i + 1) * loop * 2
        for k in range(loop * 2):
            k2 = (k + 1) % (loop * 2)
            faces.append([a + k, a + k2, b + k2, b + k])
    faces.append(list(range(loop * 2))[::-1])
    last = (stations - 1) * loop * 2
    faces.append(list(range(last, last + loop * 2)))
    if direction < 0:
        verts = [Vector((p.x, -p.y, p.z)) for p in verts]
    return mesh_object(name, verts, faces, M["prop"], smooth_angle=50)


def rotor(direction):
    parts = []
    z = lambda abs_z: abs_z - ARM_TOP  # noqa: E731  (rotor parts sit on the arm top)
    parts.append(tube("BellSide", 0.0128, 0.0140, z(0.0118), z(0.0245), M["alu_dark"], 48))
    parts.append(tube("BellStripe", 0.0139, 0.01405, z(0.0158), z(0.0178), M["alu_red"], 48))
    parts.append(tube("BellRim", 0.0108, 0.0140, z(0.0233), z(0.025), M["alu_dark"], 48, bev=0.0004))
    parts.append(tube("BellHub", 0.0026, 0.0056, z(0.0233), z(0.025), M["alu_dark"], 32))
    for k in range(6):
        a = 2 * math.pi * k / 6
        parts.append(box("Spoke", (0.0082 * math.cos(a), 0.0082 * math.sin(a), z(0.0241)), (0.0062, 0.0024, 0.0017), M["alu_dark"], 0.0003, (0, 0, a)))
    parts.append(tube("Shaft", 0, 0.0025, z(0.0245), z(0.0335), M["steel"], 16))
    parts.append(tube("PropHub", 0.0025, 0.0068, z(0.025), z(0.0318), M["prop"], 32, bev=0.0005))
    parts.append(tube("Nut", 0.0025, 0.0052, z(0.0318), z(0.0352), M["alu_red"], 6, bev=0.0003))
    parts.append(tube("NutDome", 0, 0.0042, z(0.0352), z(0.0372), M["alu_red"], 24, bev=0.0012))
    for k in range(3):
        b = blade("Blade", direction, z(0.0284))
        b.matrix_world = Matrix.Rotation(2 * math.pi * k / 3, 4, "Z")
        parts.append(b)
    return parts


def prop_disc():
    segs, rings = 64, 2
    v, f, uv = [], [], []
    for ring, r in enumerate((0.0068, PROP_R)):
        for i in range(segs):
            a = 2 * math.pi * i / segs
            v.append((r * math.cos(a), r * math.sin(a), 0.0284 - ARM_TOP))
    for i in range(segs):
        j = (i + 1) % segs
        f.append([i, j, segs + j, segs + i])
    ob = mesh_object("PropDisc", v, f, M["disc"])
    me = ob.data
    lay = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            x, y, _ = me.vertices[me.loops[li].vertex_index].co
            lay.data[li].uv = (0.5 + x / (2 * PROP_R), 0.5 + y / (2 * PROP_R))
    return ob


# ---------------------------------------------------------------- finishing


def baked_mesh(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    me.transform(ob.matrix_world)
    return me


def box_uv(me, scale=0.032, bounds=None):
    """Planar projection along each face's main axis (scale = metres per texture tile)."""
    if "UVMap" in me.uv_layers:
        return
    lay = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if bounds:
                lo, size = bounds
                lay.data[li].uv = ((co[a] - lo[a]) / size[a], (co[b] - lo[b]) / size[b])
            else:
                lay.data[li].uv = (co[a] / scale, co[b] / scale)


def merge(name, objects, offset=(0, 0, 0)):
    """Bake every part (modifiers, transforms) into one mesh with one material slot per material."""
    bm = bmesh.new()
    mats = []
    for ob in objects:
        me = baked_mesh(ob)
        if ob.name.startswith("Battery") and "UVMap" not in me.uv_layers:
            vs = [v.co for v in me.vertices]
            lo = Vector([min(c[i] for c in vs) for i in range(3)])
            hi = Vector([max(c[i] for c in vs) for i in range(3)])
            box_uv(me, bounds=(lo, hi - lo))
        box_uv(me)
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        for p in me.polygons:
            p.material_index = remap[p.material_index] if remap else 0
        angle = math.radians(ob.get("smooth_angle", 35))
        for p in me.polygons:
            p.use_smooth = True
        bm2 = bmesh.new()
        bm2.from_mesh(me)
        for e in bm2.edges:
            e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > angle)
        bm2.to_mesh(me)
        bm2.free()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(offset))
    out = bpy.data.meshes.new(name)
    bm.to_mesh(out)
    bm.free()
    for m in mats:
        out.materials.append(m)
    ob = bpy.data.objects.new(name, out)
    bpy.context.scene.collection.objects.link(ob)
    for o in objects:
        bpy.data.objects.remove(o)
    return ob


def export(objects, filename):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, filename), export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
    print("wrote", filename)


body_ob = merge("DroneBody", body, (0, 0, -COM_Z))
cw = merge("RotorCW", rotor(1))
ccw = merge("RotorCCW", rotor(-1))
disc = merge("PropDisc", [prop_disc()])
marker = merge("Calibration", [box("X", (1, 0, 0), (0.2, 0.2, 0.2), M["white"]), box("Y", (0, 2, 0), (0.2, 0.2, 0.2), M["white"]), box("Z", (0, 0, 3), (0.2, 0.2, 0.2), M["white"])])

export([body_ob], "drone_body.glb")
export([cw], "drone_rotor_cw.glb")
export([ccw], "drone_rotor_ccw.glb")
export([disc], "drone_prop_disc.glb")
export([marker], "calibration.glb")

print("rotor origins (x, y, z) m, Blender axes:", [(mx, my, round(ARM_TOP - COM_Z, 4), d) for mx, my, d in MOTORS])
print("FPV lens (x, y, z) m:", tuple(round(c, 4) for c in (tilt @ Vector((0.0189, 0, 0)) - Vector((0, 0, COM_Z)))))

# ---------------------------------------------------------------- preview render

if PREVIEW:
    bpy.data.objects.remove(marker)
    disc.hide_render = True
    for i, (mx, my, d) in enumerate(MOTORS):
        src = cw if d == "CW" else ccw
        inst = bpy.data.objects.new(f"Rotor{i}", src.data)
        bpy.context.scene.collection.objects.link(inst)
        inst.location = (mx, my, ARM_TOP - COM_Z)
        inst.rotation_euler = (0, 0, i * 0.7)
    cw.hide_render = ccw.hide_render = True
    world = bpy.data.worlds.new("Sky")
    scene.world = world
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    sky = world.node_tree.nodes.new("ShaderNodeTexSky")
    sky.sun_elevation = math.radians(35)
    sky.sun_rotation = math.radians(140)
    world.node_tree.links.new(sky.outputs["Color"], world.node_tree.nodes["Background"].inputs["Color"])
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.35
    ground = bpy.data.objects.new("Ground", bpy.data.meshes.new("Ground"))
    ground.data.from_pydata([(-3, -3, -0.03), (3, -3, -0.03), (3, 3, -0.03), (-3, 3, -0.03)], [], [[0, 1, 2, 3]])
    ground.data.materials.append(material("M_Ground", (0.35, 0.33, 0.3), 0.0, 0.8))
    scene.collection.objects.link(ground)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.lens = 85
    scene.collection.objects.link(cam)
    cam.location = (0.38, 0.30, 0.22)
    cam.rotation_euler = (Vector((0, 0, 0.012)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == kind
                scene.cycles.device = "GPU"
                break
        except TypeError:
            pass
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    scene.view_settings.view_transform = "AgX"
    scene.render.filepath = os.path.join(OUT, "drone_preview.png")
    bpy.ops.render.render(write_still=True)
    print("wrote drone_preview.png")
