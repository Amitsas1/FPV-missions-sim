/**
 * The town as plain data: where the square, streets and buildings are.
 * No Three.js here; buildingGen.ts turns buildings into boxes and
 * townScene.ts draws them.
 *
 * World axes: +x east, -z north, +y up. The square's centre is (0, 0).
 *
 *                     Market street (8 m)
 *                          |   |
 *   Harbour street (7 m) --  SQUARE  -- Main road (12 m)
 *                          |   |
 *                      Old lane (5 m)
 */

import { VILLAGE_HALF } from './roads';

/** A building side, by compass direction. */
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
  /** Footprint, metres. x0 < x1, z0 < z1. */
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
}

export type PavingKind = 'square' | 'road' | 'street' | 'lane' | 'alley';

export interface Paving {
  kind: PavingKind;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** A solid decoration made of one box (fountain, bridge, bell). */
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
  spawn: { x: number; y: number; z: number; yaw: number };
}

/** Half the size of the square (it is 50 × 50 m). */
export const SQUARE_HALF = 25;
/** Streets run from the square out to this distance. */
export const TOWN_EDGE = 95;
/** Depth of a row of houses along a street. */
const ROW_DEPTH = 12;
/** Gap between the square's buildings and the next row (a side alley). */
const ALLEY = 4;

/** The four streets, by the side of the square they leave from. Half widths in metres. */
export const STREETS = {
  n: { name: 'Market street', half: 4, kind: 'street' as PavingKind },
  e: { name: 'Main road', half: 6, kind: 'road' as PavingKind },
  s: { name: 'Old lane', half: 2.5, kind: 'lane' as PavingKind },
  w: { name: 'Harbour street', half: 3.5, kind: 'street' as PavingKind },
};

export const WALL_COLOURS = [0xf2ead8, 0xe8d3a8, 0xd9a86c, 0xc9795a, 0xe5c8a0, 0xbcc9c4, 0xd8b3a3, 0xefe2c4];
export const ROOF_TERRACOTTA = 0xb4634a;
export const ROOF_PALE = 0xd6cbb8;
/** Colours of the named buildings and props. */
export const SPECIAL_COLOURS = {
  church: 0xefe6d2,
  tower: 0xd9c4a0,
  garage: 0xaaa69f,
  fountain: 0xd2c6ae,
  bridge: 0xe0c9a2,
};

/** Small, repeatable random numbers: the same town every time. */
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

/**
 * Build the town. Each quarter between two streets is laid out the same way
 * in its own coordinates (u = distance from the north–south street's centre
 * line, v = distance from the east–west street's centre line), then mirrored
 * into place:
 *
 *   - two rows facing the square,
 *   - a row of houses along each street beyond the square, with side alleys,
 *   - back blocks with narrow alleys between them.
 */
