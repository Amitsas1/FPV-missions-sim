import { type BoxOptions, type BoxSide, type Finish, type P2, type P3, type RoomMesh, finish } from '../rooms';
import { drinkingGlass, glassWall, gleams, shining } from './kitchen';
import { type Print, legs } from './parts';
import type { Maker, Piece } from './piece';

/**
 * Wooden furniture and what stands on it: tables, cupboards, chests, the
 * piano, the sewing machine, the television, and what hangs on the walls.
 * Every front below faces +z (see piece.ts for the coordinates: [x, z, y]).
 */

// ---- materials --------------------------------------------------------------

const WALNUT = finish('wood', 0x98704e);
const DEEP = finish('wood', 0x76553c);
const MAHOGANY = finish('wood', 0x875f49, 0.32);
const OAK = finish('wood', 0xb08355);
const PINE = finish('wood', 0xcfa878, 0.62);
const INSIDE = finish('wood', 0xa07a58, 0.7);
/** The gaps round doors and drawers. */
const DARK = finish('smooth', 0x1c1a18, 0.95);
const BRASS = finish('brass', 0xc09a56, 0.34);
const COPPER = finish('brass', 0xb87350, 0.3);
const IRON = finish('smooth', 0x24221f, 0.5);
const NICKEL = finish('steel', 0xc8c6be, 0.24);
const CHINA = finish('smooth', 0xe6e1d4, 0.2);
const IVORY = finish('smooth', 0xdcd0b2, 0.35);
const PAPER = finish('smooth', 0xdfd5bd, 0.9);
const GILT = finish('brass', 0xbf9f68, 0.42);
/** Gilding in the hollows, where no hand has rubbed it. */
const OLD_GILT = finish('brass', 0x8a6d40, 0.55);

/** Places on the printed page, in its 512 points: across, down, width, height (tools/houses/prints/home.py has the same). */
const PLACES = {
  village: [3, 89, 134, 97],
  ship: [329, 89, 124, 92],
  bridge: [323, 227, 100, 76],
  cedar: [143, 135, 84, 106],
  flowers: [233, 135, 84, 106],
  sampler: [3, 314, 80, 90],
  fruit: [89, 324, 100, 78],
  rocks: [95, 408, 100, 72],
  calendar: [3, 192, 80, 116],
  spines: [3, 3, 384, 80],
  plateA: [289, 425, 66, 66],
  plateB: [371, 309, 66, 66],
  clock: [199, 295, 90, 90],
  doily: [295, 309, 70, 70],
  runner: [199, 247, 112, 42],
  inlay: [289, 391, 112, 28],
  medallion: [3, 410, 86, 86],
  arcade: [459, 3, 44, 130],
  dial: [143, 89, 180, 40],
  machine: [323, 187, 140, 34],
  oilcloth: [443, 227, 64, 64],
  screen: [89, 192, 48, 36],
  magA: [393, 3, 52, 70],
  magB: [361, 425, 52, 70],
  newspaper: [443, 297, 48, 62],
  music: [89, 247, 104, 71],
  bridal: [201, 391, 82, 88],
  letter: [469, 139, 40, 54],
  maker: [407, 381, 96, 16],
  octave: [95, 486, 66, 22],
  glass: [419, 403, 42, 64],
} as const;

/** One of the prints on the page `home`; `part` shows only some of it (0 to 1 each way: left, top, right, bottom). */
function home(name: keyof typeof PLACES, part: readonly number[] = [0, 0, 1, 1], roughness?: number, colour?: number): Print {
  const [x, y, w, h] = PLACES[name];
  // (half a point in from the edge)
  const e = 0.5;
  const at = (v: number, o: number, l: number): number => (o + e + (l - 2 * e) * v) / 512;
  return { page: 'home', at: [at(part[0], x, w), at(part[1], y, h), at(part[2], x, w), at(part[3], y, h)], roughness, colour };
}

/** A flat print facing `right` cross `up`: `corner` is its bottom left, `right` and `up` its whole edges. */
function lay(m: RoomMesh, corner: P3, right: P3, up: P3, p: Print, chart: number | null = null): void {
  const [u0, v0, u1, v1] = p.at;
  const out = unit([right[2] * up[1] - right[1] * up[2], right[0] * up[2] - right[2] * up[0], right[1] * up[0] - right[0] * up[1]]);
  m.face([corner, add(corner, right), add(add(corner, right), up), add(corner, up)], out, finish(p.page, p.colour ?? 0xffffff, p.roughness), [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], 'fit', chart, chart === null ? [] : [[0, 0], [Math.hypot(...right), 0], [Math.hypot(...right), Math.hypot(...up)], [0, Math.hypot(...up)]]);
}

/** A box with eased edges, going on a little way into whatever hides the sides left out (its other faces would stop short of it). */
function block(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, f: Finish, opt: BoxOptions = {}): void {
  const e = Math.min(opt.bevel ?? 0, (x1 - x0) / 2.5, (z1 - z0) / 2.5, (y1 - y0) / 2.5);
  const by = (side: BoxSide): number => (opt.skip?.includes(side) ? e : 0);
  m.box(x0 - by('a0'), x1 + by('a1'), z0 - by('b0'), z1 + by('b1'), y0 - by('y0'), y1 + by('y1'), f, opt);
}

// ---- fronts ------------------------------------------------------------------

/** A board seen from the front, its grain along its longer side (or `up`). */
function board(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z: number, f: Finish, opt: { up?: boolean; loose?: boolean } = {}): void {
  // (each board cut from another place in the tree)
  const cut: P2 = [(x0 * 7.3 + y0 * 5.1) % 1.6, (x0 * 3.7 + y0 * 2.3) % 0.4];
  m.plane([x0, z, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], [0, 1, 0], f, { layer: 'fit', turned: opt.up ?? y1 - y0 > x1 - x0, uv0: cut, loose: opt.loose });
}

/** The four slopes between a rectangle at `z` and one `inset` inside it at `z + dz`, seen from the front. */
function slopes(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z: number, inset: number, dz: number, f: Finish): void {
  const l = Math.hypot(inset, dz);
  const [s, t] = [-dz / l, inset / l];
  const [a0, a1, b0, b1, q] = [x0 + inset, x1 - inset, y0 + inset, y1 - inset, z + dz];
  const flat = (p: P3[], n: P3, along: 0 | 2): void => {
    const o = along ? 0 : 2;
    m.face(p, n, f, p.map((c): [number, number] => [c[along], c[o] + c[1]]), 'fit');
  };
  flat([[x0, z, y0], [x0, z, y1], [a0, q, b1], [a0, q, b0]], [s, t, 0], 2);
  flat([[x1, z, y0], [x1, z, y1], [a1, q, b1], [a1, q, b0]], [-s, t, 0], 2);
  flat([[x0, z, y0], [x1, z, y0], [a1, q, b0], [a0, q, b0]], [0, t, s], 0);
  flat([[x0, z, y1], [x1, z, y1], [a1, q, b1], [a0, q, b1]], [0, t, -s], 0);
}

/** The eased edge round a flat top at `y`, `e` wide: what a box leaves out when its top is drawn some other way. */
function lip(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y: number, e: number, f: Finish): void {
  const k = Math.SQRT1_2;
  const sides: [P3, P3, P3, P3, P3][] = [
    [[x0, z1, y - e], [x1, z1, y - e], [x1 - e, z1 - e, y], [x0 + e, z1 - e, y], [0, k, k]],
    [[x0, z0, y - e], [x1, z0, y - e], [x1 - e, z0 + e, y], [x0 + e, z0 + e, y], [0, -k, k]],
    [[x0, z0, y - e], [x0, z1, y - e], [x0 + e, z1 - e, y], [x0 + e, z0 + e, y], [-k, 0, k]],
    [[x1, z0, y - e], [x1, z1, y - e], [x1 - e, z1 - e, y], [x1 - e, z0 + e, y], [k, 0, k]],
  ];
  for (const [a, b, c, d, n] of sides) m.face([a, b, c, d], n, f, [[0, 0], [1, 0], [1, e], [0, e]], 'fit');
}

/** A flat door or drawer front with its edges eased, its face at `z`. */
function slab(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z: number, f: Finish, opt: { e?: number; up?: boolean } = {}): void {
  const e = opt.e ?? 0.005;
  slopes(m, x0, x1, y0, y1, z - e, e, e, f);
  board(m, x0 + e, x1 - e, y0 + e, y1 - e, z, f, opt);
}

/** A framed door: stiles, rails and sunk panels (with a raised field if `raised`), its face at `z`. `rail`: how high the middle of a rail across it is. */
function door(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z: number, f: Finish, opt: { stile?: number; panel?: Finish; raised?: number; sunk?: number; rail?: number } = {}): void {
  const [e, s, sunk, i] = [0.004, opt.stile ?? 0.06, opt.sunk ?? 0.011, 0.008];
  slopes(m, x0, x1, y0, y1, z - e, e, e, f);
  const [a0, a1] = [x0 + s, x1 - s];
  board(m, x0 + e, a0, y0 + e, y1 - e, z, f, { up: true });
  board(m, a1, x1 - e, y0 + e, y1 - e, z, f, { up: true });
  const spans = opt.rail === undefined ? [[y0 + s, y1 - s]] : [[y0 + s, opt.rail - s / 2], [opt.rail + s / 2, y1 - s]];
  board(m, a0, a1, y0 + e, y0 + s, z, f, { up: false });
  board(m, a0, a1, y1 - s, y1 - e, z, f, { up: false });
  if (opt.rail !== undefined) board(m, a0, a1, opt.rail - s / 2, opt.rail + s / 2, z, f, { up: false });
  const p = opt.panel ?? f;
  for (const [b0, b1] of spans) {
    slopes(m, a0, a1, b0, b1, z, i, -sunk, f);
    if (!opt.raised) {
      board(m, a0 + i, a1 - i, b0 + i, b1 - i, z - sunk, p, { up: true });
      continue;
    }
    // a raised field: its slope starts at the frame
    const k = i + opt.raised;
    slopes(m, a0 + i, a1 - i, b0 + i, b1 - i, z - sunk, opt.raised, sunk * 0.7, p);
    board(m, a0 + k, a1 - k, b0 + k, b1 - k, z - sunk * 0.3, p, { up: true });
  }
}

/** The front of a cupboard at `z`: a frame with openings (x0, x1, y0, y1), dark behind them. */
function face(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z: number, f: Finish, holes: readonly (readonly number[])[]): void {
  m.plane([x0, z, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], [0, 1, 0], f, { layer: 'fit', holes: holes.map((h) => ({ s0: h[0] - x0, s1: h[1] - x0, t0: h[2] - y0, t1: h[3] - y0 })) });
  // (wide enough that nobody looks past its edge through a gap, but inside the cupboard)
  const [g, e] = [0.018, 0.001];
  const of = (k: number): number[] => holes.map((h) => h[k]);
  board(m, Math.max(x0 + e, Math.min(...of(0)) - g), Math.min(x1 - e, Math.max(...of(1)) + g), Math.max(y0 + e, Math.min(...of(2)) - g), Math.min(y1 - e, Math.max(...of(3)) + g), z - 0.012, DARK, { loose: true });
}

/** Round the front and both sides of something against the wall: `profile` is [out, up], from the bottom up. */
function skirt(m: RoomMesh, profile: readonly P2[], x0: number, x1: number, z1: number, y: number, f: Finish, smooth = false): void {
  m.moulding(profile, [[x0, 0, y], [x0, z1, y], [x1, z1, y], [x1, 0, y]], 1, f, { smooth });
}

// ---- turned things -------------------------------------------------------------

const add = (p: P3, q: P3, k = 1): P3 => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const unit = (p: P3): P3 => {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};
const cross = (p: P3, q: P3): P3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const UP: P3 = [0, 0, 1];
const FRONT: P3 = [0, 1, 0];
const RIGHT: P3 = [1, 0, 0];

/** Two directions square to an axis: across, and "up" as near as can be. */
function square(axis: P3): [P3, P3] {
  const side = Math.abs(axis[2]) > 0.9 ? RIGHT : unit(cross(axis, UP));
  return [side, cross(side, axis)];
}

/**
 * Something turned about any axis through `c`: `profile` is [radius, along the axis],
 * from its foot up the outside; coming back down is the inside. The grain runs along it.
 */
