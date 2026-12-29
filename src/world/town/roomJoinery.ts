import { type BoxSide, type Finish, type P2, type P3, type Pane, finish } from './rooms';
import { Kit, type Opening, type Room, type Wall, archLine } from './roomKit';

/** Windows, doors, stairs and railings (see roomKit.ts). */

/** The edges of joinery are planed off this much, metres; a rail runs this far into its uprights, or one could see in beside it. */
const BEVEL = 0.004;

/**
 * A window: a wooden frame set in the wall, and two glazed leaves standing
 * open into the room (or folded back against the wall). You fly through it.
 * Over an arched one's leaves is a fixed half-round light.
 */
export function openWindow(k: Kit, panes: Pane[], r: Room, w: Wall, o: Opening, deep: number, paint: Finish, opt: { folded?: boolean; bars?: number } = {}): void {
  const into = Kit.into(w);
  const u = Kit.along(w);
  const along = u[0] ? 'a' : 'b';
  // the frame: 5 cm of wood round the hole, half-way through the wall
  const t = 0.045;
  const back = deep * 0.42;
  const [s0, s1] = [o.s - o.w / 2, o.s + o.w / 2];
  const bar = (a0: number, a1: number, y0: number, y1: number, skip: readonly BoxSide[], d0 = -back - 0.06, d1 = -back): void => {
    const p = k.on(r, w, a0, d0, y0);
    const q = k.on(r, w, a1, d1, y1);
    k.mesh.box(p[0], q[0], p[1], q[1], y0, y1, paint, { bevel: BEVEL, skip });
    k.solid(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), y0, y1);
  };
  const ends: readonly BoxSide[] = [`${along}0`, `${along}1`];
  const spring = o.y1 - (o.rise ?? 0);
  bar(s0, s0 + t, o.y0, spring, ['y0', 'y1', `${along}0`]);
  bar(s1 - t, s1, o.y0, spring, ['y0', 'y1', `${along}1`]);
  bar(s0 + t - BEVEL, s1 - t + BEVEL, spring - t, spring, o.rise ? ends : [...ends, 'y1']);
  bar(s0 + t - BEVEL, s1 - t + BEVEL, o.y0, o.y0 + 0.03, [...ends, 'y0']);
  if (o.rise) fanlight(k, panes, r, w, o, -back - 0.03, paint);
  // the leaves
  const lw = (o.w - 2 * t) / 2 - 0.004;
  const [y0, y1] = [o.y0 + 0.036, spring - t - 0.004];
  const bars = opt.bars ?? Math.max(1, Math.round((y1 - y0) / 0.5) - 1);
  for (const side of [-1, 1] as const) {
    const hinge = side < 0 ? s0 + t : s1 - t;
    if (opt.folded) {
      // flat on the wall beside the window: hinged on the room's face
      const from = side < 0 ? s0 - 0.02 : s1 + 0.02;
      leaf(k, panes, (s, d, y) => k.on(r, w, from + side * s, 0.03 + d, y), along, into, lw, y0, y1, paint, bars);
    } else {
      // (it starts a little way in beside the frame: corner to corner, one could see out between them)
      leaf(k, panes, (s, d, y) => k.on(r, w, hinge - side * d, -back - 3 * BEVEL + s, y), along === 'a' ? 'b' : 'a', [-u[0] * side, -u[1] * side, 0], lw, y0, y1, paint, bars);
    }
  }
}

