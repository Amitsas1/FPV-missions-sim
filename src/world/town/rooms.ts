import type { Frame } from './frame';
import { type Rect, clipHoles, cutHoles } from './rects';

/**
 * What the insides of the houses are drawn with. Unlike the rest of the
 * town (meshData.ts), a room's light is worked out once, offline
 * (tools/houses): big faces have their own place on a picture of the light
 * (a chart), small things take the light of the air around them.
 *
 * Everything here is plain data in a building's own coordinates: a point is
 * [a, b, y], metres across the front, in from the front, and up.
 */
export type P3 = readonly [number, number, number];
export type P2 = readonly [number, number];

/** What things are made of: a layer of the picture sheet, how many metres it covers, and how it shines. */
export interface Stuff {
  layer: number;
  /** One copy of the picture covers this many metres: [across, up]. */
  tile: P2;
  roughness: number;
  metal?: number;
  /** How deep its bumps are, 0 to 1. */
  relief: number;
}

export const STUFF = {
  /** Smooth painted plaster: faint roller marks and hand-made waves. */
  paint: { layer: 0, tile: [2, 2], roughness: 0.62, relief: 0.35 },
  /** Lime-washed old plaster: trowel marks, flakes. */
  lime: { layer: 1, tile: [2.4, 2.4], roughness: 0.95, relief: 0.8 },
  /** Boards along `u`: long grain, no joints. */
  wood: { layer: 2, tile: [1.6, 0.4], roughness: 0.42, relief: 0.35 },
  /** Honed stone slabs, no joints: treads, sills, worktops. */
  slab: { layer: 3, tile: [1.6, 1.6], roughness: 0.45, relief: 0.2 },
  /** Squared stone blocks in courses. */
  ashlar: { layer: 4, tile: [2.1, 2.1], roughness: 0.92, relief: 0.75 },
  /** Old flagstones on the ground. */
  flags: { layer: 5, tile: [2.4, 2.4], roughness: 0.8, relief: 1 },
  /** Patterned cement tiles, 20 cm. */
  cement: { layer: 6, tile: [0.8, 0.8], roughness: 0.38, relief: 0.5 },
  /** White marble squares with thin black strips between. */
  marble: { layer: 7, tile: [1.2, 1.2], roughness: 0.16, relief: 0.3 },
  /** Speckled terrazzo tiles, 30 cm. */
  terrazzo: { layer: 8, tile: [1.2, 1.2], roughness: 0.3, relief: 0.4 },
  /** Small glazed wall tiles, 10 cm. */
  glaze: { layer: 9, tile: [0.8, 0.8], roughness: 0.12, relief: 0.7 },
  /** Woven cloth. */
  cloth: { layer: 10, tile: [0.5, 0.5], roughness: 0.95, relief: 0.6 },
  /** Painted metal and plain smooth things. */
  smooth: { layer: 11, tile: [1, 1], roughness: 0.4, relief: 0 },
  iron: { layer: 11, tile: [1, 1], roughness: 0.5, metal: 0.6, relief: 0 },
  steel: { layer: 11, tile: [1, 1], roughness: 0.28, metal: 1, relief: 0 },
  brass: { layer: 11, tile: [1, 1], roughness: 0.25, metal: 1, relief: 0 },
  /** A lamp's glass: shines by itself. */
  glow: { layer: 11, tile: [1, 1], roughness: 0.5, relief: 0 },
  // Printed pages (public/textures/prints, drawn by tools/houses/prints): `uv` is the place on the page itself,
  // 0 to 1, across and down.
  /** Rugs, kilims, embroidery, bedspreads. */
  rug: { layer: 12, tile: [1, 1], roughness: 1, relief: 0.5 },
  /** Pictures, book spines, plates, faces of clocks and radios. */
  home: { layer: 13, tile: [1, 1], roughness: 0.6, relief: 0 },
  /** The faces of kitchen things, tins and packets of a kitchen. */
  kitchen: { layer: 14, tile: [1, 1], roughness: 0.4, relief: 0 },
  /** Bottle labels, cards, boards for games, the coffee house's pictures. */
  cafe: { layer: 15, tile: [1, 1], roughness: 0.5, relief: 0 },
  /** A grocer's packets, tins, fruit and signs. */
  goods: { layer: 16, tile: [1, 1], roughness: 0.5, relief: 0 },
  /** Sacks, crates, machine plates: the cellars, the bakery, the building site. */
  works: { layer: 17, tile: [1, 1], roughness: 0.7, relief: 0 },
  /** Boards over the shops' doors, enamel numbers and street names. */
  signs: { layer: 18, tile: [1, 1], roughness: 0.45, relief: 0 },
} as const satisfies Record<string, Stuff>;