function spin(m: RoomMesh, c: P3, axis: P3, profile: readonly P2[], f: Finish, sides = 10, opt: { flat?: boolean; oval?: number } = {}): void {
  const [e, g] = square(axis);
  const seg = (k: number): P2 => {
    const [p, q] = [profile[k], profile[k + 1]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
  };
  // (one width for the whole length, or the grain jumps from ring to ring)
  const wide = (2 * Math.PI * Math.max(...profile.map((q) => q[0]))) / sides;
  let run = 0;
  for (let k = 0; k + 1 < profile.length; k++) {
    const own = seg(k);
    const soft = (o: number): P2 => {
      if (opt.flat || o < 0 || o + 1 >= profile.length) return own;
      const q = seg(o);
      // (a hair under: an edge of exactly 60 degrees must not turn on the last digit of a sine, which browsers do not agree on)
      if (q[0] * own[0] + q[1] * own[1] < 0.499) return own;
      const l = Math.hypot(q[0] + own[0], q[1] + own[1]);
      return [(q[0] + own[0]) / l, (q[1] + own[1]) / l];
    };
    const [low, high] = [soft(k - 1), soft(k + 1)];
    const len = Math.hypot(profile[k + 1][0] - profile[k][0], profile[k + 1][1] - profile[k][1]);
    for (let i = 0; i < sides; i++) {
      const dir = (j: number): P3 => {
        const a = (2 * Math.PI * j) / sides;
        return add([e[0] * Math.cos(a), e[1] * Math.cos(a), e[2] * Math.cos(a)], g, Math.sin(a) * (opt.oval ?? 1));
      };
      const at = (j: number, q: P2): P3 => add(add(c, axis, q[1]), dir(j), q[0]);
      const n = (j: number, q: P2): P3 => add([axis[0] * q[1], axis[1] * q[1], axis[2] * q[1]], dir(j), q[0]);
      const ring: [P3, P3, [number, number]][] = [
        [at(i, profile[k]), n(i, low), [run, i * wide]],
        [at(i + 1, profile[k]), n(i + 1, low), [run, (i + 1) * wide]],
        [at(i + 1, profile[k + 1]), n(i + 1, high), [run + len, (i + 1) * wide]],
        [at(i, profile[k + 1]), n(i, high), [run + len, i * wide]],
      ];
      if (profile[k][0] < 1e-5) ring.splice(1, 1);
      else if (profile[k + 1][0] < 1e-5) ring.splice(2, 1);
      m.face(ring.map((q) => q[0]), n(i + 0.5, own), f, ring.map((q) => q[2]), 'fit', null, [], ring.map((q) => q[1]));
    }
    run += len;
  }
}

/** A round print facing `axis`: a clock's face, a doily, the well of a plate. */
function disc(m: RoomMesh, c: P3, axis: P3, r: number, p: Print, sides = 16, oval = 1): void {
  const [e, g] = square(axis);
  const [u0, v0, u1, v1] = p.at;
  const ring = Array.from({ length: sides }, (_, i): P2 => [Math.cos((2 * Math.PI * i) / sides), Math.sin((2 * Math.PI * i) / sides)]);
  m.face(ring.map(([x, y]) => add(add(c, e, x * r), g, y * r * oval)), axis, finish(p.page, p.colour ?? 0xffffff, p.roughness), ring.map(([x, y]): [number, number] => [u0 + (u1 - u0) * (0.5 + x / 2), v1 + (v0 - v1) * (0.5 + y / 2)]), 'fit');
}

/** A plate facing `axis`, `c` the middle of its foot: its rim and its well (its back is against a cupboard's). */
function plate(m: RoomMesh, c: P3, axis: P3, r: number, p: Print, sides = 16): void {
  const [e, g] = square(axis);
  const [u0, v0, u1, v1] = p.at;
  const f = finish(p.page, p.colour ?? 0xffffff, 0.2);
  const [deep, rim, well] = [r * 0.03, r * 0.17, r * 0.62];
  const dir = (i: number): P2 => [Math.cos((2 * Math.PI * i) / sides), Math.sin((2 * Math.PI * i) / sides)];
  const at = (q: P2, k: number, h: number): P3 => add(add(add(c, axis, h), e, q[0] * k), g, q[1] * k);
  const uv = (q: P2, k: number): [number, number] => [(u0 + u1) / 2 + ((u1 - u0) / 2) * q[0] * k, (v0 + v1) / 2 - ((v1 - v0) / 2) * q[1] * k];
  const all = Array.from({ length: sides }, (_, i) => dir(i));
  m.face(all.map((q) => at(q, well, deep)), axis, f, all.map((q) => uv(q, 0.62)), 'fit');
  for (let i = 0; i < sides; i++) {
    const [a, b] = [dir(i), dir(i + 1)];
    const lean = (q: P2): P3 => unit(add(add(axis, e, -q[0] * 0.4), g, -q[1] * 0.4));
    m.face([at(a, well, deep), at(b, well, deep), at(b, r, rim), at(a, r, rim)], lean(dir(i + 0.5)), f, [uv(a, 0.62), uv(b, 0.62), uv(b, 1), uv(a, 1)], 'fit', null, [], [axis, axis, lean(b), lean(a)]);
  }
}

/** A small coffee cup without a handle (a finjan), two thirds full. */
function finjan(m: RoomMesh, x: number, z: number, y: number, f: Finish = CHINA, saucer = false): void {
  const s = saucer ? 0.008 : 0;
  if (saucer) spin(m, [x, z, y], UP, [[0.03, 0], [0.057, 0.012], [0, 0.006]], f, 12);
  spin(m, [x, z, y + s], UP, [[0.017, 0], [0.027, 0.02], [0.031, 0.052], [0.025, 0.038]], f, 12);
  spin(m, [x, z, y + s + 0.038], UP, [[0.026, 0], [0, 0.001]], finish('smooth', 0x3a2218, 0.12), 12);
}

/** A long-handled coffee pot (rakweh). `turn`: which way its handle points. */
function rakweh(m: RoomMesh, x: number, z: number, y: number, turn: number, f: Finish = COPPER): void {
  spin(m, [x, z, y], UP, [[0.043, 0], [0.047, 0.012], [0.043, 0.045], [0.031, 0.078], [0.04, 0.1], [0.036, 0.1], [0.028, 0.076], [0, 0.07]], f, 12);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  m.tube([[x + c * 0.034, z + s * 0.034, y + 0.09], [x + c * 0.1, z + s * 0.1, y + 0.115], [x + c * 0.2, z + s * 0.2, y + 0.135]], 0.0055, DEEP, 5);
}

/** Something round: an orange, a knob of wood. */
function ball(m: RoomMesh, x: number, z: number, y: number, r: number, f: Finish, sides = 11): void {
  spin(m, [x, z, y], UP, [[0, 0], [0.52, 0.13], [0.88, 0.5], [1, 0.98], [0.87, 1.46], [0.5, 1.82], [0, 1.94]].map(([a, b]): P2 => [a * r, b * r]), f, sides);
}

/** A turned knob on a front at `z`. */
function knob(m: RoomMesh, x: number, y: number, z: number, r: number, f: Finish): void {
  spin(m, [x, z, y], FRONT, [[r * 0.5, 0], [r * 0.5, r * 0.6], [r, r * 1.1], [r * 0.7, r * 1.7], [0, r * 1.85]], f, 8);
}

/** A brass drop handle: two roses and the bail that hangs from them. */
function drop(m: RoomMesh, x: number, y: number, z: number, w: number): void {
  const [k, h] = [w * 0.42, w * 0.3];
  for (const q of [-k, k]) spin(m, [x + q, z, y], FRONT, [[0.014, 0], [0, 0.008]], BRASS, 10);
  m.tube([[x - k, z + 0.009, y], [x - k * 0.82, z + 0.015, y - h * 0.75], [x - k * 0.35, z + 0.016, y - h], [x + k * 0.35, z + 0.016, y - h], [x + k * 0.82, z + 0.015, y - h * 0.75], [x + k, z + 0.009, y]], 0.0045, BRASS, 4, 'fit', false);
}

// ---- books, frames, cut boards -------------------------------------------------

/** Where each spine lies on its print, in points: 8 thick ones, 9 middling, 8 thin. */
const SPINES = [...Array.from({ length: 8 }, (_, i) => [i * 22, 22]), ...Array.from({ length: 9 }, (_, i) => [176 + i * 16, 16]), ...Array.from({ length: 8 }, (_, i) => [320 + i * 8, 8])];
const COVERS = [0x5c2626, 0x28402f, 0x6d4d30, 0x2b4256, 0x28402f, 0x482a24, 0x482a24, 0x9d7d48, 0x8c4032, 0xb8ad8e, 0x505f3c, 0x3d566a, 0xa66c3c, 0x604454, 0xbdb294, 0x364b48, 0x7c382f, 0xa49470, 0x70392f, 0x3a4e60, 0xae9f7c, 0x525f3e, 0x986234, 0x463a35, 0xb9ad90];
const spine = (k: number): Print => home('spines', [SPINES[k][0] / 384, 0, (SPINES[k][0] + SPINES[k][1]) / 384, 1], 0.55);
/** How thick book number `k` is. */
const thick = (k: number): number => (k < 8 ? 0.047 : k < 17 ? 0.031 : 0.016);

/**
 * A book standing on a shelf, its spine to the front at `z`. `open`: which of its sides show
 * (left, right). `lean`: how far it has fallen to the left, radians.
 */
function book(m: RoomMesh, x: number, y: number, z: number, deep: number, tall: number, k: number, open: readonly [boolean, boolean] = [false, false], lean = 0): void {
  const w = thick(k);
  const [c, s] = [Math.cos(lean), Math.sin(lean)];
  const [u, v]: [P3, P3] = [[c, 0, s], [-s, 0, c]];
  // (its bottom left corner is the one lifted off the shelf when it leans, so it stands on the other)
  const o: P3 = [x + tall * s, z, y];
  const back: P3 = [0, -deep, 0];
  lay(m, o, [u[0] * w, 0, u[2] * w], [v[0] * tall, 0, v[2] * tall], spine(k));
  const cover = finish('cloth', COVERS[k], 0.7);
  m.plane(add(add(o, v, tall - 0.003), back), [u[0] * w, 0, u[2] * w], [0, deep, 0], v, PAPER, { layer: 'fit' });
  if (open[0]) m.plane(add(o, back), [0, deep, 0], [v[0] * tall, 0, v[2] * tall], [-c, 0, -s], cover, { layer: 'fit' });
  if (open[1]) m.plane(add(add(o, u, w), back), [0, deep, 0], [v[0] * tall, 0, v[2] * tall], u, cover, { layer: 'fit' });
}

/** A row of books from `x0` until `x1`, by number; returns where it ends. */
function row(m: RoomMesh, x0: number, x1: number, y: number, z: number, deep: number, most: number, books: readonly number[]): number {
  let x = x0;
  // (tall and short, near and far, but always the same for the same book)
  const tall = (k: number): number => most * (k < 8 ? 0.97 : k < 17 ? 0.76 + ((k * 7) % 5) * 0.045 : 0.7 + ((k * 3) % 4) * 0.05);
  const fits: number[] = [];
  let run = x0;
  for (const k of books) {
    if (run + thick(k) > x1) break;
    fits.push(k);
    run += thick(k) + 0.001;
  }
  fits.forEach((k, i) => {
    const lower = (o: number | undefined): boolean => o === undefined || tall(o) < tall(k) - 0.004;
    book(m, x, y, z - ((k * 5) % 4) * 0.004, deep, tall(k), k, [lower(fits[i - 1]), lower(fits[i + 1])]);
    x += thick(k) + 0.001;
  });
  return x;
}

/** Books lying in a pile, spines to the front. */
function pile(m: RoomMesh, x: number, y: number, z: number, books: readonly number[], w = 0.23, deep = 0.16): number {
  let top = y;
  books.forEach((k, i) => {
    const [t, l, o] = [thick(k), w - i * 0.018, ((k * 5) % 4) * 0.005];
    const [x0, x1] = [x + o, x + o + l];
    const [u0, v0, u1, v1] = spine(k).at;
    // (its spine lies on its side)
    m.face([[x0, z, top], [x1, z, top], [x1, z, top + t], [x0, z, top + t]], FRONT, finish('home', 0xffffff, 0.55), [[u1, v1], [u1, v0], [u0, v0], [u0, v1]], 'fit');
    block(m, x0, x1, z - deep, z, top, top + t, finish('cloth', COVERS[k], 0.7), { skip: ['b0', 'b1', 'y0'] });
    top += t + 0.001;
  });
  return top;
}

/** The part of a print that fills a shape `w` by `h` without stretching it. */
function crop(name: keyof typeof PLACES, w: number, h: number, roughness?: number): Print {
  const [, , pw, ph] = PLACES[name];
  const k = w / h / (pw / ph);
  return k > 1 ? home(name, [0, 0.5 - 0.5 / k, 1, 0.5 + 0.5 / k], roughness) : home(name, [0.5 - 0.5 * k, 0, 0.5 + 0.5 * k, 1], roughness);
}

/** A picture frame standing on `z`: `steps` are the slopes of its moulding from the outside in, [in, out towards you]. Returns the opening and its depth. */
function frame(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z: number, steps: readonly (readonly [number, number, Finish])[]): [number, number, number, number, number] {
  let [a0, a1, b0, b1, q] = [x0, x1, y0, y1, z];
  for (const [i, dz, f] of steps) {
    slopes(m, a0, a1, b0, b1, q, i, dz, f);
    [a0, a1, b0, b1, q] = [a0 + i, a1 - i, b0 + i, b1 - i, q + dz];
  }
  return [a0, a1, b0, b1, q];
}

/** An opening in a cut board, from left to right: [along, its bottom, its top]. */
type Cut = readonly (readonly [number, number, number])[];

/**
 * A board with openings sawn through it (one above another is not possible), `t` thick behind its
 * face: from `o`, `w` along `u` and `h` up. `print`: a picture over the whole of its face; `under`: its
 * bottom edge shows; `back`: false when nobody sees behind it.
 */
function fret(m: RoomMesh, o: P3, u: P3, out: P3, w: number, h: number, t: number, cuts: readonly Cut[], f: Finish, opt: { print?: Print; under?: boolean; back?: boolean } = {}): void {
  const at = (s: number, y: number, back = false): P3 => add(add(add(o, u, s), UP, y), out, back ? -t : 0);
  const look = opt.print ? finish(opt.print.page, opt.print.colour ?? 0xffffff, opt.print.roughness) : f;
  const uv = (s: number, y: number): [number, number] => {
    if (!opt.print) return [s, y];
    const [u0, v0, u1, v1] = opt.print.at;
    return [u0 + ((u1 - u0) * s) / w, v1 + ((v0 - v1) * y) / h];
  };
  const inn: P3 = [-out[0], -out[1], -out[2]];
  const piece = (c: P2[]): void => {
    m.face(c.map(([s, y]) => at(s, y)), out, look, c.map(([s, y]) => uv(s, y)), 'fit');
    if (opt.back !== false) m.face(c.map(([s, y]) => at(s, y, true)), inn, f, c.map(([s, y]): [number, number] => [s, y]), 'fit');
  };
  const edge = (s0: number, y0: number, s1: number, y1: number, down: number): void => {
    const l = Math.hypot(s1 - s0, y1 - y0);
    if (l < 1e-6) return;
    const n = add([u[0] * ((y1 - y0) / l) * down, u[1] * ((y1 - y0) / l) * down, 0], UP, (-(s1 - s0) / l) * down);
    m.face([at(s0, y0), at(s1, y1), at(s1, y1, true), at(s0, y0, true)], n, f, [[0, 0], [l, 0], [l, t], [0, t]], 'fit');
  };
  // where a neighbour has a corner on its edge a board has one too, or the light shows through between them
  const between = (a: number, left: readonly number[], b: number, right: readonly number[]): void => {
    piece([[b, 0], [a, h], ...[...left].reverse().map((y): P2 => [a, y]), [a, 0]]);
    piece([[a, h], [b, 0], ...right.map((y): P2 => [b, y]), [b, h]]);
  };
  const corners = (c: Cut[number]): number[] => [c[1], c[2]].filter((y, i, l) => y > 1e-6 && y < h - 1e-6 && (i === 0 || y > l[0] + 1e-6));
  let s = 0;
  let before: number[] = [];
  for (const c of cuts) {
    const [first, last] = [c[0], c[c.length - 1]];
    if (first[0] > s + 1e-6) between(s, before, first[0], corners(first));
    edge(first[0], first[1], first[0], first[2], 1);
    for (let i = 0; i + 1 < c.length; i++) {
      const [p, q] = [c[i], c[i + 1]];
      if (p[1] > 1e-6 || q[1] > 1e-6) {
        piece([[p[0], 0], [q[0], 0], [q[0], q[1]], [p[0], p[1]]]);
        edge(p[0], p[1], q[0], q[1], -1);
      }
      if (p[2] < h - 1e-6 || q[2] < h - 1e-6) piece([[p[0], p[2]], [q[0], q[2]], [q[0], h], [p[0], h]]);
      edge(p[0], p[2], q[0], q[2], 1);
    }
    edge(last[0], last[1], last[0], last[2], -1);
    s = last[0];
    before = corners(last);
  }
  if (s < w - 1e-6) between(s, before, w, []);
  if (opt.under) m.face([at(0, 0), at(w, 0), at(w, 0, true), at(0, 0, true)], [0, 0, -1], f, [[0, 0], [w, 0], [w, t], [0, t]], 'fit');
}

/** A pointed arch from the bottom of a board: `mid` along it, `half` as wide, springing at `spring` and `top` high. */
function arch(mid: number, half: number, spring: number, top: number, n = 4): Cut {
  return Array.from({ length: 2 * n + 1 }, (_, i): [number, number, number] => {
    const s = i / n - 1;
    const a = (1 - Math.abs(s)) * Math.acos(0.5);
    // (each side a part of a circle about the other side's foot)
    const x = Math.sign(s) * (1 - (1 - Math.cos(a)) * 2) * half;
    return [mid + x, 0, spring + ((top - spring) * Math.sin(a)) / Math.sin(Math.acos(0.5))];
  });
}

/** Prints let into a flat top flush with the wood round them, in one light: `at` is [x0, z0, x1, z1]. */
function inlaidTop(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y: number, f: Finish, lets: readonly { at: readonly [number, number, number, number]; print: Print; times?: number; turned?: boolean; octagon?: boolean }[]): void {
  /** The four corners an eight-sided inlay leaves of its square, and its own eight, from the square's corner. */
  const cut = (l: number, w: number): { rest: P2[][]; own: P2[] } => {
    const c = l * 0.2929;
    const own: P2[] = [[c, 0], [l - c, 0], [l, c], [l, w - c], [l - c, w], [c, w], [0, w - c], [0, c]];
    return { rest: [[[0, 0], own[0], own[7]], [[l, 0], own[2], own[1]], [[l, w], own[4], own[3]], [[0, w], own[6], own[5]]], own };
  };
  const fill = lets.filter((l) => l.octagon).flatMap(({ at }) => cut(at[2] - at[0], at[3] - at[1]).rest.map((c) => c.map(([s, t]): P2 => [s + at[0] - x0, t + z1 - at[3]])));
  m.plane([x0, z1, y], [x1 - x0, 0, 0], [0, z0 - z1, 0], UP, f, { layer: 'fit', fill, holes: lets.map(({ at }) => ({ s0: at[0] - x0, s1: at[2] - x0, t0: z1 - at[3], t1: z1 - at[1] })) });
  const chart = m.charts.length - 1;
  for (const { at, print: p, times = 1, turned, octagon } of lets) {
    if (!octagon) {
      tiles(m, at, y, p, turned ? [1, times] : [times, 1], chart, [x0, z1], turned);
      continue;
    }
    const [u0, v0, u1, v1] = p.at;
    const [l, w] = [at[2] - at[0], at[3] - at[1]];
    const { own } = cut(l, w);
    m.face(own.map(([s, t]): P3 => [at[0] + s, at[3] - t, y]), UP, finish(p.page, p.colour ?? 0xffffff, p.roughness), own.map(([s, t]): [number, number] => [u0 + ((u1 - u0) * s) / l, v1 + ((v0 - v1) * t) / w]), 'fit', chart, own.map(([s, t]): [number, number] => [s + at[0] - x0, t + z1 - at[3]]));
  }
}

/** A print repeated over a flat top; `turned`: a quarter round. */
function tiles(m: RoomMesh, at: readonly [number, number, number, number], y: number, p: Print, times: readonly [number, number], chart: number, corner: P2, turned = false): void {
  const [u0, v0, u1, v1] = p.at;
  const [nx, nz] = times;
  const [dx, dz] = [(at[2] - at[0]) / nx, (at[3] - at[1]) / nz];
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const [a0, a1, b0, b1] = [at[0] + i * dx, at[0] + (i + 1) * dx, at[1] + k * dz, at[1] + (k + 1) * dz];
      const pts: P3[] = [[a0, b1, y], [a1, b1, y], [a1, b0, y], [a0, b0, y]];
      m.face(pts, UP, finish(p.page, p.colour ?? 0xffffff, p.roughness), turned ? [[u0, v0], [u0, v1], [u1, v1], [u1, v0]] : [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], 'fit', chart, pts.map((q): [number, number] => [q[0] - corner[0], corner[1] - q[1]]));
    }
  }
}

/** A body between rings of points (all the same count), smooth: cast iron, turned-over cloth. */
function loft(m: RoomMesh, rings: readonly (readonly P3[])[], f: Finish, caps: readonly [boolean, boolean] = [true, true]): void {
  const n = rings[0].length;
  const mid = rings.map((r) => r.reduce((s, p) => add(s, p, 1 / n), [0, 0, 0] as P3));
  // what a corner's normal is: all the faces round it together
  const own = (i: number, k: number): P3 => {
    const [p, q, r] = [rings[i][k], rings[i][(k + 1) % n], rings[i + 1][k]];
    const c = unit(cross(add(q, p, -1), add(r, p, -1)));
    const away = add(add(p, q), add(mid[i], mid[i]), -1);
    return c[0] * away[0] + c[1] * away[1] + c[2] * away[2] < 0 ? [-c[0], -c[1], -c[2]] : c;
  };
  const flat = rings.slice(0, -1).map((_, i) => Array.from({ length: n }, (_v, k) => own(i, k)));
  const corner = (i: number, k: number): P3 => {
    let s: P3 = [0, 0, 0];
    for (const r of [i - 1, i]) for (const c of [k - 1, k]) if (flat[r]) s = add(s, flat[r][(c + n) % n]);
    return unit(s);
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n;
      m.face([rings[i][k], rings[i][q], rings[i + 1][q], rings[i + 1][k]], flat[i][k], f, [[0, k * 0.02], [0, q * 0.02], [0.05, q * 0.02], [0.05, k * 0.02]], 'fit', null, [], [corner(i, k), corner(i, q), corner(i + 1, q), corner(i + 1, k)]);
    }
  }
  const last = rings.length - 1;
  if (caps[0]) m.face([...rings[0]], unit(add(mid[0], mid[1], -1)), f, rings[0].map((p): [number, number] => [p[0], p[2]]), 'fit');
  if (caps[1]) m.face([...rings[last]], unit(add(mid[last], mid[last - 1], -1)), f, rings[last].map((p): [number, number] => [p[0], p[2]]), 'fit');
}

/** A smooth line through the given points, `n` pieces to each stretch. */
function curve(pts: readonly P3[], n = 2): P3[] {
  const out: P3[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    for (let q = 0; q < n; q++) {
      const t = q / n;
      out.push([0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)) as unknown as P3);
    }
  }
  return [...out, pts[pts.length - 1]];
}

/** Cloth: rows of points from the top down, smooth, its picture where `uv` says (by row and column); `out`: the side it is seen from. */
function hung(m: RoomMesh, rows: readonly (readonly P3[])[], f: Finish, uv: (row: number, col: number) => [number, number], out: (row: number) => P3): void {
  const [n, k] = [rows.length, rows[0].length];
  const normal = rows.map((row, i) => row.map((_, j): P3 => {
    const c = unit(cross(add(row[Math.min(k - 1, j + 1)], row[Math.max(0, j - 1)], -1), add(rows[Math.min(n - 1, i + 1)][j], rows[Math.max(0, i - 1)][j], -1)));
    const o = out(i);
    return c[0] * o[0] + c[1] * o[1] + c[2] * o[2] < 0 ? [-c[0], -c[1], -c[2]] : c;
  }));
  for (let i = 0; i + 1 < n; i++) {
    for (let j = 0; j + 1 < k; j++) {
      const cells: [number, number][] = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
      // (two triangles: the four corners need not lie flat)
      for (const t of [[0, 1, 2], [0, 2, 3]].map((l) => l.map((v) => cells[v]))) {
        const ns = t.map(([r, c]) => normal[r][c]);
        m.face(t.map(([r, c]) => rows[r][c]), unit(ns.reduce((s, v) => add(s, v), [0, 0, 0] as P3)), f, t.map(([r, c]) => uv(r, c)), 'fit', null, [], ns);
      }
    }
  }
}

/** A rectangle with its corners cut by `c`, lying at height `y`. */
const level = (x0: number, x1: number, z0: number, z1: number, y: number, c: number): P3[] => [[x0 + c, z0, y], [x1 - c, z0, y], [x1, z0 + c, y], [x1, z1 - c, y], [x1 - c, z1, y], [x0 + c, z1, y], [x0, z1 - c, y], [x0, z0 + c, y]];

/** A lace mat lying on something at `y`. */
function doily(m: RoomMesh, x: number, z: number, y: number, r: number): void {
  disc(m, [x, z, y + 0.003], UP, r, home('doily'), 20);
}

/** A framed photograph standing on something, leaning back. */
function standing(m: RoomMesh, x: number, z: number, y: number, w: number, h: number, name: keyof typeof PLACES, f: Finish): void {
  const lean = 0.2;
  const up: P3 = [0, -h * Math.sin(lean), h * Math.cos(lean)];
  const out: P3 = [0, Math.cos(lean), Math.sin(lean)];
  const at = (s: number, t: number, k: number): P3 => add([x + s * w, z + up[1] * t, y + up[2] * t], out, k);
  const b = 0.018 / w;
  const c = 0.018 / h;
  const rim: P2[] = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
  const inner: P2[] = [[-0.5 + b, c], [0.5 - b, c], [0.5 - b, 1 - c], [-0.5 + b, 1 - c]];
  const n: P3[] = [[0, 0, -1], RIGHT, UP, [-1, 0, 0]];
  rim.forEach((p, i) => {
    const q = (i + 1) % 4;
    const long: [number, number][] = [[0, 0], [w, 0], [w, 0.02], [0, 0.02]];
    m.face([at(...p, 0), at(...rim[q], 0), at(...rim[q], 0.014), at(...p, 0.014)], n[i], f, long, 'fit');
    m.face([at(...p, 0.014), at(...rim[q], 0.014), at(...inner[q], 0.008), at(...inner[i], 0.008)], out, f, long, 'fit');
  });
  const p0 = at(...inner[0], 0.008);
  lay(m, p0, add(at(...inner[1], 0.008), p0, -1), add(at(...inner[3], 0.008), p0, -1), crop(name, w - 0.036, h - 0.036));
  // its back, and the strut it leans on
  m.face([at(-0.5, 0, 0), at(0.5, 0, 0), at(0.5, 1, 0), at(-0.5, 1, 0)], [0, -out[1], -out[2]], f, [[0, 0], [w, 0], [w, h], [0, h]], 'fit');
}

// ---- tables ----------------------------------------------------------------------

/** Solid boxes for four legs `s` thick, their outsides `inset` from the edges. */
function hitLegs({ solid, w, d }: Piece, inset: number, s: number, h: number): void {
  for (const x of [inset, w - inset - s]) for (const z of [inset, d - inset - s]) solid(x, x + s, z, z + s, 0, h);
}

/** The boards under a table's top, their outsides `inset` from its edges. */
function apron(m: RoomMesh, w: number, d: number, inset: number, leg: number, y0: number, y1: number, f: Finish): void {
  const [t, a] = [0.022, inset + leg];
  for (const z of [inset + 0.008, d - inset - 0.008 - t]) block(m, a, w - a, z, z + t, y0, y1, f, { skip: ['y1', 'a0', 'a1'] });
  for (const x of [inset + 0.008, w - inset - 0.008 - t]) block(m, x, x + t, a, d - a, y0, y1, f, { skip: ['y1', 'b0', 'b1'] });
}

/** A dining table on turned legs, a crocheted runner and a bowl of oranges on it. */
const diningTable: Maker = (p) => {
  const { m, w, d, h, solid } = p;
  const [t, a, leg, under] = [0.026, 0.055, 0.074, h - 0.026 - 0.1];
  block(m, 0, w, 0, d, h - t, h, MAHOGANY, { bevel: 0.006 });
  // a bead under the edge
  block(m, 0.02, w - 0.02, 0.02, d - 0.02, h - t - 0.012, h - t, MAHOGANY, { skip: ['y1'] });
  apron(m, w, d, a, leg, under + 0.012, h - t - 0.012, MAHOGANY);
  const r = leg / 2;
  const n = under;
  const turned: P2[] = [[0.019, 0], [0.015, 0.03], [0.031, n * 0.68], [0.035, n * 0.8], [0.023, n * 0.875], [0.033, n * 0.925], [0.026, n]];
  for (const x of [a + r, w - a - r]) {
    for (const z of [a + r, d - a - r]) {
      block(m, x - r, x + r, z - r, z + r, n, h - t - 0.012, MAHOGANY, { skip: ['y1'] });
      spin(m, [x, z, 0], UP, turned, MAHOGANY, 8);
    }
  }
  const [rw, rl] = [Math.min(0.34, d * 0.42), w * 0.84];
  const [x0, z0] = [(w - rl) / 2, (d - rw) / 2];
  const chart = m.chart(rl, rw);
  const lace = home('runner', [0, 0, 1, 1], 0.9);
  tiles(m, [x0, z0, x0 + rl, z0 + rw], h + 0.004, lace, [2, 1], chart, [x0, z0 + rw]);
  // the bowl, a little off the middle
  const [bx, bz] = [w * 0.46, d * 0.5];
  const blue = finish('smooth', 0x46688c, 0.18);
  spin(m, [bx, bz, h + 0.005], UP, [[0.05, 0], [0.1, 0.03], [0.142, 0.085], [0.147, 0.093]], blue, 20);
  spin(m, [bx, bz, h + 0.005], UP, [[0.147, 0.093], [0.095, 0.04], [0, 0.026]], CHINA, 20);
  const orange = finish('smooth', 0xc97a30, 0.55);
  for (const [x, z, y, k] of [[-0.054, 0.03, 0.044, 0], [0.036, 0.054, 0.044, 0], [0.058, -0.03, 0.044, 1], [-0.022, -0.056, 0.044, 0], [0.002, 0.002, 0.092, 0]]) ball(m, bx + x, bz + z, h + y, 0.039, k ? finish('smooth', 0xb9542c, 0.5) : orange);
  solid(0, w, 0, d, h - t - 0.09, h);
  hitLegs(p, a, leg, h - t - 0.09);
  solid(bx - 0.13, bx + 0.13, bz - 0.13, bz + 0.13, h, h + 0.1);
};

