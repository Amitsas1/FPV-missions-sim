import type { Fit } from '../world/town/meshData';
import { BELL, CHURCH_DOME, FLOOR_TILES, FLOOR_TILES_UP, LANDING_WOOD, PAVING_COLOURS, SLAB_COLOUR, STONE, WATER } from '../world/town/buildingGen';
import { HOUSE_COLOURS as H } from '../world/town/houses';
import { GARAGE_COLOURS } from '../world/town/garage';
import { CAR_PAINT, CAR_TRIM } from '../world/town/cars';
import { CLUTTER_COLOURS as K, STALL_COLOURS as M } from '../world/town/clutter';
import { MOPED_COLOURS } from '../world/town/moped';
import { LEAD, STAINED_GLASS, STAINED_OUTSIDE } from '../world/town/arches';
import { CEILING_PAINT, INTERIOR_COLOURS as C, INTERIOR_PAINTS, PRAYER_RUGS, RUG_COLOURS } from '../world/town/interiors';
import { ROOF_PALE, ROOF_TERRACOTTA, SPECIAL_COLOURS, WALL_COLOURS } from '../world/town/layout';

/**
 * What each surface of the town is made of (step 9).
 *
 * Every textured surface uses a photo "detail map" (grey, or keeping the
 * scan's small colour differences;  average
 * brightness one half) multiplied by the surface's own colour, so each
 * house keeps its own plaster colour but gets real plaster grain, cracks
 * and stains. Plain surfaces (fabric, beds, cars) stay a flat colour.
 */
export type SurfaceName = 'plain' | 'plaster' | 'stone' | 'roof' | 'paving' | 'asphalt' | 'concrete' | 'wood' | 'sandstone' | 'tiles' | 'glass' | 'carpaint' | 'canvas' | 'window';

export interface Surface {
  name: SurfaceName;
  /** File name in public/textures (without size suffix), or null for a flat colour. */
  texture: string | null;
  /** How many metres one copy of the texture covers: [across, up] (or [x, z] on flat ground). */
  tile: readonly [number, number];
  roughness: number;
}

export const SURFACES: readonly Surface[] = [
  { name: 'canvas', texture: 'canvas', tile: [0.7, 0.7], roughness: 1 },
  { name: 'plain', texture: null, tile: [1, 1], roughness: 0.85 },
  { name: 'plaster', texture: 'plaster', tile: [2.5, 2.5], roughness: 0.95 },
  { name: 'stone', texture: 'stone', tile: [2.6, 2.6], roughness: 0.9 },
  { name: 'roof', texture: 'roof', tile: [2.5, 2.5], roughness: 0.85 },
  { name: 'paving', texture: 'paving', tile: [1.9, 1.9], roughness: 0.88 },
  { name: 'asphalt', texture: 'asphalt', tile: [4, 4], roughness: 0.95 },
  { name: 'concrete', texture: 'concrete', tile: [4, 2], roughness: 0.92 },
  { name: 'wood', texture: 'wood', tile: [2, 2], roughness: 0.7 },
  { name: 'sandstone', texture: 'sandstone', tile: [3, 3], roughness: 0.92 },
  // patterned cement floor tiles: a coloured texture (made by tools/make-tiles.py), 4 x 4 tiles of 20 cm
  { name: 'tiles', texture: 'tiles', tile: [0.8, 0.8], roughness: 0.55 },
  // the church's coloured glass, glowing from inside (see TownLook)
  { name: 'glass', texture: null, tile: [1, 1], roughness: 0.3 },
  // cars' paint and windows, and solar panels (their cells: see TownLook): smooth, so they catch the sky
  { name: 'carpaint', texture: null, tile: [1, 1], roughness: 0.32 },
  // windows (a room or curtains behind glass that mirrors the sky), shutters and doors (see TownLook.joinery)
  { name: 'window', texture: null, tile: [1, 1], roughness: 0.07 },
];

/** Index of a surface in SURFACES. */
export const surfaceIndex = (name: SurfaceName): number => SURFACES.findIndex((s) => s.name === name);

/**
 * Every colour the town draws, and what it is made of. A colour missing from
 * this table is drawn plain (and the unit test fails, so it gets added here).
 */
