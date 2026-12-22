"""
Builds the village: runs layout.py (terrain, weightmaps, layout), then models every mesh the level needs.

    blender -b --factory-startup -P unreal/art/village/kit.py -- <out_dir>

Writes to <out_dir> (besides layout.py's files):
    house_<kit>.glb      one per building in layout.KIT (stone, concrete, shop houses and the church)
    wall_a.glb, wall_b.glb   3 m dry-stone terrace wall pieces
    cypress.glb, pole.glb
    wires.glb            every power cable of the layout, in place (put it at the level's origin)
    far.glb              the land around the landscape out to the coast and the mountains, in place

Mesh axes: X right, Y back, Z up, metres; a building's front faces -Y, which is Unreal's local +Y.
"In place" meshes use Blender X = Unreal X (north), Blender Y = -Unreal Y (west), so they land
where they belong when placed at Unreal's origin.

Material slots are named after the surfaces (stone, plaster, tiles, glass, ...); level.py gives
each one its Unreal material.
"""

import importlib.util
import math
import os
import sys
import zlib

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(ARGS[0] if ARGS else "village_out")
os.makedirs(OUT, exist_ok=True)

spec = importlib.util.spec_from_file_location("village_layout", os.path.join(HERE, "layout.py"))
L = importlib.util.module_from_spec(spec)
spec.loader.exec_module(L)

bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------------------------------------------------------------- materials (placeholders: Unreal assigns its own by slot name)

COLOURS = {
    "stone": (0.75, 0.62, 0.42), "ashlar": (0.78, 0.68, 0.5), "plaster": (0.85, 0.84, 0.8), "render": (0.8, 0.74, 0.62),
    "concrete": (0.55, 0.55, 0.53), "roughcon": (0.5, 0.5, 0.48), "tiles": (0.65, 0.25, 0.12), "drystone": (0.6, 0.55, 0.47),
    "glass": (0.02, 0.03, 0.04), "frame": (0.12, 0.12, 0.12), "alu": (0.7, 0.7, 0.7), "shutter_green": (0.15, 0.3, 0.2),
    "shutter_blue": (0.15, 0.3, 0.45), "iron": (0.06, 0.06, 0.06), "tank": (0.03, 0.03, 0.03), "solar": (0.05, 0.08, 0.15),
    "metal": (0.6, 0.6, 0.62), "wood": (0.35, 0.22, 0.12), "door_green": (0.12, 0.25, 0.18), "awning": (0.6, 0.12, 0.1),
    "sign": (0.85, 0.8, 0.7), "white": (0.9, 0.9, 0.88), "cypress": (0.1, 0.2, 0.1), "bark": (0.25, 0.2, 0.15),
    "pole": (0.55, 0.55, 0.52), "wire": (0.02, 0.02, 0.02), "far": (1, 1, 1), "soffit": (0.8, 0.78, 0.72),
    "block": (0.6, 0.6, 0.58), "paint": (0.85, 0.85, 0.85), "tyre": (0.03, 0.03, 0.03), "taillight": (0.5, 0.05, 0.04),
    "cloth_a": (0.85, 0.85, 0.82), "cloth_b": (0.6, 0.1, 0.1), "cloth_c": (0.12, 0.2, 0.5), "cloth_d": (0.6, 0.35, 0.45),
    "cloth_e": (0.75, 0.6, 0.2), "plastic": (0.85, 0.87, 0.84), "plastic_old": (0.7, 0.68, 0.6), "hay": (0.7, 0.58, 0.32),
    "patch_new": (0.06, 0.06, 0.065), "patch_old": (0.3, 0.3, 0.29),
}
MATS = {}


def mat(name):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        if bpy.app.version < (5, 0, 0):
            m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*COLOURS.get(name, (0.5, 0.5, 0.5)), 1)
        MATS[name] = m
    return MATS[name]


# ---------------------------------------------------------------- mesh building


def newell(pts):
    n = np.zeros(3)
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n += ((a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1]))
    ln = np.linalg.norm(n)
    return n / ln if ln > 0 else np.array([0, 0, 1.0])


class MB:
    """Collects faces (each with its own vertices: flat shading), material slots and UVs, then makes one mesh."""

    def __init__(self, uv_offset=(0.0, 0.0)):
        self.faces = []  # (points, material name, uvs)
        self.uvo = uv_offset

    def face(self, pts, m, uv=None):
        pts = [tuple(float(c) for c in p) for p in pts]
        if uv is None:
            n = newell(np.array(pts))
            ax = int(np.argmax(np.abs(n)))
            if ax == 0:
                uv = [((p[1] if n[0] > 0 else -p[1]), p[2]) for p in pts]
            elif ax == 1:
                uv = [((-p[0] if n[1] > 0 else p[0]), p[2]) for p in pts]
            else:
                uv = [(p[0], p[1] if n[2] > 0 else -p[1]) for p in pts]
        uv = [(u + self.uvo[0], v + self.uvo[1]) for u, v in uv]
        self.faces.append((pts, m, uv))

    def box(self, x0, x1, y0, y1, z0, z1, m, skip=()):
        c = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        sides = {"-z": (0, 3, 2, 1), "+z": (4, 5, 6, 7), "-y": (0, 1, 5, 4), "+y": (2, 3, 7, 6), "-x": (3, 0, 4, 7), "+x": (1, 2, 6, 5)}
        for k, idx in sides.items():
            if k not in skip:
                self.face([c[i] for i in idx], m)

    def cylinder(self, cx, cy, z0, z1, r0, m, segs=12, r1=None, caps=True, axis="z"):
        r1 = r0 if r1 is None else r1
        ring = [(math.cos(2 * math.pi * i / segs), math.sin(2 * math.pi * i / segs)) for i in range(segs)]

        def P(c, s, z, r):
            if axis == "z":
                return (cx + c * r, cy + s * r, z)
            if axis == "x":  # cx, cy are (y, z) of the axis; z0..z1 run along x
                return (z, cx + c * r, cy + s * r)
            return (cx + c * r, z, cy + s * r)  # axis y: cx, cy are (x, z)

        for i in range(segs):
            a, b = ring[i], ring[(i + 1) % segs]
            pts = [P(*a, z0, r0), P(*b, z0, r0), P(*b, z1, r1), P(*a, z1, r1)]
            arc = 2 * math.pi * max(r0, r1)
            u0, u1 = i / segs * arc, (i + 1) / segs * arc
            self.face(pts if axis != "y" else pts[::-1], m, uv=[(u0, z0), (u1, z0), (u1, z1), (u0, z1)])
        if caps:
            top = [P(c, s, z1, r1) for c, s in ring]
            bot = [P(c, s, z0, r0) for c, s in ring][::-1]
            if axis == "y":
                top, bot = top[::-1], bot[::-1]
            self.face(top, m)
            self.face(bot, m)

    def extend(self, other):
        self.faces.extend(other.faces)

    def build(self, name):
        verts, loops_v, starts, totals, mats, uvs = [], [], [], [], [], []
        slots = []
        for pts, m, uv in self.faces:
            if m not in slots:
                slots.append(m)
            starts.append(len(loops_v))
            totals.append(len(pts))
            for p in pts:
                loops_v.append(len(verts))
                verts.append(p)
            uvs.extend(uv)
            mats.append(slots.index(m))
        me = mesh_from_arrays(name, np.array(verts), np.array(loops_v), np.array(starts), np.array(totals))
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", np.array(uvs, dtype=np.float32).ravel())
        me.polygons.foreach_set("material_index", np.array(mats, dtype=np.int32))
        for m in slots:
            me.materials.append(mat(m))
        me.validate()
        me.update()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def mesh_from_arrays(name, verts, loop_verts, loop_starts, loop_totals):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", np.asarray(verts, dtype=np.float32).ravel())
    me.loops.add(len(loop_verts))
    me.loops.foreach_set("vertex_index", np.asarray(loop_verts, dtype=np.int32))
    me.polygons.add(len(loop_starts))
    me.polygons.foreach_set("loop_start", np.asarray(loop_starts, dtype=np.int32))
    if bpy.app.version < (4, 0, 0):
        me.polygons.foreach_set("loop_total", np.asarray(loop_totals, dtype=np.int32))
    return me


def export(ob, filename):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    kw = dict(filepath=os.path.join(OUT, filename), export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
    try:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color="ACTIVE")
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    print("KIT wrote", filename, len(ob.data.polygons), "faces")
    bpy.data.objects.remove(ob)


# ---------------------------------------------------------------- facades