/** The fixed light in the top of an arched opening: a curved frame, spokes from the middle, glass between. `shut`: nobody ever sees its back. */
export function fanlight(k: Kit, panes: Pane[], r: Room, w: Wall, o: Opening, d: number, paint: Finish, shut = false): void {
  const rise = o.rise as number;
  const spring = o.y1 - rise;
  const at = (s: number, y: number, q: number): P3 => k.on(r, w, o.s + s, d + q, spring + y);
  const into = Kit.into(w);
  const outer = archLine(o.w - 0.004, rise, 12);
  const inner = archLine(o.w - 0.09, rise - 0.045, 12);
  const uv: [number, number][] = [[0, 0], [0.1, 0], [0.1, 0.045], [0, 0.045]];
  for (let i = 0; i < 12; i++) {
    for (const e of shut ? [-1] : [1, -1]) k.mesh.face([at(...outer[i], 0.024 * e), at(...outer[i + 1], 0.024 * e), at(...inner[i + 1], 0.024 * e), at(...inner[i], 0.024 * e)], [into[0] * e, into[1] * e, 0], paint, uv, 'fit');
    const [m0, m1] = [inner[i], inner[i + 1]];
    const u = Kit.along(w);
    k.mesh.face([at(...m0, 0.024), at(...m1, 0.024), at(...m1, -0.024), at(...m0, -0.024)], [-(m0[0] + m1[0]) * u[0], -(m0[0] + m1[0]) * u[1], -(m0[1] + m1[1])], paint, uv, 'fit');
  }
  // three spokes from a small hub
  const hub = 0.09;
  for (const a of [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]) {
    const [c, n] = [Math.cos(a), Math.sin(a)];
    const reach = inner.reduce((best, [s, y]) => Math.max(best, Math.abs(s * n - y * c) < 0.09 ? Math.hypot(s, y) : 0), 0.2);
    k.mesh.tube([at(hub * c, hub * n, 0), at(reach * c, reach * n, 0)], 0.011, paint, 4, 'fit', false);
  }
  k.mesh.tube(Array.from({ length: 7 }, (_, i) => at(hub * Math.cos((Math.PI * i) / 6), hub * Math.sin((Math.PI * i) / 6), 0)), 0.012, paint, 4, 'fit', false);
  panes.push({ points: [...inner].map(([s, y]) => at(s, y, 0)).map((p) => k.f.local(p[0], p[1], p[2])), out: [...k.f.dir(into[0], into[1])] });
  const [p, q] = [at(-o.w / 2, 0, -0.024), at(o.w / 2, 0, 0.024)];
  k.solid(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), spring, o.y1);
}

/** One glazed leaf: `at` gives the place of (along it, through it, up), `along` the way it lies, `face` the way it looks. */
function leaf(k: Kit, panes: Pane[], at: (s: number, d: number, y: number) => P3, along: 'a' | 'b', face: P3, w: number, y0: number, y1: number, f: Finish, bars: number): void {
  const [stile, thick] = [0.052, 0.034];
  const ends: readonly BoxSide[] = [`${along}0`, `${along}1`];
  const piece = (s0: number, s1: number, a: number, b: number, d0 = 0, d1 = thick, skip: readonly BoxSide[] = ends, bevel = BEVEL): void => {
    const [p, q] = [at(s0, d0, a), at(s1, d1, b)];
    k.mesh.box(p[0], q[0], p[1], q[1], a, b, f, { bevel, skip });
  };
  piece(0, stile, y0, y1, 0, thick, []);
  piece(w - stile, w, y0, y1, 0, thick, []);
  piece(stile - BEVEL, w - stile + BEVEL, y0, y0 + 0.08);
  piece(stile - BEVEL, w - stile + BEVEL, y1 - stile, y1);
  for (let i = 1; i <= bars; i++) {
    const y = y0 + 0.08 + ((y1 - stile - y0 - 0.08) * i) / (bars + 1);
    piece(stile - BEVEL, w - stile + BEVEL, y - 0.011, y + 0.011, 0.006, thick - 0.006, ends, 0);
  }
  const mid = thick / 2;
  const pts = [at(stile, mid, y0 + 0.08), at(w - stile, mid, y0 + 0.08), at(w - stile, mid, y1 - stile), at(stile, mid, y1 - stile)];
  panes.push({ points: pts.map((p) => k.f.local(p[0], p[1], p[2])), out: [...k.f.dir(face[0], face[1])] });
  // the catch
  const [p, q] = [at(w - 0.035, thick, (y0 + y1) / 2 - 0.05), at(w - 0.018, thick + 0.022, (y0 + y1) / 2 + 0.05)];
  k.mesh.box(p[0], q[0], p[1], q[1], p[2], q[2], BRASS);
  const [a, b] = [at(0, 0, y0), at(w, thick, y1)];
  k.solid(Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1]), y0, y1);
}

/** Stone steps, and the wooden rail beside them. */
export const TREAD = finish('slab', 0xe9dfca);
export const RISER = finish('slab', 0xf3ecdc, 0.7);
export const HANDRAIL = finish('wood', 0x7a4a2a, 0.35);

export const BRASS = finish('brass', 0xb08d4a, 0.3);
export const IRON = finish('iron', 0x2a2a2b, 0.5);

/**
 * A panelled door leaf standing open: `at(s, d, y)`: along it from the
 * hinge, through it, up. Two or three panels, a handle on both sides.
 */