export type StuffName = keyof typeof STUFF;

/** The printed pages: each a picture of its own. */
export const PAGES = ['rug', 'home', 'kitchen', 'cafe', 'goods', 'works', 'signs'] as const satisfies readonly StuffName[];
export const isPage = (s: StuffName): boolean => (PAGES as readonly string[]).includes(s);

/** How many layers the picture sheet has. */
export const LAYERS = Math.max(...Object.values(STUFF).map((s) => s.layer)) + 1;

/** A material and its colour (the picture is multiplied by it). */
export interface Finish {
  stuff: StuffName;
  colour: number;
  /** Rougher or smoother than usual. */
  roughness?: number;
}

export const finish = (stuff: StuffName, colour = 0xffffff, roughness?: number): Finish => ({ stuff, colour, roughness });

/** Which mesh a face goes in: the rooms themselves, or the small things in them (not drawn from afar). */
export type Layer = 'shell' | 'fit';

export interface RoomFace {
  /** Corners in order round the edge (convex), in the building's own x, y, z. */
  points: number[][];
  /** One for the face, or one per corner where it is round. */
  normals: number[][];
  uv: [number, number][];
  finish: Finish;
  layer: Layer;
  /** Its chart and each corner's place on it, metres; null: lit by the air around it. */
  chart: number | null;
  st: [number, number][];
}

/** Faces with less than this to a side are lit by the air around them, metres. */
const SMALL = 0.24;

const sub = (p: P3, q: P3): [number, number, number] => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const add = (p: P3, q: P3, k = 1): [number, number, number] => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const dot = (p: readonly number[], q: readonly number[]): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p: readonly number[], q: readonly number[]): [number, number, number] => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (p: readonly number[]): [number, number, number] => {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};
const lengthOf = (p: P3): number => Math.hypot(p[0], p[1], p[2]);

export interface PlaneOptions {
  holes?: Rect[];
  /** Pieces to add on the same plane: corners measured from its own corner. */
  fill?: P2[][];
  layer?: Layer;
  /** Where on the picture the corner lies, metres. */
  uv0?: P2;
  /** The picture turned a quarter (boards running up). */
  turned?: boolean;
  /** Lit by the air around it, whatever its size. */
  loose?: boolean;
}

export interface BoxOptions {
  layer?: Layer;
  /** Width of the chamfer along every edge, metres. */
  bevel?: number;
  /** Sides left out: hidden against something. */
  skip?: readonly BoxSide[];
  loose?: boolean;
  uv0?: P2;
}
/** Sides of a box: low and high along a, b and y. */
export type BoxSide = 'a0' | 'a1' | 'b0' | 'b1' | 'y0' | 'y1';

/** A pane of glass: drawn see-through by itself, and solid. */
export interface Pane {
  /** Corners in the building's own x, y, z. */
  points: number[][];
  out: number[];
}

export class RoomMesh {
  readonly faces: RoomFace[] = [];
  /** Size of every chart, metres. */
  readonly charts: [number, number][] = [];
  /** Openings the sky looks in through: a corner, two edges, and the way in (own x, y, z). The baker aims its light at them. */
  readonly portals: { at: number[]; u: number[]; v: number[]; into: number[] }[] = [];

  /** Panes of glass, drawn see-through by themselves. */
  readonly panes: Pane[] = [];
  /** Where the light is wanted for things that are 3D models: a place and a direction each. */
  readonly stands: Spot[] = [];

  /** `into`: another mesh whose faces, charts and lamps this one adds to (a piece of furniture drawing in its own coordinates). */
  constructor(readonly frame: Pick<Frame, 'local' | 'dir'>, into?: RoomMesh) {
    if (!into) return;
    this.faces = into.faces;
    this.charts = into.charts;
    this.portals = into.portals;
    this.lamps = into.lamps;
    this.panes = into.panes;
    this.stands = into.stands;
  }

  /** Reserves a place `w` by `h` metres on the picture of the light. */
  chart(w: number, h: number): number {
    this.charts.push([w, h]);
    return this.charts.length - 1;
  }

  /** A lit lamp, for the baker: where its bulb is, how strong (watts, as Blender counts them), and its colour. */
  readonly lamps: { at: number[]; power: number; colour: number }[] = [];

  lamp(p: P3, power: number, colour = 0xffd29a): void {
    this.lamps.push({ at: this.frame.local(p[0], p[1], p[2]), power, colour });
  }

