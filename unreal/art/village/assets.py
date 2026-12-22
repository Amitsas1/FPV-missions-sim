"""
The village's outside assets: CC0 textures and models from Poly Haven (polyhaven.com, free,
no account, no attribution needed). fetch.py downloads them, level.py turns them into
Unreal assets. Plain data, imported by both.

Textures: id -> (Poly Haven id, size of one tile in metres)
Models:   id -> Poly Haven id (glTF, 2k textures)
"""

TEXTURES = {
    # ground (landscape layers)
    "grass": ("aerial_grass_rock", 15.0),  # green spring grass and limestone on the open slopes
    "scrub": ("dry_ground_rocks", 4.0),  # stony dry ground between the grass
    "soil": ("red_laterite_soil_stones", 2.0),  # terra rossa on the terraces
    "rock": ("rock_face_03", 2.7),  # pale limestone on the steep slopes
    "road": ("asphalt_02", 3.0),
    "gravel": ("rocky_trail", 2.0),  # lanes, shoulders, the ravine bed
    "forest": ("forest_ground_04", 3.15),  # needles under the pines
    # buildings and walls
    "stone": ("yellow_stone_wall", 2.0),  # cut sandstone of the old houses
    "ashlar": ("sandstone_blocks_08", 3.0),  # the church
    "plaster": ("white_plaster_rough_01", 1.0),  # rendered concrete houses
    "render": ("beige_wall_001", 3.0),
    "concrete": ("concrete_wall_008", 2.71),  # bare concrete, upper floors left unfinished
    "roughcon": ("rough_concrete", 1.23),  # slabs, columns, roof parapets
    "tiles": ("clay_roof_tiles_02", 2.5),  # red tile roofs
    "drystone": ("old_stone_wall", 2.0),  # terrace walls
}

MODELS = {
    "olive_a": "island_tree_01",  # gnarled old trees: olives
    "olive_b": "island_tree_02",
    "olive_c": "island_tree_03",
    "pine": "tree_small_02",  # an umbrella-shaped tree: stone pines on the ridge
    "boulder": "boulder_01",
    "boulders": "namaqualand_boulders_01",
    "shrub": "shrub_04",
    "chair": "plastic_monobloc_chair_01",
}

# ---------------------------------------------------------------- the open houses' interiors (interior.py)

TEXTURES.update({
    "inplaster": ("painted_plaster_wall", 2.0),  # lime-washed and painted inside walls, ceilings
    "ruinwall": ("damaged_plaster", 2.0),  # flaking plaster over brick in the ruins
    "limestone": ("marble_01", 2.0),  # pale limestone slabs: loggia and hall floors, bench bases
    "worntiles": ("worn_tile_floor", 2.0),  # an abandoned floor
    "velvet": ("velour_velvet", 1.0),  # the diwan's red benches
    "darkwood": ("dark_wood", 1.0),  # shutters, shelves
    "roughwood": ("rough_wood", 1.5),  # ceiling beams and boards
    "rust": ("rust_coarse_01", 1.0),  # where old cars' paint has rusted through
})

# furniture and things in the rooms (placed from interiors.json); Poly Haven ids
INDOOR = {
    "armchair": "ArmChair_01", "sofa_a": "Sofa_01", "sofa_b": "sofa_02", "sofa_c": "sofa_03", "lounge": "mid_century_lounge_chair",
    "chair_painted": "painted_wooden_chair_01", "sofa_wood": "painted_wooden_sofa", "coffee_a": "CoffeeTable_01",
    "coffee_round": "coffee_table_round_01", "coffee_low": "modern_coffee_table_01", "table_round": "round_wooden_table_01",
    "side_table": "side_table_01", "chandelier": "Chandelier_01", "lantern_hang": "lantern_chandelier_01",
    "plant_a": "potted_plant_01", "plant_b": "potted_plant_02", "vase_brass": "brass_vase_01", "vase_small": "brass_vase_03",
    "vase_ceramic": "ceramic_vase_01", "tea_set": "tea_set_01", "jug": "metal_jug", "tv": "Television_01",
    "frame_a": "hanging_picture_frame_01", "frame_b": "hanging_picture_frame_02", "mirror": "ornate_mirror_01",
    "books": "book_encyclopedia_set_01", "lantern": "Lantern_01", "oil_lamp": "vintage_oil_lamp", "diya": "brass_diya_lantern",
    "cabinet": "vintage_cabinet_01", "box": "cardboard_box_01", "suitcase": "vintage_suitcase", "clock": "wall_clock",
    "cabinet_painted": "painted_wooden_cabinet", "brass_pot": "brass_pot_01",
}
MODELS.update(INDOOR)

