import { type BoxOptions, type BoxSide, type Finish, type P2, type P3, RoomMesh, finish } from '../rooms';
import type { Print } from './parts';
import type { Maker, Piece } from './piece';

/** The village grocer's shop, its store and its cellar. Printed things: tools/houses/prints/goods.py. */

/** Where each print lies on the page: [left, top, width, height], of 512. Written by goods.py: do not edit by hand. */
const PLACES = {
  // <places>
  rowTins: [3, 3, 252, 44],
  rowBoxes: [3, 53, 252, 46],
  ice: [261, 3, 168, 94],
  sack: [261, 103, 92, 80],
  fruit: [359, 103, 112, 112],
  cartonC: [3, 105, 89, 61],
  dial: [435, 3, 68, 68],
  keys: [98, 105, 132, 11],
  ghee: [98, 122, 72, 60],
  cartonB: [3, 172, 89, 61],
  milk: [176, 122, 72, 58],
  cartonA: [98, 188, 89, 61],
  javel: [193, 186, 40, 80],
  pasta: [477, 77, 32, 82],
  fridge: [3, 255, 116, 26],
  rice: [125, 255, 44, 66],
  stencilA: [239, 189, 100, 20],
  hummus: [239, 215, 56, 46],
  tahini: [301, 215, 48, 54],
  syrup: [239, 267, 36, 88],
  flower: [477, 165, 30, 76],
  tanak: [175, 272, 48, 74],
  stencilB: [3, 287, 100, 20],
  crateSide: [3, 313, 72, 44],
  cola: [81, 313, 28, 76],
  cabbage: [115, 327, 44, 44],
  sweets1: [165, 352, 58, 40],
  tissue: [3, 363, 66, 32],
  lemon: [115, 377, 28, 76],
  bread: [3, 401, 60, 60],
  sweets0: [3, 467, 58, 40],
  foul: [69, 459, 56, 46],
  ledger: [131, 459, 66, 46],
  oil: [203, 398, 40, 92],
  tea: [149, 398, 42, 46],
  wash: [355, 221, 52, 74],
  rices: [413, 221, 44, 44],
  sweets2: [281, 275, 58, 40],
  cardSide: [413, 271, 52, 52],
  sardine: [345, 301, 58, 20],
  chips: [281, 321, 46, 60],
  soap: [229, 361, 46, 30],
  breadSide: [333, 327, 66, 16],
  tomato: [405, 329, 46, 38],
  choc: [457, 329, 50, 24],
  cardTop: [457, 359, 52, 52],
  custard: [69, 401, 36, 50],
  drum: [333, 349, 60, 34],
  bulgur: [281, 387, 44, 44],
  flags: [249, 437, 54, 14],
  salt: [471, 247, 32, 54],
  jam: [399, 373, 48, 48],
  candy: [453, 417, 44, 22],
  coffee: [309, 445, 40, 62],
  biscuit: [331, 389, 60, 34],
  orange: [355, 429, 28, 76],
  starch: [249, 457, 36, 50],
  lentils: [397, 427, 44, 44],
  halwa: [389, 477, 56, 30],
  maker: [451, 445, 54, 12],
  match: [451, 463, 34, 24],
  card: [249, 397, 24, 24],
  price3: [471, 307, 24, 14],
  price1: [451, 493, 24, 14],
  price2: [481, 493, 24, 14],
  price0: [435, 77, 24, 14],
  // </places>
} satisfies Record<string, [number, number, number, number]>;
type Name = keyof typeof PLACES;

/** A print, or the part of it from (u0, v0) to (u1, v1), 0 to 1 across and down. */
function show(name: Name, colour = 0xffffff, u0 = 0, v0 = 0, u1 = 1, v1 = 1): Print {
  const [x, y, w, h] = PLACES[name];
  return { page: 'goods', at: [(x + w * u0) / 512, (y + h * v0) / 512, (x + w * u1) / 512, (y + h * v1) / 512], colour };
}

const SHELF = finish('paint', 0x9db09c, 0.5); // sage green oil paint
const COUNTER = finish('wood', 0xa8754a);
const DARK = finish('smooth', 0x2a2420, 0.9);
const TINPLATE = finish('smooth', 0xb4b0a4, 0.35);
const GREY = finish('smooth', 0x8b918e, 0.45);
const WIRE = finish('smooth', 0xa9aca8, 0.4);
const ENAMEL = finish('smooth', 0xdcdad0, 0.3);
const RUBBER = finish('smooth', 0x2b2927, 0.85);
const CRATE = finish('wood', 0xc7a26e, 0.75);

const mix = (o: P3, u: P3, a: number, v: P3, b: number, w: P3, c: number): P3 => [0, 1, 2].map((k) => o[k] + u[k] * a + v[k] * b + w[k] * c) as unknown as P3;
const times = (u: P3, k: number): P3 => [u[0] * k, u[1] * k, u[2] * k];
const unit = (u: P3): P3 => times(u, 1 / (Math.hypot(u[0], u[1], u[2]) || 1));
const cross = (p: P3, q: P3): P3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const X: P3 = [1, 0, 0];
const Z: P3 = [0, 1, 0];
const Y: P3 = [0, 0, 1];

/** A flat print from its bottom left corner along its whole right and upward edges, as in parts.ts, but with a normal of length one: small prints there come out pale. */
export function print(m: RoomMesh, corner: P3, right: P3, rise: P3, p: Print): void {
  const [u0, v0, u1, v1] = p.at;
  const c = (s: number, t: number): P3 => mix(corner, right, s, rise, t, Y, 0);
  m.face([c(0, 0), c(1, 0), c(1, 1), c(0, 1)], unit(cross(rise, right)), finish(p.page, p.colour, p.roughness), [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], 'fit');
}

/** The same mesh with its middle moved to (x, z, y) and turned by `a` (radians): for things standing askew. */
function at(m: RoomMesh, x: number, z: number, y = 0, a = 0): RoomMesh {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return new RoomMesh(
    {
      local: (p, q, v) => m.frame.local(x + p * c - q * s, z + p * s + q * c, y + v),
      dir: (p, q) => m.frame.dir(p * c - q * s, p * s + q * c),
    },
    m,
  );
}

/**
 * A box whose chamfers run right up to the sides left out: RoomMesh.box draws
 * every side short by the chamfer, which leaves a slit where it meets the next thing.
 */
function box(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, f: Finish, opt: BoxOptions = {}): void {
  const e = Math.min(opt.bevel ?? 0, (x1 - x0) / 2.5, (z1 - z0) / 2.5, (y1 - y0) / 2.5);
  const out = (side: BoxSide, by: number): number => (opt.skip?.includes(side) ? by : 0);
  m.box(x0 + out('a0', -e), x1 + out('a1', e), z0 + out('b0', -e), z1 + out('b1', e), y0 + out('y0', -e), y1 + out('y1', e), f, { ...opt, bevel: e });
}

/** Sides of a block: low and high along its own three edges. */
type Side = 'u0' | 'u1' | 'v0' | 'v1' | 'w0' | 'w1';

/** A box lying any way: from corner `o` along three whole edges. `skip`: sides nobody sees. */
function block(m: RoomMesh, o: P3, u: P3, v: P3, w: P3, f: Finish, skip: readonly Side[] = []): void {
  const edges = [u, v, w];
  (['u', 'v', 'w'] as const).forEach((n, k) => {
    const [p, q] = [edges[(k + 1) % 3], edges[(k + 2) % 3]];
    const long = Math.hypot(...p) >= Math.hypot(...q);
    for (const side of [0, 1] as const) {
      if (skip.includes(`${n}${side}`)) continue;
      const c = side ? mix(o, edges[k], 1, Z, 0, Y, 0) : o;
      m.plane(c, long ? p : q, long ? q : p, unit(times(edges[k], side ? 1 : -1)), f, { layer: 'fit', loose: true, uv0: [o[0] + o[2], o[1] + o[2]] });
    }
  });
}

/** For every stretch of a turned shape ([radius, height] from the bottom up): how it leans at its two ends, [out, up]; soft bends are rounded, sharp ones too if `all` (fruit). */
function leans(profile: readonly P2[], all = false): [P2, P2][] {
  const own = profile.slice(1).map(([r1, y1], i): P2 => {
    const [r0, y0] = profile[i];
    const l = Math.hypot(r1 - r0, y1 - y0) || 1;
    return [(y1 - y0) / l, (r0 - r1) / l];
  });
  const soft = (n: P2, o?: P2): P2 => {
    if (!o || (!all && n[0] * o[0] + n[1] * o[1] < 0.55)) return n;
    const l = Math.hypot(n[0] + o[0], n[1] + o[1]);
    return [(n[0] + o[0]) / l, (n[1] + o[1]) / l];
  };
  return own.map((n, i) => [soft(n, own[i - 1]), soft(n, own[i + 1])]);
}

/** Something round about any line through `c`: a fruit, a wheel, a bar. `profile`: [radius, how far along]. `skin`: where on a print corner `i` round it, `h` along it lies; `hidden`: which way faces are left out. */
function spindle(m: RoomMesh, c: P3, axis: P3, profile: readonly P2[], f: Finish, sides = 7, spin = 0, ripe = false, skin?: (i: number, h: number) => [number, number], hidden?: (n: P3) => boolean): void {
  const a = unit(axis);
  const s = unit(cross(a, Math.abs(a[2]) > 0.9 ? X : Y));
  const t = cross(a, s);
  const lean = leans(profile, ripe);
  const dir = (i: number): P3 => mix([0, 0, 0], s, Math.cos(spin + (2 * Math.PI * i) / sides), t, Math.sin(spin + (2 * Math.PI * i) / sides), a, 0);
  for (let k = 0; k + 1 < profile.length; k++) {
    const [[r0, h0], [r1, h1]] = [profile[k], profile[k + 1]];
    for (let i = 0; i < sides; i++) {
      const [d0, d1] = [dir(i), dir(i + 1)];
      const p = (d: P3, r: number, h: number): P3 => mix(c, d, r, a, h, Z, 0);
      const n = (d: P3, q: P2): P3 => mix([0, 0, 0], d, q[0], a, q[1], Z, 0);
      const [lo, hi] = lean[k];
      const [u0, u1] = [(i / sides) * 6.28 * Math.max(r0, r1), ((i + 1) / sides) * 6.28 * Math.max(r0, r1)];
      const ring: [P3, P3, [number, number]][] = [[p(d0, r0, h0), n(d0, lo), [u0, h0]], [p(d1, r0, h0), n(d1, lo), [u1, h0]], [p(d1, r1, h1), n(d1, hi), [u1, h1]], [p(d0, r1, h1), n(d0, hi), [u0, h1]]];
      if (skin) ring.forEach((e, q) => (e[2] = skin(q === 0 || q === 3 ? i : i + 1, q < 2 ? h0 : h1)));
      if (r0 < 1e-5) ring.splice(1, 1);
      else if (r1 < 1e-5) ring.splice(2, 1);
      const mid = ring.reduce((q: P3, e) => mix(q, e[1], 1, Z, 0, Y, 0), [0, 0, 0]);
      if (hidden?.(mid)) continue;
      m.face(ring.map((e) => e[0]), mid, f, ring.map((e) => e[2]), 'fit', null, [], ring.map((e) => e[1]));
    }
  }
}

/** A flat round lid at height `y`. */
function disc(m: RoomMesh, r: number, y: number, f: Finish, sides: number, turn = 0): void {
  const ring = Array.from({ length: sides }, (_, i): P3 => [Math.sin(turn + (2 * Math.PI * i) / sides) * r, Math.cos(turn + (2 * Math.PI * i) / sides) * r, y]);
  m.face(ring, Y, f, ring.map((p) => [p[0], p[1]]), 'fit');
}

/**
 * The front of something upright and round with one print over all of it, from
 * its top to its foot: tins, jars and whole bottles. Middle at (0, 0).
 */
function printed(m: RoomMesh, profile: readonly P2[], p: Print, sides: number, sweep: number): void {
  const [u0, v0, u1, v1] = p.at;
  const tall = profile[profile.length - 1][1];
  const f = finish(p.page, p.colour, p.roughness);
  const lean = leans(profile);
  const dir = (i: number): P2 => [Math.sin((i / sides - 0.5) * sweep), Math.cos((i / sides - 0.5) * sweep)];
  for (let k = 0; k + 1 < profile.length; k++) {
    const [[r0, y0], [r1, y1]] = [profile[k], profile[k + 1]];
    for (let i = 0; i < sides; i++) {
      const [d0, d1] = [dir(i), dir(i + 1)];
      const pt = (d: P2, r: number, y: number): P3 => [d[0] * r, d[1] * r, y];
      const n = (d: P2, q: P2): P3 => [d[0] * q[0], d[1] * q[0], q[1]];
      const uv = (j: number, y: number): [number, number] => [u0 + ((u1 - u0) * j) / sides, v1 + ((v0 - v1) * y) / tall];
      const [lo, hi] = lean[k];
      m.face([pt(d0, r0, y0), pt(d1, r0, y0), pt(d1, r1, y1), pt(d0, r1, y1)], [d0[0] + d1[0], d0[1] + d1[1], lo[1]], f, [uv(i, y0), uv(i + 1, y0), uv(i + 1, y1), uv(i, y1)], 'fit', null, [], [n(d0, lo), n(d1, lo), n(d1, hi), n(d0, hi)]);
    }
  }
}

/** Which sides of a packet show: not those against its neighbours. */
interface Seen {
  top: boolean;
  left: boolean;
  right: boolean;
}
const ALL: Seen = { top: true, left: true, right: true };

/**
 * A box with a print on its front, front middle at (0, 0, 0). Its sides and
 * top carry on from the edges of the print, as the printing of a packet does.
 */
function packet(m: RoomMesh, w: number, d: number, h: number, name: Name, seen: Seen = ALL, colour = 0xffffff): void {
  print(m, [-w / 2, 0, 0], [w, 0, 0], [0, 0, h], show(name, colour));
  if (seen.right) print(m, [w / 2, 0, 0], [0, -d, 0], [0, 0, h], show(name, colour, 0.94, 0, 0.99, 1));
  if (seen.left) print(m, [-w / 2, -d, 0], [0, d, 0], [0, 0, h], show(name, colour, 0.01, 0, 0.06, 1));
  if (seen.top) print(m, [-w / 2, 0, h], [w, 0, 0], [0, -d, 0], show(name, colour, 0, 0.005, 1, 0.04));
}

/** What the shop sells: how much room each takes, and how it draws itself with its front middle at (0, 0, 0). */
interface Good {
  w: number;
  d: number;
  h: number;
  /** Seen from the front only and flat: for the dim second row. */
  flat: (m: RoomMesh, colour: number) => void;
  draw: (m: RoomMesh, seen: Seen) => void;
}

const boxed = (name: Name, w: number, d: number, h: number): Good => ({
  w,
  d,
  h,
  flat: (m, c) => print(m, [-w / 2, 0, 0], [w, 0, 0], [0, 0, h], show(name, c)),
  draw: (m, seen) => packet(m, w, d, h, name, seen),
});

const tin = (name: Name, r: number, h: number, sides = 5): Good => ({
  w: r * 2,
  d: r * 2,
  h,
  flat: (m, c) => print(m, [-r * 0.94, -r * 0.4, 0], [r * 1.88, 0, 0], [0, 0, h], show(name, c, 0.1, 0, 0.9, 1)),
  draw: (m, { top }) => {
    const q = at(m, 0, -r);
    printed(q, [[r, 0], [r, h]], show(name), sides, 3.2);
    if (top) disc(q, r * 0.985, h - 0.002, TINPLATE, 8);
  },
});

/** Shapes of bottles and jars: [part of its radius, part of its height]. */
const BOTTLE: P2[] = [[1, 0], [1, 0.6], [0.4, 0.79], [0.37, 1]];
const SQUAT: P2[] = [[1, 0], [1, 0.76], [0.55, 0.89], [0.5, 1]];
const JAR: P2[] = [[1, 0], [1, 0.79], [0.88, 0.83], [0.88, 1]];

