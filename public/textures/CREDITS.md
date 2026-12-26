# Texture credits

The photo textures are from [ambientCG](https://ambientcg.com) and [Poly Haven](https://polyhaven.com)
and are free to use under the [Creative Commons CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
licence (public domain). Thank you to both.

| File | Used for | Asset |
| --- | --- | --- |
| plaster.webp | house walls, inside walls, ceilings | [Plaster003](https://ambientcg.com/view?id=Plaster003) |
| stone.webp | assembly hall, bell tower, columns, fountain | [White Sandstone Blocks 02](https://polyhaven.com/a/white_sandstone_blocks_02), Poly Haven |
| roof.webp | clay roof tiles | [Clay Roof Tiles 02](https://polyhaven.com/a/clay_roof_tiles_02) by Amal Kumar, Poly Haven |
| paving.webp | the square, streets, lanes | [Cobblestone Floor 04](https://polyhaven.com/a/cobblestone_floor_04), Poly Haven |
| asphalt.webp | the Main road | [Asphalt031](https://ambientcg.com/view?id=Asphalt031) |
| concrete.webp | parking garage, flat roofs | [Concrete034](https://ambientcg.com/view?id=Concrete034) |
| wood.webp | pews, counters, tower landings | [WoodFloor051](https://ambientcg.com/view?id=WoodFloor051) |
| ground.webp | bare earth by the roads and houses | [Ground109](https://ambientcg.com/view?id=Ground109) |
| rock.webp | the mountain and the far hills | [Rock051](https://ambientcg.com/view?id=Rock051) |
| sandstone.webp | the old sandstone houses | [Large Sandstone Blocks 01](https://polyhaven.com/a/large_sandstone_blocks_01) by Rob Tuytel, Poly Haven |

`tiles.webp` (the patterned cement floor tiles inside houses, shops and the
café) is not a download: it is drawn by `tools/make-tiles.py`, with its
bump map `tiles-n.webp`, and is part of this project.

`canvas.webp` (awnings and table cloths) is drawn by `tools/make-canvas.py`, also part
of this project.

`wear.webp` (rain marks and peeling on the houses' plaster) is made by
`tools/make-wear.py`, also part of this project.

Each set was turned into a greyscale detail map (`name.webp`, 1024 px, and
`name-512.webp` for phones) plus a bump map (`name-n.webp`) by
`tools/bake-textures.sh` (ambientCG) or `tools/town-surfaces.py` (Poly Haven). The game colours the detail map with each surface's own colour.
