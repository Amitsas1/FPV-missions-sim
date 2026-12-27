import type { Built } from './built';
import type { Frame } from './frame';
import { type Rect, cutHoles } from './rects';
import { type Finish, type Layer, type P2, type P3, RoomMesh, finish } from './rooms';

/**
 * What a joiner, a mason and a smith would make for a house: walls with
 * their openings, skirtings and cornices, windows, doors, stairs, railings.
 * Everything is in the building's own a, b and y (frame.ts), drawn into a
 * RoomMesh; what you can hit is added as (undrawn) solid boxes.
 */

/** A room: its inside faces. */
export interface Room {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  y0: number;
  y1: number;
}

/** A side of a room or a house: front (low b), back, left (low a), right. */
export type Wall = 'F' | 'B' | 'L' | 'R';

/** A hole in a wall: `s` its centre along the wall (a for front and back walls, b for side walls). */
export interface Opening {
  s: number;
  w: number;
  y0: number;
  y1: number;
  /** Round-topped (a half circle), or flatter: how high the curve rises, metres. */
  rise?: number;
}

/** Points of the curve over a round-topped opening, from its left spring to its right: [along from the centre, up from the spring]. */
export function archLine(w: number, rise: number, steps: number): P2[] {
  // a circle through both springs and the crown
  const r = (rise * rise + (w * w) / 4) / (2 * rise);
  const half = Math.asin(Math.min(1, w / 2 / r));
  const end = rise > r ? Math.PI - half : half;
  return Array.from({ length: steps + 1 }, (_, i): P2 => {
    const t = -end + (2 * end * i) / steps;
    return [r * Math.sin(t), r * Math.cos(t) - (r - rise)];
  });
}

const ARCH_STEPS = 16;
const ARCH_SOLIDS = 5;

export class Kit {
  readonly mesh: RoomMesh;

  /** `mesh`: a house's own, for what is built onto it outside. */
  constructor(readonly f: Frame, readonly out: Built, mesh = new RoomMesh(f)) {
    this.mesh = mesh;
  }

  /** Something you hit but do not see. */
  solid(a0: number, a1: number, b0: number, b1: number, y0: number, y1: number, shade = false): void {
    if (a1 - a0 < 1e-6 || b1 - b0 < 1e-6 || y1 - y0 < 1e-6) return;
    this.out.parts.push({ b: this.f.box(a0, a1, b0, b1, y0, y1), colour: 0, solid: true, drawn: false, ...(shade ? { shade } : {}) });
  }

  /** A solid box, drawn. */
  block(a0: number, a1: number, b0: number, b1: number, y0: number, y1: number, f: Finish, bevel = 0.004, layer: Layer = 'fit'): void {
    this.mesh.box(a0, a1, b0, b1, y0, y1, f, { bevel, layer });
    this.solid(a0, a1, b0, b1, y0, y1);
  }

  /** Where a point `s` along wall `w` of the room, `d` in from it, is. */
  on(r: Room, w: Wall, s: number, d: number, y: number): P3 {
    switch (w) {
      case 'F':
        return [s, r.b0 + d, y];
      case 'B':
        return [s, r.b1 - d, y];
      case 'L':
        return [r.a0 + d, s, y];
      default:
        return [r.a1 - d, s, y];
    }
  }

  /** The wall's own ends: [from, to] along a or b. */
  static span(r: Room, w: Wall): [number, number] {
    return w === 'F' || w === 'B' ? [r.a0, r.a1] : [r.b0, r.b1];
  }

  static along(w: Wall): P3 {
    return w === 'F' || w === 'B' ? [1, 0, 0] : [0, 1, 0];
  }

  /** The way a wall faces: into the room. */
  static into(w: Wall): P3 {
    return { F: [0, 1, 0], B: [0, -1, 0], L: [1, 0, 0], R: [-1, 0, 0] }[w] as unknown as P3;
  }