const bottled = (name: Name, r: number, h: number, shape = BOTTLE, lid = 0x9a7a40, sides = 5): Good => {
  const profile = shape.map(([a, b]): P2 => [a * r, b * h]);
  const end = profile[profile.length - 1][0];
  return {
    w: r * 2,
    d: r * 2,
    h,
    flat: (m, c) => {
      const f = finish('goods', c);
      const [u0, v0, u1, v1] = show(name).at;
      const v = (y: number): number => v1 + ((v0 - v1) * y) / h;
      profile.slice(1).forEach(([r1, y1], i) => {
        const [r0, y0] = profile[i];
        m.face([[-r0, 0, y0], [r0, 0, y0], [r1, 0, y1], [-r1, 0, y1]], Z, f, [[u0, v(y0)], [u1, v(y0)], [u1, v(y1)], [u0, v(y1)]], 'fit');
      });
    },
    draw: (m) => {
      const q = at(m, 0, -r);
      printed(q, profile, show(name), sides, 3.3);
      disc(q, end, h, finish('smooth', lid, 0.4), 6);
    },
  };
};

const GOODS = {
  tea: boxed('tea', 0.105, 0.06, 0.115),
  biscuit: boxed('biscuit', 0.15, 0.05, 0.085),
  wash: boxed('wash', 0.165, 0.06, 0.235),
  rice: boxed('rice', 0.112, 0.07, 0.168),
  coffee: boxed('coffee', 0.1, 0.06, 0.155),
  pasta: boxed('pasta', 0.085, 0.045, 0.218),
  starch: boxed('starch', 0.09, 0.05, 0.125),
  choc: boxed('choc', 0.125, 0.09, 0.03),
  match: boxed('match', 0.085, 0.05, 0.06),
  soap: boxed('soap', 0.115, 0.055, 0.075),
  custard: boxed('custard', 0.09, 0.045, 0.125),
  salt: boxed('salt', 0.08, 0.055, 0.135),
  tissue: boxed('tissue', 0.2, 0.11, 0.097),
  sardine: boxed('sardine', 0.115, 0.075, 0.034),
  tanak: boxed('tanak', 0.15, 0.15, 0.231),
  milk: tin('milk', 0.063, 0.16),
  ghee: tin('ghee', 0.074, 0.195),
  hummus: tin('hummus', 0.037, 0.096),
  foul: tin('foul', 0.037, 0.096),
  tomato: tin('tomato', 0.033, 0.085),
  halwa: tin('halwa', 0.055, 0.092),
  jam: bottled('jam', 0.039, 0.122, JAR, 0x8e3a30),
  tahini: bottled('tahini', 0.041, 0.145, JAR, 0x486a50),
  oil: bottled('oil', 0.04, 0.29, BOTTLE, 0x3c6e48, 4),
  orange: bottled('orange', 0.031, 0.25, BOTTLE, 0xb85c28, 4),
  lemon: bottled('lemon', 0.031, 0.25, BOTTLE, 0x46704a, 4),
  cola: bottled('cola', 0.031, 0.25, BOTTLE, 0x9a3a30, 4),
  syrup: bottled('syrup', 0.036, 0.29, BOTTLE, 0xa8864a, 4),
  flower: bottled('flower', 0.03, 0.245, BOTTLE, 0xcfc8b4, 4),
  javel: bottled('javel', 0.043, 0.265, SQUAT, 0x34588e),
} satisfies Record<string, Good>;

/** What stands on a shelf, left to right: what, how many side by side, how many high. */
type Order = readonly [keyof typeof GOODS, number, number?][];

/**
 * Fills a shelf from x0 to x1 with real goods along its front edge (z), a
 * dim second row behind wherever the first leaves a gap, and a printed row
 * at the back. Returns where in `order` it stopped, for the next shelf.
 */
function stock(p: Pick<Piece, 'rnd'>, m: RoomMesh, x0: number, x1: number, z: number, y: number, room: number, order: Order, from: number, back = 0.05): number {
  const { rnd } = p;
  let x = x0 + 0.012 + rnd() * 0.02;
  let i = from;
  let missed = 0;
  while (missed < 8) {
    const [name, count, high = 1] = order[i++ % order.length];
    const g: Good = GOODS[name];
    const n = Math.min(count, Math.floor((x1 - x) / (g.w + 0.005)));
    if (n < 1 || g.h > room - 0.015) {
      missed++;
      continue;
    }
    missed = 0;
    let last = 0;
    const set = 0.022 + rnd() * 0.02; // how far behind the edge this lot stands
    for (let k = 0; k < n; k++) {
      const full = Math.max(1, Math.min(high, Math.floor((room - 0.03) / g.h)));
      const up = k === n - 1 && full > 1 && rnd() < 0.6 ? full - 1 : full;
      last = k === n - 2 ? full - 1 : full; // (the last pile may be one lower: the one before shows its side there)
      const askew = rnd() < 0.08;
      const turn = (rnd() - 0.5) * (askew ? 1.1 : 0.1);
      const cx = x + g.w / 2 + (rnd() - 0.5) * 0.004;
      // now and then the front one has been sold, and the next stands further in
      const sold = n > 2 && k > 0 && rnd() < 0.1;
      for (let s = 0; s < up; s++) g.draw(at(m, cx + (rnd() - 0.5) * 0.004, z - set - (sold ? g.d + 0.015 : 0), y + s * g.h, turn * (s ? 0.5 : 1)), { top: s === up - 1, left: askew || sold || k === 0, right: askew || sold || s >= last || k === n - 1 });
      x += g.w + 0.005 + rnd() * 0.006;
    }
    if (rnd() < 0.35) g.flat(at(m, x - g.w * 0.45, z - set - g.d - 0.03, y), 0xb4aa9c);
    x += 0.006 + (rnd() < 0.16 ? 0.05 : rnd() * 0.014);
  }
  // the back row: prints of eight things side by side, one on the other as far as there is room
  const long = Math.min(1, (x1 - x0) / 0.9);
  let top = y;
  for (const [row, tall] of (room < 0.2 || rnd() < 0.5 ? [['rowTins', 0.185], ['rowTins', 0.185]] : [['rowBoxes', 0.168], ['rowTins', 0.185]]) as [Name, number][]) {
    // (where half of the print is too tall: its upper line of tins)
    const part = top + tall < y + room - 0.03 ? 1 : row === 'rowTins' && top + tall / 2 < y + room - 0.03 ? 0.5 : top === y ? 1 : 0;
    if (!part) break;
    const h = Math.min(tall * part, room - 0.03);
    // (each row starts at another of the eight, and goes on from the first: no two bays look the same)
    const from = (1 + Math.floor(rnd() * 7)) / 8;
    const first = Math.min(long, 1 - from);
    const wide = (x1 - x0 - 0.008) / long;
    for (const [u, n, at] of [[from, first, 0], [0, long - first, first]]) if (n > 0) print(m, [x0 + 0.004 + at * wide, back, top], [n * wide, 0, 0], [0, 0, h], show(row, 0xd8cec0, u, 0, u + n, part));
    top += h;
  }
  print(m, [x0 + 0.004, back, top], [x1 - x0 - 0.008, 0, 0], [0, -back + 0.012, 0], { ...show('card', 0x5d564e) });
  return i - missed;
}

/** Price tickets stuck to the front edge of a shelf. */
function tickets(p: Pick<Piece, 'rnd'>, m: RoomMesh, x0: number, x1: number, z: number, y: number, tall: number): void {
  for (let x = x0 + 0.08 + p.rnd() * 0.2; x < x1 - 0.08; x += 0.26 + p.rnd() * 0.3) print(m, [x, z + 0.003, y], [tall * 1.7, 0, 0], [0, 0, tall], show((['price0', 'price1', 'price2', 'price3'] as const)[Math.floor(p.rnd() * 4)]));
}

const HEAVY: Order = [['wash', 3], ['tanak', 3], ['rice', 4, 2], ['ghee', 3], ['tissue', 2, 3], ['javel', 3], ['wash', 3], ['pasta', 4], ['milk', 2, 2], ['salt', 4, 2], ['tanak', 2], ['oil', 2], ['rice', 3, 2], ['ghee', 2]];
const STAPLES: Order = [['pasta', 4], ['milk', 2], ['rice', 3, 2], ['oil', 2], ['salt', 4, 2], ['starch', 3, 3], ['ghee', 2], ['coffee', 3, 2], ['javel', 2], ['tissue', 1, 3], ['custard', 3, 3], ['pasta', 5]];
const TINS: Order = [['hummus', 3, 2], ['tea', 3, 3], ['tomato', 3, 2], ['coffee', 3, 2], ['starch', 2, 3], ['foul', 3, 2], ['biscuit', 1, 4], ['jam', 2], ['soap', 2, 3], ['halwa', 2, 2], ['custard', 2, 3], ['sardine', 1, 5]];
const PACKETS: Order = [['tea', 3, 3], ['custard', 3, 3], ['biscuit', 2, 4], ['tahini', 2], ['starch', 3, 3], ['soap', 2, 3], ['sardine', 2, 5], ['coffee', 3, 2], ['jam', 2], ['match', 3, 4], ['salt', 3, 2], ['choc', 1, 5], ['tea', 2, 2], ['halwa', 2, 2]];
const BOTTLES: Order = [['syrup', 2], ['tissue', 1, 2], ['flower', 2], ['pasta', 4], ['oil', 2], ['biscuit', 1, 4], ['orange', 2], ['rice', 2, 2], ['syrup', 2], ['tea', 3, 3], ['lemon', 2], ['custard', 3, 3]];

/** Painted board shelves to the ceiling behind the counter, full. */
const wallShelves: Maker = (p) => {
  const { m, w, d, h, kind } = p;
  const t = 0.024;
  const bays = Math.max(1, Math.round(w / 0.96));
  const bay = (w - t) / bays;
  const lip = 0.034;
  // the shelves stand closer together the higher they are
  const share = [1.24, 1.08, 1, 0.98, 1.06];
  const step = (h - 0.17) / share.reduce((s, v) => s + v, 0);
  const levels = share.map((_, i) => 0.1 + step * share.slice(0, i).reduce((s, v) => s + v, 0));
  for (let i = 0; i <= bays; i++) box(m, i * bay, i * bay + t, 0, d - 0.012, 0, h - 0.07, SHELF, { skip: ['b0', 'y0', 'y1'], loose: true });
  const orders = [HEAVY, STAPLES, TINS, PACKETS, BOTTLES];
  levels.forEach((y, k) => {
    const room = (levels[k + 1] ?? h - 0.05) - y - lip;
    let next = kind * 4 + k;
    for (let i = 0; i < bays; i++) {
      const [x0, x1] = [i * bay + t, (i + 1) * bay];
      m.plane([x0, 0.006, y], [x1 - x0, 0, 0], [0, 0, room + 0.014], Z, SHELF, { layer: 'fit', loose: true });
      box(m, x0, x1, 0.006, d - 0.014, y - 0.02, y, SHELF, { skip: ['a0', 'a1', 'b0', 'b1', ...(k ? [] : ['y0' as const])], loose: true });
      next = stock(p, m, x0, x1, d - 0.02, y, room, orders[k], next);
    }
    // one long edging strip over the uprights, as a joiner would nail it
    box(m, 0, w, d - 0.014, d, y - lip + 0.004, y + 0.004, SHELF, { bevel: 0.003, skip: ['b0'], uv0: [k * 0.7, k * 0.09] });
    tickets(p, m, 0, w, d, y - lip + 0.007, 0.026);
  });
  box(m, 0.0, w, d - 0.07, d - 0.05, 0, 0.07, SHELF, { skip: ['b0', 'y0', 'y1', 'a0', 'a1'] });
  // a plain cornice
  box(m, -0.006, w + 0.006, 0, d + 0.002, h - 0.07, h - 0.045, SHELF, { skip: ['b0', 'y1'], loose: true });
  m.moulding([[0, 0], [0.004, 0.012], [0.014, 0.024], [0.016, 0.045]], [[-0.002, 0, h - 0.045], [-0.002, d - 0.002, h - 0.045], [w + 0.002, d - 0.002, h - 0.045], [w + 0.002, 0, h - 0.045]], 1, SHELF);
  m.plane([-0.015, 0, h], [w + 0.03, 0, 0], [0, d + 0.012, 0], Y, SHELF, { layer: 'fit', loose: true });
};

/** Fruit and vegetables that come in heaps: how big across, which two squares of the print 'fruit' show it from above, how much of a ball it is (1: a whole one). */
interface Crop {
  size: number;
  face: number;
  oval: number;
  /** What shows of it between the slats of a crate. */
  dark: number;
}
export const CROPS = {
  orange: { size: 0.08, face: 0, oval: 1, dark: 0x5a3210 },
  lemon: { size: 0.076, face: 2, oval: 0.78, dark: 0x5a4c1c },
  tomato: { size: 0.076, face: 4, oval: 0.94, dark: 0x4c1610 },
  potato: { size: 0.082, face: 6, oval: 0.88, dark: 0x3e3020 },
  onion: { size: 0.076, face: 8, oval: 0.94, dark: 0x4a2c16 },
  red: { size: 0.08, face: 12, oval: 0.95, dark: 0x3c1512 },
  green: { size: 0.08, face: 14, oval: 0.95, dark: 0x363c1e },
} satisfies Record<string, Crop>;

const tint = (colour: number, k: number): number => [16, 8, 0].reduce((s, b) => s | (Math.min(255, Math.round(((colour >> b) & 255) * k)) << b), 0);

/** A place on square `n` of the print 'fruit': `x` and `y` from its middle, its edges at 1. */
const onFace = (n: number, x: number, y: number): [number, number] => {
  const [u, v, w, h] = PLACES.fruit;
  const part = (q: number): number => 0.5 + Math.min(1, Math.max(-1, q)) * 0.49;
  return [(u + (w * ((n % 4) + part(x))) / 4) / 512, (v + (h * (Math.floor(n / 4) + part(y))) / 4) / 512];
};

/** A corner of something round: where it is, which way it faces there, its place on the print. */
interface Corner {
  p: P3;
  n: P3;
  uv: [number, number];
}
const patch = (m: RoomMesh, c: readonly Corner[], f: Finish): void => m.face(c.map((e) => e.p), c.reduce((w: P3, e) => mix(w, e.n, 1, X, 0, Y, 0), [0, 0, 0]), f, c.map((e) => e.uv), 'fit', null, [], c.map((e) => e.n));

/** One whole fruit lying loose, its middle at `c`, its picture towards `a`. */
function ball(m: RoomMesh, crop: Crop, c: P3, a: P3, rnd: () => number, shade: number): void {
  const [r, sides] = [crop.size * (0.49 + rnd() * 0.03), 8];
  const s = unit(cross(a, unit([rnd() - 0.5, rnd() - 0.5, 0.2])));
  const t = cross(a, s);
  const f = finish('goods', tint(0xffffff, shade), 0.8);
  const n = crop.face + (rnd() < 0.5 ? 0 : 1);
  // (its underside lies hidden among the others)
  const rows = [-0.55, 0.1, 0.68, 1.16];
  const at = (i: number, k: number): Corner => {
    const [b, up] = [((i + (k % 2) * 0.5) * 2 * Math.PI) / sides, rows[k]];
    const [x, y] = [Math.cos(b) * Math.cos(up), Math.sin(b) * Math.cos(up)];
    return { p: mix(c, s, x * r, t, y * r * crop.oval, a, Math.sin(up) * r * crop.oval), n: unit(mix([0, 0, 0], s, x, t, y / crop.oval, a, Math.sin(up) / crop.oval)), uv: onFace(n, x * 0.94, y * crop.oval * 0.94) };
  };
  patch(m, Array.from({ length: sides }, (_, i) => at(i, 3)), f);
  for (let i = 0; i < sides; i++) {
    // (each ring is turned half a side from the one below: rounder for as few triangles)
    rows.slice(1).forEach((_, k) => {
      const o = k % 2;
      patch(m, [at(i, k), at(i + 1, k), at(i + o, k + 1)], f);
      patch(m, [at(i + 1 - o, k), at(i + 1, k + 1), at(i, k + 1)], f);
    });
  }
}