  portal(o: P3, u: P3, v: P3, into: P3): void {
    this.portals.push({ at: this.frame.local(o[0], o[1], o[2]), u: this.turn(u), v: this.turn(v), into: this.turn(into) });
  }

  /** A direction (da, db, dy) in the building's own x, y, z. */
  private turn(d: readonly number[]): number[] {
    const [x, z] = this.frame.dir(d[0], d[1]);
    return [x, d[2], z];
  }

  /**
   * A flat convex face facing `out`. `normals` (one per corner) makes it part
   * of something round.
   */
  face(points: P3[], out: readonly number[], f: Finish, uv: [number, number][], layer: Layer = 'shell', chart: number | null = null, st: [number, number][] = [], normals?: readonly (readonly number[])[]): void {
    const world = points.map((p) => this.frame.local(p[0], p[1], p[2]) as number[]);
    const n = this.turn(out);
    // corners always run counter-clockwise seen from the side it faces
    const m = [0, 0, 0];
    for (let i = 0; i < world.length; i++) {
      const [p, q] = [world[i], world[(i + 1) % world.length]];
      m[0] += (p[1] - q[1]) * (p[2] + q[2]);
      m[1] += (p[2] - q[2]) * (p[0] + q[0]);
      m[2] += (p[0] - q[0]) * (p[1] + q[1]);
    }
    if (Math.hypot(m[0], m[1], m[2]) < 1e-9) return;
    const flip = dot(m, n) < 0;
    const order = <T>(l: readonly T[]): T[] => (flip ? [...l].reverse() : [...l]);
    this.faces.push({
      points: order(world),
      normals: normals ? order(normals.map((v) => this.turn(v))) : [n],
      uv: order(uv),
      finish: f,
      layer,
      chart,
      st: order(st),
    });
  }

  /**
   * A flat rectangle from corner `o` along `u` and `v` (whole edges), facing
   * `out`, with rectangular holes (measured from the corner). One chart for
   * the whole of it, so no seams show in the light.
   */
  plane(o: P3, u: P3, v: P3, out: P3, f: Finish, opt: PlaneOptions = {}): void {
    const [w, h] = [lengthOf(u), lengthOf(v)];
    if (w < 1e-6 || h < 1e-6) return;
    const [du, dv] = [unit(u), unit(v)];
    const chart = opt.loose || Math.min(w, h) < SMALL ? null : this.chart(w, h);
    const [u0, v0] = opt.uv0 ?? [0, 0];
    for (const r of cutHoles({ s0: 0, s1: w, t0: 0, t1: h }, opt.holes ?? [])) {
      const st: [number, number][] = [[r.s0, r.t0], [r.s1, r.t0], [r.s1, r.t1], [r.s0, r.t1]];
      this.face(
        st.map(([s, t]) => add(add(o, du, s), dv, t)),
        out,
        f,
        st.map(([s, t]) => (opt.turned ? [t + v0, s + u0] : [s + u0, t + v0])),
        opt.layer,
        chart,
        chart === null ? [] : st,
      );
    }
    // the corners of the rectangular holes that are not open (over an arch)
    for (const corners of opt.fill ?? []) {
      const st = corners.map(([s, t]): [number, number] => [s, t]);
      this.face(st.map(([s, t]) => add(add(o, du, s), dv, t)), out, f, st.map(([s, t]) => (opt.turned ? [t + v0, s + u0] : [s + u0, t + v0])), opt.layer, chart, chart === null ? [] : st);
    }
  }

  /**
   * A wall `t` thick with its two faces and the insides of its holes:
   * from `o` along `u`, up `h`, thickness towards `out` from the near face.
   * `near`/`far`: what each face is finished with (null: not drawn).
   */
  wall(o: P3, u: P3, h: number, through: P3, near: Finish | null, far: Finish | null, reveal: Finish | null, holes: Rect[] = []): void {
    const w = lengthOf(u);
    const du = unit(u);
    const back = unit(through);
    const front: P3 = [-back[0], -back[1], -back[2]];
    const uv0: P2 = [Math.abs(du[0]) > 0.5 ? o[0] : o[1], o[2]];
    if (near) this.plane(o, u, [0, 0, h], front, near, { holes, uv0 });
    if (far) this.plane(add(o, through), u, [0, 0, h], back, far, { holes, uv0 });
    if (!reveal) return;
    const d = lengthOf(through);
    for (const r of clipHoles({ s0: 0, s1: w, t0: 0, t1: h }, holes)) {
      const at = (s: number, t: number): P3 => add(add(o, du, s), [0, 0, 1], t);
      const [sw, sh] = [r.s1 - r.s0, r.t1 - r.t0];
      const back1: P3 = [du[0], du[1], 0];
      if (r.s0 > 1e-6) this.plane(at(r.s0, r.t0), through, [0, 0, sh], back1, reveal, { loose: d < SMALL });
      if (r.s1 < w - 1e-6) this.plane(at(r.s1, r.t0), through, [0, 0, sh], [-du[0], -du[1], 0], reveal, { loose: d < SMALL });
      if (r.t0 > 1e-6) this.plane(at(r.s0, r.t0), [du[0] * sw, du[1] * sw, 0], through, [0, 0, 1], reveal, { loose: d < SMALL });
      if (r.t1 < h - 1e-6) this.plane(at(r.s0, r.t1), [du[0] * sw, du[1] * sw, 0], through, [0, 0, -1], reveal, { loose: d < SMALL });
    }
  }

