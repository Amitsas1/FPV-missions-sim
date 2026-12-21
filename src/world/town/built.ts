import type { CarKind } from './cars';
import { type AABB, box } from '../collision';
import type { FurnitureKind } from './furniture';
import type { WallSpec } from './meshData';
import { cutHoles } from './rects';

/**
 * One box. Solid parts go into the collision world. Drawn parts are drawn
 * as a box; wall pieces and ramp steps are not (their wall or ramp is drawn
 * as one surface instead).
 */
export interface Part {
  b: AABB;
  colour: number;
  solid: boolean;
  drawn: boolean;
  /** Small decoration: drawn plain, in the details mesh (which casts no shadows). */
  detail?: boolean;
  /** Stands in for a piece of 3D-model furniture: drawn only until the models have loaded. */
  furniture?: boolean;
}

/**
 * A piece of furniture drawn with a 3D model: the model is stretched to
 * fill `box` (it is made close to the model's real size), and turned so its
 * front faces `yaw` (0 = the building's own +z). Its collision boxes are
 * added as parts.
 */
export interface ModelPlacement {
  kind: FurnitureKind;
  box: AABB;
  yaw: number;
}

/** A sloped slab running along z: top surface at height yz0 where z = z0, yz1 where z = z1. */
export interface RampSpec {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  yz0: number;
  yz1: number;
  thickness: number;
  colour: number;
}

/**
 * A flat shape that is only drawn (a roof slope, a window, a solar panel):
 * its corners in order round the edge, convex, and which way it faces.
 * Whatever makes it solid is added as boxes separately.
 */
export interface Poly {
  points: number[][];
  outward: readonly number[];
  colour: number;
  /** Small decoration (see Part.detail). */
  detail?: boolean;
}

/**
 * A wire or washing line: a sagging line through `points`, drawn thin, and
 * soft (like leaves) within `radius` of it: flying into it slows and shakes
 * the quad, and only a fast hit is a crash.
 */
export interface Wire {
  points: number[][];
  radius: number;
  /** Soft but not drawn (the washing hanging from a line, which is drawn as cloth). */
  hidden?: boolean;
}

/** A building or the whole town: collision boxes plus what to draw. */
export interface Built {
  cars?: { kind: CarKind; paint: number; x: number; y: number; z: number; yaw: number }[];
  parts: Part[];
  walls: WallSpec[];
  ramps: RampSpec[];
  polys: Poly[];
  models: ModelPlacement[];
  wires: Wire[];
}

export function emptyBuilt(): Built {
  return { parts: [], walls: [], ramps: [], polys: [], models: [], wires: [] };
}

/** A flat shape, drawn only. */
export function addPoly(out: Built, points: number[][], outward: readonly number[], colour: number, detail = false): void {
  out.polys.push({ points, outward, colour, detail });
}

/** A box that is drawn and solid. */
export function addBox(out: Built, b: AABB, colour: number, solid = true): void {
  out.parts.push({ b, colour, solid, drawn: true });
}

/** A wall or floor with holes: drawn as surfaces, solid as boxes around the holes. */
export function addWall(out: Built, w: WallSpec): void {
  out.walls.push(w);
  for (const r of cutHoles(w.outer, w.holes)) {
    const lo = [0, 0, 0];
    const hi = [0, 0, 0];
    lo[w.s] = r.s0;
    hi[w.s] = r.s1;
    lo[w.t] = r.t0;
    hi[w.t] = r.t1;
    lo[w.d] = w.d0;
    hi[w.d] = w.d1;
    out.parts.push({ b: box(lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]), colour: w.colour, solid: true, drawn: false });
  }
}

/** Longest step of a ramp's collision staircase, metres. */
export const RAMP_STEP = 0.5;

/**
 * A ramp: drawn as a true slope, solid as a staircase of thin boxes whose
 * tops are never more than (rise per step) above the drawn surface.
 */
export function addRamp(out: Built, r: RampSpec): void {
  out.ramps.push(r);
  const len = r.z1 - r.z0;
  const n = Math.max(1, Math.ceil(len / RAMP_STEP));
  for (let i = 0; i < n; i++) {
    const za = r.z0 + (len * i) / n;
    const zb = r.z0 + (len * (i + 1)) / n;
    const ya = r.yz0 + ((r.yz1 - r.yz0) * i) / n;
    const yb = r.yz0 + ((r.yz1 - r.yz0) * (i + 1)) / n;
    const top = Math.max(ya, yb);
    const bottom = Math.min(ya, yb) - r.thickness;
    out.parts.push({ b: box(r.x0, bottom, za, r.x1, top, zb), colour: r.colour, solid: true, drawn: false });
  }
}