/**
 * Fruit filling w by d from corner `o` (left, back), along the slope `v`
 * towards the front; `n` is up out of it. Each of the layer you see is a
 * little six-sided hill with the picture of a whole one on it, side by side
 * like the cells of a comb; `loose` real ones lie in the hollows on top.
 * `hill`: how much higher the middle lies.
 */
export function heap(m: RoomMesh, rnd: () => number, crop: Crop, o: P3, v: P3, n: P3, w: number, d: number, hill: number, loose: number): void {
  const cols = Math.max(2, Math.round(w / crop.size));
  const dx = w / cols;
  const rows = Math.max(1, Math.round(d / (dx * 0.87)));
  const dz = d / rows;
  const rise = dx * 0.3;
  const level = (x: number, z: number): number => -hill * ((1 - (2 * x) / w) ** 2 + 0.6 * (1 - (2 * z) / d) ** 2);
  const put = (x: number, z: number, y: number): P3 => mix(o, X, x, v, z, n, y + level(x, z));
  const spots: P2[] = [];
  for (let j = 0; j < rows; j++) {
    const count = cols - (j % 2);
    for (let i = 0; i < count; i++) {
      const [cx, cz] = [(i + 0.5 + (j % 2) * 0.5) * dx, (j + 0.5) * dz];
      if (j + 1 < rows && i > 0) spots.push([cx, cz + dz * 0.66]);
      const [turn, lift, up] = [rnd() * 6.28, rnd() * 0.014, tint(0xffffff, 0.84 + rnd() * 0.16)];
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const face = crop.face + (rnd() < 0.5 ? 0 : 1);
      const f = finish('goods', up, 0.8); // (dull: a shine in the hollows between them would look like wet paper)
      const [tx, tz] = [(rnd() - 0.5) * 0.16 * dx, (rnd() - 0.5) * 0.16 * dz];
      const uv = (x: number, z: number): [number, number] => {
        const [a, b] = [((x - cx - tx) / dx) * 1.94, ((z - cz - tz) / dx) * 1.94];
        return onFace(face, a * c - b * s, a * s + b * c);
      };
      const lean = (a: number, b: number, y: number): P3 => unit(mix([0, 0, 0], X, a, v, b, n, y));
      const corner = ([a, b]: P2): Corner => {
        const x = Math.min(w, Math.max(0, cx + (a * dx) / 2));
        const z = b < 0 && j === 0 ? 0 : b > 0 && j === rows - 1 ? d : cz + (b * dz) / 3;
        return { p: put(x, z, 0), n: lean(a, b * 0.6, 0.55), uv: uv(x, z) };
      };
      const edge = ([[0, -2], [1, -1], [1, 1], [0, 2], [-1, 1], [-1, -1]] as P2[]).map(corner);
      // (rounded like a real one: a ring half way up, then nearly flat over the top)
      const place = (a: number, b: number, y: number): Corner => {
        const [x, z] = [cx + tx * y + a * dx, cz + tz * y + b * dx];
        return { p: put(x, z, (rise + lift) * y), n: lean(a * 2, b * 2, 1.2), uv: uv(x, z) };
      };
      const shoulder = Array.from({ length: 6 }, (_, q) => place(0.31 * Math.sin((q * Math.PI) / 3), -0.31 * Math.cos((q * Math.PI) / 3), 0.72));
      const top = place(0, 0, 1);
      edge.forEach((e, q) => {
        const next = (q + 1) % 6;
        patch(m, [e, edge[next], shoulder[next], shoulder[q]], f);
        patch(m, [shoulder[q], shoulder[next], top], f);
      });
      // at the ends of every second row half a cell is over: the dark down to the wall
      for (const [e, side] of [[0, -1], [count - 1, 1]]) if (j % 2 && i === e) patch(m, ([[side, -1], [side * 3, -2], [side * 3, 2], [side, 1]] as P2[]).map(corner), f);
    }
  }
  // (one lies on three others; never two in hollows side by side)
  const taken: P2[] = [];
  for (let k = 0; k < spots.length * 4 && taken.length < loose; k++) {
    const [x, z] = spots[Math.floor(rnd() * spots.length)];
    if (x < dx * 0.6 || x > w - dx * 0.6 || taken.some(([a, b]) => Math.hypot(a - x, b - z) < dx * 1.2)) continue;
    taken.push([x, z]);
    ball(m, crop, put(x, z, rise + 0.007 + crop.size * 0.27 * crop.oval), unit(mix(n, X, (rnd() - 0.5) * 1.1, v, (rnd() - 0.3) * 1.1, Y, 0)), rnd, 0.95 + rnd() * 0.05);
  }
}

/** Long vegetables lying across a tray (see `heap` for its place): a row side by side, and some in the furrows on top. */
function rowOf(m: RoomMesh, rnd: () => number, kind: 'cucumber' | 'aubergine', o: P3, v: P3, n: P3, w: number, d: number): void {
  const [pitch, r] = kind === 'cucumber' ? [0.047, 0.021] : [0.088, 0.037];
  const count = Math.floor(w / pitch);
  const step = w / count;
  const face = kind === 'cucumber' ? 10 : 11;
  m.plane(o, [w, 0, 0], times(v, d), n, finish('smooth', kind === 'cucumber' ? 0x2c3a1e : 0x2a2026, 0.9), { layer: 'fit', loose: true });
  const one = (x: number, z: number, y: number, turn: number, top: boolean): void => {
    const back = kind === 'cucumber' || rnd() < 0.7 ? -1 : 1;
    const a = unit(mix(times(v, back), X, turn, Y, 0, Y, 0));
    const c = mix(o, X, x, v, z, n, y);
    const long = 0.92 + rnd() * 0.14;
    const [l0, l1] = kind === 'cucumber' ? [-0.095 * long, 0.093 * long] : [-0.092, 0.066];
    const profile: P2[] = kind === 'cucumber' ? [[0, l0], [r, l0 + 0.026], [r * 0.94, l1 - 0.024], [0, l1]] : [[0, l0], [r * 0.92, l0 + 0.024], [r * 0.94, l0 + 0.06], [r * 0.5, l1]];
    const f = finish('goods', tint(0xffffff, 0.86 + rnd() * 0.14), kind === 'cucumber' ? 0.5 : 0.24);
    // (of those below, only what is turned up)
    const hidden = (q: P3): boolean => q[0] * n[0] + q[1] * n[1] + q[2] * n[2] < (top ? -1.6 : -0.3);
    const sides = kind === 'cucumber' ? 6 : 7;
    spindle(m, c, a, profile, f, sides, rnd() * 6, true, (i, h) => onFace(face, 1 - Math.abs(((i * 4) / sides) % 4 - 2), 1 - (2 * (h - l0)) / (l1 - l0)), hidden);
    if (kind === 'aubergine') spindle(m, c, a, [[r * 0.78, 0.036], [r * 0.4, 0.074], [0.005, 0.1]], finish('smooth', 0x66743f, 0.8), 5, rnd() * 6, false, undefined, hidden);
  };
  for (let i = 0; i < count; i++) one(step * (i + 0.5), d / 2 + (rnd() - 0.5) * 0.03, r * 0.9, (rnd() - 0.5) * 0.1, false);
  const more = kind === 'cucumber' ? [1, 2, 4, 6, 7] : [1, 3];
  for (const i of more) if (i < count) one(step * i, d / 2 + (rnd() - 0.5) * 0.05, r * 2.45, (rnd() - 0.5) * 0.35, true);
}

/** Heads of cabbage: three big veined leaves wrapped round each. */
function cabbage(m: RoomMesh, r: number, turn: number): void {
  for (let k = 0; k < 3; k++) {
    const g = r * (1 + 0.05 * k);
    const q = at(m, 0, 0, 0, turn + (k * 2 * Math.PI) / 3);
    printed(q, [[g * 0.76, 0], [g, r * 0.6], [g * 0.74, r * 1.32], [g * 0.02, r * 1.66]], show('cabbage', [0xffffff, 0xe9f0dc, 0xf4ecd6][k]), 4, 2.3);
  }
}

/**
 * A slatted wooden crate, open above: from its bottom left back corner `o`,
 * its depth along `v` and its height along `n`. `inside`: how many of its slats,
 * from the top, show from within; `lining`: the colour of what shows between the slats.
 */
function crate(m: RoomMesh, o: P3, v: P3, n: P3, [w, d, h]: P3, f: Finish, inside: number, lining: number | null, stencil?: Name): void {
  const [t, end, gap] = [0.01, 0.016, 0.014];
  const count = h > 0.2 ? 3 : h > 0.1 ? 2 : 1;
  const tall = (h - gap * (count - 1)) / count;
  for (const x of [0, w - end]) block(m, mix(o, X, x, v, t, n, 0), [end, 0, 0], times(v, d - 2 * t), times(n, h + 0.006), f, inside ? ['w0'] : ['w0', x ? 'u0' : 'u1']);
  for (const front of [false, true]) {
    for (let i = 0; i < count; i++) {
      const c = mix(o, v, front ? d - t : 0, n, i * (tall + gap), X, 0);
      block(m, c, [w, 0, 0], times(v, t), times(n, tall), f, [...(i >= count - inside ? [] : [front ? ('v0' as const) : ('v1' as const)]), 'w0']);
    }
    if (lining === null) continue;
    const c = mix(o, v, front ? d - t - 0.006 : t + 0.006, X, front ? end : w - end, Y, 0);
    m.plane(c, [(front ? 1 : -1) * (w - 2 * end), 0, 0], times(n, h - 0.02), times(v, front ? 1 : -1), finish('smooth', lining, 0.9), { layer: 'fit', loose: true });
  }
  // a slot in each end to carry it by
  if (h > 0.2) {
    const slot = finish('smooth', 0x2a2018, 0.9);
    for (const s of [-1, 1]) m.plane(mix(o, X, s > 0 ? w + 0.003 : -0.003, v, d / 2 - 0.05, n, h * 0.68), times(v, 0.1), times(n, 0.028), [s, 0, 0], slot, { layer: 'fit' });
  }
  // (the stencilled board is one of the slats, so its print covers it from end to end)
  if (stencil) print(m, mix(o, X, 0.004, v, d + 0.003, n, count > 2 ? tall + gap : 0), [w - 0.008, 0, 0], times(n, tall), show(stencil, 0xd8c6a2, 0, 0.13, 1, 0.87));
}

