"""
Builds the village level /Game/Art/Maps/Village inside the Unreal editor, from what kit.py (Blender) and
fetch.py (Poly Haven) made:

    set FPV_VILLAGE_DIR=<kit.py's output>      (layout.json, heights.png, w_*.png, *.glb)
    set FPV_POLYHAVEN_DIR=<fetch.py's cache>
    UnrealEditor FPVMissions.uproject /Engine/Maps/Templates/Template_Default -ExecutePythonScript=unreal/art/village/level.py

`fpv.ps1 village` does all of it. Everything it makes lives under /Game/Art (generated, not in git).
Poly Haven textures and models are imported once and kept; the village's own meshes, its materials and
the map are made again on every run. Logs "FPVVILLAGE done" when it has saved, then closes the editor.
"""

import json
import math
import os
import random
import sys
import traceback

import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from assets import IN_FLAT, IN_PAINT, IN_SURF, INDOOR, MODELS, TEXTURES  # noqa: E402

SRC = os.environ.get("FPV_VILLAGE_DIR", "")
PH = os.environ.get("FPV_POLYHAVEN_DIR", "")
ROOT = "/Game/Art/Village"
MAP = "/Game/Art/Maps/Village"

tools = unreal.AssetToolsHelpers.get_asset_tools()
lib = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
meshes_sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
land_sub = unreal.get_editor_subsystem(unreal.LandscapeEditorSubsystem)


def log(msg):
    unreal.log(f"FPVVILLAGE {msg}")


# ---------------------------------------------------------------- importing


def import_file(path, dest, name=None):
    task = unreal.AssetImportTask()
    task.filename = path
    task.destination_path = dest
    if name:
        task.destination_name = name
    task.automated = True
    task.save = False
    task.replace_existing = True
    tools.import_asset_tasks([task])
    return list(task.get_editor_property("imported_object_paths"))


def assets_of(folder, cls):
    out = []
    for p in lib.list_assets(folder, recursive=True):
        a = lib.load_asset(p)
        if isinstance(a, cls):
            out.append(a)
    return out


def import_texture(key):
    ph_id, _size = TEXTURES[key]
    folder = f"{ROOT}/Textures/{key}"
    src = os.path.join(PH, "textures", ph_id)
    out = {}
    for kind, suffix in (("color", "_diff_2k.jpg"), ("normal", "_nor_dx_2k.jpg"), ("arm", "_arm_2k.jpg")):
        name = f"T_{key}_{kind}"
        path = f"{folder}/{name}"
        # a texture imported from another source (the layer's scan was changed) is imported anew
        if lib.does_asset_exist(path) and lib.get_metadata_tag(lib.load_asset(path), "FpvSource") != ph_id:
            lib.delete_asset(path)
        if not lib.does_asset_exist(path):
            file = os.path.join(src, ph_id + suffix)
            if not os.path.exists(file):
                raise RuntimeError(f"missing {file}: run fetch.py first")
            import_file(file, folder, name)
            tex = lib.load_asset(path)
            if not tex:
                raise RuntimeError(f"{file}: not imported as {path}")
            if kind == "normal":
                tex.set_editor_property("srgb", False)
                tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
            elif kind == "arm":
                tex.set_editor_property("srgb", False)
                tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_MASKS)
            lib.set_metadata_tag(tex, "FpvSource", ph_id)
            lib.save_asset(path)
        out[kind] = lib.load_asset(path)
    return out


def import_mesh(file, folder, name):
    """Imports one file into its own folder (emptied first) and returns its static mesh, renamed to name."""
    if lib.does_directory_exist(folder):
        lib.delete_directory(folder)
    import_file(file, folder)
    found = assets_of(folder, unreal.StaticMesh)
    if not found:
        raise RuntimeError(f"{file}: no static mesh imported")
    if len(found) > 1:
        log(f"{file}: {len(found)} meshes, using the first: {[m.get_name() for m in found]}")
    mesh = found[0]
    target = f"{folder}/{name}"
    if mesh.get_path_name().split(".")[0] != target:
        lib.rename_asset(mesh.get_path_name(), target)
    return lib.load_asset(target)


def import_ph_model(key):
    """A Poly Haven model, imported once and kept."""
    folder = f"{ROOT}/PolyHaven/{key}"
    target = f"{folder}/SM_{key}"
    if lib.does_asset_exist(target):
        return lib.load_asset(target)
    # join_models.py made it one mesh with its textures inside
    mesh = import_mesh(os.path.join(PH, "joined", f"{key}.glb"), folder, f"SM_{key}")
    lib.save_directory(folder, only_if_is_dirty=False, recursive=True)
    return mesh


def setup_mesh(mesh, nanite=False, collision=None, foliage=None, rebuild=True):
    """collision: None, 'box', 'complex' (the mesh itself) or 'convex' (a few hulls).
    foliage: None, 'area' or 'voxel': how Nanite keeps thin leaves and needles from thinning away
    as it simplifies the tree with distance (voxels hold a far forest's volume best)."""
    ns = mesh.get_editor_property("nanite_settings")
    ns.enabled = nanite
    if foliage:
        mode = unreal.NaniteShapePreservation.VOXELIZE if foliage == "voxel" else unreal.NaniteShapePreservation.PRESERVE_AREA
        try:
            ns.set_editor_property("shape_preservation", mode)
        except Exception as e:
            log(f"{mesh.get_name()}: shape_preservation: {e}")
    # every change that rebuilds the mesh also rebuilds its distance field (seconds for a furnished house):
    # with rebuild=False they are held back, and the mesh is rebuilt once, when assign_slots sets its materials
    meshes_sub.set_nanite_settings(mesh, ns, rebuild)
    if not rebuild and hasattr(meshes_sub, "remove_collisions_with_notification"):
        meshes_sub.remove_collisions_with_notification(mesh, False)
    else:
        meshes_sub.remove_collisions(mesh)
    if collision == "box":
        if not rebuild and hasattr(meshes_sub, "add_simple_collisions_with_notification"):
            meshes_sub.add_simple_collisions_with_notification(mesh, unreal.ScriptCollisionShapeType.BOX, False)
        else:
            meshes_sub.add_simple_collisions(mesh, unreal.ScriptCollisionShapeType.BOX)
    elif collision == "convex":
        meshes_sub.set_convex_decomposition_collisions(mesh, 8, 24, 200000)
    meshes_sub.set_collision_complexity(mesh, unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE if collision == "complex" else unreal.CollisionTraceFlag.CTF_USE_DEFAULT)


def mesh_height(mesh):
    box = mesh.get_bounding_box()
    return box.max.z - box.min.z


# ---------------------------------------------------------------- materials


def new_material(name):
    """An empty material: made, or emptied when it is there from an earlier run (its users keep it)."""
    folder = f"{ROOT}/Materials"
    path = f"{folder}/{name}"
    if lib.does_asset_exist(path):
        m = lib.load_asset(path)
        mel.delete_all_material_expressions(m)
    else:
        m = tools.create_asset(name, folder, unreal.Material, unreal.MaterialFactoryNew())
    for flag in ("used_with_instanced_static_meshes", "used_with_nanite"):
        try:
            m.set_editor_property(flag, True)
        except Exception:
            pass
    return m


def node(m, cls, x, y, **props):
    e = mel.create_material_expression(m, cls, x, y)
    for k, v in props.items():
        e.set_editor_property(k, v)
    return e


def link(a, out, b, inp):
    if not mel.connect_material_expressions(a, out, b, inp):
        raise RuntimeError(f"could not link {a.get_name()}.{out} -> {b.get_name()}.{inp}")


def to(a, out, prop):
    if not mel.connect_material_property(a, out, prop):
        raise RuntimeError(f"could not link {a.get_name()}.{out} -> {prop}")


def const(m, v, x, y):
    return node(m, unreal.MaterialExpressionConstant, x, y, r=float(v))


def mul(m, a, aout, b, bout, x, y):
    e = node(m, unreal.MaterialExpressionMultiply, x, y)
    link(a, aout, e, "A")
    link(b, bout, e, "B")
    return e


def add(m, a, aout, b, bout, x, y):
    e = node(m, unreal.MaterialExpressionAdd, x, y)
    link(a, aout, e, "A")
    link(b, bout, e, "B")
    return e


def tex_param(m, name, tex, kind, x, y, shared=False):
    st = {"color": unreal.MaterialSamplerType.SAMPLERTYPE_COLOR, "normal": unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL,
          "arm": unreal.MaterialSamplerType.SAMPLERTYPE_MASKS}[kind]
    e = node(m, unreal.MaterialExpressionTextureSampleParameter2D, x, y, parameter_name=name, texture=tex, sampler_type=st)
    if shared:
        e.set_editor_property("sampler_source", unreal.SamplerSourceMode.SSM_WRAP_WORLD_GROUP_SETTINGS)
    return e


