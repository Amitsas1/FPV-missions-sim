/**
 * The village as plain data: the church square, the roads and every
 * building, each standing at its own angle and height on the hillside.
 * No Three.js here; buildingGen.ts turns buildings into boxes and
 * townScene.ts draws them.
 *
 * World axes: +x east, -z north (uphill, towards the mountain), +y up.
 * The church square's centre is (0, 0), at height 0.
 *
 * Like the real village in the photo: a dense cluster of houses round the
 * church square, houses strung along the winding roads and lanes, set at
 * slightly different angles, distances and heights, thinning out to a few
 * houses scattered over the terraces.
 */

import { type Cellar, housePits } from './cellar';
import { HOUSE_PLANS } from './housePlans';
import { TERRAIN, type Pad, type RoadPath, Terrain } from '../terrain';
import { type Place, yawFacing } from './place';
import { LAND_SEED, type Road, SQUARE_HALF, SQUARE_PAD, profileRoads } from './roads';
import { type Tree, plantTrees } from './trees';

export { SQUARE_HALF } from './roads';

/** A building side, in the building's own coordinates ('s' = its own +z). */
export type Side = 'n' | 's' | 'e' | 'w';

export type BuildingKind =
  /** Solid box with a roof. */
  | 'block'
  /** Hollow: walls with doors and windows, floors with a stairwell hole. */
  | 'shell'
  /** Bell tower: hollow shaft, doors at the bottom, open belfry at the top. */
  | 'tower'
  /** Covered walkway on the ground floor (columns), solid above. */
  | 'arcade'
  /** Multi-storey car park: open decks, columns, ramps. */
  | 'garage';

/** What is inside a hollow building. */
export type InteriorKind = 'house' | 'shop' | 'cafe' | 'church';

export interface BuildingSpec {
  id: string;
  /** Shown to people later (missions, menus); empty for ordinary houses. */
  name: string;
  kind: BuildingKind;
  /**
   * Footprint in the building's own coordinates, metres (x0 < x1, z0 < z1),
   * centred on its origin. `place` puts it in the world.
   */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  floors: number;
  floorHeight: number;
  colour: number;
  /** Side facing the street or square: doors and the arcade go here. */
  front: Side;
  /** Roof colour (terracotta or pale). */
  roof: number;
  /** Rooms and furniture of a hollow building. */
  interior?: InteriorKind;
  /** A cellar under its back half, with a door to the lower ground beside it. */
  cellar?: Cellar;
  /** Where it stands: turned, moved and raised onto its plot. */
  place?: Place;
}

export type PavingKind = 'square' | 'road' | 'street' | 'lane' | 'alley';