  /** One wall of a room, from `y0` to `y1`, with its openings. */
  wall(r: Room, w: Wall, f: Finish, openings: readonly Opening[] = [], y0 = r.y0, y1 = r.y1): void {
    const [s0, s1] = Kit.span(r, w);
    const u = Kit.along(w);
    const holes: Rect[] = [];
    const fill: P2[][] = [];
    for (const o of openings) {
      if (o.y1 <= y0 || o.y0 >= y1) continue;
      const h: Rect = { s0: o.s - o.w / 2 - s0, s1: o.s + o.w / 2 - s0, t0: Math.max(0, o.y0 - y0), t1: Math.min(y1, o.y1) - y0 };
      holes.push(h);
      if (o.rise && o.y1 <= y1 + 1e-6) for (const c of spandrels(o)) fill.push(c.map(([s, t]): P2 => [s + o.s - s0, t + o.y1 - (o.rise as number) - y0]));
    }
    const o = this.on(r, w, s0, 0, y0);
    this.mesh.plane(o, [u[0] * (s1 - s0), u[1] * (s1 - s0), 0], [0, 0, y1 - y0], Kit.into(w), f, { holes, fill, uv0: [s0, y0] });
  }

  /** The inside of an opening: its sides, its top (curved if it is), and what lies at the bottom. `d` deep, away from the room. */
  reveal(r: Room, w: Wall, o: Opening, d: number, sides: Finish, sill: Finish | null): void {
    const into = Kit.into(w);
    const back: P3 = [-into[0] * d, -into[1] * d, 0];
    const u = Kit.along(w);
    const at = (s: number, y: number): P3 => this.on(r, w, s, 0, y);
    const [s0, s1] = [o.s - o.w / 2, o.s + o.w / 2];
    const top = o.y1 - (o.rise ?? 0);
    this.mesh.plane(at(s0, o.y0), back, [0, 0, top - o.y0], u, sides);
    this.mesh.plane(at(s1, o.y0), back, [0, 0, top - o.y0], [-u[0], -u[1], 0], sides);
    if (sill) this.mesh.plane(at(s0, o.y0), [u[0] * o.w, u[1] * o.w, 0], back, [0, 0, 1], sill);
    if (!o.rise) {
      this.mesh.plane(at(s0, o.y1), [u[0] * o.w, u[1] * o.w, 0], back, [0, 0, -1], sides);
      return;
    }
    const line = archLine(o.w, o.rise, ARCH_STEPS);
    const rows = [0, 1].map((k) => line.map(([s, y]): P3 => {
      const p = at(o.s + s, top + y);
      return [p[0] + back[0] * k, p[1] + back[1] * k, p[2]];
    }));
    this.mesh.sheet(rows, (_, c) => [-line[c][0] * u[0], -line[c][0] * u[1], -line[c][1] - 0.2], sides);
  }

  /** The solid of a wall between depths b0..b1 (or a0..a1 for a side wall): boxes round its openings. */
  wallSolid(r: Rect, along: 'a' | 'b', d0: number, d1: number, openings: readonly Opening[]): void {
    const put = (s0: number, s1: number, y0: number, y1: number): void => {
      if (along === 'a') this.solid(s0, s1, d0, d1, y0, y1, true);
      else this.solid(d0, d1, s0, s1, y0, y1, true);
    };
    for (const c of cutHoles(r, openings.map((o) => ({ s0: o.s - o.w / 2, s1: o.s + o.w / 2, t0: o.y0, t1: o.y1 })))) put(c.s0, c.s1, c.t0, c.t1);
    for (const o of openings) if (o.rise) this.archSolid(o, put);
  }

  /** Boxes that follow the curve over an opening. */
  archSolid(o: Opening, put: (s0: number, s1: number, y0: number, y1: number) => void): void {
    const rise = o.rise as number;
    const line = archLine(o.w, rise, 40);
    const spring = o.y1 - rise;
    for (let k = 0; k < ARCH_SOLIDS; k++) {
      const [y0, y1] = [(rise * k) / ARCH_SOLIDS, (rise * (k + 1)) / ARCH_SOLIDS];
      const mid = (y0 + y1) / 2;
      const at = line.filter(([s, y]) => s >= 0 && y >= mid);
      const half = at.length ? Math.max(...at.map(([s]) => s)) : 0;
      put(o.s - o.w / 2, o.s - half, spring + y0, spring + y1);
      put(o.s + half, o.s + o.w / 2, spring + y0, spring + y1);
    }
  }