class Facade:
    """A flat wall with openings. Coordinates in the wall's plane: u to the right, v up, d into the wall."""

    def __init__(self, mb, origin, right, width, height, wall_mat, depth=0.28, inner=None, clip=(0.0, 0.0), breaks=((), ())):
        self.mb = mb
        self.O = np.array(origin, dtype=float)
        self.R = np.array(right, dtype=float)
        self.U = np.array((0, 0, 1.0))
        self.N = np.cross(self.R, self.U)  # outward
        self.w, self.h = width, height
        self.m = wall_mat
        self.depth = depth
        self.openings = []
        # a wall with a room behind it: its inside face (material `inner`, or a list of (v0, v1, material)
        # bands, one per floor) at depth, between u = clip[0] and w - clip[1], where the side walls' inside faces meet it
        # (or a function of the point on that face); breaks: extra u and v lines where the finish may change
        self.inner = inner
        self.clip = clip
        self.breaks = breaks

    def inner_mat(self, v, u=None):
        if isinstance(self.inner, str):
            return self.inner
        if callable(self.inner):
            return self.inner(self.P(self.w / 2 if u is None else u, v, self.depth))
        for v0, v1, m in self.inner:
            if v0 - 1e-6 <= v < v1 + 1e-6:
                return m
        return self.inner[-1][2]

    def P(self, u, v, d=0.0):
        return self.O + self.R * u + self.U * v - self.N * d

    def quad(self, uv_pts, m, d=0.0):
        self.mb.face([self.P(u, v, d) for u, v in uv_pts], m)

    def fbox(self, u0, u1, v0, v1, d0, d1, m):
        """A box in wall coordinates (d0 < d1; negative d stands out of the wall)."""
        c = [self.P(u0, v0, d1), self.P(u1, v0, d1), self.P(u1, v0, d0), self.P(u0, v0, d0),
             self.P(u0, v1, d1), self.P(u1, v1, d1), self.P(u1, v1, d0), self.P(u0, v1, d0)]
        # each face's corners in cyclic order; the check below turns it to face outward
        for idx in ((0, 1, 2, 3), (4, 5, 6, 7), (3, 2, 6, 7), (1, 0, 4, 5), (0, 3, 7, 4), (2, 1, 5, 6)):
            pts = [c[i] for i in idx]
            n = newell(np.array(pts))
            centre = np.mean(pts, axis=0)
            box_c = np.mean(c, axis=0)
            if np.dot(n, centre - box_c) < 0:
                pts = pts[::-1]
            self.mb.face(pts, m)

    def add(self, u0, u1, v0, v1, kind="window", arch=False, **kw):
        self.openings.append(dict(u0=u0, u1=u1, v0=v0, v1=v1, kind=kind, arch=arch, **kw))

    def build(self):
        us = sorted({0.0, self.w, *[o["u0"] for o in self.openings], *[o["u1"] for o in self.openings]})
        vs = sorted({0.0, self.h, *[o["v0"] for o in self.openings], *[o["v1"] for o in self.openings]})
        if self.inner:
            us = sorted(set(us) | {self.clip[0], self.w - self.clip[1]})
            us = sorted(set(us) | {b for b in self.breaks[0] if 0 < b < self.w})
            vs = sorted(set(vs) | {b for b in self.breaks[1] if 0 < b < self.h})
            if isinstance(self.inner, list):
                vs = sorted(set(vs) | {b for band in self.inner for b in band[:2] if 0 < b < self.h})
        for a, b in zip(us, us[1:]):
            for c, d in zip(vs, vs[1:]):
                cu, cv = (a + b) / 2, (c + d) / 2
                if any(o["u0"] < cu < o["u1"] and o["v0"] < cv < o["v1"] for o in self.openings):
                    continue
                self.quad([(a, c), (b, c), (b, d), (a, d)], self.m)
                if self.inner and self.clip[0] - 1e-6 <= a and b <= self.w - self.clip[1] + 1e-6:
                    # the inside face looks the other way
                    self.quad([(a, c), (a, d), (b, d), (b, c)], self.inner_mat(cv, cu), d=self.depth)
        for o in self.openings:
            self.opening(o)

    def arc(self, o, n=10):
        r = (o["u1"] - o["u0"]) / 2
        uc = (o["u0"] + o["u1"]) / 2
        if o["arch"] == "pointed":
            # two arcs of radius 0.8 x the span, each centred on the far side's springing line
            span = o["u1"] - o["u0"]
            R = 0.8 * span
            a_end = math.acos((uc - (o["u0"] + R)) / R)
            rise = R * math.sin(a_end)
            vsp = o["v1"] - rise
            m = n // 2
            left = [(o["u0"] + R + R * math.cos(math.pi - (math.pi - a_end) * i / m), vsp + R * math.sin(math.pi - (math.pi - a_end) * i / m)) for i in range(m + 1)]
            right = [(2 * uc - p[0], p[1]) for p in left[::-1]][1:]
            return uc, vsp, rise, left + right
        vsp = o["v1"] - r
        return uc, vsp, r, [(uc + r * math.cos(math.pi - math.pi * i / n), vsp + r * math.sin(math.pi - math.pi * i / n)) for i in range(n + 1)]

    def spring(self, o):
        """The height where an opening's arch starts (its top if it has none)."""
        return self.arc(o)[1] if o["arch"] else o["v1"]

    def opening(self, o):
        u0, u1, v0, v1 = o["u0"], o["u1"], o["v0"], o["v1"]
        kind = o["kind"]
        D = self.depth if kind != "shop" or self.inner else 0.32
        dg = D * (0.75 if kind == "window" else 0.9)
        fill = o.get("fill", "glass")
        if fill in ("none", "open", "door_open"):
            dg = D  # an open hole through the wall (the belfry, the open houses' windows and doors)
        elif fill == "stained" or (self.inner and fill == "glass"):
            dg = D * 0.5
        # the outline of the opening, bottom-left first, counter-clockwise
        if o["arch"]:
            uc, vsp, r, arc = self.arc(o)
            # spandrels: fill the rectangle's corners above the arch (arc runs from the left spring over the top)
            half = len(arc) // 2
            self._polygon(arc[:half + 1] + [(u0, v1)])
            self._polygon(arc[half:] + [(u1, v1)])
            if self.inner:
                m_in = self.inner_mat(v1 - 0.01, (u0 + u1) / 2)
                self._polygon(arc[:half + 1] + [(u0, v1)], d=self.depth, m=m_in, flip=True)
                self._polygon(arc[half:] + [(u1, v1)], d=self.depth, m=m_in, flip=True)
            outline = [(u0, v0), (u1, v0)] + arc[::-1]
        else:
            outline = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        # reveals from the wall face to the glass or panel; with a room behind, on through the wall,
        # the inner half in the room's own finish
        n = len(outline)
        mid = D * 0.5 if self.inner else dg + 0.02
        for i in range(n):
            a, b = outline[i], outline[(i + 1) % n]
            e = min(mid, dg + 0.02)
            self.mb.face([self.P(a[0], a[1], 0), self.P(b[0], b[1], 0), self.P(b[0], b[1], e), self.P(a[0], a[1], e)], self.m)
            if self.inner:
                m = self.inner_mat(min(a[1], b[1]) + 0.01, (u0 + u1) / 2)
                self.mb.face([self.P(a[0], a[1], mid), self.P(b[0], b[1], mid), self.P(b[0], b[1], D), self.P(a[0], a[1], D)], m)
        # what fills it
        inner = [self.P(u, v, dg) for u, v in outline]
        if fill == "stained":
            # leaded glass, seen from both sides; its picture spans the opening once
            uvs = [((u - u0) / (u1 - u0), (v1 - v) / (v1 - v0)) for u, v in outline]
            self.mb.face(inner, "stained", uv=[(a - self.mb.uvo[0], b - self.mb.uvo[1]) for a, b in uvs])
            self.mb.face(inner[::-1], "stained", uv=[(a - self.mb.uvo[0], b - self.mb.uvo[1]) for a, b in uvs[::-1]])
            self._frame(o, outline, dg + 0.025)
        elif fill == "open":
            # casement leaves opened into the room: carved wooden shutters folded back against the reveals
            top = self.spring(o)
            half = (u1 - u0) / 2
            lm = o.get("leaf", "carved")
            self.fbox(u0, u0 + 0.045, v0 + 0.02, top - 0.02, D, D + half, lm)
            self.fbox(u1 - 0.045, u1, v0 + 0.02, top - 0.02, D, D + half, lm)
        elif fill == "door_open":
            # the door leaves swung into the room
            top = self.spring(o)
            lm = o.get("leaf", "wood")
            if u1 - u0 > 1.3:
                half = (u1 - u0) / 2
                self.fbox(u0, u0 + 0.06, v0 + 0.01, top - 0.02, D, D + half, lm)
                self.fbox(u1 - 0.06, u1, v0 + 0.01, top - 0.02, D, D + half, lm)
            else:
                self.fbox(u0, u0 + 0.06, v0 + 0.01, top - 0.02, D, D + (u1 - u0), lm)
        elif fill == "glass":
            self.mb.face(inner, "glass")
            self._frame(o, outline, dg)
            if self.inner:
                self.mb.face(inner[::-1], "glass")
        elif fill in ("door_green", "wood", "shutter_green", "shutter_blue", "metal", "alu"):
            self.mb.face([self.P(u, v, dg - 0.02) for u, v in outline], fill)
            if self.inner:
                self.mb.face([self.P(u, v, dg + 0.02) for u, v in outline][::-1], fill)
            if kind == "shop" and fill == "metal":
                # the roller shutter's slats: thin ribs
                for v in np.arange(v0 + 0.1, v1, 0.12):
                    self.fbox(u0, u1, v, v + 0.03, dg - 0.035, dg - 0.02, "metal")
        if kind == "window":
            # a stone sill standing out a little
            self.fbox(u0 - 0.06, u1 + 0.06, v0 - 0.07, v0, -0.06, 0.05, o.get("sill_mat", self.m))
            sh = o.get("shutters")
            if sh:
                top = v1 if not o["arch"] else v1 - (u1 - u0) / 2
                half = (u1 - u0) / 2
                self.fbox(u0 - half - 0.02, u0 - 0.02, v0, top, -0.05, -0.01, sh)
                self.fbox(u1 + 0.02, u1 + half + 0.02, v0, top, -0.05, -0.01, sh)
            ac = o.get("ac")
            if ac:
                # an air conditioner hung beside the window
                au = u1 + 0.35
                if au + 0.85 < self.w:
                    self.fbox(au, au + 0.8, v0 + 0.2, v0 + 0.75, -0.3, 0.0, "white")
        if kind == "shop" and o.get("awning"):
            a = self.P(u0 - 0.2, v1 + 0.15, 0)
            b = self.P(u1 + 0.2, v1 + 0.15, 0)
            c = self.P(u1 + 0.2, v1 - 0.45, -1.3)
            d = self.P(u0 - 0.2, v1 - 0.45, -1.3)
            self.mb.face([a, b, c, d][::-1], o["awning"])
            self.mb.face([a, b, c, d], o["awning"])
        if kind == "shop" and o.get("sign"):
            self.fbox(u0, u1, v1 + 0.3, v1 + 0.95, -0.12, 0.0, o["sign"])

    def _polygon(self, pts, d=0.0, m=None, flip=False):
        pts = self._ccw(pts)
        if flip:
            pts = pts[::-1]
        self.mb.face([self.P(u, v, d) for u, v in pts], m or self.m)

    @staticmethod
    def _ccw(pts):
        area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
        return pts if area > 0 else pts[::-1]

    def _frame(self, o, outline, dg):
        u0, u1, v0, v1 = o["u0"], o["u1"], o["v0"], o["v1"]
        fm = o.get("frame", "frame")
        t = 0.06
        top = v1 if not o["arch"] else v1 - (u1 - u0) / 2
        self.fbox(u0, u0 + t, v0, top, dg - 0.05, dg, fm)
        self.fbox(u1 - t, u1, v0, top, dg - 0.05, dg, fm)
        self.fbox(u0, u1, v0, v0 + t, dg - 0.05, dg, fm)
        if not o["arch"]:
            self.fbox(u0, u1, v1 - t, v1, dg - 0.05, dg, fm)
        if u1 - u0 > 0.9:
            uc = (u0 + u1) / 2
            self.fbox(uc - t / 2, uc + t / 2, v0, top, dg - 0.05, dg, fm)
        if o["kind"] == "window" and top - v0 > 1.4:
            vt = v0 + (top - v0) * 0.68
            self.fbox(u0, u1, vt - t / 2, vt + t / 2, dg - 0.05, dg, fm)


# ---------------------------------------------------------------- roofs


def hipped_roof(mb, w, d, zt, overhang=0.55, pitch=24.0):
    a, b = w / 2 + overhang, d / 2 + overhang
    rise = min(a, b) * math.tan(math.radians(pitch))
    zr = zt + rise
    x0, x1, y0, y1 = -a, a, -b, b
    if a >= b:
        r0, r1 = (-(a - b), 0.0), ((a - b), 0.0)
        faces = [
            ([(x0, y0, zt), (x1, y0, zt), (*r1, zr), (*r0, zr)], (1, 0, 0)),
            ([(x1, y1, zt), (x0, y1, zt), (*r0, zr), (*r1, zr)], (-1, 0, 0)),
            ([(x0, y1, zt), (x0, y0, zt), (*r0, zr)], (0, -1, 0)),
            ([(x1, y0, zt), (x1, y1, zt), (*r1, zr)], (0, 1, 0)),
        ]
    else:
        r0, r1 = (0.0, -(b - a)), (0.0, (b - a))
        faces = [
            ([(x0, y0, zt), (x1, y0, zt), (*r0, zr)], (1, 0, 0)),
            ([(x1, y1, zt), (x0, y1, zt), (*r1, zr)], (-1, 0, 0)),
            ([(x0, y1, zt), (x0, y0, zt), (*r0, zr), (*r1, zr)], (0, -1, 0)),
            ([(x1, y0, zt), (x1, y1, zt), (*r1, zr), (*r0, zr)], (0, 1, 0)),
        ]
    for pts, eave in faces:
        roof_face(mb, pts, eave)
    # the eave's edge and the soffit under the overhang
    t = 0.14
    for p, q in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        mb.face([(p[0], p[1], zt - t), (q[0], q[1], zt - t), (q[0], q[1], zt), (p[0], p[1], zt)], "tiles")
    mb.face([(x0, y0, zt - t), (x0, y1, zt - t), (x1, y1, zt - t), (x1, y0, zt - t)], "soffit")
    return zr


