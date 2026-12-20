"""
Imports the Blender-built art into the project (run inside the Unreal editor, headless):

    set FPV_ART_DIR=<folder with the .glb files>
    UnrealEditor-Cmd FPVMissions.uproject -run=pythonscript -script=unreal/art/import_art.py

`fpv.ps1 art` does both steps (Blender, then this). Each .glb goes to its own folder
under /Game/Art; its static mesh gets the fixed name the C++ code loads
(e.g. /Game/Art/Drone/Body/SM_DroneBody).
"""

import os

import unreal

SRC = os.environ["FPV_ART_DIR"]
tools = unreal.AssetToolsHelpers.get_asset_tools()
lib = unreal.EditorAssetLibrary

ASSETS = [
    ("calibration.glb", "/Game/Art/Calibration", "SM_Calibration"),
    ("drone_body.glb", "/Game/Art/Drone/Body", "SM_DroneBody"),
    ("drone_rotor_cw.glb", "/Game/Art/Drone/RotorCW", "SM_RotorCW"),
    ("drone_rotor_ccw.glb", "/Game/Art/Drone/RotorCCW", "SM_RotorCCW"),
    ("drone_prop_disc.glb", "/Game/Art/Drone/PropDisc", "SM_PropDisc"),
]


def import_one(file, dest, name):
    if lib.does_directory_exist(dest):
        lib.delete_directory(dest)
    task = unreal.AssetImportTask()
    task.filename = os.path.join(SRC, file)
    task.destination_path = dest
    task.automated = True
    task.save = True
    task.replace_existing = True
    tools.import_asset_tasks([task])
    meshes = [p for p in lib.list_assets(dest, recursive=True) if isinstance(lib.load_asset(p), unreal.StaticMesh)]
    if len(meshes) != 1:
        unreal.log_error(f"FPVART {file}: expected one static mesh, got {meshes}")
        return None
    target = f"{dest}/{name}"
    if meshes[0].split(".")[0] != target:
        lib.rename_asset(meshes[0], target)
    mesh = lib.load_asset(target)
    # small props with see-through parts: plain meshes, not Nanite (whose materials need a usage flag
    # set, or the game draws them grey); the drone flies on the flight core, so no collision either
    nanite = mesh.get_editor_property("nanite_settings")
    if nanite.enabled:
        nanite.enabled = False
        mesh.set_editor_property("nanite_settings", nanite)
    box = mesh.get_bounding_box()
    mats = [m.material_slot_name for m in mesh.static_materials]
    unreal.log(f"FPVART {name}: bounds min {box.min} max {box.max}, {len(mats)} materials, nanite {mesh.get_editor_property('nanite_settings').enabled}")
    lib.save_directory(dest, only_if_is_dirty=False, recursive=True)
    return mesh


for file, dest, name in ASSETS:
    import_one(file, dest, name)
lib.delete_directory("/Game/Art/Calibration")
unreal.log("FPVART done")
