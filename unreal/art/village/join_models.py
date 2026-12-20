"""
Makes each Poly Haven model one mesh, so Unreal imports it as one static mesh (a tree's trunk and
leaves together), and writes it as a .glb with its textures inside.

    blender -b --factory-startup -P unreal/art/village/join_models.py -- <polyhaven cache>

Reads <cache>/models/<id>/<id>_2k.gltf (fetch.py downloads them), writes <cache>/joined/<key>.glb,
skipping models already joined.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assets import MODELS  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ROOT = os.path.abspath(ARGS[0] if ARGS else "polyhaven")
OUT = os.path.join(ROOT, "joined")
os.makedirs(OUT, exist_ok=True)

for key, ph_id in MODELS.items():
    out = os.path.join(OUT, f"{key}.glb")
    src = os.path.join(ROOT, "models", ph_id, f"{ph_id}_2k.gltf")
    if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(src):
        print(f"model {key}: already joined")
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"{src}: no meshes")
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    # parents (glTF scene nodes) carry transforms: bake them into the mesh
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = key
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_yup=True)
    dims = ob.dimensions
    print(f"model {key}: {len(meshes)} parts, {len(ob.data.polygons)} faces, {dims.x:.2f} x {dims.y:.2f} x {dims.z:.2f} m")
print("JOIN done")