  /** A box, its edges chamfered if `bevel`, its grain along its longest side. */
  box(a0: number, a1: number, b0: number, b1: number, y0: number, y1: number, f: Finish, opt: BoxOptions = {}): void {
    const lo = [Math.min(a0, a1), Math.min(b0, b1), Math.min(y0, y1)];
    const hi = [Math.max(a0, a1), Math.max(b0, b1), Math.max(y0, y1)];
    const size = hi.map((v, k) => v - lo[k]);
    const e = Math.min(opt.bevel ?? 0, ...size.map((s) => s / 2.5));
    const layer = opt.layer ?? 'fit';
    const names: [BoxSide, BoxSide][] = [['a0', 'a1'], ['b0', 'b1'], ['y0', 'y1']];
    const skip = new Set(opt.skip ?? []);
    const long = size.indexOf(Math.max(...size));
    // (where a side is left out, its neighbours run right up to what hides it)
    const cut = (k: number, side: 0 | 1): number => (skip.has(names[k][side]) ? 0 : e);
    for (let k = 0; k < 3; k++) {
      const [i, j] = [(k + 1) % 3, (k + 2) % 3];
      for (const side of [0, 1] as const) {
        if (skip.has(names[k][side])) continue;
        const o = [0, 0, 0];
        o[k] = side ? hi[k] : lo[k];
        o[i] = lo[i] + cut(i, 0);
        o[j] = lo[j] + cut(j, 0);
        const u = [0, 0, 0];
        const v = [0, 0, 0];
        // along the longest side the picture runs lengthwise
        const [p, q] = j === long || (i !== long && size[j] > size[i]) ? [j, i] : [i, j];
        u[p] = size[p] - cut(p, 0) - cut(p, 1);
        v[q] = size[q] - cut(q, 0) - cut(q, 1);
        const out = [0, 0, 0];
        out[k] = side ? 1 : -1;
        const uv0: P2 = opt.uv0 ?? [o[p], o[q]];
        this.plane(o as unknown as P3, u as unknown as P3, v as unknown as P3, out as unknown as P3, f, { layer, uv0, loose: opt.loose });
      }
    }
    if (e > 0) this.chamfers(lo, hi, e, f, layer, skip, names);
  }

  private chamfers(lo: number[], hi: number[], e: number, f: Finish, layer: Layer, skip: Set<BoxSide>, names: [BoxSide, BoxSide][]): void {
    const at = (k: number, side: number): number => (side ? hi[k] : lo[k]);
    const inward = (side: number): number => (side ? -e : e);
    for (let k = 0; k < 3; k++) {
      const [i, j] = [(k + 1) % 3, (k + 2) % 3];
      for (const si of [0, 1]) {
        for (const sj of [0, 1]) {
          if (skip.has(names[i][si]) || skip.has(names[j][sj])) continue;
          const p = (end: number, onI: boolean): P3 => {
            const q = [0, 0, 0];
            q[k] = at(k, end) + (skip.has(names[k][end]) ? 0 : inward(end));
            q[i] = at(i, si) + (onI ? 0 : inward(si));
            q[j] = at(j, sj) + (onI ? inward(sj) : 0);
            return q as unknown as P3;
          };
          const out = [0, 0, 0];
          out[i] = si ? Math.SQRT1_2 : -Math.SQRT1_2;
          out[j] = sj ? Math.SQRT1_2 : -Math.SQRT1_2;
          const len = hi[k] - lo[k];
          this.face([p(0, true), p(1, true), p(1, false), p(0, false)], out, f, [[0, 0], [len, 0], [len, e], [0, e]], layer);
        }
      }
    }
    for (const sa of [0, 1]) {
      for (const sb of [0, 1]) {
        for (const sy of [0, 1]) {
          if (skip.has(names[0][sa]) || skip.has(names[1][sb]) || skip.has(names[2][sy])) continue;
          const c = [at(0, sa), at(1, sb), at(2, sy)];
          const d = [inward(sa), inward(sb), inward(sy)];
          const pts = [0, 1, 2].map((k) => c.map((v, q) => (q === k ? v : v + d[q])) as unknown as P3);
          this.face(pts, d.map((v) => -Math.sign(v) / Math.sqrt(3)), f, [[0, 0], [e, 0], [0, e]], layer);
        }
      }
    }
  }