export function doorLeaf(k: Kit, at: (s: number, d: number, y: number) => P3, w: number, y0: number, h: number, f: Finish, opt: { panes?: Pane[]; face?: P3; thick?: number; iron?: boolean } = {}): void {
  const thick = opt.thick ?? 0.044;
  const [o, e] = [at(0, 0, 0), at(1, 0, 0)];
  const ends: readonly BoxSide[] = Math.abs(e[0] - o[0]) > 0.5 ? ['a0', 'a1'] : ['b0', 'b1'];
  const all: readonly BoxSide[] = [...ends, 'y0', 'y1'];
  const piece = (s0: number, s1: number, a: number, b: number, d0: number, d1: number, bevel: number, g = f, skip: readonly BoxSide[] = [], grain?: 2): void => {
    const [p, q] = [at(s0, d0, a), at(s1, d1, b)];
    k.mesh.box(p[0], q[0], p[1], q[1], a, b, g, { bevel, skip, grain });
  };
  const stile = 0.105;
  const rails = [y0 + 0.008, y0 + 0.2, y0 + h * 0.42, y0 + h * 0.42 + 0.13, y0 + h - 0.11, y0 + h];
  piece(0, stile, rails[0], rails[5], 0, thick, BEVEL);
  piece(w - stile, w, rails[0], rails[5], 0, thick, BEVEL);
  for (const i of [0, 2, 4]) piece(stile - BEVEL, w - stile + BEVEL, rails[i], rails[i + 1], 0, thick, BEVEL, f, ends);
  for (const i of [1, 3]) {
    const [a, b] = [rails[i], rails[i + 1]];
    if (i === 3 && opt.panes) {
      const pts = [at(stile, thick / 2, a), at(w - stile, thick / 2, a), at(w - stile, thick / 2, b), at(stile, thick / 2, b)];
      opt.panes.push({ points: pts.map((p) => k.f.local(p[0], p[1], p[2])), out: [...k.f.dir((opt.face as P3)[0], (opt.face as P3)[1])] });
      piece(w / 2 - 0.012, w / 2 + 0.012, a - BEVEL, b + BEVEL, 0.008, thick - 0.008, 0, f, ['y0', 'y1']);
      piece(stile - BEVEL, w - stile + BEVEL, (a + b) / 2 - 0.012, (a + b) / 2 + 0.012, 0.0125, thick - 0.0125, 0, f, ends);
    } else {
      // a sunk panel with a raised field, its grain upright whatever its shape
      piece(stile - BEVEL, w - stile + BEVEL, a - BEVEL, b + BEVEL, thick * 0.32, thick * 0.68, 0, f, all, 2);
      piece(stile + 0.045, w - stile - 0.045, a + 0.045, b - 0.045, thick * 0.12, thick * 0.88, 0.01, f, [], 2);
    }
  }
  for (const d of [-1, 1]) {
    const y = y0 + 1.02;
    const s = w - stile / 2;
    const [d0, d1] = d < 0 ? [-0.006, 0] : [thick, thick + 0.006];
    piece(s - 0.018, s + 0.018, y - 0.1, y + 0.07, d0, d1, 0, BRASS);
    const out = d < 0 ? -0.05 : thick + 0.05;
    k.mesh.tube([at(s, d < 0 ? -0.006 : thick + 0.006, y), at(s, out, y), at(s - 0.11, out, y - 0.004)], 0.0085, BRASS, 5);
  }
  const [a, b] = [at(0, 0, y0), at(w, thick, y0 + h)];
  k.solid(Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1]), y0, y0 + h);
}

export interface Flight {
  /** Where the first riser stands: the corner of the flight on its left or right, and the floor's height. */
  a: number;
  b: number;
  y: number;
  /** The way it climbs, and its width to the side `over` (both unit steps along a or b). */
  way: P2;
  over: P2;
  width: number;
  steps: number;
  rise: number;
  going: number;
  /** Where its underside meets the floor, if that is lower than its first step. */
  base?: number;
  /** Flights with a wall on both sides have no open side. */
  open: 'far' | 'near' | 'none';
}

export const FLIGHT = { nosing: 0.025, tread: 0.04, slab: 0.17 };

/**
 * A stone stair: slabs with rounded noses on risers, on a sloping plastered
 * vault you can fly under. The last riser reaches the landing or floor above
 * (whose own slab makes the last tread).
 */
