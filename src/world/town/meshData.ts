import type { Curve } from './built';
import type { AABB } from '../collision';
import type { RampSpec } from './built';
import { type Place, placeDir, placePoint } from './place';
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
  /** Colour of the +d surface, if different (e.g. a floor's top, over a lighter ceiling). */
  colour2?: number;
  /** Colour of the -d surface, if different (e.g. a wall painted inside). Edges and holes keep `colour`. */
  colour1?: number;
  /** Only the face on this side (+d or -d) and its ends are drawn: the other face, and the insides of the holes, belong to the rooms (rooms.ts). */
  only?: 1 | -1;
  /** Its ends are up against other walls, where nobody sees them. */
  joined?: boolean;
}

/** What a face of the 'window' surface shows. */
export type Fit = 'glass' | 'shutter' | 'door' | 'water';

/** How a colour is drawn: which surface (material) and how many metres one texture copy covers. */
export interface Look {
  surface: number;
  tile: readonly [number, number];
  /** Joinery: the picture is fitted to each face instead of repeating (see `fitted`). */
  fit?: Fit;
}

const PLAIN: Look = { surface: 0, tile: [1, 1] };

/** One run of triangles drawn with the same surface (vertex offsets). */
export interface SurfaceGroup {
  surface: number;
  start: number;
  count: number;
}

/**
 * Texture coordinates in metres, the same everywhere in the world, so
 * neighbouring faces line up with no seams: flat faces use x and z,
 * upright faces use the distance along the wall and the height.
 */
export function worldUV(p: readonly number[], n: readonly number[]): [number, number] {
  if (Math.abs(n[1]) > 0.5) {
    // a roof slope that falls towards ±x has its rows of tiles along z
    return Math.abs(n[0]) > Math.abs(n[2]) + 0.05 ? [p[2], p[0]] : [p[0], p[2]];
  }
  return Math.abs(n[0]) > Math.abs(n[2]) ? [p[2], p[1]] : [p[0], p[1]];
}

/**
 * Triangles for the town, built from flat rectangles. Walls are drawn as
 * one surface each side plus the inside faces of every door and window,
 * so there are no hidden faces between wall pieces to show through as lines.
 * Plain arrays; townScene.ts turns them into a Three.js geometry.
 *
 * Each colour is drawn with a surface (`look`), and each face can be
 * darkened (`shade`, e.g. inside buildings, where the sky does not reach).
 */
export class MeshData {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly uvs: number[] = [];
  /** Surface of each triangle. */
  readonly surfaces: number[] = [];
  /**
   * Where the shapes being added stand (a turned, raised building), or null
   * for world coordinates. Texture coordinates follow the building's own
   * coordinates, so they line up along its walls whichever way it faces.
   */
  place: Place | null = null;
  /** Colour multiplier for the shapes being added (no two houses quite the same). */
  tint = 1;
  /** Weather the walls being added: darker near the ground, where rain splashes dirt up. */
  weather = false;
  /** Moves the plaster's texture position along by this many tiles (see AGED). */
  aged = 0;

  constructor(
    private readonly rgb: (hex: number) => [number, number, number],
    private readonly look: (hex: number) => Look = () => PLAIN,
    private readonly shade: (centre: number[], normal: number[]) => number = () => 1,
  ) {}

  get triangles(): number {
    return this.positions.length / 9;
  }

