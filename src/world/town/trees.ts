import { type AABB, box } from '../collision';
import { Noise2D } from '../noise';
import { ROAD_LEVEL, type Terrain } from '../terrain';
import { type Footprint, type TownLayout, footprintOf } from './layout';
import { SQUARE_HALF } from './roads';

/**
 * The village's trees, as plain data (render/trees.ts draws them):
 *  - olive trees in groves on the terraces
 *  - tall, narrow cypresses along the roads and by the square
 *  - umbrella pines and oaks in clumps on the slopes further out
 *  - bushes and small trees in the gardens round the houses
 *
 * Each tree is a solid trunk (a box, like a wall) and a soft canopy: an
 * ellipsoid of leaves and branches that slows the quad down and shakes it
 * (see Drone and Foliage in collision.ts).
 */
export type TreeKind = 'olive' | 'cypress' | 'pine' | 'oak' | 'bush';

export const TREE_KINDS: readonly TreeKind[] = ['olive', 'cypress', 'pine', 'oak', 'bush'];

/** The size of each kind at scale 1, metres: its trunk, and its canopy's centre height and radii. */
export interface TreeShape {
  trunkH: number;
  trunkR: number;
  /** Height of the canopy's centre above the ground. */
  cy: number;
  /** The canopy's radius across and half its height. */
  rx: number;
  ry: number;
}

export const TREE_SHAPES: Record<TreeKind, TreeShape> = {
  olive: { trunkH: 1.5, trunkR: 0.2, cy: 2.7, rx: 2.5, ry: 1.6 },
  cypress: { trunkH: 1.2, trunkR: 0.16, cy: 5.6, rx: 1.0, ry: 5.0 },
  pine: { trunkH: 6.4, trunkR: 0.26, cy: 8.0, rx: 4.2, ry: 1.7 },
  oak: { trunkH: 2.4, trunkR: 0.26, cy: 4.8, rx: 3.3, ry: 2.8 },
  bush: { trunkH: 0, trunkR: 0, cy: 0.75, rx: 1.1, ry: 0.85 },
};

export interface Tree {
  kind: TreeKind;
  /** Where its trunk meets the ground. */
  x: number;
  y: number;
  z: number;
  scale: number;
  /** Which way it is turned (radians), so no two look alike. */
  yaw: number;
  /** Colour multiplier for its leaves (0.85 to 1.1). */
  shade: number;
}

/** The soft part of a tree: an ellipsoid of leaves. */
export interface Canopy {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
}

export function canopyOf(t: Tree): Canopy {
  const s = TREE_SHAPES[t.kind];
  return { x: t.x, y: t.y + s.cy * t.scale, z: t.z, rx: s.rx * t.scale, ry: s.ry * t.scale };
}

/** The solid part: the trunk, from just under the ground to into the canopy. Null for a bush. */
export function trunkOf(t: Tree): AABB | null {
  const s = TREE_SHAPES[t.kind];
  if (s.trunkH === 0) return null;
  const r = s.trunkR * t.scale;
  // the trunk carries on up into the leaves, to the canopy's middle
  const top = t.y + Math.max(s.trunkH, s.cy - 0.3 * s.ry) * t.scale;
  return box(t.x - r, t.y - 0.5, t.z - r, t.x + r, top, t.z + r);
}

/** Small, repeatable random numbers: the same trees every time. */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The buildings in a grid, to ask quickly how far a point is from the nearest one. */
export class Buildings {
  private readonly cells = new Map<string, Footprint[]>();
  private static readonly CELL = 24;

  constructor(prints: Footprint[]) {
    const C = Buildings.CELL;
    for (const f of prints) {
      const r = Math.hypot(f.hw, f.hd);
      for (let i = Math.floor((f.x - r) / C); i <= Math.floor((f.x + r) / C); i++) {
        for (let j = Math.floor((f.z - r) / C); j <= Math.floor((f.z + r) / C); j++) {
          const k = `${i},${j}`;
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push(f);
        }
      }
    }
  }

  /** Distance from (x, z) to the nearest building's wall (0 inside one), up to about 24 m. */
  gap(x: number, z: number, skip?: Footprint): number {
    const C = Buildings.CELL;
    let best = Infinity;
    for (let i = Math.floor(x / C) - 1; i <= Math.floor(x / C) + 1; i++) {
      for (let j = Math.floor(z / C) - 1; j <= Math.floor(z / C) + 1; j++) {
        for (const f of this.cells.get(`${i},${j}`) ?? []) {
          if (f === skip) continue;
          const dx = x - f.x;
          const dz = z - f.z;
          const lx = dx * f.cos - dz * f.sin;
          const lz = dx * f.sin + dz * f.cos;
          best = Math.min(best, Math.hypot(Math.max(0, Math.abs(lx) - f.hw), Math.max(0, Math.abs(lz) - f.hd)));
        }
      }
    }
    return best;
  }
}

/** How far trees are planted from the village's centre, metres. */
export const TREE_RANGE = 900;

/**
 * Plant the trees. Every tree stands on the drawn ground, clear of roads and
 * buildings (its whole canopy), and not on a terrace wall.
 */
