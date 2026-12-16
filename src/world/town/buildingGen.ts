import { type AABB, box } from '../collision';
import type { BuildingSpec, Side, TownLayout } from './layout';
import type { Axis, WallSpec } from './meshData';
import { type Rect, cutHoles } from './rects';

export { cutHoles, type Rect } from './rects';

/**
 * One box. Solid parts go into the collision world. Drawn parts are drawn
 * as a box; wall pieces are not (their wall is drawn as one surface instead).
 */
export interface Part {
  b: AABB;
  colour: number;
  solid: boolean;
  drawn: boolean;
}

/** A building or the whole town: collision boxes plus what to draw. */
export interface Built {
  parts: Part[];
  walls: WallSpec[];
}

/** Sizes for doors and windows, metres. */
export const OPENINGS = {
  wall: 0.3,
  door: { w: 2.0, h: 2.7 },
  window: { w: 1.3, h: 1.4, sill: 1.0 },
  balcony: { w: 1.5, h: 2.3 },
  slab: 0.25,
  stairwell: { w: 3.2, d: 2.6 },
};

const SLAB_COLOUR = 0xbdb5a8;
const STONE = 0xd6cbb6;

const opposite: Record<Side, Side> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** Evenly spaced opening centres along a wall of length len, about one per `spacing` metres. */
function centres(s0: number, s1: number, spacing: number, margin = 1.2): number[] {
  const len = s1 - s0 - 2 * margin;
  const count = Math.max(1, Math.floor(len / spacing));
  return Array.from({ length: count }, (_, i) => s0 + margin + (len * (i + 0.5)) / count);
}

/** Everything for one building: collision boxes and what to draw. */
export function buildBuilding(spec: BuildingSpec): Built {
  const out: Built = { parts: [], walls: [] };
  switch (spec.kind) {
    case 'shell':
      shellParts(spec, out);
      break;
    case 'tower':
      towerParts(spec, out);
      break;
    case 'arcade':
      out.parts.push(...arcadeParts(spec));
      break;
    default:
      out.parts.push(...blockParts(spec));
  }
  return out;
}

/** Every collision box of one building. */
export function buildingParts(spec: BuildingSpec): Part[] {
  return buildBuilding(spec).parts;
}

function height(spec: BuildingSpec): number {
  return spec.floors * spec.floorHeight;
}

function blockParts(spec: BuildingSpec): Part[] {
  const h = height(spec);
  return [
    { b: box(spec.x0, 0, spec.z0, spec.x1, h - 0.3, spec.z1), colour: spec.colour, solid: true, drawn: true },
    { b: box(spec.x0, h - 0.3, spec.z0, spec.x1, h, spec.z1), colour: spec.roof, solid: true, drawn: true },
  ];
}

interface WallOpening {
  /** Centre along the wall. */
  s: number;
  w: number;
  y0: number;
  y1: number;
}

/** One wall on side `side` of the footprint, with openings; returns its boxes. */
function wall(
  out: Built,
  spec: BuildingSpec,
  side: Side,
  y0: number,
  y1: number,
  t: number,
  openings: WallOpening[],
  colour: number,
): void {
  const { x0, x1, z0, z1 } = spec;
  // north/south walls run along x and cover the corners; east/west walls fit between them
  const alongX = side === 'n' || side === 's';
  const s0 = alongX ? x0 : z0 + t;
  const s1 = alongX ? x1 : z1 - t;
  const outer = { s0, s1, t0: y0, t1: y1 };
  const holes = openings.map((o) => ({ s0: o.s - o.w / 2, s1: o.s + o.w / 2, t0: o.y0, t1: o.y1 }));
  const [d0, d1] =
    side === 'n' ? [z0, z0 + t] : side === 's' ? [z1 - t, z1] : side === 'w' ? [x0, x0 + t] : [x1 - t, x1];
  out.walls.push({ s: alongX ? 0 : 2, t: 1, d: alongX ? 2 : 0, outer, holes, d0, d1, colour });
  const rects = cutHoles(outer, holes);
  for (const r of rects) {
    let b: AABB;
    if (side === 'n') b = box(r.s0, r.t0, z0, r.s1, r.t1, z0 + t);
    else if (side === 's') b = box(r.s0, r.t0, z1 - t, r.s1, r.t1, z1);
    else if (side === 'w') b = box(x0, r.t0, r.s0, x0 + t, r.t1, r.s1);
    else b = box(x1 - t, r.t0, r.s0, x1, r.t1, r.s1);
    out.parts.push({ b, colour, solid: true, drawn: false });
  }
}

/** Wall length range along its own axis (for placing openings). */
function wallSpan(spec: BuildingSpec, side: Side, t: number): [number, number] {
  return side === 'n' || side === 's' ? [spec.x0, spec.x1] : [spec.z0 + t, spec.z1 - t];
}