/** The kitchen's table: scrubbed pine under an oilcloth, with bread and coffee. */
const kitchenTable: Maker = (p) => {
  const { m, w, d, h, solid } = p;
  const t = 0.034;
  // the top is three planks: the gaps between them show
  const planks = 3;
  for (let i = 0; i < planks; i++) {
    const [z0, z1] = [(i * d) / planks + (i ? 0.0015 : 0), ((i + 1) * d) / planks - (i < planks - 1 ? 0.0015 : 0)];
    block(m, 0, w, z0, z1, h - t, h, PINE, { bevel: 0.004, skip: ['y0'], uv0: [i * 0.53, i * 0.17] });
  }
  m.plane([0, 0, h - t + 0.004], [w, 0, 0], [0, d, 0], [0, 0, -1], PINE, { layer: 'fit', loose: true });
  apron(m, w, d, 0.045, 0.062, h - t - 0.115, h - t + 0.004, PINE);
  legs(m, 0.045, w - 0.045, 0.045, d - 0.045, h - t + 0.004, 0.062, PINE, 0.66);
  // the drawer
  const zf = d - 0.053;
  board(m, w * 0.5 - 0.203, w * 0.5 + 0.203, h - t - 0.107, h - t - 0.008, zf + 0.003, DARK, { loose: true });
  slab(m, w * 0.5 - 0.2, w * 0.5 + 0.2, h - t - 0.104, h - t - 0.011, zf + 0.013, PINE);
  knob(m, w * 0.5, h - t - 0.058, zf + 0.013, 0.016, DEEP);
  // the oilcloth hangs over the front and the back
  const [cx0, cx1, fall, y] = [w * 0.17, w * 0.83, 0.13, h + 0.004];
  const n = Math.max(2, Math.round((cx1 - cx0) / 0.27));
  const k = Math.max(2, Math.round(d / 0.27));
  const cloth = home('oilcloth', [0, 0, 1, 1], 0.3);
  tiles(m, [cx0, -0.006, cx1, d + 0.006], y, cloth, [n, k], m.chart(cx1 - cx0, d + 0.012), [cx0, d + 0.006]);
  const wide = (cx1 - cx0) / n;
  for (let i = 0; i < n; i++) {
    // (it stands off the wood a little more at some places than at others)
    const lift = (j: number): number => d + 0.01 + 0.007 * (j % 2);
    const [a, b] = [cx0 + i * wide, cx0 + (i + 1) * wide];
    const [u0, v0, u1, v1] = cloth.at;
    const low = v0 + ((v1 - v0) * fall) / (d / k);
    m.face([[a, lift(i), y - fall], [b, lift(i + 1), y - fall], [b, d + 0.006, y], [a, d + 0.006, y]], FRONT, finish('home', 0xffffff, 0.3), [[u0, low], [u1, low], [u1, v0], [u0, v0]], 'fit');
  }
  for (const [x, o] of [[cx0, -1], [cx1, 1]]) m.face([[x, -0.006, y], [x, d + 0.006, y], [x, d + 0.006, h], [x, -0.006, h]], [o, 0, 0], finish('cloth', 0xb98a78), [[0, 0], [1, 0], [1, 0.01], [0, 0.01]], 'fit');
  // flat bread on its board
  const [bx, bz] = [w * 0.35, d * 0.45];
  block(m, bx - 0.19, bx + 0.19, bz - 0.13, bz + 0.13, y + 0.001, y + 0.019, OAK, { bevel: 0.004, skip: ['y0'] });
  [[0, 0, 0xc99f66], [0.014, -0.006, 0xd8b480], [-0.012, 0.008, 0xcfa56c]].forEach(([x, z, c], i) => spin(m, [bx + x, bz + z, y + 0.019 + i * 0.013], UP, [[0.108, 0], [0.116, 0.007], [0.1, 0.014], [0, 0.017]], finish('lime', c, 0.95), 22));
  // coffee
  rakweh(m, w * 0.62, d * 0.4, y, 0.5);
  for (const [x, z] of [[0.52, 0.62], [0.67, 0.68]]) finjan(m, w * x, d * z, y, CHINA, true);
  solid(0, w, 0, d, h - t - 0.1, h + 0.005);
  hitLegs(p, 0.045, 0.06, h - t - 0.1);
  solid(bx - 0.17, bx + 0.17, bz - 0.12, bz + 0.12, h, h + 0.055);
  solid(w * 0.62 - 0.04, w * 0.62 + 0.04, d * 0.4 - 0.04, d * 0.4 + 0.04, h, h + 0.1);
};

/** A low table from Damascus: inlaid, a pierced frieze and little arches between its legs. */
const frettedTable: Maker = (p) => {
  const { m, w, d, h, solid } = p;
  const [t, leg, a] = [0.026, 0.05, 0.03];
  const wood = finish('wood', 0x7b5844, 0.36);
  block(m, 0, w, 0, d, h - t, h - 0.005, wood, { skip: ['y1'] });
  lip(m, 0, w, 0, d, h, 0.005, wood);
  // bands of pearl let into the top, a star in the middle
  const [e, b] = [0.035, 0.062];
  const strip = home('inlay', [0, 0, 1, 1], 0.32);
  const s = Math.min(0.24, d * 0.42);
  const [cx, cz] = [w / 2, d / 2];
  const along = Math.round((w - 2 * e - 2 * b) / (b * 4));
  const across = Math.round((d - 2 * e - 2 * b) / (b * 4));
  inlaidTop(m, 0.005, w - 0.005, 0.005, d - 0.005, h, wood, [
    { at: [e + b, e, w - e - b, e + b], print: strip, times: along },
    { at: [e + b, d - e - b, w - e - b, d - e], print: strip, times: along },
    { at: [e, e, e + b, d - e], print: strip, times: across + 1, turned: true },
    { at: [w - e - b, e, w - e, d - e], print: strip, times: across + 1, turned: true },
    { at: [cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2], print: home('medallion', [0.025, 0.025, 0.975, 0.975], 0.32), octagon: true },
  ]);
  const under = h - t;
  for (const x of [a, w - a - leg]) {
    for (const z of [a, d - a - leg]) {
      block(m, x, x + leg, z, z + leg, 0, under, wood, { bevel: 0.004, skip: ['y1', 'y0'] });
    }
  }
  // a stripe of pearl down the front of each leg
  for (const x of [a, w - a - leg]) {
    const [u0, v0, u1, v1] = strip.at;
    const [x0, x1, y1] = [x + 0.012, x + leg - 0.012, under - 0.03];
    m.face([[x0, d - a + 0.003, 0.05], [x1, d - a + 0.003, 0.05], [x1, d - a + 0.003, y1], [x0, d - a + 0.003, y1]], FRONT, finish('home', 0xffffff, 0.32), [[u0, v0], [u0, v1], [u1, v1], [u1, v0]], 'fit');
  }
  const [frieze, arches] = [0.082, 0.115];
  const side = (o: P3, u: P3, out: P3, len: number, n: number): void => {
    // pointed holes in a row, then arches hanging below, their board let in behind the frieze
    const cell = len / n;
    const holes: Cut[] = Array.from({ length: n }, (_, i) => {
      const mid = (i + 0.5) * cell;
      const q = cell * 0.36;
      return [[mid - q, 0.041, 0.041], [mid, 0.013, 0.069], [mid + q, 0.041, 0.041]];
    });
    fret(m, add(o, UP, under - frieze), u, out, len, frieze, 0.016, holes, wood);
    const wide = len / Math.round(n / 2);
    fret(m, add(add(o, UP, under - frieze - arches), out, -0.003), u, out, len, arches + 0.008, 0.009, Array.from({ length: Math.round(n / 2) }, (_, i) => arch((i + 0.5) * wide, wide * 0.44, 0.012, arches * 0.82, 3)), wood, { under: true });
  };
  const [lx, lz] = [w - 2 * (a + leg), d - 2 * (a + leg)];
  const [nx, nz] = [2 * Math.round(lx / 0.24), Math.max(2, 2 * Math.round(lz / 0.24))];
  side([a + leg, d - a - 0.008, 0], RIGHT, FRONT, lx, nx);
  side([a + leg, a + 0.008, 0], RIGHT, [0, -1, 0], lx, nx);
  side([a + 0.008, a + leg, 0], FRONT, [-1, 0, 0], lz, nz);
  side([w - a - 0.008, a + leg, 0], FRONT, RIGHT, lz, nz);
  solid(0, w, 0, d, under - frieze, h);
  hitLegs(p, a, leg, under - frieze);
};

/** An eight-sided coffee table inlaid with pearl, an arch in each side. */
const octagonTable: Maker = ({ m, w, d, h, solid }) => {
  const [cx, cz, t] = [w / 2, d / 2, 0.022];
  const over = Math.min(w, d) / 2;
  const r = over - 0.022;
  const wood = finish('wood', 0x74523f, 0.36);
  const tan = Math.tan(Math.PI / 8);
  const side = 2 * r * tan;
  const tall = h - t - 0.012;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const [out, u]: [P3, P3] = [[Math.sin(a), Math.cos(a), 0], [Math.cos(a), -Math.sin(a), 0]];
    const o = add(add([cx, cz, 0], out, r), u, -side / 2);
    // (the arch is where the print has it: arch_at in home.py)
    fret(m, o, u, out, side, tall, 0.014, [arch(side / 2, side * 0.31, tall * 0.44, tall * 0.67)], wood, { print: home('arcade', [0, 0, 1, 1], 0.34) });
  }
  const ring = (k: number, y: number): P3[] => Array.from({ length: 8 }, (_, i) => {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    return [cx + (Math.sin(a) * k) / Math.cos(Math.PI / 8), cz + (Math.cos(a) * k) / Math.cos(Math.PI / 8), y];
  });
  // a hollow moulding under the top, then its edge
  const steps: [number, number][] = [[r - 0.002, tall], [r + 0.012, h - t], [over - 0.003, h - t], [over, h - t + 0.004], [over, h - 0.004], [over - 0.004, h]];
  steps.slice(0, -1).forEach(([k0, y0], j) => {
    const [k1, y1] = steps[j + 1];
    const [lo, hi] = [ring(k0, y0), ring(k1, y1)];
    for (let i = 0; i < 8; i++) {
      const [q, a] = [(i + 1) % 8, ((i + 1) * Math.PI) / 4];
      const l = Math.hypot(k1 - k0, y1 - y0);
      const n: P3 = [(Math.sin(a) * (y1 - y0)) / l, (Math.cos(a) * (y1 - y0)) / l, (k0 - k1) / l];
      m.face([lo[i], lo[q], hi[q], hi[i]], n, wood, [[0, 0], [side, 0], [side, l], [0, l]], 'fit');
    }
  });
  const star = home('medallion', [0, 0, 1, 1], 0.3);
  const [u0, v0, u1, v1] = star.at;
  const k = over - 0.004;
  m.face(ring(k, h), UP, finish('home', 0xffffff, 0.3), ring(k, h).map((q): [number, number] => [u0 + (u1 - u0) * (0.5 + (q[0] - cx) / (2 * k)), v0 + (v1 - v0) * (0.5 + (q[1] - cz) / (2 * k))]), 'fit');
  finjan(m, cx + 0.07, cz + 0.05, h + 0.002, CHINA, true);
  // (its eight sides: a box and a turned one inside it would be more than it needs)
  solid(cx - r * 0.93, cx + r * 0.93, cz - r * 0.93, cz + r * 0.93, 0, h - t);
  solid(cx - over * 0.95, cx + over * 0.95, cz - over * 0.95, cz + over * 0.95, h - t, h);
};

/** A low table of the 1960s: a polished top like a pebble, splayed legs with brass feet, a shelf for papers. */
const lowTable: Maker = ({ m, w, d, h, solid }) => {
  const [cx, cz, t] = [w / 2, d / 2, 0.022];
  const n = 28;
  const shape = (k: number): P2[] => Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * (i + 0.5)) / n;
    const q = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.72;
    return [cx + (w / 2 - k) * q(Math.cos(a)), cz + (d / 2 - k) * q(Math.sin(a))];
  });
  const top = finish('wood', 0x946544, 0.16);
  const steps: [number, number, Finish][] = [[0.045, h - t - 0.004, top], [0.004, h - t + 0.004, top], [0, h - t + 0.009, BRASS], [0, h - 0.006, top], [0.006, h, top]];
  steps.slice(0, -1).forEach(([k0, y0], j) => {
    const [k1, y1, f] = steps[j + 1];
    const [lo, hi] = [shape(k0), shape(k1)];
    for (let i = 0; i < n; i++) {
      const q = (i + 1) % n;
      const l = Math.hypot(k1 - k0, y1 - y0);
      const out = unit([(lo[i][0] + lo[q][0]) / 2 - cx, ((lo[i][1] + lo[q][1]) / 2 - cz) * (w / d), 0]);
      m.face([[...lo[i], y0], [...lo[q], y0], [...hi[q], y1], [...hi[i], y1]], [(out[0] * (y1 - y0)) / l, (out[1] * (y1 - y0)) / l, (k1 - k0) / l], f, [[i * 0.1, 0], [i * 0.1 + 0.1, 0], [i * 0.1 + 0.1, l], [i * 0.1, l]], 'fit');
    }
  });
  const flat = shape(0.006);
  m.face(flat.map((c): P3 => [...c, h]), UP, top, flat.map((c): [number, number] => [c[0], c[1]]), 'fit', m.chart(w, d), flat.map((c): [number, number] => [c[0], c[1]]));
  const under = shape(0.045);
  m.face(under.map((c): P3 => [...c, h - t - 0.004]), [0, 0, -1], top, under.map((c): [number, number] => [c[0], c[1]]), 'fit');
  const [ix, iz] = [w * 0.27, d * 0.24];
  const shelf = h * 0.42;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const at = (y: number): P3 => [cx + sx * (ix + (1 - y / h) * w * 0.1), cz + sz * (iz + (1 - y / h) * d * 0.12), y];
      const [foot, head] = [at(0), at(h - t - 0.004)];
      const axis = unit(add(head, foot, -1));
      const l = Math.hypot(...add(head, foot, -1));
      spin(m, foot, axis, [[0.009, 0], [0.0115, 0.055]], BRASS, 8);
      spin(m, foot, axis, [[0.0115, 0.055], [0.019, l]], WALNUT, 8);
    }
  }
  const [hx, hz] = [ix + w * 0.055, iz + d * 0.04];
  block(m, cx - hx, cx + hx, cz - hz, cz + hz, shelf, shelf + 0.014, WALNUT, { bevel: 0.004 });
  // what lies on the shelf and on the top
  const news = home('newspaper');
  block(m, cx - 0.21, cx + 0.03, cz - 0.09, cz + 0.09, shelf + 0.014, shelf + 0.026, PAPER, { skip: ['y0', 'y1'] });
  lay(m, [cx - 0.21, cz - 0.09, shelf + 0.026], [0, 0.18, 0], [0.24, 0, 0], { ...news, at: [news.at[0], news.at[1], news.at[2], news.at[1] + (news.at[3] - news.at[1]) * 0.98] });
  const mag = (x: number, z: number, y: number, turn: number, name: 'magA' | 'magB'): void => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [u, v]: [P3, P3] = [[c, s, 0], [s, -c, 0]];
    const o: P3 = add(add([x, z, y + 0.008], u, -0.1), v, -0.135);
    lay(m, o, [u[0] * 0.2, u[1] * 0.2, 0], [v[0] * 0.27, v[1] * 0.27, 0], home(name, [0, 0, 1, 1], 0.28));
    const c4 = [o, add(o, u, 0.2), add(add(o, u, 0.2), v, 0.27), add(o, v, 0.27)];
    const n4: P3[] = [[-v[0], -v[1], 0], u, v, [-u[0], -u[1], 0]];
    c4.forEach((q, i) => m.face([q, c4[(i + 1) % 4], add(c4[(i + 1) % 4], UP, -0.008), add(q, UP, -0.008)], n4[i], PAPER, [[0, 0], [0.2, 0], [0.2, 0.01], [0, 0.01]], 'fit'));
  };
  mag(cx + w * 0.22, cz - 0.02, h, 0.3, 'magB');
  mag(cx + w * 0.2, cz - 0.0, h + 0.009, -0.12, 'magA');
  // the ashtray: heavy green glass
  const glass = finish('smooth', 0x4d7258, 0.1);
  spin(m, [cx - w * 0.18, cz + 0.05, h], UP, [[0.062, 0], [0.078, 0.03], [0.072, 0.036], [0.058, 0.034], [0.05, 0.014], [0, 0.012]], glass, 12);
  solid(0, w, 0, d, h - t, h);
  solid(cx - hx, cx + hx, cz - hz, cz + hz, shelf, shelf + 0.026);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const [x, z] = [cx + sx * (ix + w * 0.06), cz + sz * (iz + d * 0.07)];
    solid(x - 0.035, x + 0.035, z - 0.03, z + 0.03, 0, h - t);
  }
};
// ---- desk, cupboards, shelves -------------------------------------------------------

/** The desks: their wood, their leather, the lamp, the ledger, and the drawer left open. */
const DESKS = [
  { wood: WALNUT, leather: 0x46543f, lamp: 0x3e5f4c, ledger: 0x6b2f2a, open: 2 },
  { wood: OAK, leather: 0x5c3a30, lamp: 0x8a3a30, ledger: 0x33475a, open: 3 },
  { wood: finish('wood', 0x7a5a44), leather: 0x38424c, lamp: 0xd6cdb4, ledger: 0x4d5a3c, open: -1 },
];

/** A writing desk: drawers on the right (one perhaps not quite shut), a leather top, a lamp and somebody's papers. kind: which of DESKS. */
const desk: Maker = ({ m, w, d, h, kind, solid }) => {
  const [t, over] = [0.028, 0.018];
  const look = DESKS[kind % DESKS.length];
  const f = look.wood;
  const px = Math.max(0.34, w * 0.27);
  const [x0, x1, zf] = [w - over - px, w - over, d - over];
  block(m, 0, w, 0, d, h - t, h - 0.005, f, { skip: ['y1'] });
  lip(m, 0, w, 0, d, h, 0.005, f);
  // the leather is let into the top, level with it: any lower and its far edge would be an open slit
  const [ax, az] = [0.11, 0.08];
  const leather = finish('smooth', look.leather, 0.52);
  m.plane([0.005, d - 0.005, h], [w - 0.01, 0, 0], [0, 0.01 - d, 0], UP, f, { layer: 'fit', holes: [{ s0: ax, s1: w - 0.01 - ax, t0: az, t1: d - 0.01 - az }] });
  const [lx0, lx1, lz0, lz1] = [ax + 0.005, w - ax - 0.005, az + 0.005, d - az - 0.005];
  m.plane([lx0, lz1, h], [lx1 - lx0, 0, 0], [0, lz0 - lz1, 0], UP, leather, { layer: 'fit' });
  // the drawers
  const [top, bottom] = [h - t, 0.075];
  block(m, x0, x1, over, zf, bottom, top, f, { skip: ['b1', 'y1', 'y0', 'a0', 'a1'] });
  for (const [x, o] of [[x0, -1], [x1, 1]]) m.plane([x, over, bottom], [0, zf - over, 0], [0, 0, top - bottom], [o, 0, 0], f, { layer: 'fit', turned: true });
  block(m, x0 + 0.02, x1 - 0.02, over + 0.02, zf - 0.03, 0, bottom, DEEP, { skip: ['y0', 'y1', 'b0'] });
  const n = 4;
  const each = (top - bottom - 0.03) / n;
  const holes = Array.from({ length: n }, (_, i) => [x0 + 0.022, x1 - 0.022, bottom + 0.02 + i * each, bottom + 0.02 + (i + 1) * each - 0.012]);
  face(m, x0, x1, bottom, top, zf, f, holes);
  holes.forEach(([a0, a1, b0, b1], i) => {
    const out = i === look.open ? 0.045 : 0.003;
    const g = 0.003;
    slab(m, a0 + g, a1 - g, b0 + g, b1 - g, zf + out, f);
    if (i === look.open) {
      // (what shows of an open drawer: its sides and a dark inside)
      for (const [x, o] of [[a0 + g, -1], [a1 - g, 1]]) m.plane([x, zf - 0.01, b0 + g], [0, out + 0.005, 0], [0, 0, b1 - b0 - 2 * g], [o, 0, 0], PINE, { layer: 'fit' });
      m.plane([a0 + g, zf - 0.01, b1 - 0.02], [a1 - a0 - 2 * g, 0, 0], [0, out, 0], UP, DARK, { layer: 'fit' });
    }
    drop(m, (a0 + a1) / 2, (b0 + b1) / 2 + 0.008, zf + out, 0.1);
  });
  // on the left: a panelled end, a board across the back, a shallow drawer over the knees
  block(m, over, over + 0.035, over, zf, 0, top, f, { bevel: 0.004, skip: ['y1', 'y0'] });
  block(m, over + 0.035, x0, 0.05, 0.068, h * 0.42, top, f, { skip: ['y1', 'a0', 'a1'] });
  const ky = top - 0.095;
  block(m, over + 0.035, x0, zf - 0.03, zf - 0.012, ky, top, f, { skip: ['y1', 'a0', 'a1', 'b0'] });
  board(m, over + 0.08, x0 - 0.045, ky + 0.012, top - 0.012, zf - 0.009, DARK, { loose: true });
  slab(m, over + 0.083, x0 - 0.048, ky + 0.015, top - 0.015, zf - 0.004, f);
  for (const x of [0.32, 0.68]) knob(m, over + 0.035 + (x0 - over - 0.035) * x, (ky + top) / 2, zf - 0.004, 0.011, BRASS);
  // the lamp: enamel on a brass arm
  const [lx, lz] = [w * 0.16, d * 0.32];
  const enamel = finish('smooth', look.lamp, 0.22);
  spin(m, [lx, lz, h], UP, [[0.085, 0], [0.085, 0.012], [0.06, 0.024], [0, 0.028]], enamel, 14);
  m.tube([[lx, lz, h + 0.02], [lx, lz, h + 0.27], [lx + 0.009, lz + 0.008, h + 0.32], [lx + 0.032, lz + 0.029, h + 0.357], [lx + 0.062, lz + 0.056, h + 0.377], [lx + 0.095, lz + 0.086, h + 0.384]], 0.007, BRASS, 6, 'fit', false);
  const axis = unit([0.42, 0.38, -0.82]);
  const head: P3 = [lx + 0.085, lz + 0.078, h + 0.385];
  spin(m, head, axis, [[0, -0.004], [0.022, 0], [0.03, 0.035], [0.085, 0.105], [0.088, 0.115]].map(([r, y]): P2 => [r, y]), enamel, 14);
  spin(m, head, axis, [[0.088, 0.115], [0.028, 0.036], [0, 0.03]], CHINA, 14);
  // papers, a ledger, an inkwell of pens
  const sheet = (x: number, z: number, y: number, turn: number, tint: number): void => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    lay(m, [x, z, y], [c * 0.155, s * 0.155, 0], [s * 0.21, -c * 0.21, 0], home('letter', [0, 0, 1, 1], 0.9, tint));
  };
  sheet(w * 0.44, d * 0.62, h + 0.003, 0.12, 0xd8d2c4);
  sheet(w * 0.45, d * 0.66, h + 0.007, -0.1, 0xffffff);
  const cover = finish('cloth', look.ledger, 0.7);
  const [bx, bz] = [w * 0.62, d * 0.3];
  block(m, bx, bx + 0.19, bz, bz + 0.26, h, h + 0.03, cover, { bevel: 0.003, skip: ['y0', 'a1'] });
  block(m, bx + 0.004, bx + 0.186, bz + 0.004, bz + 0.264, h + 0.005, h + 0.025, PAPER, { skip: ['y0', 'y1', 'a0', 'b0'] });
  spin(m, [w * 0.86, d * 0.3, h], UP, [[0.034, 0], [0.036, 0.095], [0.031, 0.095], [0.03, 0.03]], finish('smooth', 0x9c6a44, 0.4), 10);
  for (const [x, z, c] of [[0.012, 0.004, 0x31465c], [-0.014, 0.01, 0xa24a34], [0.0, -0.015, 0xb8924a]]) m.tube([[w * 0.86 + x * 0.4, d * 0.3 + z * 0.4, h + 0.03], [w * 0.86 + x * 1.7, d * 0.3 + z * 1.7, h + 0.155]], 0.004, finish('smooth', c), 5);
  solid(0, w, 0, d, h - t, h);
  solid(x0, x1, over, zf, 0, h - t);
  solid(over, over + 0.035, over, zf, 0, h - t);
  solid(over, x0, zf - 0.03, zf, ky, h - t);
  solid(over, x0, 0.05, 0.07, h * 0.42, h - t);
  solid(lx - 0.07, lx + 0.07, lz - 0.07, lz + 0.07, h, h + 0.028);
  solid(lx - 0.01, lx + 0.19, lz - 0.01, lz + 0.17, h + 0.26, h + 0.39);
  solid(bx, bx + 0.19, bz, bz + 0.26, h, h + 0.03);
  solid(w * 0.86 - 0.035, w * 0.86 + 0.035, d * 0.3 - 0.035, d * 0.3 + 0.035, h, h + 0.12);
};

