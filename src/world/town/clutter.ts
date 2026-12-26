import { cylinder } from './houses';
import { type AABB, box } from '../collision';
import type { Terrain } from '../terrain';
import { type Built, type Wire, addBox, addPoly, lathe, emptyBuilt } from './built';
import type { TownPiece } from './buildingGen';
import { CAR_KINDS, CAR_PAINT, type CarKind, addCar, carSize } from './cars';
import { FURNITURE, type FurnitureKind } from './furniture';
import { type BuildingSpec, type Footprint, type TownLayout, createVillage, footprintOf } from './layout';
import { type Place, placePoint, yawFacing } from './place';
import type { Road } from './roads';
import { SQUARE_HALF } from './roads';
import { Buildings, TREE_SHAPES, type Tree, random, trunkOf } from './trees';

/**
 * The village's mess (step 9d), as plain data in pieces like the buildings:
 *  - parked cars along the roads and streets (built in code, see cars.ts),
 *    and now and then a car under a cover (a 3D model)
 *  - concrete power poles along the roads, with sagging wires from pole to
 *    pole and down to the houses
 *  - green dumpsters with rubbish bags round them, and bins
 *  - junk by the houses: gas bottles, barrels, old tyres, cement bags
 *  - rubble at the road edges
 *  - a café terrace and benches on the square
 *  - market stalls along Market street (step 10)
 *  - strings of light bulbs over the café terrace and the square (step 10;
 *    switched off: it is day)
 * Roof dishes and washing lines are on the roofs (houses.ts).
 *
 * Wires and washing are soft, like leaves: flying into them slows and
 * shakes the quad, and only a fast hit is a crash. Everything else is solid.
 * Nothing stands on the roads' paving (but the parked cars, at the edge),
 * in a building, in a tree trunk, by an enterable building's doors or near
 * the start.
 */

export const CLUTTER_COLOURS = {
  pole: 0x9c9891,
  arm: 0x4b4b49,
  transformer: 0x737a70,
  wire: 0x1a1a1a,
  dumpster: 0x3e5a3b,
  dumpsterLid: 0x334b31,
  rubble: [0xa9a49a, 0xc6b597, 0xa4694d, 0x7a766f] as const,
  /** String lights' bulbs (switched off). */
  bulb: 0xf2ead0,
  /** Stand-in boxes for 3D models, until they have loaded. */
  standIn: 0x8a8580,
};

/** How tall a power pole is, and where its wires hang. */
export const POLE = { h: 7.8, wireY: 7.45, topY: 7.68, dropY: 6.9, arm: 0.65 };
/** Lowest a wire hangs over a road (a lorry fits under), and anywhere else, metres. */
export const WIRE_CLEAR = { road: 4.5, ground: 2.5 };
/** How far round a wire it is soft, metres (the wire plus the quad's size). */
export const WIRE_RADIUS = 0.22;
/** How far past the shoulder's outer edge a parked car's side stands, metres. */
export const PARK_OUT = 0.25;

/** Something placed, for the tests: what it is, where, and how much room it takes. */
export interface Spot {
  what: 'car' | 'coveredCar' | 'pole' | 'dumpster' | 'bins' | 'junk' | 'rubble' | 'terrace' | 'bench' | 'stall' | 'lightPost';
  x: number;
  z: number;
  r: number;
}

export interface Clutter {
  pieces: TownPiece[];
  spots: Spot[];
  /** Every wire, in the world (the power lines; the washing lines are in their houses' pieces). */
  wires: Wire[];
}

/** Buildings you can fly into: keep their doors clear. */
const ENTERABLE = new Set<BuildingSpec['kind']>(['shell', 'tower', 'garage', 'arcade']);

let cached: Clutter | null = null;

/** The village's clutter (worked out once: the same every time). */
export function createClutter(): Clutter {
  if (!cached) {
    const { layout, land, trees } = createVillage();
    cached = placeClutter(layout, land, trees);
  }
  return cached;
}

