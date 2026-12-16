import type { AABB } from '../collision';
import { type Rect, clipHoles, cutHoles } from './rects';

export type Axis = 0 | 1 | 2;

/**
 * A flat slab with holes, standing in any direction: a wall (s along it,
 * t up, d through it) or a floor (s = x, t = z, d = y).
 */
export interface WallSpec {
  s: Axis;
  t: Axis;
  d: Axis;
  outer: Rect;
  holes: Rect[];
  d0: number;
  d1: number;
  colour: number;
}

/**
 * Triangles for the town, built from flat rectangles. Walls are drawn as
 * one surface each side plus the inside faces of every door and window,
 * so there are no hidden faces between wall pieces to show through as lines.
 * Plain arrays; townScene.ts turns them into a Three.js geometry.
 */
export class MeshData {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];

  constructor(private readonly rgb: (hex: number) => [number, number, number]) {}

  get triangles(): number {
    return this.positions.length / 9;
  }

  /**
   * One rectangle on the plane `axis = c`, facing +axis (sign 1) or -axis (sign -1).
   * lo / hi give the rectangle's extent on the other two axes (the `axis` entry is ignored).
   */
  face(axis: Axis, sign: 1 | -1, c: number, lo: number[], hi: number[], colour: number): void {
    const u = ((axis + 1) % 3) as Axis;
    const v = ((axis + 2) % 3) as Axis;
    if (hi[u] - lo[u] <= 1e-9 || hi[v] - lo[v] <= 1e-9) return;
    const corner = (cu: number, cv: number): number[] => {
      const p = [0, 0, 0];
      p[axis] = c;
      p[u] = cu;
      p[v] = cv;
      return p;
    };
    const a = corner(lo[u], lo[v]);
    const b = corner(hi[u], lo[v]);
    const cc = corner(hi[u], hi[v]);
    const d = corner(lo[u], hi[v]);
    // u × v = +axis, so a b c d runs counter-clockwise seen from +axis
    const tris = sign > 0 ? [a, b, cc, a, cc, d] : [a, cc, b, a, d, cc];
    const n = [0, 0, 0];
    n[axis] = sign;
    const [r, g, bl] = this.rgb(colour);
    for (const p of tris) {
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(n[0], n[1], n[2]);
      this.colours.push(r, g, bl);
    }
  }

  /** All six sides of a box. */
  box(b: AABB, colour: number): void {
    const lo = [b.min.x, b.min.y, b.min.z];
    const hi = [b.max.x, b.max.y, b.max.z];
    for (const axis of [0, 1, 2] as Axis[]) {
      this.face(axis, -1, lo[axis], lo, hi, colour);
      this.face(axis, 1, hi[axis], lo, hi, colour);
    }
  }

  /** A wall or floor with holes: both surfaces, the inside of each hole, and the edges. */
  wall(w: WallSpec): void {
    const range = (s: [number, number], t: [number, number], d: [number, number]): [number[], number[]] => {
      const lo = [0, 0, 0];
      const hi = [0, 0, 0];
      [lo[w.s], hi[w.s]] = s;
      [lo[w.t], hi[w.t]] = t;
      [lo[w.d], hi[w.d]] = d;
      return [lo, hi];
    };
    const D: [number, number] = [w.d0, w.d1];
    const o = w.outer;
    // both surfaces, tiled around the holes
    for (const r of cutHoles(o, w.holes)) {
      const [lo, hi] = range([r.s0, r.s1], [r.t0, r.t1], D);
      this.face(w.d, -1, w.d0, lo, hi, w.colour);
      this.face(w.d, 1, w.d1, lo, hi, w.colour);
    }
    // inside faces of each hole (none where a hole meets the edge, e.g. under a door)
    for (const h of clipHoles(o, w.holes)) {
      const [slo, shi] = range([0, 0], [h.t0, h.t1], D);
      if (h.s0 > o.s0) this.face(w.s, 1, h.s0, slo, shi, w.colour);
      if (h.s1 < o.s1) this.face(w.s, -1, h.s1, slo, shi, w.colour);
      const [tlo, thi] = range([h.s0, h.s1], [0, 0], D);
      if (h.t0 > o.t0) this.face(w.t, 1, h.t0, tlo, thi, w.colour);
      if (h.t1 < o.t1) this.face(w.t, -1, h.t1, tlo, thi, w.colour);
    }
    // the four edges of the slab
    const [elo, ehi] = range([0, 0], [o.t0, o.t1], D);
    this.face(w.s, -1, o.s0, elo, ehi, w.colour);
    this.face(w.s, 1, o.s1, elo, ehi, w.colour);
    const [flo, fhi] = range([o.s0, o.s1], [0, 0], D);
    this.face(w.t, -1, o.t0, flo, fhi, w.colour);
    this.face(w.t, 1, o.t1, flo, fhi, w.colour);
  }
}