# material slots of the interiors -> (texture key, tint)
IN_SURF = {
    "lime": ("inplaster", (1.0, 0.93, 0.8)),
    "lime_white": ("inplaster", (1.0, 0.98, 0.95)),
    "wall_blue": ("inplaster", (0.3, 0.5, 0.95)),
    "whitewash": ("inplaster", (0.98, 0.98, 0.96)),
    "ceiling_plain": ("inplaster", (1.0, 0.99, 0.96)),
    "plaster_chunk": ("inplaster", (0.85, 0.84, 0.8)),
    "ruin_wall": ("ruinwall", (0.95, 0.95, 0.95)),
    "stonefloor": ("limestone", (1.0, 1.0, 1.0)),
    "bench_base": ("limestone", (1.0, 0.98, 0.95)),
    "worn_tiles": ("worntiles", (1.0, 1.0, 1.0)),
    "velvet": ("velvet", (1.0, 1.0, 1.0)),
    "darkwood": ("darkwood", (1.0, 1.0, 1.0)),
    "leaf_wood": ("darkwood", (0.8, 0.7, 0.6)),
    "beam": ("roughwood", (0.55, 0.45, 0.38)),
    "planks": ("roughwood", (0.75, 0.68, 0.6)),
    "screed": ("roughcon", (0.5, 0.5, 0.5)),
}
# slots drawn with interior_tex.py's pictures -> (picture, metres per repeat or 0 when laid once by the UVs, roughness, emissive)
IN_PAINT = {
    "cement_warm": ("cement_warm", 0.8, 0.55, 0.0),
    "cement_grey": ("cement_grey", 0.8, 0.55, 0.0),
    "cement_blue": ("cement_blue", 0.8, 0.55, 0.0),
    "marble_w": ("marble_w", 1.0, 0.25, 0.0),
    "marble_r": ("marble_r", 1.0, 0.25, 0.0),
    "floor_border": ("floor_border", 0, 0.3, 0.0),
    "ceiling_teal": ("ceiling_teal", 0, 0.8, 0.0),
    "ceiling_blue": ("ceiling_blue", 0, 0.8, 0.0),
    "ceiling_ruin": ("ceiling_ruin", 0, 0.85, 0.0),
    "ceiling_cream": ("ceiling_cream", 0, 0.8, 0.0),
    "stained": ("stained", 0, 0.2, 300.0),
    "inlay": ("inlay", 0.5, 0.35, 0.0),
    "rug_persian": ("rug_persian", 0, 0.95, 0.0),
    "rug_kilim": ("rug_kilim", 0, 0.95, 0.0),
    "rug_jute": ("rug_jute", 0, 0.95, 0.0),
    "iznik": ("iznik", 0.4, 0.2, 0.0),
    "floral": ("floral", 0.4, 0.9, 0.0),
    "carved": ("carved", 0.5, 0.6, 0.0),
    "bulb": ("white", 1.0, 0.2, 3000.0),
}
# slot -> (Color, Roughness, Metallic, Specular)
IN_FLAT = {
    "soot": ((0.015, 0.014, 0.013), 0.95, 0.0, 0.2),
    "gilt": ((0.55, 0.42, 0.2), 0.35, 1.0, 0.5),
    "linen": ((0.58, 0.52, 0.42), 0.9, 0.0, 0.4),
    "cushion_navy": ((0.03, 0.05, 0.12), 0.85, 0.0, 0.4),
    "brick": ((0.28, 0.11, 0.06), 0.9, 0.0, 0.4),
    "wire_in": ((0.01, 0.01, 0.01), 0.5, 0.0, 0.5),
    "leaf_green": ((0.04, 0.12, 0.07), 0.5, 0.0, 0.5),
}