  floor(r: Room, f: Finish, holes: readonly Rect[] = [], y = r.y0): void {
    this.flat(r, y, 1, f, holes);
  }

  ceiling(r: Room, f: Finish, holes: readonly Rect[] = [], y = r.y1): void {
    this.flat(r, y, -1, f, holes);
  }

  private flat(r: Room, y: number, up: 1 | -1, f: Finish, holes: readonly Rect[]): void {
    this.mesh.plane([r.a0, r.b0, y], [r.a1 - r.a0, 0, 0], [0, r.b1 - r.b0, 0], [0, 0, up], f, { holes: holes.map((h) => ({ s0: h.s0 - r.a0, s1: h.s1 - r.a0, t0: h.t0 - r.b0, t1: h.t1 - r.b0 })), uv0: [r.a0, r.b0] });
  }

  /** A moulding along a wall of the room, broken where openings cross it. */
  run(r: Room, w: Wall, profile: readonly P2[], y: number, f: Finish, openings: readonly Opening[] = [], layer: Layer = 'fit', gap = 0): void {
    const [s0, s1] = Kit.span(r, w);
    const top = y + Math.max(...profile.map((p) => p[1]));
    const low = y + Math.min(...profile.map((p) => p[1]));
    const cuts = openings.filter((o) => o.y0 < top - 1e-6 && o.y1 > low + 1e-6).map((o): [number, number] => [o.s - o.w / 2 - gap, o.s + o.w / 2 + gap]).sort((p, q) => p[0] - q[0]);
    let from = s0;
    for (const [c0, c1] of [...cuts, [s1, s1] as [number, number]]) {
      if (c0 > from + 0.02) this.strip(this.on(r, w, from, 0, y), this.on(r, w, c0, 0, y), Kit.into(w), profile, f, layer, from > s0, c0 < s1);
      from = Math.max(from, c1);
    }
  }