/** An open door frame with glazing bars: what you see is behind it. Its face is at `z`, `t` thick. */
function sash(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z: number, t: number, s: number, f: Finish, bars: readonly number[], rails: readonly number[]): void {
  const [a0, a1, b0, b1] = [x0 + s, x1 - s, y0 + s, y1 - s];
  slopes(m, x0, x1, y0, y1, z - 0.004, 0.004, 0.004, f);
  board(m, x0 + 0.004, a0, y0 + 0.004, y1 - 0.004, z, f, { up: true });
  board(m, a1, x1 - 0.004, y0 + 0.004, y1 - 0.004, z, f, { up: true });
  board(m, a0, a1, y0 + 0.004, b0, z, f, { up: false });
  board(m, a0, a1, b1, y1 - 0.004, z, f, { up: false });
  slopes(m, a0, a1, b0, b1, z, 0.005, -0.005, f);
  slopes(m, a0 + 0.005, a1 - 0.005, b0 + 0.005, b1 - 0.005, z - 0.005, 0.0001, 0.005 - t, f);
  const b = 0.0055;
  for (const x of bars) block(m, x - b, x + b, z - 0.014, z - 0.004, b0, b1, f, { skip: ['y0', 'y1', 'b0'] });
  for (const y of rails) block(m, a0, a1, z - 0.013, z - 0.005, y - b, y + b, f, { skip: ['a0', 'a1', 'b0'] });
}

/** Shelves behind glass: back, sides, top, bottom and `ys` boards, all seen from the front. */
function inside(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ys: readonly number[], f: Finish, back: Finish): void {
  m.plane([x0, z0, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], FRONT, back, { layer: 'fit', turned: true });
  for (const [x, o] of [[x0, 1], [x1, -1]]) m.plane([x, z0, y0], [0, z1 - z0, 0], [0, 0, y1 - y0], [o, 0, 0], f, { layer: 'fit', turned: true, loose: true });
  m.plane([x0, z0, y0], [x1 - x0, 0, 0], [0, z1 - z0, 0], UP, f, { layer: 'fit', loose: true });
  m.plane([x0, z0, y1], [x1 - x0, 0, 0], [0, z1 - z0, 0], [0, 0, -1], f, { layer: 'fit', loose: true });
  for (const y of ys) block(m, x0, x1, z0, z1 - 0.012, y - 0.018, y, f, { skip: ['a0', 'a1', 'b0'], loose: true });
}

/** A china cabinet: cupboards below, glazed doors above with the good plates and the coffee cups. */
const dresser: Maker = ({ m, w, d, h, solid }) => {
  const f = finish('wood', 0x91654a, 0.34);
  const low = Math.min(0.92, h * 0.45);
  const [plinth, t] = [0.08, 0.024];
  const [bd, ud] = [d - 0.02, Math.min(0.38, d * 0.62)];
  // the lower part
  block(m, 0.03, w - 0.03, 0, bd - 0.03, 0, plinth, f, { skip: ['y0', 'y1', 'b0'] });
  block(m, 0.015, w - 0.015, 0, bd, plinth, low - t, f, { skip: ['y0', 'y1', 'b0', 'b1'] });
  block(m, 0, w, 0, d, low - t, low, f, { bevel: 0.006, skip: ['b0'] });
  const [x0, x1, mid] = [0.015, w - 0.015, w / 2];
  const dy = low - t - 0.165;
  const g = 0.003;
  const holes = [[x0 + 0.03, mid - 0.012, dy + 0.012, low - t - 0.018], [mid + 0.012, x1 - 0.03, dy + 0.012, low - t - 0.018], [x0 + 0.03, mid - 0.012, plinth + 0.03, dy - 0.012], [mid + 0.012, x1 - 0.03, plinth + 0.03, dy - 0.012]];
  face(m, x0, x1, plinth, low - t, bd, f, holes);
  holes.forEach(([a0, a1, b0, b1], i) => {
    if (i < 2) {
      slab(m, a0 + g, a1 - g, b0 + g, b1 - g, bd + 0.004, f);
      drop(m, (a0 + a1) / 2, (b0 + b1) / 2 + 0.008, bd + 0.004, 0.1);
    } else {
      door(m, a0 + g, a1 - g, b0 + g, b1 - g, bd + 0.004, f, { raised: 0.035 });
      knob(m, i === 2 ? a1 - 0.035 : a0 + 0.035, b1 - 0.16, bd + 0.004, 0.012, BRASS);
    }
  });
  // the upper part: sides, a frame, two glazed doors
  const [ux0, ux1, top] = [0.03, w - 0.03, h - 0.085];
  for (const [a, b, s] of [[ux0, ux0 + 0.02, 'a1'], [ux1 - 0.02, ux1, 'a0']] as const) block(m, a, b, 0, ud, low, top, f, { skip: ['y0', 'y1', 'b0', s] });
  const ys = [low + 0.36, low + 0.66].map((y) => low + ((y - low) * (top - low)) / 1.045);
  const zi = ud - 0.022;
  inside(m, ux0 + 0.02, ux1 - 0.02, low + 0.03, top - 0.03, 0.012, zi, ys, INSIDE, finish('paint', 0xc4b48c));
  m.plane([ux0 + 0.02, ud - 0.022, low], [ux1 - ux0 - 0.04, 0, 0], [0, 0, 0.034], FRONT, f, { layer: 'fit' });
  m.plane([ux0 + 0.02, ud - 0.022, top - 0.034], [ux1 - ux0 - 0.04, 0, 0], [0, 0, 0.034], FRONT, f, { layer: 'fit' });
  for (const [a0, a1] of [[ux0 + 0.022, mid - 0.0015], [mid + 0.0015, ux1 - 0.022]]) sash(m, a0, a1, low + 0.004, top - 0.004, ud, 0.02, 0.048, f, [(a0 + a1) / 2], ys.map((y) => y - 0.009));
  // (dark behind the gaps round the doors, or one looks past their edges at the wall)
  for (const x of [ux0 + 0.021, mid, ux1 - 0.021]) board(m, x - 0.012, x + 0.012, low, top, ud - 0.012, DARK);
  knob(m, mid + 0.024, low + (top - low) * 0.42, ud, 0.01, BRASS);
  // the cornice
  skirt(m, [[-0.002, 0], [0.004, 0.012], [0.004, 0.03], [0.012, 0.045], [0.026, 0.06], [0.03, 0.064], [0.03, 0.085], [-0.02, 0.085]], ux0, ux1, ud, top, f);
  // the good service, plates standing at the back, cups in front
  const lean = unit([0, 1, 0.2]);
  const inner = ux1 - ux0 - 0.04;
  const px = [0.17, 0.5, 0.83].map((k) => ux0 + 0.02 + inner * k);
  px.forEach((x, i) => plate(m, [x, 0.045, low + 0.03 + 0.118], lean, 0.118, home(i % 2 ? 'plateB' : 'plateA')));
  [0.24, 0.76].forEach((k) => plate(m, [ux0 + 0.02 + inner * k, 0.045, ys[0] + 0.098], lean, 0.098, home('plateA')));
  for (const [k, z, y] of [[0.08, 0.2, 0], [0.4, 0.21, 0], [0.62, 0.2, 0], [0.92, 0.21, 0]]) finjan(m, ux0 + 0.02 + inner * k, z, ys[0] + y);
  // a coffee pot in the middle of the middle shelf, a tureen above
  const pot = CHINA;
  spin(m, [mid, 0.17, ys[0]], UP, [[0.04, 0], [0.066, 0.045], [0.058, 0.1], [0.034, 0.145], [0.012, 0.17], [0, 0.19]], pot, 10);
  m.tube([[mid + 0.055, 0.17, ys[0] + 0.05], [mid + 0.09, 0.17, ys[0] + 0.09], [mid + 0.105, 0.17, ys[0] + 0.14]], 0.008, pot, 5);
  spin(m, [mid - inner * 0.28, 0.17, ys[1]], UP, [[0.05, 0], [0.042, 0.012], [0.082, 0.04], [0.1, 0.082], [0.096, 0.09], [0.055, 0.12], [0.016, 0.13], [0.018, 0.145], [0, 0.152]], pot, 12);
  // a pile of bowls and the copper pot for visitors
  const bowls = Array.from({ length: 4 }, (_, i): P2[] => [[0.05, i * 0.018], [0.071, i * 0.018 + 0.026]]).flat();
  spin(m, [mid + inner * 0.2, 0.16, ys[1]], UP, [[0.035, 0], ...bowls, [0.05, 0.062], [0, 0.056]], pot, 12);
  rakweh(m, mid + inner * 0.38, 0.17, ys[1], 2.6);
  solid(0, w, 0, d, 0, low);
  solid(0.02, w - 0.02, 0, ud, low, h - 0.03);
  solid(0, w, 0, ud + 0.02, h - 0.03, h);
};

/** The kitchen's dresser: painted, with a worktop, open racks of blue plates and cups on hooks. */
const plateDresser: Maker = ({ m, w, d, h, solid }) => {
  const paint = finish('paint', 0xa9b4a0, 0.5);
  const inner = finish('paint', 0x8f9d8a, 0.6);
  const low = Math.min(0.86, h * 0.44);
  const [plinth, t, bd, ud] = [0.085, 0.03, d - 0.018, Math.min(0.21, d * 0.46)];
  block(m, 0.03, w - 0.03, 0, bd - 0.04, 0, plinth, DEEP, { skip: ['y0', 'y1', 'b0'] });
  block(m, 0.012, w - 0.012, 0, bd, plinth, low - t, paint, { skip: ['y0', 'y1', 'b0', 'b1'] });
  block(m, 0, w, 0, d, low - t, low, OAK, { bevel: 0.006, skip: ['b0'] });
  const [x0, x1] = [0.012, w - 0.012];
  const n = Math.max(2, Math.round(w / 0.42));
  const each = (x1 - x0 - 0.03) / n;
  const [dy, g] = [low - t - 0.15, 0.003];
  const columns = Array.from({ length: n }, (_, i) => [x0 + 0.03 + i * each, x0 + (i + 1) * each]);
  const holes = columns.flatMap(([a0, a1]) => [[a0, a1, dy + 0.012, low - t - 0.02], [a0, a1, plinth + 0.03, dy - 0.012]]);
  face(m, x0, x1, plinth, low - t, bd, paint, holes);
  const wood = DEEP;
  columns.forEach(([a0, a1], i) => {
    slab(m, a0 + g, a1 - g, dy + 0.012 + g, low - t - 0.02 - g, bd + 0.003, paint);
    knob(m, (a0 + a1) / 2, dy + (low - t - dy) / 2 - 0.004, bd + 0.003, 0.015, wood);
    door(m, a0 + g, a1 - g, plinth + 0.03 + g, dy - 0.012 - g, bd + 0.003, paint, { stile: 0.055, panel: inner });
    knob(m, i % 2 ? a0 + 0.03 : a1 - 0.03, dy - 0.13, bd + 0.003, 0.013, wood);
  });
  // the rack: a boarded back, two sides that step forward, shelves with a rail for the plates
  const top = h - 0.07;
  const s = 0.024;
  m.plane([s, 0.012, low], [w - 2 * s, 0, 0], [0, 0, top - low], FRONT, inner, { layer: 'fit' });
  for (let i = 1; i < 8; i++) {
    const x = s + ((w - 2 * s) * i) / 8;
    m.plane([x - 0.003, 0.015, low + 0.006], [0.006, 0, 0], [0, 0, top - low - 0.012], FRONT, finish('paint', 0x5d6a5c), { layer: 'fit' });
  }
  for (const a of [0.012, w - 0.012 - s]) {
    // (a curve at the foot, where the hands work)
    const c: P2[] = [[0, 0], [ud * 0.62, 0], [ud * 0.62, 0.17], [ud * 0.8, 0.27], [ud, 0.3], [ud, top - low], [0, top - low]];
    const wide = [[c[0], c[1], c[2], [0, 0.17] as P2], [[0, 0.17] as P2, c[2], c[3], [0, 0.27] as P2], [[0, 0.27] as P2, c[3], c[4], [0, 0.3] as P2], [[0, 0.3] as P2, c[4], c[5], c[6]]];
    for (const [x, q] of [[a, -1], [a + s, 1]]) for (const k of wide) m.face(k.map(([z, y]): P3 => [x, z, low + y]), [q, 0, 0], paint, k.map(([z, y]): [number, number] => [z, y]), 'fit');
    c.slice(1, 6).forEach((p, i) => {
      const r = c[i + 2];
      if (i === 5 || r[1] === p[1]) return;
      const l = Math.hypot(r[0] - p[0], r[1] - p[1]);
      m.face([[a, p[0], low + p[1]], [a + s, p[0], low + p[1]], [a + s, r[0], low + r[1]], [a, r[0], low + r[1]]], [0, (r[1] - p[1]) / l, -(r[0] - p[0]) / l], paint, [[0, 0], [s, 0], [s, l], [0, l]], 'fit');
    });
  }
  const [a0, a1] = [0.012 + s, w - 0.012 - s];
  const ys = [low + 0.36, low + 0.36 + (top - low - 0.36) * 0.53];
  for (const y of ys) {
    block(m, a0, a1, 0.012, ud - 0.004, y - 0.02, y, paint, { skip: ['a0', 'a1', 'b0'] });
    block(m, a0, a1, ud - 0.02, ud - 0.01, y + 0.045, y + 0.057, paint, { skip: ['a0', 'a1'] });
  }
  skirt(m, [[-0.004, -0.02], [0, 0], [0.004, 0.02], [0.02, 0.045], [0.024, 0.05], [0.024, 0.07], [-0.02, 0.07]], 0.024, w - 0.024, ud, top, paint);
  m.plane([a0, 0.012, top], [a1 - a0, 0, 0], [0, ud - 0.012, 0], [0, 0, -1], paint, { layer: 'fit', loose: true });
  // plates: big ones above, middling below
  const lean = unit([0, 1, 0.24]);
  const line = (y: number, r: number, count: number, first: number): void => {
    for (let i = 0; i < count; i++) plate(m, [a0 + ((a1 - a0) * (i + 0.5)) / count, 0.055, y + r * 0.98], lean, r, home((i + first) % 2 ? 'plateB' : 'plateA'));
  };
  line(ys[1], Math.min(0.125, (top - ys[1]) * 0.42), Math.round((a1 - a0) / 0.28), 0);
  line(ys[0], Math.min(0.105, (ys[1] - ys[0]) * 0.4), Math.round((a1 - a0) / 0.23), 1);
  // cups on brass hooks under the lower shelf
  const blue = finish('smooth', 0x5c7a9c, 0.22);
  const cups = Math.round((a1 - a0) / 0.23);
  for (let i = 0; i < cups; i++) {
    const [x, z, y] = [a0 + ((a1 - a0) * (i + 0.5)) / cups, ud * 0.62, ys[0] - 0.02];
    m.tube([[x, z, y], [x, z, y - 0.03]], 0.004, BRASS, 3, 'fit', false);
    // (it hangs by its handle: on its side, a little askew)
    const axis = unit([i % 2 ? 0.3 : -0.24, 0.85, -0.42]);
    const up = square(axis)[1];
    const c = add(add([x, z, y - 0.075], up, -0.022), axis, -0.032);
    spin(m, c, axis, [[0.028, 0], [0.038, 0.062], [0.026, 0.01], [0, 0.009]], i % 3 === 1 ? blue : CHINA, 9);
    m.tube([add(add(c, axis, 0.012), up, 0.03), add(add(c, axis, 0.02), up, 0.056), add(add(c, axis, 0.044), up, 0.058), add(add(c, axis, 0.054), up, 0.034)], 0.0045, i % 3 === 1 ? blue : CHINA, 4, 'fit', false);
  }
  // on the worktop: a jug of wooden spoons, a covered crock, the cookery book
  const clay = finish('smooth', 0xa8683f, 0.45);
  spin(m, [w * 0.14, d * 0.45, low], UP, [[0.05, 0], [0.072, 0.05], [0.066, 0.11], [0.05, 0.15], [0.056, 0.165], [0.03, 0.12]], clay, 10);
  for (const [x, z, l] of [[0.03, 0.01, 0.3], [-0.022, 0.012, 0.27]]) {
    const b: P3 = [w * 0.14 + x * 0.3, d * 0.45 + z * 0.3, low + 0.1];
    const e: P3 = [w * 0.14 + x * 1.9, d * 0.45 + z * 1.9, low + l];
    m.tube([b, e], 0.0055, OAK, 4, 'fit', false);
    spin(m, e, unit(add(e, b, -1)), [[0.006, -0.004], [0.019, 0.01], [0.022, 0.03], [0.014, 0.046], [0, 0.051]], OAK, 7, { oval: 0.4 });
  }
  spin(m, [w * 0.84, d * 0.42, low], UP, [[0.07, 0], [0.084, 0.03], [0.084, 0.14], [0.074, 0.168], [0.014, 0.194], [0.018, 0.21], [0, 0.22]], CHINA, 12);
  pile(m, w * 0.42, low, d * 0.66, [7, 13], 0.24, 0.17);
  solid(0, w, 0, d, 0, low);
  solid(0.012, w - 0.012, 0, ud, ys[0] - 0.02, h);
  solid(0.012, 0.036, 0, ud * 0.75, low, ys[0]);
  solid(w - 0.036, w - 0.012, 0, ud * 0.75, low, ys[0]);
  solid(a0, a1, ud * 0.4, ud * 0.95, ys[0] - 0.12, ys[0] - 0.02);
  solid(w * 0.14 - 0.06, w * 0.14 + 0.06, d * 0.45 - 0.06, d * 0.45 + 0.06, low, low + 0.28);
  solid(w * 0.84 - 0.08, w * 0.84 + 0.08, d * 0.42 - 0.08, d * 0.42 + 0.08, low, low + 0.21);
};

/** The wardrobes: the wood, and the panels in it. */
const WARDROBES = [
  [finish('wood', 0x987050, 0.3), finish('wood', 0xb08860, 0.26)],
  [finish('wood', 0x7f9184, 0.5), finish('wood', 0x95a596, 0.5)],
  [finish('wood', 0x6f4a35, 0.28), finish('wood', 0x855a3e, 0.24)],
];

/**
 * A wardrobe of three doors. kind 0: walnut, an oval mirror in the middle door and a suitcase on top; 1: the same,
 * taller, nothing on top; 2: painted green, plain doors, hat boxes; 3: dark, with the mirror, and blankets put away on top.
 */