def roof_face(mb, pts, eave):
    """A tiled slope: UVs run along the eave (u) and up the slope (v), in metres."""
    P = np.array(pts, dtype=float)
    e = np.array(eave, dtype=float)
    n = newell(P)
    s = np.cross(n, e)  # up the slope
    s /= np.linalg.norm(s)
    uv = [(float(p @ e), float(p @ s)) for p in P]
    mb.face(pts, "tiles", uv=uv)


def gable_roof(mb, w, d, zt, overhang=0.5, pitch=28.0, wall_mat="stone"):
    """Ridge along y. Returns the ridge height."""
    a, b = w / 2 + overhang, d / 2 + overhang
    rise = (w / 2) * math.tan(math.radians(pitch))
    zr = zt + rise
    zo = zt - overhang * math.tan(math.radians(pitch))
    roof_face(mb, [(-a, b, zo), (-a, -b, zo), (0, -b, zr), (0, b, zr)], (0, -1, 0))
    roof_face(mb, [(a, -b, zo), (a, b, zo), (0, b, zr), (0, -b, zr)], (0, 1, 0))
    for pts in ([(-a, -b, zo - 0.15), (0, -b, zr - 0.15), (0, -b, zr), (-a, -b, zo)], [(0, -b, zr - 0.15), (a, -b, zo - 0.15), (a, -b, zo), (0, -b, zr)],
                [(0, b, zr - 0.15), (-a, b, zo - 0.15), (-a, b, zo), (0, b, zr)], [(a, b, zo - 0.15), (0, b, zr - 0.15), (0, b, zr), (a, b, zo)]):
        mb.face(pts, "tiles")
        mb.face(pts[::-1], "tiles")
    # undersides
    mb.face([(-a, -b, zo - 0.15), (-a, b, zo - 0.15), (0, b, zr - 0.15), (0, -b, zr - 0.15)], "soffit")
    mb.face([(a, b, zo - 0.15), (a, -b, zo - 0.15), (0, -b, zr - 0.15), (0, b, zr - 0.15)], "soffit")
    # the gable ends: stone triangles
    for y, flip in ((-d / 2, False), (d / 2, True)):
        tri = [(-w / 2, y, zt), (w / 2, y, zt), (0, y, zr - 0.2)]
        mb.face(tri if not flip else tri[::-1], wall_mat)
    return zr


def prism(mb, bot, top, side_mats, top_mat, bot_mat=None):
    """A solid between two quads (corners counter-clockwise seen from above): sides i = bot[i]..bot[i+1]."""
    for i in range(4):
        j = (i + 1) % 4
        mb.face([bot[i], bot[j], top[j], top[i]], side_mats[i] if isinstance(side_mats, (list, tuple)) else side_mats)
    mb.face(list(top), top_mat)
    if bot_mat:
        mb.face(list(bot)[::-1], bot_mat)


def laundry(mb, x0, x1, y, z, rng):
    """A clothes line between two posts, hung with the washing."""
    for x in (x0, x1):
        mb.box(x - 0.025, x + 0.025, y - 0.025, y + 0.025, z, z + 1.8, "metal")
    top = z + 1.75
    mb.box(x0, x1, y - 0.006, y + 0.006, top - 0.012, top, "wire")
    # pieces of every size, mostly pale, hanging a little crooked and swaying off the line; big even
    # squares of strong colour read as flags
    x = x0 + 0.1
    while x < x1 - 0.3:
        xe = min(x + float(rng.uniform(0.22, 0.75)), x1 - 0.08)
        ch = float(rng.uniform(0.3, 0.95))
        c = str(rng.choice(["cloth_a", "cloth_a", "cloth_a", "cloth_b", "cloth_c", "cloth_d", "cloth_e"]))
        sway = float(rng.uniform(-0.12, 0.12))
        tilt = float(rng.uniform(-0.06, 0.06))
        pts = [(x, y + sway, top - ch - tilt), (xe, y + sway, top - ch + tilt), (xe, y, top - 0.02), (x, y, top - 0.02)]
        mb.face(pts, c)
        mb.face(pts[::-1], c)
        x = xe + float(rng.uniform(0.02, 0.35))


def dish(mb, x, y, z):
    """A satellite dish on a short post, looking south (-y)."""
    mb.box(x - 0.04, x + 0.04, y - 0.04, y + 0.04, z, z + 0.9, "metal")
    mb.cylinder(x, z + 1.05, y - 0.05, y + 0.12, 0.42, "white", segs=14, r1=0.1, axis="y")


def flat_roof(mb, w, d, zt, rng, roof_mat="roughcon", parapet=0.9, tanks=2, solar=True, rebar=False, wall_mat="plaster",
              wash=False, dishes=0):
    mb.box(-w / 2, w / 2, -d / 2, d / 2, zt - 0.25, zt, roof_mat)
    if wash and w > 5:
        # the washing along the back parapet, the tanks kept off it
        x0 = -w / 2 + 0.8
        laundry(mb, x0, x0 + min(w - 1.6, float(rng.uniform(3.0, 6.5))), d / 2 - 0.6, zt, rng)
    for k in range(dishes):
        dish(mb, rng.uniform(-w / 2 + 0.8, w / 2 - 0.8), -d / 2 + 0.7, zt)
    t = 0.2
    if parapet:
        for x0, x1, y0, y1 in ((-w / 2, w / 2, -d / 2, -d / 2 + t), (-w / 2, w / 2, d / 2 - t, d / 2),
                               (-w / 2, -w / 2 + t, -d / 2 + t, d / 2 - t), (w / 2 - t, w / 2, -d / 2 + t, d / 2 - t)):
            mb.box(x0, x1, y0, y1, zt, zt + parapet, wall_mat, skip=("-z",))
    for i in range(tanks):
        x = rng.uniform(-w / 2 + 1.2, w / 2 - 1.2)
        y = rng.uniform(0, d / 2 - (2.0 if wash else 1.2))
        mb.cylinder(x, y, zt, zt + 1.25, 0.55, "tank", segs=14)
        mb.cylinder(x, y, zt + 1.25, zt + 1.32, 0.2, "tank", segs=10)
    if solar:
        # a solar water heater: a tilted panel with its tank above, facing the front
        x = rng.uniform(-w / 2 + 1.6, w / 2 - 1.6)
        y = rng.uniform(-d / 2 + 1.5, 0)
        a, h = 1.0, 0.9
        mb.face([(x - a, y - 0.5, zt + 0.25), (x + a, y - 0.5, zt + 0.25), (x + a, y + 0.6, zt + h), (x - a, y + 0.6, zt + h)], "solar")
        mb.face([(x - a, y + 0.6, zt + h), (x + a, y + 0.6, zt + h), (x + a, y - 0.5, zt + 0.25), (x - a, y - 0.5, zt + 0.25)], "metal")
        mb.cylinder(y + 0.85, zt + h + 0.15, x - a, x + a, 0.24, "metal", segs=10, axis="x")
        for xx in (x - a + 0.1, x + a - 0.1):
            mb.box(xx - 0.03, xx + 0.03, y + 0.55, y + 0.95, zt, zt + h + 0.05, "metal")
    if rebar:
        columns(mb, w, d, zt, 0.0, rebar_len=1.1)


def columns(mb, w, d, z0, height, rebar_len=1.1):
    """Concrete columns at the corners and along the sides, with rebar sticking out of their tops."""
    xs = np.linspace(-w / 2 + 0.2, w / 2 - 0.2, max(2, int(round(w / 4.5)) + 1))
    ys = np.linspace(-d / 2 + 0.2, d / 2 - 0.2, max(2, int(round(d / 4.5)) + 1))
    for x in xs:
        for y in ys:
            if x not in (xs[0], xs[-1]) and y not in (ys[0], ys[-1]):
                continue
            if height > 0:
                mb.box(x - 0.17, x + 0.17, y - 0.17, y + 0.17, z0, z0 + height, "roughcon", skip=("-z",))
            top = z0 + height
            if rebar_len <= 0:
                continue
            for dx, dy in ((-0.1, -0.1), (0.1, -0.1), (0.1, 0.1), (-0.1, 0.1)):
                lean = 0.06 * np.sign(dx)
                bx, by = x + dx, y + dy
                mb.face([(bx - 0.008, by, top), (bx + 0.008, by, top), (bx + 0.008 + lean, by, top + rebar_len), (bx - 0.008 + lean, by, top + rebar_len)], "iron")
                mb.face([(bx + 0.008 + lean, by, top + rebar_len), (bx + 0.008, by, top), (bx - 0.008, by, top), (bx - 0.008 + lean, by, top + rebar_len)], "iron")
                mb.face([(bx, by - 0.008, top), (bx, by + 0.008, top), (bx + lean, by + 0.008, top + rebar_len), (bx + lean, by - 0.008, top + rebar_len)], "iron")
                mb.face([(bx + lean, by + 0.008, top + rebar_len), (bx, by + 0.008, top), (bx, by - 0.008, top), (bx + lean, by - 0.008, top + rebar_len)], "iron")


def balcony(mb, f, u0, u1, v, depth=1.25, rail="iron"):
    """A cantilevered slab with an iron railing, on facade f at height v."""
    f.fbox(u0, u1, v - 0.18, v, -depth, 0, "roughcon")
    top = v + 1.0
    f.fbox(u0, u1, top - 0.05, top, -depth, -depth + 0.05, rail)
    for u in np.arange(u0 + 0.06, u1, 0.13):
        f.fbox(u, u + 0.018, v, top, -depth, -depth + 0.018, rail)
    for side_u in (u0, u1 - 0.05):
        f.fbox(side_u, side_u + 0.05, top - 0.05, top, -depth, 0, rail)
        for dd in np.arange(-depth + 0.13, 0, 0.13):
            f.fbox(side_u + 0.016, side_u + 0.034, v, top, dd, dd + 0.018, rail)


# ---------------------------------------------------------------- buildings


def plinth(mb, w, d, m, depth=6.0, grow=0.12):
    mb.box(-w / 2 - grow, w / 2 + grow, -d / 2 - grow, d / 2 + grow, -depth, 0.08, m, skip=("-z",))


def facades(mb, w, d, z0, height, m):
    """The four walls of a block, front first: (facade, along-width). Front faces -y."""
    return [
        Facade(mb, (-w / 2, -d / 2, z0), (1, 0, 0), w, height, m),
        Facade(mb, (w / 2, -d / 2, z0), (0, 1, 0), d, height, m),
        Facade(mb, (w / 2, d / 2, z0), (-1, 0, 0), w, height, m),
        Facade(mb, (-w / 2, d / 2, z0), (0, -1, 0), d, height, m),
    ]