def surface_material(tex):
    """M_Surface: a scanned surface (colour, normal, AO-roughness-metal) tiled in metres (the meshes' UVs are metres)."""
    m = new_material("M_Surface")
    tc = node(m, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    til = node(m, unreal.MaterialExpressionScalarParameter, -1100, 150, parameter_name="Tiling", default_value=0.5)
    uv = mul(m, tc, "", til, "", -900, 50)
    col = tex_param(m, "Color", tex["color"], "color", -650, -250)
    nor = tex_param(m, "Normal", tex["normal"], "normal", -650, 50)
    arm = tex_param(m, "ARM", tex["arm"], "arm", -650, 350)
    for t in (col, nor, arm):
        link(uv, "", t, "UVs")
    tint = node(m, unreal.MaterialExpressionVectorParameter, -650, -450, parameter_name="Tint", default_value=unreal.LinearColor(1, 1, 1, 1))
    base = mul(m, col, "RGB", tint, "", -350, -300)
    to(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    to(nor, "RGB", unreal.MaterialProperty.MP_NORMAL)
    to(arm, "R", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
    rm = node(m, unreal.MaterialExpressionScalarParameter, -650, 600, parameter_name="RoughnessScale", default_value=1.0)
    rough = mul(m, arm, "G", rm, "", -350, 450)
    to(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    to(arm, "B", unreal.MaterialProperty.MP_METALLIC)
    mel.recompile_material(m)
    return m


def flat_material():
    """M_Flat: one colour (painted metal, glass, plastic)."""
    m = new_material("M_Flat")
    c = node(m, unreal.MaterialExpressionVectorParameter, -500, -100, parameter_name="Color", default_value=unreal.LinearColor(0.5, 0.5, 0.5, 1))
    r = node(m, unreal.MaterialExpressionScalarParameter, -500, 100, parameter_name="Roughness", default_value=0.5)
    me = node(m, unreal.MaterialExpressionScalarParameter, -500, 200, parameter_name="Metallic", default_value=0.0)
    sp = node(m, unreal.MaterialExpressionScalarParameter, -500, 300, parameter_name="Specular", default_value=0.5)
    to(c, "", unreal.MaterialProperty.MP_BASE_COLOR)
    to(r, "", unreal.MaterialProperty.MP_ROUGHNESS)
    to(me, "", unreal.MaterialProperty.MP_METALLIC)
    to(sp, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(m)
    return m


def car_paint_material(rust):
    """M_CarPaint: a car's paint, worn: patches of rust where a fractal noise over the body runs past 1 - Rust,
    road dust rising from the sills (Dust), the rust and dust rough and dull."""
    m = new_material("M_CarPaint")
    col = node(m, unreal.MaterialExpressionVectorParameter, -900, -300, parameter_name="Color", default_value=unreal.LinearColor(0.5, 0.5, 0.5, 1))
    rgh = node(m, unreal.MaterialExpressionScalarParameter, -900, 500, parameter_name="Roughness", default_value=0.4)
    met = node(m, unreal.MaterialExpressionScalarParameter, -900, 600, parameter_name="Metallic", default_value=0.0)
    spc = node(m, unreal.MaterialExpressionScalarParameter, -900, 700, parameter_name="Specular", default_value=0.5)
    amt = node(m, unreal.MaterialExpressionScalarParameter, -1300, 150, parameter_name="Rust", default_value=0.15)
    dust = node(m, unreal.MaterialExpressionScalarParameter, -1300, 350, parameter_name="Dust", default_value=0.6)
    pos = node(m, unreal.MaterialExpressionLocalPosition, -1700, 0)
    n1 = node(m, unreal.MaterialExpressionNoise, -1500, 0, scale=0.025, levels=5, output_min=0.0, output_max=1.0, quality=1)
    link(pos, "", n1, "")  # its first input: Position
    # rust: (noise - (1 - Rust)) * 8, clamped
    thr = node(m, unreal.MaterialExpressionOneMinus, -1150, 150)
    link(amt, "", thr, "")
    sub = node(m, unreal.MaterialExpressionSubtract, -1000, 50)
    link(n1, "", sub, "A")
    link(thr, "", sub, "B")
    rmask = node(m, unreal.MaterialExpressionSaturate, -700, 50)
    link(mul(m, sub, "", const(m, 8.0, -1000, 200), "", -850, 50), "", rmask, "")
    rtex = tex_param(m, "RustColor", rust["color"], "color", -900, -100)
    tc = node(m, unreal.MaterialExpressionTextureCoordinate, -1100, -100)
    link(tc, "", rtex, "UVs")
    paint = node(m, unreal.MaterialExpressionLinearInterpolate, -500, -200)
    link(col, "", paint, "A")
    link(rtex, "RGB", paint, "B")
    link(rmask, "", paint, "Alpha")
    # dust: strongest at the sills (local z under 0.7 m), broken up by a finer noise
    zc = node(m, unreal.MaterialExpressionComponentMask, -1500, 300, r=False, g=False, b=True, a=False)
    link(pos, "", zc, "")
    low = node(m, unreal.MaterialExpressionSubtract, -1300, 450)
    link(const(m, 90.0, -1500, 450), "", low, "A")
    link(zc, "", low, "B")
    lowm = node(m, unreal.MaterialExpressionSaturate, -1000, 450)
    link(mul(m, low, "", const(m, 1.0 / 70.0, -1300, 600), "", -1150, 450), "", lowm, "")
    n2 = node(m, unreal.MaterialExpressionNoise, -1500, 700, scale=0.06, levels=3, output_min=0.4, output_max=1.0, quality=1)
    link(pos, "", n2, "")  # its first input: Position
    dmask = node(m, unreal.MaterialExpressionSaturate, -600, 450)
    link(mul(m, mul(m, lowm, "", n2, "", -850, 500), "", dust, "", -750, 450), "", dmask, "")
    base = node(m, unreal.MaterialExpressionLinearInterpolate, -300, -100)
    link(paint, "", base, "A")
    link(node(m, unreal.MaterialExpressionConstant3Vector, -500, 0, constant=unreal.LinearColor(0.36, 0.3, 0.22, 1)), "", base, "B")
    link(dmask, "", base, "Alpha")
    to(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    worn = node(m, unreal.MaterialExpressionMax, -500, 300)
    link(rmask, "", worn, "A")
    link(dmask, "", worn, "B")
    r_out = node(m, unreal.MaterialExpressionLinearInterpolate, -300, 400)
    link(rgh, "", r_out, "A")
    link(const(m, 0.9, -500, 450), "", r_out, "B")
    link(worn, "", r_out, "Alpha")
    to(r_out, "", unreal.MaterialProperty.MP_ROUGHNESS)
    m_out = node(m, unreal.MaterialExpressionLinearInterpolate, -300, 600)
    link(met, "", m_out, "A")
    link(const(m, 0.0, -500, 650), "", m_out, "B")
    link(worn, "", m_out, "Alpha")
    to(m_out, "", unreal.MaterialProperty.MP_METALLIC)
    to(spc, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(m)
    return m


def paint_material(tex):
    """M_Paint: one of interior_tex.py's pictures (no normal map), repeating every 1/Tiling of the mesh's UVs;
    Emissive lights it from within (stained glass, bulbs)."""
    m = new_material("M_Paint")
    tc = node(m, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    til = node(m, unreal.MaterialExpressionScalarParameter, -1100, 150, parameter_name="Tiling", default_value=1.0)
    col = tex_param(m, "Color", tex, "color", -650, -100)
    link(mul(m, tc, "", til, "", -900, 50), "", col, "UVs")
    tint = node(m, unreal.MaterialExpressionVectorParameter, -650, -350, parameter_name="Tint", default_value=unreal.LinearColor(1, 1, 1, 1))
    base = mul(m, col, "RGB", tint, "", -350, -200)
    to(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    rough = node(m, unreal.MaterialExpressionScalarParameter, -650, 200, parameter_name="Roughness", default_value=0.6)
    to(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    em = node(m, unreal.MaterialExpressionScalarParameter, -650, 350, parameter_name="Emissive", default_value=0.0)
    to(mul(m, base, "", em, "", -350, 300), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.recompile_material(m)
    return m


def glass_material():
    """M_Glass: thin clear glass in the furniture (lanterns, frames, a cabinet's doors)."""
    m = new_material("M_Glass")
    m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    m.set_editor_property("two_sided", True)
    setp(m, translucency_lighting_mode=unreal.TranslucencyLightingMode.TLM_SURFACE)
    to(node(m, unreal.MaterialExpressionConstant3Vector, -500, -100, constant=unreal.LinearColor(0.6, 0.62, 0.6, 1)), "", unreal.MaterialProperty.MP_BASE_COLOR)
    to(const(m, 0.05, -500, 50), "", unreal.MaterialProperty.MP_ROUGHNESS)
    to(const(m, 0.12, -500, 150), "", unreal.MaterialProperty.MP_OPACITY)
    to(const(m, 0.5, -500, 250), "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(m)
    return m


def scan_material(name, leaves, defaults, masked=False):
    """M_Scan / M_ScanLeaves: a Poly Haven model's own textures (glTF: OpenGL normals, AO-roughness-metal).
    Leaves are modelled, not cut out of cards: solid, both sides, lit through."""
    m = new_material(name)
    if leaves:
        m.set_editor_property("two_sided", True)
        m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    if masked:
        # cut out by the colour's alpha (house plants' leaf cards, a sofa's fringe)
        m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
        m.set_editor_property("two_sided", True)
    # a parameter without a texture does not compile: any of ours (set up for its kind) stands in
    col = tex_param(m, "Color", defaults["color"], "color", -700, -200)
    nor = tex_param(m, "Normal", defaults["normal"], "normal", -700, 100)
    arm = tex_param(m, "ARM", defaults["arm"], "arm", -700, 400)
    tint = node(m, unreal.MaterialExpressionVectorParameter, -700, -400, parameter_name="Tint", default_value=unreal.LinearColor(1, 1, 1, 1))
    base = mul(m, col, "RGB", tint, "", -400, -250)
    to(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    # OpenGL normal maps: green points the other way in Unreal
    flip = node(m, unreal.MaterialExpressionConstant3Vector, -700, 250, constant=unreal.LinearColor(1, -1, 1, 1))
    to(mul(m, nor, "RGB", flip, "", -400, 100), "", unreal.MaterialProperty.MP_NORMAL)
    to(arm, "R", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
    to(arm, "G", unreal.MaterialProperty.MP_ROUGHNESS)
    to(arm, "B", unreal.MaterialProperty.MP_METALLIC)
    if leaves:
        to(mul(m, base, "", const(m, 0.7, -500, 550), "", -250, 500), "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)
    if masked:
        to(col, "A", unreal.MaterialProperty.MP_OPACITY_MASK)
    mel.recompile_material(m)
    return m


def scan_slots(key, mesh, m_scan, m_leaves, m_masked=None, m_glass=None):
    """Gives each slot of a Poly Haven model our scan material with the textures its glTF material had
    (the importer's own materials are kept in the model's folder as the record of which textures go where)."""
    imported = {i.get_name(): i for i in assets_of(f"{ROOT}/PolyHaven/{key}", unreal.MaterialInstanceConstant)}
    for i, slot in enumerate(mesh.get_editor_property("static_materials")):
        name = str(slot.get_editor_property("material_slot_name"))
        src = imported.get(name)
        if not src:
            log(f"{key}: slot {name} has no imported material to take textures from")
            continue
        tex = {str(p.parameter_info.name): p.parameter_value for p in src.get_editor_property("texture_parameter_values")}
        # the importer's maps, set up as their kind so the samplers accept them
        for k, comp in (("NormalTexture", unreal.TextureCompressionSettings.TC_NORMALMAP),
                        ("MetallicRoughnessTexture", unreal.TextureCompressionSettings.TC_MASKS)):
            t = tex.get(k)
            if t and (t.get_editor_property("compression_settings") != comp or t.get_editor_property("srgb")):
                t.set_editor_property("srgb", False)
                t.set_editor_property("compression_settings", comp)
                lib.save_asset(t.get_path_name())
        low = name.lower()
        if m_glass and ("glass" in low or "flame" in low):
            mesh.set_material(i, m_glass)
            continue
        leaves = "leaves" in low or key == "shrub"
        parent = m_leaves if leaves else m_scan
        if m_masked and key in INDOOR and ("leaves" in low or "fringe" in low):
            parent = m_masked
        mi = instance(parent, f"MI_{key}_{i}",
                      textures={"Color": tex.get("BaseColorTexture"), "Normal": tex.get("NormalTexture"),
                                "ARM": tex.get("MetallicRoughnessTexture")})
        mesh.set_material(i, mi)


def foliage_material(tex):
    """M_Foliage: leaf cards, cut out by the texture's alpha, lit through from behind."""
    m = new_material("M_Foliage")
    m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
    m.set_editor_property("two_sided", True)
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    t = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -600, 0, parameter_name="Color", texture=tex)
    tint = node(m, unreal.MaterialExpressionVectorParameter, -600, -250, parameter_name="Tint", default_value=unreal.LinearColor(1.15, 1.15, 1.0, 1))
    base = mul(m, t, "RGB", tint, "", -300, -100)
    to(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    to(t, "A", unreal.MaterialProperty.MP_OPACITY_MASK)
    ss = mul(m, base, "", const(m, 0.6, -500, 250), "", -300, 200)
    to(ss, "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)
    to(const(m, 0.75, -300, 350), "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(m)
    return m


def far_material(tex, colours, layout):
    """M_Far: the far land's colours (kit.py's far_color.png, laid over the land by the mesh's second
    UV set), broken up by a ground texture."""
    m = new_material("M_Far")
    # the mesh's second UV set (kit.py) says where each point is in the picture
    uv = node(m, unreal.MaterialExpressionTextureCoordinate, -700, -300, coordinate_index=1)
    c = node(m, unreal.MaterialExpressionTextureSample, -550, -300, texture=colours)
    link(uv, "", c, "UVs")
    tc = node(m, unreal.MaterialExpressionTextureCoordinate, -900, 100)
    uvd = mul(m, tc, "", const(m, 2.5, -900, 220), "", -750, 100)
    t = node(m, unreal.MaterialExpressionTextureSample, -550, 100, texture=tex)
    link(uvd, "", t, "UVs")
    lerp = node(m, unreal.MaterialExpressionLinearInterpolate, -300, 100)
    link(const(m, 0.8, -450, 280), "", lerp, "A")
    link(const(m, 1.2, -450, 340), "", lerp, "B")
    link(t, "G", lerp, "Alpha")
    base = mul(m, c, "RGB", lerp, "", -150, -50)
    debug = os.environ.get("FPV_FAR_DEBUG", "")
    if debug == "1":
        # where the picture is read, in bands: red = west to east, green = south to north, 8 bands each way
        base = node(m, unreal.MaterialExpressionFrac, -300, -450)
        link(mul(m, uv, "", const(m, 8.0, -450, -500), "", -400, -450), "", base, "")
    elif debug == "2":
        base = c  # the picture alone
    elif debug == "3":
        base = node(m, unreal.MaterialExpressionVertexColor, -300, -450)  # kit.py's vertex colours
    to(base, "", unreal.MaterialProperty.MP_BASE_COLOR)
    to(const(m, 1.0, -150, 200), "", unreal.MaterialProperty.MP_ROUGHNESS)
    # matte: scrub and woods seen from kilometres away have no sheen, even at a grazing angle (0 turns
    # Unreal's specular, grazing Fresnel included, fully off)
    to(const(m, 0.0, -150, 260), "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(m)
    return m


def landscape_material(textures, layers, far_colours, far_grid):
    """M_Landscape: one scanned surface per layer, blended by the painted weights, tiled in world metres,
    each broken up by its own colour at a much larger scale so the tiling does not show from the air.
    Over its last 260 m it turns into the far land's own colours (far_colours, kit.py's picture), so the
    village's ground and the hills beyond meet without a line."""
    m = new_material("M_Landscape")
    wp = node(m, unreal.MaterialExpressionWorldPosition, -2600, 0)
    xy = node(m, unreal.MaterialExpressionComponentMask, -2400, 0, r=True, g=True, b=False, a=False)
    link(wp, "", xy, "")
    acc = {}
    detail = {}
    y = -1800
    for i, name in enumerate(layers):
        tex = textures[name]
        size = TEXTURES[name][1]
        uv = mul(m, xy, "", const(m, 1.0 / (size * 100.0), -2200, y + 120), "", -2000, y)
        uvm = mul(m, xy, "", const(m, 1.0 / (size * 100.0 * 9.7), -2200, y + 260), "", -2000, y + 200)
        c = tex_param(m, f"{name}_Color", tex["color"], "color", -1700, y, shared=True)
        cm = tex_param(m, f"{name}_Macro", tex["color"], "color", -1700, y + 150, shared=True)
        n = tex_param(m, f"{name}_Normal", tex["normal"], "normal", -1700, y + 300, shared=True)
        a = tex_param(m, f"{name}_ARM", tex["arm"], "arm", -1700, y + 450, shared=True)
        link(uv, "", c, "UVs")
        link(uvm, "", cm, "UVs")
        link(uv, "", n, "UVs")
        link(uv, "", a, "UVs")
        # colour x (0.65 .. 1.35 from the large-scale sample's green)
        vary = node(m, unreal.MaterialExpressionLinearInterpolate, -1400, y + 150)
        link(const(m, 0.65, -1550, y + 120), "", vary, "A")
        link(const(m, 1.35, -1550, y + 180), "", vary, "B")
        link(cm, "G", vary, "Alpha")
        col = mul(m, c, "RGB", vary, "", -1200, y)
        detail[name] = c
        w = node(m, unreal.MaterialExpressionLandscapeLayerSample, -1200, y + 300, parameter_name=name)
        for key, src, out in (("col", col, ""), ("nor", n, "RGB"), ("arm", a, "RGB")):
            weighted = mul(m, src, out, w, "", -950, y + {"col": 0, "nor": 150, "arm": 300}[key])
            acc[key] = weighted if key not in acc else add(m, acc[key], "", weighted, "", -700, y + {"col": 0, "nor": 150, "arm": 300}[key])
        y += 700
    # --- the edge: world (cm, centred on the landscape) to village metres, then to the far picture's UVs
    # (u west to east, v south to north; one pixel per far grid point, as kit.py writes it)
    x0, y0, step, nx, ny, half = far_grid
    wx = node(m, unreal.MaterialExpressionComponentMask, -2400, 3600, r=True, g=False, b=False, a=False)
    wy = node(m, unreal.MaterialExpressionComponentMask, -2400, 3700, r=False, g=True, b=False, a=False)
    link(wp, "", wx, "")
    link(wp, "", wy, "")
    # village x = world Y / 100 + half, village y = world X / 100 + half
    u = add(m, mul(m, wy, "", const(m, 1.0 / (100.0 * step * nx), -2200, 3800), "", -2000, 3700), "",
            const(m, ((half - x0) / step + 0.5) / nx, -2000, 3800), "", -1800, 3700)
    v = add(m, mul(m, wx, "", const(m, 1.0 / (100.0 * step * ny), -2200, 3600), "", -2000, 3600), "",
            const(m, ((half - y0) / step + 0.5) / ny, -2000, 3650), "", -1800, 3600)
    uv = node(m, unreal.MaterialExpressionAppendVector, -1600, 3650)
    link(u, "", uv, "A")
    link(v, "", uv, "B")
    far = node(m, unreal.MaterialExpressionTextureSample, -1400, 3650, texture=far_colours)
    link(uv, "", far, "UVs")
    # the far material's own break-up (0.8 .. 1.2 from a ground texture), here from the scrub layer's sample
    fv = node(m, unreal.MaterialExpressionLinearInterpolate, -1200, 3800)
    link(const(m, 0.8, -1350, 3850), "", fv, "A")
    link(const(m, 1.2, -1350, 3900), "", fv, "B")
    link(detail["scrub"], "G", fv, "Alpha")
    farc = mul(m, far, "RGB", fv, "", -1000, 3650)
    # distance (m) to the nearest edge: half - max(|X|, |Y|) / 100; weight 1 from 10 m in, 0 from 260 m in
    ax = node(m, unreal.MaterialExpressionAbs, -2200, 3400)
    ay = node(m, unreal.MaterialExpressionAbs, -2200, 3480)
    link(wx, "", ax, "")
    link(wy, "", ay, "")
    mx = node(m, unreal.MaterialExpressionMax, -2000, 3440)
    link(ax, "", mx, "A")
    link(ay, "", mx, "B")
    # (max/100 - (half - 260)) / 250, clamped
    lin = add(m, mul(m, mx, "", const(m, 1.0 / (100.0 * 250.0), -1900, 3500), "", -1800, 3440), "",
              const(m, -(half - 260.0) / 250.0, -1800, 3500), "", -1600, 3440)
    sat = node(m, unreal.MaterialExpressionSaturate, -1400, 3440)
    link(lin, "", sat, "")
    # smoothstep, s * s * (3 - 2 s): eased at both ends, the far land's colours reached well before the edge
    s2 = mul(m, sat, "", sat, "", -1300, 3380)
    three = add(m, mul(m, sat, "", const(m, -2.0, -1400, 3540), "", -1300, 3500), "", const(m, 3.0, -1300, 3560), "", -1200, 3500)
    edge = mul(m, s2, "", three, "", -1100, 3440)
    # dusty, sun-bleached ground: the scans are a good deal more saturated than a Lebanese summer hillside
    grey = node(m, unreal.MaterialExpressionDesaturation, -800, 0)
    link(acc["col"], "", grey, "")
    link(const(m, 0.4, -950, 80), "", grey, "Fraction")
    col = node(m, unreal.MaterialExpressionLinearInterpolate, -600, 0)
    link(grey, "", col, "A")
    link(farc, "", col, "B")
    link(edge, "", col, "Alpha")
    edge_debug = os.environ.get("FPV_EDGE_DEBUG", "")
    if edge_debug == "1":
        col = farc  # the far land's colours everywhere: shows where the picture is read
    elif edge_debug == "2":
        col = edge  # the blend weight: white where the far colours have taken over
    to(col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    to(acc["nor"], "", unreal.MaterialProperty.MP_NORMAL)
    arm = acc["arm"]
    for ch, prop in (("r", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION), ("g", unreal.MaterialProperty.MP_ROUGHNESS)):
        mask = node(m, unreal.MaterialExpressionComponentMask, -400, 0 if ch == "r" else 150, r=ch == "r", g=ch == "g", b=False, a=False)
        link(arm, "", mask, "")
        to(mask, "", prop)
    spec = node(m, unreal.MaterialExpressionLinearInterpolate, -400, 300)
    link(const(m, 0.35, -550, 300), "", spec, "A")
    link(const(m, 0.0, -550, 350), "", spec, "B")  # matte like the far land
    link(edge, "", spec, "Alpha")
    to(spec, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(m)
    return m


def instance(parent, name, scalars=None, vectors=None, textures=None):
    folder = f"{ROOT}/Materials"
    path = f"{folder}/{name}"
    if lib.does_asset_exist(path):
        mi = lib.load_asset(path)
    else:
        mi = tools.create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mi, parent)
    for k, v in (scalars or {}).items():
        mel.set_material_instance_scalar_parameter_value(mi, k, float(v))
    for k, v in (vectors or {}).items():
        mel.set_material_instance_vector_parameter_value(mi, k, unreal.LinearColor(*v, 1.0))
    for k, v in (textures or {}).items():
        if v:
            mel.set_material_instance_texture_parameter_value(mi, k, v)
    mel.update_material_instance(mi)
    return mi


# slot name -> (Color, Roughness, Metallic, Specular) for the flat ones
FLAT = {
    "glass": ((0.012, 0.016, 0.02), 0.04, 0.0, 0.8),
    "frame": ((0.09, 0.09, 0.09), 0.45, 0.6, 0.5),
    "alu": ((0.55, 0.56, 0.57), 0.35, 1.0, 0.5),
    "shutter_green": ((0.05, 0.14, 0.08), 0.6, 0.0, 0.5),
    "shutter_blue": ((0.05, 0.12, 0.22), 0.6, 0.0, 0.5),
    "iron": ((0.03, 0.03, 0.03), 0.6, 0.7, 0.5),
    "tank": ((0.012, 0.012, 0.013), 0.45, 0.0, 0.5),
    "solar": ((0.02, 0.03, 0.06), 0.1, 0.3, 0.6),
    "metal": ((0.5, 0.5, 0.5), 0.45, 1.0, 0.5),
    "wood": ((0.22, 0.13, 0.07), 0.7, 0.0, 0.4),
    "door_green": ((0.04, 0.12, 0.07), 0.5, 0.0, 0.5),
    "awning": ((0.42, 0.05, 0.04), 0.85, 0.0, 0.3),
    "sign": ((0.75, 0.7, 0.55), 0.6, 0.0, 0.5),
    "white": ((0.75, 0.75, 0.73), 0.4, 0.0, 0.5),
    "bark": ((0.1, 0.075, 0.05), 0.9, 0.0, 0.3),
    "pole": ((0.4, 0.4, 0.38), 0.85, 0.0, 0.4),
    "wire": ((0.02, 0.02, 0.02), 0.5, 0.2, 0.5),
    "soffit": ((0.45, 0.4, 0.33), 0.9, 0.0, 0.4),
    "water": ((0.008, 0.03, 0.045), 0.05, 0.0, 0.6),
    "tyre": ((0.015, 0.015, 0.015), 0.85, 0.0, 0.3),
    "taillight": ((0.35, 0.02, 0.02), 0.2, 0.0, 0.7),
    "chrome": ((0.8, 0.8, 0.8), 0.12, 1.0, 0.5),
    "lens": ((0.7, 0.7, 0.65), 0.05, 0.0, 0.8),
    "paint": ((0.7, 0.7, 0.68), 0.3, 0.0, 0.6),
    "paint2": ((0.25, 0.32, 0.2), 0.5, 0.0, 0.5),
    "rim": ((0.32, 0.32, 0.31), 0.55, 0.8, 0.5),
    "amber": ((0.8, 0.35, 0.03), 0.15, 0.0, 0.8),
    "canvas": ((0.17, 0.18, 0.1), 0.9, 0.0, 0.3),
    "canvas_dark": ((0.11, 0.12, 0.07), 0.9, 0.0, 0.3),
    "canvas_blue": ((0.07, 0.15, 0.2), 0.85, 0.0, 0.3),
    # the washing
    "cloth_a": ((0.7, 0.7, 0.68), 0.9, 0.0, 0.3),
    "cloth_b": ((0.3, 0.06, 0.06), 0.9, 0.0, 0.3),
    "cloth_c": ((0.06, 0.1, 0.22), 0.9, 0.0, 0.3),
    "cloth_d": ((0.35, 0.22, 0.27), 0.9, 0.0, 0.3),
    "cloth_e": ((0.4, 0.34, 0.2), 0.9, 0.0, 0.3),
    # farmland and road clutter
    "plastic": ((0.62, 0.64, 0.6), 0.35, 0.0, 0.5),
    "plastic_old": ((0.46, 0.45, 0.4), 0.6, 0.0, 0.4),
    "hay": ((0.42, 0.33, 0.16), 0.95, 0.0, 0.3),
    "patch_new": ((0.03, 0.03, 0.032), 0.8, 0.0, 0.4),
    "patch_old": ((0.13, 0.125, 0.12), 0.9, 0.0, 0.4),
}
# car paints, as level.py gives them out (layout's car rows carry an index): mostly white, silver and grey,
# as on any Lebanese street, then a few colours
PAINTS = [((0.72, 0.72, 0.7), 0.25, 0.0, 0.6), ((0.42, 0.43, 0.44), 0.25, 0.6, 0.6), ((0.15, 0.15, 0.16), 0.3, 0.3, 0.6),
          ((0.72, 0.72, 0.7), 0.25, 0.0, 0.6), ((0.3, 0.03, 0.03), 0.3, 0.2, 0.6), ((0.04, 0.08, 0.2), 0.3, 0.3, 0.6),
          ((0.5, 0.45, 0.35), 0.3, 0.2, 0.6),
          # old cars' faded, chalky paint: cream, sky blue, olive
          ((0.6, 0.53, 0.4), 0.65, 0.0, 0.4), ((0.3, 0.42, 0.5), 0.6, 0.0, 0.4), ((0.22, 0.24, 0.13), 0.6, 0.0, 0.4)]
# the colours plastered houses are painted: white, cream, pale yellow, light grey, salmon, sand
PLASTER_TINTS = [(0.98, 0.97, 0.94), (1.0, 0.93, 0.8), (1.0, 0.85, 0.58), (0.8, 0.8, 0.78), (1.0, 0.8, 0.68), (0.95, 0.88, 0.74)]
# slot name -> (texture key, tint)
SURF = {
    "stone": ("stone", (1.0, 0.97, 0.92)),
    "ashlar": ("ashlar", (1.0, 1.0, 1.0)),
    "plaster": ("plaster", (0.95, 0.94, 0.9)),
    "render": ("render", (1.0, 0.96, 0.88)),
    "concrete": ("concrete", (1.0, 1.0, 1.0)),
    "roughcon": ("roughcon", (0.95, 0.95, 0.95)),
    "tiles": ("tiles", (1.0, 1.0, 1.0)),
    "drystone": ("drystone", (1.05, 1.0, 0.92)),
    "block": ("concrete", (0.74, 0.77, 0.8)),  # bare grey concrete block (the texture itself is warm)
}


def assign_slots(mesh, mats):
    """Sets every slot's material in one change (one rebuild of the mesh, with what setup_mesh held back)."""
    slots = list(mesh.get_editor_property("static_materials"))
    for slot in slots:
        name = str(slot.get_editor_property("material_slot_name")).split(".")[0].lower()
        if name in mats:
            slot.set_editor_property("material_interface", mats[name])
        else:
            log(f"{mesh.get_name()}: slot {name} keeps its imported material")
    mesh.set_editor_property("static_materials", slots)


# ---------------------------------------------------------------- the level


def find_layer_info(folder, name):
    if not lib.does_directory_exist(folder):
        return None
    for info in assets_of(folder, unreal.LandscapeLayerInfoObject):
        try:
            layer = str(info.get_editor_property("layer_name"))
        except Exception:
            layer = info.get_name().split("_LayerInfo")[0]
        if layer == name:
            return info
    return None


def house_mesh(h):
    """As layout.house_mesh: the kit or open variant, '_np' (no plinth) on a basement."""
    return (h.get("variant") or h["kit"]) + ("_np" if h.get("basement") else "")


def W(layout, x, y, z):
    s = layout["size"] / 2
    return unreal.Vector((y - s) * 100.0, (x - s) * 100.0, z * 100.0)


def spawn(cls, loc, yaw=0.0, pitch=0.0, label=None, folder=None):
    a = actors.spawn_actor_from_class(cls, loc, unreal.Rotator(roll=0.0, pitch=pitch, yaw=yaw))
    if label:
        a.set_actor_label(label)
    if folder:
        a.set_folder_path(folder)
    return a


def mesh_actor(mesh, loc, yaw=0.0, label=None, folder=None, scale=None, material=None):
    a = spawn(unreal.StaticMeshActor, loc, yaw, label=label, folder=folder)
    c = a.static_mesh_component
    c.set_static_mesh(mesh)
    if scale:
        a.set_actor_scale3d(scale)
    if material:
        c.set_material(0, material)
    return a


def scatter(layout, name, mesh, rows, base_scale=1.0, solid=True, canopy=None, trunk=None, cull=0.0, shadow=True, folder="Village/Scatter"):
    a = spawn(unreal.FpvScatter, unreal.Vector(0, 0, 0), label=name, folder=folder)
    xf = []
    for r in rows:
        x, y, z, yaw, s = r[:5]
        xf.append(unreal.Transform(W(layout, x, y, z), unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw), unreal.Vector(s * base_scale, s * base_scale, s * base_scale)))
    a.set_editor_property("mesh", mesh)
    a.set_editor_property("instances", xf)
    a.set_editor_property("solid", solid)
    a.set_editor_property("cast_shadow", shadow)
    a.set_editor_property("cull_distance", float(cull))
    if canopy:
        a.set_editor_property("canopy_shape", unreal.Vector(*canopy))
    if trunk:
        a.set_editor_property("trunk", unreal.Vector2D(*trunk))
    a.build()
    log(f"scatter {name}: {len(xf)}")
    return a


def wall_scatter(layout, name, mesh, rows):
    a = spawn(unreal.FpvScatter, unreal.Vector(0, 0, 0), label=name, folder="Village/Scatter")
    # [x, y, z, yaw, length scale, height scale (newer layouts)]
    xf = [unreal.Transform(W(layout, r[0], r[1], r[2]), unreal.Rotator(roll=0.0, pitch=0.0, yaw=r[3]),
                           unreal.Vector(r[4], 1.0, r[5] if len(r) > 5 else 1.0)) for r in rows]
    a.set_editor_property("mesh", mesh)
    a.set_editor_property("instances", xf)
    a.set_editor_property("solid", True)
    a.build()
    log(f"scatter {name}: {len(xf)}")


def setp(obj, **props):
    """Sets editor properties, logging (not stopping on) a name this engine version does not have."""
    for k, v in props.items():
        try:
            obj.set_editor_property(k, v)
        except Exception as e:
            log(f"{obj.get_name()}.{k}: {e}")


def sky_and_light():
    # a hazy summer late morning: the sun well up (a low one turned every slope orange and the hills to bands)
    sun = spawn(unreal.DirectionalLight, unreal.Vector(0, 0, 120000), yaw=110.0, pitch=-52.0, label="Sun", folder="Village/Sky")
    lc = sun.get_component_by_class(unreal.DirectionalLightComponent)
    lc.set_mobility(unreal.ComponentMobility.MOVABLE)
    setp(lc, intensity=100000.0, atmosphere_sun_light=True, light_source_angle=0.53)
    spawn(unreal.SkyAtmosphere, unreal.Vector(0, 0, 0), label="SkyAtmosphere", folder="Village/Sky")
    sky = spawn(unreal.SkyLight, unreal.Vector(0, 0, 100000), label="SkyLight", folder="Village/Sky")
    sc = sky.get_component_by_class(unreal.SkyLightComponent)
    sc.set_mobility(unreal.ComponentMobility.MOVABLE)
    setp(sc, real_time_capture=True)
    # light haze, thickest down toward the coast. Thicker (0.004) laid a cream veil over every hill
    # a few km off and hid their greens; FPV_FOG_DENSITY overrides it to compare looks
    fog = spawn(unreal.ExponentialHeightFog, unreal.Vector(0, 0, 20000), label="HeightFog", folder="Village/Sky")
    fc = fog.get_component_by_class(unreal.ExponentialHeightFogComponent)
    density = float(os.environ.get("FPV_FOG_DENSITY") or 0.0016)
    setp(fc, fog_density=density, fog_height_falloff=0.3, enable_volumetric_fog=True,
         volumetric_fog_scattering_distribution=0.4, volumetric_fog_extinction_scale=0.6)
    spawn(unreal.VolumetricCloud, unreal.Vector(0, 0, 0), label="Clouds", folder="Village/Sky")
    pp = spawn(unreal.PostProcessVolume, unreal.Vector(0, 0, 0), label="PostProcess", folder="Village/Sky")
    pp.set_editor_property("unbound", True)
    s = pp.get_editor_property("settings")
    # EV100 range: sunlit village 12.5-15.5; down to 4.5 (a room stays a little dim) so the camera opens up inside the open houses, as a real one does,
    # and quickly (3 stops a second, not 1): a drone flies through a window in a moment
    for k, v in (("auto_exposure_min_brightness", 4.5), ("auto_exposure_max_brightness", 15.5), ("auto_exposure_bias", 0.0),
                 ("auto_exposure_speed_down", 3.0), ("auto_exposure_speed_up", 4.0),
                 # meter on the middle of the picture's brightness, not on a bright window in a dark room
                 ("auto_exposure_low_percent", 40.0), ("auto_exposure_high_percent", 85.0),
                 # local exposure, as a phone camera's HDR: a room seen with bright windows keeps its walls readable
                 ("local_exposure_shadow_contrast_scale", 0.7), ("local_exposure_highlight_contrast_scale", 0.75),
                 ("bloom_intensity", 0.35), ("vignette_intensity", 0.3), ("motion_blur_amount", 0.0),
                 ("scene_fringe_intensity", 0.25), ("film_grain_intensity", 0.08)):
        try:
            s.set_editor_property("override_" + k, True)
            s.set_editor_property(k, v)
        except Exception as e:
            log(f"post process {k}: {e}")
    pp.set_editor_property("settings", s)


def relight():
    """FPV_VILLAGE_LOOK=1: only the sun, sky, fog and camera look again, in the saved level (seconds, not minutes)."""
    if not levels.load_level(MAP):
        raise RuntimeError("could not open the level: build it first")
    old = [a for a in actors.get_all_level_actors() if str(a.get_folder_path()) == "Village/Sky"]
    actors.destroy_actors(old)
    sky_and_light()
    with open(os.path.join(SRC, "layout.json")) as f:
        layout = json.load(f)
    far_material(lib.load_asset(f"{ROOT}/Textures/scrub/T_scrub_color"), lib.load_asset(f"{ROOT}/Far/T_FarColor"), layout)
    lib.save_asset(f"{ROOT}/Materials/M_Far")
    levels.save_current_level()
    log("done")


# layout.CARS kinds -> groups of Fab vehicles
FAB_KIND = {"sedan": "car", "hatch": "hatch", "pickup": "pickup", "pickup_dc": "pickup", "pickup_load": "pickup",
            "pickup_canopy": "pickup", "van": "van", "suv": "suv", "truck": "truck", "truck_tarp": "truck", "truck_cab": "truck"}
# City Sample vehicles by folder: cars (13 is a police car, 10 a bus, 11 a lorry, 08 a semi tractor: left out)
CITY = {"car": ["vehicle02_Car", "vehicle03_Car", "vehicle05_Car", "vehicle06_Car", "vehicle07_Car", "vehicle12_Car"],
        "hatch": ["vehicle06_Car"], "pickup": ["vehicle04_Truck"], "van": ["vehicle01_Van", "vehicle09_Van"]}  # 08 is a semi tractor: no village truck
VARIETY = {"hatch": ["SM_Hatchback"], "pickup": ["SM_Pickup"], "suv": ["SM_SUV"], "truck": ["SM_Truck_Box"]}


def solid_mesh(mesh):
    """A body the drone hits: a box round it when the model came without simple collision."""
    lib = unreal.EditorStaticMeshLibrary
    try:
        if lib.get_simple_collision_count(mesh) == 0:
            lib.add_simple_collisions(mesh, unreal.ScriptCollisionShapeType.BOX)
            unreal.EditorAssetLibrary.save_loaded_asset(mesh)
    except Exception as e:  # noqa: BLE001
        log(f"no collision added to {mesh.get_name()}: {e}")
    return mesh


def car_rotation(layout, c, yaw_off):
    """A parked car lying on the slope under it: its front along the road, its up the ground's.
    c is a layout car row with the ground's heights at its axles and sides; None for an older layout."""
    if len(c) < 10:
        return None
    h = -math.radians(c[3])  # layout heading (layout.facing_yaw turned back)
    cx, cy = math.cos(h), math.sin(h)
    zf, zb, zl, zr = c[6:10]
    # a bank beside the road is not the road: at most 15 degrees along it and 5 across
    m, d = (zf + zb) / 2, max(-0.75, min(0.75, zf - zb)) / 2
    zf, zb = m + d, m - d
    m, d = (zl + zr) / 2, max(-0.14, min(0.14, zl - zr)) / 2
    zl, zr = m + d, m - d
    f = W(layout, c[0] + 1.4 * cx, c[1] + 1.4 * cy, zf) - W(layout, c[0] - 1.4 * cx, c[1] - 1.4 * cy, zb)
    l = W(layout, c[0] - 0.8 * cy, c[1] + 0.8 * cx, zl) - W(layout, c[0] + 0.8 * cy, c[1] - 0.8 * cx, zr)
    up = f.cross(l) if f.cross(l).z > 0 else l.cross(f)
    up = up.normal()
    f = f.normal()
    # the packs' models face +X (yaw_off 90), the wrecks +Y (0)
    if yaw_off == 90.0:
        return unreal.MathLibrary.make_rot_from_xz(f, up)
    return unreal.MathLibrary.make_rot_from_yz(f, up)


def fab_vehicles():
    """{group: [(parts, yaw offset)]}: each model's meshes ((mesh, solid) pairs, all on one pivot, wheels on z = 0).
    The packs face +X, kit's cars local +Y: 90 degrees more."""
    reg = unreal.AssetRegistryHelpers.get_asset_registry()
    out = {}
    for group, folders in CITY.items():
        for f in folders:
            path = f"/Game/CitySampleVehicles/{f}/Mesh"
            names = sorted(str(a.package_name) for a in reg.get_assets_by_path(path, recursive=True)
                           if str(a.asset_class_path.asset_name) == "StaticMesh")
            body = [n for n in names if n.endswith("_No_Wheel")]
            if not body:
                continue
            parts = [(solid_mesh(unreal.load_asset(body[0])), True)]
            for n in names:
                leaf = n.rsplit("/", 1)[1]
                if leaf.startswith(("SM_Wheel_", "SM_Brake_Pad_")) or "Trans" in leaf:
                    parts.append((unreal.load_asset(n), False))
            out.setdefault(group, []).append((parts, 90.0))
    for group, names in VARIETY.items():
        for n in names:
            m = unreal.load_asset(f"/Game/VehicleVarietyPack/Meshes/{n}")
            if m:
                out.setdefault(group, []).append(([(solid_mesh(m), True)], 90.0))
    for n in ("SM_asset_03", "SM_asset_04"):
        m = unreal.load_asset(f"/Game/RustyCarsFree/Geometries/{n}")
        if m:
            out.setdefault("wreck", []).append(([(solid_mesh(m), True)], 0.0))
    log("Fab vehicles: " + ", ".join(f"{g} {len(v)}" for g, v in sorted(out.items())))
    return out


def house_point(layout, h, x, y, z):
    """A point in an open house's own mesh coordinates (kit.py: metres, X right, Y back, Z up) in the world."""
    ux, uy = x * 100.0, -y * 100.0  # Blender to Unreal: Y turns over
    a = math.radians(h["yaw"])
    base = W(layout, h["x"], h["y"], h["z"])
    return unreal.Vector(base.x + ux * math.cos(a) - uy * math.sin(a), base.y + ux * math.sin(a) + uy * math.cos(a), base.z + z * 100.0)


# what may stand at a spot in a plain room: (model, how far its centre stands off the wall)
SPARSE = {
    "wall": [("sofa_a", 0.5), ("sofa_b", 0.5), ("sofa_c", 0.5), ("sofa_wood", 0.45), ("cabinet", 0.3), ("cabinet_painted", 0.3), ("desk", 0.45)],
    "corner": [("plant_a", 0), ("plant_b", 0), ("box", 0), ("suitcase", 0), ("armchair", 0)],
    "centre": [("coffee_a", 0), ("table_round", 0), ("chair", 0), ("armchair", 0), ("lounge", 0)],
}


def sparse_furniture(layout, h, i, spots, ph, folder):
    """Up to three pieces per plain room, picked from its spots by the house's own random stream."""
    rng = random.Random(i * 7919 + 13)
    rooms = {}
    for sp in spots:
        rooms.setdefault(sp[5], []).append(sp)
    n = 0

    def put(key, x, y, z, yaw):
        mesh = ph.get(key)
        if mesh:
            mesh_actor(mesh, house_point(layout, h, x, y, z), h["yaw"] - yaw, label=f"In_{i:03d}_{key}", folder=folder)
        return 1 if mesh else 0

    for room, cand in rooms.items():
        rng.shuffle(cand)
        want = rng.choice([0, 1, 1, 2, 2, 3])
        used = []
        for kind, x, y, z, yaw, _ in cand:
            if len(used) >= want:
                break
            if any(math.hypot(x - ux, y - uy) < 2.0 for ux, uy in used):
                continue
            key, off = rng.choice(SPARSE[kind])
            # standing off the wall, facing into the room: the model's front is (sin yaw, -cos yaw) in the house frame
            nx, ny = math.sin(math.radians(yaw)), -math.cos(math.radians(yaw))
            px, py = x + nx * off, y + ny * off
            if key == "desk":
                # a table against the wall, a chair pulled up to it
                n += put("table_round", px, py, z, yaw)
                n += put("chair_painted", px + nx * 0.75, py + ny * 0.75, z, yaw + 180 + rng.uniform(-20, 20))
            else:
                n += put(key, px, py, z, yaw if kind == "wall" else yaw + rng.uniform(-25, 25))
            used.append((x, y))
    return n


def furnish_open_houses(layout, ph):
    """The open houses' furniture, lamps and the tour's views inside (one house of each kind), from interiors.json."""
    path = os.path.join(SRC, "interiors.json")
    if not os.path.exists(path):
        log("no interiors.json: no furniture")
        return
    with open(path) as f:
        variants = json.load(f)
    shown, n_props, n_lights = set(), 0, 0
    for i, h in enumerate(layout["houses"]):
        v = variants.get(h.get("variant") or "")
        if not v:
            continue
        folder = f"Village/Interiors/House_{i:03d}"
        for key, x, y, z, yaw in v["props"]:
            mesh = ph.get(key)
            if not mesh:
                log(f"interior: no model {key}")
                continue
            # a model's front faces Blender -Y, i.e. Unreal +Y; its yaw turns the other way after the Y flip
            mesh_actor(mesh, house_point(layout, h, x, y, z), h["yaw"] - yaw, label=f"In_{i:03d}_{key}", folder=folder)
            n_props += 1
        # the plain rooms: a few pieces, different in every house; a quarter of the rooms stay empty
        n_props += sparse_furniture(layout, h, i, v.get("spots", []), ph, folder)
        for x, y, z, radius, candela, colour, *shadows in v["lights"]:
            lamp = spawn(unreal.PointLight, house_point(layout, h, x, y, z), label=f"Lamp_{i:03d}", folder=folder)
            lc = lamp.get_component_by_class(unreal.PointLightComponent)
            lc.set_mobility(unreal.ComponentMobility.MOVABLE)
            setp(lc, intensity_units=unreal.LightUnits.CANDELAS)
            setp(lc, intensity=float(candela), attenuation_radius=float(radius) * 100.0, source_radius=4.0, use_temperature=False)
            lc.set_light_color(unreal.LinearColor(*colour, 1.0))
            if shadows and not shadows[0]:
                lc.set_cast_shadows(False)
            n_lights += 1
        if h["variant"] not in shown:
            shown.add(h["variant"])
            for name, x, y, z, tx, ty, tz in v["cams"]:
                p, t = house_point(layout, h, x, y, z), house_point(layout, h, tx, ty, tz)
                d = t - p
                yaw = math.degrees(math.atan2(d.y, d.x))
                pitch = math.degrees(math.atan2(d.z, math.hypot(d.x, d.y)))
                tag = f"10_{h['variant']}_{name}"
                cam = spawn(unreal.CameraActor, p, yaw=yaw, pitch=pitch, label=f"Tour_{tag}", folder="Village/Tour")
                cam.set_editor_property("tags", [unreal.Name("FpvTour"), unreal.Name(tag)])
                cc = cam.get_component_by_class(unreal.CameraComponent)
                cc.set_editor_property("field_of_view", 80.0)
                cc.set_editor_property("constrain_aspect_ratio", False)
    log(f"interiors: {n_props} pieces of furniture, {n_lights} lamps in {sum(1 for h in layout['houses'] if h.get('variant'))} open houses")


def build():
    with open(os.path.join(SRC, "layout.json")) as f:
        layout = json.load(f)
    base_z = layout["base_z"]

    # what the last run made and only the level uses: away first, so nothing still points at it
    # (the map itself is emptied below: a deleted map stays in the asset registry and blocks a new one there)
    if lib.does_directory_exist(f"{ROOT}/Meshes"):
        lib.delete_directory(f"{ROOT}/Meshes")

    # --- textures and materials
    textures = {k: import_texture(k) for k in TEXTURES}
    log("textures ready")
    m_surface = surface_material(textures["stone"])
    m_flat = flat_material()
    mats = {}
    for slot, (key, tint) in SURF.items():
        mats[slot] = instance(m_surface, f"MI_{slot}", scalars={"Tiling": 1.0 / TEXTURES[key][1]}, vectors={"Tint": tint},
                              textures={"Color": textures[key]["color"], "Normal": textures[key]["normal"], "ARM": textures[key]["arm"]})
    for slot, (c, r, me, sp) in FLAT.items():
        mats[slot] = instance(m_flat, f"MI_{slot}", scalars={"Roughness": r, "Metallic": me, "Specular": sp}, vectors={"Color": c})
    # the interiors: scanned plaster, stone, cloth and wood, interior_tex.py's pictures, a few flat colours
    for slot, (key, tint) in IN_SURF.items():
        mats[slot] = instance(m_surface, f"MI_{slot}", scalars={"Tiling": 1.0 / TEXTURES[key][1]}, vectors={"Tint": tint},
                              textures={"Color": textures[key]["color"], "Normal": textures[key]["normal"], "ARM": textures[key]["arm"]})
    for slot, (c, r, me, sp) in IN_FLAT.items():
        mats[slot] = instance(m_flat, f"MI_{slot}", scalars={"Roughness": r, "Metallic": me, "Specular": sp}, vectors={"Color": c})
    pics = {}
    for slot, (pic, metres, rough, emissive) in IN_PAINT.items():
        if pic not in pics:
            folder = f"{ROOT}/Interior"
            import_file(os.path.join(SRC, f"tex_{pic}.png"), folder, f"T_{pic}")
            pics[pic] = lib.load_asset(f"{folder}/T_{pic}")
            pics[pic].set_editor_property("srgb", True)
            lib.save_asset(pics[pic].get_path_name())
    m_paint = paint_material(pics["white"])
    for slot, (pic, metres, rough, emissive) in IN_PAINT.items():
        mats[slot] = instance(m_paint, f"MI_{slot}", scalars={"Tiling": 1.0 / metres if metres else 1.0, "Roughness": rough, "Emissive": emissive},
                              textures={"Color": pics[pic]})
    # every paint three times: clean, dusty, dustier; no rust patches (spread over the body, they read as camouflage)
    m_car = car_paint_material(textures["rust"])
    paints = [[instance(m_car, f"MI_paint_{k}_{wear}", scalars={"Roughness": r, "Metallic": me, "Specular": sp, "Rust": ru, "Dust": du},
                        vectors={"Color": c}) for wear, (ru, du) in enumerate(((0.0, 0.25), (0.0, 0.5), (0.0, 0.75)))]
              for k, (c, r, me, sp) in enumerate(PAINTS)]
    # each plastered house its own colour (the slots plaster and render, per actor)
    finishes = []
    for k, tint in enumerate(PLASTER_TINTS):
        finishes.append({slot: instance(m_surface, f"MI_{slot}_{k}", scalars={"Tiling": 1.0 / TEXTURES[slot][1]},
                                        vectors={"Tint": tuple(t * b for t, b in zip(tint, (0.97, 0.97, 0.97)))},
                                        textures={"Color": textures[slot]["color"], "Normal": textures[slot]["normal"], "ARM": textures[slot]["arm"]})
                         for slot in ("plaster", "render")})
    folder = f"{ROOT}/Far"
    import_file(os.path.join(SRC, "far_color.png"), folder, "T_FarColor")
    far_colours = lib.load_asset(f"{folder}/T_FarColor")
    far_colours.set_editor_property("srgb", True)
    # read by world position, not by the mesh's UVs: the streamer would keep only its tiniest mip (one beige average)
    far_colours.set_editor_property("never_stream", True)
    far_colours.set_editor_property("mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
    far_colours.set_editor_property("address_x", unreal.TextureAddress.TA_CLAMP)
    far_colours.set_editor_property("address_y", unreal.TextureAddress.TA_CLAMP)
    lib.save_asset(far_colours.get_path_name())
    # the far grid as kit.py lays it out: first x, first y, step, columns, rows; and the landscape's half size
    m_land = landscape_material(textures, layout["layers"], far_colours, (-7000.0, -7000.0, 25.0, 641, 601, layout["size"] / 2))
    m_far = far_material(textures["scrub"]["color"], far_colours, layout)
    mats["far"] = m_far
    log("materials ready")

    # --- the village's own meshes (made again every run)
    km = {}
    for kit in sorted({house_mesh(h) for h in layout["houses"]}):
        mesh = import_mesh(os.path.join(SRC, f"house_{kit}.glb"), f"{ROOT}/Meshes/{kit}", f"SM_House_{kit}")
        setup_mesh(mesh, nanite=False, collision="complex", rebuild=False)
        if "__" in kit:
            # rooms behind 30-50 cm walls: a finer distance field, so Lumen's light does not leak through them
            try:
                bs = meshes_sub.get_lod_build_settings(mesh, 0)
                bs.set_editor_property("distance_field_resolution_scale", 2.5)
                meshes_sub.set_lod_build_settings(mesh, 0, bs)
            except Exception as e:
                log(f"{kit}: distance field resolution: {e}")
        assign_slots(mesh, mats)
        km[kit] = mesh
    for name, nanite, coll in (("wall_a", True, "box"), ("wall_b", True, "box"), ("cypress", False, None), ("pole", False, "complex"),
                               ("wires", False, None), ("far", False, "complex"), ("yard_wall_block", True, "box"),
                               ("yard_wall_stone", True, "box"), ("car_sedan", False, "box"), ("car_hatch", False, "box"),
                               ("car_pickup", False, "box"), ("car_van", False, "box"), ("car_pickup_dc", False, "box"),
                               ("car_pickup_load", False, "box"), ("car_pickup_canopy", False, "box"), ("car_suv", False, "box"),
                               ("car_truck", False, "box"), ("car_truck_tarp", False, "box"), ("car_truck_cab", False, "box"),
                               ("greenhouse_a", False, "box"),
                               ("greenhouse_b", False, "box"), ("hay_round", False, "box"), ("hay_stack", False, "box"),
                               ("patch_new", False, None), ("patch_old", False, None)):
        mesh = import_mesh(os.path.join(SRC, f"{name}.glb"), f"{ROOT}/Meshes/{name}", f"SM_{name}")
        setup_mesh(mesh, nanite=nanite, collision=coll, rebuild=False)
        assign_slots(mesh, mats)
        km[name] = mesh
    log(f"far land UV sets: {meshes_sub.get_num_uv_channels(km['far'], 0)} (M_Far reads the second)")
    # the cypress cards get the foliage material with the texture Blender drew
    sprig = assets_of(f"{ROOT}/Meshes/cypress", unreal.Texture2D)
    if sprig:
        m_fol = foliage_material(sprig[0])
        for i, slot in enumerate(km["cypress"].get_editor_property("static_materials")):
            if "cypress" in str(slot.get_editor_property("material_slot_name")).lower():
                km["cypress"].set_material(i, m_fol)
    log("village meshes ready")

    # --- Poly Haven models (imported once)
    ph = {}
    m_scan, m_leaves = scan_material("M_Scan", False, textures["stone"]), scan_material("M_ScanLeaves", True, textures["stone"])
    m_masked, m_glass = scan_material("M_ScanMasked", False, textures["stone"], masked=True), glass_material()
    for key in MODELS:
        mesh = import_ph_model(key)
        if key in INDOOR:
            # furniture: solid boxes for the drone (plants soft); no Nanite where there is see-through glass
            glassy = any(w in str(sl.get_editor_property("material_slot_name")).lower() for sl in mesh.get_editor_property("static_materials") for w in ("glass", "flame"))
            setup_mesh(mesh, nanite=not glassy, collision=None if key.startswith("plant") else "box")
            scan_slots(key, mesh, m_scan, m_leaves, m_masked, m_glass)
            ph[key] = mesh
            continue
        solid = key in ("boulder", "boulders", "chair")
        setup_mesh(mesh, nanite=key != "chair", collision="complex" if solid else None,
                   foliage={"pine": "voxel", "olive_a": "voxel", "olive_b": "voxel", "olive_c": "voxel", "shrub": "area"}.get(key))
        scan_slots(key, mesh, m_scan, m_leaves)
        ph[key] = mesh
        log(f"model {key}: height {mesh_height(mesh) / 100:.2f} m")
    lib.save_directory(f"{ROOT}/PolyHaven", only_if_is_dirty=True, recursive=True)

    # --- the level: made, or emptied when it is there from an earlier run
    if lib.does_asset_exist(MAP):
        if not levels.load_level(MAP):
            raise RuntimeError("could not open the level")
        # a volume is a Brush too: only the builder brush stays (every build used to leave its post process
        # volume behind, and the oldest one's exposure range held the camera to outdoor exposure indoors)
        old = [a for a in actors.get_all_level_actors()
               if not isinstance(a, unreal.WorldSettings) and (isinstance(a, unreal.Volume) or not isinstance(a, unreal.Brush))]
        actors.destroy_actors(old)
        log(f"level emptied: {len(old)} actors")
    elif not levels.new_level(MAP, False):
        raise RuntimeError("could not make the level")

    # --- the landscape
    land = land_sub.create_landscape(unreal.Vector(0, 0, base_z * 100.0), unreal.Rotator(0, 0, 0), unreal.Vector(50, 50, 100),
                                     unreal.IntPoint(32, 32), 1, 63, m_land, 2)
    land.set_actor_label("Landscape")
    # heights.png: row = east (Unreal Y), column = north (Unreal X), row 0 at the west edge: no flip
    land_sub.import_heightmap_from_file(land, "Layer", os.path.join(SRC, "heights.png"), False, False)
    info_folder = f"{ROOT}/LandscapeLayers"
    existing = [str(n) for n in land.get_target_layer_names()]
    for name in layout["layers"]:
        # kept between runs, like the map (made again under the same name, it would be refused)
        info = find_layer_info(info_folder, name)
        if not info:
            info = land_sub.create_target_layer_info(name, info_folder)
            lib.save_asset(info.get_path_name())
        if name in existing:
            land.set_target_layer_info(name, info)
        else:
            land.add_target_layer(name, info)
        land_sub.import_weightmap_from_file(land, "Layer", name, os.path.join(SRC, f"w_{name}.png"), False, False)
    res = land_sub.get_landscape_resolution(land)
    try:
        heights = land_sub.get_heightmap_data(land, "Layer")
        mid = heights[(res.y // 2) * res.x + res.x // 2] / 100.0
        want = layout["heights"]
        log(f"landscape {res.x} x {res.y}, centre at {mid:.1f} m (land {want['min']:.0f}..{want['max']:.0f} m), "
            f"heights {min(heights) / 100:.1f}..{max(heights) / 100:.1f} m")
    except Exception as e:
        log(f"landscape {res.x} x {res.y}, heights not read back: {e}")
    log(f"layers {[str(n) for n in land.get_target_layer_names()]}")

    # --- houses
    pick = random.Random(7)
    for i, h in enumerate(layout["houses"]):
        a = mesh_actor(km[house_mesh(h)], W(layout, h["x"], h["y"], h["z"]), h["yaw"], label=f"House_{i:03d}_{house_mesh(h)}", folder="Village/Houses")
        if h["kit"].startswith(("concrete", "shop", "block")):
            fin = finishes[pick.randrange(len(finishes))]
            for slot, mi in fin.items():
                a.static_mesh_component.set_material_by_name(slot, mi)
    log(f"houses: {len(layout['houses'])}")
    furnish_open_houses(layout, ph)
    # --- steps up to the doors the slope left above the ground (the drone collides with each tread)
    n_st = 0
    for i, h in enumerate(layout["houses"]):
        st = h.get("stair")
        if not st:
            continue
        nm = "stair_{}_{}_{}_{}_{}".format(st["kind"], st["n"], "r" if st["side"] > 0 else "l", st["mat"], int(round(st["hw"] * 10)))
        if nm not in km:
            mesh = import_mesh(os.path.join(SRC, f"{nm}.glb"), f"{ROOT}/Meshes/Stairs/{nm}", f"SM_{nm}")
            setup_mesh(mesh, nanite=False, collision="complex", rebuild=False)
            assign_slots(mesh, mats)
            km[nm] = mesh
        mesh_actor(km[nm], house_point(layout, h, 0.0, st["y"], 0.08), h["yaw"], label=f"Steps_{i:03d}", folder="Village/Steps")
        n_st += 1
    log(f"steps: {n_st} doors, {sum(1 for k in km if k.startswith('stair_'))} shapes")
    # --- the storeys under the houses on steep ground, each with its own door downhill and a dim light inside
    n_b = 0
    for i, h in enumerate(layout["houses"]):
        b = h.get("basement")
        if not b:
            continue
        nm = "basement_{}_{}_{}_{}".format(h["kit"], b["k"], "r" if b["xd"] > 0 else "l", b["n2"])
        if nm not in km:
            mesh = import_mesh(os.path.join(SRC, f"{nm}.glb"), f"{ROOT}/Meshes/Basements/{nm}", f"SM_{nm}")
            setup_mesh(mesh, nanite=False, collision="complex", rebuild=False)
            assign_slots(mesh, mats)
            km[nm] = mesh
        mesh_actor(km[nm], house_point(layout, h, 0.0, 0.0, 0.0), h["yaw"], label=f"Basement_{i:03d}", folder="Village/Basements")
        for lv in range(b["k"]):
            lamp = spawn(unreal.PointLight, house_point(layout, h, 0.0, 0.0, 0.08 - (b["k"] - lv) * b["h"] + b["h"] - 0.8),
                         label=f"BasementLamp_{i:03d}", folder="Village/Basements")
            lc = lamp.get_component_by_class(unreal.PointLightComponent)
            lc.set_mobility(unreal.ComponentMobility.MOVABLE)
            setp(lc, intensity_units=unreal.LightUnits.CANDELAS)
            setp(lc, intensity=300.0, attenuation_radius=900.0, source_radius=4.0, use_temperature=False)
            lc.set_light_color(unreal.LinearColor(1.0, 0.95, 0.88, 1.0))
            lc.set_cast_shadows(False)
        n_b += 1
    log(f"basements: {n_b} houses, {sum(1 for k in km if k.startswith('basement_'))} shapes")
    # --- parked cars: free Fab models (City Sample Vehicles, Vehicle Variety Pack, Old Abandoned Rusty Cars)
    # in place of kit.py's cars; each kind of layout.CARS gets models of its kind. Kit's own cars stand in when
    # the packs are not in the project.
    fab = fab_vehicles()
    kinds = ["sedan", "hatch", "pickup", "van", "pickup_dc", "pickup_load", "pickup_canopy", "suv", "truck", "truck_tarp", "truck_cab"]
    n_fab = 0
    for i, c in enumerate(layout["scatter"].get("car", [])):
        kind = kinds[c[4]]
        loc = W(layout, c[0], c[1], c[2])
        # one in eleven an abandoned wreck, rusted through
        group = "wreck" if (i * 5 + c[5]) % 11 == 0 and fab.get("wreck") else FAB_KIND.get(kind)
        models = fab.get(group) if group else None
        if models:
            parts, yaw_off = models[(i * 7 + c[5]) % len(models)]
            rot = car_rotation(layout, c, yaw_off)
            if len(c) >= 10:
                # on the wheels: their ends' height in a dip, the middle's over a crest
                loc = W(layout, c[0], c[1], max(c[2], (c[6] + c[7]) / 2))
            for j, (mesh, solid) in enumerate(parts):
                a = mesh_actor(mesh, loc, c[3] + yaw_off, label=f"Car_{i:03d}" + (f"_{j}" if j else ""), folder="Village/Cars")
                if rot:
                    a.set_actor_rotation(rot, False)
                if not solid:
                    a.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
            n_fab += 1
            continue
        a = mesh_actor(km[f"car_{kind}"], loc, c[3], label=f"Car_{i:03d}", folder="Village/Cars")
        # how worn: the old pickups and trucks more than the town cars, and the faded paints most
        wear = (i * 7 + c[5]) % 3
        if kind.startswith(("truck", "pickup")) or kind == "suv" or c[5] % len(PAINTS) >= 7:
            wear = max(wear, 1)
        a.static_mesh_component.set_material_by_name("paint", paints[c[5] % len(PAINTS)][wear])
        if kind.startswith("truck"):
            # the cargo body another colour: green, blue, or left white
            a.static_mesh_component.set_material_by_name("paint2", paints[(9, 5, 0, 1)[i % 4]][2])
    log(f"cars: Fab models for {n_fab}")
    log(f"cars: {len(layout['scatter'].get('car', []))}")

    # --- walls, trees, rocks, clutter
    sc = layout["scatter"]
    walls = sc["wall"]
    wall_scatter(layout, "TerraceWallsA", km["wall_a"], walls[0::2])
    wall_scatter(layout, "TerraceWallsB", km["wall_b"], walls[1::2])
    wall_scatter(layout, "YardWallsBlock", km["yard_wall_block"], sc.get("yard_wall_block", []))
    wall_scatter(layout, "YardWallsStone", km["yard_wall_stone"], sc.get("yard_wall_stone", []))
    # farmland: tunnels and bales; patched tarmac on the road
    scatter(layout, "greenhouses_a", km["greenhouse_a"], sc.get("greenhouse_a", []))
    scatter(layout, "greenhouses_b", km["greenhouse_b"], sc.get("greenhouse_b", []))
    scatter(layout, "hay_bales", km["hay_round"], sc.get("hay_round", []))
    scatter(layout, "hay_stacks", km["hay_stack"], sc.get("hay_stack", []))
    # no tarmac patches: flat colour on the road, they read as grey slabs lying on it
    patches = []
    for kind, key in ():
        a = spawn(unreal.FpvScatter, unreal.Vector(0, 0, 0), label=f"RoadPatches_{kind}", folder="Village/Scatter")
        # [x, y, z, yaw, length, width, kind]
        xf = [unreal.Transform(W(layout, r[0], r[1], r[2]), unreal.Rotator(roll=0.0, pitch=0.0, yaw=r[3]), unreal.Vector(r[4], r[5], 1.0))
              for r in patches if r[6] == kind]
        a.set_editor_property("mesh", km[key])
        a.set_editor_property("instances", xf)
        a.set_editor_property("solid", False)
        a.set_editor_property("cast_shadow", False)
        a.set_editor_property("cull_distance", 25000.0)
        a.build()
        log(f"scatter RoadPatches_{kind}: {len(xf)}")
    olive_h = 5.2
    for key in ("olive_a", "olive_b", "olive_c"):
        hm = mesh_height(ph[key])
        base = olive_h * 100.0 / hm
        scatter(layout, key, ph[key], sc[key], base_scale=base, solid=False, canopy=(0.62, 0.8, 0.5), trunk=(22.0 / base, hm * 0.35))
    hp = mesh_height(ph["pine"])
    base = 11.0 * 100.0 / hp
    scatter(layout, "pines", ph["pine"], sc["pine"], base_scale=base, solid=False, canopy=(0.72, 0.85, 0.32), trunk=(18.0 / base, hp * 0.55))
    hc = mesh_height(km["cypress"])
    scatter(layout, "cypresses", km["cypress"], sc["cypress"], solid=False, canopy=(0.55, 0.85, 0.48), trunk=(16.0, hc * 0.9))
    scatter(layout, "boulders", ph["boulder"], sc["boulder"])
    # Poly Haven's boulder set is 26 cm tall and its shrub 22 cm: grown to rocks and bushes of about a metre
    scatter(layout, "boulder_sets", ph["boulders"], sc["boulders"], base_scale=100.0 / mesh_height(ph["boulders"]))
    scatter(layout, "shrubs", ph["shrub"], sc["shrub"], base_scale=110.0 / mesh_height(ph["shrub"]), solid=False, cull=20000.0, shadow=False)
    scatter(layout, "chairs", ph["chair"], sc["chair"], cull=15000.0)
    poles = [[p[0], p[1], p[2], p[3], 1.0] for p in layout["poles"]]
    scatter(layout, "poles", km["pole"], poles)

    # --- power cables, drawn in place, soft for the drone
    lines = spawn(unreal.FpvSoftLines, unreal.Vector(0, 0, 0), label="PowerCables", folder="Village/Scatter")
    lines.set_mesh(km["wires"])
    starts, ends = [], []
    for x1, y1, z1, x2, y2, z2 in layout["wires"]:
        length = math.dist((x1, y1, z1), (x2, y2, z2))
        sag = 0.012 * length + 0.25
        pts = []
        for k in range(5):
            t = k / 4
            pts.append(W(layout, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, z1 + (z2 - z1) * t - sag * 4 * t * (1 - t)))
        starts += pts[:-1]
        ends += pts[1:]
    lines.set_editor_property("starts", starts)
    lines.set_editor_property("ends", ends)

    # --- the land beyond, and the sea
    mesh_actor(km["far"], unreal.Vector(0, 0, 0), label="FarLand", folder="Village/Far")
    plane = lib.load_asset("/Engine/BasicShapes/Plane")
    mesh_actor(plane, W(layout, -32000, layout["size"] / 2, 0.0), label="Sea", folder="Village/Far", scale=unreal.Vector(60000, 60000, 1), material=mats["water"])

    # --- sun, sky, fog, clouds, the camera's look
    sky_and_light()

    # --- where the drone starts, and the tour's viewpoints
    st = layout["start"]
    spawn(unreal.PlayerStart, W(layout, st["x"], st["y"], st["z"] + 1.0), yaw=st["yaw"], label="Start")
    for c in layout["tour"]:
        cam = spawn(unreal.CameraActor, W(layout, c["x"], c["y"], c["z"]), yaw=c["yaw"], pitch=c["pitch"], label=f"Tour_{c['name']}", folder="Village/Tour")
        cam.set_editor_property("tags", [unreal.Name("FpvTour"), unreal.Name(c["name"])])
        cc = cam.get_component_by_class(unreal.CameraComponent)
        cc.set_editor_property("field_of_view", 75.0)
        cc.set_editor_property("constrain_aspect_ratio", False)

    levels.save_current_level()
    unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
    log("done")


try:
    if not SRC or not PH:
        raise RuntimeError("set FPV_VILLAGE_DIR and FPV_POLYHAVEN_DIR")
    relight() if os.environ.get("FPV_VILLAGE_LOOK") == "1" else build()
except Exception:
    for line in traceback.format_exc().splitlines():
        unreal.log_error(f"FPVVILLAGE {line}")
    unreal.log_error("FPVVILLAGE failed")
finally:
    if os.environ.get("FPV_VILLAGE_KEEP_OPEN") != "1":
        unreal.SystemLibrary.quit_editor()