export function placeClutter(layout: TownLayout, land: Terrain, trees: Tree[]): Clutter {
  const rand = random(977);
  const between = (lo: number, hi: number): number => lo + rand() * (hi - lo);
  const prints = layout.buildings.map((b) => footprintOf(b));
  const buildings = new Buildings(prints);
  const enterable = new Buildings(layout.buildings.filter((b) => ENTERABLE.has(b.kind)).map((b) => footprintOf(b)));
  const spots: Spot[] = [];
  const pieces: TownPiece[] = [];
  const S = SQUARE_HALF;
  const spawn = layout.spawn;

  // tree trunks and low leaves, in a grid
  const treeCells = new Map<string, { x: number; z: number; trunk: number; reach: number; low: boolean; top: number }[]>();
  for (const t of trees) {
    if (Math.hypot(t.x, t.z) > 500) continue;
    const shape = TREE_SHAPES[t.kind];
    const trunk = trunkOf(t);
    const k = `${Math.floor(t.x / 10)},${Math.floor(t.z / 10)}`;
    let list = treeCells.get(k);
    if (!list) treeCells.set(k, (list = []));
    list.push({
      x: t.x,
      z: t.z,
      trunk: shape.trunkR * t.scale,
      reach: shape.rx * t.scale,
      low: (shape.cy - shape.ry) * t.scale < 2.2,
      top: trunk ? trunk.max.y : t.y,
    });
  }
  const nearTrees = (x: number, z: number) => {
    const out = [];
    const i0 = Math.floor(x / 10);
    const j0 = Math.floor(z / 10);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) out.push(...(treeCells.get(`${i},${j}`) ?? []));
    return out;
  };

  /**
   * Is a round place of radius r at (x, z) free (of buildings, trees, the
   * start, enterable buildings' doors and what is already placed)? With
   * `offRoad`, its middle must be at least that far off the roads' shoulders
   * (and it keeps out from under low leaves).
   */
  const free = (x: number, z: number, r: number, opts: { square?: boolean; offRoad?: number; byDoors?: boolean } = {}): boolean => {
    if (!opts.square && Math.abs(x) < S + r + 0.5 && Math.abs(z) < S + r + 0.5) return false;
    if (Math.hypot(x - spawn.x, z - spawn.z) < r + 8) return false;
    if (buildings.gap(x, z) < r + 0.3) return false;
    if (!opts.byDoors && enterable.gap(x, z) < r + 4.5) return false;
    if (opts.offRoad !== undefined && land.roadGap(x, z) < opts.offRoad) return false;
    for (const t of nearTrees(x, z)) {
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < t.trunk + r + 0.4) return false;
      if (opts.offRoad !== undefined && t.low && d < t.reach + r * 0.5) return false;
    }
    for (const s of spots) if (Math.hypot(s.x - x, s.z - z) < s.r + r + 0.3) return false;
    return true;
  };

  /** A new piece standing at (x, z) on the ground, its own +z turned to face (dx, dz). */
  const piece = (x: number, z: number, dx: number, dz: number, y = land.surface(x, z)): { built: Built; place: Place } => {
    const built = emptyBuilt();
    const place = { x, z, y, yaw: yawFacing(dx, dz) };
    pieces.push({ built, place, spec: null });
    return { built, place };
  };

  /** A 3D model in a piece, filling a box (in the piece's frame) at (x, y0, z) turned by quarter turns; solid. */
  const model = (out: Built, kind: FurnitureKind, x: number, y0: number, z: number, quarter = 0): AABB => {
    const [w, h, d] = FURNITURE[kind].size;
    const [sx, sz] = quarter % 2 ? [d, w] : [w, d];
    const b = box(x - sx / 2, y0, z - sz / 2, x + sx / 2, y0 + h, z + sz / 2);
    out.parts.push({ b, colour: CLUTTER_COLOURS.standIn, solid: true, drawn: true, furniture: true });
    out.models.push({ kind, box: b, yaw: (quarter * Math.PI) / 2 });
    return b;
  };

  /** Is the ground under a rectangle (in a would-be piece frame) even, within `step` metres? */
  const level = (x: number, z: number, dx: number, dz: number, hw: number, hd: number, step: number): boolean => {
    const len = Math.hypot(dx, dz);
    const fx = dx / len;
    const fz = dz / len;
    const hs: number[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      // across is (fz, -fx) (the piece's own +x), along is (fx, fz)
      hs.push(land.surface(x + fz * hw * a + fx * hd * b, z - fx * hw * a + fz * hd * b));
    }
    return Math.max(...hs) - Math.min(...hs) < step;
  };

  /** Distance from (x, z) to a road's centre line (Infinity if far). */
  const roadBoxes = layout.roads.map((r) => {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const p of r.points) {
      x0 = Math.min(x0, p.x);
      z0 = Math.min(z0, p.z);
      x1 = Math.max(x1, p.x);
      z1 = Math.max(z1, p.z);
    }
    return { x0: x0 - 12, z0: z0 - 12, x1: x1 + 12, z1: z1 + 12 };
  });
  const centreDist = (ri: number, x: number, z: number): number => {
    const bb = roadBoxes[ri];
    if (x < bb.x0 || x > bb.x1 || z < bb.z0 || z > bb.z1) return Infinity;
    const pts = layout.roads[ri].points;
    let best = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ax = b.x - a.x;
      const az = b.z - a.z;
      const l2 = ax * ax + az * az;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * ax + (z - a.z) * az) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - a.x - ax * t, z - a.z - az * t));
    }
    return best;
  };
  /** Is (x, z) clear of the paving and shoulders of every road but road ri? */
  const offOtherRoads = (ri: number, x: number, z: number): boolean =>
    layout.roads.every((r, j) => j === ri || centreDist(j, x, z) > r.halfWidth + r.shoulder + 0.6);

  /** Walk along a road, calling `at` every `step()` metres with the point and the road's direction there. */
  const walk = (road: Road, step: () => number, at: (x: number, z: number, dx: number, dz: number) => void): void => {
    const pts = road.points;
    let s = step() * rand();
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (; s < len; s += step()) at(a.x + ((b.x - a.x) * s) / len, a.z + ((b.z - a.z) * s) / len, (b.x - a.x) / len, (b.z - a.z) / len);
      s -= len;
    }
  };

  // ------------------------------------------------------------- parked cars
  layout.roads.forEach((road, ri) => {
    if (road.halfWidth < 2) return; // not on the narrow lanes
    walk(road, () => between(9, 34), (x, z, dx, dz) => {
      if (Math.hypot(x, z) > 300 || buildings.gap(x, z) > 22) return; // only where people live
      const kind: CarKind | 'covered' = rand() < 0.1 ? 'covered' : CAR_KINDS[Math.floor(rand() * rand() * 4)];
      const [L, W] = kind === 'covered' ? [FURNITURE.coveredCar.size[2], FURNITURE.coveredCar.size[0]] : carSize(kind);
      const side = rand() < 0.5 ? 1 : -1;
      // on the gravel shoulder, a little past it: out of the way of the traffic
      const off = road.halfWidth + road.shoulder - W / 2 + PARK_OUT;
      const cx = x - dz * off * side;
      const cz = z + dx * off * side;
      const r = L / 2 + 0.2;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1]].map(([a, b]) => [cx + dx * (L / 2) * a - dz * (W / 2) * b * side, cz + dz * (L / 2) * a + dx * (W / 2) * b * side]);
      if (!corners.every(([px, pz]) => buildings.gap(px, pz) > 0.5 && offOtherRoads(ri, px, pz))) return;
      // room along the road: a circle round the car, without the off-road rules
      if (!free(cx, cz, r)) return;
      const front = rand() < 0.5 ? 1 : -1;
      const hf = land.surface(cx + dx * L * 0.35, cz + dz * L * 0.35);
      const hb = land.surface(cx - dx * L * 0.35, cz - dz * L * 0.35);
      if (Math.abs(hf - hb) > 0.32) return; // not on the steep bits
      const { built } = piece(cx, cz, dx * front, dz * front, Math.min(hf, hb) + 0.02);
      if (kind === 'covered') model(built, 'coveredCar', 0, 0, 0);
      else {
        const paint = CAR_PAINT[Math.floor(rand() * CAR_PAINT.length)];
        addCar(built, kind, paint, 0, 0, 0);
        // A car awaiting repairs outside the workshop. Keep its original
        // body and cabin colliders, even when the cover has loaded.
        if (cx > 4 && cx < 8 && cz < -46 && cz > -54) {
          built.cars = [];
          for (const part of built.parts) part.drawn = part.furniture = true;
          built.models.push({ kind: 'coveredCar', yaw: 0, box: box(-W/2,0,-L/2,W/2,carSize(kind)[2],L/2) });
        }
      }
      spots.push({ what: kind === 'covered' ? 'coveredCar' : 'car', x: cx, z: cz, r });
    });
  });

  // ------------------------------------------- power poles, wires and drops to the houses
  const wires: Wire[] = [];
  const houses = layout.buildings
    .map((b, i) => ({ b, f: prints[i] }))
    .filter(({ b }) => b.kind === 'block' || (b.kind === 'shell' && b.interior !== 'church'));
  /** Does a wire through these points stay clear of the ground, roads, buildings and trunks (but near its ends)? */
  const wireClear = (pts: number[][], skipEnd: number): boolean => {
    for (let i = 0; i + 1 < pts.length; i++) {
      for (const t of i + 2 < pts.length ? [0, 0.5] : [0, 0.5, 1]) {
        const p = pts[i].map((v, k) => v + (pts[i + 1][k] - v) * t);
        const fromEnd = Math.min(Math.hypot(p[0] - pts[0][0], p[2] - pts[0][2]), Math.hypot(p[0] - pts[pts.length - 1][0], p[2] - pts[pts.length - 1][2]));
        const ground = land.surface(p[0], p[2]);
        if (p[1] - ground < (land.roadGap(p[0], p[2]) < 0.5 ? WIRE_CLEAR.road : WIRE_CLEAR.ground)) return false;
        if (fromEnd > skipEnd && buildings.gap(p[0], p[2]) < 0.8) return false;
        if (fromEnd > 0.5) for (const tr of nearTrees(p[0], p[2])) if (tr.top > p[1] - 0.3 && Math.hypot(tr.x - p[0], tr.z - p[2]) < tr.trunk + 0.35) return false;
      }
    }
    return true;
  };
  /** A sagging wire from a to b, as points about every 2.5 m. */
  const sagging = (a: number[], b: number[], sag: number): number[][] => {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 2.5));
    return Array.from({ length: n + 1 }, (_, k) => {
      const t = k / n;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    });
  };
  layout.roads.forEach((road, ri) => {
    let side = rand() < 0.5 ? 1 : -1;
    let last: Place | null = null;
    let lastS = 0;
    let s = 0;
    let count = 0;
    walk(road, () => 1, (x, z, dx, dz) => {
      s += 1;
      if (Math.hypot(x, z) > 340) {
        last = null;
        return;
      }
      if (last && s - lastS < 26) return;
      if (rand() < 0.03) side = -side; // the line crosses over now and then
      const off = road.halfWidth + road.shoulder + 0.55;
      const px = x - dz * off * side;
      const pz = z + dx * off * side;
      if (!offOtherRoads(ri, px, pz) || !free(px, pz, 0.4, { offRoad: 0.3 })) return;
      const { built, place } = piece(px, pz, dx, dz);
      const C = CLUTTER_COLOURS;
      cylinder(built, 0, -0.3, 0, 0.13, POLE.h + 0.3, C.pole, 10);
      addBox(built, box(-0.08, POLE.h - 0.03, -0.08, 0.08, POLE.h + 0.05, 0.08), C.pole);
      addBox(built, box(-POLE.arm - 0.1, POLE.wireY - 0.16, -0.05, POLE.arm + 0.1, POLE.wireY - 0.05, 0.05), C.arm);
      for (const ax of [-POLE.arm, POLE.arm]) addBox(built, box(ax - 0.035, POLE.wireY - 0.05, -0.035, ax + 0.035, POLE.wireY + 0.02, 0.035), C.arm, false);
      if (count++ % 5 === 2) addBox(built, box(-0.35, 5.1, 0.14, 0.35, 6.0, 0.62), C.transformer);
      spots.push({ what: 'pole', x: px, z: pz, r: 0.4 });
      // wires to the pole before
      if (last && s - lastS < 48) {
        const prev: Place = last;
        const attach = (p: Place, ax: number, ay: number): number[] => placePoint(p, ax, ay, 0);
        const span = Math.hypot(px - prev.x, pz - prev.z);
        for (const [ax, ay] of [[-POLE.arm, POLE.wireY], [POLE.arm, POLE.wireY], [0, POLE.topY]]) {
          // the poles may face a little differently: join each to the matching end of the other's arm
          const a = attach(prev, ax, ay);
          const b = attach(place, ax, ay);
          const pts = sagging(a, b, span * 0.022);
          if (wireClear(pts, 0)) wires.push({ points: pts, radius: WIRE_RADIUS });
        }
      }
      // drops to one or two houses near the pole
      const near = houses
        .map((h) => ({ h, d: Math.hypot(h.f.x - px, h.f.z - pz) }))
        .filter((h) => h.d < 24)
        .sort((a, b) => a.d - b.d)
        .slice(0, 3);
      let drops = 0;
      for (const { h } of near) {
        if (drops >= 2) break;
        const top = (h.b.place?.y ?? 0) + h.b.floors * h.b.floorHeight - 0.6;
        const end = wallPoint(h.f, px, pz, 0.06);
        if (!end) continue;
        const from = placePoint(place, 0, POLE.dropY, 0);
        const pts = sagging(from, [end[0], top, end[1]], 0.35);
        if (Math.hypot(end[0] - px, end[1] - pz) < 3 || !wireClear(pts, 1.2)) continue;
        wires.push({ points: pts, radius: WIRE_RADIUS });
        drops++;
      }
      last = place;
      lastS = s;
    });
  });
  const wireBuilt = emptyBuilt();
  wireBuilt.wires.push(...wires);
  pieces.push({ built: wireBuilt, place: null, spec: null });

  // -------------------------------------------------- dumpsters and bins by the roads
  layout.roads.forEach((road, ri) => {
    walk(road, () => between(35, 75), (x, z, dx, dz) => {
      if (Math.hypot(x, z) > 300 || buildings.gap(x, z) > 18) return;
      const side = rand() < 0.5 ? 1 : -1;
      const bins = rand() < 0.35;
      const depth = bins ? 0.55 : 1.0;
      // on the gravel shoulder (where the ground is level), at the paving's edge on narrow streets
      const off = road.halfWidth + Math.max(road.shoulder - depth / 2 - 0.05, depth / 2 - 0.2);
      const cx = x - dz * off * side;
      const cz = z + dx * off * side;
      // the piece faces the road: its own +z points at the road, +x along it
      const fx = dz * side;
      const fz = -dx * side;
      if (!offOtherRoads(ri, cx, cz) || !free(cx, cz, 1.5) || !level(cx, cz, fx, fz, 1.5, depth / 2, 0.5)) return;
      const { built } = piece(cx, cz, fx, fz);
      if (bins) {
        model(built, 'bins', 0, 0, 0);
        if (rand() < 0.6) model(built, 'trashbag', 1.25, 0, 0.1, Math.floor(rand() * 4));
        spots.push({ what: 'bins', x: cx, z: cz, r: 1.3 });
        return;
      }
      dumpster(built);
      const bags = Math.floor(rand() * 4);
      for (let i = 0; i < bags; i++) model(built, 'trashbag', (i % 2 ? 1 : -1) * (1.15 + 0.5 * Math.floor(i / 2)), 0, between(-0.25, 0.3), Math.floor(rand() * 4));
      spots.push({ what: 'dumpster', x: cx, z: cz, r: 1.5 });
    });
  });

  // ---------------------------------------------------------- junk by the houses
  const junk: { kind: FurnitureKind; n: [number, number]; gap: number; stack?: boolean }[] = [
    { kind: 'propane', n: [2, 4], gap: 0.05 },
    { kind: 'barrel', n: [1, 3], gap: 0.08 },
    { kind: 'tyre', n: [2, 4], gap: 0.02 },
    { kind: 'cementBag', n: [2, 5], gap: 0, stack: true },
    { kind: 'jerrycan', n: [2, 3], gap: 0.06 },
    { kind: 'compost', n: [1, 1], gap: 0 },
    { kind: 'bins', n: [1, 1], gap: 0 },
  ];
  for (const { b, f } of houses) {
    if (b.kind !== 'block' || Math.hypot(f.x, f.z) > 320 || rand() > 0.5) continue;
    // a side of the house with room in front of it, off the road
    const sides = [[0, 1], [0, -1], [1, 0], [-1, 0]].sort(() => rand() - 0.5);
    for (const [sx, sz] of sides) {
      const half = sx ? f.hd : f.hw; // half the length of that wall
      if (half < 1.6) continue;
      const along = between(-half + 1.2, half - 1.2);
      // in the house's own frame: the wall's foot, and the way out
      const lx = sx ? sx * (f.hw + 0.05) : along;
      const lz = sz ? sz * (f.hd + 0.05) : along;
      const wx = f.x + lx * f.cos + lz * f.sin;
      const wz = f.z - lx * f.sin + lz * f.cos;
      const ox = sx * f.cos + sz * f.sin;
      const oz = -sx * f.sin + sz * f.cos;
      const group = junk[Math.floor(rand() * junk.length)];
      const [w, , d] = FURNITURE[group.kind].size;
      const n = group.n[0] + Math.floor(rand() * (group.n[1] - group.n[0] + 1));
      const width = group.stack ? w : n * w + (n - 1) * group.gap;
      const cx = wx + ox * (d / 2 + 0.02);
      const cz = wz + oz * (d / 2 + 0.02);
      // room in front of the wall (another house would be closer than the own wall)
      if (buildings.gap(wx + ox * 2, wz + oz * 2) < 1.6) continue;
      if (!freeBesideWall(cx, cz, Math.max(width / 2, 0.4))) continue;
      if (land.roadGap(cx, cz) < width / 2 + 0.2 || !level(cx, cz, ox, oz, width / 2, d / 2, 0.15)) continue;
      const { built } = piece(cx, cz, ox, oz);
      for (let i = 0; i < n; i++) {
        if (group.stack) model(built, group.kind, 0, i * FURNITURE[group.kind].size[1], 0, rand() < 0.5 ? 0 : 2);
        else model(built, group.kind, -width / 2 + w / 2 + i * (w + group.gap), 0, 0);
      }
      spots.push({ what: 'junk', x: cx, z: cz, r: Math.max(width / 2, 0.4) });
      break;
    }
  }
  /** Like `free`, beside a house's wall (which is nearer than `free` allows). */
  function freeBesideWall(x: number, z: number, r: number): boolean {
    if (Math.abs(x) < S + r + 0.5 && Math.abs(z) < S + r + 0.5) return false;
    if (Math.hypot(x - spawn.x, z - spawn.z) < r + 8 || enterable.gap(x, z) < r + 4.5) return false;
    for (const t of nearTrees(x, z)) if (Math.hypot(t.x - x, t.z - z) < t.trunk + r + 0.4 || (t.low && Math.hypot(t.x - x, t.z - z) < t.reach + r * 0.5)) return false;
    for (const s of spots) if (Math.hypot(s.x - x, s.z - z) < s.r + r + 0.3) return false;
    return true;
  }

  // ------------------------------------------------------------- rubble at the road edges
  layout.roads.forEach((road, ri) => {
    walk(road, () => between(25, 70), (x, z, dx, dz) => {
      if (Math.hypot(x, z) > 420) return;
      const side = rand() < 0.5 ? 1 : -1;
      const off = road.halfWidth + road.shoulder + between(0.3, 1.0);
      const cx = x - dz * off * side;
      const cz = z + dx * off * side;
      if (!offOtherRoads(ri, cx, cz) || !free(cx, cz, 0.9, { offRoad: 0.2 })) return;
      const { built } = piece(cx, cz, rand() - 0.5, rand() - 0.5);
      rubble(built, rand);
      spots.push({ what: 'rubble', x: cx, z: cz, r: 0.9 });
    });
  });

  // -------------------------------------------------------- the café terrace and benches
  const cafe = layout.buildings.find((b) => b.interior === 'cafe');
  if (cafe?.place) {
    const f = footprintOf(cafe);
    // out from the café's front, into the square
    const fx = Math.sin(cafe.place.yaw);
    const fz = Math.cos(cafe.place.yaw);
    for (const out of [3.4, 6.8]) {
      for (const across of [-3.6, 0, 3.6]) {
        const x = f.x + fx * (f.hd + out) + fz * across;
        const z = f.z + fz * (f.hd + out) - fx * across;
        if (Math.hypot(x - spawn.x, z - spawn.z) < 8.5) continue;
        const { built } = piece(x, z, fx, fz, 0.03);
        model(built, 'cafeTable', 0, 0, 0);
        model(built, 'plasticChair', -0.85, 0, 0, 1); // facing the table
        model(built, 'plasticChair', 0.85, 0, 0, 3);
        if (rand() < 0.5) model(built, 'plasticChair', 0, 0, 0.85, 2);
        spots.push({ what: 'terrace', x, z, r: 1.3 });
      }
    }
  }
  for (const [x, z, dx, dz] of [[-9, -20.6, 0, 1], [9, -20.6, 0, 1], [-20.6, 6, 1, 0], [-20.6, -6, 1, 0], [-12, 20.6, 0, -1]]) {
    if (!free(x, z, 0.7, { square: true, byDoors: true })) continue;
    const { built } = piece(x, z, dx, dz, 0.03);
    model(built, 'bench', 0, 0, 0);
    spots.push({ what: 'bench', x, z, r: 0.7 });
  }

  // ------------------------------------------------- market stalls up Market street
  const market = layout.roads.findIndex((r) => r.name === 'Market street');
  if (market >= 0) {
    const road = layout.roads[market];
    const pts = road.points;
    for (const side of [1, -1]) {
      let s = 0;
      let next = STALL.from + rand() * 2;
      for (let i = 1; i < pts.length && s < STALL.to; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        s += len;
        if (s < next) continue;
        next = s + 1;
        const dx = (b.x - a.x) / len;
        const dz = (b.z - a.z) / len;
        // on the street's edge (its back at the gravel's outer edge), its front to the street
        const off = road.halfWidth + road.shoulder - STALL.d / 2;
        const x = b.x - dz * off * side;
        const z = b.z + dx * off * side;
        const fx = dz * side;
        const fz = -dx * side;
        if (!free(x, z, STALL.r) || !offOtherRoads(market, x, z) || !level(x, z, fx, fz, STALL.w / 2, STALL.d / 2, 0.5)) continue;
        if (buildings.gap(x, z) < STALL.r + 0.3) continue;
        // on a slope: level with its middle, the posts and the table's cloth reaching down to the ground
        const { built } = piece(x, z, fx, fz);
        stall(built, rand, random(1 + Math.round(Math.abs(z) * 100)));
        spots.push({ what: 'stall', x, z, r: STALL.r });
        next = s + between(3.5, 4.4);
      }
    }
  }

  // ------------------------------------------- string lights: over the café terrace and the square
  const lights = emptyBuilt();
  const C = CLUTTER_COLOURS;
  /** A light post (if there is room), returning where its string is tied. */
  const lightPost = (x: number, z: number, h: number): number[] | null => {
    if (!free(x, z, 0.35, { square: true, byDoors: true })) return null;
    const y = land.surface(x, z);
    const { built } = piece(x, z, 0, 1, y);
    addBox(built, box(-0.05, -0.2, -0.05, 0.05, h, 0.05), C.arm);
    addBox(built, box(-0.08, -0.2, -0.08, 0.08, 0.25, 0.08), C.arm);
    spots.push({ what: 'lightPost', x, z, r: 0.35 });
    return [x, y + h - 0.08, z];
  };
  /** A string of bulbs from a to b, sagging; soft like the other wires. */
  const string = (a: number[] | null, b: number[] | null, sag: number): void => {
    if (!a || !b) return;
    const pts = sagging(a, b, sag);
    const w = { points: pts, radius: WIRE_RADIUS };
    wires.push(w);
    lights.wires.push(w);
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / LIGHT_SPACING));
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
      const z = a[2] + (b[2] - a[2]) * t;
      lathe(lights, x, z, [[0, y - 0.15], [0.037, y - 0.1], [0.012, y]], C.bulb, 6);
    }
  };
  if (cafe?.place) {
    // zig-zag from the café's front (above its door) out to three posts and back
    const f = footprintOf(cafe);
    const fx = Math.sin(cafe.place.yaw);
    const fz = Math.cos(cafe.place.yaw);
    const at = (out: number, across: number): [number, number] => [f.x + fx * (f.hd + out) + fz * across, f.z + fz * (f.hd + out) - fx * across];
    const wall = (across: number): number[] => {
      const [x, z] = at(0.05, across);
      return [x, cafe.place!.y + 4.4, z];
    };
    const posts = [-5, 0, 4].map((across) => {
      const [x, z] = at(9.5, across);
      return Math.hypot(x - spawn.x, z - spawn.z) < 8.2 ? null : lightPost(x, z, 4.1);
    });
    const anchors = [-5.5, -2, 2, 5.5].map(wall);
    for (let k = 0; k < 3; k++) {
      string(anchors[k], posts[k], 0.3);
      string(posts[k], anchors[k + 1], 0.3);
    }
  }
  {
    // the square's north half, between the fountain and the church: two rows and a criss-cross
    const xs = [-17, -2.5, 12];
    const rows = [-18, -12].map((z) => xs.map((x) => lightPost(x, z, 4.6)));
    for (const row of rows) for (let k = 0; k < 2; k++) string(row[k], row[k + 1], 0.45);
    for (let k = 0; k < 2; k++) {
      string(rows[0][k], rows[1][k + 1], 0.5);
      string(rows[1][k], rows[0][k + 1], 0.5);
    }
  }
  pieces.push({ built: lights, place: null, spec: null });

  return { pieces, spots, wires };
}