const wardrobe: Maker = ({ m, w, d, h, kind, solid }) => {
  const [f, veneer] = WARDROBES[Math.max(0, kind - 1)];
  const tall = kind === 1 ? h : h - 0.19;
  const [base, crown, x0, x1, zf] = [0.1, 0.1, 0.03, w - 0.03, d - 0.035];
  block(m, x0, x1, 0, zf, base, tall - crown, f, { skip: ['y0', 'y1', 'b0', 'b1'] });
  // the plinth with a step on top of it, on low feet
  block(m, x0 - 0.012, x1 + 0.012, 0, zf + 0.012, 0.035, base - 0.012, f, { skip: ['y1', 'b0', 'y0'], bevel: 0.004 });
  skirt(m, [[0.012, -0.012], [0, 0]], x0, x1, zf, base, f);
  for (const x of [x0 - 0.008, x1 - 0.082]) block(m, x, x + 0.09, zf - 0.07, zf + 0.006, 0, 0.037, DEEP, { skip: ['y0', 'y1'], bevel: 0.006 });
  // doors: the middle one wider
  const n = w > 1.05 ? 3 : 2;
  const s = 0.032;
  const inner = x1 - x0 - 2 * s;
  const mw = n === 3 ? inner * 0.37 : 0;
  const sw = n === 3 ? (inner - mw) / 2 : inner / 2;
  const [y0, y1] = [base + 0.024, tall - crown - 0.024];
  const spans = n === 3 ? [[x0 + s, x0 + s + sw], [x0 + s + sw, x1 - s - sw], [x1 - s - sw, x1 - s]] : [[x0 + s, x0 + s + sw], [x0 + s + sw, x1 - s]];
  face(m, x0, x1, base, tall - crown, zf, f, [[x0 + s, x1 - s, y0, y1]]);
  const g = 0.002;
  const z = zf + 0.006;
  spans.forEach(([a0, a1], i) => {
    const mirror = kind !== 2 && (n === 3 ? i === 1 : i === 0);
    if (!mirror) {
      // a small panel over a tall one
      door(m, a0 + g, a1 - g, y0 + g, y1 - g, z, f, { stile: 0.06, panel: veneer, raised: 0.03, rail: y0 + (y1 - y0) * 0.68 });
      return;
    }
    slab(m, a0 + g, a1 - g, y0 + g, y1 - g, z, veneer, { up: true });
    const [cx, cy, r] = [(a0 + a1) / 2, y0 + (y1 - y0) * 0.6, (a1 - a0) * 0.36];
    const oval = Math.min(2.1, ((y1 - y0) * 0.34) / r);
    spin(m, [cx, z, cy], FRONT, [[r + 0.026, 0], [r + 0.024, 0.012], [r + 0.008, 0.018], [r, 0.006]], f, 28, { oval });
    disc(m, [cx, z + 0.006, cy], FRONT, r + 0.001, home('glass', [0, 0, 1, 1], 0.09), 28, oval);
    // a small carved panel under it
    const py = y0 + (y1 - y0) * 0.1;
    slopes(m, a0 + 0.09, a1 - 0.09, py - 0.05, py + 0.05, z, 0.012, 0.008, f);
    board(m, a0 + 0.102, a1 - 0.102, py - 0.038, py + 0.038, z + 0.008, veneer);
  });
  // handles where the doors meet, and a key
  const hy = y0 + (y1 - y0) * 0.46;
  for (const x of n === 3 ? [spans[0][1] - 0.028, spans[1][0] + 0.028, spans[2][0] + 0.028] : [spans[0][1] - 0.028, spans[1][0] + 0.028]) {
    block(m, x - 0.011, x + 0.011, z, z + 0.004, hy - 0.05, hy + 0.05, BRASS, { skip: ['b0'] });
    spin(m, [x, z + 0.004, hy + 0.012], FRONT, [[0.006, 0], [0.012, 0.012], [0.008, 0.022], [0, 0.024]], BRASS, 8);
  }
  // the cornice, a swelling one
  const cy = tall - crown;
  skirt(m, [[0, 0], [0.008, 0.012], [0.008, 0.032], [0.016, 0.052], [0.03, 0.07], [0.033, 0.076], [0.033, crown - 0.004], [0.029, crown]], x0, x1, zf, cy, f);
  m.plane([x0 - 0.029, 0, tall], [x1 - x0 + 0.058, 0, 0], [0, zf + 0.029, 0], UP, f, { layer: 'fit' });
  solid(0, w, 0, d - 0.01, 0, tall);
  if (kind === 1) return;
  if (kind === 2) {
    // two hat boxes, a ribbon round the big one
    for (const [x, r, high, c, band] of [[w * 0.36, 0.17, 0.15, 0xb9a68c, 0x7a3f3a], [w * 0.66, 0.135, 0.125, 0x5d6f7c, 0xc9bda2]]) {
      const [card, ribbon] = [finish('cloth', c, 0.7), finish('cloth', band, 0.6)];
      spin(m, [x, 0.25, tall], UP, [[r - 0.006, 0.002], [r - 0.006, high - 0.045]], card, 20);
      spin(m, [x, 0.25, tall], UP, [[r, high - 0.045], [r, high - 0.004], [r - 0.004, high], [0, high]], ribbon, 20);
      solid(x - r * 0.9, x + r * 0.9, 0.25 - r * 0.9, 0.25 + r * 0.9, tall, tall + high);
    }
    return;
  }
  if (kind === 3) {
    // blankets folded away for the summer
    let y = tall + 0.002;
    for (const [c, t, inset] of [[0x8d5a48, 0.055, 0], [0xb9ab8c, 0.05, 0.012], [0x5f6f78, 0.045, 0.02]]) {
      const [a0, a1] = [w * 0.3 + inset, w * 0.3 + 0.62 - inset];
      const wool = finish('cloth', c, 0.9);
      for (const k of [0, 1]) block(m, a0 + k * 0.006, a1, 0.06, 0.45 - inset, y + (k * t) / 2, y + ((k + 1) * t) / 2 - 0.002, wool, { bevel: t * 0.22, skip: ['y0'] });
      y += t;
    }
    solid(w * 0.3, w * 0.3 + 0.62, 0.06, 0.45, tall, y);
    return;
  }
  // the suitcase: pasteboard and leather corners, a coat of dust
  const [cx0, cx1, cz0, cz1, ch] = [w * 0.36, w * 0.36 + 0.62, 0.08, 0.46, 0.17];
  const card = finish('cloth', 0x8a5f3e, 0.75);
  const hide = finish('smooth', 0x563826, 0.5);
  block(m, cx0, cx1, cz0, cz1, tall + 0.004, tall + ch, card, { bevel: 0.012, skip: ['y0'] });
  block(m, cx0 - 0.003, cx1 + 0.003, cz0 - 0.003, cz1 + 0.003, tall + ch * 0.62, tall + ch * 0.62 + 0.008, hide, { skip: ['y0', 'y1'] });
  for (const x of [cx0 + 0.13, cx1 - 0.13 - 0.03]) {
    block(m, x, x + 0.03, cz0 + 0.004, cz1 + 0.004, tall + 0.004, tall + ch + 0.003, hide, { skip: ['y0', 'b0'] });
    block(m, x - 0.004, x + 0.034, cz1 + 0.004, cz1 + 0.009, tall + ch * 0.44, tall + ch * 0.62, BRASS, { skip: ['b0'] });
  }
  const mid = (cx0 + cx1) / 2;
  m.tube([[mid - 0.07, cz1, tall + ch * 0.4], [mid - 0.055, cz1 + 0.025, tall + ch * 0.36], [mid + 0.055, cz1 + 0.025, tall + ch * 0.36], [mid + 0.07, cz1, tall + ch * 0.4]], 0.008, hide, 6);
  solid(cx0, cx1, cz0, cz1, tall, tall + ch);
};

/** Bookshelves over a pair of cupboard doors: books that are read, a radio, a vase. kind 1: darker, other books, and more of them where the radio was. */
const bookcase: Maker = ({ m, w, d, h, kind, solid }) => {
  const f = finish('wood', kind ? 0x855c42 : 0xa67e58, 0.4);
  const read = (books: readonly number[]): number[] => books.map((k) => (kind ? 24 - k : k));
  const [low, base, s, crown] = [0.5, 0.075, 0.024, 0.05];
  const back = finish('wood', 0x8a6848, 0.7);
  block(m, 0.012, w - 0.012, 0, d - 0.03, 0, base, DEEP, { skip: ['y0', 'y1', 'b0'] });
  // the cupboard comes a little forward of the shelves
  const zu = d - 0.035;
  block(m, 0, w, 0, d - 0.006, base, low - 0.02, f, { skip: ['y0', 'y1', 'b0', 'b1'] });
  block(m, 0, w, 0, d, low - 0.02, low, f, { bevel: 0.004, skip: ['b0'] });
  const mid = w / 2;
  const holes = [[0.022, mid - 0.0, base + 0.02, low - 0.034], [mid + 0.0, w - 0.022, base + 0.02, low - 0.034]];
  face(m, 0, w, base, low - 0.02, d - 0.006, f, [[0.022, w - 0.022, base + 0.02, low - 0.034]]);
  holes.forEach(([a0, a1, b0, b1], i) => {
    door(m, a0 + 0.002, a1 - 0.002, b0 + 0.003, b1 - 0.003, d - 0.001, f, { stile: 0.05 });
    knob(m, i ? a0 + 0.026 : a1 - 0.026, b1 - 0.08, d - 0.001, 0.011, BRASS);
  });
  for (const x of [0, w - s]) block(m, x, x + s, 0, zu, low, h - crown, f, { bevel: 0.003, skip: ['y0', 'y1', 'b0'] });
  m.plane([s, 0.01, low], [w - 2 * s, 0, 0], [0, 0, h - crown - low], FRONT, back, { layer: 'fit', turned: true });
  const n = 4;
  const each = (h - crown - low) / n;
  const y = Array.from({ length: n }, (_, i) => low + i * each);
  for (const q of y.slice(1)) block(m, s, w - s, 0.01, zu - 0.008, q - 0.022, q, f, { skip: ['a0', 'a1', 'b0'] });
  m.plane([s, 0.01, h - crown], [w - 2 * s, 0, 0], [0, zu - 0.01, 0], [0, 0, -1], f, { layer: 'fit', loose: true });
  skirt(m, [[0, -0.02], [0.004, -0.008], [0.004, 0.004], [0.018, 0.026], [0.022, 0.03], [0.022, crown], [-0.02, crown]], 0.022, w - 0.022, zu, h - crown, f);
  // the books, by hand
  const [z, deep, most] = [zu - 0.03, 0.2, each - 0.055];
  const [a, b] = [s + 0.004, w - s - 0.004];
  row(m, a, w * 0.52, y[0], z, deep, most, read([1, 4, 0, 5, 6, 2, 17, 3, 7, 8]));
  if (kind) pile(m, w * 0.62, y[0], z, read([0, 20, 4, 6]), Math.min(0.26, w * 0.3));
  else {
    // the radio: brown bakelite, its dial and a cloth front
    const bake = finish('smooth', 0x5a3524, 0.2);
    const [rx0, rx1, rz] = [w * 0.56, w * 0.56 + Math.min(0.34, w * 0.4), z];
    block(m, rx0, rx1, rz - 0.15, rz, y[0], y[0] + 0.21, bake, { bevel: 0.014, skip: ['y0'] });
    slopes(m, rx0 + 0.025, rx1 - 0.025, y[0] + 0.085, y[0] + 0.185, rz + 0.001, 0.006, -0.006 + 0.012, bake);
    board(m, rx0 + 0.031, rx1 - 0.031, y[0] + 0.091, y[0] + 0.179, rz + 0.007, finish('cloth', 0xb59a6a));
    lay(m, [rx0 + 0.03, rz + 0.004, y[0] + 0.032], [rx1 - rx0 - 0.06, 0, 0], [0, 0, 0.042], home('dial', [0.1, 0, 0.9, 1], 0.2));
    for (const x of [rx0 + 0.045, rx1 - 0.045]) spin(m, [x, rz, y[0] + 0.018], FRONT, [[0.011, 0.002], [0.01, 0.018], [0, 0.019]], IVORY, 8);
  }
  // second shelf: a run of novels, a gap, one fallen against the rest, three in a pile
  const last = row(m, a, w * 0.52, y[1], z, deep, most, read([9, 11, 8, 12, 18, 19, 10, 13, 20, 14, 16, 21]));
  book(m, last + 0.002, y[1], z - 0.004, deep, most * 0.8, 15, [true, true], 0.2);
  pile(m, w * 0.69, y[1], z, read([5, 12, 3]), Math.min(0.24, b - w * 0.69 - 0.02));
  // third: the vase between two rows
  row(m, a, w * 0.38, y[2], z, deep, most, read([3, 0, 2, 14, 17, 11]));
  row(m, w * 0.62, b, y[2], z, deep, most, read([13, 16, 8, 23, 24, 10, 9, 19, 12]));
  spin(m, [w * 0.5, z - 0.09, y[2]], UP, [[0.034, 0], [0.06, 0.055], [0.064, 0.095], [0.04, 0.15], [0.026, 0.185], [0.034, 0.205], [0.026, 0.205], [0.02, 0.18]], finish('smooth', kind ? 0x8c4a36 : 0x3f6f78, 0.16), 14);
  // the top: the big ones, and a pile of papers
  pile(m, a + 0.02, y[3], z, read([0, 7, 18]), Math.min(0.27, w * 0.27));
  row(m, w * 0.36, w * 0.8, y[3], z, deep, most, read([6, 5, 1, 21, 20, 15, 2, 4, 9, 22]));
  solid(0, w, 0, d, 0, low);
  for (const x of [0, w - s]) solid(x, x + s, 0, zu, low, h);
  for (const q of [...y.slice(1), h - 0.02]) solid(s, w - s, 0, zu, q - 0.022, q);
  solid(s, w - s, 0, 0.05, low, h);
  for (const q of y) solid(s, w - s, 0.05, z, q, q + most * 0.88);
};

/** A chest of drawers, a lace mat on it and a photograph in a frame. */
const chest: Maker = ({ m, w, d, h, solid }) => {
  // (in a box higher than it is, the frame on top is inside the box)
  const tall = Math.min(h, 0.85);
  const f = finish('wood', 0x8e6749, 0.32);
  const front = finish('wood', 0xb18a62, 0.28);
  const [base, t, x0, x1, zf] = [0.12, 0.026, 0.018, w - 0.018, d - 0.02];
  block(m, x0, x1, 0, zf, base, tall - t, f, { skip: ['y0', 'y1', 'b0', 'b1'] });
  block(m, 0, w, 0, d, tall - t, tall, f, { bevel: 0.007, skip: ['b0'] });
  // bracket feet: a board cut away between them
  const cut = (len: number): Cut => [[0.1, 0, 0.03], [0.13, 0, 0.075], [len - 0.13, 0, 0.075], [len - 0.1, 0, 0.03]];
  fret(m, [x0 - 0.006, zf + 0.006, 0], RIGHT, FRONT, x1 - x0 + 0.012, base, 0.018, [cut(x1 - x0 + 0.012)], f, { back: false });
  for (const [x, o] of [[x0 - 0.006, -1], [x1 + 0.006, 1]]) fret(m, [x, 0, 0], FRONT, [o, 0, 0], zf + 0.006, base, 0.018, [[[0.1, 0, 0.03], [0.13, 0, 0.075], [zf - 0.12, 0, 0.075], [zf - 0.09, 0, 0.03]]], f, { back: false });
  skirt(m, [[0.006, 0], [0, 0.008]], x0, x1, zf, base, f);
  // two small drawers over three wide ones, each a little deeper than the one above
  const y1 = tall - t;
  const room = y1 - base - 0.02;
  const deep = [0.27, 0.27, 0.25, 0.21];
  const holes: number[][] = [];
  let y = base + 0.014;
  deep.forEach((k, i) => {
    const b1 = y + room * k - 0.012;
    if (i < 3) holes.push([x0 + 0.026, x1 - 0.026, y, b1]);
    else holes.push([x0 + 0.026, w / 2 - 0.01, y, b1], [w / 2 + 0.01, x1 - 0.026, y, b1]);
    y += room * k;
  });
  face(m, x0, x1, base, y1, zf, f, holes);
  holes.forEach(([a0, a1, b0, b1]) => {
    const g = 0.003;
    slab(m, a0 + g, a1 - g, b0 + g, b1 - g, zf + 0.005, front, { e: 0.007 });
    const mid = (b0 + b1) / 2 + 0.01;
    if (a1 - a0 > w * 0.6) for (const k of [0.2, 0.8]) drop(m, a0 + (a1 - a0) * k, mid, zf + 0.005, 0.105);
    else drop(m, (a0 + a1) / 2, mid, zf + 0.005, 0.105);
  });
  const z = d * 0.52;
  doily(m, w * 0.5, z, tall, Math.min(0.2, d * 0.42));
  standing(m, w * 0.5, z + 0.02, tall + 0.004, 0.24, 0.2, 'bridge', GILT);
  // a little box and a scent bottle
  block(m, w * 0.77, w * 0.77 + 0.15, z - 0.05, z + 0.05, tall, tall + 0.052, MAHOGANY, { skip: ['y0', 'y1'] });
  block(m, w * 0.77 - 0.004, w * 0.77 + 0.154, z - 0.054, z + 0.054, tall + 0.054, tall + 0.07, MAHOGANY, { bevel: 0.005 });
  spin(m, [w * 0.24, z + 0.03, tall], UP, [[0.03, 0], [0.034, 0.03], [0.024, 0.06], [0.009, 0.078], [0.009, 0.09]], finish('smooth', 0x9c6a72, 0.12), 8);
  spin(m, [w * 0.24, z + 0.03, tall + 0.09], UP, [[0.007, 0], [0.016, 0.016], [0, 0.036]], BRASS, 7);
  solid(0, w, 0, d, 0, tall);
  solid(w * 0.5 - 0.12, w * 0.5 + 0.12, z - 0.03, z + 0.03, tall, tall + 0.2);
  solid(w * 0.77, w * 0.77 + 0.15, z - 0.05, z + 0.05, tall, tall + 0.07);
};

/** A bride's chest: walnut set with pearl and brass nails, on feet cut from one board. */
const bridalChest: Maker = ({ m, w, d, h, solid }) => {
  const f = finish('wood', 0x80573e, 0.36);
  const [base, lid, x0, x1, zf] = [0.1, 0.085, 0.02, w - 0.02, d - 0.025];
  const y1 = h - lid;
  block(m, x0, x1, 0, zf, base, y1, f, { skip: ['y0', 'y1', 'b0', 'b1'] });
  // the front: a print and its mirror, framed by the wood
  const s = 0.03;
  m.plane([x0, zf, base], [x1 - x0, 0, 0], [0, 0, y1 - base], FRONT, f, { layer: 'fit', holes: [{ s0: s, s1: x1 - x0 - s, t0: s, t1: y1 - base - s }] });
  const chart = m.charts.length - 1;
  const [a0, a1, b0, b1] = [x0 + s, x1 - s, base + s, y1 - s];
  // (a star between two arches, the one the other's mirror)
  const side = Math.min((b1 - b0) * 0.92, (a1 - a0) * 0.36);
  for (const [l, r, name, turn] of [[a0, a0 + side, 'bridal', false], [a0 + side, a1 - side, 'medallion', false], [a1 - side, a1, 'bridal', true]] as const) {
    const [u0, v0, u1, v1] = (name === 'bridal' ? home(name) : crop(name, r - l, b1 - b0)).at;
    const [ul, ur] = turn ? [u1, u0] : [u0, u1];
    m.face([[l, zf, b0], [r, zf, b0], [r, zf, b1], [l, zf, b1]], FRONT, finish('home', 0xffffff, 0.34), [[ul, v1], [ur, v1], [ur, v0], [ul, v0]], 'fit', chart, [[l - x0, s], [r - x0, s], [r - x0, b1 - base], [l - x0, b1 - base]]);
  }
  for (const x of [a0 + side, a1 - side]) block(m, x - 0.007, x + 0.007, zf, zf + 0.008, b0, b1, f, { bevel: 0.003, skip: ['b0'] });
  // the lid: a moulded edge
  skirt(m, [[0, 0], [0.014, 0.01], [0.014, 0.022], [0.02, 0.026], [0.02, lid - 0.024], [0.0135, lid - 0.017]], x0, x1, zf, y1, f);
  const [lx0, lx1, lz1] = [x0 - 0.014, x1 + 0.014, zf + 0.014];
  block(m, lx0, lx1, 0, lz1, h - 0.018, h - 0.005, f, { skip: ['b0', 'y0', 'y1'] });
  lip(m, lx0, lx1, 0, lz1, h, 0.005, f);
  // a band of pearl round the lid
  const strip = home('inlay', [0, 0, 1, 1], 0.34);
  const [e, b] = [0.05, 0.05];
  const [n, k] = [Math.round((lx1 - lx0 - 2 * e - 2 * b) / (b * 4)), Math.round((lz1 - 2 * e) / (b * 4))];
  inlaidTop(m, lx0 + 0.005, lx1 - 0.005, 0.005, lz1 - 0.005, h, f, [
    { at: [lx0 + e + b, e, lx1 - e - b, e + b], print: strip, times: n },
    { at: [lx0 + e + b, lz1 - e - b, lx1 - e - b, lz1 - e], print: strip, times: n },
    { at: [lx0 + e, e, lx0 + e + b, lz1 - e], print: strip, times: k, turned: true },
    { at: [lx1 - e - b, e, lx1 - e, lz1 - e], print: strip, times: k, turned: true },
  ]);
  block(m, x0 - 0.0235, x1 + 0.0235, 0.002, zf + 0.0235, h - 0.05, h - 0.044, BRASS, { skip: ['b0', 'y0', 'y1'] });
  // feet
  const cut = (l: number): Cut => [[0.11, 0, 0.02], [0.135, 0, 0.05], [0.17, 0, 0.066], [l / 2 - 0.05, 0, 0.066], [l / 2, 0, 0.05], [l / 2 + 0.05, 0, 0.066], [l - 0.17, 0, 0.066], [l - 0.135, 0, 0.05], [l - 0.11, 0, 0.02]];
  const long = x1 - x0 + 0.02;
  fret(m, [x0 - 0.01, zf + 0.01, 0], RIGHT, FRONT, long, base, 0.02, [cut(long)], f, { back: false });
  for (const [x, o] of [[x0 - 0.01, -1], [x1 + 0.01, 1]]) fret(m, [x, 0, 0], FRONT, [o, 0, 0], zf + 0.01, base, 0.02, [[[0.1, 0, 0.02], [0.13, 0, 0.066], [zf - 0.12, 0, 0.066], [zf - 0.09, 0, 0.02]]], f, { back: false });
  skirt(m, [[0.01, 0], [0, 0.01]], x0, x1, zf, base, f);
  // brass corners, the hasp and a handle at each end
  const mid = w / 2;
  for (const x of [x0 - 0.002, x1 - 0.026]) for (const y of [base + 0.004, y1 - 0.034]) block(m, x, x + 0.028, zf + 0.003, zf + 0.006, y, y + 0.03, BRASS, { skip: ['b0'] });
  m.plate([mid, zf + 0.004, y1 - 0.055], [-1, 0, 0], UP, [[-0.02, 0.055], [-0.026, 0.02], [-0.014, -0.0], [0, -0.012], [0.014, 0.0], [0.026, 0.02], [0.02, 0.055]], 0.004, BRASS, { back: false });
  block(m, mid - 0.01, mid + 0.01, zf + 0.008, zf + 0.013, y1 - 0.042, h - 0.022, BRASS, { bevel: 0.002, skip: ['b0'] });
  spin(m, [mid, zf + 0.013, y1 - 0.03], FRONT, [[0.012, 0], [0.012, 0.006], [0, 0.009]], BRASS, 8);
  for (const [x, o] of [[x0, -1], [x1, 1]]) {
    const [zc, yc] = [zf / 2, y1 - 0.13];
    m.tube([[x, zc - 0.055, yc], [x + o * 0.02, zc - 0.05, yc - 0.03], [x + o * 0.02, zc + 0.05, yc - 0.03], [x, zc + 0.055, yc]], 0.006, BRASS, 6);
  }
  solid(0.01, w - 0.01, 0, d - 0.015, 0, h);
};
// ---- machines and music ----------------------------------------------------------------

/** A rectangle with its corners cut by `c`, standing across the piece at `x`. */
const upright = (x: number, z0: number, z1: number, y0: number, y1: number, c: number): P3[] => level(z0, z1, y0, y1, 0, c).map(([z, y]) => [x, z, y]);

