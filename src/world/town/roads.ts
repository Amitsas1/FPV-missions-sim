import { type Pad, type RoadPath, type RoadPoint, Terrain, roadThrough } from '../terrain';

/** Seed for the land's hills: change it for a different hillside. */
export const LAND_SEED = 1907;

/** Half the size of the church square (it is 44 × 44 m), on a flat terrace at height 0. */
export const SQUARE_HALF = 22;

/** The church square's flat terrace. */
export const SQUARE_PAD: Pad = { x0: -SQUARE_HALF, z0: -SQUARE_HALF, x1: SQUARE_HALF, z1: SQUARE_HALF, y: 0, blend: 30 };

/** Where a lane joins another road: the point of that road nearest to `near`. */
interface Junction {
  road: string;
  near: { x: number; z: number };
}

export interface RoadDef {
  name: string;
  halfWidth: number;
  shoulder: number;
  /** Steepest climb (lanes are steeper than roads). */
  maxGrade?: number;
  /** The control points the road curves through (after `from`, before `to`). */
  control: { x: number; z: number }[];
  /** Lanes start on another road… */
  from?: Junction;
  /** …and some end on one. */
  to?: Junction;
}

const ROAD = { halfWidth: 3.5, shoulder: 1.2 };
const STREET = { halfWidth: 2.2, shoulder: 0.5 };
const LANE = { halfWidth: 1.8, shoulder: 0.4, maxGrade: 0.2 };

/**
 * The roads: four leave the church square and wind out through the village
 * and across the terraces, and narrow lanes branch off them through the
 * village (like the photo: a web of curving roads, houses along them).
 * Each is a few control points, smoothed into a curve.
 */
export const ROADS: RoadDef[] = [
  {
    // east out of the square through the village, then zig-zagging up towards the mountain
    name: 'Main road',
    ...ROAD,
    control: [
      { x: SQUARE_HALF, z: 0 },
      { x: 55, z: -3 },
      { x: 95, z: 3 },
      { x: 140, z: 4 },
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
    // west out of the square and down into the valley
    name: 'Valley road',
    halfWidth: 3,
    shoulder: 1,
    control: [
      { x: -SQUARE_HALF, z: 0 },
      { x: -55, z: 4 },
      { x: -95, z: -2 },
      { x: -135, z: 3 },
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
    // south out of the square, down the terraces
    name: 'Old lane',
    ...STREET,
    control: [
      { x: 0, z: SQUARE_HALF },
      { x: -4, z: 50 },
      { x: 6, z: 85 },
      { x: -6, z: 125 },
      { x: -8, z: 170 },
      { x: 30, z: 240 },
      { x: 10, z: 320 },
      { x: 55, z: 400 },
      { x: 30, z: 500 },
      { x: 90, z: 620 },
    ],
  },
  {
    // north out of the square, climbing between the terraces as a farm track
    name: 'Market street',
    ...STREET,
    control: [
      { x: 0, z: -SQUARE_HALF },
      { x: 4, z: -50 },
      { x: -6, z: -85 },
      { x: 8, z: -125 },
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
  // ---- lanes through the village ----
  {
    name: 'Upper lane east',
    ...LANE,
    from: { road: 'Market street', near: { x: 4, z: -60 } },
    control: [
      { x: 35, z: -70 },
      { x: 70, z: -62 },
      { x: 105, z: -40 },
      { x: 128, z: -18 },
    ],
    to: { road: 'Main road', near: { x: 145, z: 4 } },
  },
  {
    name: 'Upper lane west',
    ...LANE,
    from: { road: 'Market street', near: { x: -4, z: -75 } },
    control: [
      { x: -35, z: -82 },
      { x: -70, z: -68 },
      { x: -100, z: -45 },
      { x: -122, z: -20 },
    ],
    to: { road: 'Valley road', near: { x: -135, z: 3 } },
  },
  {
    name: 'Lower lane east',
    ...LANE,
    from: { road: 'Old lane', near: { x: -2, z: 60 } },
    control: [
      { x: 30, z: 58 },
      { x: 65, z: 47 },
      { x: 100, z: 54 },
      { x: 140, z: 74 },
      { x: 175, z: 102 },
    ],
  },
  {
    name: 'Lower lane west',
    ...LANE,
    from: { road: 'Old lane', near: { x: 4, z: 95 } },
    control: [
      { x: -30, z: 100 },
      { x: -65, z: 88 },
      { x: -100, z: 74 },
      { x: -140, z: 92 },
      { x: -168, z: 126 },
    ],
  },
  {
    name: 'High lane east',
    ...LANE,
    from: { road: 'Market street', near: { x: 6, z: -135 } },
    control: [
      { x: 40, z: -142 },
      { x: 85, z: -128 },
      { x: 122, z: -104 },
    ],
  },
  {
    name: 'High lane west',
    ...LANE,
    from: { road: 'Market street', near: { x: 8, z: -112 } },
    control: [
      { x: -30, z: -124 },
      { x: -70, z: -150 },
      { x: -112, z: -160 },
    ],
  },
];

/** The point of a road nearest to (x, z). */
function nearestPoint(points: RoadPoint[], x: number, z: number): RoadPoint {
  let best = points[0];
  let d = Infinity;
  for (const p of points) {
    const e = Math.hypot(p.x - x, p.z - z);
    if (e < d) {
      d = e;
      best = p;
    }
  }
  return best;
}

/** Distance from (x, z) to a road's centre line, and the road's height there. */
function nearestOnPath(points: RoadPoint[], x: number, z: number): { d: number; y: number } {
  let d = Infinity;
  let y = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const ax = b.x - a.x;
    const az = b.z - a.z;
    const l2 = ax * ax + az * az;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * ax + (z - a.z) * az) / l2)) : 0;
    const e = Math.hypot(x - a.x - ax * t, z - a.z - az * t);
    if (e < d) {
      d = e;
      y = a.y + (b.y - a.y) * t;
    }
  }
  return { d, y };
}