export function flight(k: Kit, s: Flight, tread: Finish, riser: Finish, under: Finish): void {
  const at = (run: number, over: number, y: number): P3 => [s.a + s.way[0] * run + s.over[0] * over, s.b + s.way[1] * run + s.over[1] * over, y];
  const way: P3 = [s.way[0], s.way[1], 0];
  const over: P3 = [s.over[0], s.over[1], 0];
  const back: P3 = [-way[0], -way[1], 0];
  const slope = s.rise / s.going;
  const down = FLIGHT.slab * Math.hypot(1, slope);
  // the underside's height under a point of the run (the floor stops it)
  const base = s.base ?? s.y;
  const sole = (run: number): number => Math.max(base, s.y + run * slope - down);
  const { nosing, tread: th } = FLIGHT;
  const nose: P2[] = [[-nosing + 0.006, -th], [-nosing, -th + 0.008], [-nosing, -0.012], [-nosing + 0.0035, -0.0035], [-nosing + 0.012, 0]];
  for (let i = 0; i < s.steps; i++) {
    const top = s.y + (i + 1) * s.rise;
    const run = i * s.going;
    const last = i === s.steps - 1;
    // the riser
    k.mesh.plane(at(run, 0, top - s.rise), [over[0] * s.width, over[1] * s.width, 0], [0, 0, s.rise - th], back, riser, { loose: true });
    // the tread and its nose (the top one belongs to the landing: only its nose)
    const deep = last ? 0 : s.going + 0.002;
    k.mesh.plane(at(run - nosing + 0.012, 0, top), [over[0] * s.width, over[1] * s.width, 0], [way[0] * (deep + nosing - 0.012), way[1] * (deep + nosing - 0.012), 0], [0, 0, 1], tread, { uv0: [i * 0.37, i * 0.61] });
    for (let q = 0; q + 1 < nose.length; q++) {
      const [p0, p1] = [nose[q], nose[q + 1]];
      const n = [p1[1] - p0[1], -(p1[0] - p0[0])];
      const l = Math.hypot(n[0], n[1]);
      const nn = [-way[0] * (n[0] / l), -way[1] * (n[0] / l), -n[1] / l];
      k.mesh.face([at(run + p0[0], 0, top + p0[1]), at(run + p0[0], s.width, top + p0[1]), at(run + p1[0], s.width, top + p1[1]), at(run + p1[0], 0, top + p1[1])], nn, tread, [[0, 0], [s.width, 0], [s.width, l], [0, l]], 'shell');
    }
    k.mesh.plane(at(run - nosing + 0.006, 0, top - th), [over[0] * s.width, over[1] * s.width, 0], [way[0] * (nosing - 0.006), way[1] * (nosing - 0.006), 0], [0, 0, -1], tread, { loose: true });
    // the open side: the stone's end, and the plastered side of the vault under it
    for (const o of [0, s.width]) {
      if (s.open === 'none' || (s.open === 'far') !== (o > 0)) continue;
      const sgn = o > 0 ? 1 : -1;
      const out: P3 = [over[0] * sgn, over[1] * sgn, 0];
      k.mesh.face([...nose.map(([d, y]) => at(run + d, o, top + y)), at(run + deep, o, top), at(run + deep, o, top - th)], out, tread, [...nose.map(([d, y]): [number, number] => [d, y]), [deep, 0], [deep, -th]]);
      if (last) continue;
      const [r0, r1] = [run, run + s.going];
      const [q0, q1] = [sole(r0), sole(r1)];
      const pts: P3[] = [at(r0, o, q0), at(r1, o, q1), at(r1, o, top - th), at(r0, o, top - th)];
      // (where the sloping sole meets the floor inside this step, the corner is there)
      const meets = (down + base - s.y) / slope;
      if (meets > r0 && meets < r1) pts.splice(1, 0, at(meets, o, base));
      k.mesh.face(pts, out, under, pts.map((p): [number, number] => [(p[0] - s.a) * s.way[0] + (p[1] - s.b) * s.way[1], p[2]]));
    }
    // what you hit
    if (!last) {
      const [p, q] = [at(run, 0, 0), at(run + s.going, s.width, 0)];
      k.solid(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), sole(run), top, true);
    }
  }
  // the sloping underside
  const [r0, r1] = [Math.max(0, (down + base - s.y) / slope), (s.steps - 1) * s.going];
  if (r1 <= r0) return;
  const [y0, y1] = [sole(r0), sole(r1)];
  k.mesh.plane(at(r0, 0, y0), [over[0] * s.width, over[1] * s.width, 0], [way[0] * (r1 - r0), way[1] * (r1 - r0), y1 - y0], [way[0] * slope, way[1] * slope, -1], under);
  // the end of the flight, up to the floor or landing it arrives at
  k.mesh.plane(at(r1, 0, y1), [over[0] * s.width, over[1] * s.width, 0], [0, 0, s.y + (s.steps - 1) * s.rise - y1], way, under);
}