/** A horizontal slab over the footprint's inside, with optional holes (x as s, z as t). */
function slab(out: Built, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, holes: Rect[], colour: number): void {
  const outer = { s0: x0, s1: x1, t0: z0, t1: z1 };
  out.walls.push({ s: 0 as Axis, t: 2 as Axis, d: 1 as Axis, outer, holes, d0: y0, d1: y1, colour });
  for (const r of cutHoles(outer, holes)) {
    out.parts.push({ b: box(r.s0, y0, r.t0, r.s1, y1, r.t1), colour, solid: true, drawn: false });
  }
}

/**
 * A hollow building you can fly into: doors front and back on the ground
 * floor, windows on every floor (balcony doors on the front above the ground
 * floor), floors with a stairwell hole so you can fly between them.
 */
function shellParts(spec: BuildingSpec, out: Built): void {
  const t = OPENINGS.wall;
  const fh = spec.floorHeight;
  const h = height(spec);
  const tall = fh > 6; // church: one tall hall
  const parts = out.parts;
  const sides: Side[] = ['n', 's', 'e', 'w'];

  for (const side of sides) {
    const [s0, s1] = wallSpan(spec, side, t);
    const openings: WallOpening[] = [];
    const isDoorSide = side === spec.front || side === opposite[spec.front];
    for (let f = 0; f < spec.floors; f++) {
      const base = f * fh;
      const cs = centres(s0, s1, tall ? 4.5 : 3.6);
      const mid = (s0 + s1) / 2;
      const doorAt = cs.reduce((p, c) => (Math.abs(c - mid) < Math.abs(p - mid) ? c : p), cs[0]);
      for (const c of cs) {
        if (f === 0 && isDoorSide && c === doorAt) {
          const big = tall || side === spec.front;
          const w = tall ? 3.2 : big ? OPENINGS.door.w + 0.4 : OPENINGS.door.w;
          const dh = tall ? 5 : OPENINGS.door.h;
          openings.push({ s: c, w, y0: 0, y1: dh });
        } else if (tall) {
          openings.push({ s: c, w: 1.5, y0: 3.5, y1: 8 });
        } else if (f > 0 && side === spec.front) {
          openings.push({ s: c, w: OPENINGS.balcony.w, y0: base, y1: base + OPENINGS.balcony.h });
        } else {
          const y0 = base + OPENINGS.window.sill;
          openings.push({ s: c, w: OPENINGS.window.w, y0, y1: y0 + OPENINGS.window.h });
        }
      }
    }
    wall(out, spec, side, 0, h - 0.3, t, openings, spec.colour);
  }

  // upper floors, each with a stairwell hole in the back-left corner (seen from the front)
  const ix0 = spec.x0 + t;
  const ix1 = spec.x1 - t;
  const iz0 = spec.z0 + t;
  const iz1 = spec.z1 - t;
  const sw = OPENINGS.stairwell;
  const hole: Rect =
    spec.front === 's' || spec.front === 'n'
      ? spec.front === 's'
        ? { s0: ix0 + 0.4, s1: ix0 + 0.4 + sw.w, t0: iz0 + 0.4, t1: iz0 + 0.4 + sw.d }
        : { s0: ix1 - 0.4 - sw.w, s1: ix1 - 0.4, t0: iz1 - 0.4 - sw.d, t1: iz1 - 0.4 }
      : spec.front === 'e'
        ? { s0: ix0 + 0.4, s1: ix0 + 0.4 + sw.d, t0: iz1 - 0.4 - sw.w, t1: iz1 - 0.4 }
        : { s0: ix1 - 0.4 - sw.d, s1: ix1 - 0.4, t0: iz0 + 0.4, t1: iz0 + 0.4 + sw.w };
  for (let f = 1; f < spec.floors; f++) {
    const y = f * fh;
    slab(out, ix0, iz0, ix1, iz1, y - OPENINGS.slab, y, [hole], SLAB_COLOUR);
  }
  // roof over everything: a light ceiling underneath, roof colour on top
  parts.push({ b: box(spec.x0, h - 0.3, spec.z0, spec.x1, h - 0.06, spec.z1), colour: SLAB_COLOUR, solid: true, drawn: true });
  parts.push({ b: box(spec.x0, h - 0.06, spec.z0, spec.x1, h, spec.z1), colour: spec.roof, solid: true, drawn: true });
}

/**
 * Bell tower: a hollow shaft. Doors at the bottom on the front and on the
 * side facing the square's centre, wide openings all round the belfry,
 * a bell hanging inside, and a small spire.
 */