export interface Paving {
  kind: PavingKind;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** A solid decoration made of one box (fountain, bell). */
export interface Prop {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  colour: number;
}

export interface TownLayout {
  buildings: BuildingSpec[];
  paving: Paving[];
  props: Prop[];
  /** The fountain in the middle of the square: where its middle is (see `fountain` in buildingGen.ts). */
  fountain: { x: number; z: number };
  /** Flat plots cut into the hillside: the square and one per building. */
  pads: Pad[];
  roads: Road[];
  spawn: { x: number; y: number; z: number; yaw: number };
}

/** Plaster colours of the village's houses: white, cream, beige, a little peach and grey. */
export const WALL_COLOURS = [0xf3efe6, 0xece2cc, 0xe4d3b4, 0xf0dcc4, 0xd8d5cd, 0xe8dcc8, 0xd9c7a8, 0xf1e6d2];
export const ROOF_TERRACOTTA = 0xc05f3c;
export const ROOF_PALE = 0xd6cbb8;
/** Colours of the named buildings and props. */
export const SPECIAL_COLOURS = {
  church: 0xd3c6ab,
  tower: 0xc9b48f,
  garage: 0xaaa69f,
  fountain: 0xc3b69c,
  bridge: 0xe0c9a2,
};

/**
 * Sizes for laying out the plots, metres:
 *  - margin: level yard round a building (namedMargin: round the named ones)
 *  - core: how far past the yard the land stays exactly level (see Pad.core)
 *  - blend: over how far the land eases back to the hillside
 */
export const PLOT = { margin: 0.5, namedMargin: 1.5, core: 0.4, blend: 6 };
/**
 * Closest a building's yard may come to a road's shoulder: the road's level
 * edge and the yard's level edge must not overlap (they may be at different
 * heights).
 */
export const ROAD_CLEAR = 1.2 + PLOT.core + 0.2;

/**
 * Where a named house's plot is not like the others: `street`, yard it has
 * more of towards the street, sloping to meet it from the doorstep on, so
 * that neither a gully nor a step is left between the two;
 * `leastWall`, where the land beside it is only just lower, so that its wall
 * would come and go (see Pad).
 */
const PLOTS: Readonly<Record<string, { street?: number; leastWall?: number }>> = {
  'Market shop': { street: 1.5, leastWall: 0.85 },
  'Main road shop': { street: 1.5 },
  'Lane house': { leastWall: 0.85 },
};

/** Small, repeatable random numbers: the same village every time. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A building's footprint in the world: centre, half sizes, its turn, and its yard. */
export interface Footprint {
  x: number;
  z: number;
  hw: number;
  hd: number;
  cos: number;
  sin: number;
  margin: number;
}

export function footprintOf(spec: BuildingSpec, margin = 0): Footprint {
  const p = spec.place ?? { x: 0, z: 0, y: 0, yaw: 0 };
  // the footprint may not be centred on the building's origin
  const cx = (spec.x0 + spec.x1) / 2;
  const cz = (spec.z0 + spec.z1) / 2;
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return { x: p.x + cx * c + cz * s, z: p.z - cx * s + cz * c, hw: (spec.x1 - spec.x0) / 2, hd: (spec.z1 - spec.z0) / 2, cos: c, sin: s, margin };
}

/** Points over a footprint (corners, edges and inside, about every 1.5 m). */
export function footprintSamples(f: Footprint): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const nx = Math.max(1, Math.ceil((2 * f.hw) / 1.5));
  const nz = Math.max(1, Math.ceil((2 * f.hd) / 1.5));
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= nz; j++) {
      const lx = -f.hw + (2 * f.hw * i) / nx;
      const lz = -f.hd + (2 * f.hd * j) / nz;
      out.push({ x: f.x + lx * f.cos + lz * f.sin, z: f.z - lx * f.sin + lz * f.cos });
    }
  }
  return out;
}

/** Do two turned rectangles come closer than `gap` to each other? (separating axis test) */
export function tooClose(a: Footprint, b: Footprint, gap: number): boolean {
  const axes = [
    [a.cos, -a.sin],
    [a.sin, a.cos],
    [b.cos, -b.sin],
    [b.sin, b.cos],
  ];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [ux, uz] of axes) {
    // each rectangle's half extent along this axis (its own axes are (cos, -sin) and (sin, cos))
    const ra = (a.hw + gap / 2) * Math.abs(a.cos * ux - a.sin * uz) + (a.hd + gap / 2) * Math.abs(a.sin * ux + a.cos * uz);
    const rb = (b.hw + gap / 2) * Math.abs(b.cos * ux - b.sin * uz) + (b.hd + gap / 2) * Math.abs(b.sin * ux + b.cos * uz);
    if (Math.abs(dx * ux + dz * uz) >= ra + rb) return false; // a gap along this axis
  }
  return true;
}

/** Is the hillside under a building gentle enough to level (less than a storey of difference)? */
function steadyGround(ground: Terrain, b: BuildingSpec): boolean {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of footprintSamples(footprintOf(b))) {
    const h = ground.height(p.x, p.z);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return hi - lo < 3.2;
}

/**
 * Build the village. First the roads (fitted to the hillside), then the
 * named buildings round the square and along the roads, then ordinary houses
 * along every road (densest near the square), a second row behind them in
 * the old centre, and a few houses scattered over the terraces.
 */