/** A market stall's size (across, deep), the circle it needs, and where along Market street they stand. */
export const STALL = { w: 2.6, d: 1.5, r: 1.5, from: 8, to: 90 };
/** Bulbs on the string lights: one every this many metres. */
export const LIGHT_SPACING = 0.8;

/** Colours of the market: wood, table cloths, striped awnings, crates and what is in them. */
export const STALL_COLOURS = {
  wood: 0x6e5a45,
  cloth: [0xb9ae98, 0x7f8870, 0xa08a6c] as const,
  stripes: [[0x894439, 0xb69d82], [0x405950, 0xaca992], [0x455967, 0x949589], [0x98714a, 0xc6b796]] as const,
  crate: 0x97805c,
  /** Slats of older, greyer crates. */
  old: 0x8d7a5e,
  card: 0xd9d3c2,
  /** Oranges, tomatoes, courgettes, lemons, aubergines, dates. */
  fruit: [0xc9742a, 0xa5321f, 0x66782f, 0xceb045, 0x43293f, 0x7c4228] as const,
};

/** How the crates on a stall stand: their middles across, half their width, and how much they lean to the street. */
export const CRATE = { x: [-0.88, -0.29, 0.3, 0.89], half: 0.265, z0: -0.1, z1: 0.56, low: 0.86, lean: 0.3, deep: 0.13 } as const;