const up = (a: number): [P3, P3] => [[0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];

/** Stepped stand in the front window, each step a row of trays of fruit tipped towards the front. */
const fruitSteps: Maker = ({ m, w, d, h, rnd, solid }) => {
  const steps = 2;
  const cols = Math.max(2, Math.round(w / 0.54));
  const run = d / steps;
  const [v, n] = up(0.2);
  const rows: (keyof typeof CROPS | 'cucumber' | 'aubergine')[][] = [['tomato', 'lemon', 'cucumber', 'orange', 'aubergine'], ['orange', 'aubergine', 'tomato', 'lemon', 'cucumber']];
  for (let j = 0; j < steps; j++) {
    const top = h - 0.2 - j * (h * 0.36);
    const [z0, z1] = [j * run, (j + 1) * run];
    // boards: the riser, and the step the trays lean on
    box(m, 0, w, z1 - 0.026, z1 - 0.006, j + 1 < steps ? top - h * 0.36 + 0.03 : 0.05, top - 0.012, SHELF, { skip: ['b0', 'y0', 'y1', 'a0', 'a1'] });
    box(m, 0, w, z0 + (j ? -0.004 : 0), z1, top - 0.018, top, SHELF, { bevel: 0.003, skip: ['b0', 'y0'], loose: true });
    for (let i = 0; i < cols; i++) {
      const cell = w / cols;
      const [tw, td, th] = [cell - 0.03, run - 0.03, 0.07];
      const o: P3 = [i * cell + 0.015, z0 + 0.012, top + Math.sin(0.2) * td + 0.002];
      crate(m, o, v, n, [tw, td, th], CRATE, 1, null);
      const kind = rows[j][i % rows[j].length];
      const [c, iw, id] = [mix(o, X, 0.017, v, 0.011, n, 0.02), tw - 0.034, td - 0.022];
      if (kind === 'cucumber' || kind === 'aubergine') rowOf(m, rnd, kind, c, v, n, iw, id);
      else heap(m, rnd, CROPS[kind], mix(c, n, 0.026, X, 0, Y, 0), v, n, iw, id, 0.014, 3);
      print(m, [i * cell + cell / 2 - 0.045, z1 + 0.012 - (j ? 0.01 : 0), top + 0.005], [0.07, 0, 0], [0, -0.012, 0.042], show((['price0', 'price1', 'price2', 'price3'] as const)[(i + j) % 4]));
    }
    solid(0, w, z0, z1, 0, top + 0.13);
  }
  for (const x of [0, w - 0.02]) {
    const s = x ? -1 : 1;
    box(m, x, x + 0.02, 0.0, run, 0, h - 0.218, SHELF, { skip: ['b0', 'y0', 'y1'], loose: true });
    box(m, x, x + 0.02, run, d - 0.006, 0, h - 0.218 - h * 0.36, SHELF, { skip: ['b0', 'y0', 'y1', s > 0 ? 'a1' : 'a0'], loose: true });
  }
};

/** Four crates tipped forward on a stand of rough timber: potatoes, onions, cabbages. */
const vegCrates: Maker = ({ m, w, d, h, rnd, solid }) => {
  const a = 0.36;
  const [v, n] = up(a);
  const cols = Math.max(2, Math.round(w / 0.55));
  const cell = w / cols;
  const [cd, ch] = [(d - 0.06) / Math.cos(a) - 0.06, 0.2];
  const low = h - 0.3 - Math.sin(a) * cd; // the front of the crates' floor
  const wood = finish('wood', 0x9a7a52, 0.7);
  const legX = Array.from({ length: Math.ceil(cols / 2) + 1 }, (_, i) => (i * (w - 0.045)) / Math.ceil(cols / 2));
  for (const x of legX) {
    box(m, x, x + 0.045, 0.02, 0.065, 0, low + Math.sin(a) * cd - 0.035, wood, { skip: ['y0', 'y1', 'b0'], loose: true });
    box(m, x, x + 0.045, d - 0.115, d - 0.07, 0, low - 0.012, wood, { skip: ['y0', 'y1'], loose: true });
    box(m, x + 0.01, x + 0.035, 0.065, d - 0.115, 0.1, 0.145, wood, { skip: ['b0', 'b1'] });
  }
  for (const z of [0.05, cd * Math.cos(a) - 0.05]) block(m, [0, z - 0.022, low + Math.sin(a) * cd - Math.tan(a) * z - 0.04], X.map((q) => q * w) as unknown as P3, times(v, 0.05), times(n, 0.034), wood);
  const kinds = ['potato', 'cabbage', 'onion', 'potato', 'cabbage', 'onion'] as const;
  for (let i = 0; i < cols; i++) {
    const o: P3 = [i * cell + 0.02, 0.012, low + Math.sin(a) * cd];
    const [cw, deep] = [cell - 0.04, cd];
    const kind = kinds[i % kinds.length];
    crate(m, o, v, n, [cw, deep, ch], CRATE, 1, kind === 'cabbage' ? 0x3a4a24 : CROPS[kind].dark, i % 2 ? undefined : 'stencilB');
    if (kind !== 'cabbage') {
      heap(m, rnd, CROPS[kind], mix(o, X, 0.017, v, 0.011, n, ch - 0.03), v, n, cw - 0.034, deep - 0.022, 0.02, 5);
      continue;
    }
    m.plane(mix(o, X, 0.016, v, 0.01, n, 0.09), [cw - 0.032, 0, 0], times(v, deep - 0.02), n, finish('smooth', 0x2c3a1c, 0.9), { layer: 'fit', loose: true });
    for (const [x, z, y] of [[0.23, 0.2, 0.03], [0.75, 0.2, 0.04], [0.24, 0.76, 0.02], [0.76, 0.74, 0.03], [0.5, 0.12, 0.02], [0.5, 0.8, 0.03], [0.17, 0.47, 0.05], [0.83, 0.48, 0.06], [0.5, 0.46, 0.12]] as const) {
      const c = mix(o, X, cw * x, v, deep * z, n, y + 0.07);
      cabbage(at(m, c[0], c[1], c[2]), 0.092 + rnd() * 0.014, rnd() * 6);
    }
  }
  // what you hit: the crates as three steps of their slope
  for (let k = 0; k < 3; k++) solid(0, w, (k * d) / 3, ((k + 1) * d) / 3, low + (2 - k) * 0.055 - 0.02, h - 0.03 - k * 0.075);
  for (const x of legX) solid(x, x + 0.045, 0.02, d - 0.07, 0, low);
};

/** One side of a pillow of a bag, its print to the front, standing on (0, 0, 0). */
function bag(m: RoomMesh, w: number, h: number, thick: number, name: Name): void {
  const [n, k] = [3, 3];
  const p = show(name);
  const f = finish('goods', 0xffffff, 0.28);
  const [u0, v0, u1, v1] = p.at;
  const bulge = (s: number, t: number): number => thick * (Math.sin(Math.PI * s) * Math.sin(Math.PI * Math.min(1, t * 1.04))) ** 0.55;
  const pt = (i: number, j: number): P3 => [(i / n - 0.5) * w * (1 - 0.05 * Math.sin((Math.PI * j) / k)), bulge(i / n, j / k), (h * j) / k];
  const nn = (i: number, j: number): P3 => unit([(i / n - 0.5) * 1.5, 1, (j / k - 0.45) * 1.1]);
  for (let j = 0; j < k; j++) {
    for (let i = 0; i < n; i++) {
      const c: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      for (const l of [[0, 1, 2], [0, 2, 3]]) m.face(l.map((q) => pt(...c[q])), Z, f, l.map((q): [number, number] => [u0 + ((u1 - u0) * c[q][0]) / n, v1 + ((v0 - v1) * c[q][1]) / k]), 'fit', null, [], l.map((q) => nn(...c[q])));
    }
  }
}

/** A rod between two points: a wire of a rack, square so that it stays cheap. */
const rod = (m: RoomMesh, p: P3, q: P3, r = 0.005, f = WIRE, sides = 4): void => m.tube([p, q], r, f, sides, 'fit', false);

const SIDE_A: Order = [['wash', 3], ['tissue', 2, 3], ['javel', 3], ['rice', 4, 2], ['ghee', 2], ['pasta', 5], ['tanak', 2], ['milk', 2, 2], ['wash', 3], ['salt', 4, 2]];
const SIDE_B: Order = [['biscuit', 3, 3], ['tea', 3, 2], ['jam', 3], ['coffee', 3, 2], ['custard', 3, 2], ['tahini', 2], ['soap', 3, 3], ['hummus', 3, 2], ['starch', 3, 2], ['tomato', 3, 2], ['sardine', 2, 6]];
const SIDE_C: Order = [['pasta', 4], ['syrup', 3], ['biscuit', 2, 3], ['orange', 3], ['tea', 3, 2], ['rice', 3], ['lemon', 2], ['custard', 3, 2], ['oil', 3], ['salt', 3]];

/** A low two-sided row in the middle of the shop, a wire basket of crisps at its right end. */
const lowRow: Maker = (p) => {
  const { m, w, d, h, solid } = p;
  const basket = 0.36;
  const [x1, t] = [w - basket, 0.024];
  const bays = Math.max(1, Math.round(x1 / 0.95));
  const bay = (x1 - t) / bays;
  const mid = d / 2;
  const levels: P2[] = [[0.13, mid - 0.012], [0.13 + (h - 0.15) * 0.36, mid - 0.08], [0.13 + (h - 0.15) * 0.68, mid - 0.11]]; // [height, how far it reaches out]
  box(m, 0.0, x1, mid - 0.009, mid + 0.009, levels[0][0], h, SHELF, { skip: ['y0', 'a0', 'a1'] });
  box(m, t, x1 - t, 0.07, d - 0.07, 0, levels[0][0] - 0.03, DARK, { skip: ['y0', 'y1', 'a0', 'a1'], loose: true });
  // the ends: whole boards, stepped like the shelves
  for (const x of [0, x1 - t]) {
    levels.forEach(([y, out], k) => box(m, x, x + t, mid - out, mid + out, k ? y - 0.03 : 0, k < 2 ? levels[k + 1][0] - 0.03 : h, SHELF, { skip: ['y0'], loose: true }));
  }
  for (const side of [0, 1]) {
    // each side is drawn in its own frame, its back on the middle board
    const q = side ? at(m, 0, mid + 0.009) : at(m, x1, mid - 0.009, 0, Math.PI);
    levels.forEach(([y, out], k) => {
      const z = out - 0.009;
      const room = (levels[k + 1]?.[0] ?? h + 0.05) - y - 0.03;
      let next = side * 3 + k * 2;
      for (let i = 0; i < bays; i++) {
        const [a, b] = [i * bay + (i ? 0.004 : t), (i + 1) * bay];
        box(q, a, b, 0, z - 0.012, y - 0.018, y, SHELF, { skip: ['a0', 'a1', 'b0', ...(k ? [] : ['y0' as const])], loose: true });
        next = stock(p, q, a, b, z - 0.012, y, room, [SIDE_A, SIDE_B, SIDE_C][k], next, Math.max(0.03, z - 0.24));
      }
      box(q, t, x1 - t, z - 0.012, z, y - 0.03, y + 0.004, SHELF, { bevel: 0.003, skip: ['b0', 'a0', 'a1'] });
      tickets(p, q, t, x1 - t, z, y - 0.027, 0.026);
    });
  }
  box(m, -0.006, x1 + 0.006, mid - 0.022, mid + 0.022, h - 0.014, h + 0.01, SHELF, { bevel: 0.004 });
  // the basket: rims, rods and a sheet of card in its bottom
  const [bx, z0, z1, y0, y1] = [x1 + 0.012, 0.1, d - 0.1, 0.32, 0.62];
  for (const y of [y0, (y0 + y1) / 2, y1]) for (const [a, b] of [[[bx, z0, y], [w - 0.008, z0, y]], [[w - 0.008, z0, y], [w - 0.008, z1, y]], [[w - 0.008, z1, y], [bx, z1, y]]] as [P3, P3][]) rod(m, a, b, y === y1 ? 0.007 : 0.005);
  for (let i = 0; i <= 5; i++) rod(m, [w - 0.008, z0 + ((z1 - z0) * i) / 5, i === 0 || i === 5 ? 0 : y0], [w - 0.008, z0 + ((z1 - z0) * i) / 5, y1]);
  for (const z of [z0, z1]) for (const x of [bx, bx + 0.17]) rod(m, [x, z, y0], [x, z, y1]);
  m.plane([bx, z0, y0 + 0.006], [w - 0.012 - bx, 0, 0], [0, z1 - z0, 0], Y, finish('smooth', 0xa3937a, 0.9), { layer: 'fit', loose: true });
  for (const [x, z, y, a] of [[0.12, 0.15, 0.01, -1.3], [0.15, 0.31, 0.012, -1.75], [0.24, 0.16, 0.01, -1.5], [0.27, 0.33, 0.012, -1.62], [0.31, 0.47, 0.02, -1.45], [0.17, 0.48, 0.05, -1.9], [0.07, 0.38, 0.03, -1.3], [0.2, 0.4, 0.06, -1.65], [0.3, 0.24, 0.07, -1.35], [0.08, 0.24, 0.07, -1.8]] as const) for (const back of [0, Math.PI]) bag(at(m, bx + x, z0 + z, y0 + y, a + back), 0.17, 0.25, 0.034, 'chips');
  levels.forEach(([y, out], k) => solid(0, x1, mid - out, mid + out, k ? y - 0.03 : 0, (levels[k + 1]?.[0] ?? h + 0.04) - 0.03));
  solid(x1, w, z0, z1, y0 - 0.02, y1);
};

/** A row of pull handles, drawers and doors share this: a bent strap standing off its front, its middle at (x, z, y). */
function pull(m: RoomMesh, x: number, z: number, y: number, wide: number, f: Finish): void {
  box(m, x - wide / 2, x + wide / 2, z + 0.012, z + 0.022, y - 0.007, y + 0.007, f, { bevel: 0.002, skip: ['b0'] });
  for (const e of [x - wide / 2, x + wide / 2 - 0.01]) box(m, e, e + 0.01, z, z + 0.012, y - 0.005, y + 0.005, f, { skip: ['b0', 'b1'] });
}

/** A big jar of loose sweets: the glass is the print of what is in it. */
function sweetJar(m: RoomMesh, r: number, h: number, colour: number, lid: number): void {
  for (const k of [0, 1]) printed(at(m, 0, 0, 0, k ? Math.PI : 0), [[r * 0.92, 0], [r, 0.015], [r, h * 0.7], [r * 0.7, h * 0.84]], show('candy', colour), 6, Math.PI);
  m.lathe(0, 0, h * 0.84, [[r * 0.76, 0], [r * 0.78, h * 0.12], [r * 0.7, h * 0.16], [0, h * 0.16]], finish('smooth', lid, 0.35), 12);
}

/**
 * The shop's counter: panelled, its front open above as a case of sweets
 * (without glass: the drone may look in). On it only the debt book, lying
 * open; the till and the scales are pieces of their own.
 */
const counter: Maker = ({ m, w, d, h, solid }) => {
  const TOP = finish('wood', 0xb08250, 0.34); // bare and pale from forty years of elbows
  const INSIDE = finish('paint', 0xcfc4a6, 0.7);
  const t = 0.02;
  const [front, back] = [d - 0.03, 0.02];
  const sill = h * 0.46;
  const head = h - 0.075;
  box(m, 0, w, 0, d, h - 0.036, h, TOP, { bevel: 0.007 });
  m.moulding([[0, 0], [0.012, 0.006], [0.018, 0.02], [0.018, 0.026]], [[0.02, back, h - 0.062], [0.02, front, h - 0.062], [w - 0.02, front, h - 0.062], [w - 0.02, back, h - 0.062]], 1, COUNTER, { smooth: true });
  // carcass: ends, floor of the case, the plinth set back
  for (const x of [0.02, w - 0.046]) box(m, x, x + 0.026, back, front, 0, h - 0.036, COUNTER, { skip: ['y0', 'y1'], loose: true });
  box(m, 0.046, w - 0.046, front - 0.07, front - 0.05, 0, 0.09, DARK, { skip: ['a0', 'a1', 'b0', 'y0', 'y1'] });
  box(m, 0.046, w - 0.046, back, front - 0.004, sill - t, sill, INSIDE, { skip: ['a0', 'a1', 'b0'], loose: true });
  // the front below: a frame of rails and stiles round three sunk panels
  const bays = Math.max(2, Math.round(w / 0.53));
  const bay = (w - 0.04) / bays;
  box(m, 0.046, w - 0.046, front - 0.022, front, sill - 0.07, sill + 0.03, COUNTER, { bevel: 0.003, skip: ['a0', 'a1', 'b0'] });
  box(m, 0.046, w - 0.046, front - 0.022, front, 0.085, 0.16, COUNTER, { bevel: 0.003, skip: ['a0', 'a1', 'b0'] });
  box(m, 0.046, w - 0.046, front - 0.022, front, head, h - 0.06, COUNTER, { bevel: 0.003, skip: ['a0', 'a1', 'b0', 'y1'] });
  for (let i = 0; i <= bays; i++) {
    const c = 0.02 + bay * i;
    const [x0, x1] = [Math.max(0.046, c - 0.032), Math.min(w - 0.046, c + 0.032)];
    box(m, x0, x1, front - 0.022, front + (i % bays ? 0 : 0.001), 0.157, sill - 0.067, COUNTER, { bevel: 0.003, skip: ['b0', 'y0', 'y1'] });
    if (i % bays) box(m, c - 0.012, c + 0.012, front - 0.026, front - 0.002, sill + 0.03, head, COUNTER, { bevel: 0.003, skip: ['y0', 'y1'] });
    if (i === bays) break;
    const [p0, p1] = [c + 0.03, c + bay - 0.03];
    box(m, p0, p1, front - 0.018, front - 0.012, 0.155, sill - 0.066, COUNTER, { skip: ['a0', 'a1', 'b0', 'y0', 'y1'], loose: true });
    box(m, p0 + 0.04, p1 - 0.04, front - 0.012, front - 0.004, 0.2, sill - 0.11, COUNTER, { bevel: 0.007, skip: ['b0'] });
  }
  // the case: a white back, a half shelf, trays tipped up behind the opening
  m.plane([0.046, 0.14, sill], [w - 0.092, 0, 0], [0, 0, h - 0.036 - sill], Z, INSIDE, { layer: 'fit', loose: true });
  const shelf = sill + (head - sill) * 0.56;
  box(m, 0.046, w - 0.046, 0.14, 0.34, shelf - 0.014, shelf, INSIDE, { skip: ['a0', 'a1', 'b0'], loose: true });
  const [v, n] = up(0.24);
  for (let i = 0; i < bays; i++) {
    const [x0, x1] = [0.02 + bay * i + 0.036, 0.02 + bay * (i + 1) - 0.026];
    const deep = 0.27;
    const o: P3 = [x0, front - 0.04 - Math.cos(0.24) * deep, sill + 0.012 + Math.sin(0.24) * deep];
    // a shallow tin tray and what lies in it
    for (const [c, u, q] of [[o, [x1 - x0, 0, 0], times(v, 0.006)], [mix(o, v, deep - 0.006, X, 0, Y, 0), [x1 - x0, 0, 0], times(v, 0.006)], [o, [0.006, 0, 0], times(v, deep)], [mix(o, X, x1 - x0 - 0.006, X, 0, Y, 0), [0.006, 0, 0], times(v, deep)]] as [P3, P3, P3][]) block(m, c, u, q, times(n, 0.032), TINPLATE, ['w0']);
    print(m, mix(o, X, 0.005, v, deep - 0.005, n, 0.022), [x1 - x0 - 0.01, 0, 0], times(v, 0.01 - deep), show((['sweets0', 'sweets1', 'sweets2'] as const)[i % 3]));
  }
  // on the half shelf: jars, chocolate, matches
  for (const [x, r, c, l] of [[0.17, 0.062, 0xffffff, 0xa83c30], [0.32, 0.062, 0xffd9a0, 0xb09a50], [w / 2 + 0.08, 0.066, 0xffc4b8, 0x3f6a86]] as const) sweetJar(at(m, x, 0.235, shelf, x * 5), r, head - shelf - 0.012, c, l);
  for (const [name, x, k, a] of [['choc', w / 2 - 0.14, 4, 0.1], ['match', w - 0.3, 2, -0.12], ['choc', w - 0.17, 3, 0.05], ['biscuit', w / 2 + 0.26, 1, -0.06]] as const) {
    const g: Good = GOODS[name];
    for (let i = 0; i < k; i++) g.draw(at(m, x + i * 0.003, 0.315, shelf + i * g.h, a - i * 0.03), { ...ALL, top: i === k - 1 });
  }
  // the grocer's side: two drawers, one not quite shut, over an open shelf that goes right to the front
  box(m, 0.046, w - 0.046, back, 0.05, h - 0.07, h - 0.036, COUNTER, { skip: ['a0', 'a1', 'b1', 'y1'] });
  m.plane([0.046, 0.134, sill - t], [w - 0.092, 0, 0], [0, 0, h - 0.036 - sill + t], [0, -1, 0], COUNTER, { layer: 'fit', loose: true });
  m.plane([0.046, front - 0.024, 0.1], [w - 0.092, 0, 0], [0, 0, sill - t - 0.1], [0, -1, 0], INSIDE, { layer: 'fit', loose: true });
  box(m, 0.046, w - 0.046, back, front - 0.024, 0.075, 0.1, COUNTER, { skip: ['a0', 'a1', 'b1', 'y0'], loose: true });
  for (const [z, y0, y1] of [[front - 0.024, 0.1, sill - t], [0.134, sill, h - 0.072]]) box(m, w / 2 - 0.012, w / 2 + 0.012, back + 0.004, z, y0, y1, COUNTER, { skip: ['y0', 'y1', 'b1'], loose: true });
  for (const [x0, x1, out] of [[0.05, w / 2 - 0.004, 0], [w / 2 + 0.004, w - 0.05, 0.022]]) {
    const z = back - 0.004 - out;
    box(m, x0, x1, z, z + 0.018, h - 0.2, h - 0.074, COUNTER, { bevel: 0.003 });
    if (out) for (const x of [x0 + 0.02, x1 - 0.032]) box(m, x, x + 0.012, z + 0.018, 0.13, h - 0.19, h - 0.09, INSIDE, { skip: ['b0', 'b1'] });
    box(m, x0 + 0.01, x1 - 0.01, z + 0.018, 0.13, h - 0.196, h - 0.19, INSIDE, { skip: ['b0', 'b1', 'a0', 'a1'] });
    box(m, (x0 + x1) / 2 - 0.045, (x0 + x1) / 2 + 0.045, z - 0.014, z, h - 0.146, h - 0.124, TINPLATE, { bevel: 0.004, skip: ['b1'] });
  }
  // what is kept there: a carton, spare packets, bottles brought back
  carton(at(m, w * 0.76, 0.3, 0.1, -0.05), 0.38, 0.32, 0.22, 'cartonA');
  packet(at(m, w * 0.57, 0.12, 0.1, Math.PI + 0.1), 0.112, 0.07, 0.168, 'rice');
  for (const [k, x] of [0.12, 0.2, 0.275].entries()) GOODS.cola.draw(at(m, x, 0.12 + k * 0.012, 0.1, Math.PI + (k - 1) * 0.25), ALL);
  for (let k = 0; k < 3; k++) GOODS.soap.draw(at(m, 0.44 + k * 0.004, 0.13, 0.1 + k * 0.075, Math.PI + 0.06 * k), { ...ALL, top: k === 2 });
  // the debt book, open, a pen in its fold
  const q = at(m, w * 0.6, d * 0.45, h - 0.0005, 0.22);
  box(q, -0.152, 0.152, -0.104, 0.104, 0, 0.004, finish('smooth', 0x3b2f2a, 0.7), { skip: ['y0'] });
  for (const s of [-1, 1]) {
    const page = (k: number): P3 => [s * [0.001, 0.02, 0.07, 0.145][k], 0, [0.006, 0.013, 0.012, 0.007][k]];
    for (let k = 0; k < 3; k++) {
      const [a, b] = s < 0 ? [page(k + 1), page(k)] : [page(k), page(k + 1)];
      const u = (x: number): number => 0.5 + x / 0.3;
      print(q, [a[0], 0.098, a[2]], [b[0] - a[0], 0, b[2] - a[2]], [0, -0.196, 0], show('ledger', 0xffffff, u(a[0]), 0, u(b[0]), 1));
      q.face([[a[0], 0.098, 0.004], [b[0], 0.098, 0.004], [b[0], 0.098, b[2]], [a[0], 0.098, a[2]]], Z, finish('smooth', 0xcfc4a8, 0.9), [[0, 0], [0.05, 0], [0.05, 0.01], [0, 0.01]], 'fit');
    }
  }
  spindle(q, [0.06, 0.03, 0.0165], [0.72, 0.5, 0], [[0.001, -0.07], [0.0042, -0.058], [0.0042, 0.06], [0, 0.066]], finish('smooth', 0x27406e, 0.3), 5);
  solid(0, w, 0, d, 0, h);
};

/** A flat many-sided shape drawn out along x: the side of the till, of the scales. `side`: [z, y] corners, convex. */
const slab = (m: RoomMesh, side: readonly P2[], x0: number, x1: number, f: Finish): void => m.plate([x0, 0, 0], Z, Y, side, x1 - x0, f);

/** A mechanical cash register, its keys to the front, its crank on the right. */
const till: Maker = ({ m, w, d, h, solid }) => {
  const BODY = finish('smooth', 0x5b6d63, 0.38);
  const NICKEL = finish('smooth', 0xb9b3a2, 0.25);
  const [x0, x1] = [0.012, w - 0.05];
  const low = h * 0.28;
  // the money drawer in its wooden box, 3 mm of dark round it
  box(m, x0 - 0.006, x1 + 0.006, 0.02, d - 0.024, 0, low, COUNTER, { bevel: 0.004, skip: ['y0'] });
  box(m, x0 + 0.012, x1 - 0.012, d - 0.03, d - 0.02, 0.012, low - 0.012, DARK, { skip: ['b0'] });
  box(m, x0 + 0.016, x1 - 0.016, d - 0.024, d - 0.008, 0.016, low - 0.016, COUNTER, { bevel: 0.003, skip: ['b0'] });
  pull(m, (x0 + x1) / 2, d - 0.008, low * 0.42, 0.07, NICKEL);
  box(m, (x0 + x1) / 2 - 0.008, (x0 + x1) / 2 + 0.008, d - 0.008, d - 0.005, low * 0.7, low * 0.7 + 0.012, NICKEL, { skip: ['b0'] });
  // the iron case: a bed for the keys, a hood over the wheels
  const [k0, k1]: [P2, P2] = [[d - 0.055, h * 0.41], [d * 0.54, h * 0.7]];
  slab(m, [[0.036, low], [d - 0.04, low], [d - 0.04, h * 0.385], k0, k1, [0.036, h * 0.7]], x0 + 0.004, x1 - 0.004, BODY);
  slab(m, [[0.048, h * 0.7], [k1[0], h * 0.7], [k1[0] - 0.012, h * 0.94], [k1[0] - 0.035, h * 0.99], [0.08, h], [0.055, h * 0.96]], x0 + 0.012, x1 - 0.012, BODY);
  // nickel along the edges, as they all had
  for (const [z, y] of [[d - 0.036, h * 0.31], [k1[0] + 0.001, h * 0.715]]) box(m, x0, x1, z - 0.006, z + 0.004, y - 0.005, y + 0.005, NICKEL, { bevel: 0.002 });
  // the window with the sum, to the front and to the customer behind
  const lean: P3 = [0, -0.012, h * 0.24];
  const wide = 0.21;
  const cx = (x0 + x1) / 2;
  const win: P3 = [cx - wide / 2, k1[0] + 0.0008, h * 0.755];
  print(m, win, [wide, 0, 0], times(lean, 0.62), show('flags'));
  for (const y of [-0.05, 0.62]) block(m, mix(win, lean, y, Z, -0.004, X, -0.006), [wide + 0.012, 0, 0], [0, 0.009, 0], [0, 0, 0.007], NICKEL, ['v0']);
  print(m, [cx + wide / 2, 0.047, h * 0.77], [-wide, 0, 0], [0, 0.006, h * 0.15], show('flags'));
  print(m, [cx - 0.06, d - 0.037, low + 0.004], [0.12, 0, 0], [0, 0, 0.0235], show('maker', 0xffffff, 0, 0.05, 1, 0.95));
  // keys in steps up the slope: figures in cream, black and red ones on the right
  const slope: P3 = [0, k1[0] - k0[0], k1[1] - k0[1]];
  const [along, out] = [unit(slope), unit([0, slope[2], -slope[1]])];
  const [cols, rows] = [7, 4];
  const pitch = (x1 - x0 - 0.05) / cols;
  const rise = Math.hypot(...slope) / (rows + 0.2);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (i === cols - 1 && j % 2) continue; // (the last column is two tall bars)
      const tall = i === cols - 1 ? 1.75 : 0.72;
      const c = mix([x0 + 0.025 + pitch * (i + 0.12), k0[0], k0[1]], along, rise * (j + 0.22), out, 0, X, 0);
      const [u, v, n]: [P3, P3, P3] = [[pitch * 0.76, 0, 0], times(along, rise * tall), times(out, 0.013)];
      const key = i === cols - 1 ? 11 : i === cols - 2 ? 10 : (i + j * 5) % 10;
      block(m, c, u, v, n, finish('smooth', key === 11 ? 0x8a3028 : key === 10 ? 0x2c2826 : 0xb9b098, 0.4), ['w0', 'w1', 'v1']);
      print(m, mix(c, n, 1, X, 0, Y, 0), u, v, show('keys', 0xffffff, (key + 0.12) / 12, 0.05, (key + 0.88) / 12, 0.95));
    }
  }
  // the crank
  const hub: P3 = [x1 - 0.004, d * 0.36, h * 0.5];
  spindle(m, hub, X, [[0.026, 0], [0.026, 0.008], [0.012, 0.012], [0.012, 0.026], [0, 0.026]], NICKEL, 10);
  block(m, [x1 + 0.014, hub[1] - 0.008, hub[2]], [0.008, 0, 0], [0, 0.016, 0], [0, 0.05, 0.085], NICKEL);
  spindle(m, [x1 + 0.02, hub[1] + 0.05, hub[2] + 0.082], X, [[0.007, 0], [0.012, 0.006], [0.012, 0.022], [0, 0.028]], finish('smooth', 0x2c2826, 0.4), 8);
  solid(0, w - 0.03, 0.02, d - 0.008, 0, low);
  solid(0, w - 0.03, 0.036, d - 0.045, low, h * 0.56);
  solid(0, w - 0.03, 0.036, k1[0], h * 0.56, h);
};