def stone_house(name, w, d, floors, rng):
    mb = MB((rng.uniform(0, 2), rng.uniform(0, 2)))
    fh = 4.0
    H = fh * floors
    plinth(mb, w, d, "stone")
    shutter = "shutter_green" if rng.random() < 0.6 else "shutter_blue"
    fs = facades(mb, w, d, 0.08, H, "stone")
    front, right, back, left = fs
    for fl in range(floors):
        v = fl * fh
        if fl == 0:
            # the arched front door in the middle, a window either side
            front.add(w / 2 - 0.75, w / 2 + 0.75, v, v + 3.2, kind="door", arch=True, fill="door_green" if shutter == "shutter_green" else "wood")
            for u in (w / 2 - 3.4, w / 2 + 2.2):
                front.add(u, u + 1.2, v + 0.9, v + 3.0, arch=True, shutters=shutter)
        else:
            # the triple-arched window of the central hall, over a little balcony
            cw = 0.95
            for k in (-1, 0, 1):
                uc = w / 2 + k * (cw + 0.18)
                front.add(uc - cw / 2, uc + cw / 2, v + 0.6, v + 3.4, arch=True)
            balcony(mb, front, w / 2 - 1.9, w / 2 + 1.9, v + 0.6, depth=0.9)
            for u in (1.0, w - 2.2):
                front.add(u, u + 1.2, v + 0.9, v + 3.0, arch=True, shutters=shutter)
        for f, length in ((right, d), (left, d), (back, w)):
            n = max(1, int(length / 4.2))
            for k in range(n):
                u = (k + 0.5) * length / n - 0.6
                if rng.random() < 0.85:
                    f.add(u, u + 1.2, v + 0.9, v + 3.0, arch=rng.random() < 0.6, shutters=shutter if rng.random() < 0.7 else None, ac="ac" if rng.random() < 0.12 else None)
    for f in fs:
        f.build()
    # a cornice under the roof
    mb.box(-w / 2 - 0.12, w / 2 + 0.12, -d / 2 - 0.12, d / 2 + 0.12, H + 0.08 - 0.25, H + 0.08, "stone", skip=("-z",))
    hipped_roof(mb, w, d, H + 0.08)
    return mb.build(name)


def concrete_house(name, w, d, floors, rng, finish="plaster", unfinished=0, shop=False, rebar=False):
    mb = MB((rng.uniform(0, 2), rng.uniform(0, 2)))
    fh = 3.05
    plinth(mb, w, d, "roughcon")
    H = fh * floors
    fs = facades(mb, w, d, 0.08, H, finish)
    front, right, back, left = fs
    shutter = rng.choice(["shutter_green", "alu", "shutter_blue"])
    for fl in range(floors):
        v = fl * fh
        if fl == 0 and shop:
            n = max(2, int(w / 4.5))
            for k in range(n):
                u0 = 0.4 + k * (w - 0.8) / n + 0.15
                u1 = 0.4 + (k + 1) * (w - 0.8) / n - 0.15
                fill = "metal" if rng.random() < 0.45 else "glass"
                front.add(u0, u1, v + 0.1, v + 2.7, kind="shop", fill=fill, awning=rng.choice(["awning", "shutter_green", None]), sign=rng.choice(["sign", "white", "awning"]))
        elif fl == 0:
            front.add(w / 2 - 0.55, w / 2 + 0.55, v + 0.1, v + 2.3, kind="door", fill=rng.choice(["metal", "door_green", "wood"]))
            if w > 11:
                front.add(0.8, 3.6, v + 0.1, v + 2.5, kind="shop", fill="metal")
            else:
                front.add(1.0, 2.4, v + 0.9, v + 2.3, shutters=shutter if rng.random() < 0.4 else None)
            front.add(w - 2.4, w - 1.0, v + 0.9, v + 2.3, ac="ac" if rng.random() < 0.3 else None)
        else:
            if rng.random() < 0.8:
                balcony(mb, front, 0.6, w - 0.6, v + 0.02, depth=rng.uniform(1.1, 1.6))
                front.add(w / 2 - 1.3, w / 2 + 1.3, v + 0.1, v + 2.3, kind="door", fill="glass")
            else:
                front.add(w / 2 - 0.8, w / 2 + 0.8, v + 0.9, v + 2.3)
            front.add(0.9, 2.3, v + 0.9, v + 2.3, shutters=shutter if rng.random() < 0.35 else None, ac="ac" if rng.random() < 0.35 else None)
            front.add(w - 2.3, w - 0.9, v + 0.9, v + 2.3, ac="ac" if rng.random() < 0.2 else None)
        for f, length in ((right, d), (left, d), (back, w)):
            n = max(1, int(length / 3.8))
            for k in range(n):
                u = (k + 0.5) * length / n - 0.65
                if rng.random() < 0.8:
                    f.add(u, u + 1.3, v + 0.9, v + 2.3, fill="glass" if rng.random() < 0.8 else shutter, ac="ac" if rng.random() < 0.15 else None)
    for f in fs:
        f.build()
    # the floor slabs show as bands
    for fl in range(1, floors + 1):
        z = 0.08 + fl * fh
        mb.box(-w / 2 - 0.04, w / 2 + 0.04, -d / 2 - 0.04, d / 2 + 0.04, z - 0.22, z, "roughcon", skip=("-z", "+z"))
    zt = 0.08 + H
    if unfinished:
        # an open floor of bare columns under a slab, rebar waiting on top for the next one
        mb.box(-w / 2, w / 2, -d / 2, d / 2, zt - 0.22, zt, "roughcon", skip=("-z",))
        columns(mb, w, d, zt, fh - 0.25, rebar_len=0)
        flat_roof(mb, w, d, zt + fh, rng, parapet=0, tanks=int(rng.integers(1, 3)), solar=False, rebar=True,
                  wash=rng.random() < 0.5, dishes=int(rng.random() < 0.5))
    else:
        flat_roof(mb, w, d, zt, rng, tanks=int(rng.integers(2, 5)), solar=rng.random() < 0.7, rebar=rebar, wall_mat=finish,
                  wash=rng.random() < 0.6, dishes=int(rng.integers(0, 3)))
    return mb.build(name)


def church(name, rng):
    mb = MB()
    w, d, H = 12.0, 20.0, 9.0
    plinth(mb, w, d + 4, "ashlar")
    fs = facades(mb, w, d, 0.08, H, "ashlar")
    front, right, back, left = fs
    front.add(w / 2 - 1.25, w / 2 + 1.25, 0.0, 4.6, kind="door", arch=True, fill="wood")
    front.add(w / 2 - 0.9, w / 2 + 0.9, 5.6, 8.2, arch=True)
    for f in (right, left):
        for k in range(4):
            u = 2.5 + k * 4.5
            f.add(u, u + 1.1, 3.0, 6.8, arch=True)
    back.add(w / 2 - 0.6, w / 2 + 0.6, 4.0, 7.0, arch=True)
    for f in fs:
        f.build()
    gable_roof(mb, w, d, H + 0.08, wall_mat="ashlar")
    # a cross on the front gable
    rise = (w / 2) * math.tan(math.radians(28))
    zr = H + 0.08 + rise
    mb.box(-0.06, 0.06, -d / 2 - 0.05, -d / 2 + 0.07, zr - 0.1, zr + 1.3, "iron")
    mb.box(-0.45, 0.45, -d / 2 - 0.05, -d / 2 + 0.07, zr + 0.75, zr + 0.87, "iron")
    # the bell tower at the front right corner
    tx0, tx1 = w / 2 - 0.2, w / 2 + 3.8
    ty0, ty1 = -d / 2 - 1.2, -d / 2 + 2.8
    TH = 18.0
    tw = tx1 - tx0
    tf = [
        Facade(mb, (tx0, ty0, 0.08), (1, 0, 0), tw, TH, "ashlar"),
        Facade(mb, (tx1, ty0, 0.08), (0, 1, 0), ty1 - ty0, TH, "ashlar"),
        Facade(mb, (tx1, ty1, 0.08), (-1, 0, 0), tw, TH, "ashlar"),
        Facade(mb, (tx0, ty1, 0.08), (0, -1, 0), ty1 - ty0, TH, "ashlar"),
    ]
    for f in tf:
        f.add(tw / 2 - 0.85, tw / 2 + 0.85, 13.4, 16.8, arch=True, fill="none")
        f.add(tw / 2 - 0.3, tw / 2 + 0.3, 7.0, 8.6, arch=True)
    for f in tf:
        f.depth = 0.6
        f.build()
    # inside the belfry: a dark floor and a bell
    mb.box(tx0 + 0.3, tx1 - 0.3, ty0 + 0.3, ty1 - 0.3, 13.2, 13.48, "roughcon")
    mb.cylinder((tx0 + tx1) / 2, (ty0 + ty1) / 2, 14.6, 15.8, 0.55, "metal", segs=12, r1=0.3)
    # the belfry's inner walls, seen through the arches
    inner = MB()
    inner.box(tx0 + 0.6, tx1 - 0.6, ty0 + 0.6, ty1 - 0.6, 13.48, TH + 0.08 - 0.3, "ashlar", skip=("-z",))
    for pts, m, uv in inner.faces:
        mb.faces.append((pts[::-1], m, uv[::-1]))
    mb.box(tx0 - 0.15, tx1 + 0.15, ty0 - 0.15, ty1 + 0.15, TH + 0.08 - 0.3, TH + 0.08, "ashlar", skip=("-z",))
    # a pyramid roof and its cross
    cx, cy = (tx0 + tx1) / 2, (ty0 + ty1) / 2
    zt, top = TH + 0.08, TH + 0.08 + 3.2
    a = tw / 2 + 0.3
    corners = [(cx - a, cy - a, zt), (cx + a, cy - a, zt), (cx + a, cy + a, zt), (cx - a, cy + a, zt)]
    for i, eave in enumerate(((1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0))):
        roof_face(mb, [corners[i], corners[(i + 1) % 4], (cx, cy, top)], eave)
    mb.box(cx - 0.06, cx + 0.06, cy - 0.06, cy + 0.06, top - 0.1, top + 1.6, "iron")
    mb.box(cx - 0.5, cx + 0.5, cy - 0.06, cy + 0.06, top + 0.95, top + 1.07, "iron")
    return mb.build(name)