  /**
   * A moulding: `profile` ([out from the wall, up]) drawn along `path`,
   * whose corners are mitred. `side` is which way "out" points at each leg:
   * +1 to the left of the way walked (seen from above), -1 to the right.
   */
  moulding(profile: readonly P2[], path: readonly P3[], side: 1 | -1, f: Finish, opt: { closed?: boolean; layer?: Layer; smooth?: boolean; mapped?: boolean } = {}): void {
    const n = path.length;
    const legs = opt.closed ? n : n - 1;
    const dir = Array.from({ length: legs }, (_, i) => unit(sub(path[(i + 1) % n], path[i])));
    const left = (d: P3): P3 => [-d[1] * side, d[0] * side, 0];
    /** Which way (and how far) the profile's "out" goes at corner i. */
    const mitre = (i: number): P3 => {
      const before = opt.closed || i > 0 ? left(dir[(i - 1 + legs) % legs]) : null;
      const after = opt.closed || i < n - 1 ? left(dir[i % legs]) : null;
      if (!before || !after) return (before ?? after) as P3;
      const m = unit(add(before, after));
      const k = 1 / Math.max(0.2, dot(m, after));
      return [m[0] * k, m[1] * k, 0];
    };
    const along = [0];
    for (let i = 0; i < legs; i++) along.push(along[i] + lengthOf(sub(path[(i + 1) % n], path[i])));
    const across = [0];
    for (let k = 0; k + 1 < profile.length; k++) across.push(across[k] + Math.hypot(profile[k + 1][0] - profile[k][0], profile[k + 1][1] - profile[k][1]));
    const total = across[across.length - 1];
    const normalOf = (k: number): P2 => {
      const [p, q] = [profile[k], profile[k + 1]];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
    };
    for (let i = 0; i < legs; i++) {
      const [m0, m1] = [mitre(i), mitre((i + 1) % n)];
      const out = left(dir[i]);
      const len = along[i + 1] - along[i];
      const chart = opt.mapped && len > SMALL && total > 0.1 ? this.chart(len, total) : null;
      const at = (end: 0 | 1, k: number): P3 => add(add(end ? path[(i + 1) % n] : path[i], end ? m1 : m0, profile[k][0]), [0, 0, 1], profile[k][1]);
      for (let k = 0; k + 1 < profile.length; k++) {
        const flat = normalOf(k);
        const turn = (q: P2): number[] => [out[0] * q[0], out[1] * q[0], q[1]];
        const round = (at: number): P2 => {
          if (!opt.smooth) return flat;
          const other = at === k ? k - 1 : k + 1;
          if (other < 0 || other + 1 >= profile.length) return flat;
          const o = normalOf(other);
          // (a real edge stays an edge)
          if (o[0] * flat[0] + o[1] * flat[1] < 0.5) return flat;
          const l = Math.hypot(o[0] + flat[0], o[1] + flat[1]);
          return [(o[0] + flat[0]) / l, (o[1] + flat[1]) / l];
        };
        const [n0, n1] = [turn(round(k)), turn(round(k + 1))];
        const st: [number, number][] = [[0, across[k]], [len, across[k]], [len, across[k + 1]], [0, across[k + 1]]];
        this.face([at(0, k), at(1, k), at(1, k + 1), at(0, k + 1)], turn(flat), f, st.map(([s, t]) => [s + along[i], t]), opt.layer ?? 'fit', chart, chart === null ? [] : st, [n0, n0, n1, n1]);
      }
    }
  }