  /**
   * A moulding round a whole room, mitred at every corner. `ring`: its corners, the room on the left;
   * `cuts[i]`: where openings break it along the side from corner i (in a or b).
   */
  round(ring: readonly P2[], cuts: readonly (readonly (readonly [number, number])[])[], y: number, profile: readonly P2[], f: Finish, layer: Layer = 'fit'): void {
    let line: P3[] = [[ring[0][0], ring[0][1], y]];
    let cutStart = false;
    const end = (cutEnd: boolean): void => {
      const [p, q] = [line[0], line[line.length - 1]];
      if (line.length > 1 && (line.length > 2 || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.02)) {
        this.mesh.moulding(profile, line, 1, f, { layer, smooth: true });
        if (cutStart) this.cap(p, line[1], profile, f, layer, 1);
        if (cutEnd) this.cap(q, line[line.length - 2], profile, f, layer, -1);
      }
    };
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const k = Math.abs(q[0] - p[0]) > 1e-6 ? 0 : 1;
      const up = q[k] > p[k];
      const on = (v: number): P3 => (k ? [p[0], v, y] : [v, p[1], y]);
      const inside = (v: number): number => Math.min(Math.max(p[k], q[k]), Math.max(Math.min(p[k], q[k]), v));
      for (const [c0, c1] of [...cuts[i]].sort((u, v) => (up ? u[0] - v[0] : v[0] - u[0]))) {
        const [from, to] = up ? [inside(c0), inside(c1)] : [inside(c1), inside(c0)];
        const last = line[line.length - 1];
        const to0 = on(from);
        if (Math.hypot(to0[0] - last[0], to0[1] - last[1]) > 1e-6) line.push(to0);
        end(true);
        line = [on(to)];
        cutStart = true;
      }
      const last = line[line.length - 1];
      if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-6) line.push([q[0], q[1], y]);
    });
    end(false);
  }

  /** Closes the end of a moulding at `e`; `on`: the next point along it, `way` +1 if that is forward. */
  private cap(e: P3, on: P3, profile: readonly P2[], f: Finish, layer: Layer, way: 1 | -1): void {
    const l = Math.hypot(on[0] - e[0], on[1] - e[1]);
    const d: P3 = [(on[0] - e[0]) / l, (on[1] - e[1]) / l, 0];
    const into: P2 = [-d[1] * way, d[0] * way];
    const pts = profile.map(([o, y]): P3 => [e[0] + into[0] * o, e[1] + into[1] * o, e[2] + y]);
    // (a fan from the wall: the profiles are never deeply hollow)
    const mid: P3 = [e[0], e[1], e[2] + (profile[0][1] + profile[profile.length - 1][1]) / 2];
    for (let i = 0; i + 1 < pts.length; i++) this.mesh.face([mid, pts[i], pts[i + 1]], [-d[0], -d[1], 0], f, [[0, 0], [0.01, 0], [0.01, 0.01]], layer);
  }

  /** A moulding from p to q on a wall that faces `into`; its ends closed where they show. */
  strip(p: P3, q: P3, into: P3, profile: readonly P2[], f: Finish, layer: Layer = 'fit', capP = true, capQ = true): void {
    const way: P3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const left = -way[1] * into[0] + way[0] * into[1] > 0;
    this.mesh.moulding(profile, [p, q], left ? 1 : -1, f, { layer, smooth: true });
    for (const [show, e, s] of [[capP, p, -1], [capQ, q, 1]] as const) {
      if (!show) continue;
      // (a fan from the wall: the profiles are never deeply hollow)
      const pts = profile.map(([d, y]): P3 => [e[0] + into[0] * d, e[1] + into[1] * d, e[2] + y]);
      const l = Math.hypot(way[0], way[1], way[2]);
      const out = way.map((v) => (v / l) * s);
      const mid: P3 = [e[0], e[1], e[2] + (profile[0][1] + profile[profile.length - 1][1]) / 2];
      for (let i = 0; i + 1 < pts.length; i++) this.mesh.face([mid, pts[i], pts[i + 1]], out, f, [[0, 0], [0.01, 0], [0.01, 0.01]], layer);
    }
  }

  /** A flat board framing an opening on the room's side: two uprights and a head, with a bead on the inner edge. */
  casing(r: Room, w: Wall, o: Opening, f: Finish, wide = 0.09, deep = 0.022, foot = o.y0): void {
    const into = Kit.into(w);
    const at = (s: number, y: number): P3 => this.on(r, w, s, 0, y);
    // from the opening outwards: a bead, a flat, a raised back edge
    const profile: P2[] = [[0, 0], [deep * 0.7, 0.002], [deep * 0.62, 0.016], [deep * 0.72, wide * 0.72], [deep * 1.1, wide * 0.8], [deep * 1.1, wide], [0, wide]];
    const u = Kit.along(w);
    const [s0, s1] = [o.s - o.w / 2, o.s + o.w / 2];
    const top = o.y1 - (o.rise ?? 0);
    const line: P3[] = [at(s0, foot), at(s0, top)];
    if (o.rise) for (const [s, y] of archLine(o.w, o.rise, ARCH_STEPS).slice(1, -1)) line.push(at(o.s + s, top + y));
    line.push(at(s1, top), at(s1, foot));
    this.frame(line, into, u, profile, f);
  }

  /** A profile ([out from the wall, away from the opening]) carried round an opening, mitred at its corners. */
  frame(line: readonly P3[], into: P3, u: P3, profile: readonly P2[], f: Finish, layer: Layer = 'fit'): void {
    const flat = line.map((p): P2 => [p[0] * u[0] + p[1] * u[1], p[2]]);
    const n = line.length;
    const legs = Array.from({ length: n - 1 }, (_, i): P2 => {
      const [dx, dy] = [flat[i + 1][0] - flat[i][0], flat[i + 1][1] - flat[i][1]];
      const l = Math.hypot(dx, dy);
      return [dx / l, dy / l];
    });
    // away from the opening: to the left of the way round (up the low side, over, down)
    const away = (d: P2): P2 => [-d[1], d[0]];
    const mitre = flat.map((_, i): P2 => {
      const [p, q] = [legs[Math.max(0, i - 1)], legs[Math.min(n - 2, i)]];
      const [a, b] = [away(p), away(q)];
      const m: P2 = [a[0] + b[0], a[1] + b[1]];
      const k = 2 / (m[0] * m[0] + m[1] * m[1]);
      return [m[0] * k, m[1] * k];
    });
    let run = 0;
    for (let i = 0; i + 1 < n; i++) {
      const len = Math.hypot(flat[i + 1][0] - flat[i][0], flat[i + 1][1] - flat[i][1]);
      const at = (j: number, k: number): P3 => {
        const [d, e] = profile[k];
        const [ms, mt] = mitre[j];
        return [line[j][0] + into[0] * d + u[0] * ms * e, line[j][1] + into[1] * d + u[1] * ms * e, line[j][2] + mt * e];
      };
      const [as, at2] = away(legs[i]);
      let over = 0;
      for (let k = 0; k + 1 < profile.length; k++) {
        const [dd, de] = [profile[k + 1][0] - profile[k][0], profile[k + 1][1] - profile[k][1]];
        const l = Math.hypot(dd, de);
        if (l < 1e-6) continue;
        // the profile runs from the opening outwards, so what shows is out from the wall
        const [nd, ne] = [de / l, -dd / l];
        const out = [into[0] * nd + u[0] * as * ne, into[1] * nd + u[1] * as * ne, at2 * ne];
        this.mesh.face([at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], out, f, [[run, over], [run + len, over], [run + len, over + l], [run, over + l]], layer);
        over += l;
      }
      run += len;
    }
  }
}