/**
 * A piece of cloth: `at(u, v)` is where the point u across and v along it
 * hangs (both 0 to 1), drawn smooth in nu by nv pieces, seen from both sides.
 */
function drape(out: Built, nu: number, nv: number, at: (u: number, v: number) => number[], colour: (i: number) => number, wide: number, long: number): void {
  const normal = (u: number, v: number): number[] => {
    const e = 0.01;
    const [a, b, c, d] = [at(u + e, v), at(u - e, v), at(u, v + e), at(u, v - e)];
    const [p, q] = [a.map((x, k) => x - b[k]), c.map((x, k) => x - d[k])];
    const n = [q[1] * p[2] - q[2] * p[1], q[2] * p[0] - q[0] * p[2], q[0] * p[1] - q[1] * p[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    return n.map((x) => x / l);
  };
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const corners = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]].map(([a, b]) => [a / nu, b / nv]);
      const points = corners.map(([u, v]) => at(u, v));
      const normals = corners.map(([u, v]) => normal(u, v));
      const uvs = corners.map(([u, v]) => [u * wide, v * long] as [number, number]);
      const mid = normal((i + 0.5) / nu, (j + 0.5) / nv);
      addPoly(out, points, mid, colour(i), false, { normals, uvs });
      const turned = (n: number[]): number[] => n.map((x) => -x);
      addPoly(out, points.map((p, k) => p.map((x, q) => x - normals[k][q] * 0.012)).reverse(), turned(mid), colour(i), false, { normals: normals.map(turned).reverse(), uvs: [...uvs].reverse() });
    }
  }
}