/** A treadle sewing machine on its cast-iron stand, a piece of work under the needle. */
const sewingMachine: Maker = ({ m, w, d, h, solid }) => {
  const table = h - 0.24;
  const wood = finish('wood', 0x9a6c46, 0.36);
  const [z0, z1] = [0.02, d - 0.02];
  block(m, 0, w, z0, z1, table - 0.022, table, wood, { bevel: 0.005 });
  // a shallow drawer under each end
  const [dw, dy] = [w * 0.19, table - 0.022];
  for (const x of [0.03, w - 0.03 - dw]) {
    block(m, x, x + dw, z0 + 0.04, z1 - 0.03, dy - 0.13, dy, wood, { skip: ['y1', 'b1'] });
    face(m, x, x + dw, dy - 0.13, dy, z1 - 0.03, wood, [[x + 0.012, x + dw - 0.012, dy - 0.118, dy - 0.01]]);
    slab(m, x + 0.015, x + dw - 0.015, dy - 0.115, dy - 0.013, z1 - 0.026, wood);
    knob(m, x + dw / 2, dy - 0.064, z1 - 0.026, 0.011, BRASS);
  }
  // the iron: a frame of flat curves at each side
  const [r, zc] = [0.0105, d / 2];
  const [xl, xr] = [w * 0.27, w * 0.73];
  for (const x of [xl, xr]) {
    for (const s of [-1, 1]) {
      const at = (z: number, y: number): P3 => [x, zc + s * z, y];
      m.tube(curve([at(d * 0.36, dy), at(d * 0.2, dy * 0.66), at(d * 0.22, dy * 0.36), at(d * 0.37, dy * 0.09), at(d * 0.42, 0)]), r, IRON, 4, 'fit', false);
      // a scroll inside each leg
      m.tube(curve([at(0, dy * 0.8), at(d * 0.13, dy * 0.68), at(d * 0.05, dy * 0.5), at(0, dy * 0.42)]), 0.0085, IRON, 4, 'fit', false);
      m.tube([at(0, dy * 0.42), at(d * 0.07, dy * 0.345), at(d * 0.15, dy * 0.3), at(d * 0.25, dy * 0.28)], 0.0085, IRON, 4, 'fit', false);
    }
    block(m, x - 0.012, x + 0.012, zc - d * 0.37, zc + d * 0.37, dy - 0.016, dy, IRON, { skip: ['y1'] });
    block(m, x - 0.01, x + 0.01, zc - d * 0.34, zc + d * 0.34, dy * 0.15, dy * 0.15 + 0.022, IRON);
  }
  // crossed braces at the back, a ring where they meet
  const zb = zc - d * 0.24;
  const [cx, cy, R] = [w / 2, dy * 0.6, 0.055];
  for (const s of [-1, 1]) for (const t of [-1, 1]) m.tube([[cx + s * R * 0.7, zb, cy + t * R * 0.7], [cx + s * (xr - cx), zb - (t > 0 ? 0.02 : -0.03), cy + t * dy * 0.27]], 0.0085, IRON, 5, 'fit', false);
  spin(m, [cx, zb, cy], FRONT, [[R + 0.009, -0.007], [R + 0.009, 0.007], [R - 0.009, 0.007], [R - 0.009, -0.007], [R + 0.009, -0.007]], IRON, 12, { flat: true });
  // the treadle: an open grating
  const [tx0, tx1, tz0, tz1, ty] = [xl + 0.05, xr - 0.06, zc - 0.05, zc + 0.17, 0.085];
  for (const z of [tz0, tz1 - 0.02]) block(m, tx0, tx1, z, z + 0.02, ty, ty + 0.014, IRON);
  for (const x of [tx0, tx1 - 0.02]) block(m, x, x + 0.02, tz0 + 0.02, tz1 - 0.02, ty, ty + 0.014, IRON, { skip: ['b0', 'b1'] });
  const bars = 6;
  for (let i = 1; i < bars; i++) {
    const x = tx0 + ((tx1 - tx0) * i) / bars;
    block(m, x - 0.008, x + 0.008, tz0 + 0.02, tz1 - 0.02, ty + 0.002, ty + 0.012, IRON, { skip: ['b0', 'b1'] });
  }
  m.tube([[tx0 - 0.055, zc + 0.05, ty + 0.007], [tx1 + 0.06, zc + 0.05, ty + 0.007]], 0.008, IRON, 5, 'fit', false);
  // the driving wheel, its rod and its belt
  const [wx, wz, wy, wr] = [xr - 0.035, zc + 0.02, dy * 0.47, 0.145];
  spin(m, [wx, wz, wy], RIGHT, [[wr, -0.009], [wr, 0.009], [wr - 0.017, 0.009], [wr - 0.017, -0.009], [wr, -0.009]], IRON, 18, { flat: true });
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5 + 0.3;
    m.tube([[wx, wz, wy], [wx, wz + Math.cos(a) * (wr - 0.01), wy + Math.sin(a) * (wr - 0.01)]], 0.008, IRON, 4, 'fit', false);
  }
  spin(m, [wx - 0.02, wz, wy], RIGHT, [[0, 0], [0.02, 0.002], [0.02, 0.05], [0, 0.052]], IRON, 8);
  m.tube([[wx - 0.022, tz1 - 0.05, ty + 0.01], [wx - 0.022, wz + 0.045, wy + 0.01]], 0.0075, IRON, 5, 'fit', false);
  const hx = xr + 0.022;
  for (const s of [-1, 1]) m.tube([[wx, wz + s * (wr - 0.006), wy + 0.02], [hx - 0.012, wz + s * 0.045, table + 0.155]], 0.004, finish('cloth', 0x5a3c28), 4, 'fit', false);
  // the head: bed, pillar, arm and nose, all of one casting
  const black = finish('smooth', 0x26231f, 0.16);
  const T = table;
  const [bx0, bz] = [xl + 0.03, wz];
  loft(m, [level(bx0, xr, bz - 0.095, bz + 0.095, T, 0.012), level(bx0, xr, bz - 0.095, bz + 0.095, T + 0.016, 0.012), level(bx0 + 0.006, xr - 0.006, bz - 0.089, bz + 0.089, T + 0.022, 0.012)], black, [false, true]);
  const px = xr - 0.052;
  loft(m, [level(px - 0.056, px + 0.048, bz - 0.062, bz + 0.062, T + 0.02, 0.02), level(px - 0.038, px + 0.04, bz - 0.046, bz + 0.046, T + 0.045, 0.018), level(px - 0.033, px + 0.036, bz - 0.04, bz + 0.04, T + 0.1, 0.016), level(px - 0.044, px + 0.037, bz - 0.042, bz + 0.042, T + 0.145, 0.016)], black, [false, false]);
  const nose = bx0 + 0.03;
  loft(m, [upright(xr - 0.006, bz - 0.03, bz + 0.03, T + 0.135, T + 0.197, 0.018), upright(xr - 0.018, bz - 0.042, bz + 0.042, T + 0.125, T + 0.205, 0.018), upright(px - 0.05, bz - 0.04, bz + 0.04, T + 0.13, T + 0.204, 0.016), upright(nose + 0.06, bz - 0.034, bz + 0.034, T + 0.137, T + 0.196, 0.014), upright(nose, bz - 0.034, bz + 0.034, T + 0.132, T + 0.196, 0.014)], black, [true, true]);
  loft(m, [level(nose + 0.002, nose + 0.056, bz - 0.03, bz + 0.03, T + 0.092, 0.012), level(nose, nose + 0.058, bz - 0.034, bz + 0.034, T + 0.15, 0.012)], black, [true, false]);
  // gold on the arm and on the pillar
  const [gx0, gx1] = [nose + 0.066, px - 0.052];
  lay(m, [gx0, bz + 0.0375, T + 0.145], [gx1 - gx0, 0.0055, 0], [0, 0, 0.047], home('machine', [0, 0, 1, 1], 0.18));
  lay(m, [px - 0.018, bz + 0.0445, T + 0.05], [0.04, 0, 0], [0, 0, 0.05], home('machine', [0.02, 0, 0.26, 1], 0.18));
  // bright parts: the plate over the needle, the needle bar and foot, the hand wheel, a reel of thread
  block(m, nose - 0.004, nose, bz - 0.022, bz + 0.022, T + 0.1, T + 0.188, NICKEL, { skip: ['a1'] });
  block(m, nose - 0.02, nose + 0.05, bz - 0.04, bz + 0.04, T + 0.022, T + 0.0265, NICKEL, { skip: ['y0'] });
  for (const [z, y] of [[0.008, 0.05], [-0.012, 0.034]]) m.tube([[nose + 0.026, bz + z, T + 0.094], [nose + 0.026, bz + z, T + y]], 0.0045, NICKEL, 5);
  block(m, nose + 0.016, nose + 0.036, bz - 0.022, bz + 0.012, T + 0.032, T + 0.037, NICKEL, { skip: ['y0'] });
  spin(m, [xr - 0.004, bz, T + 0.165], RIGHT, [[0.024, 0], [0.06, 0.006], [0.065, 0.016], [0.06, 0.027], [0.05, 0.027]], NICKEL, 16);
  spin(m, [xr - 0.004, bz, T + 0.165], RIGHT, [[0.05, 0.027], [0.044, 0.014], [0.018, 0.016], [0, 0.03]], black, 16);
  spin(m, [px - 0.02, bz, T + 0.204], UP, [[0.013, 0], [0.013, 0.003], [0.0105, 0.005], [0.0105, 0.027], [0.013, 0.029], [0, 0.032]], finish('cloth', 0xa2413a), 8);
  // the work: flowered cotton going under the foot and falling over the front
  const roses = [252, 77, 334, 147]; // (their place on the page `rug`: ROSES in seats.ts)
  const half = [0, 0.5, 1, 0.5, 0, 0.5, 1];
  // (over the bed, down its side, across the table, over the edge; the last rows hang in folds, one corner lower)
  const edge = z1 - bz;
  const falls = [[-0.06, 0.029], [0.082, 0.029], [0.108, 0.006], [edge - 0.004, 0.005], [edge + 0.012, -0.012], [edge + 0.013, -0.09], [edge + 0.01, -0.185]];
  const cotton = falls.map(([z, y], i) => half.map((_, k): P3 => {
    const [s, loose] = [k / 6, Math.max(0, i - 3) / 3];
    const wave = Math.sin(k * 2.1 + 0.6);
    return [nose - 0.07 + s * (0.25 - 0.03 * loose) + 0.012 * i * (1 - s), bz + z + 0.016 * loose * (1 + wave) + (i === 0 ? 0.02 * wave : 0), T + y + (i === 2 || i === 3 ? 0.003 * (1 + wave) : 0) - loose * loose * (0.045 * (1 - s) - 0.006 * wave)];
  }));
  hung(m, cotton, finish('rug', 0xdfe3e6), (i, k) => [(roses[0] + 0.5 + half[k] * (roses[2] - roses[0] - 1)) / 512, (roses[1] + 0.5 + half[i] * (roses[3] - roses[1] - 1)) / 512], (i) => (i < 4 ? UP : FRONT));
  solid(0, w, z0, z1, table - 0.022, table);
  for (const x of [0.03, w - 0.03 - dw]) solid(x, x + dw, z0 + 0.04, z1 - 0.03, dy - 0.13, dy);
  for (const x of [xl, xr]) solid(x - 0.015, x + 0.015, zc - d * 0.36, zc + d * 0.36, 0, dy);
  solid(tx0, tx1, tz0, tz1, ty, ty + 0.014);
  solid(wx - 0.02, wx + 0.02, wz - 0.13, wz + 0.13, wy - 0.13, wy + 0.13);
  solid(xl, xr, zb - 0.02, zb + 0.02, dy * 0.35, dy * 0.88);
  solid(bx0, xr, bz - 0.095, bz + 0.095, table, table + 0.026);
  solid(nose, xr + 0.03, bz - 0.045, bz + 0.045, table + 0.09, table + 0.205);
  solid(px - 0.045, px + 0.045, bz - 0.045, bz + 0.045, table, table + 0.205);
};

/** A radio cabinet of the 1950s: a cloth front behind slats, a lit-up dial, ivory keys. */
const radiogram: Maker = ({ m, w, d, h, solid }) => {
  const f = finish('wood', 0x976a48, 0.3);
  const [leg, zf] = [0.17, d - 0.03];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot: P3 = [w / 2 + sx * (w / 2 - 0.05), d / 2 + sz * (d / 2 - 0.05), 0];
    const head: P3 = [w / 2 + sx * (w / 2 - 0.1), d / 2 + sz * (d / 2 - 0.09), leg];
    const l = Math.hypot(...add(head, foot, -1));
    spin(m, foot, unit(add(head, foot, -1)), [[0.01, 0], [0.012, 0.03], [0.021, l]], DEEP, 8);
  }
  // the case, its front edges rounded and standing proud of the front
  block(m, 0, w, 0, d - 0.004, leg, h, f, { bevel: 0.014, skip: ['b1', 'b0'] });
  const s = 0.03;
  slopes(m, 0, w, leg, h, d - 0.018, 0.014, 0.014, f);
  slopes(m, 0.014, w - 0.014, leg + 0.014, h - 0.014, d - 0.004, s - 0.014, 0.004, f);
  slopes(m, s, w - s, leg + s, h - s, d, 0.006, zf - d, f);
  const [x0, x1, y0, y1] = [s + 0.006, w - s - 0.006, leg + s + 0.006, h - s - 0.006];
  const split = y0 + (y1 - y0) * 0.6;
  // below: cloth with a gold thread, slats over it, a brass bead round it
  board(m, x0, x1, y0, split - 0.02, zf, finish('cloth', 0xbfa576));
  for (let i = 1; i < 6; i++) {
    const x = x0 + ((x1 - x0) * i) / 6;
    block(m, x - 0.008, x + 0.008, zf, zf + 0.014, y0, split - 0.02, f, { skip: ['b0', 'y0', 'y1'] });
  }
  block(m, x0, x1, zf, zf + 0.018, split - 0.026, split - 0.016, BRASS, { skip: ['b0', 'a0', 'a1'] });
  block(m, x0, x1, zf, zf + 0.018, y0, y0 + 0.008, BRASS, { skip: ['b0', 'a0', 'a1', 'y0'] });
  // above: a dark panel, the dial leaning back behind a brass rim
  board(m, x0, x1, split - 0.016, y1, zf, finish('wood', 0x7a5236, 0.2));
  const dw = Math.min(0.5, (x1 - x0) * 0.62);
  const [dx0, dx1, dy1] = [w / 2 - dw / 2, w / 2 + dw / 2, y1 - 0.022];
  const dy0 = dy1 - dw * 0.23;
  slopes(m, dx0 - 0.012, dx1 + 0.012, dy0 - 0.012, dy1 + 0.012, zf, 0.006, 0.01, BRASS);
  slopes(m, dx0 - 0.006, dx1 + 0.006, dy0 - 0.006, dy1 + 0.006, zf + 0.01, 0.006, -0.006, BRASS);
  lay(m, [dx0, zf + 0.004, dy0], [dw, 0, 0], [0, 0, dy1 - dy0], home('dial', [0, 0, 1, 1], 0.12));
  const kx = (x0 + dx0) / 2;
  for (const x of [kx, w - kx]) {
    spin(m, [x, zf, (dy0 + dy1) / 2 - 0.01], FRONT, [[0.036, 0], [0.033, 0.006], [0.026, 0.007], [0.024, 0.028], [0, 0.028]], IVORY, 12);
    spin(m, [x, zf + 0.0285, (dy0 + dy1) / 2 - 0.01], FRONT, [[0.012, 0], [0.01, 0.003], [0, 0.0035]], BRASS, 10);
  }
  const n = 8;
  const each = (dw * 0.72) / n;
  const down = 5;
  for (let i = 0; i < n; i++) {
    const x = w / 2 - (each * n) / 2 + i * each;
    const y = split + 0.012;
    block(m, x + 0.002, x + each - 0.002, zf, zf + (i === down ? 0.012 : 0.022), y - (i === down ? 0.004 : 0), y + 0.026, IVORY, { skip: ['b0'] });
  }
  // the line of the lid over the record player
  block(m, 0.004, w - 0.004, 0.02, d - 0.012, h, h + 0.003, DARK, { skip: ['y0', 'y1', 'b0'] });
  block(m, 0, w, 0.01, d - 0.006, h + 0.003, h + 0.017, f, { bevel: 0.005, skip: ['b0'] });
  doily(m, w * 0.3, d * 0.5, h + 0.017, 0.15);
  spin(m, [w * 0.3, d * 0.5, h + 0.021], UP, [[0.036, 0], [0.058, 0.04], [0.054, 0.085], [0.026, 0.14], [0.034, 0.17], [0.02, 0.14]], finish('smooth', 0xb5654a, 0.16), 12);
  standing(m, w * 0.74, d * 0.5, h + 0.019, 0.19, 0.15, 'rocks', WALNUT);
  solid(0, w, 0, d, leg, h + 0.017);
  for (const x of [0.03, w - 0.1]) for (const z of [0.03, d - 0.1]) solid(x, x + 0.07, z, z + 0.07, 0, leg);
  solid(w * 0.3 - 0.05, w * 0.3 + 0.05, d * 0.5 - 0.05, d * 0.5 + 0.05, h, h + 0.17);
  solid(w * 0.74 - 0.09, w * 0.74 + 0.09, d * 0.5 - 0.03, d * 0.5 + 0.03, h, h + 0.16);
};

/** An upright piano, its lid open: keys, candle brackets, a waltz on the desk. */
const piano: Maker = ({ m, w, d, h, solid }) => {
  const f = finish('wood', 0x6f4d3b, 0.26);
  const veneer = finish('wood', 0x8f6448, 0.24);
  const [side, back, bed] = [0.035, d * 0.56, 0.62];
  const cheek = d - 0.02;
  // the case: ends, the board over the feet, the lid
  for (const x of [0.008, w - 0.008 - side]) block(m, x, x + side, 0, back, 0.03, h - 0.025, f, { bevel: 0.004, skip: ['b0', 'y1', 'y0'] });
  block(m, 0, w, 0, back + 0.025, h - 0.025, h, f, { bevel: 0.007, skip: ['b0'] });
  block(m, 0.02, w - 0.02, back - 0.06, back - 0.012, h - 0.04, h - 0.025, f, { skip: ['b0', 'y0', 'y1'] });
  const [x0, x1] = [0.008 + side, w - 0.008 - side];
  block(m, x0, x1, 0, back - 0.02, 0.03, 0.13, f, { bevel: 0.004, skip: ['b0', 'y0', 'a0', 'a1'] });
  // below the keys: one long panel, two brass pedals
  door(m, x0, x1, 0.13, bed, back - 0.035, f, { stile: 0.07, panel: veneer, raised: 0.025 });
  for (const x of [w / 2 - 0.05, w / 2 + 0.05]) {
    block(m, x - 0.011, x + 0.011, back - 0.03, back + 0.07, 0.052, 0.064, BRASS, { bevel: 0.003, skip: ['b0'] });
    spin(m, [x, back + 0.07, 0.05], UP, [[0, 0], [0.02, 0.002], [0.02, 0.014], [0, 0.017]], BRASS, 8);
  }
  // the key bed, its cheeks and the legs under them
  block(m, 0.004, w - 0.004, back - 0.035, cheek, bed, bed + 0.055, f, { bevel: 0.005, skip: ['b0'] });
  for (const x of [0.004, w - 0.004 - 0.05]) {
    // a scrolled end to each side of the keys
    const c: P2[] = [[back, bed + 0.055], [cheek - 0.012, bed + 0.055], [cheek - 0.012, bed + 0.125], [cheek - 0.035, bed + 0.145], [cheek - 0.09, bed + 0.145], [back + 0.05, bed + 0.17], [back, bed + 0.2]];
    for (const [q, o] of [[x, -1], [x + 0.05, 1]]) m.face(c.map(([z, y]): P3 => [q, z, y]), [o, 0, 0], f, c.map(([z, y]): [number, number] => [z, y]), 'fit');
    c.slice(1).forEach((p, i) => {
      const q = c[i + 2];
      if (!q) return;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      m.face([[x, ...p], [x + 0.05, ...p], [x + 0.05, ...q], [x, ...q]], [0, (q[1] - p[1]) / l, -(q[0] - p[0]) / l], f, [[0, 0], [0.05, 0], [0.05, l], [0, l]], 'fit');
    });
    const lx = x + 0.025;
    const lz = cheek - 0.055;
    block(m, lx - 0.032, lx + 0.032, back, cheek - 0.008, 0, 0.05, f, { bevel: 0.006, skip: ['b0', 'y0'] });
    spin(m, [lx, lz, 0.05], UP, [[0.03, 0], [0.032, 0.03], [0.018, 0.06], [0.026, 0.16], [0.032, 0.36], [0.02, 0.43], [0.03, 0.46], [0.03, bed - 0.05]], f, 10);
  }
  // the keys, a red felt behind them, and the board that shuts over them
  const [kx0, kx1, kz0, kz1, ky] = [0.056, w - 0.056, back + 0.045, cheek - 0.022, bed + 0.092];
  const octave = 0.1645;
  const page = home('octave', [0, 0, 1, 1], 0.24);
  const whites = finish('home', 0xffffff, 0.24);
  const [u0, v0, u1, v1] = page.at;
  for (let x = kx0; x < kx1 - 0.001; x += octave) {
    const x2 = Math.min(kx1, x + octave);
    const u = u0 + ((u1 - u0) * (x2 - x)) / octave;
    m.face([[x, kz1, ky], [x2, kz1, ky], [x2, kz0, ky], [x, kz0, ky]], UP, whites, [[u0, v1], [u, v1], [u, v0], [u0, v0]], 'fit');
    m.face([[x, kz1, ky - 0.02], [x2, kz1, ky - 0.02], [x2, kz1, ky], [x, kz1, ky]], FRONT, whites, [[u0, v1], [u, v1], [u, v0], [u0, v0]], 'fit');
  }
  const ebony = finish('smooth', 0x211e1c, 0.22);
  const white = octave / 7;
  for (let i = 1; kx0 + i * white < kx1 - 0.012; i++) {
    if (![1, 2, 4, 5, 6].includes(i % 7)) continue;
    const x = kx0 + i * white;
    const [zb, zf, t] = [kz0, kz0 + (kz1 - kz0) * 0.64, 0.0052];
    // (its front slopes; its sides are nearly upright)
    const top: P3[] = [[x - t + 0.001, zf - 0.007, ky + 0.012], [x + t - 0.001, zf - 0.007, ky + 0.012], [x + t - 0.001, zb, ky + 0.012], [x - t + 0.001, zb, ky + 0.012]];
    const foot: P3[] = [[x - t, zf, ky], [x + t, zf, ky], [x + t, zb, ky], [x - t, zb, ky]];
    const flat: [number, number][] = [[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]];
    m.face(top, UP, ebony, flat, 'fit');
    m.face([foot[0], foot[1], top[1], top[0]], [0, 0.86, 0.5], ebony, flat, 'fit');
    m.face([foot[1], foot[2], top[2], top[1]], RIGHT, ebony, flat, 'fit');
    m.face([foot[3], foot[0], top[0], top[3]], [-1, 0, 0], ebony, flat, 'fit');
  }
  block(m, kx0 - 0.002, kx1 + 0.002, kz1 + 0.002, cheek, bed + 0.055, ky - 0.012, f, { bevel: 0.003, skip: ['y0', 'b0', 'a0', 'a1'] });
  block(m, kx0, kx1, kz0 - 0.006, kz0, ky, ky + 0.016, finish('cloth', 0x8e2f2c), { skip: ['y0', 'b0', 'a0', 'a1'] });
  // the fall board leans against the front, the maker's name on it
  const [fz, fy] = [back - 0.004, ky + 0.012];
  const up: P3 = [0, -0.03, 0.13];
  const lean = unit([0, 0.13, 0.03]);
  m.face([[kx0, fz + 0.045, fy], [kx1, fz + 0.045, fy], [kx1, fz + 0.045 + up[1], fy + up[2]], [kx0, fz + 0.045 + up[1], fy + up[2]]], lean, f, [[0, 0], [kx1 - kx0, 0], [kx1 - kx0, 0.13], [0, 0.13]], 'fit');
  for (const [x, o] of [[kx0, -1], [kx1, 1]]) m.face([[x, back - 0.04, fy - 0.03], [x, fz + 0.045, fy - 0.03], [x, fz + 0.045 + up[1], fy + up[2]], [x, back - 0.04, fy + up[2]]], [o, 0, 0], f, [[0, 0], [0.09, 0], [0.06, 0.13], [0, 0.13]], 'fit');
  block(m, kx0, kx1, fz - 0.01, fz + 0.02, fy + up[2] - 0.004, fy + up[2] + 0.01, f, { bevel: 0.004, skip: ['b0'] });
  lay(m, [w / 2 - 0.075, fz + 0.0405, fy + 0.035], [0.15, 0, 0], [0, -0.0058, 0.025], home('maker', [0, 0, 1, 1], 0.2, 0xd8c0b0));
  // the front over the keys: three panels
  const [py0, py1, pz] = [fy + up[2] + 0.004, h - 0.04, back - 0.022];
  const third = (x1 - x0) * 0.27;
  for (const [a0, a1] of [[x0, x0 + third], [x0 + third, x1 - third], [x1 - third, x1]]) door(m, a0, a1, py0, py1, pz, f, { stile: 0.045, panel: veneer, raised: 0.018 });
  // the desk and the music on it
  const mz = pz + 0.022;
  block(m, w / 2 - 0.2, w / 2 + 0.2, pz, mz + 0.03, py0 + 0.028, py0 + 0.04, f, { bevel: 0.003, skip: ['b0'] });
  const paper: P3 = [0, -0.03, 0.232];
  lay(m, [w / 2 - 0.17, mz + 0.016, py0 + 0.042], [0.17, -0.007, 0], paper, home('music', [0, 0, 0.5, 1], 0.9));
  lay(m, [w / 2, mz + 0.009, py0 + 0.042], [0.17, 0.007, 0], paper, home('music', [0.5, 0, 1, 1], 0.9));
  // a candle bracket each side
  for (const s of [-1, 1]) {
    const x = w / 2 + s * ((x1 - x0) / 2 - third * 0.5);
    const y = py0 + (py1 - py0) * 0.42;
    spin(m, [x, pz - 0.004, y], FRONT, [[0.034, 0], [0.028, 0.006], [0.012, 0.01], [0, 0.014]], BRASS, 10);
    m.tube([[x, pz + 0.004, y], [x + s * 0.012, pz + 0.05, y - 0.022], [x + s * 0.03, pz + 0.095, y - 0.008], [x + s * 0.034, pz + 0.1, y + 0.022]], 0.0055, BRASS, 6, 'fit', false);
    spin(m, [x + s * 0.034, pz + 0.1, y + 0.02], UP, [[0.006, 0], [0.034, 0.012], [0.012, 0.012], [0.012, 0.036], [0, 0.036]], BRASS, 10);
    spin(m, [x + s * 0.034, pz + 0.1, y + 0.05], UP, [[0.0095, 0], [0.0095, 0.09], [0.004, 0.098], [0, 0.112]], finish('smooth', 0xe4d9be, 0.6), 7);
  }
  solid(0, w, 0, back, 0, h);
  solid(0.004, w - 0.004, back, cheek, bed, ky);
  for (const x of [0.004, w - 0.054]) {
    solid(x, x + 0.05, back, cheek - 0.01, 0, 0.05);
    solid(x, x + 0.05, cheek - 0.085, cheek - 0.025, 0, bed);
    solid(x, x + 0.05, back, cheek - 0.012, ky, bed + 0.145);
  }
  for (const s of [-1, 1]) solid(w / 2 + s * ((x1 - x0) / 2 - third * 0.5) - 0.05, w / 2 + s * ((x1 - x0) / 2 - third * 0.5) + 0.05, pz, pz + 0.13, py0 + (py1 - py0) * 0.42 - 0.02, py0 + (py1 - py0) * 0.42 + 0.15);
};