/** Shop scales: a red iron case with a big dial to each side, a brass pan on top. */
const scales: Maker = ({ m, w, d, h, solid }) => {
  const RED = finish('smooth', 0x8f2f28, 0.32);
  const BRASS = finish('brass', 0xbd9450, 0.36);
  const [cx, cz] = [w / 2, d / 2];
  const r = Math.min(w * 0.31, h * 0.29);
  const y = 0.05 + r; // the dial's middle
  const half = d * 0.23;
  // foot
  box(m, cx - w * 0.36, cx + w * 0.36, cz - d * 0.34, cz + d * 0.34, 0.012, 0.05, RED, { bevel: 0.01, skip: ['y0'] });
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.lathe(cx + x * w * 0.3, cz + z * d * 0.27, 0, [[0.014, 0], [0.014, 0.013]], RUBBER, 6);
  // the drum of the dial, a collar over it up to the pan
  spindle(m, [cx, cz, y], Z, [[r * 0.93, -half - 0.012], [r, -half], [r, half], [r * 0.93, half + 0.012]], RED, 16);
  for (const s of [-1, 1]) {
    const z = cz + s * (half + 0.0125);
    const ring = Array.from({ length: 16 }, (_, i): P2 => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);
    const [u0, v0, u1, v1] = show('dial').at;
    m.face(ring.map(([a, b]): P3 => [cx + s * a * r * 0.93, z, y + b * r * 0.93]), [0, s, 0], finish('goods', 0xffffff, 0.2), ring.map(([a, b]) => [u0 + (u1 - u0) * (0.5 + a * 0.5), v0 + (v1 - v0) * (0.5 - b * 0.5)]), 'fit');
    // the needle, a little past nought
    const [c, k] = [Math.sin(0.14), Math.cos(0.14)];
    const tip = (a: number, b: number): P3 => [cx + s * (a * k + b * c) * r, z + s * 0.004, y + (b * k - a * c) * r];
    m.face([tip(-0.035, -0.2), tip(0.035, -0.2), tip(0.008, 0.8), tip(-0.008, 0.8)], [0, s, 0], finish('smooth', 0x9c2c24, 0.4), [[0, 0], [0.01, 0], [0.01, 0.1], [0, 0.1]], 'fit');
    spindle(m, [cx, z, y], [0, s, 0], [[0.012, 0], [0.012, 0.007], [0, 0.009]], BRASS, 8);
  }
  const neck = y + r * 0.88;
  m.lathe(cx, cz, neck, [[0.05, 0], [0.034, 0.018], [0.03, h - 0.1 - neck]], RED, 10);
  m.lathe(cx, cz, h - 0.1, [[0.024, 0], [0.03, 0.008], [0.07, 0.028]], TINPLATE, 10);
  // the pan: seen from both sides, with a rolled rim
  const R = Math.min(w, d) * 0.5;
  const pan: P2[] = [[0, h - 0.074], [R * 0.55, h - 0.068], [R * 0.86, h - 0.042], [R * 0.98, h - 0.008]];
  m.lathe(cx, cz, 0, pan, BRASS, 16);
  m.lathe(cx, cz, 0, [[R * 0.98, h - 0.008], [R, h - 0.004], [R * 0.985, h], [R * 0.955, h - 0.004], ...pan.slice(1, 3).reverse().map(([a, b]): P2 => [a - 0.003, b + 0.004]), [0, h - 0.07]], BRASS, 16);
  solid(cx - w * 0.36, cx + w * 0.36, cz - d * 0.34, cz + d * 0.34, 0, 0.05);
  solid(cx - r, cx + r, cz - half - 0.01, cz + half + 0.01, 0.05, neck);
  solid(cx - 0.04, cx + 0.04, cz - 0.04, cz + 0.04, neck, h - 0.075);
  solid(cx - R * 0.93, cx + R * 0.93, cz - Math.min(d / 2, R * 0.93), cz + Math.min(d / 2, R * 0.93), h - 0.075, h);
};

/** The shop's ice-cream chest: a white enamelled box, two lids of framed glass, one pushed back. */
const iceChest: Maker = ({ m, w, d, h, rnd, solid }) => {
  const ALU = finish('smooth', 0xaeb0ab, 0.3);
  const [y0, rim] = [0.075, h - 0.05];
  box(m, 0.03, w - 0.03, 0.03, d - 0.05, 0, y0, RUBBER, { skip: ['y0', 'y1', 'b0'], loose: true });
  box(m, 0, w, 0, d - 0.004, y0, rim - 0.005, ENAMEL, { bevel: 0.022, skip: ['y0', 'b0', 'y1'] });
  // the collar the lids run in: a grey strip, then the well going down
  box(m, 0.004, w - 0.004, 0.004, d - 0.008, rim - 0.006, rim, RUBBER, { skip: ['y0', 'y1'] });
  const edge = 0.05;
  for (const [x0, x1, z0, z1] of [[0, w, 0, edge], [0, w, d - edge - 0.004, d - 0.004], [0, edge, edge, d - edge - 0.004], [w - edge, w, edge, d - edge - 0.004]]) box(m, x0, x1, z0, z1, rim, rim + 0.03, ENAMEL, { bevel: z1 - z0 > 0.2 ? 0 : 0.008, skip: ['y0'] });
  const mid = w / 2;
  const floor = rim - 0.15;
  const FROST = finish('smooth', 0xc9d2d2, 0.8);
  m.plane([mid - 0.02, edge, floor], [w - edge - mid + 0.02, 0, 0], [0, d - 2 * edge - 0.004, 0], Y, FROST, { layer: 'fit', loose: true });
  for (const [o, u, n] of [[[mid - 0.02, edge, floor], [w - edge - mid + 0.02, 0, 0], Z], [[mid - 0.02, d - edge - 0.004, floor], [w - edge - mid + 0.02, 0, 0], [0, -1, 0]], [[w - edge, edge, floor], [0, d - 2 * edge, 0], [-1, 0, 0]]] as [P3, P3, P3][]) m.plane(o, u, [0, 0, rim - floor], n, FROST, { layer: 'fit', loose: true });
  // what is in it: packets lying on their backs, in lots
  for (const [name, x, z, a, c] of [['choc', 0.12, 0.13, 0.1, 0xffffff], ['choc', 0.27, 0.16, 0.02, 0xffc9b0], ['choc', 0.27, 0.225, -0.05, 0xffc9b0], ['custard', 0.24, 0.35, 0.1, 0xffffff], ['choc', 0.43, 0.075, 0.06, 0xffffff], ['choc', 0.435, 0.142, -0.03, 0xffffff], ['choc', 0.425, 0.21, 0.04, 0xffffff], ['choc', 0.43, 0.3, 1.52, 0xffb9a0], ['choc', 0.495, 0.3, 1.6, 0xffb9a0], ['custard', 0.445, 0.44, 0.04, 0xffffff]] as const) {
    const q = at(m, mid + x, edge + z, floor + 0.045 + rnd() * 0.02, a);
    const [l, wide] = name === 'choc' ? [0.125, 0.06] : [0.09, 0.125];
    print(q, [-l / 2, wide / 2, 0], [l, 0, 0], [0, -wide, 0], show(name, c));
    box(q, -l / 2, l / 2, -wide / 2, wide / 2, -0.03, -0.003, finish('smooth', 0xa79a80, 0.7), { skip: ['y0', 'b0'] });
  }
  // two lids at two heights: the left one shut, the right one pushed over it to leave a gap
  const glass = finish('smooth', 0x55666a, 0.06);
  for (const [x0, x1, y] of [[edge - 0.008, mid + 0.02, rim + 0.007], [mid - 0.2, w - edge - 0.19, rim + 0.031]]) {
    const [z0, z1, t] = [edge - 0.008, d - edge + 0.004, 0.026];
    box(m, x0, x1, z0, z0 + t, y, y + 0.017, ALU, { bevel: 0.002, skip: ['y0'] });
    box(m, x0, x1, z1 - t, z1, y, y + 0.017, ALU, { bevel: 0.002, skip: ['y0'] });
    for (const x of [x0, x1 - t]) box(m, x, x + t, z0 + t, z1 - t, y, y + 0.017, ALU, { skip: ['y0', 'b0', 'b1'] });
    m.plane([x0 + t, z0 + t, y + 0.01], [x1 - x0 - 2 * t, 0, 0], [0, z1 - z0 - 2 * t, 0], Y, glass, { layer: 'fit', loose: true });
    box(m, x1 - t - 0.012, x1 - t, (z0 + z1) / 2 - 0.07, (z0 + z1) / 2 + 0.07, y + 0.012, y + 0.02, RUBBER, { skip: ['y0'] });
  }
  // the sign: a tin plate on the front; under it the grille of the motor
  const [sw, sh] = [Math.min(0.86, w - 0.3), Math.min(0.86, w - 0.3) * 0.56];
  const sx = 0.09;
  box(m, sx - 0.004, sx + sw + 0.004, d - 0.004, d + 0.003, rim - 0.075 - sh - 0.004, rim - 0.071, finish('smooth', 0x8f8b80, 0.5), { skip: ['b0'], loose: true });
  print(m, [sx, d + 0.0065, rim - 0.075 - sh], [sw, 0, 0], [0, 0, sh], show('ice'));
  const [g0, g1] = [w - 0.19, w - 0.05];
  box(m, g0, g1, d - 0.004, d, 0.13, 0.33, finish('smooth', 0x3a3a38, 0.7), { skip: ['b0'] });
  for (let i = 0; i < 6; i++) box(m, g0, g1, d, d + 0.007, 0.142 + i * 0.031, 0.156 + i * 0.031, ENAMEL, { skip: ['b0', 'a0', 'a1'] });
  solid(0, w, 0, d, 0, h);
};

