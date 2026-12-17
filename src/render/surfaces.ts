import { BELL, CHURCH_DOME, FLOOR_TILES, LANDING_WOOD, PAVING_COLOURS, SLAB_COLOUR, STONE } from '../world/town/buildingGen';
import { HOUSE_COLOURS as H } from '../world/town/houses';
import { GARAGE_COLOURS } from '../world/town/garage';
import { INTERIOR_COLOURS as C } from '../world/town/interiors';
import { ROOF_PALE, ROOF_TERRACOTTA, SPECIAL_COLOURS, WALL_COLOURS } from '../world/town/layout';

/**
 * What each surface of the town is made of (step 9).
 *
 * Every textured surface uses a greyscale photo "detail map" (average
 * brightness one half) multiplied by the surface's own colour, so each
 * house keeps its own plaster colour but gets real plaster grain, cracks
 * and stains. Plain surfaces (fabric, beds, cars) stay a flat colour.
 */
export type SurfaceName = 'plain' | 'plaster' | 'stone' | 'roof' | 'paving' | 'asphalt' | 'concrete' | 'wood' | 'sandstone';

export interface Surface {
  name: SurfaceName;
  /** File name in public/textures (without size suffix), or null for a flat colour. */
  texture: string | null;
  /** How many metres one copy of the texture covers: [across, up] (or [x, z] on flat ground). */
  tile: readonly [number, number];
  roughness: number;
}

export const SURFACES: readonly Surface[] = [
  { name: 'plain', texture: null, tile: [1, 1], roughness: 0.85 },
  { name: 'plaster', texture: 'plaster', tile: [2.5, 2.5], roughness: 0.95 },
  { name: 'stone', texture: 'stone', tile: [2.4, 1.2], roughness: 0.9 },
  { name: 'roof', texture: 'roof', tile: [1.6, 1.6], roughness: 0.8 },
  { name: 'paving', texture: 'paving', tile: [3, 1.5], roughness: 0.9 },
  { name: 'asphalt', texture: 'asphalt', tile: [4, 4], roughness: 0.95 },
  { name: 'concrete', texture: 'concrete', tile: [4, 2], roughness: 0.92 },
  { name: 'wood', texture: 'wood', tile: [2, 2], roughness: 0.7 },
  { name: 'sandstone', texture: 'sandstone', tile: [2.2, 2.2], roughness: 0.92 },
];

/** Index of a surface in SURFACES. */
export const surfaceIndex = (name: SurfaceName): number => SURFACES.findIndex((s) => s.name === name);

/**
 * Every colour the town draws, and what it is made of. A colour missing from
 * this table is drawn plain (and the unit test fails, so it gets added here).
 */
export const SURFACE_OF_COLOUR: ReadonlyMap<number, SurfaceName> = new Map<number, SurfaceName>([
  // house walls, the bridge, inside walls and ceilings
  ...WALL_COLOURS.map((c) => [c, 'plaster'] as [number, SurfaceName]),
  [SPECIAL_COLOURS.bridge, 'plaster'],
  [C.plaster, 'plaster'],
  [SLAB_COLOUR, 'plaster'],
  // stone: church, tower, columns, fountain, counters, the church floor
  [SPECIAL_COLOURS.church, 'stone'],
  [SPECIAL_COLOURS.tower, 'stone'],
  [SPECIAL_COLOURS.fountain, 'stone'],
  [STONE, 'stone'],
  [C.stone, 'stone'],
  [C.counter, 'stone'],
  [C.stair, 'stone'],
  // roofs: clay tiles; flat pale roofs are concrete terraces
  [ROOF_TERRACOTTA, 'roof'],
  [ROOF_PALE, 'concrete'],
  // streets
  [PAVING_COLOURS.square, 'paving'],
  [PAVING_COLOURS.street, 'paving'],
  [PAVING_COLOURS.lane, 'paving'],
  [PAVING_COLOURS.alley, 'paving'],
  [PAVING_COLOURS.road, 'asphalt'],
  // the parking garage
  [GARAGE_COLOURS.concrete, 'concrete'],
  [GARAGE_COLOURS.column, 'concrete'],
  [GARAGE_COLOURS.ramp, 'concrete'],
  [GARAGE_COLOURS.floor, 'concrete'],
  // wood: floors, furniture, pews and the tower landings
  [FLOOR_TILES, 'wood'],
  [LANDING_WOOD, 'wood'],
  [C.wood, 'wood'],
  [C.darkWood, 'wood'],
  [C.pew, 'wood'],
  [C.crate, 'wood'],
  // the old houses' sandstone blocks; dressed stone (corners, sills, arches) and bare concrete
  ...H.sandstone.map((c) => [c, 'sandstone'] as [number, SurfaceName]),
  [H.dressed, 'concrete'],
  [H.bare, 'concrete'],
  [CHURCH_DOME, 'concrete'],
  // doors and shutters
  ...H.door.map((c) => [c, 'wood'] as [number, SurfaceName]),
  ...H.shutter.map((c) => [c, 'wood'] as [number, SurfaceName]),
  // flat colours: glass, iron, water tanks, solar panels, air conditioners, awnings
  [H.glass, 'plain'],
  ...H.frame.map((c) => [c, 'plain'] as [number, SurfaceName]),
  [H.archGlass, 'plain'],
  [H.iron, 'plain'],
  [H.rebar, 'plain'],
  ...H.tank.map((c) => [c, 'plain'] as [number, SurfaceName]),
  [H.solar, 'plain'],
  [H.solarFrame, 'plain'],
  [H.ac, 'plain'],
  ...H.awning.map((c) => [c, 'plain'] as [number, SurfaceName]),
  // flat colours (the bronze bell, fabric, metal, cars)
  [BELL, 'plain'],
  [C.fabric, 'plain'],
  [C.white, 'plain'],
  [C.metal, 'plain'],
  [C.bed, 'plain'],
  [C.red, 'plain'],
  ...GARAGE_COLOURS.cars.map((c) => [c, 'plain'] as [number, SurfaceName]),
]);

/** The surface a colour is drawn with. */
export function surfaceOf(colour: number): Surface {
  return SURFACES[surfaceIndex(SURFACE_OF_COLOUR.get(colour) ?? 'plain')];
}

/** Textures used only by the land (in public/textures, credited in CREDITS.md). */
export const LAND_TEXTURES = ['grass', 'drystone', 'rock', 'ground'] as const;