/** A slatted wooden crate, open at the top, its floor leaning down to the street. */
function propFront(out: Built, x0: number, x1: number, y0: number, y1: number, z1: number, colour: number): void {
  addPoly(out, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], colour, true);
}

function crate(out: Built, x: number, colour: number, fruit: number, detail: () => number): void {
  const { half, z0, z1, low, lean, deep } = CRATE;
  const floor = (z: number): number => low + (z1 - z) * lean;
  const slat = (a: number[], b: number[], up: number, n: number[]): void => {
    for (const [lo, hi] of [[0.0, 0.42], [0.58, 1]]) {
      const [y0, y1] = [up * lo, up * hi];
      const face = [[a[0], a[1] + y0, a[2]], [b[0], b[1] + y0, b[2]], [b[0], b[1] + y1, b[2]], [a[0], a[1] + y1, a[2]]];
      addPoly(out, face, n, colour, true);
      const t = 0.012;
      const inner = face.map((p) => [p[0] - n[0] * t, p[1], p[2] - n[2] * t]);
      if (lo > 0) addPoly(out, [...inner].reverse(), n.map((v) => -v), colour, true); // (the fruit hides the lower one)
      addPoly(out, [face[3], face[2], inner[2], inner[3]], [0, 1, 0], colour, true); // its upper edge
    }
  };
  const [l, r] = [x - half, x + half];
  slat([l, floor(z1), z1], [r, floor(z1), z1], deep, [0, 0, 1]);
  slat([r, floor(z0), z0], [l, floor(z0), z0], deep, [0, 0, -1]);
  slat([r, floor(z1), z1], [r, floor(z0), z0], deep, [1, 0, 0]);
  slat([l, floor(z0), z0], [l, floor(z1), z1], deep, [-1, 0, 0]);
  // its floor, and the two blocks that hold up its low side
  addPoly(out, [[l, floor(z0), z0], [r, floor(z0), z0], [r, floor(z1), z1], [l, floor(z1), z1]], [0, -1, -lean], colour, true);
  for (const px of [l + 0.03, r - 0.08]) propFront(out, px, px + 0.05, 0.8, floor(z1) + 0.004, z1 - 0.03, STALL_COLOURS.old);
  // corner posts, on the side the street sees
  for (const px of [l, r]) {
    const [y0, y1, w] = [floor(z1) - 0.01, floor(z1) + deep + 0.012, px === l ? 0.028 : -0.028];
    addPoly(out, [[px, y0, z1 + 0.005], [px + w, y0, z1 + 0.005], [px + w, y1, z1 + 0.005], [px, y1, z1 + 0.005]], [0, 0, 1], colour, true);
    const o = px === l ? -1 : 1;
    addPoly(out, [[px + o * 0.005, y0, z1], [px + o * 0.005, y0, z1 - 0.03], [px + o * 0.005, y1, z1 - 0.03], [px + o * 0.005, y1, z1]], [o, 0, 0], colour, true);
  }
  // what is in it: a heap (drawn as single fruit close up, see Produce, which looks for this part)
  const heap = (u: number, v: number): number[] => {
    const z = z0 + 0.02 + (z1 - z0 - 0.04) * v;
    return [l + 0.02 + (2 * half - 0.04) * u, floor(z) + deep * 0.62 + 0.05 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v), z];
  };
  out.parts.push({ b: box(l + 0.02, low, z0 + 0.02, r - 0.02, low + 0.1, z1 - 0.02), colour: fruit, solid: false, drawn: false, detail: true });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const q = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]].map(([a, b]) => heap(a / 3, b / 3));
    addPoly(out, q, [(i - 1) * 0.3, 1, (j - 1) * 0.3 + lean], fruit, true);
  }
  // a price card on a stick in some
  if (detail() < 0.45) {
    const cx = x + (detail() - 0.5) * 0.25;
    const y = floor(z0) + deep + 0.05;
    const card = [[cx - 0.06, y, z0 + 0.05], [cx + 0.06, y, z0 + 0.05], [cx + 0.06, y + 0.09, z0 + 0.03], [cx - 0.06, y + 0.09, z0 + 0.03]];
    addPoly(out, card, [0, 0, 1], STALL_COLOURS.card, true);
    addPoly(out, [...card].reverse(), [0, 0, -1], STALL_COLOURS.card, true);
  }
}