  /** Triangles (three corners each) sharing one normal and colour. */
  private emit(corners: number[][], n: number[], colour: number, curve?: Curve): void {
    const pl = this.place;
    const world = pl ? corners.map((p) => placePoint(pl, p[0], p[1], p[2])) : corners;
    const wn = pl ? placeDir(pl, n[0], n[1], n[2]) : n;
    const centre = [0, 1, 2].map((k) => world.reduce((sum, p) => sum + p[k], 0) / world.length);
    const f = this.shade(centre, wn);
    const [r, g, b] = this.rgb(colour);
    const { surface, tile, fit } = this.look(colour);
    const joinery = fit ? fitted(corners, n, world, fit) : null;
    const upright = Math.abs(n[1]) < 0.5;
    corners.forEach((p, i) => {
      const w = world[i];
      this.positions.push(w[0], w[1], w[2]);
      const cn = !curve ? wn : pl ? placeDir(pl, curve.normals[i][0], curve.normals[i][1], curve.normals[i][2]) : curve.normals[i];
      this.normals.push(cn[0], cn[1], cn[2]);
      const k = f * this.tint * (this.weather && upright ? weathering(p[1]) : 1);
      if (joinery) {
        if (fit === 'glass') this.colours.push(...joinery.colour);
        else this.colours.push(r * k, g * k, b * k);
        this.uvs.push(...joinery.uvs[i]);
        return;
      }
      this.colours.push(r * k, g * k, b * k);
      const [u, v] = curve ? curve.uvs[i] : worldUV(p, n);
      this.uvs.push(u / tile[0] + (upright && !curve ? this.aged : 0), v / tile[1]);
    });
    for (let i = 0; i < corners.length / 3; i++) this.surfaces.push(surface);
  }

  /**
   * All attributes reordered so each surface's triangles are together,
   * plus the groups (one draw call per surface).
   */
  grouped(): { positions: Float32Array; normals: Float32Array; colours: Float32Array; uvs: Float32Array; groups: SurfaceGroup[] } {
    const n = this.triangles;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => this.surfaces[a] - this.surfaces[b] || a - b);
    const positions = new Float32Array(n * 9);
    const normals = new Float32Array(n * 9);
    const colours = new Float32Array(n * 9);
    const uvs = new Float32Array(n * 6);
    const groups: SurfaceGroup[] = [];
    order.forEach((tri, i) => {
      for (let k = 0; k < 9; k++) {
        positions[i * 9 + k] = this.positions[tri * 9 + k];
        normals[i * 9 + k] = this.normals[tri * 9 + k];
        colours[i * 9 + k] = this.colours[tri * 9 + k];
      }
      for (let k = 0; k < 6; k++) uvs[i * 6 + k] = this.uvs[tri * 6 + k];
      const surface = this.surfaces[tri];
      const last = groups[groups.length - 1];
      if (last && last.surface === surface) last.count += 3;
      else groups.push({ surface, start: i * 3, count: 3 });
    });
    return { positions, normals, colours, uvs, groups };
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
    this.emit(tris, n, colour);
  }

  /**
   * Any flat four-cornered face (corners in order round the edge). Its
   * winding is fixed so it faces `outward`; the normal comes from the corners.
   */
  quad(corners: number[][], outward: readonly number[], colour: number): void {
    this.polygon(corners, outward, colour);
  }

  /**
   * Any flat convex shape (corners in order round the edge), drawn as a fan
   * of triangles. Its winding is fixed so it faces `outward`.
   */
  polygon(corners: number[][], outward: readonly number[], colour: number, curve?: Curve): void {
    if (corners.length < 3) return;
    // Newell's method: the normal of a flat polygon, from all its corners
    let n = [0, 0, 0];
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]);
      n[1] += (a[2] - b[2]) * (a[0] + b[0]);
      n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-12) return;
    n = n.map((v) => v / len);
    const ordered = n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] >= 0 ? corners : [...corners].reverse();
    if (ordered !== corners) n = n.map((v) => -v);
    const fan = <T>(list: T[]): T[] => {
      const o = ordered === corners ? list : [...list].reverse();
      return o.slice(1, -1).flatMap((_, i) => [o[0], o[i + 1], o[i + 2]]);
    };
    this.emit(fan(corners), n, colour, curve && { normals: fan(curve.normals), uvs: fan(curve.uvs) });
  }

  /** A sloped slab (garage ramp): sloped top and bottom, upright sides and ends. */
  ramp(r: RampSpec): void {
    const t = r.thickness;
    const top = [
      [r.x0, r.yz0, r.z0],
      [r.x1, r.yz0, r.z0],
      [r.x1, r.yz1, r.z1],
      [r.x0, r.yz1, r.z1],
    ];
    const bot = top.map((p) => [p[0], p[1] - t, p[2]]);
    this.quad(top, [0, 1, 0], r.colour);
    this.quad(bot, [0, -1, 0], r.colour);
    this.quad([top[0], top[3], bot[3], bot[0]], [-1, 0, 0], r.colour);
    this.quad([top[1], top[2], bot[2], bot[1]], [1, 0, 0], r.colour);
    this.quad([top[0], top[1], bot[1], bot[0]], [0, 0, -1], r.colour);
    this.quad([top[3], top[2], bot[2], bot[3]], [0, 0, 1], r.colour);
  }

  /** All sides of a box, but for the underside of one that stands on (or in) the ground of its building. */
  box(b: AABB, colour: number, covered = false): void {
    const lo = [b.min.x, b.min.y, b.min.z];
    const hi = [b.max.x, b.max.y, b.max.z];
    const grounded = this.place !== null && b.min.y <= 0;
    for (const axis of [0, 1, 2] as Axis[]) {
      if (!(grounded && axis === 1)) this.face(axis, -1, lo[axis], lo, hi, colour);
      if (!(covered && axis === 1)) this.face(axis, 1, hi[axis], lo, hi, colour);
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
      if (w.only !== 1) this.face(w.d, -1, w.d0, lo, hi, w.colour1 ?? w.colour);
      if (w.only !== -1) this.face(w.d, 1, w.d1, lo, hi, w.colour2 ?? w.colour);
    }
    // its two ends (at a house's corners they are part of the wall next door)
    if (!w.joined) {
      const [elo, ehi] = range([0, 0], [o.t0, o.t1], D);
      this.face(w.s, -1, o.s0, elo, ehi, w.colour);
      this.face(w.s, 1, o.s1, elo, ehi, w.colour);
    }
    if (w.only) return;
    // inside faces of each hole (none where a hole meets the edge, e.g. under a door)
    for (const h of clipHoles(o, w.holes)) {
      const [slo, shi] = range([0, 0], [h.t0, h.t1], D);
      if (h.s0 > o.s0) this.face(w.s, 1, h.s0, slo, shi, w.colour);
      if (h.s1 < o.s1) this.face(w.s, -1, h.s1, slo, shi, w.colour);
      const [tlo, thi] = range([h.s0, h.s1], [0, 0], D);
      if (h.t0 > o.t0) this.face(w.t, 1, h.t0, tlo, thi, w.colour);
      if (h.t1 < o.t1) this.face(w.t, -1, h.t1, tlo, thi, w.colour);
    }
    // its foot and its top
    const [flo, fhi] = range([o.s0, o.s1], [0, 0], D);
    this.face(w.t, -1, o.t0, flo, fhi, w.colour);
    this.face(w.t, 1, o.t1, flo, fhi, w.colour);
  }
}