/** A road from its definition, with heights fitted to the hillside (and to the roads it joins). */
export interface Road extends RoadPath {
  name: string;
}

/**
 * Every road with its heights: main roads start level with the square;
 * lanes start (and some end) level with the road they join.
 */
export function profileRoads(natural: Terrain): Road[] {
  const done: Road[] = [];
  const find = (name: string): Road => {
    const r = done.find((x) => x.name === name);
    if (!r) throw new Error(`road ${name} must come before the lanes that join it`);
    return r;
  };
  for (const def of ROADS) {
    const control = [...def.control];
    let startY: number | undefined = SQUARE_PAD.y;
    let endY: number | undefined;
    if (def.from) {
      const p = nearestPoint(find(def.from.road).points, def.from.near.x, def.from.near.z);
      control.unshift({ x: p.x, z: p.z });
      startY = p.y;
    }
    if (def.to) {
      const p = nearestPoint(find(def.to.road).points, def.to.near.x, def.to.near.z);
      control.push({ x: p.x, z: p.z });
      endY = p.y;
    }
    // where a lane runs onto the road it joins, it is level with that road (as the land there is)
    const joined = [def.from, def.to].filter((j) => j !== undefined).map((j) => find(j.road));
    const pin = (x: number, z: number): number | undefined => {
      for (const r of joined) {
        const near = nearestOnPath(r.points, x, z);
        if (near.d < r.halfWidth + r.shoulder + (r.core ?? 1.2) + def.halfWidth + def.shoulder) return near.y;
      }
      return undefined;
    };
    done.push({
      name: def.name,
      points: roadThrough(control, (x, z) => natural.shape(x, z), { startY, endY, maxGrade: def.maxGrade, pin }),
      halfWidth: def.halfWidth,
      shoulder: def.shoulder,
      blend: def.halfWidth < 2 ? 10 : 16,
      maxGrade: def.maxGrade,
      core: def.halfWidth < 2 ? 0.6 : 1.2,
    });
  }
  return done;
}