def mosque(name, rng):
    """A small village mosque: a prayer hall with a white dome on a drum, and a slender white minaret
    with a balcony and a pointed cap at its front right corner. Front faces -y."""
    mb = MB()
    w, d, H = 13.0, 12.0, 6.5
    plinth(mb, w, d, "ashlar")
    fs = facades(mb, w, d, 0.08, H, "ashlar")
    front, right, back, left = fs
    front.add(w / 2 - 1.1, w / 2 + 1.1, 0.0, 3.6, kind="door", arch=True, fill="wood")
    for u in (1.6, w - 3.0):
        front.add(u, u + 1.4, 1.2, 4.6, arch=True)
    for f, length in ((right, d), (left, d), (back, w)):
        for k in range(3):
            u = (k + 0.5) * length / 3 - 0.7
            f.add(u, u + 1.4, 1.2, 4.6, arch=True)
    for f in fs:
        f.build()
    zt = H + 0.08
    flat_roof(mb, w, d, zt, rng, roof_mat="roughcon", parapet=0.7, tanks=0, solar=False, wall_mat="ashlar")
    # the dome: a drum, then rings up a hemisphere
    R = 3.9
    mb.cylinder(0, 0.5, zt, zt + 1.2, R + 0.15, "ashlar", segs=28, caps=False)
    z0 = zt + 1.2
    n = 9
    for i in range(n):
        a0, a1 = math.pi / 2 * i / n, math.pi / 2 * (i + 1) / n
        mb.cylinder(0, 0.5, z0 + R * math.sin(a0), z0 + R * math.sin(a1), R * math.cos(a0), "white", segs=28,
                    r1=max(R * math.cos(a1), 0.05), caps=i == n - 1)
    top = z0 + R
    mb.box(-0.04, 0.04, 0.46, 0.54, top, top + 1.4, "metal")
    mb.cylinder(0, 0.5, top + 0.5, top + 0.8, 0.14, "metal", segs=10)
    # the minaret
    mx, my = w / 2 + 1.4, -d / 2 + 1.4
    mb.box(mx - 1.3, mx + 1.3, my - 1.3, my + 1.3, -6.0, 5.0, "ashlar", skip=("-z",))
    mb.cylinder(mx, my, 5.0, 17.0, 1.0, "white", segs=16, r1=0.92)
    mb.cylinder(mx, my, 17.0, 17.3, 1.6, "white", segs=20)  # the balcony
    mb.cylinder(mx, my, 17.3, 18.2, 1.58, "white", segs=20, caps=False)
    mb.cylinder(mx, my, 17.3, 18.2, 1.5, "white", segs=20, caps=False)
    mb.cylinder(mx, my, 17.3, 21.0, 0.8, "white", segs=16)
    mb.cylinder(mx, my, 21.0, 21.3, 1.0, "white", segs=16)
    mb.cylinder(mx, my, 21.3, 24.3, 0.95, "white", segs=16, r1=0.03, caps=False)
    mb.box(mx - 0.03, mx + 0.03, my - 0.03, my + 0.03, 24.2, 25.4, "metal")
    mb.cylinder(mx, my, 24.7, 24.95, 0.12, "metal", segs=8)
    return mb.build(name)


def building(kit, rng):
    spec = L.KIT[kit]
    w, d = spec["w"], spec["d"]
    name = f"House_{kit}"
    if kit == "church":
        return church(name, rng)
    if kit == "mosque":
        return mosque(name, rng)
    if kit.startswith("stone"):
        floors = {"stone_1": 1, "stone_2": 2, "stone_3": 1, "stone_4": 2}[kit]
        return stone_house(name, w, d, floors, rng)
    if kit.startswith("shop"):
        return concrete_house(name, w, d, 2 if kit == "shop_1" else 3, rng, finish="render", shop=True)
    if kit.startswith("block"):
        # the centre's blocks: shops under four or five floors of flats, one still going up
        floors, finish, unfinished = {"block_1": (5, "render", 0), "block_2": (4, "concrete", 1), "block_3": (4, "plaster", 0)}[kit]
        return concrete_house(name, w, d, floors, rng, finish=finish, unfinished=unfinished, shop=True, rebar=kit == "block_3")
    floors, finish, unfinished, rebar = {
        "concrete_1": (2, "plaster", 0, False),
        "concrete_2": (3, "render", 0, True),
        "concrete_3": (2, "plaster", 1, False),
        "concrete_4": (3, "concrete", 0, False),
        "concrete_5": (1, "plaster", 0, True),
        "concrete_6": (4, "render", 0, False),
        # bare grey block, the top floor left open with its rebar waiting
        "concrete_7": (2, "block", 1, False),
        "concrete_8": (3, "plaster", 0, True),
        "concrete_9": (4, "plaster", 1, False),
        "concrete_10": (2, "block", 0, True),
    }[kit]
    return concrete_house(name, w, d, floors, rng, finish=finish, unfinished=unfinished, rebar=rebar)


# ---------------------------------------------------------------- terrace wall, cypress, pole


def dry_stone_wall(name, rng):
    """3 m of dry-stone terrace wall: rough stones in courses on a solid core. Origin: the lower terrace,
    on the wall's centre line; the face looks down the slope (-y)."""
    mb = MB((rng.uniform(0, 2), rng.uniform(0, 2)))
    top = L.STEP + 0.22
    half = 1.56
    mb.box(-half, half, -0.32, 0.5, -0.6, top - 0.06, "drystone")
    z = -0.6
    while z < top - 0.12:
        hgt = min(rng.uniform(0.2, 0.36), top - z)
        x = -half + rng.uniform(-0.3, 0)
        while x < half:
            ln = rng.uniform(0.28, 0.7)
            x1 = min(x + ln, half + 0.02)
            out = rng.uniform(0.0, 0.07)
            j = lambda: rng.uniform(-0.025, 0.025)  # noqa: E731
            gap = rng.uniform(0.012, 0.035)
            c = [(x + gap + j(), -0.5 - out + j(), z + gap + j()), (x1 - gap + j(), -0.5 - out + j(), z + gap + j()),
                 (x1 - gap + j(), -0.3, z + gap + j()), (x + gap + j(), -0.3, z + gap + j()),
                 (x + gap + j(), -0.5 - out + j(), z + hgt - gap + j()), (x1 - gap + j(), -0.5 - out + j(), z + hgt - gap + j()),
                 (x1 - gap + j(), -0.3, z + hgt - gap + j()), (x + gap + j(), -0.3, z + hgt - gap + j())]
            for idx in ((0, 1, 5, 4), (4, 5, 6, 7), (0, 3, 2, 1), (1, 2, 6, 5), (3, 0, 4, 7)):
                mb.face([c[i] for i in idx], "drystone")
            x = x1
        z += hgt
    # cap stones along the top
    x = -half
    while x < half:
        ln = rng.uniform(0.3, 0.6)
        x1 = min(x + ln, half)
        zz = top - 0.08 + rng.uniform(-0.03, 0.04)
        mb.box(x + 0.02, x1 - 0.02, -0.52 + rng.uniform(-0.03, 0.03), 0.3 + rng.uniform(-0.1, 0.1), zz - 0.12, zz + 0.1, "drystone", skip=("-z",))
        x = x1
    return mb.build(name)


def yard_wall(name, m):
    """3 m of yard wall: concrete block or rough stone with a concrete cap, 1.5 m tall, its foot sunk 0.8 m
    so it meets sloping ground."""
    mb = MB()
    mb.box(-1.5, 1.5, -0.1, 0.1, -0.8, 1.45, m)
    mb.box(-1.52, 1.52, -0.13, 0.13, 1.45, 1.55, "roughcon", skip=("-z",))
    return mb.build(name)


def oface(mb, pts, m, inside):
    """A face whose normal points away from the point inside."""
    p = np.array(pts, float)
    n = newell(p)
    if np.dot(n, p.mean(axis=0) - np.array(inside, float)) < 0:
        pts = pts[::-1]
    mb.face(pts, m)


def loft(mb, stations, m, c_top=0.07, c_bot=0.04):
    """A rounded car body: stations (y, z bottom, z top, half width) from front to back, a chamfered ring at each."""
    rings = []
    for y, zb, zt, hw in stations:
        ct, cb = min(c_top, (zt - zb) * 0.3), min(c_bot, (zt - zb) * 0.2)
        rings.append([(-hw + cb, y, zb), (hw - cb, y, zb), (hw, y, zb + cb), (hw, y, zt - ct * 1.4), (hw - ct * 0.5, y, zt - ct * 0.45),
                      (hw - ct * 1.4, y, zt), (-hw + ct * 1.4, y, zt), (-hw + ct * 0.5, y, zt - ct * 0.45), (-hw, y, zt - ct * 1.4), (-hw, y, zb + cb)])
    for a, b, sa, sb in zip(rings, rings[1:], stations, stations[1:]):
        inside = (0.0, (sa[0] + sb[0]) / 2, (sa[1] + sa[2]) / 2)
        for k in range(len(a)):
            k2 = (k + 1) % len(a)
            oface(mb, [a[k], a[k2], b[k2], b[k]], m, inside)
    for ring, st, dy in ((rings[0], stations[0], 1), (rings[-1], stations[-1], -1)):
        oface(mb, ring, m, (0.0, st[0] + dy, (st[1] + st[2]) / 2))


# kind: length, width, wheelbase, wheel radius, front overhang, body stations (s from the nose, z bottom, z top, width scale),
# cabin (s front, s back, belt z, roof z, front rake, back rake, inset), door seams, lights
CAR_SPECS = {
    # an old three-box saloon, the village taxi: long bonnet, chrome bumpers, square lamps
    "sedan": dict(L=4.72, W=1.79, wb=2.8, wr=0.32, fo=0.95, body=[(0, 0.36, 0.72, 0.95), (0.07, 0.3, 0.8, 0.99), (0.9, 0.3, 0.86, 1.0),
                  (1.75, 0.3, 0.93, 1.0), (3.6, 0.3, 0.95, 1.0), (4.6, 0.32, 0.9, 0.99), (4.72, 0.38, 0.8, 0.95)],
                  cab=(1.75, 3.62, 0.93, 1.42, 0.62, 0.5, 0.14), seams=(1.8, 2.75, 3.6), lamps="square", chrome=True),
    # an old boxy hatchback
    "hatch": dict(L=3.86, W=1.63, wb=2.4, wr=0.29, fo=0.72, body=[(0, 0.34, 0.66, 0.95), (0.07, 0.28, 0.74, 0.99), (1.05, 0.28, 0.84, 1.0),
                  (3.6, 0.28, 0.88, 1.0), (3.86, 0.32, 0.84, 0.96)],
                  cab=(1.05, 3.82, 0.86, 1.38, 0.55, 0.14, 0.12), seams=(1.1, 2.45), lamps="round", chrome=False),
    # the farmer's pickup: one row of seats, a long open bed
    "pickup": dict(L=4.7, W=1.69, wb=2.85, wr=0.34, fo=0.85, body=[(0, 0.44, 0.8, 0.95), (0.07, 0.4, 0.92, 0.99), (1.1, 0.4, 0.98, 1.0),
                   (2.45, 0.4, 1.0, 1.0)], cab=(1.1, 2.45, 1.0, 1.62, 0.5, 0.04, 0.1), seams=(1.15, 2.4), lamps="square", chrome=True,
                   bed=(2.5, 4.7)),
    "pickup_dc": dict(L=4.95, W=1.72, wb=3.0, wr=0.35, fo=0.88, body=[(0, 0.45, 0.82, 0.95), (0.07, 0.42, 0.94, 0.99), (1.1, 0.42, 1.0, 1.0),
                      (3.2, 0.42, 1.02, 1.0)], cab=(1.1, 3.2, 1.02, 1.66, 0.5, 0.04, 0.1), seams=(1.15, 2.2, 3.15), lamps="square", chrome=False,
                      bed=(3.25, 4.95)),
    "pickup_load": dict(L=4.7, W=1.69, wb=2.85, wr=0.34, fo=0.85, body=[(0, 0.44, 0.8, 0.95), (0.07, 0.4, 0.92, 0.99), (1.1, 0.4, 0.98, 1.0),
                        (2.45, 0.4, 1.0, 1.0)], cab=(1.1, 2.45, 1.0, 1.62, 0.5, 0.04, 0.1), seams=(1.15, 2.4), lamps="square", chrome=False,
                        bed=(2.5, 4.7), load=True),
    # an old cab-over minibus
    "van": dict(L=4.6, W=1.69, wb=2.4, wr=0.3, fo=0.75, body=[(0, 0.35, 0.95, 0.96), (0.06, 0.3, 1.05, 0.99), (0.35, 0.3, 1.08, 1.0),
                (4.55, 0.3, 1.08, 1.0), (4.6, 0.35, 1.02, 0.97)], cab=(0.06, 4.6, 1.08, 1.95, 0.4, 0.03, 0.05), seams=(1.2, 2.0, 2.9),
                lamps="low", chrome=False),
}