/** A tall drinks fridge, its front open: a printed header, a lit strip, rows of bottles on wire shelves. */
const drinksFridge: Maker = (p) => {
  const { m, w, d, h, rnd } = p;
  const INSIDE = finish('smooth', 0xd2d8d4, 0.45);
  const WHITE = finish('smooth', 0xd2cfc4, 0.32);
  const t = 0.045;
  const [y0, y1] = [0.24, h - 0.27];
  const depth = d - 0.06;
  box(m, 0, t, 0, d, 0.05, h, WHITE, { bevel: 0.008, skip: ['b0', 'y0', 'a1'] });
  box(m, w - t, w, 0, d, 0.05, h, WHITE, { bevel: 0.008, skip: ['b0', 'y0', 'a0'] });
  box(m, t, w - t, 0, d - 0.004, y1, h - 0.002, WHITE, { bevel: 0.004, skip: ['b0', 'a0', 'a1'], loose: true });
  box(m, t, w - t, 0.05, d - 0.004, 0.05, y0, WHITE, { bevel: 0.004, skip: ['b0', 'a0', 'a1', 'y0'], loose: true });
  box(m, 0.03, w - 0.03, 0.05, d - 0.04, 0, 0.05, RUBBER, { skip: ['y0', 'y1', 'b0'] });
  // the header, set in a grey frame, and the grille below
  box(m, t + 0.004, w - t - 0.004, d - 0.004, d + 0.004, y1 + 0.05, h - 0.045, GREY, { bevel: 0.002, skip: ['b0'] });
  print(m, [t + 0.016, d + 0.0075, y1 + 0.062], [w - 2 * t - 0.032, 0, 0], [0, 0, h - y1 - 0.119], show('fridge'));
  box(m, t + 0.03, w - t - 0.03, d - 0.004, d - 0.001, 0.08, y0 - 0.05, finish('smooth', 0x35332f, 0.8), { skip: ['b0'] });
  for (let i = 0; i < 5; i++) box(m, t + 0.03, w - t - 0.03, d - 0.001, d + 0.006, 0.086 + i * 0.022, 0.097 + i * 0.022, WHITE, { skip: ['b0', 'a0', 'a1'] });
  // the inside: a black seal round the mouth, pale walls lit by a tube down the left
  for (const x of [t, w - t - 0.008]) box(m, x, x + 0.008, d - 0.03, d - 0.012, y0, y1, RUBBER, { skip: ['y0', 'y1', x > t ? 'a1' : 'a0'] });
  const [x0, x1] = [t, w - t];
  const levels = [0, 1, 2, 3].map((i) => y0 + 0.006 + ((y1 - y0) * i) / 4);
  levels.forEach((y, k) => {
    const top = levels[k + 1] ?? y1;
    m.plane([x0, 0.05, y], [x1 - x0, 0, 0], [0, 0, top - y], Z, INSIDE, { layer: 'fit', loose: true });
    for (const [x, n] of [[x0 + 0.001, 1], [x1 - 0.001, -1]]) m.plane([x, 0.05, y], [0, d - 0.054, 0], [0, 0, top - y], [n, 0, 0], INSIDE, { layer: 'fit', loose: true });
    const front = depth - 0.03;
    if (k) {
      box(m, x0, x1, 0.05, front, y - 0.006, y, INSIDE, { skip: ['a0', 'a1', 'b0', 'b1'], loose: true });
      m.tube([[x0, front, y + 0.001], [x1, front, y + 0.001]], 0.006, WIRE, 6, 'fit', false);
      box(m, x0 + 0.002, x1 - 0.002, front + 0.007, front + 0.009, y - 0.012, y + 0.02, finish('smooth', 0xb23a2c, 0.5), { skip: ['b0', 'a0', 'a1'] });
    }
    // bottles two or three of a kind in lines from front to back: the first of each whole, the next flat
    const kinds = [['cola', 'orange'], ['orange', 'lemon'], ['lemon', 'flower'], ['cola', 'lemon']] as const;
    const n = Math.floor((x1 - x0 - 0.02) / 0.0665);
    for (let i = 0; i < n; i++) {
      const g = GOODS[kinds[k][i < (k % 2 ? 3 : 5) ? 0 : 1]];
      const x = x0 + 0.014 + ((x1 - x0 - 0.028) * (i + 0.5)) / n;
      const gone = rnd() < 0.16 ? 1 : 0;
      if (!gone) g.draw(at(m, x + (rnd() - 0.5) * 0.004, front - 0.012 - rnd() * 0.01, y, (rnd() - 0.5) * 0.8), ALL);
      for (let r = 1; r < 3 - (rnd() < 0.3 ? 1 : 0); r++) g.flat(at(m, x, front - 0.045 - r * 0.075, y), r > 1 ? 0xb8b8b4 : 0xd8d6d0);
    }
  });
  box(m, x0 + 0.004, x0 + 0.02, d - 0.056, d - 0.036, y0 + 0.05, y1 - 0.05, finish('glow', 0x8fa0a0), { skip: ['a0', 'y0', 'y1'] });
  m.lamp([w / 2, d - 0.05, y1 - 0.1], 1.6, 0xe8f2ff);
};

/** Eight thin round loaves in a clear bag, lying down, its neck gathered in a clip towards the front; `top`: nothing lies on it. */
function loaves(m: RoomMesh, r: number, h: number, top: boolean): void {
  const sides = 10;
  printed(m, [[r, 0], [r * 0.95, h * 0.92]], { ...show('breadSide'), roughness: 0.3 }, sides, 2 * Math.PI);
  if (top) {
    const [u0, v0, u1, v1] = show('bread').at;
    const f = finish('goods', 0xffffff, 0.3);
    // the uppermost loaf, a little puffed
    const rim = (i: number): Corner => {
      const a = ((i + 0.5) * 2 * Math.PI) / sides;
      const [x, z] = [Math.sin(a), Math.cos(a)];
      return { p: [x * r * 0.95, z * r * 0.95, h * 0.92], n: unit([x * 0.5, z * 0.5, 1]), uv: [u0 + (u1 - u0) * (0.5 + x * 0.47), v0 + (v1 - v0) * (0.5 + z * 0.47)] };
    };
    const middle: Corner = { p: [0, 0, h * 1.1], n: Y, uv: [(u0 + u1) / 2, (v0 + v1) / 2] };
    for (let i = 0; i < sides; i++) patch(m, [rim(i), rim(i + 1), middle], f);
  }
  // the neck of the bag
  const film = finish('smooth', 0xd8cfb8, 0.25);
  const [z0, z1, z2] = [r * 0.9, r + 0.022, r + 0.052];
  for (const [n, y] of [[Y, h * 0.85], [[0, 0.3, -1], h * 0.2]] as [P3, number][]) m.face([[-0.05, z0, y], [0.05, z0, y], [0.007, z1, h * 0.4 + n[2] * 0.004], [-0.007, z1, h * 0.4 + n[2] * 0.004]], n, film, [[0, 0], [0.1, 0], [0.06, 0.05], [0.04, 0.05]], 'fit');
  for (const n of [Y, [0, 0, -1]] as P3[]) for (const s of [-1, 1]) m.face([[0, z1, h * 0.4], [s * 0.026, z2, h * 0.32], [0, z2 + 0.006, h * 0.52]], mix(n, X, n[2] * s * -0.6, X, 0, Y, 0), film, [[0, 0], [0.03, 0.03], [0, 0.03]], 'fit');
  box(m, -0.009, 0.009, z1 - 0.005, z1 + 0.004, h * 0.4 - 0.007, h * 0.4 + 0.007, finish('smooth', 0x3a66a0, 0.4), { skip: ['b0', 'y0', 'a0', 'a1'] });
}

/** A wire rack of flat bread in clear bags. */
const breadRack: Maker = ({ m, w, d, h, rnd, solid }) => {
  const r = 0.007;
  const [x0, x1, z0, z1] = [r, w - r, r, d - r];
  const low = h - 0.14; // the front posts are shorter, the sides slope down to them
  for (const x of [x0, x1]) {
    for (const z of [z0, z1]) m.tube([[x, z, 0], [x, z, z > d / 2 ? low : h]], r, WIRE, 5, 'fit', false);
    rod(m, [x, z0, h - 0.004], [x, z1, low - 0.004], 0.006);
  }
  rod(m, [x0, z0, h - 0.004], [x1, z0, h - 0.004], 0.006);
  for (const [k, part] of [0.1, 0.31, 0.525, 0.74].entries()) {
    const y = part * h;
    for (const z of [z0, z1]) rod(m, [x0, z, y], [x1, z, y], 0.006);
    for (let i = 0; i <= 5; i++) rod(m, [x0 + ((x1 - x0) * i) / 5, z0, y], [x0 + ((x1 - x0) * i) / 5, z1, y], i % 5 ? 0.004 : 0.006);
    // two short piles, the upper ones lower: it is past noon
    const piles = [[2, 2], [2, 1], [1, 2], [1, 0]][k];
    piles.forEach((n, i) => {
      for (let j = 0; j < n; j++) loaves(at(m, w * (i ? 0.735 : 0.265) + (rnd() - 0.5) * 0.02, d / 2 - 0.01 + (rnd() - 0.5) * 0.03, y + 0.006 + j * 0.048, (rnd() - 0.5) * 0.5), 0.138, 0.05, j === n - 1);
    });
    solid(0, w, 0, d, y - 0.01, y + 0.018 + 0.048 * Math.max(...piles));
  }
  for (const x of [0, w - 0.016]) for (const z of [0, d - 0.016]) solid(x, x + 0.016, z, z + 0.016, 0, z ? low : h);
};

/** A cardboard box standing on (0, 0, 0), its middle there: print `name` on its long sides, tape over its top. */
function carton(m: RoomMesh, w: number, d: number, h: number, name: Name, top = true, colour = 0xffffff): void {
  for (const [q, long] of [[at(m, 0, d / 2), true], [at(m, 0, -d / 2, 0, Math.PI), true], [at(m, w / 2, 0, 0, -Math.PI / 2), false], [at(m, -w / 2, 0, 0, Math.PI / 2), false]] as [RoomMesh, boolean][]) {
    const l = long ? w : d;
    print(q, [-l / 2, 0, 0], [l, 0, 0], [0, 0, h], show(long ? name : 'cardSide', colour));
  }
  if (top) print(m, [-w / 2, -d / 2, h], [0, d, 0], [w, 0, 0], show('cardTop', colour));
}

type Pile = readonly [x: number, z: number, w: number, d: number, h: number, name: Name, turn: number][];
/** Cartons where they were put down: [middle x, z], size, print and how askew; each on the one before if `y` says so. */
function cartonsAt(m: RoomMesh, y: number, pile: Pile): void {
  let up = y;
  pile.forEach(([x, z, w, d, h, name, turn], i) => {
    carton(at(m, x, z, up, turn), w, d, h, name, true, [0xffffff, 0xf0e6d8, 0xe6dccb][i % 3]);
    up += h;
  });
}

/** Steel shelves in the store: angle posts, folded trays, cartons and tins. */
const storeShelves: Maker = (p) => {
  const { m, w, d, h, rnd, solid } = p;
  const bays = Math.max(1, Math.round(w / 1.2));
  const bay = (w - 0.035) / bays;
  const steel = finish('smooth', 0x7d8784, 0.42);
  const levels = [0.1, 0.33, 0.55, 0.77].map((k) => k * h);
  for (let i = 0; i <= bays; i++) {
    for (const z of [0.004, d - 0.035]) {
      // an angle: two thin leaves, open towards the inside
      const right = i === bays;
      box(m, i * bay, i * bay + 0.035, z > 0.1 ? d - 0.004 : 0.004, z > 0.1 ? d : 0.008, 0, h, steel, { skip: ['y0', ...(z > 0.1 ? [] : ['b0' as const])] });
      box(m, right ? i * bay + 0.031 : i * bay, right ? i * bay + 0.035 : i * bay + 0.004, z, z + 0.031, 0, h, steel, { skip: ['y0', 'b0', 'b1'] });
    }
  }
  for (const y of [...levels, h - 0.02]) {
    box(m, 0.002, w - 0.002, 0.006, d - 0.006, y - 0.034, y, steel, { bevel: 0.003, skip: ['b0'], loose: true });
  }
  const names = ['cartonA', 'cartonB', 'cartonC'] as const;
  levels.forEach((y, k) => {
    const room = (levels[k + 1] ?? h - 0.02) - y - 0.05;
    let x = 0.05;
    for (let i = 0; x < w - 0.2; i++) {
      // here and there a run of tins or oil between the boxes
      if ((i + k * 2) % 4 === 2) {
        const g = GOODS[(['hummus', 'tanak', 'tomato', 'milk'] as const)[k]];
        const n = Math.min(k === 1 ? 2 : 3, Math.floor((w - 0.05 - x) / (g.w + 0.006)));
        const high = Math.max(1, Math.min(3, Math.floor(room / g.h)));
        for (let c = 0; c < n; c++) for (let s = 0; s < high; s++) g.draw(at(m, x + g.w / 2 + c * (g.w + 0.006), d - 0.05, y + s * g.h, (rnd() - 0.5) * 0.1), { top: s === high - 1, left: c === 0, right: c === n - 1 });
        for (let c = 0; c < n; c++) for (let s = 0; s < high; s++) g.flat(at(m, x + g.w / 2 + c * (g.w + 0.006), d - 0.06 - g.d, y + s * g.h), 0x9a9084);
        x += n * (g.w + 0.006) + 0.03;
        continue;
      }
      const cw = 0.34 + rnd() * 0.12;
      if (x + cw > w - 0.03) break;
      const ch = Math.min(room, 0.22 + rnd() * 0.16);
      carton(at(m, x + cw / 2, d / 2 - 0.005 + rnd() * 0.015, y, (rnd() - 0.5) * 0.05), cw, d - 0.07, ch, names[(i + k) % 3], true, [0xffffff, 0xeee2d2, 0xfff2de][(i * 2 + k) % 3]);
      x += cw + 0.015 + rnd() * 0.03;
    }
  });
  solid(0, w, 0, d, 0, h);
};