/**
 * An iron railing with a wooden handrail along `path` (at the height of
 * the floor or the noses of the steps). Bars stand upright whatever the
 * slope; a stouter post at each end and turn.
 */
export function railing(k: Kit, path: readonly P3[], height: number, wood: Finish, opt: { gap?: number; posts?: boolean } = {}): void {
  const gap = opt.gap ?? 0.12;
  const top = path.map((p): P3 => [p[0], p[1], p[2] + height - 0.045]);
  for (let i = 0; i + 1 < path.length; i++) {
    const [p, q] = [path[i], path[i + 1]];
    const flat = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.round(flat / gap));
    const at = (t: number, y: number): P3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t + y];
    for (let j = 1; j < n; j++) {
      const [x, z, y] = at(j / n, 0);
      const r = 0.0065;
      k.mesh.box(x - r, x + r, z - r, z + r, y + 0.07, y + height - 0.06, IRON, { skip: ['y0', 'y1'] });
      if (j % 3 === 1) k.mesh.lathe(x, z, y + height * 0.52, [[0.006, -0.026], [0.019, 0], [0.006, 0.026]], IRON, 6);
    }
    k.mesh.tube([at(0, 0.07), at(1, 0.07)], 0.009, IRON, 6, 'fit', false);
    k.mesh.tube([at(0, height - 0.062), at(1, height - 0.062)], 0.009, IRON, 6, 'fit', false);
    // solid: a thin upright sheet, in steps where it slopes
    const parts = Math.max(1, Math.abs(q[2] - p[2]) < 0.01 ? 1 : Math.round(flat / 0.28));
    for (let j = 0; j < parts; j++) {
      const [e, g] = [at(j / parts, 0), at((j + 1) / parts, 0)];
      k.solid(Math.min(e[0], g[0]) - 0.015, Math.max(e[0], g[0]) + 0.015, Math.min(e[1], g[1]) - 0.015, Math.max(e[1], g[1]) + 0.015, Math.min(e[2], g[2]), Math.max(e[2], g[2]) + height);
    }
  }
  handrail(k, top, wood);
  if (opt.posts === false) return;
  for (const p of path) {
    k.mesh.box(p[0] - 0.014, p[0] + 0.014, p[1] - 0.014, p[1] + 0.014, p[2], p[2] + height - 0.045, IRON, { bevel: 0.003, skip: ['y0', 'y1'] });
    k.mesh.box(p[0] - 0.03, p[0] + 0.03, p[1] - 0.03, p[1] + 0.03, p[2], p[2] + 0.012, IRON, { bevel: 0.003, skip: ['y0'] });
  }
}

/** The square wooden post at a turn of the stairs that both rails run into. */
export function newel(k: Kit, a: number, b: number, y0: number, y1: number): void {
  const r = 0.05;
  k.mesh.box(a - r, a + r, b - r, b + r, y0, y1, HANDRAIL, { bevel: 0.006, skip: ['y0'] });
  k.solid(a - r, a + r, b - r, b + r, y0, y1);
}