export function createTownLayout(seed = 1): TownLayout {
  const rand = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const between = (lo: number, hi: number): number => lo + rand() * (hi - lo);
  const buildings: BuildingSpec[] = [];
  let n = 0;

  const quarters = [
    { sx: 1, sz: -1, tag: 'ne' },
    { sx: -1, sz: -1, tag: 'nw' },
    { sx: 1, sz: 1, tag: 'se' },
    { sx: -1, sz: 1, tag: 'sw' },
  ] as const;

  for (const q of quarters) {
    // half widths of the street along u = 0 (north/south) and along v = 0 (east/west)
    const a = (q.sz < 0 ? STREETS.n : STREETS.s).half;
    const b = (q.sx > 0 ? STREETS.e : STREETS.w).half;
    // local "toward the u = 0 street" / "toward the v = 0 street" as world sides
    const towardU: Side = q.sx > 0 ? 'w' : 'e';
    const towardV: Side = q.sz > 0 ? 'n' : 's';

    const add = (u0: number, u1: number, v0: number, v1: number, front: Side, extra: Partial<BuildingSpec> = {}): void => {
      const xa = q.sx * u0;
      const xb = q.sx * u1;
      const za = q.sz * v0;
      const zb = q.sz * v1;
      const floors = extra.floors ?? 2 + Math.floor(rand() * 3);
      buildings.push({
        id: `${q.tag}-${n++}`,
        name: '',
        kind: 'block',
        x0: Math.min(xa, xb),
        x1: Math.max(xa, xb),
        z0: Math.min(za, zb),
        z1: Math.max(za, zb),
        floors,
        floorHeight: 3.2,
        colour: pick(WALL_COLOURS),
        roof: rand() < 0.6 ? ROOF_TERRACOTTA : ROOF_PALE,
        front,
        ...extra,
      });
    };

    const S = SQUARE_HALF;
    const corner = S + 14; // depth of the square's buildings
    // 1. facing the square across its north/south edge (u from the street to the corner)
    const mid1 = (a + corner) / 2 + between(-2, 2);
    add(a, mid1, S, corner, towardV);
    add(mid1, corner, S, corner, towardV);
    // 2. facing the square across its east/west edge
    const mid2 = (b + S) / 2 + between(-1.5, 1.5);
    add(S, corner, b, mid2, towardU);
    add(S, corner, mid2, S, towardU);

    // 3. rows along each street beyond the square, an alley after every two houses
    const row = (start: number, end: number, place: (s0: number, s1: number) => void): void => {
      let s = start;
      let count = 0;
      while (s + 8 <= end) {
        const w = Math.min(end - s, between(9, 13));
        place(s, s + w);
        s += w;
        if (++count % 2 === 0) s += 3;
      }
    };
    const rowStart = corner + ALLEY;
    row(rowStart, TOWN_EDGE, (v0, v1) => add(a, a + ROW_DEPTH, v0, v1, towardU)); // along the north/south street
    row(rowStart, TOWN_EDGE, (u0, u1) => add(u0, u1, b, b + ROW_DEPTH, towardV)); // along the east/west street

    // 4. back blocks: a grid with 4.5 m alleys, some cells left open as yards
    const cell = 13;
    const step = cell + 4.5;
    for (let u0 = a + ROW_DEPTH + 5; u0 + cell <= TOWN_EDGE; u0 += step) {
      for (let v0 = b + ROW_DEPTH + 5; v0 + cell <= TOWN_EDGE; v0 += step) {
        if (u0 < corner + ALLEY && v0 < corner + ALLEY) continue; // the square's buildings are here
        if (rand() < 0.2) continue; // a yard
        add(u0, u0 + cell, v0, v0 + cell, towardU, { floors: 1 + Math.floor(rand() * 3) });
      }
    }
  }

  // ---- landmarks: turn a few of the generated buildings into special ones ----
  // the building at a spot (or a few metres away, in case the spot is an alley)
  const at = (x: number, z: number): BuildingSpec => {
    for (const d of [0, 3, -3, 6, -6]) {
      for (const [px, pz] of [
        [x + d, z],
        [x, z + d],
      ]) {
        const found = buildings.find((b) => px > b.x0 && px < b.x1 && pz > b.z0 && pz < b.z1 && b.kind === 'block');
        if (found) return found;
      }
    }
    throw new Error(`no building near ${x}, ${z}`);
  };

  // church: the whole north side of the square, west of Market street
  const nw1 = at(-STREETS.n.half - 1, -SQUARE_HALF - 1);
  const nw2 = at(-SQUARE_HALF - 13, -SQUARE_HALF - 1);
  buildings.splice(buildings.indexOf(nw2), 1);
  Object.assign(nw1, {
    name: 'Church',
    kind: 'shell',
    x0: nw2.x0,
    floors: 1,
    floorHeight: 11,
    colour: SPECIAL_COLOURS.church,
    roof: ROOF_TERRACOTTA,
    interior: 'church',
  });

  // arcades along the west side of the square
  for (const z of [-SQUARE_HALF + 1, SQUARE_HALF - 1]) {
    Object.assign(at(-SQUARE_HALF - 1, z), { kind: 'arcade', floors: 3, name: 'Arcade' });
  }

  // café: south side of the square, next to the Old lane
  Object.assign(at(STREETS.s.half + 1, SQUARE_HALF + 1), { kind: 'shell', floors: 2, name: 'Café', interior: 'cafe' });
  // shops and houses you can fly into
  Object.assign(at(STREETS.n.half + 1, -SQUARE_HALF - 21), { kind: 'shell', floors: 2, name: 'Market shop', interior: 'shop' });
  Object.assign(at(SQUARE_HALF + 20, STREETS.e.half + 1), { kind: 'shell', floors: 2, name: 'Main road shop', interior: 'shop' });
  Object.assign(at(-STREETS.s.half - 1, SQUARE_HALF + 30), { kind: 'shell', floors: 2, name: 'Lane house', interior: 'house' });
  Object.assign(at(-SQUARE_HALF - 20, -STREETS.w.half - 1), { kind: 'shell', floors: 2, name: 'Harbour house', interior: 'house' });

  // parking garage behind the Main road houses (south side), replacing the back blocks there,
  // with a driveway from the road where one house is left out
  const garage = { x0: 54.5, x1: 85, z0: 23, z1: 53.5 };
  const driveway = { x0: 64, x1: 68, z0: STREETS.e.half, z1: garage.z0 };
  for (const area of [garage, driveway]) {
    for (let i = buildings.length - 1; i >= 0; i--) {
      const b = buildings[i];
      if (b.name === '' && b.x0 < area.x1 && area.x0 < b.x1 && b.z0 < area.z1 && area.z0 < b.z1) buildings.splice(i, 1);
    }
  }
  buildings.push({
    id: 'garage',
    name: 'Parking garage',
    kind: 'garage',
    ...garage,
    floors: 3,
    floorHeight: 3,
    colour: SPECIAL_COLOURS.garage,
    roof: SPECIAL_COLOURS.garage,
    front: 'n',
  });

  // bell tower: stands in the square's north-east corner
  const t = SQUARE_HALF;
  buildings.push({
    id: 'tower',
    name: 'Bell tower',
    kind: 'tower',
    x0: t - 8,
    x1: t,
    z0: -t,
    z1: -t + 8,
    floors: 1,
    floorHeight: 30,
    colour: SPECIAL_COLOURS.tower,
    roof: ROOF_TERRACOTTA,
    front: 's',
  });

  const paving: Paving[] = [
    { kind: 'square', x0: -SQUARE_HALF, z0: -SQUARE_HALF, x1: SQUARE_HALF, z1: SQUARE_HALF },
    { kind: STREETS.n.kind, x0: -STREETS.n.half, x1: STREETS.n.half, z0: -VILLAGE_HALF, z1: -SQUARE_HALF },
    { kind: STREETS.s.kind, x0: -STREETS.s.half, x1: STREETS.s.half, z0: SQUARE_HALF, z1: VILLAGE_HALF },
    { kind: STREETS.w.kind, x0: -VILLAGE_HALF, x1: -SQUARE_HALF, z0: -STREETS.w.half, z1: STREETS.w.half },
    // the main road (it carries on as the Mountain road, see roads.ts)
    { kind: STREETS.e.kind, x0: SQUARE_HALF, x1: VILLAGE_HALF, z0: -STREETS.e.half, z1: STREETS.e.half },
    // driveway from the Main road to the parking garage
    { kind: 'alley', x0: 64, x1: 68, z0: STREETS.e.half, z1: 23 },
  ];

  const stone = SPECIAL_COLOURS.fountain;
  const props: Prop[] = [
    // fountain in the middle of the square
    { x0: -3.5, y0: 0, z0: -3.5, x1: 3.5, y1: 0.7, z1: 3.5, colour: stone },
    { x0: -0.6, y0: 0.7, z0: -0.6, x1: 0.6, y1: 2.6, z1: 0.6, colour: stone },
    { x0: -1.4, y0: 2.6, z0: -1.4, x1: 1.4, y1: 2.9, z1: 1.4, colour: stone },
    // a covered bridge over the Old lane, joining the houses on both sides
    { x0: -STREETS.s.half - 0.5, y0: 3.8, z0: 60, x1: STREETS.s.half + 0.5, y1: 6.2, z1: 64, colour: SPECIAL_COLOURS.bridge },
  ];

  return {
    buildings,
    paving,
    props,
    // south side of the square, facing north: the church and the bell tower ahead
    spawn: { x: 0, y: 0, z: 14, yaw: 0 },
  };
}