/** A low cabinet with sliding doors and, on it, a television of about 1980 (it stands above the box, up to 1 m). */
const tvUnit: Maker = ({ m, w, d, h, solid }) => {
  const f = finish('wood', 0x9d7048, 0.3);
  const ridge = finish('wood', 0xb38a60, 0.34);
  const [leg, zf, t] = [0.13, d - 0.012, 0.022];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot: P3 = [w / 2 + sx * (w / 2 - 0.09), d / 2 + sz * (d / 2 - 0.05), 0];
    const head: P3 = [w / 2 + sx * (w / 2 - 0.13), d / 2 + sz * (d / 2 - 0.08), leg];
    spin(m, foot, unit(add(head, foot, -1)), [[0.0095, 0], [0.018, Math.hypot(...add(head, foot, -1))]], DEEP, 8);
  }
  block(m, 0, w, 0, d, h - t, h, f, { bevel: 0.004, skip: ['b0'] });
  block(m, 0, w, 0, d, leg, leg + t, f, { bevel: 0.004, skip: ['b0'] });
  for (const x of [0, w - t]) block(m, x, x + t, 0, d, leg + t, h - t, f, { bevel: 0.004, skip: ['b0', 'y0', 'y1'] });
  // an open middle between two ribbed doors
  const [y0, y1] = [leg + t, h - t];
  const dw = (w - 2 * t) * 0.34;
  for (const [a0, a1, hand] of [[t, t + dw, 1], [w - t - dw, w - t, -1]]) {
    m.plane([a0, zf - 0.02, y0], [a1 - a0, 0, 0], [0, 0, y1 - y0], FRONT, ridge, { layer: 'fit', turned: true });
    const n = Math.round(dw / 0.045);
    for (let i = 0; i < n; i++) {
      const x = a0 + ((a1 - a0) * i) / n;
      const x2 = x + (a1 - a0) / n;
      // (half-round ribs: two slopes and a flat)
      const k = (x2 - x) * 0.28;
      m.plane([x + k, zf - 0.008, y0 + 0.004], [x2 - x - 2 * k, 0, 0], [0, 0, y1 - y0 - 0.008], FRONT, ridge, { layer: 'fit', turned: true, uv0: [i * 0.31, i * 0.13] });
      for (const [p, q, o] of [[x + 0.0015, x + k, -1], [x2 - 0.0015, x2 - k, 1]]) m.face([[p, zf - 0.019, y0 + 0.004], [q, zf - 0.008, y0 + 0.004], [q, zf - 0.008, y1 - 0.004], [p, zf - 0.019, y1 - 0.004]], [o * 0.6, 0.8, 0], ridge, [[0, 0], [0, 0.02], [0.3, 0.02], [0.3, 0]], 'fit');
    }
    const hx = hand > 0 ? a1 - 0.05 : a0 + 0.05;
    block(m, hx - 0.007, hx + 0.007, zf - 0.008, zf + 0.012, (y0 + y1) / 2 - 0.055, (y0 + y1) / 2 + 0.055, BRASS, { bevel: 0.003, skip: ['b0'] });
  }
  const [mx0, mx1] = [t + dw, w - t - dw];
  // (its lining lies on the boards, not in them)
  inside(m, mx0, mx1, y0 + 0.004, y1 - 0.004, 0.02, zf - 0.02, [(y0 + y1) / 2 + 0.03], f, finish('wood', 0x85603f, 0.6));
  // two books and two magazines in it
  pile(m, mx0 + 0.04, (y0 + y1) / 2 + 0.03, zf - 0.08, [11, 14], Math.min(0.24, mx1 - mx0 - 0.08));
  for (const [i, name] of (['magB', 'magA'] as const).entries()) {
    const [a0, y] = [mx0 + 0.07 + i * 0.03, y0 + 0.004 + i * 0.011];
    block(m, a0, a0 + 0.2, zf - 0.3 + i * 0.01, zf - 0.05 + i * 0.01, y, y + 0.01, PAPER, { skip: ['y0', 'y1', 'b0'] });
    lay(m, [a0, zf - 0.05 + i * 0.01, y + 0.01], [0.2, 0, 0], [0, -0.25, 0], home(name, [0, 0, 1, 1], 0.3));
  }
  // the set
  const tw = Math.min(0.62, w * 0.52);
  const th = tw * 0.72;
  const [cx, ty] = [w * 0.46, h + 0.018];
  const [x0, x1, top, tz] = [cx - tw / 2, cx + tw / 2, ty + th, d - 0.03];
  const plastic = finish('smooth', 0x2f2b28, 0.42);
  for (const x of [x0 + 0.06, x1 - 0.1]) block(m, x, x + 0.04, tz - 0.3, tz - 0.03, h, ty, plastic, { skip: ['y0', 'y1', 'b0'] });
  block(m, x0, x1, 0.05, tz, ty, top, finish('wood', 0x7a5236, 0.3), { bevel: 0.01, skip: ['b0', 'b1'] });
  slopes(m, x0, x1, ty, top, tz - 0.01, 0.01, 0.014, plastic);
  // the front: the screen's surround and a strip of controls
  const [sx0, sx1, sy0, sy1] = [x0 + 0.036, x0 + tw * 0.76, ty + 0.05, top - 0.036];
  const z = tz + 0.004;
  m.plane([x0 + 0.01, z, ty + 0.01], [tw - 0.02, 0, 0], [0, 0, th - 0.02], FRONT, plastic, { layer: 'fit', holes: [{ s0: sx0 - x0 - 0.01, s1: sx1 - x0 - 0.01, t0: sy0 - ty - 0.01, t1: sy1 - ty - 0.01 }] });
  slopes(m, sx0, sx1, sy0, sy1, z, 0.016, -0.014, finish('smooth', 0x3d3936, 0.35));
  const glass = home('screen', [0, 0, 1, 1], 0.08);
  const [gx0, gx1, gy0, gy1] = [sx0 + 0.016, sx1 - 0.016, sy0 + 0.016, sy1 - 0.016];
  const [cols, lines] = [6, 4];
  const bulge = (i: number, k: number): { p: P3; n: P3; uv: [number, number] } => {
    const [s, v] = [(i / cols) * 2 - 1, (k / lines) * 2 - 1];
    const [hw, hh] = [(gx1 - gx0) / 2, (gy1 - gy0) / 2];
    const [u0, v0, u1, v1] = glass.at;
    return { p: [(gx0 + gx1) / 2 + s * hw, z - 0.014 + 0.018 * (1 - s * s * 0.5 - v * v * 0.5), (gy0 + gy1) / 2 + v * hh], n: unit([(0.018 * s) / hw, 1, (0.018 * v) / hh]), uv: [u0 + ((u1 - u0) * i) / cols, v1 + ((v0 - v1) * k) / lines] };
  };
  for (let i = 0; i < cols; i++) for (let k = 0; k < lines; k++) {
    const q = [bulge(i, k), bulge(i + 1, k), bulge(i + 1, k + 1), bulge(i, k + 1)];
    for (const c of [[0, 1, 2], [0, 2, 3]]) m.face(c.map((j) => q[j].p), FRONT, finish('home', 0xffffff, 0.08), c.map((j) => q[j].uv), 'fit', null, [], c.map((j) => q[j].n));
  }
  const [px0, px1] = [sx1 + 0.016, x1 - 0.024];
  const px = (px0 + px1) / 2;
  board(m, px0, px1, sy0, sy1, z + 0.003, finish('steel', 0xa9a69c, 0.42), { up: true });
  for (const [y, r] of [[0.83, 0.026], [0.62, 0.026]]) {
    spin(m, [px, z + 0.003, sy0 + (sy1 - sy0) * y], FRONT, [[r, 0], [r * 0.92, 0.006], [r * 0.6, 0.008], [r * 0.52, 0.024], [0, 0.025]], plastic, 12);
    block(m, px - 0.003, px + 0.003, z + 0.028, z + 0.031, sy0 + (sy1 - sy0) * y, sy0 + (sy1 - sy0) * y + r * 0.5, IVORY, { skip: ['b0'] });
  }
  for (let i = 0; i < 6; i++) block(m, px0 + 0.012, px1 - 0.012, z + 0.003, z + 0.007, sy0 + 0.016 + i * 0.017, sy0 + 0.024 + i * 0.017, DARK, { skip: ['b0', 'a0', 'a1'] });
  // a mat and a little brass bird bath of a dish beside it
  doily(m, w * 0.86, d * 0.55, h, Math.min(0.13, w * 0.1));
  spin(m, [w * 0.86, d * 0.55, h + 0.004], UP, [[0.034, 0], [0.014, 0.014], [0.014, 0.05], [0.07, 0.075], [0.074, 0.084], [0.05, 0.072], [0, 0.066]], COPPER, 12);
  solid(0, w, 0, d, leg, h);
  for (const x of [0.07, w - 0.13]) for (const q of [0.03, d - 0.09]) solid(x, x + 0.06, q, q + 0.06, 0, leg);
  solid(x0, x1, 0.05, d - 0.02, h, top);
  solid(w * 0.86 - 0.06, w * 0.86 + 0.06, d * 0.55 - 0.06, d * 0.55 + 0.06, h, h + 0.085);
};

// ---- on the walls -------------------------------------------------------------------------

/** The eight frames and what is in them. */
const FRAMES: readonly { print: keyof typeof PLACES; mount?: number; steps: (k: number) => readonly (readonly [number, number, Finish])[] }[] = [
  // 0: the village in oils, a wide gilt frame with a hollow in it
  { print: 'village', steps: (k) => [[0, 0.012, OLD_GILT], [0.009 * k, 0.011, GILT], [0.004 * k, 0, GILT], [0.02 * k, -0.011, OLD_GILT], [0.008 * k, 0.006, GILT], [0.006 * k, -0.008, OLD_GILT]] },
  // 1: the ship, dark walnut and a thin line of gold
  { print: 'ship', steps: (k) => [[0, 0.016, DEEP], [0.008 * k, 0.008, DEEP], [0.026 * k, -0.007, DEEP], [0.006 * k, -0.003, GILT]] },
  // 2: the bridge, an old photograph in a black frame with a broad mount
  { print: 'bridge', mount: 0.16, steps: () => [[0, 0.018, finish('wood', 0x3a322d, 0.3)], [0.016, 0.002, finish('wood', 0x3a322d, 0.3)], [0.003, -0.006, finish('wood', 0x3a322d, 0.3)]] },
  // 3: the cedar, plain oak
  { print: 'cedar', mount: 0.02, steps: () => [[0, 0.02, OAK], [0.024, 0, OAK], [0.005, -0.009, OAK]] },
  // 4: flowers, gilt
  { print: 'flowers', steps: (k) => [[0, 0.01, OLD_GILT], [0.012 * k, 0.014, GILT], [0.006 * k, -0.002, GILT], [0.004 * k, -0.005, OLD_GILT], [0.012 * k, 0.001, GILT], [0.008 * k, -0.008, OLD_GILT]] },
  // 5: the sampler, a narrow red-brown frame
  { print: 'sampler', steps: () => [[0, 0.016, MAHOGANY], [0.006, 0.004, MAHOGANY], [0.014, -0.003, MAHOGANY], [0.003, -0.007, MAHOGANY]] },
  // 6: fruit, walnut with a gilt slip
  { print: 'fruit', steps: (k) => [[0, 0.012, WALNUT], [0.02 * k, 0.012, WALNUT], [0.012 * k, -0.008, WALNUT], [0.009 * k, -0.005, GILT]] },
  // 7: the rocks, a tinted postcard in pale wood
  { print: 'rocks', mount: 0.14, steps: () => [[0, 0.014, PINE], [0.018, 0.004, PINE], [0.004, -0.008, PINE]] },
];

/** A picture of any size, 8 kinds of frame and print; 8 is a calendar hung on a nail. Kinds 3, 4 and 5 are best upright or square, the others wider than high. */
const picture: Maker = ({ m, w, h, kind, solid }) => {
  if (kind % 9 === 8) {
    lay(m, [0, 0.008, 0], [w, 0, 0], [0, 0, h - 0.012], home('calendar', [0, 0, 1, 1], 0.8));
    for (const [x, o] of [[0, -1], [w, 1]]) m.plane([x, 0, 0], [0, 0.008, 0], [0, 0, h - 0.012], [o, 0, 0], PAPER, { layer: 'fit' });
    block(m, 0, w, 0, 0.012, h - 0.014, h, finish('steel', 0x9a968c, 0.4), { skip: ['b0'] });
    solid(0, 0, 0, 0, 0, 0);
    return;
  }
  const look = FRAMES[kind % 9];
  const k = Math.max(0.7, Math.min(1.7, Math.min(w, h) / 0.4));
  const [x0, x1, y0, y1, z] = frame(m, 0, w, 0, h, 0.001, look.steps(k));
  let [a0, a1, b0, b1] = [x0, x1, y0, y1];
  if (look.mount !== undefined) {
    // the mount takes up whatever the picture's shape leaves over
    const [, , pw, ph] = PLACES[look.print];
    const edge = look.mount * Math.min(x1 - x0, y1 - y0);
    const [rw, rh] = [x1 - x0 - 2 * edge, y1 - y0 - 2 * edge];
    const s = Math.min(rw / pw, rh / ph);
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2 + edge * 0.12];
    [a0, a1, b0, b1] = [cx - (pw * s) / 2, cx + (pw * s) / 2, cy - (ph * s) / 2, cy + (ph * s) / 2];
    const card = finish('smooth', 0xd9cfb6, 0.95);
    m.plane([x0, z, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], FRONT, card, { layer: 'fit', holes: [{ s0: a0 - x0, s1: a1 - x0, t0: b0 - y0, t1: b1 - y0 }] });
  }
  lay(m, [a0, z, b0], [a1 - a0, 0, 0], [0, 0, b1 - b0], crop(look.print, a1 - a0, b1 - b0));
  solid(0, 0, 0, 0, 0, 0);
};

/** A looking glass in a gilt frame with a shell at its head. */
const mirror: Maker = ({ m, w, h, solid }) => {
  const head = Math.min(0.13, h * 0.14);
  const top = h - head * 0.62;
  const [x0, x1, y0, y1, z] = frame(m, 0.012, w - 0.012, 0, top, 0.001, [[0, 0.014, OLD_GILT], [0.01, 0.012, GILT], [0.006, 0, GILT], [0.024, -0.013, OLD_GILT], [0.01, 0.008, GILT], [0.008, -0.013, OLD_GILT]]);
  lay(m, [x0, z, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], crop('glass', x1 - x0, y1 - y0, 0.07), m.chart(x1 - x0, y1 - y0));
  // a block with a rose on it over each joint
  for (const x of [0.008, w - 0.008 - 0.056]) for (const y of [-0.004, top + 0.004 - 0.056]) {
    block(m, x, x + 0.056, 0, 0.032, y, y + 0.056, GILT, { bevel: 0.005, skip: ['b0'] });
    spin(m, [x + 0.028, 0.032, y + 0.028], FRONT, [[0.021, 0], [0.019, 0.003], [0.008, 0.002], [0, 0.007]], OLD_GILT, 8);
  }
  // the shell: ribs fanning out from the middle of the top
  const [cx, cy, r] = [w / 2, top - 0.022, head];
  const n = 9;
  const wide = Math.min(1.5, (w * 0.24) / r);
  const rib = (i: number, k: number): P3 => {
    const a = (Math.PI * (i / (2 * n))) * 1.12 - 0.19;
    const out = i % 2 ? 0.93 : 1;
    return [cx + Math.cos(a) * r * wide * k * out, i % 2 ? 0.024 : 0.036 - 0.01 * k, cy + Math.max(-0.01, Math.sin(a)) * r * 0.98 * k * out];
  };
  for (let i = 0; i < 2 * n; i++) {
    const c = [rib(i, 1), rib(i + 1, 1), rib(i + 1, 0.2), rib(i, 0.2)];
    const tilt = (i % 2 ? 1 : -1) * 0.9;
    const a = ((i + 0.5) / (2 * n)) * Math.PI;
    m.face([c[0], c[1], c[2]], unit([Math.sin(a) * tilt, 1, -Math.cos(a) * tilt]), i % 2 ? GILT : OLD_GILT, [[0, 0], [0.02, 0], [0.02, 0.06]], 'fit');
    m.face([c[0], c[2], c[3]], unit([Math.sin(a) * tilt, 1, -Math.cos(a) * tilt]), i % 2 ? GILT : OLD_GILT, [[0, 0], [0.02, 0.06], [0, 0.06]], 'fit');
    m.face([c[0], c[1], [c[1][0], 0, c[1][2]], [c[0][0], 0, c[0][2]]], [Math.cos(a), 0, Math.sin(a)], GILT, [[0, 0], [0.02, 0], [0.02, 0.03], [0, 0.03]], 'fit');
  }
  spin(m, [cx, 0.024, cy + 0.006], FRONT, [[0.024, 0], [0.018, 0.012], [0, 0.018]], GILT, 10);
  solid(0, w, 0, 0.035, 0, h - 0.02);
};