export const SURFACE_ENTRIES: [number, SurfaceName][] = [
  // house walls, the bridge, inside walls and ceilings
  ...WALL_COLOURS.map((c) => [c, 'plaster'] as [number, SurfaceName]),
  [SPECIAL_COLOURS.bridge, 'plaster'],
  [C.plaster, 'plaster'],
  [SLAB_COLOUR, 'plaster'],
  ...INTERIOR_PAINTS.map((c) => [c, 'plaster'] as [number, SurfaceName]),
  [CEILING_PAINT.cornice, 'plaster'],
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
  [H.faded, 'roof'],
  [H.fired, 'roof'],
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
  // patterned tiles on the floors of houses, shops and the café
  [FLOOR_TILES, 'tiles'],
  [FLOOR_TILES_UP, 'tiles'],
  // wood: furniture, pews and the tower landings
  [LANDING_WOOD, 'wood'],
  [C.wood, 'wood'],
  [C.darkWood, 'wood'],
  [C.pew, 'wood'],
  [C.crate, 'wood'],
  // the old houses' sandstone blocks; dressed stone (corners, sills, arches) and bare concrete
  ...H.sandstone.map((c) => [c, 'sandstone'] as [number, SurfaceName]),
  [H.dressed, 'concrete'],
  [H.bare, 'concrete'],
  [H.worn, 'concrete'],
  [H.riser, 'concrete'],
  [CHURCH_DOME, 'concrete'],
  // doors and shutters
  ...H.door.map((c) => [c, 'window'] as [number, SurfaceName]),
  ...H.shutter.map((c) => [c, 'window'] as [number, SurfaceName]),
  // flat colours: glass, iron, water tanks, solar panels, air conditioners, awnings
  [H.glass, 'window'],
  ...H.frame.map((c) => [c, 'plain'] as [number, SurfaceName]),
  [H.archGlass, 'window'],
  [H.iron, 'plain'],
  [H.gold, 'plain'],
  [H.rebar, 'plain'],
  ...H.tank.map((c) => [c, 'plain'] as [number, SurfaceName]),
  [H.solar, 'carpaint'],
  [H.solarFrame, 'plain'],
  [H.ac, 'plain'],
  ...H.awning.map((c) => [c, 'canvas'] as [number, SurfaceName]),
  [H.awningPale, 'canvas'],
  // flat colours (the bronze bell, fabric, metal, cars)
  [BELL, 'plain'],
  [C.fabric, 'plain'],
  [C.white, 'plain'],
  [C.metal, 'plain'],
  [C.bed, 'plain'],
  [C.red, 'plain'],
  [C.plant, 'plain'],
  // painted ceiling lines and roses, rugs, the church's lead and outside of its glass
  [CEILING_PAINT.band, 'plain'],
  [CEILING_PAINT.line, 'plain'],
  [CEILING_PAINT.rose, 'plain'],
  ...Object.values(RUG_COLOURS).map((c) => [c, 'plain'] as [number, SurfaceName]),
  ...PRAYER_RUGS.flat().map((c) => [c, 'plain'] as [number, SurfaceName]),
  [LEAD, 'plain'],
  ...STAINED_OUTSIDE.map((c) => [c, 'plain'] as [number, SurfaceName]),
  // coloured glass, seen from inside
  ...STAINED_GLASS.map((c) => [c, 'glass'] as [number, SurfaceName]),
  [H.dish, 'plain'],
  [H.dishBack, 'plain'],
  ...H.laundry.map((c) => [c, 'plain'] as [number, SurfaceName]),
  ...CAR_PAINT.map((c) => [c, 'carpaint'] as [number, SurfaceName]),
  [CAR_TRIM.glass, 'carpaint'],
  [WATER, 'window'],
  [CAR_TRIM.tyre, 'plain'],
  [CAR_TRIM.bumper, 'plain'],
  [CAR_TRIM.front, 'plain'],
  [CAR_TRIM.rear, 'plain'],
  [CAR_TRIM.plate, 'plain'],
  [CAR_TRIM.bed, 'plain'],
  [K.pole, 'concrete'],
  [K.arm, 'plain'],
  [K.transformer, 'plain'],
  [K.dumpster, 'plain'],
  [K.dumpsterLid, 'plain'],
  [K.standIn, 'plain'],
  [K.rubble[0], 'concrete'],
  [K.rubble[1], 'sandstone'],
  [K.rubble[2], 'plain'],
  [K.rubble[3], 'concrete'],
  // step 10: string lights, market stalls, mopeds and their riders
  [K.bulb, 'plain'],
  [M.wood, 'wood'],
  [M.crate, 'wood'],
  [M.old, 'wood'],
  [M.card, 'plain'],
  ...M.cloth.map((c) => [c, 'canvas'] as [number, SurfaceName]),
  ...M.stripes.flat().map((c) => [c, 'canvas'] as [number, SurfaceName]),
  ...M.fruit.map((c) => [c, 'plain'] as [number, SurfaceName]),
  ...MOPED_COLOURS.paint.map((c) => [c, 'carpaint'] as [number, SurfaceName]),
  ...[...MOPED_COLOURS.jacket, ...MOPED_COLOURS.helmet].map((c) => [c, 'plain'] as [number, SurfaceName]),
  ...[MOPED_COLOURS.trousers, MOPED_COLOURS.skin, MOPED_COLOURS.dark, MOPED_COLOURS.light].map((c) => [c, 'plain'] as [number, SurfaceName]),
];

/** The surface each colour is drawn with. */
export const SURFACE_OF_COLOUR: ReadonlyMap<number, SurfaceName> = new Map<number, SurfaceName>(SURFACE_ENTRIES);

/** The surface a colour is drawn with. */
export function surfaceOf(colour: number): Surface {
  return SURFACES[surfaceIndex(SURFACE_OF_COLOUR.get(colour) ?? 'plain')];
}

/** Textures used only by the land (in public/textures, credited in CREDITS.md). */
export const LAND_TEXTURES = ['rock', 'ground'] as const;

/** The rain marks and peeling of old plaster: a picture of amounts, so it has no bump map. */
export const WEAR = 'wear';

/** The outside plaster of ordinary houses is told apart by its texture position: this many tiles further along (see TownLook.aged). */
export const AGED = 64;

/** What a colour of the 'window' surface is part of: glass, a shutter, a door, or the fountain's water. */
export function joineryOf(colour: number): Fit | undefined {
  if (SURFACE_OF_COLOUR.get(colour) !== 'window') return undefined;
  if (colour === WATER) return 'water';
  if ((H.shutter as readonly number[]).includes(colour)) return 'shutter';
  return (H.door as readonly number[]).includes(colour) ? 'door' : 'glass';
}