export function buildVillage(): { layout: TownLayout; land: Terrain } {
  const natural = new Terrain(LAND_SEED);
  const roads = profileRoads(natural);
  // the land with the square and roads cut in, before any building plots
  const ground = new Terrain(LAND_SEED, [SQUARE_PAD], roads);

  const rand = random(7);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const between = (lo: number, hi: number): number => lo + rand() * (hi - lo);

  const buildings: BuildingSpec[] = [];
  const prints: Footprint[] = [];
  const pads: Pad[] = [SQUARE_PAD];
  const S = SQUARE_HALF;

  /** Is there room for this building here (clear of roads, the square and other buildings)? */
  let why = '';
  const fits = (b: BuildingSpec, margin: number, square = true): boolean => {
    const f = footprintOf(b, margin);
    why = 'too close to a road';
    const lim = TERRAIN.half - 40;
    const sq = S + margin + PLOT.core;
    for (const p of footprintSamples(f)) {
      if (Math.abs(p.x) > lim || Math.abs(p.z) > lim) return false;
      if (ground.roadGap(p.x, p.z) < margin + ROAD_CLEAR) return false;
      if (square && Math.abs(p.x) < sq && Math.abs(p.z) < sq) return false;
    }
    why = 'too close to another building';
    for (const o of prints) if (tooClose(f, o, f.margin + o.margin + 2 * PLOT.core + 0.4)) return false;
    return true;
  };

  /** Add a building and cut its level plot into the hillside. */
  const add = (b: BuildingSpec, margin: number, plot = true): void => {
    buildings.push(b);
    prints.push(footprintOf(b, margin));
    if (!plot) return; // stands on the square
    const p = b.place as Place;
    const { street = 0, leastWall } = PLOTS[b.name] ?? {};
    const pits = b.kind === 'block' || (b.interior && b.interior !== 'church') ? housePits(b, p.y) : [];
    pads.push({
      x0: b.x0 - margin,
      z0: b.z0 - margin,
      x1: b.x1 + margin,
      z1: b.z1 + margin + street,
      y: p.y,
      blend: PLOT.blend,
      core: PLOT.core,
      turn: { x: p.x, z: p.z, cos: Math.cos(p.yaw), sin: Math.sin(p.yaw) },
      ...(pits.length ? { pits } : {}),
      ...(street ? { lean: street + margin - 0.4 } : {}),
      ...(leastWall ? { leastWall } : {}),
    });
  };

  let n = 0;
  /** A building centred on its origin, W across the front and D deep. */
  const spec = (W: number, D: number, place: Place, extra: Partial<BuildingSpec> = {}): BuildingSpec => ({
    id: `h${n++}`,
    name: '',
    kind: 'block',
    x0: -W / 2,
    z0: -D / 2,
    x1: W / 2,
    z1: D / 2,
    floors: 2,
    floorHeight: 3.2,
    colour: pick(WALL_COLOURS),
    roof: rand() < 0.45 ? ROOF_TERRACOTTA : ROOF_PALE,
    front: 's',
    place,
    ...(HOUSE_PLANS[extra.name ?? '']?.cellar ? { cellar: HOUSE_PLANS[extra.name ?? ''].cellar } : {}),
    ...extra,
  });

  /** A point along a road, `s` metres from its start: position, height and direction. */
  const along = (road: RoadPath, s: number): { x: number; z: number; y: number; tx: number; tz: number } | null => {
    const pts = road.points;
    let left = s;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (left <= len) {
        const t = left / len;
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, tx: (b.x - a.x) / len, tz: (b.z - a.z) / len };
      }
      left -= len;
    }
    return null;
  };
  const roadNamed = (name: string): Road => roads.find((r) => r.name === name) as Road;

  /**
   * Where a building beside a road stands: `s` metres along it, on the left
   * (side 1) or right (-1), `setback` metres beyond the shoulder, its front
   * to the road (turned a little by `skew`) and its floor level with the road.
   */
  const besideRoad = (road: Road, s: number, side: 1 | -1, D: number, setback: number, skew: number, front: Side = 's'): Place | null => {
    const p = along(road, s);
    if (!p) return null;
    const nx = -p.tz * side;
    const nz = p.tx * side;
    const dist = road.halfWidth + road.shoulder + setback + D / 2;
    // the front ('s', or 'n' for the garage) faces back towards the road
    const yaw = front === 's' ? yawFacing(-nx, -nz) : yawFacing(nx, nz);
    return { x: p.x + nx * dist, z: p.z + nz * dist, y: p.y, yaw: yaw + skew };
  };

  // ---- the church square: the church, its bell tower, the café, arcades and houses round it ----
  const onSquare = (W: number, D: number, x: number, z: number, yaw: number, extra: Partial<BuildingSpec>, margin: number): void => {
    // inside the square's flat terrace: no plot of its own
    const inside = Math.abs(x) < S && Math.abs(z) < S;
    const b = spec(W, D, { x, z, y: 0, yaw }, extra);
    if (!fits(b, margin, false)) throw new Error(`${b.name || 'a house'} on the square at ${x}, ${z}: ${why}`);
    add(b, margin, !inside);
  };
  const M = PLOT.namedMargin;
  // the meeting hall (it was the church): north side, its front to the square (+z), so yaw about 0
  onSquare(14, 24, -14.5, -S - 2 - 12, 0.03, { name: 'Meeting hall', kind: 'shell', floors: 1, floorHeight: 11, colour: SPECIAL_COLOURS.church, roof: ROOF_TERRACOTTA, interior: 'church' }, M);
  // bell tower in the square's north-east corner, its front to the square
  onSquare(8, 8, S - 4, -S + 4, 0, { id: 'tower', name: 'Bell tower', kind: 'tower', floors: 1, floorHeight: 30, colour: SPECIAL_COLOURS.tower, roof: ROOF_TERRACOTTA }, 0);
  // café: south side, facing north across the square
  onSquare(12, 10, 12.5, S + 2 + 5, Math.PI - 0.04, { name: 'Café', kind: 'shell', floors: 2, interior: 'cafe' }, M);
  // arcades along the west side, facing east
  for (const z of [-13, 15.5]) onSquare(12, 10, -S - 2 - 5, z, Math.PI / 2 + (z < 0 ? 0.03 : -0.05), { name: 'Arcade', kind: 'arcade', floors: 3 }, PLOT.margin);
  // houses on the east side (facing west), north-east and south-west
  for (const z of [-15, 13.5]) onSquare(11, 10, S + 2 + 5, z, -Math.PI / 2 + (z < 0 ? -0.04 : 0.06), { floors: 3 }, PLOT.margin);
  onSquare(11, 10, 14.5, -S - 2 - 5, 0.05, { floors: 3 }, PLOT.margin);
  onSquare(12, 10, -15.5, S + 2 + 5, Math.PI + 0.07, { floors: 2 }, PLOT.margin);

  // ---- named buildings along the roads ----
  const named = (road: string, s: number, side: 1 | -1, W: number, D: number, extra: Partial<BuildingSpec>, front: Side = 's'): void => {
    for (let k = 0; k < 60; k++) {
      // slide along the road until it fits
      const at = s + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3;
      const place = besideRoad(roadNamed(road), at, side, D, M + ROAD_CLEAR + 0.3, 0, front);
      if (!place) continue;
      const b = spec(W, D, place, { front, ...extra });
      if (fits(b, M)) {
        add(b, M);
        return;
      }
    }
    throw new Error(`no room for ${extra.name}`);
  };
  named('Market street', 40, -1, 10, 12, { name: 'Market shop', kind: 'shell', floors: 2, interior: 'shop' });
  named('Main road', 50, 1, 12, 11, { name: 'Main road shop', kind: 'shell', floors: 2, interior: 'shop' });
  named('Old lane', 45, -1, 10, 12, { name: 'Lane house', kind: 'shell', floors: 2, interior: 'house' });
  named('Valley road', 45, -1, 11, 11, { name: 'Village house', kind: 'shell', floors: 2, interior: 'house' });
  // the parking garage at the east edge of the village, below the Main road, its entrance to the road
  named('Main road', 125, -1, 30.5, 30.5, { id: 'garage', name: 'Parking garage', kind: 'garage', floors: 3, floorHeight: 3, colour: SPECIAL_COLOURS.garage, roof: SPECIAL_COLOURS.garage }, 'n');

  // ---- houses along every road and lane, densest near the square ----
  const density = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    return r < 90 ? 0.95 : r < 260 ? 0.95 - ((r - 90) / 170) * 0.8 : 0.06;
  };
  const house = (): { W: number; D: number; floors: number; floorHeight: number } => {
    const big = rand() < 0.3;
    return {
      W: big ? between(11, 15) : between(7.5, 11),
      D: big ? between(9, 12) : between(7, 10),
      floors: rand() < 0.2 ? 1 : rand() < 0.65 ? 2 : 3,
      floorHeight: between(3, 3.4),
    };
  };
  for (const road of roads) {
    let length = 0;
    for (let i = 0; i + 1 < road.points.length; i++) length += Math.hypot(road.points[i + 1].x - road.points[i].x, road.points[i + 1].z - road.points[i].z);
    for (const side of [1, -1] as const) {
      let s = 4 + rand() * 6;
      while (s < length) {
        const p = along(road, s);
        if (!p) break;
        const h = house();
        if (rand() < density(p.x, p.z)) {
          const place = besideRoad(road, s, side, h.D, PLOT.margin + ROAD_CLEAR + between(0, 4), between(-0.18, 0.18));
          if (place) {
            const b = spec(h.W, h.D, place, { floors: h.floors, floorHeight: h.floorHeight });
            if (fits(b, PLOT.margin)) {
              add(b, PLOT.margin);
              // in the old centre, often another house behind it, up or down the slope
              if (Math.hypot(p.x, p.z) < 160 && rand() < 0.6) {
                const h2 = house();
                const back = besideRoad(road, s + between(-2, 2), side, h2.D, PLOT.margin + ROAD_CLEAR + h.D + 2 * PLOT.margin + 2 * PLOT.core + between(0.5, 4), between(-0.3, 0.3));
                if (back) {
                  back.y = ground.height(back.x, back.z);
                  const b2 = spec(h2.W, h2.D, back, { floors: h2.floors, floorHeight: h2.floorHeight });
                  if (fits(b2, PLOT.margin) && steadyGround(ground, b2)) add(b2, PLOT.margin);
                }
              }
              s += h.W + between(2.5, 6);
              continue;
            }
          }
        }
        s += between(4, 9);
      }
    }
  }

  // ---- the old centre fills in: houses in the gaps between the lanes, reached by footpaths ----
  for (let k = 0; k < 900; k++) {
    const r = Math.sqrt(rand()) * 170;
    const a = rand() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r * 0.85;
    if (rand() > 1.1 - r / 170) continue;
    // roughly along the slope (houses step up the hill), give or take
    const gx = ground.height(x + 4, z) - ground.height(x - 4, z);
    const gz = ground.height(x, z + 4) - ground.height(x, z - 4);
    const yaw = (Math.hypot(gx, gz) > 0.2 ? yawFacing(-gx, -gz) : 0) + between(-0.5, 0.5);
    const h = house();
    const b = spec(h.W, h.D, { x, z, y: ground.height(x, z), yaw }, { floors: h.floors, floorHeight: h.floorHeight });
    if (fits(b, PLOT.margin) && steadyGround(ground, b)) add(b, PLOT.margin);
  }

  // ---- a few houses scattered over the terraces, facing down the valley ----
  for (let k = 0; k < 600; k++) {
    const r = between(100, 430);
    const a = rand() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (rand() > 0.3 - r / 2000) continue;
    const y = ground.height(x, z);
    // face downhill (the view), give or take
    const gx = ground.height(x + 4, z) - ground.height(x - 4, z);
    const gz = ground.height(x, z + 4) - ground.height(x, z - 4);
    const yaw = (Math.hypot(gx, gz) > 0.2 ? yawFacing(-gx, -gz) : rand() * Math.PI * 2) + between(-0.4, 0.4);
    const h = house();
    const b = spec(h.W, h.D, { x, z, y, yaw }, { floors: Math.min(2, h.floors), floorHeight: h.floorHeight });
    if (ground.roadGap(x, z) > 8 && fits(b, PLOT.margin) && steadyGround(ground, b)) add(b, PLOT.margin);
  }

  const layout: TownLayout = {
    buildings,
    paving: [{ kind: 'square', x0: -S, z0: -S, x1: S, z1: S }],
    props: [],
    fountain: { x: 0, z: 0 },
    pads,
    roads,
    // south side of the square, facing north: the church and the bell tower ahead
    spawn: { x: 0, y: 0, z: 14, yaw: 0 },
  };
  return { layout, land: new Terrain(LAND_SEED, pads, roads) };
}

let cached: { layout: TownLayout; land: Terrain; trees: Tree[] } | null = null;

/** The village, its land and its trees (built once: the same every time). */
export function createVillage(): { layout: TownLayout; land: Terrain; trees: Tree[] } {
  if (!cached) {
    const v = buildVillage();
    cached = { ...v, trees: plantTrees(v.layout, v.land) };
  }
  return cached;
}

/** The village's buildings, roads and square. */
export function createTownLayout(): TownLayout {
  return createVillage().layout;
}

/** The land: the hillside with the square, the roads and every building's plot cut in. */
export function createLand(): Terrain {
  return createVillage().land;
}