/** A pendulum clock in a walnut case, ten past ten. */
const wallClock: Maker = ({ m, w, d, h, solid }) => {
  const f = finish('wood', 0x8a5d40, 0.26);
  const [x0, x1, y0, y1, zf] = [w * 0.1, w * 0.9, h * 0.13, h * 0.81, d * 0.72];
  const cx = w / 2;
  block(m, x0, x1, 0, zf, y0, y1, f, { bevel: 0.003, skip: ['b0', 'b1', 'y0', 'y1'] });
  // a door with two windows: the dial's and the pendulum's
  const s = w * 0.075;
  const split = y1 - (x1 - x0) * 0.98;
  const [dy, dr] = [(split + y1) / 2 - 0.002, (x1 - x0) / 2 - s * 0.75];
  m.plane([x0, zf, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], FRONT, f, { layer: 'fit', turned: true, holes: [{ s0: s, s1: x1 - x0 - s, t0: s, t1: split - y0 - s * 0.3 }] });
  spin(m, [cx, zf, dy], FRONT, [[dr + 0.012, 0], [dr + 0.006, 0.011], [dr - 0.006, 0.004]], BRASS, 22);
  disc(m, [cx, zf + 0.004, dy], FRONT, dr - 0.004, home('clock', [0, 0, 1, 1], 0.4), 22);
  // the pendulum hangs in the dark behind the lower window
  const [wx0, wx1, wy0, wy1] = [x0 + s, x1 - s, y0 + s, split - s * 0.3];
  slopes(m, wx0, wx1, wy0, wy1, zf, 0.004, -0.004, BRASS);
  const deep = zf - 0.045;
  slopes(m, wx0 + 0.004, wx1 - 0.004, wy0 + 0.004, wy1 - 0.004, zf - 0.004, 0.0001, deep - zf + 0.004, f);
  board(m, wx0 + 0.004, wx1 - 0.004, wy0 + 0.004, wy1 - 0.004, deep, finish('wood', 0x5a3e2c, 0.7), { up: true });
  const swing = 0.012;
  const by = wy0 + (wy1 - wy0) * 0.34;
  m.tube([[cx, zf - 0.024, wy1 - 0.004], [cx + swing, zf - 0.024, by]], 0.0042, BRASS, 5, 'fit', false);
  spin(m, [cx + swing, zf - 0.028, by], FRONT, [[w * 0.082, 0], [w * 0.078, 0.007], [w * 0.05, 0.01], [0, 0.0115]], BRASS, 16);
  // turned columns at its corners
  for (const x of [x0 - 0.004, x1 + 0.004]) spin(m, [x, zf - 0.014, y0], UP, [[0.012, 0], [0.013, 0.03], [0.007, 0.045], [0.011, (y1 - y0) * 0.5], [0.007, y1 - y0 - 0.045], [0.013, y1 - y0 - 0.03], [0.012, y1 - y0]], f, 8);
  // its foot and its head
  const foot: P2[] = [[-0.022, -0.028], [-0.012, -0.022], [0.0, -0.012], [0.014, -0.008], [0.014, 0], [-0.004, 0]];
  skirt(m, foot, x0, x1, zf, y0, f);
  skirt(m, foot.map(([o, y]): P2 => [o * 1.05, -y * 1.05]).reverse(), x0, x1, zf, y1, f);
  /** A flat shape across the clock, its corners from the middle out. */
  const across = (c: P2[], z: number): void => m.plate([cx, 0.004, 0], [-1, 0, 0], UP, c, z, f, { back: false });
  const wide = (x1 - x0) / 2;
  across([[-wide + 0.022, y0 - 0.026], [wide - 0.022, y0 - 0.026], [w * 0.12, y0 * 0.42], [0, y0 * 0.3], [-w * 0.12, y0 * 0.42]], zf - 0.03);
  m.lathe(cx, zf * 0.5, 0, [[0, 0], [0.012, 0.01], [0.013, 0.02], [0.006, 0.03], [0.01, y0 * 0.42]], f, 8);
  // a pediment like a little gable, a knob on top
  const py = y1 + 0.027;
  const top = h - 0.045;
  block(m, x0 + 0.004, x1 - 0.004, 0, zf - 0.006, py, py + 0.016, f, { bevel: 0.003, skip: ['b0', 'y0'] });
  across([[-wide + 0.02, py + 0.014], [wide - 0.02, py + 0.014], [w * 0.2, py + (top - py) * 0.62], [w * 0.09, top], [-w * 0.09, top], [-w * 0.2, py + (top - py) * 0.62]], zf - 0.018);
  m.lathe(cx, zf * 0.5, top, [[0.012, 0], [0.007, 0.008], [0.015, 0.022], [0.012, 0.034], [0, 0.045]], f, 8);
  solid(x0 - 0.01, x1 + 0.01, 0, zf + 0.012, y0 - 0.03, y1 + 0.03);
  solid(cx - w * 0.2, cx + w * 0.2, 0, zf, y1 + 0.03, h - 0.02);
};

/** Four brass hooks on a board: a coat on one and a straw hat on another (kind 1: a navy coat, a felt hat). The coat hangs about a metre below the board. */
const coatHooks: Maker = ({ m, w, d, h, kind, solid }) => {
  const f = finish('wood', 0x92683f, 0.36);
  const [y0, y1, t] = [h * 0.42, h - 0.02, 0.018];
  block(m, 0, w, 0, t, y0, y1, f, { bevel: 0.005, skip: ['b0'] });
  block(m, -0.006, w + 0.006, 0, 0.032, y1, h, f, { bevel: 0.004, skip: ['b0'] });
  const n = 4;
  const at = (i: number): number => (w * (i + 0.5)) / n;
  const y = (y0 + y1) / 2;
  for (let i = 0; i < n; i++) {
    const x = at(i);
    block(m, x - 0.012, x + 0.012, t, t + 0.004, y - 0.035, y + 0.035, BRASS, { skip: ['b0'] });
    if (i === 3) continue; // (inside the hat)
    m.tube([[x, t + 0.002, y + 0.012], [x, t + 0.04, y + 0.014], [x, t + 0.066, y + 0.044]], 0.006, BRASS, 4, 'fit', false);
    m.tube([[x, t + 0.002, y - 0.012], [x, t + 0.03, y - 0.034], [x, t + 0.046, y - 0.014]], 0.0055, BRASS, 4, 'fit', false);
    spin(m, [x, t + 0.066, y + 0.04], UP, [[0, 0], [0.0095, 0.008], [0, 0.018]], BRASS, 6);
  }
  // the coat, hung by the loop in its collar: bunched at the neck, the shoulders fallen, the skirt in folds
  const wool = finish('cloth', kind ? 0x3c4656 : 0x7d7462);
  const [cx, neck] = [at(1), y + 0.022];
  // (down from the neck, half its width, how far it stands off the wall, how deep its folds are, how far the shoulders droop)
  const falls = [[0.004, 0.034, 0.07, 0, 0.006], [0.035, 0.07, 0.084, 0.002, 0.018], [0.075, 0.122, 0.09, 0.003, 0.05], [0.18, 0.15, 0.094, 0.006, 0.03], [0.4, 0.147, 0.094, 0.011, 0], [0.68, 0.162, 0.095, 0.016, 0], [0.95, 0.186, 0.096, 0.021, 0]];
  // (its folds lie where the columns are: a ridge, a hollow, and so on; the front edge laps over at 0.06)
  const folds = [[-1, 0], [-0.94, 0.4], [-0.74, 1], [-0.55, -0.9], [-0.34, 0.7], [-0.15, -0.5], [0.055, 0.6], [0.075, -0.4], [0.28, 0.9], [0.5, -1], [0.72, 0.9], [0.93, 0.2], [1, 0]];
  const cloth = falls.map(([down, half, deep, fold, droop], i) => folds.map(([u, k], j): P3 => {
    const a = Math.abs(u);
    const lap = j === 6 && i > 3 ? 0.005 : 0;
    return [cx + u * half + down * 0.025, a === 1 ? 0.004 : 0.012 + (deep - 0.012) * (1 - a ** 5) + k * fold + lap, neck - down - droop * a ** 1.3 + (i === 6 ? 0.003 * k : 0)];
  }));
  hung(m, cloth, wool, (i, j) => [folds[j][0] * 0.17, falls[i][0]], () => FRONT);
  const lining = finish('cloth', 0x4a3f38);
  for (const s of [-1, 1]) {
    const ring = (x: number, z: number, down: number, r: number): P3[] => Array.from({ length: 6 }, (_, i) => [cx + s * x + down * 0.02 + Math.cos((2 * Math.PI * i) / 6) * r * 0.84, z + Math.sin((2 * Math.PI * i) / 6) * r, neck - down]);
    loft(m, [ring(0.078, 0.058, 0.085, 0.024), ring(0.112, 0.06, 0.13, 0.04), ring(0.14, 0.062, 0.21, 0.049), ring(0.166, 0.062, 0.36, 0.047), ring(0.163 + s * 0.006, 0.078, 0.655, 0.04)], wool, [false, false]);
    const cuff = ring(0.163 + s * 0.006, 0.078, 0.65, 0.039);
    m.face(cuff, [0, 0, -1], lining, cuff.map((p): [number, number] => [p[0], p[1]]), 'fit');
    // the collar turned down, and below its notch the lapel, each a thickness of cloth
    const flap = (c: readonly P2[], z: number, lean: number): void => m.plate([cx, z, neck], [-s, 0, 0], [0, -lean, 1], c.map(([a, b]): P2 => [-a, -b]), 0.006, wool, { back: false });
    if (s > 0) m.face([[cx - 0.034, 0.092, neck - 0.03], [cx + 0.034, 0.092, neck - 0.03], [cx + 0.01, 0.109, neck - 0.33]], FRONT, lining, [[0, 0], [0.06, 0], [0.03, 0.3]], 'fit');
    flap([[0.004, 0.002], [0.034, 0.008], [0.082, 0.068], [0.064, 0.098], [0.024, 0.055]], 0.088, 0.2);
    flap([[0.024, 0.06], [0.058, 0.098], [0.092, 0.116], [0.012, 0.35], [-0.006, 0.33]], 0.095, 0.06);
  }
  for (const q of [0.39, 0.52, 0.65]) spin(m, [cx + 0.03 + q * 0.025, 0.1, neck - q], FRONT, [[0.011, 0], [0.01, 0.004], [0, 0.006]], DARK, 7);
  // the hat, its crown to the room
  const straw = finish('cloth', kind ? 0x6d655a : 0xd0b47e);
  const axis = unit([0.06, 1, 0.12]);
  const c: P3 = [at(3) - 0.006, 0.03, y - 0.08];
  spin(m, c, axis, [[0.141, 0.018], [0.09, 0.006], [0.083, 0.032]], straw, 16);
  spin(m, c, axis, [[0.0835, 0.032], [0.076, 0.078], [0.052, 0.09], [0, 0.082]], straw, 16);
  spin(m, c, axis, [[0.0915, 0.009], [0.0865, 0.034]], finish('cloth', kind ? 0x2c2a28 : 0x5a3230), 16);
  solid(0, w, 0, d * 0.6, y0 - 0.02, h);
  solid(cx - 0.18, cx + 0.2, 0, 0.12, neck - 0.95, neck - 0.08);
  solid(at(3) - 0.13, at(3) + 0.12, 0, 0.11, y - 0.2, y + 0.04);
};

/** A bunch of flowers in a vase: `n` heads on stems that lean out, a few leaves under them. */
function bunch(m: RoomMesh, x: number, z: number, y: number, vase: Finish, heads: readonly number[], n: number): void {
  spin(m, [x, z, y], UP, [[0.036, 0], [0.049, 0.022], [0.057, 0.048], [0.057, 0.076], [0.049, 0.103], [0.036, 0.127], [0.029, 0.145], [0.031, 0.16], [0.04, 0.175], [0.032, 0.17], [0.022, 0.15]], vase, 16);
  const green = finish('smooth', 0x4c6138, 0.7);
  for (let i = 0; i < n; i++) {
    const [turn, out] = [i * 2.4, 0.035 + 0.075 * Math.sqrt(i / n)];
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const top: P3 = [x + c * out, z + s * out * 0.8, y + 0.335 - out * 0.75 + (i % 3) * 0.012];
    const root: P3 = [x + c * 0.012, z + s * 0.012, y + 0.165];
    m.tube([root, [(root[0] + top[0]) / 2 + c * 0.004, (root[1] + top[1]) / 2, (root[2] + top[2]) / 2 + 0.015], top], 0.0022, green, 3, 'fit', false);
    // petals in two rings round a dark eye
    const axis = unit([c * 0.7, s * 0.7 + 0.35, 1]);
    const r = 0.024 + (i % 3) * 0.003;
    const bloom = finish('smooth', heads[i % heads.length], 0.8);
    spin(m, top, axis, [[0.004, -0.012], [r * 0.8, -0.003], [r, 0.008], [r * 0.7, 0.007], [r * 0.62, 0.016], [0.007, 0.012]], bloom, 8, { flat: true });
    spin(m, add(top, axis, 0.012), axis, [[0.007, 0], [0, 0.004]], finish('smooth', 0x8a6a2a, 0.9), 6);
    if (i % 2) continue;
    const leaf: P3 = add(root, unit([c, s, 0.75]), 0.1);
    const side: P3 = [-s * 0.016, c * 0.016, 0];
    m.face([root, add([(root[0] + leaf[0]) / 2, (root[1] + leaf[1]) / 2, (root[2] + leaf[2]) / 2 + 0.012], side), leaf, add([(root[0] + leaf[0]) / 2, (root[1] + leaf[1]) / 2, (root[2] + leaf[2]) / 2 + 0.012], side, -1)], unit([-c * 0.5, -s * 0.5, 1]), green, [[0, 0], [0.05, 0.01], [0.1, 0], [0.05, -0.01]], 'fit');
  }
}

/** An oil lamp for when the lights go out: a glass chimney on a brass bowl. */
function oilLamp(m: RoomMesh, x: number, z: number, y: number): void {
  spin(m, [x, z, y], UP, [[0.052, 0], [0.05, 0.012], [0.018, 0.03], [0.018, 0.045], [0.056, 0.075], [0.058, 0.1], [0.026, 0.125], [0.026, 0.15], [0.034, 0.155]], BRASS, 14);
  spin(m, [x, z, y], UP, [[0.012, 0.155], [0.009, 0.172], [0.003, 0.176], [0.003, 0.186], [0, 0.187]], IVORY, 7);
  // (the chimney is clear: panes as in the windows, its rim and the light on it)
  const glass: P2[] = [[0.03, 0.155], [0.042, 0.178], [0.045, 0.2], [0.038, 0.23], [0.026, 0.255], [0.021, 0.28], [0.021, 0.32]];
  glass.slice(1).forEach((q, i) => glassWall(m, x, z, y, glass[i], q, 10));
  spin(m, [x, z, y + 0.316], UP, [[0.021, 0], [0.0215, 0.004], [0.019, 0]], finish('smooth', 0xdfe6e1, 0.08), 10);
  const wide = (t: number): number => {
    const i = Math.max(1, glass.findIndex(([, h]) => h >= t));
    const [[r0, h0], [r1, h1]] = [glass[i - 1], glass[i]];
    return r0 + ((r1 - r0) * (t - h0)) / (h1 - h0);
  };
  gleams(m, x, z, (t) => [wide(t), y + t], 0.175, 0.235);
  spin(m, [x + 0.026, z, y + 0.14], RIGHT, [[0.004, 0], [0.004, 0.018], [0.011, 0.018], [0.011, 0.023], [0, 0.023]], BRASS, 8);
}

/** What stands on a sideboard or a chest, about 1.1 m long. kind 0: flowers on a doily between photographs; 1: a coffee tray and an oil lamp; 2: a wireless, a photograph and a bowl of oranges. */
const sideTop: Maker = ({ m, w, d, kind, solid }) => {
  const z = d * 0.5;
  const keep = (x: number, r: number, h: number, deep = r): void => solid(x - r, x + r, z - deep, z + deep, 0, h);
  if (kind === 0) {
    doily(m, w * 0.5, z, 0, 0.16);
    bunch(m, w * 0.5, z, 0.004, finish('smooth', 0x3c5f86, 0.12), [0xc9867a, 0xe3d3b4, 0xa8433c], 11);
    standing(m, w * 0.17, z, 0, 0.2, 0.25, 'cedar', GILT);
    standing(m, w * 0.83, z - 0.02, 0, 0.24, 0.19, 'bridge', WALNUT);
    standing(m, w * 0.72, z + 0.09, 0, 0.11, 0.14, 'flowers', NICKEL);
    keep(w * 0.5, 0.06, 0.18);
    keep(w * 0.5, 0.12, 0.33, 0.1);
    keep(w * 0.17, 0.1, 0.24, 0.05);
    keep(w * 0.83, 0.12, 0.18, 0.05);
  } else if (kind === 1) {
    // a round copper tray, the pot and four cups on it
    const x = w * 0.36;
    spin(m, [x, z, 0], UP, [[0.15, 0], [0.175, 0.016], [0.17, 0.016], [0.148, 0.004], [0, 0.004]], COPPER, 24);
    rakweh(m, x - 0.03, z - 0.05, 0.004, 2.7);
    for (const [a, b] of [[0.07, -0.05], [0.09, 0.03], [0.01, 0.07], [-0.07, 0.05]]) finjan(m, x + a, z + b, 0.004);
    doily(m, w * 0.78, z, 0, 0.13);
    oilLamp(m, w * 0.78, z, 0.004);
    keep(x, 0.17, 0.06);
    keep(x - 0.03, 0.06, 0.12);
    keep(w * 0.78, 0.058, 0.32);
  } else {
    // a wireless in a walnut case, its dial lit by the window and a cloth front
    const [x0, x1, deep, high] = [w * 0.06, w * 0.06 + 0.42, 0.2, 0.26];
    const f = finish('wood', 0x7d5236, 0.22);
    block(m, x0, x1, z - deep / 2, z + deep / 2, 0.008, high, f, { bevel: 0.016, skip: ['y0'] });
    board(m, x0 + 0.03, x1 - 0.03, 0.09, high - 0.03, z + deep / 2 + 0.002, finish('cloth', 0xb79e70));
    lay(m, [x0 + 0.075, z + deep / 2 + 0.003, 0.03], [x1 - x0 - 0.15, 0, 0], [0, 0, 0.048], home('dial', [0.05, 0, 0.95, 1], 0.2));
    for (const x of [x0 + 0.045, x1 - 0.045]) spin(m, [x, z + deep / 2, 0.053], FRONT, [[0.019, 0], [0.017, 0.016], [0, 0.017]], IVORY, 12);
    standing(m, w * 0.6, z, 0, 0.19, 0.24, 'ship', GILT);
    // oranges in a blue bowl
    const [x, r] = [w * 0.84, 0.125];
    spin(m, [x, z, 0], UP, [[0.05, 0], [0.052, 0.01], [0.095, 0.032], [r, 0.078], [r - 0.006, 0.078], [0.09, 0.04], [0, 0.03]], finish('smooth', 0x5d7f93, 0.14), 18);
    const peel = finish('smooth', 0xd0802c, 0.5);
    for (const [a, b, y] of [[0.05, 0.02, 0.045], [-0.03, 0.05, 0.045], [-0.045, -0.035, 0.045], [0.035, -0.055, 0.047], [0.002, 0.0, 0.1]]) ball(m, x + a, z + b, y, 0.036, peel);
    solid(x0, x1, z - deep / 2, z + deep / 2 + 0.015, 0, high);
    keep(w * 0.6, 0.095, 0.23, 0.05);
    keep(x, 0.11, 0.13);
  }
};

/** What lies by a bed: a small lamp with a cloth shade, and by kind 0: a book and a glass; 1: an alarm clock; 2: prayer beads on a book. */
const bedside: Maker = ({ m, w, d, h, kind, solid }) => {
  const [x, z] = [w * 0.38, d * 0.36];
  const foot = [BRASS, finish('smooth', 0x7a3f36, 0.16), finish('smooth', 0x45606a, 0.16)][kind % 3];
  spin(m, [x, z, 0], UP, [[0.055, 0], [0.055, 0.01], [0.022, 0.025], [0.034, 0.055], [0.041, 0.085], [0.036, 0.118], [0.022, 0.142], [0.012, 0.165], [0.009, h - 0.09]], foot, 14);
  const shade = finish('cloth', [0xd8c7a0, 0xcdb7a0, 0xc9c4ac][kind % 3], 0.85);
  spin(m, [x, z, h - 0.15], UP, [[0.105, 0], [0.066, 0.15]], shade, 18);
  spin(m, [x, z, h - 0.15], UP, [[0.063, 0.148], [0.102, 0.002]], shade, 18);
  if (kind % 3 !== 1) {
    // a book left lying, its spine out
    const c = finish('cloth', kind % 3 ? 0x2f4a3c : 0x7a3a30, 0.7);
    block(m, w * 0.5, w * 0.5 + 0.13, d * 0.56, d * 0.56 + 0.18, 0, 0.026, c, { bevel: 0.003, skip: ['y0', 'a1'] });
    block(m, w * 0.5 + 0.003, w * 0.5 + 0.127, d * 0.56 + 0.003, d * 0.56 + 0.177, 0.004, 0.022, PAPER, { skip: ['y0', 'y1', 'a0'] });
    solid(w * 0.5, w * 0.5 + 0.13, d * 0.56, d * 0.56 + 0.18, 0, 0.026);
  }
  if (kind % 3 === 0) drinkingGlass(m, w * 0.8, d * 0.34, 0, 0.032, 0.1, { drink: 0xb9c4c0, level: 0.6 });
  if (kind % 3 === 1) {
    // two bells on top of a round tin case, its little feet
    const [cx, y] = [w * 0.72, 0.07];
    const tin = finish('steel', 0x8fa39a, 0.3);
    const face = d * 0.62;
    spin(m, [cx, face - 0.05, y], FRONT, [[0, 0], [0.05, 0.004], [0.054, 0.014], [0.054, 0.046], [0.05, 0.05], [0.047, 0.044]], tin, 20);
    disc(m, [cx, face - 0.004, y], FRONT, 0.048, home('clock', [0, 0, 1, 1], 0.3), 20);
    for (const s of [-1, 1]) {
      spin(m, [cx + s * 0.028, face - 0.025, y + 0.052], unit([s * 0.5, 0, 1]), [[0.021, 0], [0.018, 0.01], [0, 0.017]], NICKEL, 10);
      m.tube([[cx + s * 0.026, face - 0.025, y - 0.045], [cx + s * 0.038, face - 0.025, 0]], 0.004, tin, 5);
    }
    solid(cx - 0.05, cx + 0.05, face - 0.05, face, 0, 0.13);
  }
  if (kind % 3 === 2) {
    const [bx, bz] = [w * 0.5 + 0.06, d * 0.56 + 0.09];
    const beads = Array.from({ length: 22 }, (_, i): P3 => {
      const a = (i / 22) * 2 * Math.PI;
      return [bx + Math.cos(a) * (0.04 + 0.006 * Math.sin(a * 3)), bz + Math.sin(a) * (0.052 + 0.008 * Math.cos(a * 2)), 0.026];
    });
    for (const p of beads) spin(m, p, UP, [[0, 0], [0.0052, 0.005], [0, 0.01]], finish('smooth', 0xa8632c, 0.15), 5);
  }
  solid(x - 0.04, x + 0.04, z - 0.04, z + 0.04, 0, h - 0.14);
  solid(x - 0.08, x + 0.08, z - 0.08, z + 0.08, h - 0.15, h);
};

export const PIECES: Record<string, Maker> = {
  diningTable,
  kitchenTable,
  frettedTable,
  octagonTable,
  lowTable,
  desk,
  dresser,
  plateDresser,
  wardrobe,
  bookcase,
  chest,
  bridalChest,
  sewingMachine,
  radiogram,
  piano,
  tvUnit,
  picture,
  mirror,
  wallClock,
  coatHooks,
  sideTop,
  bedside: shining(bedside), // (for its glass of water)
};