def car(name, kind):
    """A parked car or small truck as on a village road: front to -y, wheels on z = 0. The body's slot is
    'paint' (level.py gives each car its own colour). Rounded bodies, wheels in their arches, glass, chrome."""
    sp = CAR_SPECS[kind]
    mb = MB()
    L, Wd, wr = sp["L"], sp["W"], sp["wr"]
    hw = Wd / 2
    Y = lambda s: -L / 2 + s  # noqa: E731  (s: metres from the nose)
    loft(mb, [(Y(s), zb, zt, hw * k) for s, zb, zt, k in sp["body"]], "paint")
    # the glasshouse: glass all round, pillars and the roof in paint
    c0, c1, belt, roof, rf, rb, inset = sp["cab"]
    xb, xt = hw - 0.03, hw - inset - 0.03
    bot = [(-xb, Y(c0), belt), (xb, Y(c0), belt), (xb, Y(c1), belt), (-xb, Y(c1), belt)]
    top = [(-xt, Y(c0 + rf), roof), (xt, Y(c0 + rf), roof), (xt, Y(c1 - rb), roof), (-xt, Y(c1 - rb), roof)]
    prism(mb, bot, top, ["glass", "glass", "glass", "glass"], "paint")
    mb.box(-xt - 0.02, xt + 0.02, Y(c0 + rf) - 0.03, Y(c1 - rb) + 0.03, roof - 0.01, roof + 0.035, "paint")  # the roof skin, a lip over the glass
    # pillars: (s at the belt, s at the roof, half width); the middle ones stand at the door seams
    posts = [(c0, c0 + rf, 0.05), (c1, c1 - rb, 0.06)] + [(q, q, 0.035) for q in sp["seams"] if c0 + rf + 0.1 < q < c1 - rb - 0.1]
    for sb, st, w2 in posts:
        for sx in (-1, 1):
            xo, xi = sx * (xb + 0.005), sx * (xt + 0.005)
            oface(mb, [(xo, Y(sb) - w2, belt), (xo, Y(sb) + w2, belt), (xi, Y(st) + w2, roof), (xi, Y(st) - w2, roof)], "paint", (0, Y(sb), belt))
    # door seams and the rubbing strip, the wheel arches dark round the tyres
    zb_body = sp["body"][2][1]
    for sx in (-1, 1):
        x = sx * (hw + 0.004)
        for s in sp["seams"]:
            oface(mb, [(x, Y(s) - 0.006, zb_body + 0.06), (x, Y(s) + 0.006, zb_body + 0.06), (x, Y(s) + 0.006, belt - 0.03), (x, Y(s) - 0.006, belt - 0.03)], "tyre", (0, Y(s), 0.6))
        oface(mb, [(x, Y(0.25), belt - 0.22), (x, Y(sp["body"][-1][0] - 0.25 if "bed" not in sp else sp["bed"][1] - 0.2), belt - 0.22),
                   (x, Y(sp["body"][-1][0] - 0.25 if "bed" not in sp else sp["bed"][1] - 0.2), belt - 0.18), (x, Y(0.25), belt - 0.18)],
              "chrome" if sp["chrome"] else "tyre", (0, 0, 0.6))
    axles = (Y(sp["fo"]), Y(sp["fo"] + sp["wb"]))
    for yw in axles:
        for sx in (-1, 1):
            x = sx * (hw + 0.006)
            ra = wr + 0.07
            arc = [(x, yw + ra * math.cos(t), wr + ra * math.sin(t)) for t in np.linspace(0, math.pi, 13)]
            oface(mb, arc + [(x, yw - ra, zb_body - 0.02), (x, yw + ra, zb_body - 0.02)], "tyre", (0, yw, wr))
            # the tyre stands a little proud of the arch, a steel rim and a chrome cap in it
            xa, xb2 = sorted((sx * (hw - 0.18), sx * (hw + 0.012)))
            mb.cylinder(yw, wr, xa, xb2, wr, "tyre", segs=20, axis="x")
            xr = sx * (hw + 0.013)
            mb.cylinder(yw, wr, min(xr, xr + sx * 0.008), max(xr, xr + sx * 0.008), wr * 0.6, "metal", segs=16, axis="x")
            xc = sx * (hw + 0.021)
            mb.cylinder(yw, wr, min(xc, xc + sx * 0.02), max(xc, xc + sx * 0.02), wr * 0.25, "chrome", segs=10, axis="x")
    # the open bed of a pickup: floor, sides, the tailgate, a step bumper
    if "bed" in sp:
        b0, b1 = sp["bed"]
        zf, ztop = sp["body"][2][1] + 0.38, sp["body"][-1][2] + 0.2
        mb.box(-hw, hw, Y(b0), Y(b1), zf - 0.05, zf, "paint")
        mb.box(-hw, hw, Y(b0), Y(b1), sp["body"][2][1], zf - 0.05, "paint", skip=("+z",))
        for x0, x1 in ((-hw, -hw + 0.05), (hw - 0.05, hw)):
            mb.box(x0, x1, Y(b0), Y(b1), zf, ztop, "paint")
            mb.box(x0 - 0.01, x1 + 0.01, Y(b0), Y(b1), ztop, ztop + 0.03, "tyre", skip=("-z",))
        mb.box(-hw + 0.05, hw - 0.05, Y(b0), Y(b0) + 0.05, zf, ztop, "paint")
        mb.box(-hw + 0.05, hw - 0.05, Y(b1) - 0.05, Y(b1), zf, ztop - 0.02, "paint")
        mb.box(-hw + 0.05, hw - 0.05, Y(b1) - 0.06, Y(b1) - 0.04, ztop - 0.14, ztop - 0.1, "chrome")
        mb.box(-hw + 0.05, hw - 0.05, Y(b1), Y(b1) + 0.12, sp["body"][2][1] + 0.02, sp["body"][2][1] + 0.16, "chrome" if sp["chrome"] else "tyre")
        for x0, x1 in ((-hw + 0.08, -hw + 0.3), (hw - 0.3, hw - 0.08)):
            mb.box(x0, x1, Y(b1) - 0.005, Y(b1) + 0.01, ztop - 0.4, ztop - 0.15, "taillight")
        if sp.get("load"):
            # what a farmer carries: crates of produce, a gas bottle, a sack
            for i, (x, y) in enumerate(((-0.4, 0.35), (0.12, 0.35), (-0.4, 0.95), (0.25, 1.05))):
                mb.box(x, x + 0.5, Y(b0) + y, Y(b0) + y + 0.35, zf, zf + 0.3, "wood")
                if i < 2:
                    mb.box(x + 0.02, x + 0.48, Y(b0) + y + 0.02, Y(b0) + y + 0.33, zf + 0.3, zf + 0.6, "wood")
            mb.cylinder(0.55, Y(b1) - 0.45, zf, zf + 0.62, 0.15, "shutter_blue", segs=12)
            mb.cylinder(0.55, Y(b1) - 0.45, zf + 0.62, zf + 0.7, 0.05, "metal", segs=8)
            mb.box(-0.55, 0.05, Y(b1) - 0.7, Y(b1) - 0.15, zf, zf + 0.28, "white")
    # bumpers, grille, lamps, plates, mirrors
    nose = sp["body"][0]
    yf, yr = Y(0), Y(sp["body"][-1][0])
    bm = "chrome" if sp["chrome"] else "tyre"
    zbb = nose[1]
    mb.box(-hw + 0.02, hw - 0.02, yf - 0.07, yf + 0.12, zbb, zbb + 0.14, bm)
    if "bed" not in sp:
        mb.box(-hw + 0.02, hw - 0.02, yr - 0.12, yr + 0.07, sp["body"][-1][1], sp["body"][-1][1] + 0.14, bm)
        mb.box(-0.26, 0.26, yr + 0.07, yr + 0.08, sp["body"][-1][1] + 0.16, sp["body"][-1][1] + 0.27, "white")
        for sx in (-1, 1):
            xa, xb2 = sorted((sx * (hw - 0.08), sx * (hw - 0.42)))
            mb.box(xa, xb2, yr - 0.01, yr + 0.015, sp["body"][-1][2] - 0.2, sp["body"][-1][2] - 0.04, "taillight")
    mb.box(-0.26, 0.26, yf - 0.085, yf - 0.07, zbb + 0.01, zbb + 0.12, "white")
    zl = nose[1] + 0.2
    gm = "chrome" if sp["chrome"] else "tyre"
    gt = min(nose[2] - 0.05, zl + 0.26)
    mb.box(-0.3, 0.3, yf - 0.012, yf + 0.03, zl, gt, "tyre")
    mb.box(-0.31, 0.31, yf - 0.018, yf + 0.03, gt - 0.01, gt + 0.015, gm)
    for k in range(4):
        z = zl + (gt - zl) * (k + 0.5) / 4
        mb.box(-0.29, 0.29, yf - 0.016, yf - 0.012, z - 0.008, z + 0.008, gm)
    for sx in (-1, 1):
        if sp["lamps"] == "round":
            mb.cylinder(sx * (hw - 0.27), zl + 0.1, yf - 0.02, yf + 0.03, 0.085, "lens", segs=14, axis="y")
            mb.cylinder(sx * (hw - 0.27), zl + 0.1, yf - 0.024, yf - 0.02, 0.095, "chrome", segs=14, axis="y")
        else:
            za, zb2 = (zl - 0.02, zl + 0.1) if sp["lamps"] == "low" else (zl + 0.02, nose[2] - 0.06)
            xa, xb2 = sorted((sx * 0.34, sx * (hw - 0.07)))
            mb.box(xa, xb2, yf - 0.02, yf + 0.03, za, zb2, "lens")
            mb.box(xa - 0.01, xb2 + 0.01, yf - 0.016, yf + 0.03, za - 0.012, zb2 + 0.012, gm)
        # the mirror on its arm by the windscreen
        xm = sx * (hw + 0.05)
        ym = Y(c0 + rf * 0.8)
        mb.box(min(xm, sx * hw), max(xm, sx * hw), ym - 0.02, ym + 0.02, belt + 0.06, belt + 0.09, "tyre")
        mb.box(min(xm, xm + sx * 0.1), max(xm, xm + sx * 0.1), ym - 0.03, ym + 0.03, belt + 0.04, belt + 0.18, "tyre")
    # underneath: dark, so the car does not glow from below
    mb.box(-hw + 0.1, hw - 0.1, Y(0.3), Y(L - 0.3), 0.18, zb_body, "tyre", skip=("+z",))
    return mb.build(name)