/**
 * Texture positions for a window, a shutter or a door: 0 to 1 across and up
 * the face (seen from outside, left to right). Shutters are moved along by 2
 * doors by 4 and water by 6, so one material can draw them all. A window's colour
 * carries a random number and its size instead of a colour.
 */
function fitted(corners: number[][], n: number[], world: number[][], fit: Fit): { uvs: [number, number][]; colour: [number, number, number] } {
  const flat = Math.abs(n[1]) > 0.5;
  const at = corners.map((p): [number, number] => (flat ? [p[0], p[2]] : [p[0] * n[2] - p[2] * n[0], p[1]]));
  const us = at.map((a) => a[0]);
  const vs = at.map((a) => a[1]);
  const u0 = Math.min(...us);
  const v0 = Math.min(...vs);
  const w = Math.max(...us) - u0 || 1;
  const h = Math.max(...vs) - v0 || 1;
  const shift = { glass: 0, shutter: 2, door: 4, water: 6 }[fit];
  const luck = Math.abs(Math.sin(world[0][0] * 12.99 + world[0][1] * 78.23 + world[0][2] * 37.72) * 43758.55) % 1;
  return { uvs: at.map(([u, v]) => [shift + (u - u0) / w, (v - v0) / h]), colour: [luck, Math.min(1, w / 4), Math.min(1, h / 4)] };
}

/**
 * How much darker a house wall is at height y above its floor: dirt splashed
 * up by rain at the bottom, clean plaster from about 6 m up.
 */
export function weathering(y: number): number {
  return 0.78 + 0.22 * Math.min(1, Math.max(0, y) / 6);
}