/** A market stall in its own frame: front (+z) to the street, standing on y = 0. */
function stall(out: Built, rand: () => number, detail: () => number): void {
  const K = STALL_COLOURS;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const hw = STALL.w / 2;
  const hd = STALL.d / 2;
  // the table: boards on legs, solid down to the ground, with a cloth hung round it
  const cloth = pick(K.cloth);
  const [tx, back, front] = [hw - 0.13, -0.3, hd - 0.12];
  out.parts.push({ b: box(-tx - 0.02, -0.3, back, tx + 0.02, 0.82, front + 0.02), colour: cloth, solid: true, drawn: false });
  out.parts.push({ b: box(-tx + 0.02, 0.76, back + 0.02, tx - 0.02, 0.8, front - 0.02), colour: K.wood, solid: false, drawn: true });
  for (const x of [-tx + 0.1, tx - 0.1]) for (const z of [back + 0.08, front - 0.1]) {
    out.parts.push({ b: box(x - 0.03, -0.4, z - 0.03, x + 0.03, 0.76, z + 0.03), colour: K.wood, solid: false, drawn: true });
  }
  const waves = 7 + Math.floor(detail() * 5);
  const phase = detail() * 6;
  const hem = 0.02 + detail() * 0.16;
  // once round three sides: left, front, right
  const [side, wide] = [front - back, 2 * tx];
  const round = side * 2 + wide;
  const edge = (u: number): [number, number, number, number] => {
    const s = u * round;
    if (s < side) return [-tx, back + s, -1, 0];
    if (s < side + wide) return [-tx + (s - side), front, 0, 1];
    return [tx, front - (s - side - wide), 1, 0];
  };
  drape(out, 32, 1, (u, v) => {
    const [x, z, ox, oz] = edge(Math.min(0.9999, Math.max(0, u)));
    const fold = v * (0.022 + 0.026 * Math.sin(u * waves * 2 * Math.PI + phase + Math.sin(u * 23) * 0.8) + 0.008 * Math.sin(u * 61));
    return [x + ox * fold, 0.81 - v * (0.81 - hem - 0.03 * Math.sin(u * 17 + phase)), z + oz * fold];
  }, () => cloth, round, 0.8);
  addPoly(out, [[-tx, 0.812, back], [tx, 0.812, back], [tx, 0.812, front], [-tx, 0.812, front]], [0, 1, 0], cloth);
  // crates of fruit and vegetables, propped up at the back
  out.parts.push({ b: box(-tx + 0.05, 0.81, CRATE.z0 - 0.02, tx - 0.05, 0.98, CRATE.z0 + 0.08), colour: K.old, solid: false, drawn: true, detail: true });
  for (const x of CRATE.x) crate(out, x + (detail() - 0.5) * 0.03, detail() < 0.6 ? K.crate : K.old, pick(K.fruit), detail);
  // a stack of crates behind
  const stack = 1 + Math.floor(rand() * 3);
  for (let k = 0; k < stack; k++) {
    const b = box(hw - 0.75, k * 0.3 - (k ? 0 : 0.25), -hd + 0.05, hw - 0.2, k * 0.3 + 0.27, -hd + 0.45);
    const inset = box(b.min.x + 0.015, b.min.y, b.min.z + 0.015, b.max.x - 0.015, b.max.y - 0.03, b.max.z - 0.015);
    out.parts.push({ b, colour: K.crate, solid: true, drawn: false });
    out.parts.push({ b: inset, colour: K.old, solid: false, drawn: true });
    for (const y of [0.03, 0.12, 0.21]) {
      const y0 = k * 0.3 + y;
      out.parts.push({ b: box(b.min.x, y0, b.min.z, b.max.x, y0 + 0.06, b.max.z), colour: K.crate, solid: false, drawn: true, detail: true });
    }
  }
  // the awning on four posts (lower in front): cloth that sags between them, with a flap along the front
  const [a, b] = pick(K.stripes);
  const [backY, frontY, backZ, frontZ] = [2.47, 2.12, -hd - 0.05, hd + 0.4];
  // Separate RNG keeps the collision layout and traffic seed identical.
  const solidCanvas = detail() < 0.4;
  const dip = 0.05 + detail() * 0.08;
  const aw = hw + 0.1;
  const n = 10;
  const roof = (u: number, v: number): number[] => {
    const x = -aw + 2 * aw * u;
    const k = Math.min(1, Math.abs(x) / (hw - 0.05)); // 1 at the posts
    const along = Math.sin(Math.PI * Math.min(1, Math.max(0, v * 1.12)));
    const sag = dip * (1 - k * k) * (0.55 + 0.6 * along) + 0.03 * along + 0.008 * Math.sin(u * 40 + v * 5);
    return [x, backY + (frontY - backY) * v - sag, backZ + (frontZ - backZ) * v];
  };
  const stripe = (i: number): number => (solidCanvas || i % 2 ? b : a);
  drape(out, n, 4, roof, stripe, 2 * aw, 2.1);
  drape(out, n * 2, 1, (u, v) => {
    const [x, y, z] = roof(u, 1);
    const scallop = 0.13 + 0.055 * Math.abs(Math.sin(u * n * Math.PI));
    return [x, y - v * scallop, z + v * 0.012 * Math.sin(u * 30)];
  }, (i) => stripe(Math.floor(i / 2)), 2 * aw, 0.2);
  for (const x of [-hw + 0.05, hw - 0.05]) for (const z of [-hd + 0.05, hd - 0.05]) {
    const top = roof((x + aw) / (2 * aw), (z - backZ) / (frontZ - backZ))[1] - 0.05;
    addBox(out, box(x - 0.03, -0.4, z - 0.03, x + 0.03, top, z + 0.03), K.wood);
  }
  // rails under the cloth, front and back
  for (const z of [-hd + 0.05, hd - 0.05]) {
    const y = roof(0.04, (z - backZ) / (frontZ - backZ))[1] - 0.08;
    out.parts.push({ b: box(-hw + 0.05, y - dip - 0.05, z - 0.02, hw - 0.05, y - dip - 0.01, z + 0.02), colour: K.wood, solid: false, drawn: true });
  }
  // solid like a thin roof
  out.parts.push({ b: box(-aw, frontY - 0.05, backZ, aw, backY + 0.03, frontZ), colour: a, solid: true, drawn: false });
}