export function plantTrees(layout: TownLayout, land: Terrain): Tree[] {
  const rand = random(31);
  const between = (lo: number, hi: number): number => lo + rand() * (hi - lo);
  const groves = new Noise2D(57);
  const clumps = new Noise2D(91);
  const buildings = new Buildings(layout.buildings.map((b) => footprintOf(b)));
  const S = SQUARE_HALF;
  const trees: Tree[] = [];
  const placed = new Map<string, Tree[]>();

  /** Is there room for a tree of this kind and size here? */
  const room = (kind: TreeKind, x: number, z: number, scale: number, onSquare = false): boolean => {
    const reach = TREE_SHAPES[kind].rx * scale;
    if (Math.abs(x) > TREE_RANGE || Math.abs(z) > TREE_RANGE) return false;
    if (!onSquare && Math.abs(x) < S + reach + 1 && Math.abs(z) < S + reach + 1) return false;
    if (buildings.gap(x, z) < reach + 0.6) return false;
    if (land.roadGap(x, z) < reach + 0.4) return false;
    // not on a terrace wall: the ground round the trunk must be nearly level
    const h = land.height(x, z);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.abs(land.height(x + dx, z + dz) - h) > 0.7) return false;
    // not inside another tree
    const k = `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const [kx, kz] = k.split(',').map(Number);
        for (const o of placed.get(`${kx + i},${kz + j}`) ?? []) {
          const r = Math.max(TREE_SHAPES[o.kind].rx * o.scale, reach) * 0.8;
          if (Math.hypot(o.x - x, o.z - z) < r) return false;
        }
      }
    }
    return true;
  };
  const plant = (kind: TreeKind, x: number, z: number, scale: number): void => {
    const t: Tree = { kind, x, y: land.surface(x, z), z, scale, yaw: rand() * Math.PI * 2, shade: between(0.85, 1.1) };
    trees.push(t);
    const k = `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
    let list = placed.get(k);
    if (!list) placed.set(k, (list = []));
    list.push(t);
  };
  const tryPlant = (kind: TreeKind, x: number, z: number, scale: number, onSquare = false): boolean => {
    if (!room(kind, x, z, scale, onSquare)) return false;
    plant(kind, x, z, scale);
    return true;
  };

  // cypresses on the square's corners and by the church door
  for (const [x, z] of [[-19.5, 19.5], [19.5, 19.5], [-4.5, -19.5]]) tryPlant('cypress', x, z, 1.05, true);

  // cypresses along the roads near the village
  for (const road of layout.roads) {
    const pts = road.points;
    let s = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (; s < len; s += between(10, 22)) {
        const x = a.x + ((b.x - a.x) * s) / len;
        const z = a.z + ((b.z - a.z) * s) / len;
        if (Math.hypot(x, z) > 320 || rand() > 0.4) continue;
        const side = rand() < 0.5 ? 1 : -1;
        // past the level strip beside the road, where the land starts to slope
        const off = road.halfWidth + road.shoulder + ROAD_LEVEL + 1.9;
        tryPlant('cypress', x - ((b.z - a.z) / len) * off * side, z + ((b.x - a.x) / len) * off * side, between(0.8, 1.2));
      }
      s -= len;
    }
  }

  // bushes and small trees in the gardens
  for (const b of layout.buildings) {
    if (b.kind !== 'block' || rand() > 0.6) continue;
    const f = footprintOf(b);
    for (let n = 0; n < 2; n++) {
      const a = rand() * Math.PI * 2;
      const d = Math.hypot(f.hw, f.hd) + between(1.8, 4);
      const kind: TreeKind = rand() < 0.65 ? 'bush' : 'oak';
      tryPlant(kind, f.x + Math.cos(a) * d, f.z + Math.sin(a) * d, kind === 'oak' ? between(0.45, 0.7) : between(0.6, 1.3));
    }
  }

  // olive groves on the terraces, in loose rows
  const SP = 8;
  for (let gx = -560; gx <= 560; gx += SP) {
    for (let gz = -560; gz <= 560; gz += SP) {
      const r = Math.hypot(gx, gz);
      if (r < 40) continue;
      const g = groves.fbm(gx / 150, gz / 150, 2);
      if (g < 0.12 + Math.max(0, r - 380) / 600) continue;
      tryPlant('olive', gx + between(-1.2, 1.2), gz + between(-1.2, 1.2), between(0.8, 1.25));
    }
  }

  // umbrella pines and oaks in clumps on the slopes further out, and a few in the village
  for (let k = 0; k < 9000; k++) {
    const r = between(60, TREE_RANGE);
    const a = rand() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (clumps.fbm(x / 120, z / 120, 2) < 0.28) continue;
    const kind: TreeKind = rand() < 0.6 ? 'pine' : 'oak';
    tryPlant(kind, x, z, between(0.75, 1.3));
  }
  for (let k = 0; k < 500; k++) {
    const r = between(30, 170);
    const a = rand() * Math.PI * 2;
    if (rand() < 0.5) tryPlant('oak', Math.cos(a) * r, Math.sin(a) * r, between(0.5, 0.85));
  }
  // tall pines are a landmark near the village, not a savanna all round it: further out most are oaks
  // (changed only now, so the trees among the houses stay where the bots' waypoints expect them)
  for (const t of trees) if (t.kind === 'pine' && Math.hypot(t.x, t.z) > 250 && (t.yaw * 7.3) % 1 < 0.62) t.kind = 'oak';
  // scrub: thickets of low, bushy oaks on the slopes nobody farms
  const scrub = new Noise2D(8086);
  for (let k = 0; k < 5200; k++) {
    const r = 260 + (TREE_RANGE - 260) * rand() ** 0.8;
    const a = rand() * Math.PI * 2;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const size = between(0.34, 0.68);
    if (scrub.fbm(x / 105, z / 105, 3) < 0.2) continue;
    tryPlant('oak', x, z, size);
  }
  // no bush in front of the way into a cellar (taken out only now, so all the others stay where they are)
  return trees.filter((t) => t.kind !== 'bush' || !land.pitAt(t.x, t.z, 5));
}
