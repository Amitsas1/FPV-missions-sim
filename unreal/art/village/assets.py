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