/** A plastic bottle crate, its middle at (0, 0, 0). `bottles`: how many stand in it (null: another crate on top hides the inside). */
function bottleCrate(m: RoomMesh, w: number, d: number, h: number, colour: number, bottles: number | null, kind: 'orange' | 'lemon' | 'cola' | 'flower', rnd: () => number): void {
  const deep = finish('smooth', tint(colour, 0.6), 0.5);
  const lip = finish('smooth', colour, 0.42);
  // two rings of wall with the printed side round them: the body, and the band above it that stands out a finger's breadth
  for (const [y0, y1, out, v0, v1] of [[0, h * 0.72, -0.01, 0.28, 1], [h * 0.72, h - 0.004, 0, 0, 0.28]] as const) {
    const [x, z] = [w / 2 + out, d / 2 + out];
    for (const [c, u] of [[[-x, z, y0], [2 * x, 0, 0]], [[x, z, y0], [0, -2 * z, 0]], [[x, -z, y0], [-2 * x, 0, 0]], [[-x, -z, y0], [0, 2 * z, 0]]] as [P3, P3][]) print(m, c, u, [0, 0, y1 - y0], { ...show('crateSide', tint(colour, 1.2), 0, v0, 1, v1), roughness: 0.42 });
  }
  m.plane([-w / 2, -d / 2, h * 0.72], [w, 0, 0], [0, d, 0], [0, 0, -1], deep, { layer: 'fit', loose: true }); // (the underside of that band)
  // its rim
  const [x, z, t, top] = [w / 2, d / 2, 0.02, h - 0.004];
  for (const [x0, x1, z0, z1] of [[-x, x, z - t, z], [-x, x, -z, t - z], [-x, t - x, t - z, z - t], [x - t, x, t - z, z - t]]) m.plane([x0, z0, top], [x1 - x0, 0, 0], [0, z1 - z0, 0], Y, lip, { layer: 'fit', loose: true });
  if (bottles === null) return m.plane([t - x, t - z, h - 0.02], [w - 2 * t, 0, 0], [0, d - 2 * t, 0], Y, finish('smooth', tint(colour, 0.22), 0.9), { layer: 'fit', loose: true });
  for (const [o, u, n] of [[[-w / 2 + 0.02, -d / 2 + 0.02, 0.1], [w - 0.04, 0, 0], Z], [[-w / 2 + 0.02, d / 2 - 0.02, 0.1], [w - 0.04, 0, 0], [0, -1, 0]], [[-w / 2 + 0.02, -d / 2 + 0.02, 0.1], [0, d - 0.04, 0], X], [[w / 2 - 0.02, -d / 2 + 0.02, 0.1], [0, d - 0.04, 0], [-1, 0, 0]]] as [P3, P3, P3][]) m.plane(o, u, [0, 0, h - 0.104], n, deep, { layer: 'fit', loose: true });
  m.plane([-w / 2 + 0.02, -d / 2 + 0.02, 0.1], [w - 0.04, 0, 0], [0, d - 0.04, 0], Y, finish('smooth', tint(colour, 0.22), 0.9), { layer: 'fit', loose: true });
  const [cols, rows] = w > d ? [4, 3] : [3, 4];
  for (let i = 0; i < bottles; i++) {
    const [c, r] = [i % cols, Math.floor(i / cols)];
    const q = at(m, ((c + 0.5) / cols - 0.5) * (w - 0.05), ((r + 0.5) / rows - 0.5) * (d - 0.05), h - 0.105, rnd() * 6);
    // only what sticks up: shoulder, neck and cap, off the top of the bottle's own print
    printed(q, [[0.031, 0], [0.0125, 0.055], [0.0125, 0.128]], show(kind, 0xffffff, 0, 0, 1, 0.44), 5, 2 * Math.PI);
    disc(q, 0.0125, 0.128, finish('smooth', { orange: 0xb85c28, lemon: 0x46704a, cola: 0x9a3a30, flower: 0xcfc8b4 }[kind], 0.4), 5, Math.PI / 5);
  }
}

/** Stacks of plastic crates of empties and full ones. */
const bottleCrates: Maker = ({ m, w, d, h, rnd, solid }) => {
  const rows = d > 0.6 ? 2 : 1;
  const [cw, cd] = rows > 1 ? [0.4, 0.31] : [0.33, 0.44];
  const cols = Math.max(1, Math.floor(w / cw + 0.05));
  const ch = 0.262;
  const most = Math.max(1, Math.floor((h - 0.05) / ch));
  const colours = [0xa84434, 0xc09a48, 0x46698f, 0xa04a38, 0x56805a, 0x46698f];
  const kinds = ['cola', 'orange', 'flower', 'lemon'] as const;
  let n = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++, n++) {
      const [x, z] = [((i + 0.5) * w) / cols, ((j + 0.5) * d) / rows];
      const tall = Math.max(1, most - [0, 1, 0, 2, 1, 3][(n * (rows > 1 ? 1 : 5)) % 6] - (j ? 1 : 0));
      for (let k = 0; k < tall; k++) {
        const last = k === tall - 1;
        bottleCrate(at(m, x + (rnd() - 0.5) * 0.012, z + (rnd() - 0.5) * 0.012, k * ch, (rnd() - 0.5) * 0.035), cw - 0.006, cd - 0.006, ch, colours[(n * 2 + (k > 1 ? 1 : 0)) % 6], last ? [12, 4, 0, 7, 9, 3][n % 6] : null, kinds[n % 4], rnd);
      }
      solid(x - cw / 2, x + cw / 2, z - cd / 2, z + cd / 2, 0, tall * ch + 0.02);
    }
  }
};

/** Cartons as the delivery left them: two stacks, a small one open in front. */
const cartons: Maker = ({ m, w, d, h, solid }) => {
  const [a, b] = [w * 0.29, w * 0.76];
  const n = Math.max(2, Math.round(h / 0.33));
  const each = (h - 0.004) / n;
  const names = ['cartonA', 'cartonC', 'cartonB'] as const;
  const left = Array.from({ length: n }, (_, i): Pile[number] => [a + [0, 0.012, -0.008, 0.01][i % 4], 0.235 + [0, 0.008, 0.016][i % 3], 0.53 - 0.02 * (i % 2), 0.41, each, names[i % 3], [0.02, -0.035, 0.05, -0.02][i % 4]]);
  const low = Math.max(1, n - 1);
  const right = Array.from({ length: low }, (_, i): Pile[number] => [b + [0, -0.01][i % 2], 0.27 + 0.02 * (i % 2), 0.4, 0.47 - 0.05 * (i % 2), each * 0.92, names[(i + 1) % 3], [-0.03, 0.06, 0.0][i % 3]]);
  cartonsAt(m, 0, left);
  cartonsAt(m, 0, right);
  // flattened ones leaning on the right stack
  for (let i = 0; i < 3; i++) {
    const [z, tall] = [0.53 + i * 0.012, 0.5 - i * 0.05];
    block(m, [b - 0.2 + i * 0.03, z + 0.075, 0], [0.36, 0, 0], [0, 0.007, 0.001], [0, -0.06, tall], finish('smooth', [0xa8845a, 0x9c7950, 0xae8a60][i], 0.9), ['w0', 'v0']);
  }
  // the open one: its flaps folded back, tins of sardines in it
  const [ow, od, oh] = [0.36, 0.2, 0.17];
  const q = at(m, w * 0.3, d - od / 2 - 0.045, 0, -0.07);
  carton(q, ow, od, oh, 'cartonB', false);
  const board = show('card');
  for (const s of [-1, 1]) {
    print(q, [(-s * ow) / 2, (s * od) / 2, oh], [s * ow, 0, 0], [0, s * 0.035, -0.075], board); // folded down outside
    print(q, [(s * ow) / 2, (s * od) / 2, oh], [-s * ow, 0, 0], [0, s * 0.035, -0.075], board);
    print(q, [(s * ow) / 2, (-s * od) / 2, oh], [0, s * od, 0], [s * 0.05, 0, 0.055], board);
    print(q, [(s * ow) / 2, (s * od) / 2, oh], [0, -s * od, 0], [s * 0.05, 0, 0.055], board);
    print(q, [(s * ow) / 2 - s * 0.004, (-s * od) / 2, oh - 0.05], [0, s * od, 0], [0, 0, 0.05], show('card', 0x9a8c7c));
    print(q, [(s * ow) / 2 - s * 0.004, (s * od) / 2, oh - 0.05], [0, -s * od, 0], [0, 0, 0.05], show('card', 0x9a8c7c));
  }
  for (let i = 0; i < 3; i++) print(q, [-ow / 2 + 0.006 + (i * (ow - 0.012)) / 3, od / 2 - 0.004, oh - 0.045], [(ow - 0.02) / 3, 0, 0], [0, -od + 0.008, 0], show('sardine', 0xd8d0c4));
  solid(a - 0.27, a + 0.27, 0.02, 0.46, 0, h);
  solid(b - 0.21, b + 0.21, 0.02, 0.52, 0, low * each * 0.92);
  solid(b - 0.2, b + 0.22, 0.52, 0.6, 0, 0.42);
  solid(w * 0.3 - 0.21, w * 0.3 + 0.21, d - 0.25, d - 0.01, 0, oh);
};

/** A sack barrow, parked upright. */
const handTruck: Maker = ({ m, w, d, h, solid }) => {
  const BLUE = finish('smooth', 0x3d5f78, 0.45);
  const [xa, xb, r] = [w / 2 - 0.13, w / 2 + 0.13, 0.013];
  const z = d * 0.53;
  // one bent tube: up one side, over as the handle, down the other
  m.tube([[xa, z, 0.02], [xa, z, h - 0.22], [xa, z - 0.03, h - 0.1], [xa + 0.012, z - 0.1, h - 0.03], [xa + 0.05, z - 0.125, h - r], [xb - 0.05, z - 0.125, h - r], [xb - 0.012, z - 0.1, h - 0.03], [xb, z - 0.03, h - 0.1], [xb, z, h - 0.22], [xb, z, 0.02]], r, BLUE, 6, 'fit', false);
  m.tube([[xa + 0.06, z - 0.125, h - r], [xb - 0.06, z - 0.125, h - r]], r + 0.004, RUBBER, 7);
  for (const y of [0.2, 0.46, 0.72]) box(m, xa, xb, z - 0.004, z + 0.01, y - 0.018, y + 0.018, BLUE, { bevel: 0.003, skip: ['a0', 'a1'] });
  // the plate that goes under the load, its corners cut, and the stays to the axle
  m.plate([w / 2, z - 0.01, 0.008], X, Z, [[-0.17, 0], [0.17, 0], [0.17, 0.17], [0.13, 0.225], [-0.13, 0.225], [-0.17, 0.17]].map(([a, b]): P2 => [a, b]), -0.007, GREY, { back: true });
  const axle: P2 = [z - 0.12, 0.125];
  for (const x of [xa, xb]) {
    rod(m, [x, z, 0.36], [x, axle[0], axle[1]], 0.008, BLUE, 5);
    rod(m, [x, z, 0.07], [x, axle[0], axle[1]], 0.008, BLUE, 5);
  }
  rod(m, [xa - 0.04, ...axle], [xb + 0.04, ...axle], 0.008, GREY, 6);
  for (const s of [-1, 1]) {
    const c: P3 = [w / 2 + s * 0.172, ...axle];
    const side: P3 = [s, 0, 0];
    spindle(m, c, side, [[0.074, -0.018], [0.112, -0.02], [0.124, -0.01], [0.124, 0.01], [0.112, 0.02], [0.074, 0.018]], RUBBER, 12);
    spindle(m, c, side, [[0.076, 0.016], [0.03, 0.006], [0.022, 0.022], [0, 0.022]], finish('smooth', 0xb0a48c, 0.5), 10);
    spindle(m, c, times(side, -1), [[0.076, 0.016], [0.02, 0.008]], finish('smooth', 0xb0a48c, 0.5), 8);
  }
  solid(w / 2 - 0.2, w / 2 + 0.2, z - 0.245, z + 0.0, 0, 0.25);
  solid(xa - 0.013, xb + 0.013, z - 0.015, z + 0.015, 0.25, h - 0.15);
  solid(xa, xb, z - 0.14, z + 0.005, h - 0.15, h);
  solid(w / 2 - 0.17, w / 2 + 0.17, z, z + 0.215, 0, 0.012);
};

/** An iron drum with two hoops rolled into it, standing on (0, 0, 0). */
function drum(m: RoomMesh, r: number, h: number, colour: number): void {
  const f = finish('smooth', colour, 0.45);
  m.lathe(0, 0, 0, [[r * 0.98, 0], [r, 0.012], [r, h * 0.33], [r * 1.03, h * 0.35], [r, h * 0.37], [r, h * 0.66], [r * 1.03, h * 0.68], [r, h * 0.7], [r, h], [r * 0.95, h], [r * 0.94, h - 0.012]], f, 12);
  disc(m, r * 0.945, h - 0.012, finish('smooth', tint(colour, 0.9), 0.5), 14);
  spindle(m, [r * 0.55, r * 0.2, h - 0.012], Y, [[0.028, 0], [0.028, 0.012], [0, 0.014]], TINPLATE, 7);
}

/** Heavy racks of square tube and planks in the cellar: drums below, cartons and tins of oil above. */
const stockRacks: Maker = ({ m, w, d, h, rnd, solid }) => {
  const steel = finish('smooth', 0x84503a, 0.65); // red lead paint
  const plank = finish('wood', 0x8a7050, 0.8);
  const bays = Math.max(1, Math.round(w / 1.25));
  const s = 0.045;
  const bay = (w - s) / bays;
  const levels = [0.12, h * 0.46, h * 0.76];
  for (let i = 0; i <= bays; i++) {
    for (const z of [0.004, d - s]) box(m, i * bay, i * bay + s, z, z + s, 0, i % bays ? h - 0.12 : h, steel, { bevel: z > 0.1 ? 0.004 : 0, skip: ['y0'] });
    block(m, [i * bay + 0.012, 0.03, 0.2], [0.02, 0, 0], [0, d - 0.075, h * 0.3], [0, 0, 0.03], steel, ['v0', 'v1']);
  }
  levels.forEach((y, k) => {
    for (const z of [0.012, d - 0.04]) box(m, s / 2, w - s / 2, z, z + 0.028, y - 0.085, y - 0.028, steel, { skip: ['a0', 'a1', 'y1'], loose: true });
    // three planks with a finger's gap between
    for (let j = 0; j < 3; j++) {
      const deep = (d - 0.02) / 3;
      box(m, 0.012, w - 0.012, 0.004 + j * deep, j * deep + deep - 0.008, y - 0.028, y, plank, { bevel: j === 2 ? 0.004 : 0, skip: [...(j === 0 ? ['b0' as const] : []), ...(k ? [] : ['y0' as const])], uv0: [k * 0.4 + j * 0.31, j * 0.13], loose: true });
    }
  });
  const mid = d / 2 - 0.005;
  const names = ['cartonA', 'cartonC', 'cartonB'] as const;
  for (let i = 0; i < bays; i++) {
    const x0 = i * bay + s + 0.02;
    const room = bay - s - 0.04;
    // below: drums of oil, or big cartons
    if (i % 3 !== 1) {
      const r = Math.min(0.195, d / 2 - 0.02, room / 5.6);
      const n = i ? 2 : 3;
      for (let k = 0; k < n; k++) {
        const c = [0x66775f, 0xb29a54, 0x5a6c7c][(i + k) % 3];
        const q = at(m, x0 + r + 0.01 + k * (r * 2 + 0.035), mid + 0.01, levels[0], (rnd() - 0.5) * 0.5);
        drum(q, r, levels[1] - levels[0] - 0.17, c);
        if (c === 0xb29a54) printed(at(q, 0, 0, 0.21), [[r + 0.004, 0], [r + 0.004, 0.14]], show('drum'), 5, 1.35);
      }
      if (n === 2) cartonsAt(m, levels[0], [[x0 + room - 0.17, mid, 0.31, d - 0.08, 0.27, 'cartonB', 0.05], [x0 + room - 0.17, mid + 0.01, 0.3, d - 0.1, 0.16, 'cartonC', -0.06]]);
    } else {
      cartonsAt(m, levels[0], [[x0 + 0.27, mid, 0.5, d - 0.06, 0.3, 'cartonA', 0.02], [x0 + 0.26, mid, 0.46, d - 0.08, 0.2, 'cartonB', -0.04]]);
      cartonsAt(m, levels[0], [[x0 + 0.8, mid, 0.48, d - 0.06, 0.34, 'cartonC', -0.03]]);
    }
    // the middle: square tins of olive oil two high, and cartons
    const g = GOODS.tanak;
    const n = i === 1 ? 5 : 3;
    for (let k = 0; k < n; k++) {
      const up = k === n - 1 ? 1 : 2;
      for (let u = 0; u < up; u++) g.draw(at(m, x0 + 0.085 + k * 0.158, d - 0.055 - rnd() * 0.02, levels[1] + u * (g.h + 0.002), (rnd() - 0.5) * 0.06), { top: u === up - 1, left: k === 0, right: k === n - 1 || u >= (k === n - 2 ? 1 : 2) });
    }
    const left = x0 + n * 0.158 + 0.03;
    cartonsAt(m, levels[1], [[left + (x0 + room - left) / 2, mid, Math.min(0.5, x0 + room - left - 0.02), d - 0.09, [0.36, 0.24, 0.3][i % 3], names[i % 3], 0.03]]);
    // on top: lighter things
    cartonsAt(m, levels[2], [[x0 + 0.24, mid, 0.44, d - 0.08, [0.2, 0.26, 0.17][i % 3], names[(i + 1) % 3], -0.04], ...(i === 0 ? ([[x0 + 0.23, mid, 0.36, d - 0.14, 0.15, 'cartonB', 0.09]] as Pile) : [])]);
    if (i !== 1) cartonsAt(m, levels[2], [[x0 + 0.76, mid, 0.42, d - 0.1, 0.24, names[(i + 2) % 3], 0.06]]);
    else for (const [k, a] of [0.1, -0.2].entries()) GOODS.ghee.draw(at(m, x0 + 0.62 + k * 0.17, d - 0.09, levels[2], a), ALL);
  }
  solid(0, w, 0, d, 0, h);
};