/** A rounded wooden rail along `path` (its middle line), 5 cm wide. */
export function handrail(k: Kit, path: readonly P3[], wood: Finish): void {
  const ring: P2[] = [[-0.018, -0.02], [-0.026, -0.006], [-0.026, 0.006], [-0.02, 0.018], [-0.008, 0.024], [0.008, 0.024], [0.02, 0.018], [0.026, 0.006], [0.026, -0.006], [0.018, -0.02]];
  let run = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const [p, q] = [path[i], path[i + 1]];
    const flat = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const len = Math.hypot(flat, q[2] - p[2]);
    const [wx, wz] = [(q[0] - p[0]) / flat, (q[1] - p[1]) / flat];
    const side: P3 = [-wz, wx, 0];
    // each end runs on a little, so turns close
    const ends = [p, q].map((e, j): P3 => {
      const s = (j ? 1 : -1) * 0.024;
      return [e[0] + wx * s, e[1] + wz * s, e[2] + ((q[2] - p[2]) / flat) * s];
    });
    const up = [0, 0, 1];
    const at = (e: P3, c: P2): P3 => [e[0] + side[0] * c[0], e[1] + side[1] * c[0], e[2] + c[1]];
    const normal = (c: P2): number[] => {
      const l = Math.hypot(c[0], c[1] * 1.2);
      return [(side[0] * c[0]) / l, (side[1] * c[0]) / l, (up[2] * c[1] * 1.2) / l];
    };
    ring.forEach((c, j) => {
      const d = ring[(j + 1) % ring.length];
      const [n0, n1] = [normal(c), normal(d)];
      k.mesh.face([at(ends[0], c), at(ends[1], c), at(ends[1], d), at(ends[0], d)], [n0[0] + n1[0], n0[1] + n1[1], n0[2] + n1[2]], wood, [[run, j * 0.016], [run + len, j * 0.016], [run + len, (j + 1) * 0.016], [run, (j + 1) * 0.016]], 'fit', null, [], [n0, n0, n1, n1]);
    });
    for (const [e, s] of [[ends[0], -1], [ends[1], 1]] as const) k.mesh.face(ring.map((c) => at(e, c)), [wx * s, wz * s, 0], wood, ring.map((c): [number, number] => [c[0], c[1]]));
    run += len;
  }
}

/** An enamelled shade on a cord, a bulb under it. `y` is the ceiling it hangs from. */
export function pendant(k: Kit, a: number, b: number, y: number, drop: number, power: number, shade: Finish = finish('smooth', 0x2f4a3c, 0.3)): void {
  const m = k.mesh;
  const at = y - drop;
  m.lathe(a, b, y - 0.03, [[0, 0], [0.04, 0.004], [0.046, 0.02], [0.046, 0.03]], shade, 12);
  m.tube([[a, b, at + 0.15], [a, b, y - 0.03]], 0.004, IRON, 5, 'fit', false);
  m.lathe(a, b, at, [[0.17, 0], [0.165, 0.012], [0.12, 0.052], [0.05, 0.078], [0.028, 0.09], [0.026, 0.13], [0.008, 0.15]], shade, 20);
  m.lathe(a, b, at, [[0.026, 0.09], [0.048, 0.074], [0.118, 0.047], [0.163, 0.01], [0.17, 0]], finish('smooth', 0xf4efe4, 0.35), 20);
  bulb(k, a, b, at + 0.03, power);
  k.solid(a - 0.12, a + 0.12, b - 0.12, b + 0.12, at, at + 0.14);
}

/** A caged lamp on a wall: `out` is the way the wall faces. */
export function bulkhead(k: Kit, p: P3, out: P2, power: number): void {
  const m = k.mesh;
  const q = (d: number, s: number, y: number): P3 => [p[0] + out[0] * d - out[1] * s, p[1] + out[1] * d + out[0] * s, p[2] + y];
  const [c, e] = [q(0, -0.075, -0.11), q(0.035, 0.075, 0.11)];
  m.box(c[0], e[0], c[1], e[1], c[2], e[2], IRON, { bevel: 0.01 });
  const g = q(0.075, 0, 0);
  m.lathe(g[0], g[1], g[2], [[0, -0.085], [0.03, -0.078], [0.042, -0.05], [0.042, 0.05], [0.03, 0.078], [0, 0.085]], GLOW, 10);
  for (const s of [-0.03, 0.03]) m.tube([q(0.03, s * 1.9, 0.095), q(0.12, s, 0.075), q(0.13, s, 0), q(0.12, s, -0.075), q(0.03, s * 1.9, -0.095)], 0.004, IRON, 5);
  m.lamp(q(0.24, 0, 0), power);
  const [lo, hi] = [q(0, -0.075, -0.11), q(0.13, 0.075, 0.11)];
  k.solid(Math.min(lo[0], hi[0]), Math.max(lo[0], hi[0]), Math.min(lo[1], hi[1]), Math.max(lo[1], hi[1]), lo[2], hi[2]);
}

const GLOW = finish('glow', 0xffd9a0);

export function bulb(k: Kit, a: number, b: number, y: number, power: number): void {
  k.mesh.lathe(a, b, y, [[0, -0.045], [0.018, -0.041], [0.03, -0.026], [0.033, -0.008], [0.028, 0.012], [0.015, 0.032], [0.013, 0.05]], GLOW, 10);
  k.mesh.lamp([a, b, y - 0.09], power);
}