def stair(name, st):
    """Steps up to a front door (layout.house_access): origin at the door on the floor, x along the front
    wall, -y out from it. A concrete or stone landing at the door, then steps straight out (kind front), along
    the wall (side) or in two flights with a turning landing (side, over 21 steps); solid to below the ground,
    an iron railing on every open edge higher than a step or two."""
    mb = MB()
    m = st["mat"]
    n, sd, hw = st["n"], st["side"], st["hw"]
    R, T = 0.17, 0.28
    drop = n * R
    base = -(drop + 1.2)
    deep = 1.4

    def block(xa, xb, ya, yb, top):
        mb.box(min(xa, xb), max(xa, xb), min(ya, yb), max(ya, yb), base, top, m, skip=("-z",))

    def rail(pts, bars):
        """An iron handrail along pts (x, y, z of the rail top), with balusters down to their tread (bars: x, y, z0, z1)."""
        for (x0, y0, z0), (x1, y1, z1) in zip(pts, pts[1:]):
            dx, dy = x1 - x0, y1 - y0
            ln = math.hypot(dx, dy)
            if ln < 1e-3:
                continue
            nx, ny = -dy / ln * 0.022, dx / ln * 0.022
            a = [(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)]
            zs = [z0, z1, z1, z0]
            top = [(p[0], p[1], z + 0.02) for p, z in zip(a, zs)]
            bot = [(p[0], p[1], z - 0.02) for p, z in zip(a, zs)]
            c = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
            for i in range(4):
                j = (i + 1) % 4
                oface(mb, [bot[i], bot[j], top[j], top[i]], "iron", c)
            oface(mb, top, "iron", (c[0], c[1], c[2] - 1))
            oface(mb, bot, "iron", (c[0], c[1], c[2] + 1))
        for x, y, z0, z1 in bars:
            mb.box(x - 0.009, x + 0.009, y - 0.009, y + 0.009, z0, z1, "iron", skip=("-z",))

    H = 0.95  # rail height over the treads
    if st["kind"] == "front":
        # a landing (the whole front for a shop) and steps straight out from its middle
        block(-hw, hw, -deep, 0.05, 0.0)
        sw = min(hw, 1.2)
        for k in range(1, n):
            block(-sw, sw, -deep - (k - 1) * T, -deep - k * T, -k * R)
        if drop > 0.7:
            ye = -deep - (n - 1) * T
            for sx in (-1, 1):
                x = sx * (sw - 0.04)
                pts = [(x, -deep, H)] + [(x, -deep - (k - 0.5) * T, -k * R + H) for k in range(1, n)]
                bars = [(x, -deep - (k - 0.5) * T, -k * R, -k * R + H) for k in range(1, n)]
                rail(pts, bars)
                # along the landing's front edge, out to its end
                xe = sx * (hw - 0.04)
                rail([(x, -deep + 0.04, H), (xe, -deep + 0.04, H), (xe, 0.0, H)],
                     [(x + (xe - x) * t, -deep + 0.04, 0.0, H) for t in np.linspace(0, 1, max(2, int(abs(xe - x) / 0.13)))])
        return mb.build(name)
    # along the wall (x toward the side sd), then if long, back again further out
    block(-0.9, 0.9, -deep, 0.05, 0.0)
    two = n > 21
    n1 = n // 2 if two else n - 1
    x0 = 0.9
    tops = []
    for k in range(1, n1 + 1):
        xa, xb = sd * (x0 + (k - 1) * T), sd * (x0 + k * T)
        if two and k == n1:
            break
        block(xa, xb, -deep, -0.05, -k * R)
        tops.append(((xa + xb) / 2, -k * R))
    rail_pts = [(-sd * 0.86, 0.0, H), (-sd * 0.86, -deep + 0.04, H), (sd * 0.9, -deep + 0.04, H)]
    rail_bars = [(-sd * 0.86, y, 0.0, H) for y in np.linspace(-0.1, -deep + 0.04, 10)]
    rail_bars += [(x, -deep + 0.04, 0.0, H) for x in np.linspace(-sd * 0.86, sd * 0.9, 14)]
    rail_pts += [(x, -deep + 0.04, z + H) for x, z in tops]
    rail_bars += [(x, -deep + 0.04, z, z + H) for x, z in tops]
    if two:
        # the turning landing, then the second flight back toward the door, a flight's width further out
        xm0 = x0 + (n1 - 1) * T
        zm = -(n1 - 1) * R - R
        block(sd * xm0, sd * (xm0 + 1.3), -2 * deep, -0.05, zm)
        rail_pts += [(sd * (xm0 + 0.05), -deep + 0.04, zm + H)]
        outer = [(sd * (xm0 + 1.26), -0.05, zm + H), (sd * (xm0 + 1.26), -2 * deep + 0.04, zm + H), (sd * xm0, -2 * deep + 0.04, zm + H)]
        bars2 = [(sd * (xm0 + 1.26), y, zm, zm + H) for y in np.linspace(-0.1, -2 * deep + 0.04, 18)]
        bars2 += [(sd * x, -2 * deep + 0.04, zm, zm + H) for x in np.linspace(xm0, xm0 + 1.26, 9)]
        for j in range(1, n - n1):
            xa, xb = sd * (xm0 - (j - 1) * T), sd * (xm0 - j * T)
            z = zm - j * R
            block(xa, xb, -2 * deep, -deep - 0.02, z)
            outer.append(((xa + xb) / 2, -2 * deep + 0.04, z + H))
            bars2.append(((xa + xb) / 2, -2 * deep + 0.04, z, z + H))
        rail(outer, bars2)
    rail(rail_pts, rail_bars)
    return mb.build(name)


def sprig_texture(n=512, seed=3):
    """An atlas of cypress sprays: dark green scale-leaf clusters with alpha, drawn with numpy."""
    rng = np.random.default_rng(seed)
    img = np.zeros((n, n, 4), np.float32)
    yy, xx = np.mgrid[0:n, 0:n] / n
    for _ in range(260):
        cx, cy = rng.uniform(0.1, 0.9, 2)
        ang = rng.uniform(0, math.pi)
        ln = rng.uniform(0.08, 0.2)
        r = rng.uniform(0.012, 0.03)
        dx, dy = math.cos(ang), math.sin(ang)
        t = np.clip((xx - cx) * dx + (yy - cy) * dy, -ln, ln)
        px, py = cx + t * dx, cy + t * dy
        dist = np.hypot(xx - px, yy - py)
        rad = r * (1 - np.abs(t) / ln * 0.6)
        m = dist < rad
        shade = 0.55 + 0.45 * (1 - dist / np.maximum(rad, 1e-6))
        # lighter, yellower young growth toward the spray's tip
        tip = np.clip(np.abs(t) / ln, 0, 1) ** 2
        g = rng.uniform(0.8, 1.2)
        col = np.array([0.045, 0.07, 0.03]) * g  # linear albedo of a cypress: dark, but not black
        young = np.array([0.075, 0.1, 0.04]) * g
        c = col[None, :] * (1 - tip[m][:, None]) + young[None, :] * tip[m][:, None]
        img[m, 0:3] = c * shade[m][:, None]
        img[m, 3] = 1.0
    # soft edges of the whole card
    edge = np.clip(1 - np.hypot(xx - 0.5, yy - 0.5) * 2.1, 0, 1)
    img[..., 3] *= (edge > 0.02)
    # a byte image holds sRGB values: encode the linear colours (unencoded they came out ten times too dark)
    img[..., 0:3] = np.clip(img[..., 0:3], 0, 1) ** (1 / 2.2)
    im = bpy.data.images.new("CypressSprig", n, n, alpha=True)
    im.pixels.foreach_set(img[::-1].ravel())
    im.file_format = "PNG"
    im.pack()
    return im