  /** A flat shape (convex corners [s, t] in the plane of `u` and `v` from `o`) with thickness `d` along `out`: both faces and the edge. */
  plate(o: P3, u: P3, v: P3, corners: readonly P2[], d: number, f: Finish, opt: { layer?: Layer; back?: boolean; edge?: Finish } = {}): void {
    const out = unit(cross(u, v));
    const at = (c: P2, k: number): P3 => add(add(add(o, u, c[0]), v, c[1]), out, k);
    const layer = opt.layer ?? 'fit';
    const w = Math.max(...corners.map((c) => c[0])) - Math.min(...corners.map((c) => c[0]));
    const h = Math.max(...corners.map((c) => c[1])) - Math.min(...corners.map((c) => c[1]));
    const low: P2 = [Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1]))];
    const uv = corners.map((c): [number, number] => [c[0], c[1]]);
    const st = corners.map((c): [number, number] => [c[0] - low[0], c[1] - low[1]]);
    const big = Math.min(w, h) >= SMALL;
    const one = big ? this.chart(w, h) : null;
    this.face(corners.map((c) => at(c, d)), out, f, uv, layer, one, big ? st : []);
    if (opt.back !== false) {
      const two = big ? this.chart(w, h) : null;
      this.face(corners.map((c) => at(c, 0)), out.map((x) => -x), f, uv, layer, two, big ? st : []);
    }
    // (corners may run either way round)
    let turn = 0;
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % corners.length];
      turn += p[0] * q[1] - q[0] * p[1];
    });
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % corners.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const [ns, nt] = [((q[1] - p[1]) / l) * Math.sign(turn), (-(q[0] - p[0]) / l) * Math.sign(turn)];
      const n = add([u[0] * ns, u[1] * ns, u[2] * ns], v, nt);
      this.face([at(p, 0), at(q, 0), at(q, d), at(p, d)], n, opt.edge ?? f, [[0, 0], [l, 0], [l, d], [0, d]], layer);
    });
  }

  /** A round bar along `path`, `r` thick (radius). */
  tube(path: readonly P3[], r: number, f: Finish, sides = 8, layer: Layer = 'fit', caps = true): void {
    const n = path.length;
    const way = path.map((_, i) => unit(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)])));
    // one side direction carried along the bar, so it does not twist
    let side = unit(cross(way[0], Math.abs(way[0][2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    const rings = path.map((p, i) => {
      side = unit(add(side, way[i], -dot(side, way[i])));
      const other = cross(way[i], side);
      return Array.from({ length: sides }, (_, k) => {
        const t = (2 * Math.PI * k) / sides;
        const d: P3 = [side[0] * Math.cos(t) + other[0] * Math.sin(t), side[1] * Math.cos(t) + other[1] * Math.sin(t), side[2] * Math.cos(t) + other[2] * Math.sin(t)];
        return { d, p: add(p, d, r) };
      });
    });
    let run = 0;
    for (let i = 0; i + 1 < n; i++) {
      const len = lengthOf(sub(path[i + 1], path[i]));
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const [p, q, s, t] = [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]];
        const wide = (2 * Math.PI * r) / sides;
        this.face([p.p, q.p, s.p, t.p], unit(add(add(add(p.d, q.d), s.d), t.d)), f, [[run, k * wide], [run, (k + 1) * wide], [run + len, (k + 1) * wide], [run + len, k * wide]], layer, null, [], [p.d, q.d, s.d, t.d]);
      }
      run += len;
    }
    if (!caps) return;
    for (const [i, s] of [[0, -1], [n - 1, 1]] as const) this.face(rings[i].map((c) => c.p), way[i].map((x) => x * s), f, rings[i].map((c): [number, number] => [c.d[0] * r, c.d[1] * r]), layer);
  }

  /** Something turned on a lathe about the upright through (a, b): `profile` is [radius, height] from the bottom up. */
  lathe(a: number, b: number, y: number, profile: readonly P2[], f: Finish, sides = 16, layer: Layer = 'fit', smooth = true): void {
    let run = 0;
    const seg = (k: number): P2 => {
      const [p, q] = [profile[k], profile[k + 1]];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
    };
    for (let k = 0; k + 1 < profile.length; k++) {
      const [[r0, y0], [r1, y1]] = [profile[k], profile[k + 1]];
      const len = Math.hypot(r1 - r0, y1 - y0);
      if (len < 1e-6) continue;
      const own = seg(k);
      const blend = (o: number): P2 => {
        if (!smooth || o < 0 || o + 1 >= profile.length) return own;
        const q = seg(o);
        if (q[0] * own[0] + q[1] * own[1] < 0.6) return own;
        const l = Math.hypot(q[0] + own[0], q[1] + own[1]);
        return [(q[0] + own[0]) / l, (q[1] + own[1]) / l];
      };
      const [low, high] = [blend(k - 1), blend(k + 1)];
      for (let i = 0; i < sides; i++) {
        const spin = (j: number): P2 => [Math.cos((2 * Math.PI * j) / sides), Math.sin((2 * Math.PI * j) / sides)];
        const [c0, c1, cm] = [spin(i), spin(i + 1), spin(i + 0.5)];
        const at = (c: P2, r: number, h: number): P3 => [a + c[0] * r, b + c[1] * r, y + h];
        const nn = (c: P2, q: P2): number[] => [c[0] * q[0], c[1] * q[0], q[1]];
        const wide = 2 * Math.PI * Math.max(r0, r1);
        const [u0, u1] = [(wide * i) / sides, (wide * (i + 1)) / sides];
        const ring: [P3, number[], [number, number]][] = [
          [at(c0, r0, y0), nn(c0, low), [u0, run]],
          [at(c1, r0, y0), nn(c1, low), [u1, run]],
          [at(c1, r1, y1), nn(c1, high), [u1, run + len]],
          [at(c0, r1, y1), nn(c0, high), [u0, run + len]],
        ];
        if (r0 < 1e-5) ring.splice(1, 1);
        else if (r1 < 1e-5) ring.splice(2, 1);
        this.face(ring.map((q) => q[0]), nn(cm, own), f, ring.map((q) => q[2]), layer, null, [], ring.map((q) => q[1]));
      }
      run += len;
    }
  }

  /**
   * A curved sheet: rows of points (all rows as long), smooth, facing the
   * side `out` points to; one chart for all of it. For vaults and arches.
   */
  sheet(rows: readonly (readonly P3[])[], out: (row: number, col: number) => readonly number[], f: Finish, layer: Layer = 'shell'): void {
    const [n, m] = [rows.length, rows[0].length];
    const down = [0];
    for (let i = 1; i < n; i++) down.push(down[i - 1] + Math.max(...rows[i].map((p, k) => lengthOf(sub(p, rows[i - 1][k])))));
    const over = [0];
    for (let k = 1; k < m; k++) over.push(over[k - 1] + Math.max(...rows.map((r) => lengthOf(sub(r[k], r[k - 1])))));
    const [w, h] = [over[m - 1], down[n - 1]];
    const chart = Math.min(w, h) < SMALL ? null : this.chart(w, h);
    const normal = rows.map((row, i) =>
      row.map((_, k) => {
        const du = sub(rows[i][Math.min(m - 1, k + 1)], rows[i][Math.max(0, k - 1)]);
        const dv = sub(rows[Math.min(n - 1, i + 1)][k], rows[Math.max(0, i - 1)][k]);
        const c = cross(du, dv);
        const want = out(i, k);
        if (Math.hypot(...c) < 1e-9) return unit(want);
        const u = unit(c);
        return dot(u, want) < 0 ? ([-u[0], -u[1], -u[2]] as [number, number, number]) : u;
      }),
    );
    for (let i = 0; i + 1 < n; i++) {
      for (let k = 0; k + 1 < m; k++) {
        const cells: [number, number][] = [[i, k], [i, k + 1], [i + 1, k + 1], [i + 1, k]];
        const st = cells.map(([r, c]): [number, number] => [over[c], down[r]]);
        const ns = cells.map(([r, c]) => normal[r][c]);
        const pts = cells.map(([r, c]) => rows[r][c]);
        // two triangles: the four corners need not lie flat
        for (const t of [[0, 1, 2], [0, 2, 3]]) {
          this.face(t.map((q) => pts[q]), unit(ns.reduce((s: P3, v) => add(s, v), [0, 0, 0] as P3)), f, t.map((q) => st[q]), layer, chart, chart === null ? [] : t.map((q) => st[q]), t.map((q) => ns[q]));
        }
      }
    }
  }
}