/** The point on a footprint's wall nearest (x, z), `out` metres outside it; null if (x, z) is inside. */
export function wallPoint(f: Footprint, x: number, z: number, out: number): [number, number] | null {
  const dx = x - f.x;
  const dz = z - f.z;
  const lx = dx * f.cos - dz * f.sin;
  const lz = dx * f.sin + dz * f.cos;
  const cx = Math.max(-f.hw, Math.min(f.hw, lx));
  const cz = Math.max(-f.hd, Math.min(f.hd, lz));
  const ex = lx - cx;
  const ez = lz - cz;
  const e = Math.hypot(ex, ez);
  if (e < 1e-6) return null;
  const px = cx + (ex / e) * out;
  const pz = cz + (ez / e) * out;
  return [f.x + px * f.cos + pz * f.sin, f.z - px * f.sin + pz * f.cos];
}

/** A big green rubbish skip, 1.7 m long, its lid sloping towards the road. */
function dumpster(out: Built): void {
  const C = CLUTTER_COLOURS;
  addBox(out, box(-0.85, 0.12, -0.5, 0.85, 1.05, 0.5), C.dumpster);
  // the lid, higher at the back
  addPoly(out, [[-0.88, 1.05, 0.53], [0.88, 1.05, 0.53], [0.88, 1.18, -0.53], [-0.88, 1.18, -0.53]], [0, 1, 0.1], C.dumpsterLid);
  addPoly(out, [[-0.88, 1.05, -0.53], [0.88, 1.05, -0.53], [0.88, 1.18, -0.53], [-0.88, 1.18, -0.53]], [0, 0, -1], C.dumpsterLid);
  out.parts.push({ b: box(-0.88, 1.05, -0.53, 0.88, 1.18, 0.53), colour: C.dumpsterLid, solid: true, drawn: false });
  // its wheels
  for (const x of [-0.7, 0.7]) for (const z of [-0.38, 0.38]) addBox(out, box(x - 0.06, 0, z - 0.06, x + 0.06, 0.12, z + 0.06), C.arm);
}

/** A low heap of broken blocks and stones. */
function rubble(out: Built, rand: () => number): void {
  const C = CLUTTER_COLOURS.rubble;
  const n = 5 + Math.floor(rand() * 6);
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * 0.65;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const w = 0.1 + rand() * 0.15;
    const h = 0.05 + rand() * 0.11 * (1 - d);
    const y = rand() < 0.3 ? rand() * 0.05 : 0;
    addBox(out, box(x - w / 2, y - 0.05, z - w * 0.4, x + w / 2, y + h, z + w * 0.4), C[Math.floor(rand() * C.length)]);
  }
}