def cypress(name, rng):
    """A Mediterranean cypress, about 12 m: a trunk and leaf cards packed in a narrow spindle,
    their normals bent outward so it shades like one dense column."""
    H, R = 12.0, 0.95
    mb = MB()
    mb.cylinder(0, 0, -0.3, H * 0.92, 0.2, "bark", segs=8, r1=0.04)
    cards = []
    for _ in range(1400):
        t = rng.uniform(0.04, 1.0) ** 0.9
        prof = R * math.sin(math.pi * min(t, 0.999) ** 0.75) * (1.0 if t < 0.85 else (1 - t) / 0.15 * 0.9 + 0.1)
        rr = prof * math.sqrt(rng.uniform(0.35, 1.0))
        a = rng.uniform(0, 2 * math.pi)
        c = np.array((rr * math.cos(a), rr * math.sin(a), t * H))
        out = np.array((math.cos(a), math.sin(a), 0.25))
        out /= np.linalg.norm(out)
        side = np.cross(out, (0, 0, 1))
        side /= np.linalg.norm(side) if np.linalg.norm(side) > 0 else 1
        side = side * math.cos(rng.uniform(-0.6, 0.6)) + np.array((0, 0, 1)) * math.sin(rng.uniform(-0.6, 0.6))
        up = np.cross(side, out)
        s = rng.uniform(0.45, 0.75)
        pts = [c - side * s / 2 - up * s / 2, c + side * s / 2 - up * s / 2, c + side * s / 2 + up * s / 2, c - side * s / 2 + up * s / 2]
        uv = [(0, 0), (1, 0), (1, 1), (0, 1)]
        mb.face(pts, "cypress", uv=[(u - mb.uvo[0], v - mb.uvo[1]) for u, v in uv])
        cards.append(c)
    ob = mb.build(name)
    # normals: away from the trunk, so the column shades as a whole
    me = ob.data
    normals = []
    for loop in me.loops:
        p = np.array(me.vertices[loop.vertex_index].co)
        n = np.array((p[0], p[1], 0.35 * (p[2] / H - 0.45)))
        ln = np.linalg.norm(n)
        normals.append(tuple(n / ln) if ln > 1e-6 else (0, 0, 1))
    try:
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))
    except (AttributeError, TypeError):
        pass
    me.normals_split_custom_set(normals)
    tex = sprig_texture()
    m = MATS["cypress"]
    nt = m.node_tree
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = tex
    bsdf = nt.nodes["Principled BSDF"]
    nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(node.outputs["Alpha"], bsdf.inputs["Alpha"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "DITHERED"
    return ob


def pole(name):
    mb = MB()
    h = L.POLE_HEIGHT
    mb.cylinder(0, 0, -0.5, h, 0.16, "pole", segs=10, r1=0.1)
    mb.box(-1.15, 1.15, -0.05, 0.05, h - 0.45, h - 0.35, "metal")
    for x in (-0.9, 0.0, 0.9):
        mb.cylinder(x, 0, h - 0.35, h - 0.2, 0.05, "white", segs=8)
    # the brace under the arm
    mb.face([(-0.6, -0.02, h - 0.45), (0.0, -0.02, h - 1.2), (0.0, 0.02, h - 1.2), (-0.6, 0.02, h - 0.45)], "metal")
    mb.face([(0.6, 0.02, h - 0.45), (0.0, 0.02, h - 1.2), (0.0, -0.02, h - 1.2), (0.6, -0.02, h - 0.45)], "metal")
    return mb.build(name)


# ---------------------------------------------------------------- farmland and road clutter


def greenhouse(name, m):
    """A plastic tunnel greenhouse, 14 m long (x) by 7.5 m wide, its sides skirted 1.2 m into the ground,
    on metal hoops every 2 m, a door at one end."""
    mb = MB()
    L2, W2 = 7.0, 3.75
    prof = [(W2, -1.2), (W2, 1.2)] + [(W2 * math.cos(t), 1.2 + 2.1 * math.sin(t)) for t in np.linspace(0, math.pi, 11)[1:-1]] + [(-W2, 1.2), (-W2, -1.2)]
    for (ya, za), (yb, zb) in zip(prof, prof[1:]):
        quad = [(-L2, ya, za), (L2, ya, za), (L2, yb, zb), (-L2, yb, zb)]
        mb.face(quad, m)
        mb.face(quad[::-1], m)
    for x, flip in ((-L2, False), (L2, True)):
        end = [(x, y, z) for y, z in prof]
        mb.face(end if flip else end[::-1], m)
        mb.face(end[::-1] if flip else end, m)
    # the door, at the -x end
    mb.box(-L2 - 0.04, -L2 - 0.01, -0.9, 0.9, 0.0, 2.1, "metal")
    # the hoops
    for x in np.arange(-L2, L2 + 0.01, 2.0):
        for (ya, za), (yb, zb) in zip(prof[1:-1], prof[2:-1]):
            ka = 1.0 + 0.012 / max(math.hypot(ya, za - 1.2), 1e-3)
            kb = 1.0 + 0.012 / max(math.hypot(yb, zb - 1.2), 1e-3)
            pa, pb = (ya * ka, 1.2 + (za - 1.2) * ka), (yb * kb, 1.2 + (zb - 1.2) * kb)
            strip = [(x - 0.03, pa[0], pa[1]), (x - 0.03, pb[0], pb[1]), (x + 0.03, pb[0], pb[1]), (x + 0.03, pa[0], pa[1])]
            mb.face(strip, "metal")
            mb.face(strip[::-1], "metal")
    return mb.build(name)


def hay_round(name):
    mb = MB()
    mb.cylinder(0.0, 0.66, -0.6, 0.6, 0.66, "hay", segs=18, axis="x")
    return mb.build(name)


def hay_stack(name, rng):
    """Small square bales stacked three high, the top course set back."""
    mb = MB()
    bw, bd, bh = 1.0, 0.46, 0.36
    for layer in range(3):
        nx, ny = 4 - layer, 3
        for i in range(nx):
            for j in range(ny):
                x = (i - (nx - 1) / 2) * (bw + 0.02) + rng.uniform(-0.04, 0.04)
                y = (j - (ny - 1) / 2) * (bd + 0.02) + rng.uniform(-0.03, 0.03)
                z = layer * bh
                mb.box(x - bw / 2, x + bw / 2, y - bd / 2, y + bd / 2, z, z + bh - 0.01, "hay", skip=("-z",) if layer == 0 else ())
    return mb.build(name)


def road_patch(name, m, rng):
    """A patch of tarmac 1 x 1 m with a ragged edge, 2 cm proud of the road and reaching 5 cm under it (scaled
    to size in the level)."""
    mb = MB()
    n = 14
    pts = []
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        r = 0.5 / max(abs(c), abs(s))  # a square...
        r *= 1.0 - rng.uniform(0.0, 0.06)  # ...with its edge broken
        pts.append((c * r, s * r))
    top = [(x, y, 0.02) for x, y in pts]
    bot = [(x * 1.02, y * 1.02, -0.05) for x, y in pts]
    mb.face(top, m)
    for i in range(n):
        j = (i + 1) % n
        mb.face([bot[i], bot[j], top[j], top[i]], m)
    return mb.build(name)


# ---------------------------------------------------------------- in-place meshes


def to_blender(x, y, z):
    """A village point to the Blender coordinates that import to its Unreal world position."""
    return (y - L.SIZE / 2, -(x - L.SIZE / 2), z)


def wires(name, spans):
    mb = MB()
    for x1, y1, z1, x2, y2, z2 in spans:
        a = np.array(to_blender(x1, y1, z1))
        b = np.array(to_blender(x2, y2, z2))
        length = np.linalg.norm(b - a)
        sag = 0.012 * length + 0.25
        n = 16
        pts = [a + (b - a) * t - np.array((0, 0, sag * 4 * t * (1 - t))) for t in np.linspace(0, 1, n + 1)]
        r = 0.012
        for p, q in zip(pts, pts[1:]):
            dvec = q - p
            dvec /= np.linalg.norm(dvec)
            s1 = np.cross(dvec, (0, 0, 1))
            s1 /= np.linalg.norm(s1)
            s2 = np.cross(s1, dvec)
            ring = [s1 * math.cos(k * 2 * math.pi / 5) * r + s2 * math.sin(k * 2 * math.pi / 5) * r for k in range(5)]
            for k in range(5):
                mb.face([p + ring[k], p + ring[(k + 1) % 5], q + ring[(k + 1) % 5], q + ring[k]][::-1], "wire")
    return mb.build(name)


def write_rgb_png(path, rgb):
    """An 8-bit sRGB PNG from an (h, w, 3) array of 0..1 values, row 0 first."""
    import struct
    px = np.round(rgb * 255).astype(np.uint8)
    hgt, wid = px.shape[:2]
    raw = b"".join(b"\x00" + px[i].tobytes() for i in range(hgt))

    def chunk(kind, payload):
        c = struct.pack(">I", len(payload)) + kind + payload
        return c + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", wid, hgt, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def far_land(name):
    """The land around the landscape: 25 m grid from the coast to the mountains, the landscape's square left open."""
    step = 25.0
    xs = np.arange(-7000, 9000 + step, step)
    ys = np.arange(-7000, 8000 + step, step)
    X, Y = np.meshgrid(xs, ys)
    Z = L.far_height(X, Y) + L.far_detail(X, Y) - 0.8
    # keep it under the landscape where they overlap
    inside = (X > -1) & (X < L.SIZE + 1) & (Y > -1) & (Y < L.SIZE + 1)
    Z = np.where(inside, Z - 3.0, Z)
    ny, nx = X.shape
    idx = np.arange(nx * ny).reshape(ny, nx)
    a, b, c, d = idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]
    cx = (X[:-1, :-1] + X[:-1, 1:]) / 2
    cy = (Y[:-1, :-1] + Y[1:, :-1]) / 2
    keep = ~((cx > step) & (cx < L.SIZE - step) & (cy > step) & (cy < L.SIZE - step))
    quads = np.stack([a[keep], b[keep], c[keep], d[keep]], axis=1)
    # village frame to the Blender frame: (y - S/2, -(x - S/2), z), a turn, so the winding stays counter-clockwise
    verts = np.stack([Y.ravel() - L.SIZE / 2, -(X.ravel() - L.SIZE / 2), Z.ravel()], axis=1)
    me = mesh_from_arrays(name, verts, quads.ravel(), np.arange(len(quads)) * 4, np.full(len(quads), 4))
    me.validate()
    me.update()
    col = L.far_colour(X, Y, Z, step)
    # also as a picture, which Unreal's far material reads by world position (rows: south to north, columns:
    # west to east, one pixel per grid point; Unreal does not take the vertex colours from the glTF)
    write_rgb_png(os.path.join(OUT, "far_color.png"), np.clip(col, 0, 1) ** (1 / 2.2))
    attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    rgba = np.concatenate([col.reshape(-1, 3), np.ones((nx * ny, 1))], axis=1).astype(np.float32)
    attr.data.foreach_set("color", rgba.ravel())
    me.color_attributes.active_color = attr
    # UVs in metres (/100: one tile per 100 m) for the macro texture
    lay = me.uv_layers.new(name="UVMap")
    loops = quads.ravel()
    uv = np.stack([verts[loops, 0] / 100.0, verts[loops, 1] / 100.0], axis=1).astype(np.float32)
    lay.data.foreach_set("uv", uv.ravel())
    # second UV set: where each point is in far_color.png (u west to east, v south to north from the
    # picture's top row; the glTF export turns v over, so it is written turned over here)
    pic = me.uv_layers.new(name="Picture")
    px = ((X.ravel()[loops] - xs[0]) / step + 0.5) / nx  # the centre of the point's pixel
    py = ((Y.ravel()[loops] - ys[0]) / step + 0.5) / ny
    pic.data.foreach_set("uv", np.stack([px, 1.0 - py], axis=1).astype(np.float32).ravel())
    me.uv_layers.active = lay
    me.materials.append(mat("far"))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---------------------------------------------------------------- run

import json  # noqa: E402

sys.path.insert(0, HERE)
import interior  # noqa: E402
import interior_tex  # noqa: E402

interior.bind(globals())

layout, _ = L.build(OUT)
for i, kit in enumerate(L.KIT):
    seed = zlib.crc32(kit.encode())
    export(building(kit, np.random.default_rng(seed)), f"house_{kit}.glb")
# the open houses: one mesh per variant, its loose furniture, lights and viewpoints in interiors.json
variants = {}
for hs in layout["houses"]:
    if hs.get("variant") and hs["variant"] not in variants:
        spec = L.KIT[hs["kit"]]
        ob, extra = interior.build_open(hs["kit"], hs["styles"], spec["w"], spec["d"], np.random.default_rng(zlib.crc32(hs["variant"].encode())))
        export(ob, f"house_{hs['variant']}.glb")
        variants[hs["variant"]] = dict(props=extra.props, lights=extra.lights, cams=extra.cams, spots=extra.spots, rooms=extra.rooms)
with open(os.path.join(OUT, "interiors.json"), "w") as f:
    json.dump(variants, f, indent=1)
interior_tex.write_all(OUT)
print(f"KIT open variants: {len(variants)}")
export(dry_stone_wall("WallA", np.random.default_rng(11)), "wall_a.glb")
export(dry_stone_wall("WallB", np.random.default_rng(12)), "wall_b.glb")
export(cypress("Cypress", np.random.default_rng(5)), "cypress.glb")
export(pole("Pole"), "pole.glb")
export(yard_wall("YardWallBlock", "block"), "yard_wall_block.glb")
export(yard_wall("YardWallStone", "stone"), "yard_wall_stone.glb")
# the steps up to the front doors the slope left above the ground, one mesh per shape in use
stairs = {}
for hs in layout["houses"]:
    if hs.get("stair"):
        stairs.setdefault(L.stair_name(hs["stair"]), hs["stair"])
for nm, st in sorted(stairs.items()):
    export(stair(nm, st), f"{nm}.glb")
print(f"KIT stairs: {len(stairs)}")
for kind in CAR_SPECS:
    export(car(f"Car_{kind}", kind), f"car_{kind}.glb")
export(greenhouse("GreenhouseA", "plastic"), "greenhouse_a.glb")
export(greenhouse("GreenhouseB", "plastic_old"), "greenhouse_b.glb")
export(hay_round("HayRound"), "hay_round.glb")
export(hay_stack("HayStack", np.random.default_rng(21)), "hay_stack.glb")
export(road_patch("PatchNew", "patch_new", np.random.default_rng(31)), "patch_new.glb")
export(road_patch("PatchOld", "patch_old", np.random.default_rng(32)), "patch_old.glb")
export(wires("Wires", layout["wires"]), "wires.glb")
export(far_land("Far"), "far.glb")
print("KIT done")