/** Where every house's charts lie on the one picture of the light. */
export interface Atlas {
  width: number;
  height: number;
  /** Points of the picture to a metre. */
  density: number;
  /** For each house, for each of its charts: its corner on the picture, in points. */
  places: [number, number][][];
}

/** Points left free round every chart, so neighbours never bleed into each other. */
export const GUTTER = 4;
const ATLAS = { width: 2048, height: 1024 };

/** Fits all the charts of all the houses on one picture, as finely as they will go. */
export function packAtlas(houses: readonly { charts: readonly [number, number][] }[], size = ATLAS): Atlas {
  const all = houses.flatMap((h, i) => h.charts.map(([w, d], k) => ({ i, k, w, d })));
  for (let density = 24; density > 2; density *= 0.985) {
    const boxes = all.map((c) => ({ ...c, pw: Math.ceil(c.w * density) + 1 + 2 * GUTTER, ph: Math.ceil(c.d * density) + 1 + 2 * GUTTER }));
    if (boxes.some((b) => b.pw > size.width || b.ph > size.height)) continue;
    // tallest first, in rows (the very first corner is kept black: see roomScene.ts)
    boxes.sort((p, q) => q.ph - p.ph || q.pw - p.pw || p.i - q.i || p.k - q.k);
    const places: [number, number][][] = houses.map((h) => h.charts.map(() => [0, 0]));
    let [x, y, row] = [8, 0, Math.max(8, boxes[0]?.ph ?? 0)];
    let fits = true;
    for (const b of boxes) {
      if (x + b.pw > size.width) {
        x = 0;
        y += row;
        row = b.ph;
      }
      if (y + b.ph > size.height) {
        fits = false;
        break;
      }
      places[b.i][b.k] = [x + GUTTER, y + GUTTER];
      x += b.pw;
    }
    if (fits) return { ...size, density, places };
  }
  throw new Error('the rooms do not fit on the picture of the light');
}