/** Two white chest freezers side by side, lids shut, a carton left on one. */
const freezerChests: Maker = ({ m, w, d, h, solid }) => {
  const each = w / 2;
  for (const i of [0, 1]) {
    const q = at(m, i * each, 0);
    const [x0, x1] = [0.012, each - 0.012];
    const white = finish('smooth', i ? 0xd6d3c6 : 0xdcdbd3, 0.3); // the older one has yellowed
    const lid = h - 0.085;
    box(q, x0 + 0.03, x1 - 0.03, 0.05, d - 0.07, 0, 0.06, RUBBER, { skip: ['y0', 'y1', 'b0'] });
    box(q, x0, x1, 0.02, d - 0.025, 0.05, lid - 0.012, white, { bevel: 0.024, skip: ['b0', 'y0', 'y1'] });
    box(q, x0 + 0.014, x1 - 0.014, 0.03, d - 0.04, lid - 0.014, lid, RUBBER, { skip: ['b0', 'y0', 'y1'] }); // the seal
    box(q, x0 - 0.004, x1 + 0.004, 0.012, d - 0.012, lid, h, white, { bevel: 0.016, skip: ['b0'] });
    const c = (x0 + x1) / 2;
    // a recessed grip under the lid's edge with its lock, a maker's badge, two hinges behind
    box(q, c - 0.11, c + 0.11, d - 0.014, d + 0.008, lid + 0.012, lid + 0.034, GREY, { bevel: 0.005, skip: ['b0'] });
    spindle(q, [c + 0.16, d - 0.012, lid + 0.036], Z, [[0.012, 0], [0.011, 0.006], [0, 0.006]], TINPLATE, 8);
    box(q, x0 + 0.086, x0 + 0.224, d - 0.025, d - 0.02, lid - 0.103, lid - 0.067, TINPLATE, { bevel: 0.002, skip: ['b0'] });
    print(q, [x0 + 0.09, d - 0.017, lid - 0.1], [0.13, 0, 0], [0, 0, 0.03], show('maker', i ? 0x9ab4e8 : 0xf08c80));
    for (const x of [x0 + 0.2, x1 - 0.26]) box(q, x, x + 0.06, 0, 0.03, lid - 0.05, h - 0.02, GREY, { skip: ['b0'] });
    // the motor's grille and its two lamps
    const g = x1 - 0.32;
    box(q, g, g + 0.24, d - 0.025, d - 0.022, 0.1, 0.24, finish('smooth', 0x35332f, 0.8), { skip: ['b0'] });
    for (let k = 0; k < 6; k++) box(q, g, g + 0.24, d - 0.022, d - 0.016, 0.106 + k * 0.022, 0.118 + k * 0.022, white, { skip: ['b0', 'a0', 'a1'] });
    for (const [k, l] of [0x9c3226, 0x3f7a4c].entries()) spindle(q, [g + 0.03 + k * 0.035, d - 0.025, 0.268], Z, [[0.009, 0], [0.008, 0.005], [0, 0.006]], finish('smooth', l, 0.3), 6);
  }
  // the ledger of what is in them hangs from a string; an old towel lies folded on the right one
  const t = at(m, each * 1.5 + 0.2, d * 0.45, h + 0.001, 0.2);
  box(t, -0.16, 0.16, -0.11, 0.11, 0, 0.007, finish('cloth', 0xb9b09a), { bevel: 0.003, skip: ['y0'] });
  box(t, -0.158, 0.155, -0.108, 0.106, 0.007, 0.016, finish('cloth', 0xaab0a8), { bevel: 0.003, skip: ['y0'] });
  solid(0, w, 0, d, 0, h);
};

/** Two columns of wooden apple crates side by side against a wall, one of them a crate higher; the top ones hold the last of the apples. */
const crateStack: Maker = ({ m, w, d, h, rnd, solid }) => {
  const layers = Math.max(2, Math.round(h / 0.28));
  const step = (h - 0.004) / layers;
  const ch = step - 0.008;
  const [cw, cd] = [w / 2 - 0.018, d - 0.02];
  for (const [i, apples] of (['red', 'green'] as const).entries()) {
    const count = layers - i;
    for (let k = 0; k < count; k++) {
      const top = k === count - 1;
      const q = at(m, (w * (i + 0.5)) / 2 + (rnd() - 0.5) * 0.012, d / 2 + (rnd() - 0.5) * 0.016, k * step, (rnd() - 0.5) * 0.03);
      crate(q, [-cw / 2, -cd / 2, 0], Z, Y, [cw, cd, ch], CRATE, top ? 1 : 0, top ? CROPS[apples].dark : 0x3a2c1e, (k + i) % 2 ? undefined : 'stencilA');
      if (top) heap(q, rnd, CROPS[apples], [-cw / 2 + 0.017, -cd / 2 + 0.011, ch - 0.06], Z, Y, cw - 0.034, cd - 0.022, 0.02, 4);
      // (those below are shut with boards)
      else q.plane([-cw / 2 + 0.012, -cd / 2 + 0.009, ch - 0.003], [cw - 0.024, 0, 0], [0, cd - 0.018, 0], Y, finish('wood', 0xa58a62, 0.8), { layer: 'fit', loose: true });
    }
    solid((w * i) / 2, (w * (i + 1)) / 2, 0, d, 0, count * step);
  }
};

/** An open sack, its mouth rolled down, full of grain: middle at (0, 0, 0). */
function sack(m: RoomMesh, r: number, h: number, grain: Name, colour: number, phase: number): void {
  const n = 14;
  // [part of its radius, part of its height, how far down the print]: the side, then the roll, then the inside
  const rows: P3[] = [[0.84, 0, 1], [1.01, 0.1, 0.9], [1.05, 0.36, 0.6], [0.92, 0.76, 0.12], [1.02, 0.82, 0.06], [1.05, 0.9, 0.03], [0.98, 0.985, 0.06], [0.88, 0.97, 0.03], [0.85, 0.89, 0.02]];
  const wave = (i: number, k: number): number => 1 + 0.045 * Math.sin((4 * Math.PI * i) / n + phase) + 0.03 * Math.sin((6 * Math.PI * i) / n + phase * 2 + k * 0.5) + (k > 2 ? 0.024 * Math.sin(i * 2.7 + k * 0.6 + phase) : 0);
  const pt = (i: number, k: number): P3 => {
    const a = (2 * Math.PI * (i % n)) / n;
    const q = rows[k][0] * r * wave(i % n, k);
    return [Math.sin(a) * q, Math.cos(a) * q, rows[k][1] * h + (k > 3 ? 0.008 * Math.sin(2 * a + phase) : 0)];
  };
  const normal = (i: number, k: number): P3 => {
    const along = mix(pt(i + 1, k), pt(i + n - 1, k), -1, Y, 0, Y, 0);
    const rise = mix(pt(i, Math.min(rows.length - 1, k + 1)), pt(i, Math.max(0, k - 1)), -1, Y, 0, Y, 0);
    return unit(cross(rise, along));
  };
  const [u0, v0, u1, v1] = show('sack').at;
  const f = finish('goods', colour, 0.95);
  // (the print goes round twice: its stamp to the front and to the back)
  const u = (i: number): number => {
    const t = ((i / n) * 2 + 0.5) % 1;
    return u0 + (u1 - u0) * t;
  };
  for (let k = 0; k + 1 < rows.length; k++) {
    for (let i = 0; i < n; i++) {
      const c = [[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]] as const;
      const ns = c.map(([a, b]) => normal(a, b));
      const end = u(i + 1) < u(i) ? u1 : u(i + 1);
      m.face(c.map(([a, b]) => pt(a, b)), mix(ns[0], ns[2], 1, Y, 0, Y, 0), f, c.map(([a, b]) => [a === i ? u(i) : end, v0 + (v1 - v0) * rows[b][2]]), 'fit', null, [], ns);
    }
  }
  // the grain: a low hill
  const [g0, h0, g1, h1] = show(grain).at;
  const uv = (p: P3): [number, number] => [g0 + (g1 - g0) * (0.5 + p[0] / r / 2.1), h0 + (h1 - h0) * (0.5 + p[1] / r / 2.1)];
  const look = finish('goods', 0xffffff, 0.9);
  const inner = (i: number): P3 => mix([0, 0, h * 0.94], pt(i, rows.length - 1), 0.5, Y, -h * 0.445, Y, 0);
  for (let i = 0; i < n; i++) {
    const [a, b] = [pt(i, rows.length - 1), pt(i + 1, rows.length - 1)];
    const [c, e] = [inner(i + 1), inner(i)];
    const low = (p: P3): P3 => unit([p[0] * 0.8, p[1] * 0.8, r]);
    m.face([a, b, c, e], Y, look, [a, b, c, e].map(uv), 'fit', null, [], [low(a), low(b), low(c), low(e)]);
    const top: P3 = [0, 0, h * 0.975];
    m.face([e, c, top], Y, look, [e, c, top].map(uv), 'fit', null, [], [low(e), low(c), Y]);
  }
}

/** A tin scoop stuck in the grain: its mouth at (0, 0, 0), handle along `a`. */
function scoop(m: RoomMesh, a: P3): void {
  const way = unit(a);
  const side = unit(cross(way, Y));
  const up = cross(side, way);
  const arc = (i: number, k: number): P3 => mix([0, 0, 0], side, Math.cos((Math.PI * i) / 5) * 0.042, up, -Math.sin((Math.PI * i) / 5) * 0.042, way, k);
  for (let i = 0; i < 5; i++) {
    const c = [arc(i, -0.05), arc(i + 1, -0.05), arc(i + 1, 0.06), arc(i, 0.06)];
    const mid = mix([0, 0, 0], side, Math.cos((Math.PI * (i + 0.5)) / 5), up, -Math.sin((Math.PI * (i + 0.5)) / 5), Y, 0);
    for (const s of [1, -1]) m.face(c, times(mid, s), TINPLATE, [[0, 0], [0.03, 0], [0.03, 0.1], [0, 0.1]], 'fit');
  }
  m.face([0, 1, 2, 3, 4, 5].map((i) => arc(i, 0.06)), way, TINPLATE, [0, 1, 2, 3, 4, 5].map((i) => [i * 0.01, 0]), 'fit');
  spindle(m, mix([0, 0, 0], way, 0.06, up, -0.014, Y, 0), way, [[0.007, 0], [0.009, 0.05], [0.011, 0.1], [0, 0.108]], finish('wood', 0x96693c), 6);
}

/** Open sacks of rice, lentils and bulgur with their scoops. */
const grainSacks: Maker = ({ m, w, d, h, solid }) => {
  const r = Math.min(w / 5.7, d / 3.2);
  const list = [
    { x: r + 0.015, z: d * 0.4, h: h * 0.88, k: 'rices', c: 0xfff6e8, a: [0.6, 0.5, 0.5] },
    { x: w / 2, z: d - r - 0.02, h: h * 0.76, k: 'lentils', c: 0xeadfd0, a: [-0.5, 0.2, 0.8] },
    { x: w - r - 0.015, z: d * 0.42, h: h * 0.84, k: 'bulgur', c: 0xffeed8, a: [-0.45, 0.6, 0.55] },
  ] as const;
  list.forEach(({ x, z, h: tall, k, c, a }, i) => {
    sack(at(m, x, z), r * 0.93, tall, k, c, i * 1.9 + 0.4);
    if (i !== 1) scoop(at(m, x + 0.03, z + 0.02, tall * 0.955 + 0.012), a);
    print(m, [x + (i - 1) * -0.05 - 0.036, z + r * 1.035, tall * 0.8], [0.072, 0, 0], [0, -0.006, 0.044], show((['price1', 'price0', 'price2'] as const)[i]));
    solid(x - r * 0.93, x + r * 0.93, z - r * 0.93, z + r * 0.93, 0, tall * 0.95);
  });
};

/** A fluorescent tube on its batten, hung under the ceiling. (The room gives it its light: see roomJoinery.) */
const stripLight: Maker = ({ m, w, d, h, solid }) => {
  const c = d / 2;
  const [y0, r] = [h * 0.55, 0.018];
  // the batten narrows downwards, as folded sheet does
  m.plate([0.012, c, 0], Z, Y, [[-0.036, h], [0.036, h], [0.036, y0 + 0.02], [0.022, y0], [-0.022, y0], [-0.036, y0 + 0.02]], w - 0.024, ENAMEL);
  for (const x of [0.004, w - 0.032]) {
    box(m, x, x + 0.028, c - 0.017, c + 0.017, 0.004, y0 + 0.012, ENAMEL, { bevel: 0.005, skip: ['y1'] });
  }
  for (const x of [0.032, w - 0.062]) spindle(m, [x, c, r + 0.004], X, [[r + 0.001, 0], [r + 0.001, 0.03]], TINPLATE, 8);
  m.tube([[0.062, c, r + 0.004], [w - 0.062, c, r + 0.004]], r, finish('glow', 0xa7aaa2), 10, 'fit', false);
  spindle(m, [w * 0.24, c, y0 + 0.004], [0, 0, -1], [[0.01, 0], [0.01, 0.016], [0, 0.016]], finish('smooth', 0xc9c4b4, 0.5), 7); // its starter
  solid(0, w, c - 0.036, c + 0.036, 0, h);
};

export const PIECES: Record<string, Maker> = {
  wallShelves,
  lowRow,
  fruitSteps,
  vegCrates,
  counter,
  till,
  scales,
  iceChest,
  drinksFridge,
  breadRack,
  storeShelves,
  bottleCrates,
  cartons,
  handTruck,
  stockRacks,
  freezerChests,
  crateStack,
  grainSacks,
  stripLight,
};
