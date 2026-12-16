import { type Pad, type RoadPath, Terrain, roadThrough } from '../terrain';

/** Seed for the land's hills: change it for a different hillside. */
export const LAND_SEED = 1907;

/** Half the size of the flat area the village stands on, metres. */
export const VILLAGE_HALF = 110;

/** The roads out of the village: a few control points each, smoothed into curves. */
export const ROADS: { name: string; halfWidth: number; shoulder: number; control: { x: number; z: number }[] }[] = [
  {
    // the Main road carries on east, then zig-zags up the hillside towards the mountain
    name: 'Mountain road',
    halfWidth: 3.5,
    shoulder: 1.2,
    control: [
      { x: VILLAGE_HALF, z: 0 },
      { x: 180, z: 2 },
      { x: 250, z: -14 },
      { x: 305, z: -60 },
      { x: 318, z: -118 },
      { x: 270, z: -160 },
      { x: 185, z: -182 },
      { x: 150, z: -230 },
      { x: 190, z: -282 },
      { x: 300, z: -315 },
      { x: 420, z: -370 },
      { x: 500, z: -455 },
      { x: 470, z: -545 },
      { x: 360, z: -585 },
      { x: 300, z: -660 },
      { x: 360, z: -760 },
      { x: 470, z: -840 },
      { x: 560, z: -930 },
    ],
  },
  {
    // Harbour street carries on west and down into the valley
    name: 'Valley road',
    halfWidth: 3,
    shoulder: 1,
    control: [
      { x: -VILLAGE_HALF, z: 0 },
      { x: -170, z: 6 },
      { x: -240, z: 34 },
      { x: -290, z: 90 },
      { x: -320, z: 170 },
      { x: -390, z: 240 },
      { x: -500, z: 300 },
      { x: -640, z: 340 },
      { x: -780, z: 420 },
      { x: -900, z: 520 },
    ],
  },
  {
    // the Old lane goes on south, down the terraces
    name: 'Terrace lane',
    halfWidth: 2,
    shoulder: 0.6,
    control: [
      { x: 0, z: VILLAGE_HALF },
      { x: -8, z: 170 },
      { x: 30, z: 240 },
      { x: 10, z: 320 },
      { x: 55, z: 400 },
      { x: 30, z: 500 },
      { x: 90, z: 620 },
    ],
  },
  {
    // Market street climbs north as a narrow farm track between the terraces
    name: 'Farm track',
    halfWidth: 1.8,
    shoulder: 0.5,
    control: [
      { x: 0, z: -VILLAGE_HALF },
      { x: 10, z: -165 },
      { x: -40, z: -215 },
      { x: -110, z: -240 },
      { x: -150, z: -300 },
      { x: -100, z: -370 },
      { x: -30, z: -420 },
      { x: -60, z: -520 },
      { x: -140, z: -600 },
    ],
  },
];

/** The flat area the village stands on. */
export const VILLAGE_PAD: Pad = { x0: -VILLAGE_HALF, z0: -VILLAGE_HALF, x1: VILLAGE_HALF, z1: VILLAGE_HALF, y: 0, blend: 70 };

/** The land: the hillside with the village's flat area and its roads carved in. */
export function createLand(): Terrain {
  const natural = new Terrain(LAND_SEED);
  const roads: RoadPath[] = ROADS.map((r) => ({
    points: roadThrough(r.control, (x, z) => natural.shape(x, z), { startY: VILLAGE_PAD.y }),
    halfWidth: r.halfWidth,
    shoulder: r.shoulder,
    blend: 16,
  }));
  return new Terrain(LAND_SEED, [VILLAGE_PAD], roads);
}