/** A face corner's place on the picture of the light, 0 to 1 (down the picture, as it is stored). */
export function lightPlace(atlas: Atlas, house: number, chart: number, st: readonly [number, number]): [number, number] {
  const [x, y] = atlas.places[house][chart];
  return [(x + 0.5 + st[0] * atlas.density) / atlas.width, (y + 0.5 + st[1] * atlas.density) / atlas.height];
}

/** A place where the light of the air is worked out, for the small things round it: [point, direction] in the building's own coordinates. */
export type Spot = [number[], number[]];

/** Small things this near each other, facing the same way, share their light, metres. */
const SPOT = 0.14;
/** The directions told apart (a cube's faces and its corners). */
const FACING: number[][] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ...[1, -1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => [x / Math.sqrt(3), y / Math.sqrt(3), z / Math.sqrt(3)]))),
];

/**
 * The spots of a house: for every face without a chart, which spot lights
 * each of its corners (`of[face][corner]`; faces with a chart have none).
 * The mesh's `stands` come last.
 */
export function spotsOf(mesh: RoomMesh): { spots: Spot[]; of: (number[] | null)[] } {
  const found = new Map<string, number>();
  const sum: { all: number[][]; n: number[] }[] = [];
  const of = mesh.faces.map((f) => {
    if (f.chart !== null) return null;
    // (a corner touches what it stands on: the light is taken a little way in, and off the face)
    const mid = [0, 1, 2].map((k) => f.points.reduce((s, p) => s + p[k], 0) / f.points.length);
    // (on a big face the corners count for less: its whole width takes their light)
    const wide = Math.sqrt(Math.max(...f.points.map((p) => (p[0] - mid[0]) ** 2 + (p[1] - mid[1]) ** 2 + (p[2] - mid[2]) ** 2)));
    const pull = 0.12 + 0.3 * Math.min(1, Math.max(0, (wide - 0.05) / 0.2));
    return f.points.map((p, i) => {
      const n = f.normals[f.normals.length > 1 ? i : 0];
      let best = 0;
      let most = -2;
      FACING.forEach((d, k) => {
        const c = dot(d, n) + (k < 6 ? 0.03 : 0);
        if (c > most) [best, most] = [k, c];
      });
      const at = p.map((v, k) => v + (mid[k] - v) * pull + n[k] * 0.012);
      const key = `${best}/${p.map((v) => Math.round(v / SPOT)).join('/')}`;
      let id = found.get(key);
      if (id === undefined) {
        id = sum.length;
        found.set(key, id);
        sum.push({ all: [], n: [0, 0, 0] });
      }
      const s = sum[id];
      s.all.push(at);
      for (let k = 0; k < 3; k++) s.n[k] += n[k];
      return id;
    });
  });
  const spots = sum.map(({ all, n }): Spot => {
    const out = unit(n);
    const mid = [0, 1, 2].map((k) => all.reduce((s, p) => s + p[k], 0) / all.length);
    // (the middle of the points on something round is inside it, where it is dark: out to the furthest of them)
    const reach = all.reduce((most, p) => Math.max(most, (p[0] - mid[0]) * out[0] + (p[1] - mid[1]) * out[1] + (p[2] - mid[2]) * out[2]), 0);
    return [mid.map((v, k) => v + out[k] * reach), out];
  });
  return { spots: [...spots, ...mesh.stands], of };
}

/** Everything the light depends on, boiled down to one number: the baked light belongs to these rooms and no others. */
export function roomsKey(houses: readonly RoomMesh[]): string {
  let h = 2166136261;
  const eat = (v: number): void => {
    h = Math.imul(h ^ (Math.round(v * 1000) | 0), 16777619);
  };
  for (const m of houses) {
    eat(m.faces.length);
    for (const f of m.faces) {
      for (const p of f.points) p.forEach(eat);
      eat(f.finish.colour);
      eat(STUFF[f.finish.stuff].layer);
    }
    for (const s of m.stands) s.flat().forEach(eat);
  }
  return (h >>> 0).toString(16);
}