/** The two corners between a rectangle and the curve under it, as thin triangles [along from the centre, up from the spring]. */
export function spandrels(o: Opening): P2[][] {
  const line = archLine(o.w, o.rise as number, ARCH_STEPS);
  const out: P2[][] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const corner: P2 = [i < ARCH_STEPS / 2 ? -o.w / 2 : o.w / 2, o.rise as number];
    out.push([corner, line[i], line[i + 1]]);
  }
  // (the middle is where the two fans meet)
  return out.filter((c) => {
    const [p, q, r] = c;
    return Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) > 1e-9;
  });
}

/** Profiles, [out from the wall, up], from the bottom up. */
export const PROFILE = {
  skirting: [[0, 0], [0.018, 0], [0.018, 0.085], [0.014, 0.093], [0.014, 0.1], [0.008, 0.112], [0, 0.118]],
  /** Stone, for halls and wet rooms. */
  tileSkirting: [[0, 0], [0.012, 0], [0.012, 0.095], [0.009, 0.1], [0, 0.1]],
  dado: [[0, 0], [0.012, 0.004], [0.018, 0.018], [0.026, 0.028], [0.026, 0.04], [0.016, 0.05], [0.008, 0.056], [0, 0.06]],
  /** The painted line, or the row of rounded tiles, along the top of a wall's lower part. */
  line: [[0, 0], [0.004, 0.001], [0.004, 0.023], [0, 0.024]],
  capTile: [[0, 0], [0.012, 0.002], [0.016, 0.012], [0.016, 0.028], [0.01, 0.038], [0, 0.042]],
  picture: [[0, 0], [0.01, 0.006], [0.02, 0.02], [0.014, 0.032], [0, 0.036]],
  /** Plaster cornice: up the wall, a hollow, out to the ceiling (its top at 0). */
  cornice: [[0, -0.17], [0.014, -0.166], [0.018, -0.15], [0.018, -0.14], [0.028, -0.13], [0.034, -0.105], [0.05, -0.078], [0.076, -0.056], [0.106, -0.046], [0.106, -0.034], [0.122, -0.026], [0.13, -0.012], [0.13, 0]],
  smallCornice: [[0, -0.075], [0.01, -0.07], [0.016, -0.045], [0.032, -0.024], [0.056, -0.014], [0.062, 0]],
} as const satisfies Record<string, readonly P2[]>;

export const WHITE = finish('smooth', 0xefebe1, 0.42);

/** Tells the baker that daylight comes in here. */
export function skylight(k: Kit, r: Room, w: Wall, o: Opening, t: number): void {
  const u = Kit.along(w);
  k.mesh.portal(k.on(r, w, o.s - o.w / 2, -t - 0.01, o.y0), [u[0] * o.w, u[1] * o.w, 0], [0, 0, o.y1 - o.y0], Kit.into(w));
}