function towerParts(spec: BuildingSpec, out: Built): void {
  const t = 0.5;
  const h = height(spec);
  const belfry = { y0: h - 8, y1: h - 2.5, w: 4 };
  const parts = out.parts;
  const sideTowardCentre: Side = spec.x0 + spec.x1 > 0 ? 'w' : 'e';
  for (const side of ['n', 's', 'e', 'w'] as Side[]) {
    const [s0, s1] = wallSpan(spec, side, t);
    const mid = (s0 + s1) / 2;
    const openings: WallOpening[] = [{ s: mid, w: belfry.w, y0: belfry.y0, y1: belfry.y1 }];
    if (side === spec.front || side === sideTowardCentre) openings.push({ s: mid, w: 2.6, y0: 0, y1: 4 });
    // a few slit windows up the shaft
    for (let y = 8; y < belfry.y0 - 3; y += 6) openings.push({ s: mid, w: 0.9, y0: y, y1: y + 1.8 });
    wall(out, spec, side, 0, h - 0.4, t, openings, spec.colour);
  }
  parts.push({ b: box(spec.x0 - 0.3, h - 0.4, spec.z0 - 0.3, spec.x1 + 0.3, h, spec.z1 + 0.3), colour: STONE, solid: true, drawn: true });
  const cx = (spec.x0 + spec.x1) / 2;
  const cz = (spec.z0 + spec.z1) / 2;
  // spire and bell
  parts.push({ b: box(cx - 2, h, cz - 2, cx + 2, h + 2, cz + 2), colour: spec.roof, solid: true, drawn: true });
  parts.push({ b: box(cx - 1, h + 2, cz - 1, cx + 1, h + 4.5, cz + 1), colour: spec.roof, solid: true, drawn: true });
  parts.push({ b: box(cx - 0.8, belfry.y0 + 1.6, cz - 0.8, cx + 0.8, belfry.y0 + 3.2, cz + 0.8), colour: 0x8a6a3a, solid: true, drawn: true });
}

/**
 * Arcade: the ground floor is a covered walkway along the front (columns),
 * with the shop fronts set back; the upper floors are solid.
 */
function arcadeParts(spec: BuildingSpec): Part[] {
  const depth = 3.5;
  const col = 0.7;
  const fh = 4.2; // a tall ground floor
  const h = fh + (spec.floors - 1) * spec.floorHeight;
  const parts: Part[] = [];
  const { x0, x1, z0, z1 } = spec;
  // ground floor body, set back from the front
  const back =
    spec.front === 'n'
      ? box(x0, 0, z0 + depth, x1, fh, z1)
      : spec.front === 's'
        ? box(x0, 0, z0, x1, fh, z1 - depth)
        : spec.front === 'w'
          ? box(x0 + depth, 0, z0, x1, fh, z1)
          : box(x0, 0, z0, x1 - depth, fh, z1);
  parts.push({ b: back, colour: spec.colour, solid: true, drawn: true });
  // columns along the front edge
  const alongX = spec.front === 'n' || spec.front === 's';
  const [s0, s1] = alongX ? [x0, x1] : [z0, z1];
  const count = Math.max(2, Math.round((s1 - s0) / 3.8) + 1);
  for (let i = 0; i < count; i++) {
    const s = s0 + col / 2 + ((s1 - s0 - col) * i) / (count - 1);
    let b: AABB;
    if (spec.front === 'n') b = box(s - col / 2, 0, z0, s + col / 2, fh, z0 + col);
    else if (spec.front === 's') b = box(s - col / 2, 0, z1 - col, s + col / 2, fh, z1);
    else if (spec.front === 'w') b = box(x0, 0, s - col / 2, x0 + col, fh, s + col / 2);
    else b = box(x1 - col, 0, s - col / 2, x1, fh, s + col / 2);
    parts.push({ b, colour: STONE, solid: true, drawn: true });
  }
  // upper floors over the walkway, then the roof
  parts.push({ b: box(x0, fh, z0, x1, h - 0.3, z1), colour: spec.colour, solid: true, drawn: true });
  parts.push({ b: box(x0, h - 0.3, z0, x1, h, z1), colour: spec.roof, solid: true, drawn: true });
  return parts;
}

const PAVING_COLOURS = { square: 0xd3c7b0, road: 0x7d7a76, street: 0xb3a892, lane: 0xc2b59c, alley: 0xb9ae99 };

/** The whole town: buildings, props and (not solid) paving. */
export function buildTown(layout: TownLayout): Built {
  const parts: Part[] = [];
  const walls: WallSpec[] = [];
  for (const p of layout.paving) {
    // paving sits just on the ground (drawn only; the ground plane is what you hit)
    parts.push({ b: box(p.x0, -0.05, p.z0, p.x1, p.kind === 'square' ? 0.03 : 0.02, p.z1), colour: PAVING_COLOURS[p.kind], solid: false, drawn: true });
  }
  for (const b of layout.buildings) {
    const built = buildBuilding(b);
    parts.push(...built.parts);
    walls.push(...built.walls);
  }
  for (const p of layout.props) parts.push({ b: box(p.x0, p.y0, p.z0, p.x1, p.y1, p.z1), colour: p.colour, solid: true, drawn: true });
  return { parts, walls };
}

/** Every box in the town (collision and drawn). */
export function townParts(layout: TownLayout): Part[] {
  return buildTown(layout).parts;
}
