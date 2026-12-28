import { type Finish, type P2, type P3, type RoomMesh, finish } from '../rooms';
import { CROPS, heap, print } from './grocer';
import { type Print, stuffed, wrap } from './parts';
import type { Maker, Piece } from './piece';

/**
 * What stands in the cellars, the bakery and the unfinished flat (see
 * piece.ts for the coordinates: [x, z, y], z towards you).
 */

/** Where each print lies on the "works" page, in points: left, top, width, height (the same table as tools/houses/prints/works.py). */
const PLACES = {
  clay: [3, 3, 160, 160],
  wheat: [169, 3, 160, 128],
  lentils: [335, 3, 160, 128],
  crateA: [169, 137, 160, 26],
  crateB: [335, 137, 160, 26],
  brick: [3, 169, 128, 128],
  sooty: [137, 169, 128, 64],
  cement: [137, 239, 96, 58],
  copper: [239, 239, 22, 58],
  flour: [271, 169, 128, 82],
  flourEnd: [271, 257, 128, 24],
  oilA: [405, 169, 68, 98],
  oilSideA: [479, 169, 30, 98],
  oilB: [405, 273, 68, 98],
  oilSideB: [479, 273, 30, 98],
  bread: [3, 303, 60, 60],
  zaatar: [69, 303, 60, 60],
  cheese: [135, 303, 60, 60],
  meat: [201, 303, 60, 60],
  sand: [267, 287, 92, 92],
  bark: [365, 287, 34, 84],
  makdous: [3, 369, 38, 36],
  olives: [47, 369, 38, 36],
  tomato: [91, 369, 38, 36],
  honey: [135, 369, 38, 36],
  turnip: [179, 369, 38, 36],
  apricot: [223, 369, 38, 36],
  label0: [3, 411, 60, 34],
  label1: [69, 411, 60, 34],
  label2: [135, 411, 60, 34],
  label3: [201, 411, 60, 34],
  label4: [3, 451, 60, 34],
  label5: [69, 451, 60, 34],
  label6: [135, 451, 60, 34],
  label7: [201, 451, 60, 34],
  splash: [3, 491, 258, 18],
  wicker: [267, 385, 60, 60],
  concrete: [333, 385, 60, 60],
  round: [399, 385, 40, 40],
  split: [445, 385, 40, 40],
  dial: [267, 451, 38, 38],
  scale: [311, 451, 38, 38],
  dialHot: [355, 451, 38, 38],
  gauge: [491, 385, 18, 42],
  plate: [399, 431, 68, 30],
  press: [473, 431, 36, 30],
  carton: [399, 467, 74, 42],
  mazout: [479, 467, 30, 42],
} as const;
type Place = keyof typeof PLACES;
type UV = [number, number];

/** A point of a print: `s` across, `t` down, 0 to 1. */
const spot = (n: Place, s: number, t: number): UV => {
  const [x, y, w, h] = PLACES[n];
  return [(x + Math.min(1, Math.max(0, s)) * w) / 512, (y + Math.min(1, Math.max(0, t)) * h) / 512];
};
/** A print, or the part of it from (s0, t0) to (s1, t1). */
const shows = (n: Place, colour = 0xffffff, roughness?: number, [s0, t0, s1, t1]: readonly [number, number, number, number] = [0, 0, 1, 1]): Print => ({ page: 'works', at: [...spot(n, s0, t0), ...spot(n, s1, t1)], colour, roughness });
const page = (colour = 0xffffff, roughness?: number): Finish => finish('works', colour, roughness);
/** 0 to 1 and back again: a print goes round something without a seam. */
const fold = (v: number): number => 1 - Math.abs((((v % 2) + 2) % 2) - 1);
/** One colour seen through another. */
const mixed = (a: number, b: number): number => [16, 8, 0].reduce((s, k) => s | (Math.round((((a >> k) & 255) * ((b >> k) & 255)) / 255) << k), 0);

const sub = (p: P3, q: P3): P3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const add = (p: P3, q: P3, k = 1): P3 => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const cross = (p: P3, q: P3): P3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const dot = (p: P3, q: P3): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const unit = (p: P3): P3 => {
  const l = Math.hypot(...p) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};
const mean = (l: readonly P3[]): P3 => [0, 1, 2].map((k) => l.reduce((s, p) => s + p[k], 0) / l.length) as unknown as P3;

/** `n` points round (x, z) at height `y`: from the back by the left, the front and the right. `square`: 1 round, 0.4 nearly a box. */
const ring = (x: number, z: number, y: number, rx: number, rz: number, n: number, square = 1): P3[] => {
  const q = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : Math.sign(v) * Math.abs(v) ** square);
  return Array.from({ length: n }, (_, i) => [x - rx * q(Math.sin((2 * Math.PI * i) / n)), z - rz * q(Math.cos((2 * Math.PI * i) / n)), y]);
};

/**
 * A skin over rings of points (see `ring`), from the bottom up; over a rim
 * and down again draws the inside. Bends are smooth, sharp turns stay sharp.
 * `uv(i, j)`: column i of n + 1, row j.
 */
function skin(m: RoomMesh, rows: readonly (readonly P3[])[], f: Finish, uv: (i: number, j: number) => UV, skip?: (i: number, j: number) => boolean): void {
  const n = rows[0].length;
  const round = (j: number, i: number): P3 => sub(rows[j][(i + 1) % n], rows[j][(i + n - 1) % n]);
  // which way the band between rows j and j + 1 faces at column i
  const way = rows.slice(1).map((_, j) =>
    rows[0].map((_c, i) => {
      const [a, b] = [round(j, i), round(j + 1, i)];
      // (the wider of the two; as wide as each other, always the first)
      return unit(cross(sub(rows[j + 1][i], rows[j][i]), Math.hypot(...a) > Math.hypot(...b) - 1e-6 ? a : b));
    }),
  );
  const normal = (j: number, i: number, other: number): P3 => {
    const own = way[j][i];
    if (other < 0 || other >= way.length || dot(own, way[other][i]) < 0.55) return own;
    return unit(add(own, way[other][i]));
  };
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i < n; i++) {
      if (skip?.(i, j)) continue;
      const k = (i + 1) % n;
      const c: [P3, P3, UV][] = [
        [rows[j][i], normal(j, i, j - 1), uv(i, j)],
        [rows[j][k], normal(j, k, j - 1), uv(i + 1, j)],
        [rows[j + 1][k], normal(j, k, j + 1), uv(i + 1, j + 1)],
        [rows[j + 1][i], normal(j, i, j + 1), uv(i, j + 1)],
      ];
      // (where a ring closes to a point, two corners fall together)
      const own = c.filter(([p], q) => Math.hypot(...sub(p, c[(q + 1) % 4][0])) > 1e-6);
      m.face(own.map((q) => q[0]), unit(mean(own.map((q) => q[1]))), f, own.map((q) => q[2]), 'fit', null, [], own.map((q) => q[1]));
    }
  }
}

/**
 * Something turned (`profile`: [radius, height] from the bottom up) with a
 * print round it, `times` to and fro (`n` shares out evenly among them, so that it turns back at an edge). `part`: how far down the print its top
 * edge and its bottom edge lie. `start`: 1 begins with its other side.
 */
function turned(m: RoomMesh, x: number, z: number, profile: readonly P2[], n: number, place: Place, look: Finish, times: number, part: P2 = [0, 1], start = 0): void {
  const run = [0];
  profile.slice(1).forEach((p, j) => run.push(run[j] + Math.hypot(p[0] - profile[j][0], p[1] - profile[j][1])));
  const all = run[run.length - 1];
  skin(m, profile.map(([r, h]) => ring(x, z, h, r, r, n)), look, (i, j) => spot(place, fold((i / n) * times + start), part[1] - ((part[1] - part[0]) * run[j]) / all));
}

/** A round thing's flat top: a print fills it, or the grain of a board runs across it. */
function disc(m: RoomMesh, x: number, z: number, y: number, r: number, n: number, f: Finish, place?: Place, turn = 0): void {
  const c = ring(0, 0, 0, 1, 1, n);
  const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
  m.face(c.map((p) => [x + p[0] * r, z + p[1] * r, y]), [0, 0, 1], f, c.map(([a, b]): UV => {
    const [s, t] = [a * cs - b * sn, a * sn + b * cs];
    return place ? spot(place, 0.5 + s * 0.49, 0.5 + t * 0.49) : [s * r + x, t * r + z];
  }));
}

/** The top of something round, `r` wide and `h` high above its widest place at `y`, smooth however few its sides. `rows`: how far up each ring lies, in radians. */
function dome(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, n: number, f: Finish, rows: readonly number[], skip?: (i: number, j: number) => boolean): void {
  const at = rows.map((a) => ring(x, z, y + h * Math.sin(a), r * Math.cos(a), r * Math.cos(a), n));
  const out = (j: number, i: number): P3 => {
    const [p, a] = [at[j][i], rows[j]];
    return unit([(p[0] - x) / r, (p[1] - z) / r, (Math.sin(a) * r) / h]);
  };
  rows.forEach((_, j) => {
    for (let i = 0; i < n; i++) {
      if (skip?.(i, j)) continue;
      const k = (i + 1) % n;
      const last = j === rows.length - 1;
      const pts = last ? [at[j][i], at[j][k], [x, z, y + h] as P3] : [at[j][i], at[j][k], at[j + 1][k], at[j + 1][i]];
      const ns = last ? [out(j, i), out(j, k), [0, 0, 1] as P3] : [out(j, i), out(j, k), out(j + 1, k), out(j + 1, i)];
      m.face(pts, unit(mean(ns)), f, pts.map((p): UV => [p[0], p[1] + p[2]]), 'fit', null, [], ns);
    }
  });
}

/** A round board (a lid) with its edge. */
function roundBoard(m: RoomMesh, x: number, z: number, y: number, r: number, thick: number, n: number, f: Finish, turn = 0): void {
  m.lathe(x, z, y, [[r, 0], [r, thick - 0.004], [r - 0.004, thick]], f, n);
  // (the lathe counts its corners from another side: the same polygon needs the same start)
  const c = Array.from({ length: n }, (_, i): P2 => [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)]);
  const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
  m.face(c.map(([a, b]) => [x + a * (r - 0.004), z + b * (r - 0.004), y + thick]), [0, 0, 1], f, c.map(([a, b]): UV => [(a * cs + b * sn) * r + x, (b * cs - a * sn) * r + z]));
}

/** A straight board from `p` to `q`, `wide` along `across` and `thick` the other way, its grain lengthwise. */
function beam(m: RoomMesh, p: P3, q: P3, across: P3, wide: number, thick: number, f: Finish, opt: { ends?: 'both' | 'none' | 'far'; place?: Place; part?: P2 } = {}): void {
  const l = unit(sub(q, p));
  const len = Math.hypot(...sub(q, p));
  const b = unit(cross(l, across));
  const a = cross(b, l);
  const at = (o: P3, i: number, j: number): P3 => add(add(o, a, (i * wide) / 2), b, (j * thick) / 2);
  // (each board from another place on the picture)
  const off: P2 = [p[0] * 1.3 + p[2] * 0.7, p[1] * 0.37 + p[0] * 0.23];
  const round: P2[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  let run = 0;
  round.forEach(([i, j], k) => {
    const [i1, j1] = round[(k + 1) % 4];
    const side = i === i1 ? thick : wide;
    const [s0, s1] = opt.part ?? [0, 1];
    const uv: UV[] = opt.place ? [spot(opt.place, s0, 0), spot(opt.place, s0, 1), spot(opt.place, s1, 1), spot(opt.place, s1, 0)] : [[off[0], off[1] + run], [off[0], off[1] + run + side], [off[0] + len, off[1] + run + side], [off[0] + len, off[1] + run]];
    m.face([at(p, i, j), at(p, i1, j1), at(q, i1, j1), at(q, i, j)], add(add([0, 0, 0], a, (i + i1) / 2), b, (j + j1) / 2), f, uv, 'fit');
    run += side;
  });
  const ends = opt.ends ?? 'both';
  for (const [o, way] of [[p, -1], [q, 1]] as const) {
    if (ends === 'none' || (ends === 'far' && way < 0)) continue;
    m.face(round.map(([i, j]) => at(o, i, j)), add([0, 0, 0], l, way), f, round.map(([i, j]): UV => (opt.place ? spot(opt.place, 0.5 + i * 0.02, 0.5 + j * 0.3) : [off[0] + i * 0.01, off[1] + (j * thick) / 2])), 'fit');
  }
}

/** What is left of a convex shape where `inside` is above 0 (a straight-line measure). */
function clip(poly: readonly P2[], inside: (p: P2) => number): P2[] {
  const out: P2[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const [a, b] = [inside(p), inside(q)];
    if (a >= 0) out.push(p);
    if (a * b < 0) out.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]);
  });
  return out;
}
/** What is left of a convex shape inside a rectangle. */
const within = (poly: readonly P2[], x0: number, x1: number, y0: number, y1: number): P2[] => clip(clip(clip(clip(poly, (p) => p[0] - x0), (p) => x1 - p[0]), (p) => p[1] - y0), (p) => y1 - p[1]);

/**
 * A print laid like wallpaper over convex shapes in the plane of `u` and `v`
 * from `o` (metres), each copy `size` big, one of them with its bottom left
 * corner at `from`. One chart (`big`: its size) lights all of it.
 */
function papered(m: RoomMesh, o: P3, u: P3, v: P3, out: P3, shapes: readonly (readonly P2[])[], place: Place, size: P2, from: P2, colour = 0xffffff, big?: P2): void {
  const chart = big ? m.chart(...big) : null;
  for (const shape of shapes) {
    const [xs, ys] = [shape.map((p) => p[0]), shape.map((p) => p[1])];
    const cell = (t: number, k: 0 | 1): number => Math.floor((t - from[k]) / size[k] + 1e-6);
    for (let i = cell(Math.min(...xs), 0); from[0] + i * size[0] < Math.max(...xs) - 1e-6; i++) {
      for (let j = cell(Math.min(...ys), 1); from[1] + j * size[1] < Math.max(...ys) - 1e-6; j++) {
        const [x0, y0] = [from[0] + i * size[0], from[1] + j * size[1]];
        const piece = within(shape, x0, x0 + size[0], y0, y0 + size[1]);
        if (piece.length < 3) continue;
        m.face(piece.map(([s, t]) => add(add(o, u, s), v, t)), out, page(colour), piece.map(([s, t]) => spot(place, (s - x0) / size[0], 1 - (t - y0) / size[1])), 'fit', chart, chart === null ? [] : piece.map(([s, t]): UV => [s, t]));
      }
    }
  }
}
/** The brick print is three bricks across and eight courses up. */
const BRICKS: P2 = [0.66, 0.64];
const oblong = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** A ring of round bar lying flat: `r` thick (radius). */
const hoop = (m: RoomMesh, x: number, z: number, y: number, big: number, r: number, f: Finish, n: number, sides = 5): void => {
  m.lathe(x, z, y, Array.from({ length: sides + 1 }, (_, k): P2 => [big + r * Math.cos((2 * Math.PI * k) / sides - 1.2), r * Math.sin((2 * Math.PI * k) / sides - 1.2)]), f, n);
};

/** Points along a quarter bend round the corner `c`, coming along `from` and leaving along `to`, `r` before and after it. */
const bend = (c: P3, from: P3, to: P3, r: number, n: number): P3[] =>
  Array.from({ length: n + 1 }, (_, k) => {
    const a = (Math.PI / 2) * (k / n);
    return add(add(c, from, -r + r * Math.sin(a)), to, r - r * Math.cos(a));
  });

/** A pipe through `path`, each corner in it a bend. */
function pipe(m: RoomMesh, path: readonly P3[], r: number, f: Finish, sides = 8, radius = r * 2.2, steps = 2): void {
  const all: P3[] = [path[0]];
  for (let i = 1; i + 1 < path.length; i++) all.push(...bend(path[i], unit(sub(path[i], path[i - 1])), unit(sub(path[i + 1], path[i])), radius, steps));
  all.push(path[path.length - 1]);
  m.tube(all, r, f, sides, 'fit', false);
}

const PINE = finish('wood', 0xa89171, 0.75);
const OLD = finish('wood', 0x7c6854, 0.85);
const BEECH = finish('wood', 0xc1a885, 0.6);
const HANDLE = finish('wood', 0x977655, 0.5);
const DARK = finish('smooth', 0x231f1b, 0.9);
const IRON = finish('iron', 0x3a3835, 0.6);
const RUST = finish('smooth', 0x5b4436, 0.85);
const STEEL = finish('steel', 0xa9aaa6, 0.38);
const BLADE = finish('steel', 0xa3a39d, 0.36);
const COPPER = finish('brass', 0x966a56, 0.26);
const SEAM = finish('brass', 0x74503f, 0.35);
const BRASS = finish('brass', 0xb4935a, 0.34);
const TWINE = finish('cloth', 0xb09a70);
const LINEN = finish('cloth', 0xdcd2ba);
const DOUGH = finish('paint', 0xe8dcc0, 0.85);

// ---------------------------------------------------------------- the larder

/** Outlines of storage jars: [part of the radius, part of the height]. */
const KHABIA: P2[] = [[0.5, 0], [0.66, 0.08], [0.87, 0.25], [1, 0.46], [0.98, 0.6], [0.82, 0.75], [0.57, 0.85], [0.5, 0.895], [0.54, 0.94], [0.65, 0.965], [0.65, 1]];
const SLIM: P2[] = [[0.42, 0], [0.55, 0.05], [0.8, 0.2], [0.98, 0.42], [1, 0.55], [0.85, 0.7], [0.5, 0.8], [0.4, 0.86], [0.42, 0.94], [0.56, 0.975], [0.56, 1]];
const SQUAT: P2[] = [[0.62, 0], [0.8, 0.1], [1, 0.38], [0.98, 0.58], [0.8, 0.78], [0.62, 0.88], [0.62, 0.93], [0.72, 0.96], [0.72, 1]];

/** A clay jar with a glazed neck. `ears`: loops at its shoulders, turned this far from left and right. Returns its mouth's radius. */
function clayJar(m: RoomMesh, x: number, z: number, r: number, h: number, shape: readonly P2[], colour: number, opt: { n?: number; ears?: number; part?: P2 } = {}): number {
  const n = opt.n ?? 16;
  // (a small one gets by with fewer rings)
  const rings = n < 14 ? shape.filter((_, i) => i !== 1 && i !== shape.length - 4) : shape;
  turned(m, x, z, rings.map(([a, b]): P2 => [a * r, b * h]), n, 'clay', page(colour, 0.6), 4, opt.part);
  const mouth = shape[shape.length - 1][0] * r;
  skin(m, [ring(x, z, h, mouth, mouth, n), ring(x, z, h, mouth - 0.022, mouth - 0.022, n), ring(x, z, h - 0.05, mouth - 0.03, mouth - 0.03, n)], page(colour, 0.5), (i, j) => spot('clay', fold((i / n) * 4), 0.02 + j * 0.02));
  if (opt.ears !== undefined) {
    // from the shoulder up to the neck
    const [low, top] = [shape[shape.length - 6], shape[shape.length - 4]];
    for (const s of [-1, 1]) {
      const [c, q] = [Math.cos(opt.ears), Math.sin(opt.ears)];
      const at = (a: number, y: number): P3 => [x + s * c * a, z + s * q * a, y];
      const [r0, r1, y0, y1] = [low[0] * r, top[0] * r, low[1] * h, top[1] * h];
      m.tube([at(r0 - 0.012, y0), at(r0 + 0.018, y0 + (y1 - y0) * 0.28), at(r0 + 0.018, y0 + (y1 - y0) * 0.62), at(r0 - 0.008, y0 + (y1 - y0) * 0.92), at((r0 + r1) / 2, y1 + 0.004), at(r1 - 0.01, y1 - 0.004)], 0.0145, finish('smooth', mixed(colour, opt.part?.[0] ? 0x9c7a66 : 0x6f5a48), 0.55), n < 14 ? 5 : 6, 'fit', false);
    }
  }
  return mouth;
}

/** A wooden lid: a round of boards with a batten across it. */
function woodLid(m: RoomMesh, x: number, z: number, y: number, r: number, turn: number, f = OLD): void {
  roundBoard(m, x, z, y, r, 0.022, 14, f, turn);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const t = y + 0.022 + 0.011;
  beam(m, [x - s * r * 0.8, z + c * r * 0.8, t], [x + s * r * 0.8, z - c * r * 0.8, t], [c, s, 0], 0.045, 0.022, f);
}

/** A cloth over a jar's mouth, tied under the lip with twine. */
function clothLid(m: RoomMesh, x: number, z: number, y: number, r: number, f: Finish, n = 16): void {
  const skirt = (a: number, wave: number, dy: number): P3[] => ring(x, z, y + dy, a, a, n).map((p, i): P3 => add(p, [(p[0] - x) * wave * (i % 2 ? 1 : -1), (p[1] - z) * wave * (i % 2 ? 1 : -1), (i % 4 === 0 ? -1 : 1) * wave * 0.08]));
  const rows = [skirt(r + 0.03, 0.09, -0.115), skirt(r + 0.004, 0.02, -0.055), ring(x, z, y + 0.002, r + 0.005, r + 0.005, n), ring(x, z, y + 0.016, r * 0.6, r * 0.6, n), ring(x, z, y + 0.012, 0, 0, n)];
  const run = [0, 0.065, 0.12, 0.12 + r * 0.4, 0.12 + r];
  skin(m, rows, f, (i, j) => [(i / n) * 2 * Math.PI * r, run[j]]);
  hoop(m, x, z, y - 0.05, r + 0.013, 0.006, TWINE, n, 3);
}

/** What you hit of a jar: a post up its middle and a wider one round its belly. */
function solidJar({ solid }: Piece, x: number, z: number, r: number, top: number, low: number, high: number): void {
  solid(x - r * 0.68, x + r * 0.68, z - r * 0.68, z + r * 0.68, 0, top);
  solid(x - r * 0.93, x + r * 0.93, z - r * 0.93, z + r * 0.93, low, high);
}

const bigJars: Maker = (p) => {
  const { m, w, d, h } = p;
  const s = w / 2.8;
  const [a, b, c, e] = [0.34, 1.03, 1.74, 2.44].map((v) => v * s);
  const z = d / 2 - 0.005;
  const k = Math.min(s, d / 0.65);
  // (their lids come out of the height they are given)
  const big = clayJar(m, a, z, 0.31 * k, h - 0.05, KHABIA, 0xffffff, { ears: 0.25 });
  woodLid(m, a + 0.006, z, h - 0.048, big + 0.02, 0.5);
  const low = clayJar(m, b, z - 0.02, 0.29 * k, h * 0.84, KHABIA, 0xf4ead8, { part: [0.36, 1] });
  clothLid(m, b, z - 0.02, h * 0.84 + 0.003, low, finish('cloth', 0xc9bfa6));
  const fat = clayJar(m, c, z, 0.32 * k, h * 0.9, SQUAT, 0xe6d6c4, { ears: -0.2, part: [0.03, 1] });
  // a plate held down by a clean river stone keeps the turnips under
  const china = finish('smooth', 0xd9d5c4, 0.22);
  m.lathe(c, z, h * 0.9 + 0.002, [[fat * 0.6, 0], [fat + 0.01, 0.018], [fat + 0.012, 0.024], [fat * 0.62, 0.012], [0, 0.012]], china, 14);
  stuffed(m, c - 0.085, c + 0.075, z - 0.06, z + 0.065, h * 0.9 + 0.013, h * 0.9 + 0.096, finish('slab', 0xa39c8e, 0.8), [0.8, 0.9], [8, 5]);
  const last = clayJar(m, e, z - 0.01, 0.275 * k, h * 0.95, SLIM, 0xcdb9a6, { ears: 0.5 });
  woodLid(m, e, z - 0.01, h * 0.95 + 0.002, last + 0.016, -0.7, finish('wood', 0x937c67, 0.85));
  for (const [x, r, top] of [[a, 0.31, h], [b, 0.29, h * 0.86], [c, 0.32, h * 0.9 + 0.09], [e, 0.275, h * 0.98]]) solidJar(p, x, z, r * k, top, h * 0.22, h * 0.64);
};

const smallJars: Maker = (p) => {
  const { m, w, d, h } = p;
  const s = w / 2;
  const k = Math.min(s, d / 0.45);
  const z = d / 2;
  const [a, b, c, e] = [0.23, 0.74, 1.27, 1.77].map((v) => v * s);
  const one = clayJar(m, a, z, 0.205 * k, h * 0.93, KHABIA, 0xe8d6c2, { n: 12, ears: 0.1 });
  clothLid(m, a, z, h * 0.93 + 0.003, one, finish('cloth', 0x9a6558), 12);
  // a crock glazed almost to its foot
  const two = clayJar(m, b, z + 0.01, 0.2 * k, h * 0.66, SQUAT, 0xd8ccb8, { n: 12, part: [0, 0.4] });
  woodLid(m, b, z + 0.01, h * 0.66 + 0.002, two + 0.012, 0.9);
  const three = clayJar(m, c, z - 0.01, 0.2 * k, h - 0.035, SLIM, 0xf6efe4, { n: 12, ears: -0.35, part: [0.36, 1] });
  m.lathe(c, z - 0.01, h - 0.06, [[three - 0.026, 0], [three - 0.02, 0.03], [three - 0.03, 0.055], [0, 0.058]], finish('wood', 0x8b7156, 0.8), 8);
  const four = clayJar(m, e, z + 0.015, 0.195 * k, h * 0.74, KHABIA, 0xd8c2ae, { n: 12 });
  clothLid(m, e, z + 0.015, h * 0.74 + 0.003, four, LINEN, 12);
  for (const [x, r, top] of [[a, 0.205, 0.95], [b, 0.2, 0.7], [c, 0.2, 1], [e, 0.195, 0.76]]) solidJar(p, x, z, r * k, h * top, h * top * 0.2, h * top * 0.68);
};

const tallJar: Maker = (p) => {
  const { m, w, d, h } = p;
  const r = Math.min(w, d) / 2;
  const mouth = clayJar(m, w / 2, d / 2, r, h - 0.045, SLIM, 0xf0e2d0, { n: 24, ears: 0.35, part: [0.05, 1] });
  woodLid(m, w / 2 + 0.004, d / 2, h - 0.049, mouth + 0.012, 0.9);
  solidJar(p, w / 2, d / 2, r, h, h * 0.2, h * 0.68);
};

type Preserve = 'makdous' | 'olives' | 'tomato' | 'honey' | 'turnip' | 'apricot';
/** The label that goes with each. */
const LABEL: Record<Preserve, Place> = { makdous: 'label0', olives: 'label1', tomato: 'label2', honey: 'label3', turnip: 'label4', apricot: 'label5' };

/** A glass jar of something put up for the winter. `round`: seen from above too, so more of its back is drawn. */
function preserve(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, what: Preserve, lid: Finish, labelled: boolean, round: boolean): void {
  const c = ring(0, 0, 0, 1, 1, 16);
  const put = (i: number, a: number, b: number): P3 => [x + c[i % 16][0] * a, z + c[i % 16][1] * a, b];
  const band = (i: number, r0: number, y0: number, r1: number, y1: number, f: Finish, uv: UV[], up = 0): void => {
    const n = [i, i + 1].map((k) => unit([c[k % 16][0], c[k % 16][1], up]));
    m.face([put(i, r0, y0), put(i + 1, r0, y0), put(i + 1, r1, y1), put(i, r1, y1)], unit(add(n[0], n[1])), f, uv, 'fit', null, [], [n[0], n[1], n[1], n[0]]);
  };
  const glass = page(0xffffff, 0.12);
  const [neck, shoulder] = [y + h - 0.03, y + h * 0.8];
  // (columns 4 to 11 are the front half)
  for (let i = round ? 3 : 4; i < (round ? 13 : 12); i++) {
    const [s0, s1] = [fold((i - 4) / 8), fold((i - 3) / 8)];
    band(i, r, y, r, shoulder, glass, [spot(what, s0, 1), spot(what, s1, 1), spot(what, s1, 0.16), spot(what, s0, 0.16)]);
    band(i, r, shoulder, r * 0.8, neck, glass, [spot(what, s0, 0.1), spot(what, s1, 0.1), spot(what, s1, 0), spot(what, s0, 0)], 0.6);
    band(i, r * 0.86, neck - 0.002, r * 0.86, y + h, lid, [[0, 0], [0.03, 0], [0.03, 0.03], [0, 0.03]]);
  }
  m.face(c.map((_, i) => put(i, r * 0.86, y + h)), [0, 0, 1], lid, c.map((p): UV => [p[0] * r, p[1] * r]));
  if (labelled) {
    const [y0, y1] = [y + h * 0.2, y + h * 0.2 + r * 0.92];
    for (const i of [6, 7, 8, 9]) band(i, r + 0.003, y0, r + 0.003, y1, page(0xf6efe0), [spot(LABEL[what], (i - 6) / 4, 1), spot(LABEL[what], (i - 5) / 4, 1), spot(LABEL[what], (i - 5) / 4, 0), spot(LABEL[what], (i - 6) / 4, 0)]);
  }
}

const jarShelves: Maker = ({ m, w, d, h, solid, rnd }) => {
  const gold = finish('brass', 0xb89b58, 0.4);
  const red = finish('smooth', 0x9a3a2e, 0.35);
  const white = finish('smooth', 0xd6d0bd, 0.4);
  const wood = finish('wood', 0x8e7960, 0.85);
  const t = 0.028;
  const levels = [0.09, 0.09 + (h - 0.09) * 0.36, 0.09 + (h - 0.09) * 0.69];
  for (const x of [0, w - 0.032]) m.box(x, x + 0.032, 0.01, d - 0.02, 0, levels[2] + 0.12, wood, { bevel: 0.003, skip: ['y0'] });
  // a post in front carries the middle of the long boards
  m.box(w / 2 - 0.022, w / 2 + 0.022, d - 0.028, d - 0.004, 0, levels[2] + t, wood, { bevel: 0.002, skip: ['y0'] });
  for (const y of levels) m.box(0.032, w - 0.032, 0.012, d - 0.03, y, y + t, wood, { skip: ['a0', 'a1', 'b0'], loose: true, uv0: [y * 3, y] });
  const rows: { r: number; h: number; list: [Preserve, Finish, number][]; round: boolean }[] = [
    { r: 0.074, h: 0.27, list: [['turnip', white, 4], ['olives', gold, 5], ['makdous', white, 4]], round: false },
    { r: 0.06, h: 0.2, list: [['makdous', gold, 6], ['tomato', gold, 5], ['olives', red, 6]], round: false },
    { r: 0.054, h: 0.175, list: [['honey', gold, 5], ['apricot', red, 5], ['tomato', white, 4]], round: true },
  ];
  rows.forEach((row, k) => {
    const y = levels[k] + t;
    const all = row.list.reduce((s, q) => s + q[2], 0);
    // (a gap between one kind and the next, and room at the end where some were eaten)
    const step = Math.min(row.r * 2 + 0.05, (w - 0.24) / (all + 0.6));
    let x = 0.06 + row.r;
    for (const [what, lid, count] of row.list) {
      for (let i = 0; i < count; i++) {
        preserve(m, x + (rnd() - 0.5) * 0.014, d * 0.56 + (rnd() - 0.5) * 0.05, y, row.r, row.h, what, lid, i % 2 === 0 || k === 0, row.round);
        x += step;
      }
      x += step * 0.3;
    }
    solid(0, w, 0, d - 0.02, levels[k], y);
    solid(0.05, x - step, d * 0.56 - 0.09, d * 0.56 + 0.09, y, y + row.h);
  });
  for (const x of [0, w - 0.032]) solid(x, x + 0.032, 0, d - 0.02, 0, levels[2] + 0.12);
};

/** A square tin of oil from (x, z), `w` by `d`. `open`: nothing stands on it, so its cap and handle show. `side`: its narrow face to the front. */
function oilTin(m: RoomMesh, x: number, z: number, y: number, w: number, d: number, h: number, kind: 'A' | 'B', open: boolean, side = false): void {
  const tin = finish('steel', 0xb7a877, 0.42);
  const [front, flank]: Place[] = side ? [`oilSide${kind}`, `oil${kind}`] : [`oil${kind}`, `oilSide${kind}`];
  const [a0, a1, y0, y1] = [x + 0.004, x + w - 0.004, y + 0.012, y + h - 0.012];
  const [b0, b1] = [z + 0.004, z + d - 0.004];
  print(m, [a0, b1, y0], [a1 - a0, 0, 0], [0, 0, y1 - y0], shows(front, 0xffffff, 0.3));
  print(m, [a0, b0, y0], [0, b1 - b0, 0], [0, 0, y1 - y0], shows(flank, 0xffffff, 0.3));
  print(m, [a1, b1, y0], [0, b0 - b1, 0], [0, 0, y1 - y0], shows(flank, 0xffffff, 0.3));
  m.box(x, x + w, z, z + d, y, y0, tin, { skip: ['b0', 'y0'] });
  m.box(x, x + w, z, z + d, y1, y + h, tin, { skip: ['b0', 'y0'], loose: true });
  if (!open) return;
  m.lathe(x + w * 0.76, z + d * 0.3, y + h, [[0.019, 0], [0.019, 0.016], [0, 0.017]], finish('smooth', 0x9d3a2c, 0.4), 8);
  const c = z + d * 0.52;
  m.tube([[x + w * 0.2, c, y + h - 0.004], [x + w * 0.24, c, y + h + 0.018], [x + w * 0.52, c, y + h + 0.018], [x + w * 0.56, c, y + h - 0.004]], 0.004, tin, 4, 'fit', false);
}

const oilTins: Maker = ({ m, w, d, h, solid }) => {
  const [tw, td, th] = [Math.min(0.24, w / 3.2), Math.min(0.218, d / 2.05), h / 2 - 0.006];
  const step = (w - 0.02) / 3;
  const at = (i: number): number => 0.01 + i * step + (step - tw) / 2;
  const z = d - td - 0.004;
  oilTin(m, at(0), z, 0, tw, td, th, 'A', false);
  oilTin(m, at(1), z - 0.006, 0, tw, td, th, 'A', false);
  oilTin(m, at(2), z, 0, tw, td, th, 'B', true);
  for (const i of [0, 1, 2]) oilTin(m, at(i), 0.004, 0, tw, td, th, i ? 'B' : 'A', i === 2);
  oilTin(m, at(0) + 0.012, z - 0.012, th, tw, td, th, 'A', true);
  oilTin(m, at(1) + 0.006, z - 0.028, th, td, tw, th, 'B', true, true);
  oilTin(m, at(0) + 0.05, 0.006, th, tw, td * 0.9, th, 'B', true);
  solid(0.01, w - 0.01, 0.004, d, 0, th);
  solid(0.02, at(1) + td + 0.01, 0.006, d - 0.01, th, th * 2);
};

const appleCrates: Maker = ({ m, w, d, h, solid, rnd }) => {
  const tall = [3, 2, 3, 1];
  const step = w / 4;
  const [cw, ch, cd] = [step - 0.022, h / 3 - 0.012, d - 0.03];
  const wood = finish('wood', 0xb9a481, 0.85);
  tall.forEach((n, c) => {
    const crop = CROPS[c % 2 ? 'green' : 'red'];
    for (let k = 0; k < n; k++) {
      const x = step * c + 0.011 + (rnd() - 0.5) * 0.014;
      const z = 0.01 + rnd() * 0.02;
      const y = k * (ch + 0.004);
      const last = k === n - 1;
      const slat = (ch - 0.03) / 3;
      for (let q = 0; q < 3; q++) {
        const y0 = y + 0.004 + q * (slat + 0.011);
        // the end that faces you, with the growers' name on its top board
        if (q === 2) {
          print(m, [x, z + cd, y0], [cw, 0, 0], [0, 0, slat], shows(c % 2 ? 'crateB' : 'crateA', 0xf0e6d6));
          m.plane([x, z + cd - 0.012, y0 + slat], [cw, 0, 0], [0, 0.012, 0], [0, 0, 1], wood, { layer: 'fit' });
        } else m.box(x, x + cw, z + cd - 0.012, z + cd, y0, y0 + slat, wood, { skip: ['b0', 'a0', 'a1', 'y0'] });
        for (const [x0, out, inner, beside] of [[x, 'a0', 'a1', c - 1], [x + cw - 0.01, 'a1', 'a0', c + 1]] as const) {
          const hid = (tall[beside] ?? 0) > k;
          if (hid && !last) continue;
          m.box(x0, x0 + 0.01, z, z + cd - 0.012, y0, y0 + slat, wood, { skip: [...(hid ? [out] : []), ...(q < 1 || !last ? [inner] : []), 'b0', 'b1', 'y0'], loose: true });
        }
      }
      // (its back stands to the wall: seen over the fruit only)
      if (last) m.box(x + 0.01, x + cw - 0.01, z, z + 0.01, y + 0.004 + slat + 0.011, y + 0.026 + 3 * slat, wood, { skip: ['a0', 'a1', 'b0', 'y0'], loose: true });
      // corner posts carry the crate above
      for (const px of [x + 0.011, x + cw - 0.034]) m.box(px, px + 0.023, z + cd - 0.036, z + cd - 0.013, y, y + ch + 0.004, wood, { skip: ['y0', 'b0'] });
      // between the slats: fruit, in the dark
      const fill = finish('smooth', crop.dark, 0.8);
      const dark = last ? ch - 0.07 : ch + 0.004; // (right up to the crate on top)
      m.plane([x + 0.012, z + cd - 0.016, y], [cw - 0.024, 0, 0], [0, 0, dark], [0, 1, 0], fill, { layer: 'fit', loose: true });
      for (const [px, out] of [[x + 0.016, -1], [x + cw - 0.016, 1]] as const) if (last || (tall[c + out] ?? 0) <= k) m.plane([px, z, y], [0, cd - 0.02, 0], [0, 0, dark], [out, 0, 0], fill, { layer: 'fit', loose: true });
      if (!last) continue;
      heap(m, rnd, crop, [x + 0.011, z, y + ch - 0.07], [0, 1, 0], [0, 0, 1], cw - 0.022, cd - 0.014, 0.022, 4);
    }
    solid(step * c + 0.008, step * (c + 1) - 0.008, 0.01, d - 0.005, 0, n * (ch + 0.004) + 0.02);
  });
};

/**
 * A hessian sack standing: full and tied, or `open` (the colour of what is
 * in it) with its rim rolled down. `lean`: how far its top hangs over;
 * `turn`: which way its print looks, turns.
 */
function sack(m: RoomMesh, x: number, z: number, rx: number, rz: number, h: number, place: Place, opt: { lean?: P2; turn?: number; open?: number; colour?: number; n?: number } = {}): void {
  const n = opt.n ?? 14;
  const [lx, lz] = opt.lean ?? [0, 0];
  const turn = opt.turn ?? 0;
  // [part of its width, part of its height, how deep its folds are]
  const shape: [number, number, number][] = opt.open
    ? [[0.86, 0, 0], [0.99, 0.09, 0.01], [1.03, 0.3, 0.02], [0.98, 0.62, 0.02], [0.93, 0.86, 0.02], [1, 0.9, 0.03], [1.03, 0.95, 0.03], [0.96, 1, 0.02], [0.86, 0.985, 0.02], [0.84, 0.86, 0]]
    : [[0.84, 0, 0], [0.99, 0.07, 0.01], [1.04, 0.24, 0.02], [1, 0.45, 0.03], [0.86, 0.63, 0.04], [0.6, 0.75, 0.08], [0.27, 0.825, 0.12], [0.19, 0.85, 0.12], [0.32, 0.9, 0.1], [0.42, 0.97, 0.09], [0, 0.86, 0]];
  const rows = shape.map(([a, b, deep]) =>
    ring(0, 0, 0, 1, 1, n, 0.9).map((p, i): P3 => {
      const q = a * (1 + deep * Math.cos(i * Math.PI) + 0.03 * Math.sin((i / n) * 6 * Math.PI + x * 9 + b * 3));
      const s = b ** 1.4;
      return [x + p[0] * rx * q + lx * s, z + p[1] * rz * q + lz * s, b * h - (!opt.open && b > 0.9 ? 0.022 * Math.sin(i * 2.1 + x * 5) * Math.min(1, a * 4) : 0)];
    }),
  );
  const top = opt.open ? 0.9 : 0.8;
  skin(m, rows, page(opt.colour), (i, j) => spot(place, fold(2 * (i / n + turn) - 0.5), Math.max(0.01, 1 - shape[j][1] / top)));
  if (opt.open) {
    // the grain, heaped a little
    const r = 0.86;
    const grain = [ring(x + lx, z + lz, h * 0.9, rx * r, rz * r, n), ring(x + lx, z + lz, h * 0.955, rx * r * 0.5, rz * r * 0.5, n), ring(x + lx + 0.01, z + lz, h * 0.985, 0, 0, n)];
    skin(m, grain, page(opt.open, 0.8), (i, j) => heapSpot('sand', i / n, 1 - j / 2));
    return;
  }
  const s = 0.845 ** 1.4;
  hoop(m, x + lx * s, z + lz * s, h * 0.845, Math.max(rx, rz) * 0.2, 0.0065, finish('cloth', 0x8a7650), 10, 4);
}
/** A print laid flat on a round heap: `t` turns round, `r` out from its middle (0 to 1). */
const heapSpot = (place: Place, t: number, r: number): UV => spot(place, 0.5 - 0.48 * r * Math.sin(2 * Math.PI * t), 0.5 - 0.48 * r * Math.cos(2 * Math.PI * t));

const sacks: Maker = ({ m, w, d, h, solid }) => {
  if (w < 1) {
    sack(m, w * 0.27, d * 0.46, w * 0.25, d * 0.33, h, 'wheat', { lean: [0.05, -0.03], turn: 0.02, n: 16 });
    sack(m, w * 0.74, d * 0.56, w * 0.24, d * 0.33, h * 0.9, 'lentils', { lean: [-0.045, -0.05], turn: -0.04, n: 16 });
    solid(0.02, w - 0.02, d * 0.16, d * 0.86, 0, h * 0.7);
    solid(w * 0.2, w * 0.8, d * 0.3, d * 0.62, h * 0.7, h * 0.94);
    return;
  }
  sack(m, w * 0.18, d * 0.42, w * 0.165, d * 0.3, h, 'lentils', { lean: [0.04, -0.03], turn: 0.03 });
  sack(m, w * 0.51, d * 0.45, w * 0.168, d * 0.3, h * 0.93, 'wheat', { lean: [-0.05, -0.05], turn: -0.02 });
  // the one in use, with a scoop in it
  const z = d * 0.6;
  sack(m, w * 0.835, z, w * 0.155, d * 0.29, h * 0.66, 'wheat', { open: 0xf0e2c0, turn: -0.03, colour: 0xeae6e0 });
  const c: P3 = [w * 0.82, z + 0.03, h * 0.66 + 0.03];
  m.tube([c, add(c, [0.1, 0.03, 0.075])], 0.011, finish('wood', 0x886e53, 0.7), 6);
  beam(m, add(c, [-0.1, -0.03, -0.045]), add(c, [0.005, 0, 0.004]), [-0.25, 0.97, 0], 0.08, 0.02, finish('steel', 0xa7a49a, 0.45));
  solid(0.02, w * 0.67, d * 0.1, d * 0.76, 0, h * 0.7);
  solid(w * 0.12, w * 0.58, d * 0.25, d * 0.58, h * 0.7, h * 0.94);
  solid(w * 0.68, w - 0.01, z - d * 0.28, z + d * 0.28, 0, h * 0.66);
};

/** A paper sack lying flat, its sewn end to the front. `top`: its upper side shows. Without a print for its `end`, the one on `face` lies along the sack and goes over its edges. */
function paperSack(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, top: boolean, face: Place, end?: Place): void {
  const n = 12;
  const [x, z, rx, rz, h] = [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, y1 - y0];
  const at = (k: number, y: number): P3[] => ring(x, z, y, rx * k, rz * k, n, 0.32);
  const side = [at(0.95, y0 - 0.006), at(1, y0 + h * 0.3), at(0.995, y0 + h * 0.7), at(0.95, y1 - 0.004)];
  const run = [1, 0.7, 0.32, 0];
  const over = (p: P3): UV => (end ? spot(face, (p[0] - x0) / (x1 - x0), (p[1] - z0) / (z1 - z0)) : spot(face, (z1 - p[1]) / (z1 - z0), (p[0] - x0) / (x1 - x0)));
  // the print runs across the front and folds back along the sides
  skin(m, side, page(), (i, j) => {
    const p = side[j][i % n];
    if (!end) return over(p);
    const along = ((z1 - p[1]) / (z1 - z0)) * 0.24;
    return spot(end, i >= 4 && i <= 8 ? (p[0] - x0) / (x1 - x0) : i < 6 ? along : 1 - along, run[j]);
  }, (i) => i < 2 || i > 9);
  // (of one with others on it, only the rim: no daylight between them)
  const lid = top ? [side[3], at(0.6, y1), at(0, y1 + 0.004)] : [side[3], at(0.7, y1 - 0.002)];
  skin(m, lid, page(), (i, j) => over(lid[j][i % n]));
}

const flourSacks: Maker = ({ m, w, d, h, solid, rnd }) => {
  // on a pallet, off the damp floor
  const base = 0.1;
  for (const z of [0.05, d - 0.12]) m.box(0.02, w - 0.02, z, z + 0.08, 0.022, base - 0.022, OLD, { skip: ['y0', 'y1', 'b0'] });
  for (let i = 0; i < 6; i++) m.box(0.01 + ((w - 0.12) * i) / 5, 0.11 + ((w - 0.12) * i) / 5, 0.02, d - 0.02, base - 0.022, base, OLD, { skip: ['b0', 'y0'], loose: true });
  m.box(0.02, w - 0.02, d - 0.12, d - 0.03, 0, 0.022, OLD, { skip: ['y0', 'y1', 'b0'] });
  const layers = 5;
  const t = (h - base) / layers;
  const half = w / 2;
  for (let k = 0; k < layers; k++) {
    for (const c of [0, 1]) {
      const last = k === layers - 1;
      // (the last one went into the mixer this morning)
      if (last && c) continue;
      const [dx, dz] = [(rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.045];
      paperSack(m, c * half + 0.022 + dx, (c + 1) * half - 0.014 + dx, 0.03 + dz, d - 0.025 + dz, base + k * t, base + (k + 1) * t + 0.004, last || (c === 1 && k === layers - 2), 'flour', 'flourEnd');
    }
  }
  solid(0.01, w - 0.01, 0.02, d - 0.01, 0, h - t);
  solid(0.02, half, 0.02, d - 0.01, h - t, h);
};

// ---------------------------------------------------------------- the workshop

/** A shaving of wood, curled up where it fell. */
function shaving(m: RoomMesh, x: number, z: number, y: number, r: number, turn: number): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const f = finish('wood', 0xd9c19a, 0.7);
  // (it winds in on itself, and a little sideways)
  const at = (k: number, side: number): P3 => {
    const a = -1.4 + k * 0.95;
    const q = r * (1 - k * 0.085);
    const off = side + k * 0.0022;
    return [x + c * q * Math.sin(a) - s * off, z + s * q * Math.sin(a) + c * off, y + r - q * Math.cos(a)];
  };
  const bend = (k: number): P3 => {
    const a = -1.4 + k * 0.95;
    return [c * Math.sin(a), s * Math.sin(a), -Math.cos(a)];
  };
  for (let k = 0; k < 8; k++) {
    const p = [at(k, -0.01), at(k + 1, -0.01), at(k + 1, 0.01), at(k, 0.01)];
    const n = [bend(k), bend(k + 1), bend(k + 1), bend(k)];
    for (const way of [1, -1]) m.face(p, add([0, 0, 0], add(n[0], n[1]), way), f, [[k * 0.02, 0], [k * 0.02 + 0.02, 0], [k * 0.02 + 0.02, 0.02], [k * 0.02, 0.02]], 'fit', null, [], n.map((q) => add([0, 0, 0], q, way)));
  }
}

const workbench: Maker = ({ m, w, d, h, solid }) => {
  const top = 0.065;
  // the top stops short of the box: the vice stands out in front of it
  const front = d - 0.115;
  const f = finish('wood', 0x9e8363, 0.7);
  const leg = finish('wood', 0x846e57, 0.8);
  const y = h - top - 0.06;
  const split = front * 0.38;
  // a thick board to work on in front, a tray for the tools behind it
  m.box(0, w, split, front, y, y + top, f, { bevel: 0.006 });
  m.box(0, w, 0.024, split - 0.003, y, y + 0.024, leg, { skip: ['y0', 'b0', 'b1'], uv0: [0.3, 0.2] });
  m.box(0, w, 0.002, 0.024, y - 0.03, y + top, f, { bevel: 0.004, skip: ['b0'] });
  for (const x of [0.1, w - 0.19]) {
    for (const z of [0.03, front - 0.11]) m.box(x, x + 0.09, z, z + 0.08, 0, y, leg, { bevel: 0.004, skip: ['y0', 'y1'] });
    m.box(x + 0.02, x + 0.07, 0.11, front - 0.11, 0.13, 0.21, leg, { skip: ['b0', 'b1', 'y0'] });
    m.box(x + 0.02, x + 0.07, 0.11, front - 0.11, y - 0.09, y, leg, { skip: ['b0', 'b1', 'y1'] });
  }
  // a shelf of odd boards on the low rails
  for (const [z0, z1, x0] of [[0.05, 0.19, 0.03], [0.196, 0.32, 0.06], [0.326, front - 0.115, 0.02]]) m.box(x0, w - x0, z0, z1, 0.21, 0.232, OLD, { skip: ['y0'], loose: true, uv0: [x0 * 9, z0] });
  // a drawer, not quite shut, in a frame under the top
  const [dx0, dx1] = [w * 0.4, w * 0.4 + 0.42];
  const mid = (dx0 + dx1) / 2;
  m.box(0.19, w - 0.19, front - 0.075, front - 0.05, y - 0.15, y, leg, { skip: ['y1', 'b0', 'a0', 'a1'] });
  m.plane([dx0 - 0.004, front - 0.046, y - 0.139], [dx1 - dx0 + 0.008, 0, 0], [0, 0, 0.128], [0, 1, 0], DARK, { layer: 'fit' });
  m.box(dx0, dx1, front - 0.02, front, y - 0.135, y - 0.015, f, { bevel: 0.004 });
  for (const x of [dx0 + 0.012, dx1 - 0.024]) m.box(x, x + 0.012, front - 0.05, front - 0.02, y - 0.125, y - 0.03, leg, { skip: ['b0', 'b1', 'y0'] });
  m.tube([[mid - 0.05, front, y - 0.075], [mid - 0.045, front + 0.022, y - 0.075], [mid + 0.045, front + 0.022, y - 0.075], [mid + 0.05, front, y - 0.075]], 0.005, IRON, 5, 'fit', false);
  // the vice: a jaw of beech, its screw and the bar that turns it, a piece of work held in it
  const v = 0.27;
  m.box(v - 0.13, v + 0.13, front + 0.03, front + 0.082, y - 0.13, y + top + 0.004, finish('wood', 0x8c7052, 0.6), { bevel: 0.007 });
  m.tube([[v, front - 0.02, y - 0.05], [v, front + 0.1, y - 0.05]], 0.019, IRON, 8);
  m.tube([[v, front + 0.1, y - 0.05], [v, front + 0.125, y - 0.05]], 0.027, IRON, 10);
  m.tube([[v - 0.09, front + 0.112, y - 0.115], [v + 0.09, front + 0.112, y + 0.015]], 0.008, STEEL, 6);
  for (const q of [-1, 1]) m.tube([[v + q * 0.088, front + 0.112, y - 0.05 + q * 0.0635], [v + q * 0.102, front + 0.112, y - 0.05 + q * 0.0735]], 0.013, IRON, 6);
  m.box(v - 0.22, v + 0.19, front + 0.004, front + 0.03, y - 0.03, y + top + 0.09, PINE, { bevel: 0.002 });
  // a plane on the board it has been cutting
  const t = y + top;
  m.box(w * 0.42, w * 0.95, front - 0.2, front - 0.075, t, t + 0.022, PINE, { bevel: 0.002, skip: ['y0'] });
  const p = t + 0.022;
  const [px, pz] = [w * 0.55, front - 0.165];
  m.box(px, px + 0.25, pz, pz + 0.056, p, p + 0.052, finish('wood', 0x856345, 0.45), { bevel: 0.005, skip: ['y0'] });
  beam(m, [px + 0.1, pz + 0.028, p + 0.04], [px + 0.06, pz + 0.028, p + 0.135], [0, 1, 0], 0.042, 0.009, BLADE);
  beam(m, [px + 0.112, pz + 0.028, p + 0.045], [px + 0.082, pz + 0.028, p + 0.108], [0, 1, 0], 0.036, 0.014, HANDLE);
  m.tube([[px + 0.2, pz + 0.028, p + 0.05], [px + 0.205, pz + 0.028, p + 0.085], [px + 0.185, pz + 0.028, p + 0.115]], 0.014, HANDLE, 6);
  m.lathe(px + 0.032, pz + 0.028, p + 0.05, [[0.012, 0], [0.018, 0.022], [0.012, 0.036], [0, 0.04]], HANDLE, 8);
  for (const [x, z, on, r, a] of [[px - 0.05, front - 0.11, p, 0.02, 0.4], [w * 0.38, front - 0.045, t, 0.017, 1.9], [w * 0.47, front - 0.05, t, 0.014, 2.8], [w * 0.36, front - 0.13, t, 0.019, 0.9]]) shaving(m, x, z, on, r, a);
  // a mallet, two chisels
  const [mx, mz] = [w * 0.25, front - 0.2];
  m.box(mx - 0.035, mx + 0.035, mz - 0.06, mz + 0.06, t, t + 0.075, BEECH, { bevel: 0.006, skip: ['y0'] });
  m.tube([[mx - 0.03, mz, t + 0.036], [mx - 0.25, mz + 0.05, t + 0.016]], 0.0125, HANDLE, 6);
  for (const [x, z, a] of [[0.06, front - 0.06, 0.12], [0.09, front - 0.1, -0.05]]) {
    const u: P3 = [Math.cos(a), Math.sin(a), 0];
    const o: P3 = [x, z, t];
    m.tube([add(o, [0, 0, 0.014]), add(add(o, [0, 0, 0.014]), u, 0.11)], 0.013, finish('wood', 0xb29166, 0.4), 6);
    beam(m, add(add(o, [0, 0, 0.012]), u, 0.11), add(add(o, [0, 0, 0.005]), u, 0.235), [-u[1], u[0], 0], 0.018, 0.008, BLADE);
  }
  // in the tray: a saw lying, a tin of glue with its brush
  const s = y + 0.026;
  const flat: [P3, P3] = [[1, 0, 0], [0, -0.995, 0.1]];
  m.plate([w * 0.5, 0.185, s + 0.004], ...flat, [[0, 0.02], [0.46, 0.03], [0.46, 0.085], [0, 0.125]], 0.004, BLADE, { back: false });
  m.plate([w * 0.5 - 0.105, 0.185, s], ...flat, [[0, 0.03], [0.03, 0], [0.105, 0.01], [0.115, 0.12], [0.06, 0.13], [0.01, 0.1]], 0.02, HANDLE, { back: false });
  m.lathe(w * 0.9, 0.11, y + 0.024, [[0.05, 0], [0.05, 0.1], [0.046, 0.1], [0.046, 0.07], [0, 0.07]], finish('steel', 0x8d8577, 0.5), 12);
  m.tube([[w * 0.9 - 0.02, 0.1, y + 0.05], [w * 0.9 + 0.035, 0.13, y + 0.19]], 0.007, HANDLE, 5);
  // on the shelf: offcuts and a paint tin
  m.box(w * 0.3, w * 0.82, 0.09, 0.2, 0.232, 0.262, PINE, { skip: ['y0'] });
  m.box(w * 0.34, w * 0.74, 0.1, 0.17, 0.262, 0.302, BEECH, { skip: ['y0'] });
  m.box(w * 0.42, w * 0.78, 0.24, 0.31, 0.232, 0.275, PINE, { skip: ['y0'] });
  m.lathe(0.32, 0.25, 0.232, [[0.075, 0], [0.075, 0.14], [0.079, 0.145], [0.072, 0.15], [0.068, 0.142], [0, 0.142]], finish('steel', 0x9a9488, 0.45), 12);
  solid(0, w, 0, front, y - 0.03, t);
  solid(v - 0.22, v + 0.19, front, front + 0.12, y - 0.13, t + 0.09);
  solid(px - 0.02, px + 0.25, pz, pz + 0.056, t, p + 0.12);
  solid(0.19, w - 0.19, front - 0.075, front, y - 0.15, y);
  solid(0.02, w - 0.02, 0.04, front - 0.11, 0.13, 0.3);
  for (const x of [0.1, w - 0.19]) solid(x, x + 0.09, 0.03, front - 0.03, 0, y);
};

/** One part of a tool: its outline, what it is made of, how thick it is. */
interface Part {
  p: readonly P2[];
  f: Finish;
  t: number;
  /** Only its painted shape, or only the thing itself. */
  only?: 'shape' | 'tool';
}

/** A tool on the board: the painted shape of it, a little bigger, and (unless it is out on a job) the tool itself. */
function hung(m: RoomMesh, z: number, x: number, y: number, parts: readonly Part[], there = true): void {
  parts.forEach(({ p, f, t, only }, k) => {
    if (there && only !== 'shape') m.plate([x, z + 0.012, y], [0, 0, 1], [1, 0, 0], p.map((q): P2 => [q[1], q[0]]), t, f, { back: false });
    if (only === 'tool') return;
    const c: P2 = [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
    const grown = p.map((q): P2 => {
      const l = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
      return [q[0] + ((q[0] - c[0]) / l) * 0.013, q[1] + ((q[1] - c[1]) / l) * 0.013];
    });
    // (one colour: where the shapes of two parts overlap, nobody can tell which is in front)
    m.face(grown.map((q): P3 => [x + q[0], z + 0.004 + k * 0.001, y + q[1]]), [0, 1, 0], finish('smooth', 0xc9bfa2, 0.8), grown.map((q): UV => [q[0], q[1]]), 'fit');
  });
}

const toolBoard: Maker = ({ m, w, d, h, solid }) => {
  const b = 0.016;
  m.box(0, w, 0.002, b, 0, h, finish('wood', 0x657168, 0.75), { skip: ['b0'], bevel: 0.003 });
  for (const y of [0, h - 0.035]) m.box(0, w, b, b + 0.01, y, y + 0.035, finish('wood', 0x7b6a53, 0.75), { skip: ['b0', 'a0', 'a1'] });
  const dark = finish('iron', 0x55524d, 0.5);
  const red = finish('smooth', 0x9b382b, 0.4);
  // two hand saws
  for (const [x, y, k] of [[0.06, h - 0.2, 1], [0.1, h - 0.385, 0.84]]) {
    hung(m, b, x, y, [
      { p: [[0.1 * k, 0.005], [0.52 * k, 0.05 * k], [0.52 * k, 0.09 * k], [0.1 * k, 0.12 * k]], f: BLADE, t: 0.004 },
      // (its handle: four pieces round a hole for the fingers)
      { p: [[0, 0.02 * k], [0.04 * k, -0.012 * k], [0.115 * k, 0.005 * k], [0.125 * k, 0.12 * k], [0.05 * k, 0.138 * k], [0.005 * k, 0.1 * k]], f: HANDLE, t: 0, only: 'shape' },
      ...[
        [[0, 0.02], [0.04, -0.012], [0.115, 0.005], [0.085, 0.035], [0.042, 0.03]],
        [[0.115, 0.005], [0.125, 0.12], [0.09, 0.095], [0.085, 0.035]],
        [[0.125, 0.12], [0.05, 0.138], [0.005, 0.1], [0.05, 0.097], [0.09, 0.095]],
        [[0.005, 0.1], [0, 0.02], [0.042, 0.03], [0.05, 0.097]],
      ].map((p): Part => ({ p: p.map((q): P2 => [q[0] * k, q[1] * k]), f: HANDLE, t: 0.02, only: 'tool' })),
    ]);
  }
  // hammers: the second one is out on a job
  for (const [i, x] of [0.7, 0.84].entries()) {
    hung(m, b, x, h - 0.4, [
      { p: [[0.047, 0], [0.073, 0], [0.068, 0.25], [0.052, 0.25]], f: HANDLE, t: 0.018 },
      { p: [[0, 0.262], [0.03, 0.25], [0.12, 0.248], [0.12, 0.288], [0.03, 0.286], [0, 0.272]], f: dark, t: 0.026 },
    ], i === 0);
  }
  // spanners, big to small
  for (let i = 0; i < 6; i++) {
    const k = 1 - i * 0.11;
    hung(m, b, 1 + i * 0.058, h - 0.12 - 0.26 * k, [
      { p: [[0.016 * k, 0.03], [0.034 * k, 0.03], [0.034 * k, 0.23 * k], [0.016 * k, 0.23 * k]], f: BLADE, t: 0.007 },
      { p: [[0.002, 0.225 * k], [0.05 * k, 0.225 * k], [0.054 * k, 0.262 * k], [0.036 * k, 0.268 * k], [0.014 * k, 0.268 * k], [-0.002, 0.262 * k]], f: BLADE, t: 0.01 },
      { p: [[0.01 * k, 0], [0.04 * k, 0], [0.05 * k, 0.02], [0.04 * k, 0.04], [0.01 * k, 0.04], [0, 0.02]], f: BLADE, t: 0.01 },
    ], i !== 3);
  }
  // a square, two pairs of pliers
  hung(m, b, 0.1, 0.13, [
    { p: [[0, 0], [0.032, 0], [0.032, 0.2], [0, 0.2]], f: HANDLE, t: 0.018 },
    { p: [[0.032, 0.16], [0.28, 0.16], [0.28, 0.2], [0.032, 0.2]], f: BLADE, t: 0.004 },
  ]);
  for (const [x, k] of [[0.45, 1], [0.57, 0.85]]) {
    hung(m, b, x, 0.16, [
      { p: [[0, 0], [0.018 * k, 0], [0.042 * k, 0.12 * k], [0.026 * k, 0.13 * k]], f: red, t: 0.014 },
      { p: [[0.066 * k, 0], [0.084 * k, 0], [0.058 * k, 0.13 * k], [0.042 * k, 0.12 * k]], f: red, t: 0.014 },
      { p: [[0.028 * k, 0.108 * k], [0.056 * k, 0.108 * k], [0.066 * k, 0.128 * k], [0.05 * k, 0.19 * k], [0.034 * k, 0.19 * k], [0.018 * k, 0.128 * k]], f: dark, t: 0.018 },
    ]);
  }
  // screwdrivers and chisels stand in a rack; one is in use
  const [r0, r1, ry] = [0.72, w - 0.06, 0.2];
  m.box(r0, r1, b, b + 0.036, ry, ry + 0.02, finish('wood', 0x8a765e, 0.7), { skip: ['b0'], bevel: 0.002 });
  const grips = [0xb98f55, 0x9b382b, 0xb98f55, 0x2f5a6e, 0x8a5c34, null, 0xb08a2e, 0x8a5c34];
  grips.forEach((c, i) => {
    if (c === null) return;
    const x = r0 + 0.035 + ((r1 - r0 - 0.07) * i) / (grips.length - 1);
    const long = 0.085 + 0.012 * ((i * 5) % 3);
    m.lathe(x, b + 0.02, ry + 0.02, [[0.008, 0], [0.0135, 0.012], [0.0115, long * 0.6], [0.0125, long], [0, long + 0.004]], finish('smooth', c, 0.4), 6);
    m.box(x - 0.004, x + 0.004, b + 0.016, b + 0.024, ry - 0.06 - long * 0.7, ry, BLADE, { skip: ['y1', 'b0'] });
  });
  solid(0, w, 0, Math.min(d, 0.045), 0, h);
};

// ---------------------------------------------------------------- the boiler room

/** A round dial in a brass ring on a wall facing you, its middle at (x, y). */
function dialAt(m: RoomMesh, x: number, z: number, y: number, r: number, place: Place, f: Finish): void {
  m.tube([[x, z, y], [x, z + 0.016, y]], r, f, 16);
  const q = r * 0.88;
  const c = Array.from({ length: 16 }, (_, k): P2 => [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)]);
  m.face(c.map(([a, b]) => [x + a * q, z + 0.02, y + b * q]), [0, 1, 0], page(0xffffff, 0.2), c.map(([a, b]) => spot(place, 0.5 + a * 0.46, 0.5 - b * 0.46)), 'fit');
}

/** The brass collar where a pipe goes into the floor. */
const collar = (m: RoomMesh, x: number, z: number): void => m.lathe(x, z, 0, [[0.024, 0], [0.022, 0.008], [0.011, 0.012]], BRASS, 10);

const boiler: Maker = ({ m, w, d, h, solid }) => {
  const shell = finish('smooth', 0x8d9a8c, 0.42);
  const cast = finish('iron', 0x4a4844, 0.6);
  const [x0, x1, z0, z1] = [0.07, w - 0.07, 0.1, d - 0.2];
  const mid = w / 2;
  m.box(x0 + 0.03, x1 - 0.03, z0 + 0.03, z1 - 0.03, 0, 0.07, DARK, { skip: ['y0', 'y1', 'b0'] });
  // casing: two sheets with a joint between, and a lid with a lip
  m.box(x0, x1, z0, z1, 0.07, h - 0.2, shell, { bevel: 0.012, skip: ['b0', 'y0'] });
  m.box(x0 + 0.005, x1 - 0.005, z0 + 0.005, z1 - 0.005, h - 0.2, h - 0.194, DARK, { skip: ['b0', 'y0', 'y1'] });
  m.box(x0, x1, z0, z1, h - 0.194, h - 0.04, finish('smooth', 0xc9c2ac, 0.42), { bevel: 0.01, skip: ['b0', 'y0'] });
  m.box(x0 - 0.008, x1 + 0.008, z0, z1 + 0.01, h - 0.04, h - 0.015, shell, { bevel: 0.006, skip: ['b0'] });
  // the control band: dial, plate, a knob, a lamp
  dialAt(m, x0 + 0.1, z1, h - 0.115, 0.052, 'dial', BRASS);
  print(m, [mid - 0.085, z1 + 0.004, h - 0.152], [0.17, 0, 0], [0, 0, 0.075], shows('plate', 0xffffff, 0.4));
  m.tube([[x1 - 0.12, z1, h - 0.115], [x1 - 0.12, z1 + 0.022, h - 0.115]], 0.022, DARK, 10);
  m.tube([[x1 - 0.06, z1, h - 0.115], [x1 - 0.06, z1 + 0.01, h - 0.115]], 0.01, finish('smooth', 0xa8562a, 0.3), 8);
  // the cast front: fire door above, burner plate below
  m.box(x0 + 0.05, x1 - 0.05, z1, z1 + 0.02, 0.12, h - 0.25, cast, { bevel: 0.006, skip: ['b0'] });
  const [dy0, dy1] = [h * 0.5, h - 0.29];
  const [dx0, dx1] = [x0 + 0.09, x1 - 0.09];
  m.box(dx0 - 0.005, dx1 + 0.005, z1 + 0.02, z1 + 0.024, dy0 - 0.005, dy1 + 0.005, DARK, { skip: ['b0'] });
  m.box(dx0, dx1, z1 + 0.024, z1 + 0.046, dy0, dy1, cast, { bevel: 0.007, skip: ['b0'] });
  // (a raised panel, as on every cast door)
  m.box(dx0 + 0.04, dx1 - 0.04, z1 + 0.046, z1 + 0.053, dy0 + 0.035, dy1 - 0.035, cast, { bevel: 0.005, skip: ['b0'] });
  for (const y of [dy0 + 0.04, dy1 - 0.08]) {
    m.tube([[dx0 - 0.012, z1 + 0.038, y], [dx0 - 0.012, z1 + 0.038, y + 0.04]], 0.011, cast, 6);
    m.box(dx0 - 0.012, dx0 + 0.036, z1 + 0.046, z1 + 0.054, y + 0.008, y + 0.032, cast, { skip: ['b0'] });
  }
  const hy = (dy0 + dy1) / 2;
  m.tube([[dx1 - 0.02, z1 + 0.046, hy], [dx1 - 0.02, z1 + 0.075, hy]], 0.009, STEEL, 6);
  m.tube([[dx1 - 0.075, z1 + 0.079, hy + 0.016], [dx1 + 0.022, z1 + 0.079, hy - 0.005]], 0.0095, finish('wood', 0x5b4533, 0.5), 6);
  // the oil burner, bolted on below
  const by = h * 0.29;
  m.tube([[mid, z1 + 0.02, by], [mid, z1 + 0.034, by]], 0.115, cast, 14);
  m.tube([[mid, z1 + 0.034, by], [mid, z1 + 0.07, by]], 0.062, finish('iron', 0x77736c, 0.5), 12);
  stuffed(m, mid - 0.13, mid + 0.1, z1 + 0.065, d - 0.012, by - 0.1, by + 0.095, finish('smooth', 0xa23c2a, 0.4), [0.35, 0.45], [12, 6]);
  m.tube([[mid + 0.08, z1 + 0.13, by - 0.02], [mid + 0.18, z1 + 0.13, by - 0.02]], 0.05, finish('iron', 0x5f6468, 0.5), 10);
  m.tube([[mid - 0.12, z1 + 0.13, by - 0.035], [mid - 0.155, z1 + 0.13, by - 0.035]], 0.032, BRASS, 8);
  m.tube([[mid - 0.03, d - 0.02, by + 0.045], [mid - 0.03, d - 0.004, by + 0.045]], 0.013, finish('glow', 0x2c0d04), 8);
  // its pipe comes up out of the floor; its wire goes up to the dial
  m.tube([[mid - 0.15, z1 + 0.13, by - 0.035], [mid - 0.19, z1 + 0.13, by - 0.07], [mid - 0.205, z1 + 0.13, by - 0.12], [mid - 0.205, z1 + 0.13, 0]], 0.0085, COPPER, 6, 'fit', false);
  collar(m, mid - 0.205, z1 + 0.13);
  m.tube([[mid + 0.03, z1 + 0.09, by + 0.09], [mid + 0.06, z1 + 0.07, by + 0.17], [x1 - 0.045, z1 + 0.035, h * 0.5], [x1 - 0.035, z1 + 0.012, h - 0.17]], 0.006, DARK, 5);
  // the flue: out of the back of the lid, up, and into the wall
  const [fx, fz, r] = [mid - 0.07, z0 + 0.14, 0.072];
  const zinc = finish('steel', 0x9b9a94, 0.5);
  m.lathe(fx, fz, h - 0.015, [[r + 0.028, 0], [r + 0.026, 0.012], [r + 0.006, 0.02], [r + 0.004, 0.06]], cast, 14);
  const turn = 1.9 - r - 0.02;
  m.tube([[fx, fz, h], ...bend([fx, fz, turn], [0, 0, 1], [0, -1, 0], 0.095, 3), [fx, 0, turn]], r, zinc, 14, 'fit', false);
  for (const y of [h + 0.3, h + 0.56]) hoop(m, fx, fz, y, r + 0.001, 0.006, zinc, 14, 4);
  m.tube([[fx, 0.002, turn], [fx, 0.014, turn]], r + 0.03, zinc, 14);
  m.tube([[fx + r - 0.004, fz, h + 0.16], [fx + r + 0.05, fz, h + 0.16]], 0.006, IRON, 5);
  // flow and return, with red valves, and the pump
  const lagged = finish('smooth', 0x8c4a34, 0.6);
  for (const [i, x] of [x1 - 0.17, x1 - 0.06].entries()) {
    const top = h + 0.34 + i * 0.13;
    pipe(m, [[x, z0 + 0.09, h - 0.02], [x, z0 + 0.09, top], [x, 0, top]], 0.0165, lagged, 8, 0.04);
    m.tube([[x, z0 + 0.09, h + 0.05], [x, z0 + 0.09, h + 0.1]], 0.026, BRASS, 6);
    beam(m, [x, z0 + 0.122, h + 0.075], [x + 0.075, z0 + 0.13, h + 0.09], [0, 0, 1], 0.014, 0.008, finish('smooth', 0xa52f24, 0.4));
    m.tube([[x, z0 + 0.09, h + 0.075], [x, z0 + 0.125, h + 0.075]], 0.009, BRASS, 6);
  }
  const p: P3 = [x1 - 0.17, z0 + 0.09, h + 0.2];
  m.tube([add(p, [0, 0, -0.045]), add(p, [0, 0, 0.045])], 0.034, finish('iron', 0x6b6c66, 0.5), 8);
  m.tube([add(p, [0, 0.01, 0]), add(p, [0, 0.1, 0])], 0.044, finish('smooth', 0x3f5a50, 0.45), 10);
  solid(x0, x1, z0, z1 + 0.03, 0, h - 0.01);
  solid(mid - 0.13, mid + 0.18, z1, d, by - 0.1, by + 0.1);
  solid(fx - r, fx + r, fz - r, fz + r, h, turn + r);
  solid(fx - r, fx + r, 0, fz, turn - r, turn + r);
  solid(x1 - 0.21, x1 - 0.04, z0 + 0.05, z0 + 0.19, h, h + 0.27);
  solid(x1 - 0.19, x1 - 0.04, 0, z0 + 0.11, h + 0.3, h + 0.49);
};

const fuelTank: Maker = ({ m, w, d, h, solid }) => {
  const paint = finish('smooth', 0x6f7b6c, 0.6);
  const edge = finish('smooth', 0x626d60, 0.6);
  const [x0, x1, z0, z1, y0, y1] = [0.05, w - 0.05, 0.05, d - 0.09, 0.2, h - 0.12];
  m.box(x0, x1, z0, z1, y0, y1, paint, { skip: ['b0', 'y0', 'y1'] });
  // welded angle iron round the edges, and a stiffener round its middle
  for (const y of [y0 - 0.004, y1 - 0.045]) m.box(x0 - 0.008, x1 + 0.008, z0, z1 + 0.008, y, y + 0.045, edge, { skip: ['b0', 'y0'], bevel: 0.004, loose: y < h / 2 }); // (the upper one is its lid)
  m.box(x0 - 0.007, x1 + 0.007, z0, z1 + 0.007, (y0 + y1) / 2 - 0.02, (y0 + y1) / 2 + 0.02, edge, { skip: ['b0'], bevel: 0.003, loose: true });
  for (const x of [x0 + 0.03, x1 - 0.09]) for (const z of [z0 + 0.03, z1 - 0.09]) {
    // (feet of angle iron, on plates)
    m.box(x, x + 0.06, z + 0.05, z + 0.058, 0.008, y0, RUST, { skip: ['y0', 'y1'] });
    const side = x < w / 2 ? x : x + 0.052;
    m.box(side, side + 0.008, z, z + 0.05, 0.008, y0, RUST, { skip: ['y0', 'y1', 'b1'] });
    m.box(x - 0.015, x + 0.075, z - 0.01, z + 0.075, 0, 0.008, RUST, { skip: ['y0'] });
  }
  print(m, [x0 + 0.12, z1 + 0.004, y0 + 0.52], [0.16, 0, 0], [0, 0, 0.224], shows('mazout'));
  // the gauge: a clear tube between two elbows, and its scale
  const gx = x1 - 0.16;
  const g = z1 + 0.045;
  for (const y of [y0 + 0.1, y1 - 0.1]) {
    m.tube([[gx, z1, y], [gx, g, y]], 0.013, BRASS, 6);
    m.tube([[gx, g, y - 0.022], [gx, g, y + 0.022]], 0.016, BRASS, 8);
  }
  const level = y0 + 0.1 + (y1 - y0 - 0.2) * 0.62;
  m.tube([[gx, g, y0 + 0.12], [gx, g, level]], 0.0085, finish('smooth', 0x8c3b32, 0.15), 6, 'fit', false);
  m.tube([[gx, g, level], [gx, g, y1 - 0.12]], 0.0085, finish('smooth', 0xc9cdc4, 0.12), 6, 'fit', false);
  print(m, [gx - 0.105, z1 + 0.004, (y0 + y1) / 2 + 0.08], [0.075, 0, 0], [0, 0, 0.175], shows('gauge'));
  // the tap, and the pipe to the boiler: it runs under the floor
  const tx = x0 + 0.2;
  m.tube([[tx, z1 - 0.01, y0 + 0.08], [tx, z1 + 0.06, y0 + 0.08]], 0.015, BRASS, 8);
  m.tube([[tx, z1 + 0.034, y0 + 0.08], [tx, z1 + 0.034, y0 + 0.115]], 0.008, BRASS, 6);
  beam(m, [tx - 0.035, z1 + 0.034, y0 + 0.118], [tx + 0.035, z1 + 0.034, y0 + 0.118], [0, 1, 0], 0.013, 0.009, finish('smooth', 0xa52f24, 0.4));
  m.tube([[tx, z1 + 0.058, y0 + 0.082], [tx, z1 + 0.058, 0]], 0.0085, COPPER, 6, 'fit', false);
  collar(m, tx, z1 + 0.058);
  // filler and breather on the lid
  m.lathe(w * 0.35, d * 0.5, y1, [[0.05, 0], [0.05, 0.05], [0.062, 0.052], [0.062, 0.08], [0, 0.086]], IRON, 10);
  pipe(m, [[w * 0.72, d * 0.35, y1 - 0.01], [w * 0.72, d * 0.35, h - 0.02], [w * 0.72, d * 0.35 + 0.09, h - 0.02], [w * 0.72, d * 0.35 + 0.09, h - 0.07]], 0.016, edge, 7, 0.03);
  solid(x0 - 0.01, x1 + 0.01, z0, z1 + 0.02, y0, y1);
  solid(gx - 0.02, gx + 0.02, z1, g + 0.02, y0 + 0.08, y1 - 0.08);
  for (const x of [x0 + 0.02, x1 - 0.1]) for (const z of [z0 + 0.02, z1 - 0.1]) solid(x, x + 0.08, z, z + 0.08, 0, y0);
};

// ---------------------------------------------------------------- firewood

/**
 * The ends of a neat stack of split logs, filling `outline` (convex, in x
 * and y, counter-clockwise) with their faces at `z`: each log takes the room
 * nearest its middle, which is how split wood settles. `reach`: how far back
 * their sides are drawn; `long`: the same for those at the edge of the stack.
 */
function logEnds({ m, rnd }: Piece, outline: readonly P2[], z: number, size: number, reach: number, long: number): void {
  const [xs, ys] = [outline.map((q) => q[0]), outline.map((q) => q[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  /** How far inside the stack's edge a point is. */
  const inside = (q: P2): number => Math.min(...outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    return ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
  }));
  const sites: P2[] = [];
  for (let j = 0; y0 + (j + 0.5) * size * 0.88 < y1; j++) {
    for (let i = 0; x0 + (i + 0.5) * size < x1 + size; i++) {
      const across = Math.min(x1 - x0 - size * 0.45, (i + (j % 2 ? 0.5 : 1)) * size + (rnd() - 0.5) * size * 0.5);
      const q: P2 = [x0 + across, y0 + (j + 0.5) * size * 0.88 + (rnd() - 0.5) * size * 0.45];
      // (none on top of another at the end of a row)
      if (inside(q) > size * 0.12 && sites.every((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) > size * 0.45)) sites.push(q);
    }
  }
  const woods = [0xf4ead8, 0xe2d2b8, 0xffffff, 0xd6c0a0, 0xe9d3ae];
  for (const s of sites) {
    let poly: P2[] = [...outline];
    for (const o of sites) {
      const [dx, dy] = [o[0] - s[0], o[1] - s[1]];
      const far = Math.hypot(dx, dy);
      // (half way to its neighbour, less the gap between them)
      if (o !== s && far < size * 2.6) poly = clip(poly, (q) => far / 2 - 0.004 - ((q[0] - s[0]) * dx + (q[1] - s[1]) * dy) / far);
    }
    // very short edges are not worth their triangles
    poly = poly.filter((q, i) => Math.hypot(q[0] - poly[(i + 1) % poly.length][0], q[1] - poly[(i + 1) % poly.length][1]) > size * 0.16);
    if (poly.length < 3) continue;
    const c: P2 = [poly.reduce((a, q) => a + q[0], 0) / poly.length, poly.reduce((a, q) => a + q[1], 0) / poly.length];
    const near = Math.min(...poly.map((q, i) => {
      const e = poly[(i + 1) % poly.length];
      return Math.abs((e[0] - q[0]) * (q[1] - c[1]) - (e[1] - q[1]) * (q[0] - c[0])) / Math.hypot(e[0] - q[0], e[1] - q[1]);
    }));
    // a log with room all round is a whole one
    const whole = near > size * 0.38;
    if (whole) poly = Array.from({ length: 8 }, (_, k): P2 => [c[0] + near * 1.06 * Math.cos((k * Math.PI) / 4 + s[0]), c[1] + near * 1.06 * Math.sin((k * Math.PI) / 4 + s[0])]);
    const zf = z - rnd() * 0.035;
    const back = zf - (inside(c) < size * 0.62 ? long : reach);
    // the heart: in the middle of a whole log; of a split one, the corner it was split from
    const start = Math.floor(rnd() * poly.length);
    const heart = whole ? c : poly[start];
    const across = Math.max(...poly.map((q) => Math.hypot(q[0] - heart[0], q[1] - heart[1]))) * 1.02;
    const up = whole ? s[0] * 9 : Math.PI / 2 - Math.atan2(c[1] - heart[1], c[0] - heart[0]);
    const [cs, sn] = [Math.cos(up), Math.sin(up)];
    m.face(poly.map((q): P3 => [q[0], zf, q[1]]), [0, 1, 0], page(woods[Math.floor(rnd() * woods.length)], 0.85), poly.map((q) => {
      const [a, b] = [(q[0] - heart[0]) / across, (q[1] - heart[1]) / across];
      const [u, v] = [a * cs - b * sn, a * sn + b * cs];
      return whole ? spot('round', 0.5 + (s[1] % 0.02 < 0.01 ? u : -u) * 0.47, 0.5 - v * 0.47) : spot('split', 0.5 + u * 0.5, 1 - v * 0.97);
    }), 'fit');
    poly.forEach((q, i) => {
      const e = poly[(i + 1) % poly.length];
      const n: P3 = [e[1] - q[1], 0, q[0] - e[0]];
      const out = n[0] * (q[0] - c[0]) + n[2] * (q[1] - c[1]) < 0 ? add([0, 0, 0], n, -1) : n;
      // (split sides are pale wood, the outside is bark)
      const bark = whole || !(i === start || (i + 1) % poly.length === start);
      const pts: P3[] = [[q[0], zf, q[1]], [e[0], zf, e[1]], [e[0], back, e[1]], [q[0], back, q[1]]];
      const k = (zf - back) / 0.4;
      if (bark) m.face(pts, out, page(0xe8dccb, 0.95), [spot('bark', 0, 0), spot('bark', 1, 0), spot('bark', 1, k), spot('bark', 0, k)], 'fit');
      else m.face(pts, out, finish('wood', 0xb79c7c, 0.9), [[s[0], q[1]], [s[0], q[1] + 0.09], [s[0] + zf - back, q[1] + 0.09], [s[0] + zf - back, q[1]]], 'fit');
    });
  }
}

/** A log lying from `p` to `q`. */
function log(m: RoomMesh, p: P3, q: P3, r: number, sides: number, tint = 0xe8dccb): void {
  const l = unit(sub(q, p));
  const a = unit(cross(l, Math.abs(l[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  const b = cross(a, l);
  const c = Array.from({ length: sides }, (_, i): P2 => [Math.cos((2 * Math.PI * i) / sides), Math.sin((2 * Math.PI * i) / sides)]);
  const way = c.map(([s, t]) => add(add([0, 0, 0], a, s), b, t));
  const k = Math.min(1, Math.hypot(...sub(q, p)) / 0.42);
  way.forEach((d, i) => {
    const e = way[(i + 1) % sides];
    const [u0, u1] = [fold((i / sides) * 4), fold(((i + 1) / sides) * 4)];
    m.face([add(p, d, r), add(p, e, r), add(q, e, r), add(q, d, r)], unit(add(d, e)), page(tint, 0.95), [spot('bark', u0, 0), spot('bark', u1, 0), spot('bark', u1, k), spot('bark', u0, k)], 'fit', null, [], [d, e, e, d]);
  });
  for (const [o, s] of [[p, -1], [q, 1]] as const) m.face(way.map((d) => add(o, d, r)), add([0, 0, 0], l, s), page(0xf4ead8, 0.85), c.map(([s1, t]) => spot('round', 0.5 + s1 * 0.47, 0.5 + t * 0.47)), 'fit');
}

/** What one sees far back between logs. */
const DEEP = finish('smooth', 0x2c241c, 0.95);

const woodStack: Maker = (p) => {
  const { m, w, d, h, solid } = p;
  // two stakes hold the ends; the top dips where logs have been taken
  for (const [x, k] of [[0.035, 1], [w - 0.035, -1]]) m.tube([[x - k * 0.005, d - 0.06, 0], [x, d - 0.055, h * 0.97]], 0.03, OLD, 7);
  const y = 0.05;
  m.box(0.02, w - 0.02, d - 0.14, d - 0.06, 0, y, OLD, { skip: ['y0', 'b0'] });
  m.plane([0.07, d - 0.13, y], [w - 0.14, 0, 0], [0, 0, h * 0.72], [0, 1, 0], DEEP, { layer: 'fit', loose: true });
  for (const [x, out] of [[0.12, -1], [w - 0.12, 1]]) m.plane([x, 0.05, y], [0, d - 0.18, 0], [0, 0, h * 0.74], [out, 0, 0], DEEP, { layer: 'fit', loose: true });
  logEnds(p, [[0.075, y], [w - 0.075, y], [w - 0.075, h * 0.86], [w * 0.7, h * 0.9], [w * 0.36, h * 0.985], [0.075, h * 0.99]], d - 0.005, 0.158, 0.11, d - 0.045);
  solid(0, w * 0.6, 0, d - 0.01, 0, h * 0.97);
  solid(w * 0.6, w, 0, d - 0.01, 0, h * 0.89);
};

const firewood: Maker = (p) => {
  const { m, w, d, h, solid, rnd } = p;
  // one end is built up crosswise, log on log, and holds the rest
  const end = 0.4;
  const r = 0.056;
  const layers = Math.floor((h - 0.06) / (r * 1.9));
  for (let k = 0; k < layers; k++) {
    const y = r + k * r * 1.9;
    const s = r * (0.92 + rnd() * 0.12);
    if (k % 2) for (const x of [w - end + 0.08, w - 0.2, w - 0.075]) log(m, [x + (rnd() - 0.5) * 0.03, 0.03, y], [x + (rnd() - 0.5) * 0.03, d - 0.02 - rnd() * 0.03, y], s, 6);
    else for (const z of [d - 0.1, d * 0.5, 0.1]) log(m, [w - end + 0.005 + rnd() * 0.015, z, y], [w - 0.01 - rnd() * 0.02, z + (rnd() - 0.5) * 0.02, y], s, 6);
  }
  m.plane([w * 0.26, d - 0.15, h * 0.48], [w * 0.74 - end, 0, 0], [0, 0, h * 0.3], [0, 1, 0], DEEP, { layer: 'fit', loose: true });
  m.plane([0.14, d - 0.15, 0], [w - end - 0.14, 0, 0], [0, 0, h * 0.48], [0, 1, 0], DEEP, { layer: 'fit', loose: true });
  logEnds(p, [[0.01, 0.002], [w - end - 0.005, 0.002], [w - end - 0.005, h * 0.97], [w * 0.45, h * 0.94], [w * 0.2, h * 0.8], [0.1, h * 0.55]], d - 0.02, 0.15, 0.12, d - 0.06);
  solid(w - end, w, 0.01, d - 0.01, 0, h - 0.06);
  solid(w * 0.18, w * 0.42, 0.02, d - 0.02, 0, h * 0.86);
  solid(w * 0.42, w - end, 0.02, d - 0.02, 0, h * 0.95);
  solid(0.02, w * 0.18, 0.02, d - 0.02, 0, h * 0.55);
};

// ---------------------------------------------------------------- arak

const copperStill: Maker = ({ m, w, d, h, solid }) => {
  // the hearth: brick, with the pot sunk in its top
  const s = Math.min(0.8, d - 0.06);
  const [x0, z0] = [0.01, (d - s) / 2];
  const [cx, cz, top] = [x0 + s / 2, z0 + s / 2, h * 0.3];
  const front = z0 + s;
  const worn = 0xe9d8c8;
  // the fire hole, its top corners cut off
  const [fw, fh, ch] = [0.15, top * 0.68, 0.06];
  const [l, r] = [s / 2 - fw, s / 2 + fw];
  const [bw, bh] = BRICKS;
  const wall: P2[][] = [
    oblong(0, l, 0, fh - ch),
    [[0, fh - ch], [l, fh - ch], [l + ch, fh], [l + ch, top], [0, top]],
    oblong(r, s, 0, fh - ch),
    [[r, fh - ch], [s, fh - ch], [s, top], [r - ch, top], [r - ch, fh]],
    oblong(l + ch, r - ch, fh, top),
  ];
  const face: [P3, P3, P3, P3] = [[x0, front, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]];
  const [s0, s1, low] = [s / 2 - bw / 2, s / 2 + bw / 2, top - bh / 2];
  const cut = (...to: [number, number, number, number]): P2[][] => wall.map((p) => within(p, ...to)).filter((p) => p.length > 2);
  papered(m, ...face, [...cut(0, s0, 0, top), ...cut(s1, s, 0, top), ...cut(s0, s1, 0, low)], 'brick', BRICKS, [s0, top - bh], worn);
  papered(m, ...face, cut(s0, s1, low, top), 'sooty', [bw, bh / 2], [s0, low], worn);
  for (const [x, out] of [[x0, -1], [x0 + s, 1]] as const) papered(m, [x, out > 0 ? front : z0, 0], [0, -out, 0], [0, 0, 1], [out, 0, 0], [oblong(0, s, 0, top)], 'brick', BRICKS, [0, top - bh], worn, [s, top]);
  // inside it: soot, embers, two logs pushed in
  const soot = finish('smooth', 0x2a211c, 0.95);
  const deep = front - 0.42;
  const hole: P2[] = [[-fw, 0], [-fw, fh - ch], [-fw + ch, fh], [fw - ch, fh], [fw, fh - ch], [fw, 0]];
  hole.slice(1).forEach((q, i) => {
    const p = hole[i];
    m.face([[cx + p[0], front, p[1]], [cx + q[0], front, q[1]], [cx + q[0], deep, q[1]], [cx + p[0], deep, p[1]]], [q[1] - p[1], 0, p[0] - q[0]], soot, [[0, 0], [0.1, 0], [0.1, 0.4], [0, 0.4]], 'fit');
  });
  m.face(hole.map(([x, y]): P3 => [cx + x, deep, y]), [0, 1, 0], finish('glow', 0x120503), hole.map(([x, y]): UV => [x, y]), 'fit');
  embers(m, cx, front - 0.27, 0.002, 0.135, 0.055, 10);
  log(m, [cx - 0.05, front - 0.3, 0.075], [cx - 0.085, front + 0.02, 0.05], 0.034, 6);
  log(m, [cx + 0.06, front - 0.3, 0.07], [cx + 0.045, front + 0.028, 0.045], 0.03, 6, 0xd8c8b4);
  // clay seals the pot into the top of the hearth
  const R = Math.min(0.345, s / 2 - 0.045);
  const clay = [ring(cx, cz, top, s / 2, s / 2, 20, 0.02), ring(cx, cz, top + 0.012, s / 2 - 0.012, s / 2 - 0.012, 20, 0.3), ring(cx, cz, top + 0.03, R + 0.03, R + 0.03, 20), ring(cx, cz, top + 0.024, R - 0.02, R - 0.02, 20)];
  skin(m, clay, finish('lime', 0xcbb596, 0.95), (i, j) => [clay[j][i % 20][0], clay[j][i % 20][1]]);
  // the pot, its seam, its handles
  const pot = h * 0.62;
  const b = top + 0.02;
  turned(m, cx, cz, [[R * 0.95, b], [R, b + 0.05], [R * 1.01, b + 0.14], [R * 0.97, b + 0.24], [R * 0.86, pot - 0.12], [R * 0.68, pot - 0.045], [R * 0.6, pot - 0.02], [R * 0.6, pot]], 20, 'copper', page(0xffffff, 0.3), 4, [0, 1], 1);
  hoop(m, cx, cz, b + 0.155, R + 0.004, 0.007, SEAM, 20, 4);
  for (const q of [-1, 1]) {
    const [hx, hy] = [cx + q * R * 0.85, pot - 0.15];
    m.tube([[hx - q * 0.01, cz - 0.07, hy], [hx + q * 0.075, cz - 0.055, hy + 0.03], [hx + q * 0.075, cz + 0.055, hy + 0.03], [hx - q * 0.01, cz + 0.07, hy]], 0.011, finish('brass', 0x80573f, 0.35), 6, 'fit', false);
  }
  // dough packed round the joint, so no steam is lost
  hoop(m, cx, cz, pot + 0.004, R * 0.6, 0.02, DOUGH, 16, 5);
  // the head: an onion that draws out into the pipe
  const H = h - 0.075;
  const o = H - pot;
  turned(m, cx, cz, [[R * 0.57, 0.012], [R * 0.6, 0.03], [R * 0.5, 0.075], [R * 0.56, o * 0.3], [R * 0.68, o * 0.46], [R * 0.66, o * 0.62], [R * 0.45, o * 0.79], [0.055, o * 0.92], [0.044, o]].map(([a, y]): P2 => [a, pot + y]), 20, 'copper', page(0xffffff, 0.3), 4, [0, 1], 1);
  // (the pipe narrows all the way down to the barrel)
  const bones: P3[] = [[cx, cz, H - 0.01], [cx + 0.04, cz, H + 0.034], [cx + 0.13, cz, H + 0.03], [cx + 0.28, cz, H - 0.06], [w + 0.015, cz, h * 0.6]];
  const lead: P3[] = [[0, 0, 0.09], [0.08, 0, 0.02], [0.13, 0, -0.04], [0.16, 0, -0.13], [0.2, 0, -0.27]];
  const steps = 11;
  const neck = Array.from({ length: steps + 1 }, (_, i): P3 => {
    // a smooth curve through the bones, each with the way it leads there
    const k = Math.min(bones.length - 2, Math.floor((i * (bones.length - 1)) / steps));
    const t = (i * (bones.length - 1)) / steps - k;
    const [a0, a1, b0, b1] = [2 * t ** 3 - 3 * t * t + 1, 3 * t * t - 2 * t ** 3, t ** 3 - 2 * t * t + t, t ** 3 - t * t];
    return [0, 1, 2].map((e) => a0 * bones[k][e] + a1 * bones[k + 1][e] + b0 * lead[k][e] + b1 * lead[k + 1][e]) as unknown as P3;
  });
  const rows = neck.map((p, i) => {
    const e = unit(sub(neck[Math.min(steps, i + 1)], neck[Math.max(0, i - 1)]));
    const v: P3 = [-e[2], 0, e[0]];
    const r = 0.044 - (0.023 * i) / steps;
    return Array.from({ length: 10 }, (_, k): P3 => add(add(p, [0, 1, 0], -r * Math.cos((k * Math.PI) / 5)), v, r * Math.sin((k * Math.PI) / 5)));
  });
  skin(m, rows, page(0xffffff, 0.3), (i, j) => spot('copper', fold(i / 5 + 0.3), j / steps));
  hoop(m, cx, cz, H - 0.012, 0.046, 0.007, SEAM, 12, 4);
  solid(x0, x0 + s, z0, front, 0, top);
  solid(cx - R * 0.9, cx + R * 0.9, cz - R * 0.9, cz + R * 0.9, top, pot);
  solid(cx - R * 0.6, cx + R * 0.6, cz - R * 0.6, cz + R * 0.6, pot, H);
  solid(cx, cx + 0.3, cz - 0.035, cz + 0.035, H - 0.06, h);
  solid(cx + 0.3, w, cz - 0.03, cz + 0.03, h * 0.58, h * 0.86);
};

/** A heap of embers: grey ash with the fire showing through it, hottest in the middle. */
function embers(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, n = 22): void {
  const chance = (i: number, j: number): number => Math.abs(Math.sin(i * 12.9 + j * 78.2) * 43758.5) % 1;
  const heap = [[1, 0], [0.92, 0.2], [0.8, 0.42], [0.66, 0.62], [0.5, 0.79], [0.33, 0.91], [0.15, 0.98], [0, 1]].map(([a, b], j) =>
    ring(0, 0, 0, 1, 1, n).map((p, i): P3 => {
      const lump = 0.82 + 0.34 * chance(i % n, j);
      return [x + p[0] * r * a * lump, z + p[1] * r * a * lump, y + h * b * (j < 7 ? lump : 1)];
    }));
  // 0: ash, then hotter and hotter
  const looks = [finish('smooth', 0x3d3631, 0.95), ...[0x160603, 0x2a0c04, 0x421605, 0x602407].map((c) => finish('glow', c))];
  const heat = (i: number, j: number): number => (chance(i + 40, j + 9) > 0.25 + 0.12 * j ? 0 : 1 + Math.min(3, Math.floor(chance(i + 7, j + 3) * (1.6 + 0.45 * j))));
  looks.forEach((f, k) => skin(m, heap, f, (i, j) => [i * 0.1, j * 0.1], (i, j) => heat(i, j) !== k));
}

const coolingBarrel: Maker = ({ m, w, d, h, solid }) => {
  const [cx, cz] = [w / 2, d * 0.43];
  const R = Math.min(w, d * 1.1) * 0.43;
  // it stands on two blocks, high enough for a bottle under the spout
  const foot = h * 0.29;
  const feet = [cx - R * 0.78, cx + R * 0.78 - 0.13];
  for (const x of feet) m.box(x, x + 0.13, cz - R * 0.8, cz + R * 0.75, 0, foot, finish('slab', 0xb5aa96, 0.95), { skip: ['y0', 'b0'], bevel: 0.01, uv0: [x, 0.42] });
  const staves = 18;
  const tone = [0x8a6a4a, 0x7d5f42, 0x947353, 0x84664a, 0x78593c];
  const T = h - 0.05 - foot;
  const out = (t: number): number => R * (0.9 + 0.1 * Math.sin(Math.PI * t));
  const dir = Array.from({ length: staves }, (_, i): P3 => [Math.cos((2 * Math.PI * i) / staves), Math.sin((2 * Math.PI * i) / staves), 0]);
  const at = (i: number, r: number, y: number): P3 => add([cx, cz, y], dir[i % staves], r);
  const cuts = [0, 0.32, 0.68, 1];
  const wide = (2 * Math.PI * R) / staves;
  for (let i = 0; i < staves; i++) {
    const f = finish('wood', tone[(i * 7) % 5], 0.8);
    const [u, v] = [i * 0.31, i * 0.13];
    const face = (r0: number, y0: number, r1: number, y1: number, s: number): void => {
      const n = [i, i + 1].map((k) => add([0, 0, 0], dir[k % staves], s));
      m.face([at(i, r0, y0), at(i + 1, r0, y0), at(i + 1, r1, y1), at(i, r1, y1)], unit(add(n[0], n[1])), f, [[y0 + u, v], [y0 + u, v + wide], [y1 + u, v + wide], [y1 + u, v]], 'fit', null, [], [n[0], n[1], n[1], n[0]]);
    };
    cuts.slice(1).forEach((t, k) => face(out(cuts[k]), foot + T * cuts[k], out(t), foot + T * t, 1));
    const rim = out(1);
    face(rim - 0.026, foot + T - 0.14, rim - 0.026, foot + T, -1);
    m.face([at(i, rim, foot + T), at(i + 1, rim, foot + T), at(i + 1, rim - 0.026, foot + T), at(i, rim - 0.026, foot + T)], [0, 0, 1], f, [[0, 0], [wide, 0], [wide, 0.026], [0, 0.026]], 'fit');
  }
  for (const t of [0.05, 0.3, 0.68, 0.93]) {
    const [r0, r1] = [out(t - 0.03), out(t + 0.03)];
    m.lathe(cx, cz, foot + T * t, [[r0 + 0.005, -0.019], [r1 + 0.005, 0.018], [r1, 0.019]], finish('iron', 0x4c453e, 0.7), staves);
  }
  // water, and the top turn of the coil going down into it
  const wet = foot + T - 0.085;
  disc(m, cx, cz, wet, R * 0.9 - 0.022, 14, finish('smooth', 0x39443f, 0.06));
  const q = R * 0.63;
  const coil = Array.from({ length: 15 }, (_, k): P3 => {
    const a = Math.PI + (k / 14) * 1.9 * Math.PI;
    return [cx + q * Math.cos(a), cz + q * Math.sin(a), wet + 0.035 - k * 0.0034];
  });
  m.tube([[-0.015, cz, wet + 0.12], [cx - R * 0.98, cz, wet + 0.108], [cx - R * 0.8, cz + 0.004, wet + 0.085], [cx - q - 0.012, cz + 0.02, wet + 0.05], ...coil.slice(1)], 0.0145, COPPER, 7);
  // the spout, low in front, a bottle filling under it through a funnel
  const sy = foot + T * 0.14;
  const front = cz + out(0.14);
  m.tube([[cx, front - 0.01, sy], [cx, front + 0.055, sy], [cx, front + 0.085, sy - 0.02], [cx, front + 0.09, sy - 0.055]], 0.011, COPPER, 7);
  m.tube([[cx, front - 0.004, sy], [cx, front + 0.008, sy]], 0.026, BRASS, 8);
  const [br, bh] = [0.044, sy - 0.066];
  m.lathe(cx, front + 0.09, 0, [[br, 0], [br, bh * 0.55], [br * 0.4, bh * 0.75], [br * 0.34, bh * 0.97], [br * 0.42, bh * 0.975], [br * 0.42, bh]], finish('smooth', 0x545f4c, 0.1), 10);
  m.lathe(cx, front + 0.09, sy - 0.1, [[0.011, -0.02], [0.013, 0], [0.037, 0.036], [0.034, 0.036], [0.01, 0.002]], finish('steel', 0xa9a69c, 0.4), 10);
  solid(cx - R * 0.72, cx + R * 0.72, cz - R * 0.95, cz + R * 0.95, foot, foot + T);
  solid(cx - R * 0.95, cx + R * 0.95, cz - R * 0.72, cz + R * 0.72, foot, foot + T);
  for (const x of feet) solid(x, x + 0.13, cz - R * 0.8, cz + R * 0.75, 0, foot);
  solid(cx - 0.045, cx + 0.045, front, front + 0.135, 0, sy + 0.01);
  solid(0, cx - R * 0.8, cz - 0.02, cz + 0.02, wet + 0.09, wet + 0.15);
};

/** Outline of a glass balloon below its neck, and how wide it is at a part of its height. */
const BALLOON: P2[] = [[0.72, 0], [0.92, 0.1], [1, 0.32], [0.98, 0.55], [0.84, 0.76], [0.56, 0.92], [0.26, 1]];
const girth = (t: number): number => {
  const i = Math.max(0, BALLOON.findIndex((p) => p[1] >= t) - 1);
  const [p, q] = [BALLOON[i], BALLOON[i + 1]];
  return p[0] + ((q[0] - p[0]) * (t - p[1])) / (q[1] - p[1]);
};

/** A demijohn: a glass balloon, in a basket up to `woven` of its body (0: none). */
function demijohn(m: RoomMesh, x: number, z: number, r: number, h: number, glass: Finish, woven: number, plug: Finish, label?: Place): void {
  const n = 12;
  const body = h * 0.74;
  const start = woven ? woven - 0.04 : 0;
  // (the glass stands inside its basket)
  const g = r * (woven ? 0.93 : 1);
  const shoulders = BALLOON.filter((p) => p[1] > start + 0.03).map((p): P2 => [p[0] * g, p[1] * body]);
  m.lathe(x, z, 0, [[girth(start) * g, start * body], ...shoulders, [r * 0.17, body + (h - body) * 0.45], [r * 0.165, h - 0.045], [r * 0.215, h - 0.04], [r * 0.215, h - 0.022], [r * 0.15, h - 0.02]], glass, n);
  m.lathe(x, z, h - 0.03, [[r * 0.13, 0], [r * 0.16, 0.03], [r * 0.12, 0.034], [0, 0.034]], plug, 8);
  if (label) wrap(m, x, z, girth(0.5) * g + 0.004, body * 0.36, body * 0.36 + 0.1, shows(label), -0.42, 0.84, 3);
  if (!woven) return;
  const list: P2[] = [...BALLOON.filter((p) => p[1] < woven - 0.03), [girth(woven), woven]];
  skin(m, list.map(([a, b]) => ring(x, z, b * body, a * r, a * r, n)), page(), (i, j) => spot('wicker', i % 2, 1 - list[j][1] / woven));
  const cane = finish('wood', 0x977a56, 0.8);
  const [a, y] = [girth(woven) * r, woven * body];
  hoop(m, x, z, y, a - 0.004, 0.012, cane, n, 5);
  for (const s of [-1, 1]) m.tube([[x + s * a * 0.94, z - 0.05, y - 0.01], [x + s * (a + 0.004), z - 0.045, y + 0.045], [x + s * (a + 0.012), z, y + 0.066], [x + s * (a + 0.004), z + 0.045, y + 0.045], [x + s * a * 0.94, z + 0.05, y - 0.01]], 0.0095, cane, 5, 'fit', false);
}

const demijohns: Maker = ({ m, w, d, h, solid }) => {
  const r = Math.min(d / 2 - 0.02, w / 6.4);
  const cork = finish('lime', 0xb08e62, 0.95);
  const xs = [r + 0.01, w * 0.505, w - r - 0.01];
  demijohn(m, xs[0], d / 2, r, h, finish('smooth', 0x3a4433, 0.07), 0.66, cork);
  // the middle one has lost its basket
  demijohn(m, xs[1], d / 2 - 0.02, r * 0.93, h * 0.92, finish('smooth', 0x4b5743, 0.07), 0, cork, 'label7');
  demijohn(m, xs[2], d / 2 + 0.01, r, h * 0.97, finish('smooth', 0x575340, 0.07), 0.78, finish('cloth', 0xb9a98a));
  for (const x of xs) {
    solid(x - r * 0.88, x + r * 0.88, d / 2 - r * 0.88, d / 2 + r * 0.88, 0, h * 0.58);
    solid(x - r * 0.3, x + r * 0.3, d / 2 - r * 0.3, d / 2 + r * 0.3, h * 0.58, h);
  }
};

// ---------------------------------------------------------------- the bakery

/** A round of flat bread, or a manousheh: 52 triangles at 18 sides. */
function flatBread(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, place: Place, n = 18, colour = 0xffffff, turn = 0): void {
  skin(m, [ring(x, z, y, r * 0.95, r * 0.95, n), ring(x, z, y + h * 0.6, r, r, n)], page(mixed(colour, 0xe6d2ae), 0.9), () => spot(place, 0.5, 0.03));
  // (one flat face, lit as if it swelled)
  const c = ring(0, 0, 0, 1, 1, n);
  const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
  m.face(c.map((p) => [x + p[0] * r, z + p[1] * r, y + h * 0.6]), [0, 0, 1], page(colour, 0.85), c.map((p) => spot(place, 0.5 + 0.49 * (p[0] * cs - p[1] * sn), 0.5 + 0.49 * (p[0] * sn + p[1] * cs))), 'fit', null, [], c.map((p) => unit([p[0] * 0.5, p[1] * 0.5, 1])));
}

/** A ball of dough settling under its own weight. `rows`: its rings, as angles above its middle. */
function doughBall(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, n = 12, rows = [-0.44, 0.4, 0.95]): void {
  dome(m, x, z, y + h * 0.3, r, h * 0.7, n, DOUGH, rows);
}

const breadOven: Maker = ({ m, w, d, h, solid }) => {
  const f = d - 0.3;
  const cx = w / 2;
  const [hearth, spring, crown] = [0.95, 1.06, 1.3];
  const half = 0.45;
  const side = h - 0.32;
  const old = 0xf0e2d2;
  // the front rises in a flat curve; the mouth is an arch in the middle of it
  const top = (x: number): number => side + (h - side) * Math.max(0, 1 - ((x - cx) / (cx + 0.12)) ** 2) ** 0.65;
  const mouth = (x: number): number => spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - ((x - cx) / half) ** 2));
  const n = 10;
  const across = Array.from({ length: n + 1 }, (_, i) => cx - half * Math.cos((Math.PI * i) / n));
  const outer = [0, 0.28, 0.56].map((x) => (x * (cx - half)) / 0.85);
  const xs = [...outer, ...across, ...outer.map((x) => w - x).reverse()];
  const wall = xs.slice(1).map((x1, i): P2[] => {
    const x0 = xs[i];
    const open = x0 > cx - half - 1e-6 && x1 < cx + half + 1e-6;
    return [[x0, open ? mouth(x0) : hearth], [x1, open ? mouth(x1) : hearth], [x1, top(x1)], [x0, top(x0)]];
  });
  const [bw, bh] = BRICKS;
  const face: [P3, P3, P3, P3] = [[0, f, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]];
  papered(m, ...face, wall, 'brick', BRICKS, [cx - bw / 2, h - bh], old, [w, h]);
  // years of smoke over the mouth
  const smoke = wall.map((q) => within(q, cx - bw / 2, cx + bw / 2, h - bh / 2, h)).filter((q) => q.length > 2);
  papered(m, [0, f + 0.005, 0], face[1], face[2], face[3], smoke, 'sooty', [bw, bh / 2], [cx - bw / 2, h - bh / 2], old);
  // the arch: bricks on edge, standing a little proud, blackest at the top
  const stones = 15;
  const z = f + 0.022;
  const arc = (a: number, r: number): P2 => [cx - (half + r) * Math.cos(a), spring + (crown - spring + r) * Math.sin(a)];
  for (let i = 0; i < stones; i++) {
    const [a0, a1] = [(Math.PI * i) / stones + 0.012, (Math.PI * (i + 1)) / stones - 0.012];
    const q = [arc(a0, -0.004), arc(a1, -0.004), arc(a1, 0.115), arc(a0, 0.115)];
    const shade = (1 - 0.62 * Math.sin((a0 + a1) / 2) ** 3) * (0.86 + 0.07 * ((i * 7) % 3));
    const look = page([0xf0, 0xdc, 0xc8].reduce((s, c) => (s << 8) | Math.round(c * shade), 0));
    // (each shows one whole brick of the print)
    const row = (i * 3) % 8;
    const [s0, t0] = [row % 2 ? 0.02 + 1 / 6 : 0.02, row / 8 + 0.014];
    const uv = [spot('brick', s0, t0 + 0.1), spot('brick', s0, t0), spot('brick', s0 + 0.29, t0), spot('brick', s0 + 0.29, t0 + 0.1)];
    m.face(q.map(([x, y]): P3 => [x, z, y]), [0, 1, 0], look, uv, 'fit');
    const c: P2 = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
    q.forEach((a, k) => {
      const b = q[(k + 1) % 4];
      const e: P2 = [b[1] - a[1], a[0] - b[0]];
      const s = Math.sign(e[0] * (a[0] - c[0]) + e[1] * (a[1] - c[1]));
      m.face([[a[0], z, a[1]], [b[0], z, b[1]], [b[0], f, b[1]], [a[0], f, a[1]]], [e[0] * s, 0, e[1] * s], look, [uv[0], uv[1], spot('brick', s0 + 0.03, t0), spot('brick', s0 + 0.03, t0 + 0.1)], 'fit');
    });
  }
  // below the spring of the arch, one brick upright each side
  for (const [x0, x1] of [[cx - half - 0.115, cx - half + 0.004], [cx + half - 0.004, cx + half + 0.115]]) {
    const brick = shows('brick', 0xe0ccb8, 0.95, [0.03, 0.014, 0.2, 0.112]);
    print(m, [x0, z, hearth], [x1 - x0, 0, 0], [0, 0, spring - 0.003 - hearth], brick);
    print(m, [x0, f, hearth], [0, z - f, 0], [0, 0, spring - 0.003 - hearth], brick);
    print(m, [x1, z, hearth], [0, f - z, 0], [0, 0, spring - 0.003 - hearth], brick);
  }
  // the way in: brick floor, sooty vault, and at the far end the glow of the fire
  const ends = [f, f - 0.34, f - 1.05];
  const vault: P2[] = [[cx - half, hearth], ...across.map((x): P2 => [x, mouth(x)]), [cx + half, hearth]];
  [0x6a4c3c, 0x8a6450].forEach((c, k) => {
    vault.slice(1).forEach((q, i) => {
      const p = vault[i];
      m.face([[p[0], ends[k], p[1]], [q[0], ends[k], q[1]], [q[0], ends[k + 1], q[1]], [p[0], ends[k + 1], p[1]]], [q[1] - p[1], 0, p[0] - q[0]], finish('smooth', c, 0.95), [[0, 0], [0.1, 0], [0.1, 0.4], [0, 0.4]], 'fit');
    });
  });
  papered(m, [cx - half, f, hearth], [1, 0, 0], [0, -1, 0], [0, 0, 1], [oblong(0, half * 2, 0, 1.05)], 'brick', BRICKS, [0, 0], 0x9a8474);
  m.face(vault.map(([x, y]): P3 => [x, ends[2], y]), [0, 1, 0], finish('glow', 0x140603), vault.map(([x, y]): UV => [x, y]), 'fit');
  // (rings one before the other, hotter and hotter: together they fade out smoothly)
  const fire = cx - 0.2;
  const rings = 24;
  for (let i = 0; i < rings; i++) {
    const [k, big] = [(i + 1) / rings, 1 - i / rings];
    const colour = (Math.round(20 + 80 * k ** 1.7) << 16) | (Math.round(6 + 26 * k ** 2) << 8) | Math.round(3 + 4 * k);
    const half = Array.from({ length: 13 }, (_, j): P2 => [fire + (j < 7 ? 0.24 : 0.42) * big * Math.cos((Math.PI * (12 - j)) / 12), hearth + 0.25 * big * Math.sin((Math.PI * j) / 12)]);
    m.face(half.map(([x, y]): P3 => [x, ends[2] + 0.0015 * (i + 1), y]), [0, 1, 0], finish('glow', colour), half.map(([x, y]): UV => [x, y]), 'fit');
  }
  // flames over the logs, one brighter tongue in the other, licking towards the draught
  const lick = Array.from({ length: 9 }, (_, i): P2 => [Math.sin(Math.PI * (0.12 + (0.88 * i) / 8) ** 0.65) ** 1.25, i / 8]);
  for (const [x, back, wide, high, sway] of [[-0.36, 0.95, 0.034, 0.12, 0.02], [-0.29, 0.9, 0.045, 0.19, 0.04], [-0.24, 0.97, 0.04, 0.15, 0.01], [-0.19, 0.93, 0.042, 0.21, 0.035], [-0.12, 0.9, 0.036, 0.14, 0.03], [-0.32, 0.77, 0.028, 0.09, 0.02], [-0.16, 0.74, 0.03, 0.1, 0.025], [-0.06, 0.86, 0.026, 0.08, 0.02]]) {
    for (const [size, colour] of [[1, 0x5e1a05], [0.74, 0x8c3a0c], [0.46, 0xc07a2c]]) {
      const p = [...lick, ...lick.slice(0, -1).reverse().map(([a, t]): P2 => [-a, t])];
      const at = ([a, t]: P2): P3 => [cx + x + a * wide * size + sway * t * t + 0.008 * Math.sin(6 * t + x * 50), f - back + 0.006 * (1 - size), hearth + 0.035 + t * high * size];
      m.face(p.map(at), [0, 1, 0], finish('glow', colour), p.map(([a, t]): UV => [a, t]), 'fit');
    }
  }
  m.lamp([cx - 0.22, f - 0.72, hearth + 0.2], 3, 0xff7a30);
  // two split logs burning on it
  log(m, [cx - 0.38, f - 0.92, hearth + 0.05], [cx - 0.06, f - 0.72, hearth + 0.11], 0.036, 7, 0x6a5a50);
  log(m, [cx - 0.36, f - 0.68, hearth + 0.06], [cx - 0.12, f - 0.94, hearth + 0.12], 0.03, 7, 0x7a685c);
  embers(m, cx - 0.22, f - 0.8, hearth + 0.003, 0.2, 0.075);
  // two breads near the front, rising
  for (const [x, q] of [[cx + 0.16, f - 0.34], [cx + 0.2, f - 0.68]]) flatBread(m, x, q, hearth + 0.003, 0.125, 0.035, 'bread', 18, 0xf6e6cc);
  // the stone shelf the breads are pulled out on to
  const under = hearth - 0.075;
  m.box(0, w, f, d, under, hearth, finish('slab', 0xcfc4ae, 0.6), { bevel: 0.008, skip: ['b0'] });
  // under it white tiles on a dark plinth, two brick piers, an iron door for the ashes
  m.plane([0, f - 0.02, 0.1], [w, 0, 0], [0, 0, under - 0.1], [0, 1, 0], finish('glaze', 0xe6e2d6), { layer: 'fit' });
  m.plane([0, f - 0.045, 0], [w, 0, 0], [0, 0, 0.1], [0, 1, 0], finish('smooth', 0x3c3733, 0.7), { layer: 'fit' });
  const piers = [0.22, w - 0.47];
  for (const x of piers) {
    const zf = d - 0.05;
    const up: P2 = [0, under - bh * 2];
    papered(m, [x, zf, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [oblong(0, 0.25, 0, under)], 'brick', BRICKS, up, old);
    papered(m, [x, f - 0.05, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [oblong(0, 0.3, 0, under)], 'brick', BRICKS, up, 0xe4d4c4);
    papered(m, [x + 0.25, zf, 0], [0, -1, 0], [0, 0, 1], [1, 0, 0], [oblong(0, 0.3, 0, under)], 'brick', BRICKS, up, 0xe4d4c4);
  }
  const [ax0, ax1, ay0, ay1] = [cx - 0.2, cx + 0.2, 0.3, 0.6];
  m.box(ax0 - 0.03, ax1 + 0.03, f - 0.02, f - 0.008, ay0 - 0.03, ay1 + 0.03, IRON, { skip: ['b0'], bevel: 0.003 });
  m.box(ax0, ax1, f - 0.008, f + 0.008, ay0, ay1, finish('iron', 0x4b4843, 0.6), { skip: ['b0'], bevel: 0.005 });
  for (const y of [ay0 + 0.05, ay1 - 0.09]) m.box(ax0 - 0.02, ax0 + 0.13, f + 0.008, f + 0.015, y, y + 0.035, IRON, { skip: ['b0'] });
  m.tube([[ax1 - 0.05, f + 0.006, 0.42], [ax1 - 0.05, f + 0.035, 0.43], [ax1 - 0.05, f + 0.035, 0.5], [ax1 - 0.05, f + 0.006, 0.51]], 0.008, STEEL, 6, 'fit', false);
  // the iron shutter, taken off and leant beside the mouth
  const sx = cx + half + 0.15;
  const wide = Math.min(0.78, w - sx - 0.02);
  const lean: P3 = unit([0, -0.16, 1]);
  const shape: P2[] = [[0, 0], [wide, 0], ...Array.from({ length: 9 }, (_, k): P2 => [wide / 2 + (wide / 2) * Math.cos((Math.PI * k) / 8), 0.09 + 0.23 * Math.sin((Math.PI * k) / 8)])];
  m.plate([sx, f + 0.07, hearth], [1, 0, 0], lean, shape, 0.01, finish('iron', 0x504a44, 0.6));
  const on = (x: number, y: number, out: number): P3 => add(add([sx + x, f + 0.07, hearth], lean, y), [0, 1, 0.16], out);
  beam(m, on(0.05, 0.05, 0.005), on(wide - 0.05, 0.05, 0.005), lean, 0.03, 0.008, IRON);
  for (const x of [wide * 0.3, wide * 0.7]) m.tube([on(x, 0.1, 0), on(x, 0.105, 0.04), on(x, 0.195, 0.04), on(x, 0.2, 0)], 0.009, HANDLE, 6, 'fit', false);
  // a dial that says how hot it is
  dialAt(m, cx - half - 0.3, f, 1.17, 0.065, 'dialHot', BRASS);
  // the front wall is a brick thick and stands above the dome behind it
  const lime = finish('lime', 0xe4dccb);
  const back = f - 0.13;
  const low = side - 0.06;
  const behind = (x: number): number => (x < 1e-6 || x > w - 1e-6 ? low : top(x) - 0.06);
  xs.slice(1).forEach((x1, i) => {
    const x0 = xs[i];
    m.face([[x0, f, top(x0)], [x1, f, top(x1)], [x1, back, top(x1)], [x0, back, top(x0)]], [top(x0) - top(x1), 0, x1 - x0], page(old), [spot('brick', fold(x0 / bw), 0.01), spot('brick', fold(x1 / bw), 0.01), spot('brick', fold(x1 / bw), 0.115), spot('brick', fold(x0 / bw), 0.115)], 'fit');
    m.face([[x0, back, low - 0.02], [x1, back, low - 0.02], [x1, back, top(x1)], [x0, back, top(x0)]], [0, -1, 0], lime, [[x0, 0], [x1, 0], [x1, 0.1], [x0, 0.1]], 'fit');
  });
  const cols = Array.from({ length: 9 }, (_, i) => (w * i) / 8);
  m.sheet([0, 0.3, 0.62, 0.86, 1].map((t) => cols.map((x): P3 => [x, back * (1 - t), low + (behind(x) - low) * (1 - 0.55 * t * t)])), () => [0, 0, 1], lime, 'fit');
  for (const [x, out] of [[0, -1], [w, 1]] as const) {
    m.plane([x, 0, 0.1], [0, f - 0.02, 0], [0, 0, low - 0.1], [out, 0, 0], lime, { layer: 'fit' });
    print(m, [x, out > 0 ? f : back, low], [0, out > 0 ? back - f : f - back, 0], [0, 0, top(x) - low], shows('brick', old, 0.95, [0.02, 0.2, 0.22, 0.2 + (top(x) - low) / bh]));
    m.plane([x, 0, 0], [0, f - 0.045, 0], [0, 0, 0.1], [out, 0, 0], finish('lime', 0x8d8578), { layer: 'fit' });
  }
  // (the way in is real: a drone can put its nose in it)
  solid(0, w, 0, f, 0, hearth);
  solid(0, w, f, d, under, hearth);
  solid(0, cx - half, 0, f, hearth, side);
  solid(cx + half, w, 0, f, hearth, side);
  solid(cx - half, cx + half, 0, ends[2], hearth, side);
  solid(cx - half, cx + half, ends[2], f, crown - 0.03, side + 0.12);
  solid(w * 0.12, w * 0.88, 0, f, side, side + 0.13);
  solid(w * 0.25, w * 0.75, d * 0.3, f, side + 0.13, h - 0.02);
  solid(sx, sx + wide, f, f + 0.1, hearth, hearth + 0.31);
  for (const x of piers) solid(x, x + 0.25, f, d - 0.05, 0, under);
};

const ovenHood: Maker = ({ m, w, d, h, solid }) => {
  const lime = finish('lime', 0xe6dfcf);
  const soot = finish('lime', 0x4a4038, 1);
  const lip = 0.15;
  const [fw, fd] = [0.42, 0.36];
  const up = h * 0.62;
  const [cx, t] = [w / 2, 0.045];
  // a straight apron, three leaning sides, then the flue; the inside is black with soot
  for (const [g, f, way] of [[0, lime, 1], [t, soot, -1]] as const) {
    // (left, right, front, height)
    const l = [[g, w - g, d - g, 0], [g, w - g, d - g, lip], [cx - fw / 2 + g, cx + fw / 2 - g, fd - g, up], [cx - fw / 2 + g, cx + fw / 2 - g, fd - g, h]];
    for (let k = 0; k < 3; k++) {
      const [[a0, a1, b, y0], [c0, c1, e, y1]] = [l[k], l[k + 1]];
      const sides: [P3[], P3][] = [
        [[[a0, b, y0], [a1, b, y0], [c1, e, y1], [c0, e, y1]], [0, y1 - y0, b - e]],
        [[[a0, 0, y0], [a0, b, y0], [c0, e, y1], [c0, 0, y1]], [y0 - y1, 0, c0 - a0]],
        [[[a1, 0, y0], [a1, b, y0], [c1, e, y1], [c1, 0, y1]], [y1 - y0, 0, a1 - c1]],
      ];
      for (const [p, out] of sides) {
        // each side has its own place on the picture of the light, laid out as it lies
        const u = unit(sub(p[1], p[0]));
        const v = unit(cross(cross(u, sub(p[3], p[0])), u));
        const at = p.map((q): UV => [dot(sub(q, p[0]), u), dot(sub(q, p[0]), v)]);
        const size: P2 = [Math.max(...at.map((q) => q[0])), Math.max(...at.map((q) => q[1]))];
        const lit = way > 0 && Math.min(...size) > 0.24 ? m.chart(...size) : null;
        m.face(p, unit(add([0, 0, 0], out, way)), f, at, 'fit', lit, lit === null ? [] : at);
      }
    }
  }
  // its edge below, with the iron angle that carries it, and small mouldings where it changes
  m.plane([0, d - t, 0], [w, 0, 0], [0, t, 0], [0, 0, -1], lime, { layer: 'fit' });
  for (const x of [0, w - t]) m.plane([x, 0, 0], [t, 0, 0], [0, d - t, 0], [0, 0, -1], lime, { layer: 'fit' });
  const path: P3[] = [[0, 0, 0], [0, d, 0], [w, d, 0], [w, 0, 0]];
  m.moulding([[0.002, -0.004], [0.011, -0.004], [0.011, 0.032], [0.002, 0.032]], path, 1, finish('iron', 0x4a4138, 0.7));
  m.moulding([[0, lip - 0.03], [0.012, lip - 0.026], [0.018, lip - 0.008], [0.014, lip + 0.006], [-0.006, lip + 0.02]], path, 1, lime, { smooth: true });
  const around: P3[] = [[cx - fw / 2, 0, 0], [cx - fw / 2, fd, 0], [cx + fw / 2, fd, 0], [cx + fw / 2, 0, 0]];
  m.moulding([[-0.004, up - 0.03], [0.014, up - 0.01], [0.014, up + 0.02], [0, up + 0.032]], around, 1, lime, { smooth: true });
  // a stair of boxes follows its slope; under it is open
  solid(0, w, d - t, d, 0, lip);
  for (const x of [0, w - t]) solid(x, x + t, 0, d, 0, lip);
  const steps = 5;
  for (let k = 0; k < steps; k++) {
    const q = (k + 0.5) / steps;
    const x = (cx - fw / 2) * q;
    solid(x, w - x, 0, d + (fd - d) * q, lip + ((up - lip) * k) / steps, lip + ((up - lip) * (k + 1)) / steps);
  }
  solid(cx - fw / 2, cx + fw / 2, 0, fd, up, h);
};

const peels: Maker = ({ m, w, d, h, solid }) => {
  const list: [number, number, number, number, number, Finish][] = [
    [w * 0.33, h, 0.31, 0.44, 0.015, finish('wood', 0xb79f7e, 0.75)],
    [w * 0.76, h * 0.9, 0.2, 0.52, -0.01, finish('wood', 0xa18968, 0.75)],
  ];
  list.forEach(([x, tall, wide, blade, tip, f], k) => {
    const foot: P3 = [x, d - 0.018 - k * 0.012, 0.002];
    const head: P3 = [x + tip, 0.02, tall];
    const v = unit(sub(head, foot));
    const start = Math.hypot(...sub(head, foot)) - blade;
    // (this way round the face of the board is towards you)
    const u: P3 = unit(cross([0, 1, 0], v));
    // the board: shoulders at the handle, a round or a square nose worn thin
    const nose: P2[] = k ? [[blade - 0.03, wide / 2], [blade, wide / 2 - 0.03], [blade, -wide / 2 + 0.03], [blade - 0.03, -wide / 2]] : Array.from({ length: 9 }, (_, i): P2 => [blade - 0.13 + 0.13 * Math.sin((Math.PI * i) / 8), (wide / 2) * Math.cos((Math.PI * i) / 8)]);
    const o = add(foot, v, start);
    m.plate(o, v, u, [[0, 0.02], [0.07, wide / 2], ...nose, [0.07, -wide / 2], [0, -0.02]], 0.014, f);
    m.tube([foot, add(o, v, 0.02)], 0.0155, f, 8);
    // where the handle runs on over the board
    beam(m, add(add(o, v, -0.03), [0, 1, 0], 0.012), add(add(o, v, 0.17), [0, 1, 0], 0.012), [1, 0, 0], 0.03, 0.018, f);
    solid(x - 0.02, x + 0.02, 0.01, d, 0, tall - blade);
    solid(x + tip - wide / 2, x + tip + wide / 2, 0.005, 0.06, tall - blade, tall);
  });
};

const doughBench: Maker = ({ m, w, d, h, solid }) => {
  const top = finish('wood', 0xd4c3a7, 0.85);
  const body = finish('wood', 0xa79173, 0.8);
  const t = 0.055;
  // two wide boards, whitened by flour, on a plain strong frame
  for (const [z0, z1] of [[0, d * 0.52 - 0.002], [d * 0.52 + 0.002, d]]) m.box(0, w, z0, z1, h - t, h, top, { bevel: 0.005, uv0: [z0 * 2, z0 + 0.1] });
  m.box(0.06, w - 0.06, d - 0.075, d - 0.05, h - t - 0.14, h - t, body, { skip: ['y1', 'b0'] });
  m.box(0.06, w - 0.06, 0.05, 0.075, h - t - 0.14, h - t, body, { skip: ['y1', 'b0'], loose: true });
  for (const x of [0.05, w - 0.13]) {
    for (const z of [0.045, d - 0.125]) m.box(x, x + 0.08, z, z + 0.08, 0, h - t, body, { bevel: 0.005, skip: ['y0', 'y1'] });
    m.box(x + 0.015, x + 0.065, 0.125, d - 0.125, h - t - 0.13, h - t, body, { skip: ['y1', 'b0', 'b1'] });
    m.box(x + 0.02, x + 0.06, 0.125, d - 0.125, 0.14, 0.2, body, { skip: ['b0', 'b1', 'y0'] });
  }
  m.box(0.04, w - 0.04, 0.05, d - 0.05, 0.2, 0.222, body, { skip: ['y0'], bevel: 0.003 });
  // a floured cloth with the balls of dough resting on it, its hem over the edge
  const [c0, c1, z0, z1] = [0.07, w * 0.52, 0.09, d + 0.004];
  const cloth = finish('cloth', 0xe2dac6);
  m.plane([c0, z0, h + 0.004], [c1 - c0, 0, 0], [0, z1 - z0, 0], [0, 0, 1], cloth, { layer: 'fit' });
  const hem = Array.from({ length: 8 }, (_, i): P3 => [c0 + ((c1 - c0) * i) / 7, z1 + 0.004 + 0.009 * (i % 2), h - 0.1 - 0.012 * Math.sin(i * 1.7)]);
  hem.slice(1).forEach((q, i) => {
    const p = hem[i];
    m.face([p, q, [q[0], z1, h + 0.004], [p[0], z1, h + 0.004]], [0, 1, 0.1], cloth, [[p[0], 0], [q[0], 0], [q[0], 0.1], [p[0], 0.1]], 'fit');
  });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if (i !== 3 || j) doughBall(m, c0 + 0.105 + i * ((c1 - c0 - 0.21) / 3) + (j % 2) * 0.012, z0 + 0.1 + j * 0.2 + (i % 2) * 0.014, h + 0.004, 0.072, 0.066);
  // the big lump it is cut from, the scraper stuck in it, flour beside it
  const [lx, lz] = [w * 0.64, d * 0.52];
  stuffed(m, lx - 0.13, lx + 0.15, lz, lz + 0.23, h - 0.012, h + 0.12, DOUGH, [0.8, 0.8], [12, 6]);
  beam(m, [lx + 0.06, lz + 0.1, h + 0.09], [lx + 0.085, lz + 0.09, h + 0.185], [0.3, 0.95, 0], 0.11, 0.008, STEEL);
  m.tube([[lx + 0.069, lz + 0.035, h + 0.192], [lx + 0.103, lz + 0.143, h + 0.192]], 0.013, HANDLE, 6);
  const [fx, fz] = [lx + 0.22, d * 0.27];
  const edge = ring(fx, fz, h + 0.001, 0.13, 0.1, 12).map((p, i): P3 => add(p, [(p[0] - fx) * 0.25 * Math.sin(i * 2.3), (p[1] - fz) * 0.25 * Math.cos(i * 1.7), 0]));
  skin(m, [edge, ring(fx - 0.005, fz, h + 0.03, 0.06, 0.05, 12), ring(fx - 0.01, fz, h + 0.048, 0, 0, 12)], finish('paint', 0xe9e4d6, 1), (i, j) => [i * 0.03, j * 0.05]);
  // a rolling pin
  const [rx, rz] = [w * 0.6, d - 0.1];
  const pin = finish('wood', 0xb6956d, 0.55);
  const along = (a: number): P3 => [rx + a, rz - a * 0.139, h + 0.03];
  m.tube([along(0), along(0.36)], 0.029, pin, 10);
  for (const [a, b] of [[-0.09, 0.002], [0.358, 0.45]]) m.tube([along(a), along(b)], 0.012, pin, 6);
  // the scales: a cast foot, a round face, a brass pan
  const [sx, sz] = [w - 0.2, d * 0.42];
  const enamel = finish('smooth', 0x9fae9f, 0.35);
  m.box(sx - 0.12, sx + 0.12, sz - 0.11, sz + 0.12, h, h + 0.035, enamel, { bevel: 0.01, skip: ['y0'] });
  skin(m, [ring(sx, sz, h + 0.035, 0.1, 0.075, 12, 0.5), ring(sx, sz, h + 0.1, 0.068, 0.05, 12, 0.6), ring(sx, sz, h + 0.21, 0.05, 0.042, 12, 0.8), ring(sx, sz, h + 0.235, 0.03, 0.03, 12)], enamel, (i, j) => [i * 0.03, j * 0.07]);
  m.tube([[sx, sz + 0.03, h + 0.125], [sx, sz + 0.062, h + 0.125]], 0.08, enamel, 16);
  dialAt(m, sx, sz + 0.06, h + 0.125, 0.074, 'scale', STEEL);
  m.lathe(sx, sz, h + 0.23, [[0.012, 0], [0.05, 0.008], [0.13, 0.034], [0.135, 0.04], [0.127, 0.036], [0.05, 0.014], [0, 0.012]], BRASS, 16);
  // below: a tub of flour with its lid
  const tx = w * 0.3;
  m.lathe(tx, d * 0.5, 0.222, [[0.17, 0], [0.19, 0.32], [0.197, 0.325], [0.197, 0.345], [0.16, 0.36], [0, 0.366]], finish('steel', 0xa8a69e, 0.5), 16);
  m.tube([[tx - 0.05, d * 0.5, 0.583], [tx - 0.045, d * 0.5, 0.612], [tx + 0.045, d * 0.5, 0.612], [tx + 0.05, d * 0.5, 0.583]], 0.008, IRON, 5, 'fit', false);
  solid(0, w, 0, d, h - t - 0.02, h);
  solid(c0 + 0.03, c1 - 0.03, z0 + 0.03, d - 0.13, h, h + 0.06);
  solid(lx - 0.12, lx + 0.14, lz + 0.01, lz + 0.22, h, h + 0.13);
  solid(sx - 0.12, sx + 0.12, sz - 0.11, sz + 0.12, h, h + 0.27);
  solid(0.04, w - 0.04, 0.05, d - 0.05, 0.14, 0.222);
  solid(tx - 0.17, tx + 0.17, d * 0.5 - 0.17, d * 0.5 + 0.17, 0.22, 0.6);
  for (const x of [0.05, w - 0.13]) for (const z of [0.045, d - 0.125]) solid(x, x + 0.08, z, z + 0.08, 0, h - t);
};

/** A black baking tray with a turned-up rim, from (x, z). */
function tray(m: RoomMesh, x: number, z: number, y: number, w: number, d: number, f: Finish): void {
  m.plane([x, z, y + 0.004], [w, 0, 0], [0, d, 0], [0, 0, 1], f, { layer: 'fit', loose: true });
  for (const [a, b, c, e] of [[x, x + w, z + d - 0.008, z + d], [x, x + w, z, z + 0.008], [x, x + 0.008, z + 0.008, z + d - 0.008], [x + w - 0.008, x + w, z + 0.008, z + d - 0.008]]) m.box(a, b, c, e, y, y + 0.018, f, { skip: ['y0'] });
}

const bakeryCounter: Maker = ({ m, w, d, h, solid }) => {
  const slab = 0.035;
  const [y0, y1] = [0.09, h - 0.06 - slab];
  const f = d - 0.045;
  const wood = finish('wood', 0x796049, 0.55);
  const glaze = finish('glaze', 0xe3e2d6);
  // tiles in front and at both ends, wooden corner posts, a kick board set back
  m.plane([0.05, f, y0], [w - 0.1, 0, 0], [0, 0, y1 - y0 - 0.05], [0, 1, 0], glaze, { layer: 'fit' });
  for (const [x, out] of [[0.02, -1], [w - 0.02, 1]] as const) m.plane([x, 0.06, y0], [0, f - 0.1, 0], [0, 0, y1 - y0 - 0.05], [out, 0, 0], glaze, { layer: 'fit' });
  // a row of green tiles for a border
  const [g0, g1] = [y1 - 0.2, y1 - 0.105];
  const tiles = Math.round((w - 0.1) / 0.1);
  for (let i = 0; i < tiles; i++) m.box(0.05 + ((w - 0.1) * i) / tiles + 0.002, 0.05 + ((w - 0.1) * (i + 1)) / tiles - 0.002, f, f + 0.006, g0, g1, finish('smooth', i % 3 ? 0x3f6b58 : 0x466f5a, 0.16), { skip: ['b0', 'a0', 'a1', 'y0'] });
  for (const x of [0.01, w - 0.06]) m.box(x, x + 0.05, f - 0.04, f + 0.012, 0, y1 - 0.05, wood, { bevel: 0.005, skip: ['y0', 'y1'] });
  m.box(0.01, w - 0.01, 0.06, f + 0.014, y1 - 0.05, y1, wood, { bevel: 0.005, skip: ['y1', 'b0'], loose: true });
  m.plane([0.04, f - 0.045, 0], [w - 0.08, 0, 0], [0, 0, y0], [0, 1, 0], finish('smooth', 0x3c3733, 0.7), { layer: 'fit' });
  // the baker's side: an open shelf
  const dim = finish('wood', 0x6b5743, 0.8);
  m.plane([0.02, 0.35, y0], [w - 0.04, 0, 0], [0, 0, y1 - y0], [0, -1, 0], dim, { layer: 'fit', loose: true });
  m.box(0.05, w - 0.05, 0.06, 0.35, 0.45, 0.472, dim, { skip: ['b1'], loose: true });
  m.box(0.05, w - 0.05, 0.06, 0.35, y0 - 0.022, y0, dim, { skip: ['b1', 'y0'], loose: true });
  for (const [x, side] of [[0.024, 'a0'], [w - 0.049, 'a1']] as const) m.box(x, x + 0.025, 0.06, 0.35, 0, y1, dim, { skip: ['b1', 'y0', 'y1', side], loose: true });
  // marble, worn round at the edge
  const top = y1 + slab;
  m.box(0, w, 0.02, d, y1, top, finish('slab', 0xeae6dc, 0.25), { bevel: 0.007 });
  // three trays of manakish, one kind to each
  const iron = finish('iron', 0x35322f, 0.55);
  const [tw, td] = [Math.min(0.58, (w - 0.32) / 3), d - 0.1];
  const r = Math.min(tw / 4, td / 4) - 0.006;
  (['zaatar', 'cheese', 'meat'] as const).forEach((k, i) => {
    const [x, z] = [0.05 + i * (tw + 0.035), 0.05 + (i === 1 ? 0.012 : 0)];
    tray(m, x, z, top + 0.002, tw, td, iron);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      if (i === 2 && a === 1 && b === 1) continue; // (sold)
      flatBread(m, x + tw / 2 + (a - 0.5) * (r * 2 + 0.014), z + td / 2 + (b - 0.5) * (r * 2 + 0.006), top + 0.008, r, 0.024, k, 18, 0xffffff, a * 2 + b * 1.3 + i);
    }
  });
  // paper to wrap them in, held by a weight
  const px = 0.05 + 3 * (tw + 0.035);
  const pw = w - px - 0.05;
  if (pw > 0.12) {
    m.box(px, px + pw, d * 0.42, d * 0.42 + 0.24, top, top + 0.02, finish('paint', 0xe0d8c4, 0.95), { skip: ['y0'] });
    m.lathe(px + pw * 0.45, d * 0.42 + 0.12, top + 0.02, [[0.024, 0], [0.026, 0.004], [0.026, 0.03], [0.009, 0.038], [0.009, 0.045], [0.014, 0.052], [0, 0.056]], BRASS, 10);
  }
  solid(0.01, w - 0.01, 0.34, f + 0.012, 0, y1);
  solid(0.01, w - 0.01, 0.06, 0.35, 0.445, 0.475);
  for (const x of [0.01, w - 0.045]) solid(x, x + 0.035, 0.06, 0.35, 0, y1);
  solid(0, w, 0.02, d, y1 - 0.03, top + 0.03);
};

const trayRack: Maker = ({ m, w, d, h, solid, kind, rnd }) => {
  const steel = finish('steel', 0xa4a6a4, 0.42);
  const p = 0.028;
  const [y0, z0, z1] = [0.12, 0.02, d - 0.02];
  const posts = [0.01, w - 0.01 - p];
  // four posts on castors, tied at top and bottom
  for (const x of posts) {
    for (const z of [z0, z1 - p]) {
      m.box(x, x + p, z, z + p, y0, h, steel, { skip: ['y0'] });
      const [cx, cz] = [x + p / 2, z + p / 2];
      m.tube([[cx, cz, 0.075], [cx, cz, y0]], 0.012, steel, 6, 'fit', false);
      m.tube([[cx - 0.012, cz, 0.042], [cx + 0.012, cz, 0.042]], 0.042, finish('smooth', 0x2f2d2b, 0.7), 8);
      m.box(cx - 0.02, cx + 0.02, cz - 0.014, cz + 0.014, 0.062, 0.09, steel, { skip: ['y0'] });
    }
    for (const y of [y0, h - p]) m.box(x, x + p, z0 + p, z1 - p, y, y + p, steel, { skip: ['b0', 'b1'] });
  }
  for (const z of [z0, z1 - p]) m.box(0.01 + p, w - 0.01 - p, z, z + p, h - p, h, steel, { skip: ['a0', 'a1'] });
  m.box(0.01 + p, w - 0.01 - p, z0, z0 + p, y0, y0 + p, steel, { skip: ['a0', 'a1'] });
  const levels = 8;
  const gap = (h - y0 - 0.12) / levels;
  const sheet = kind ? finish('wood', 0xb7a180, 0.8) : finish('iron', 0x4a4744, 0.5);
  const [x0, x1] = [0.01 + p, w - 0.01 - p];
  for (let k = 0; k < levels; k++) {
    const y = y0 + 0.055 + k * gap;
    // a ledge each side, and the tray on it, never quite pushed home
    for (const x of [x0, x1 - 0.022]) m.box(x, x + 0.022, z0 + p, z1 - p, y - 0.008, y - 0.001, steel, { skip: ['b0', 'b1', 'y1'] });
    if (k === 5 || (kind && k === 6)) continue; // (these are at the oven)
    const [a0, a1, b0, b1] = [x0 + 0.008, x1 - 0.008, z0 + 0.01, z1 - 0.012 + rnd() * 0.022];
    m.box(a0, a1, b0, b1, y, y + (kind ? 0.014 : 0.006), sheet, { skip: ['b0', 'y0'], loose: true });
    if (kind) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) doughBall(m, a0 + 0.1 + (i * (a1 - a0 - 0.2)) / 2 + (j - 0.5) * 0.02, b1 - 0.1 - j * 0.22, y + 0.014, 0.078, 0.056, j ? 9 : 12, j ? [-0.44, 0.72] : [-0.44, 0.4, 0.95]);
      continue;
    }
    m.box(a0, a1, b1 - 0.008, b1, y + 0.006, y + 0.02, sheet, { skip: ['y0'] });
    const r = Math.min((a1 - a0) / 4, (b1 - b0) / 4) - 0.004;
    for (const i of [0, 1]) for (const j of [0, 1]) flatBread(m, (a0 + a1) / 2 + (i - 0.5) * (2 * r + 0.006), b1 - 0.014 - r - j * (2 * r + 0.004), y + 0.007, r, 0.03 + rnd() * 0.012, 'bread', j ? 11 : 18, 0xffffff, rnd() * 6);
  }
  solid(0.01, w - 0.01, z0, z1, y0, h);
  for (const x of posts) for (const z of [z0, z1 - p]) solid(x - 0.01, x + p + 0.01, z - 0.01, z + p + 0.01, 0, y0);
};

const doughMixer: Maker = ({ m, w, d, h, solid }) => {
  const enamel = finish('smooth', 0xcfcab8, 0.36);
  const dark = finish('smooth', 0x4d5652, 0.5);
  const k = w / 0.9;
  const [z, bx] = [d * 0.52, w * 0.635];
  const R = Math.min(w * 0.345, d * 0.45);
  // one casting: a heavy foot, a column at the left, a head that leans out over the bowl
  const body: [number, number, number, number, number][] = [
    // [x, y, half its width, half its depth, how far it has turned over]
    [0.185, 0.09, 0.158, 0.185, 0],
    [0.18, 0.3, 0.155, 0.178, 0],
    [0.175, h - 0.52, 0.15, 0.165, 0],
    [0.178, h - 0.33, 0.15, 0.162, 0.12],
    [0.235, h - 0.19, 0.155, 0.158, 0.8],
    [0.34, h - 0.142, 0.14, 0.152, 1.35],
    [0.5, h - 0.135, 0.128, 0.14, 1.54],
    [0.66, h - 0.137, 0.115, 0.122, 1.57],
    [0.705, h - 0.14, 0.09, 0.098, 1.57],
    [0.715, h - 0.14, 0, 0, 1.57],
  ];
  skin(m, body.map(([x, y, a, b, t]) => ring(0, 0, 0, a, b, 14, 0.5).map((p): P3 => [x * k + p[0] * Math.cos(t), z + p[1], y - p[0] * Math.sin(t)])), enamel, (i, j) => [i * 0.07, j * 0.15]);
  // the head is a second casting: a rubber lip where it lies on the column, and the bolt it tips on, at both sides
  const lip = (y: number, out: number): P3[] => ring(0.1755 * k, z, y, 0.15 + out, 0.1635 + out, 14, 0.5);
  skin(m, [lip(h - 0.408, 0), lip(h - 0.405, 0.004), lip(h - 0.394, 0.004), lip(h - 0.391, 0)], DARK, (i, j) => [i * 0.07, j * 0.01]);
  const bolt = finish('steel', 0x9da09d, 0.35);
  for (const s of [-1, 1]) m.tube([[0.19 * k, z + s * 0.15, h - 0.3], [0.19 * k, z + s * 0.171, h - 0.3], [0.19 * k, z + s * 0.174, h - 0.3]], 0.026, bolt, 10);
  // behind, the plate over the motor: four screws, and slots that let the heat out
  const back = 0.0215 * k;
  m.box(back - 0.008, back + 0.03, z - 0.098, z + 0.098, 0.235, h - 0.47, enamel, { bevel: 0.005, skip: ['a1'] });
  for (const y of [0.262, h - 0.497]) for (const s of [-1, 1]) m.tube([[back, z + s * 0.076, y], [back - 0.0115, z + s * 0.076, y]], 0.0085, bolt, 6);
  for (let i = 0; i < 7; i++) m.box(back - 0.0092, back, z - 0.062, z + 0.062, 0.3 + i * 0.026, 0.311 + i * 0.026, DARK, { skip: ['a1', 'b0', 'b1', 'y0', 'y1'] });
  // the base plate goes on under the bowl
  m.box(0.004, w - 0.03, z - 0.215, z + 0.215, 0.018, 0.1, dark, { bevel: 0.012, skip: ['y0'] });
  for (const x of [0.06, w - 0.12]) for (const q of [z - 0.18, z + 0.13]) m.box(x, x + 0.05, q, q + 0.05, 0, 0.018, DARK, { skip: ['y0', 'y1'] });
  // the bowl turns on its own bearing
  const rim = h * 0.565;
  m.lathe(bx, z, 0.1, [[0.09, 0], [0.09, 0.045], [0.07, 0.05]], finish('steel', 0x8d8f8c, 0.45), 14);
  const shine = finish('steel', 0xb6b8b4, 0.3);
  m.lathe(bx, z, 0, [[0.1, 0.15], [R * 0.72, 0.17], [R * 0.93, 0.23], [R * 0.985, 0.32], [R, rim - 0.015], [R + 0.012, rim - 0.008], [R + 0.012, rim], [R - 0.004, rim], [R - 0.012, rim - 0.02], [R - 0.02, rim - 0.17]], shine, 24);
  // the dough inside, pulled up round the arm
  const ax = bx - R * 0.36;
  const level = rim - 0.115;
  skin(m, [ring(bx, z, level - 0.03, R - 0.012, R - 0.012, 16), ring(bx, z, level + 0.012, R * 0.84, R * 0.82, 16), ring(bx - 0.03, z, level + 0.02, R * 0.55, R * 0.5, 16), ring(ax, z, level + 0.05, 0.05, 0.05, 16)], DOUGH, (i, j) => [i * 0.05, j * 0.09]);
  // the arm: a thick hook that comes down in a turn and a half
  m.tube([[ax, z, h - 0.25], [ax, z, h - 0.34]], 0.03, finish('steel', 0x9b9d9a, 0.35), 10);
  const hook = Array.from({ length: 11 }, (_, i): P3 => {
    const t = i / 10;
    const r = 0.064 * Math.sin(Math.min(1, t * 2.6) * (Math.PI / 2));
    return [ax + r * Math.cos(t * 8.5), z + r * Math.sin(t * 8.5), h - 0.33 - t * (h - 0.33 - level - 0.01)];
  });
  m.tube(hook, 0.0145, shine, 7);
  // a guard of rods over the bowl
  const guard = finish('steel', 0x9da09d, 0.4);
  const arc = Array.from({ length: 9 }, (_, i): P3 => {
    const a = -1.75 + (i / 8) * 3.5;
    return [bx + R * 0.98 * Math.cos(a), z + R * 0.98 * Math.sin(a), rim + 0.1];
  });
  m.tube(arc, 0.0055, guard, 5);
  for (const i of [0, 2, 4, 6, 8]) m.tube([add(arc[i], [0, 0, -0.095]), arc[i]], 0.0055, guard, 4, 'fit', false);
  // on the column: maker's plate, two buttons, the slots that let the motor breathe
  const face = z + 0.169;
  print(m, [0.115, face + 0.007, h - 0.44], [0.12, 0, 0], [0, 0, 0.1], shows('press', 0xffffff, 0.4));
  m.box(0.105, 0.245, face - 0.02, face + 0.01, h - 0.56, h - 0.48, dark, { bevel: 0.004, skip: ['b0'] });
  for (const [x, c] of [[0.142, 0x3f7a4c], [0.205, 0xa3352a]]) m.tube([[x, face + 0.01, h - 0.52], [x, face + 0.022, h - 0.52]], 0.018, finish('smooth', c, 0.35), 10);
  for (let i = 0; i < 6; i++) {
    const y = 0.2 + i * 0.054;
    const out = z + 0.202 - 0.056 * y;
    m.box(0.11, 0.245, out - 0.03, out, y, y + 0.013, DARK, { skip: ['b0', 'a0', 'a1', 'y0', 'y1'] });
  }
  // the cable to its socket in the floor
  m.box(0.02, 0.12, 0.02, 0.12, 0, 0.032, finish('smooth', 0xb9b5a6, 0.5), { bevel: 0.006, skip: ['y0'] });
  m.tube([[0.07, 0.07, 0.03], [0.07, 0.07, 0.058]], 0.02, DARK, 8);
  m.tube([[0.07, 0.07, 0.056], [0.07, 0.085, 0.085], [0.066, 0.13, 0.075], [0.06, 0.18, 0.014], [0.055, z - 0.225, 0.014], [0.06, z - 0.2, 0.05]], 0.007, DARK, 5);
  solid(0.01, w - 0.03, z - 0.21, z + 0.21, 0, 0.1);
  solid(0.02, 0.34 * k, z - 0.18, z + 0.18, 0.1, h - 0.02);
  solid(0.3 * k, 0.71 * k, z - 0.14, z + 0.14, h - 0.27, h - 0.01);
  solid(bx - R * 0.72, bx + R * 0.72, z - R * 0.96, z + R * 0.96, 0.15, rim);
  solid(bx - R * 0.96, bx + R, z - R * 0.72, z + R * 0.72, 0.15, rim);
  solid(ax - 0.08, ax + 0.08, z - 0.08, z + 0.08, rim, h - 0.25);
};

const formicaTable: Maker = ({ m, w, d, h, solid, kind }) => {
  const chrome = finish('steel', 0xb3b5b2, 0.28);
  const t = 0.028;
  const r = 0.06;
  // the top has rounded corners and a metal edge
  const corners: [number, number, number][] = [[r, r, Math.PI], [w - r, r, -Math.PI / 2], [w - r, d - r, 0], [r, d - r, Math.PI / 2]];
  const edge = corners.flatMap(([x, z, a]) => [0, 1, 2, 3].map((k): P2 => [x + r * Math.cos(a + (k * Math.PI) / 6), z + r * Math.sin(a + (k * Math.PI) / 6)]));
  const flat = edge.map(([x, z]): UV => [x, z]);
  m.face(edge.map(([x, z]): P3 => [x, z, h]), [0, 0, 1], finish('slab', [0xb4c9a6, 0xd6b480, 0x9fbcc0][kind % 3], 0.24), flat, 'fit', m.chart(w, d), flat);
  edge.forEach(([x0, z0], i) => {
    const [x1, z1] = edge[(i + 1) % edge.length];
    // (round at the corners: each point faces away from its corner's middle)
    const n = [i, (i + 1) % edge.length].map((q): P3 => {
      const a = corners[Math.floor(q / 4)][2] + ((q % 4) * Math.PI) / 6;
      return [Math.cos(a), Math.sin(a), 0];
    });
    m.face([[x0, z0, h - t], [x1, z1, h - t], [x1, z1, h], [x0, z0, h]], unit([z1 - z0, x0 - x1, 0]), chrome, [[0, 0], [0.1, 0], [0.1, t], [0, t]], 'fit', null, [], [n[0], n[1], n[1], n[0]]);
  });
  // a square of tube under it, legs that lean out a little to rubber feet
  const q = 0.085;
  m.plane([0.01, 0.01, h - t], [w - 0.02, 0, 0], [0, d - 0.02, 0], [0, 0, -1], finish('smooth', 0x6a6259, 0.8), { layer: 'fit', loose: true });
  for (const z of [q, d - q]) m.box(q, w - q, z - 0.009, z + 0.009, h - t - 0.035, h - t, chrome, { skip: ['a0', 'a1', 'y1'] });
  for (const x of [q, w - q]) m.box(x - 0.009, x + 0.009, q, d - q, h - t - 0.035, h - t, chrome, { skip: ['b0', 'b1', 'y1'] });
  for (const [x, sx] of [[q, -1], [w - q, 1]]) for (const [z, sz] of [[q, -1], [d - q, 1]]) {
    const foot: P3 = [x + sx * 0.045, z + sz * 0.045, 0.02];
    m.tube([[x, z, h - t], foot], 0.0135, chrome, 8, 'fit', false);
    m.tube([foot, add(foot, [sx * 0.002, sz * 0.002, -0.018])], 0.017, finish('smooth', 0x35322f, 0.8), 8);
  }
  // a napkin holder, salt and pepper
  const [nx, nz] = [w * 0.46, d * 0.42];
  m.box(nx - 0.055, nx + 0.055, nz - 0.03, nz + 0.03, h, h + 0.007, chrome, { skip: ['y0'], bevel: 0.002 });
  for (const s of [-1, 1]) m.plate([nx - 0.05, nz + s * 0.024 - 0.0025, h + 0.007], [0, 0, 1], [1, 0, 0], [[0, 0], [0, 0.1], [0.05, 0.1], [0.078, 0.075], [0.078, 0.025], [0.05, 0]], 0.005, chrome);
  m.box(nx - 0.046, nx + 0.046, nz - 0.017, nz + 0.017, h + 0.007, h + 0.092, finish('paint', 0xe9e3d4, 0.95), { skip: ['y0'] });
  for (const [x, c] of [[0.09, 0xd9d6cb], [0.128, 0x6b5a49]]) m.lathe(nx + x, nz + 0.012, h, [[0.016, 0], [0.014, 0.045], [0.0145, 0.046], [0.0125, 0.062], [0, 0.066]], finish('smooth', c, 0.3), 7);
  solid(0, w, 0, d, h - t - 0.03, h);
  solid(nx - 0.055, nx + 0.055, nz - 0.03, nz + 0.03, h, h + 0.09);
  for (const x of [0.03, w - 0.1]) for (const z of [0.03, d - 0.1]) solid(x, x + 0.07, z, z + 0.07, 0, h - t);
};

// ---------------------------------------------------------------- the unfinished flat

/** A hollow concrete block lying with its two holes to the front. `sides`: which of its other faces show. */
function block(m: RoomMesh, x: number, z: number, y: number, w: number, d: number, h: number, tone: number, sides: { left?: boolean; right?: boolean; top?: boolean }, turn = 0): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  type Own = readonly [number, number, number];
  const at = ([a, b, e]: Own): P3 => [x + w / 2 + (a - w / 2) * c + b * s, z - (a - w / 2) * s + b * c, y + e];
  const dir = (a: number, b: number): P3 => [a * c + b * s, -a * s + b * c, 0];
  const f = page(tone, 0.95);
  // (each from another strip of the print)
  const v0 = ((x * 7 + y * 13) % 1) * 0.45;
  const uv = (a: number, e: number): UV => spot('concrete', a / w, v0 + (e / h) * 0.5);
  const quad = (p: readonly Own[], out: P3, map: UV[], look = f): void => m.face(p.map(at), out, look, map, 'fit');
  const [web, rail] = [0.03, 0.032];
  const cell = (w - 3 * web) / 2;
  // the front: two rails and three webs
  for (const [a0, a1, e0, e1] of [[0, w, 0, rail], [0, w, h - rail, h], [0, web, rail, h - rail], [web + cell, 2 * web + cell, rail, h - rail], [w - web, w, rail, h - rail]]) {
    quad([[a0, d, e0], [a1, d, e0], [a1, d, e1], [a0, d, e1]], dir(0, 1), [uv(a0, e0), uv(a1, e0), uv(a1, e1), uv(a0, e1)]);
  }
  // the holes: they narrow a little and end in the dark
  const [deep, taper] = [d - 0.17, 0.008];
  const shade = page(mixed(tone, 0xb8b2a8), 1);
  for (const a0 of [web, 2 * web + cell]) {
    const near = oblong(a0, a0 + cell, rail, h - rail);
    const far = oblong(a0 + taper, a0 + cell - taper, rail + taper, h - rail - taper);
    const outs: P3[] = [[0, 0, 1], dir(-1, 0), [0, 0, -1], dir(1, 0)];
    near.forEach((p, i) => {
      const [q, r0, r1] = [near[(i + 1) % 4], far[(i + 1) % 4], far[i]];
      quad([[p[0], d, p[1]], [q[0], d, q[1]], [r0[0], deep, r0[1]], [r1[0], deep, r1[1]]], outs[i], [spot('concrete', 0, 0.1), spot('concrete', 0.4, 0.1), spot('concrete', 0.4, 0.5), spot('concrete', 0, 0.5)], shade);
    });
    quad(far.map((p): Own => [p[0], deep, p[1]]), dir(0, 1), far.map((): UV => [0, 0]), DARK);
  }
  if (sides.top) quad([[0, 0, h], [w, 0, h], [w, d, h], [0, d, h]], [0, 0, 1], [uv(0, 0), uv(w, 0), uv(w, h), uv(0, h)]);
  if (sides.left) quad([[0, 0, 0], [0, d, 0], [0, d, h], [0, 0, h]], dir(-1, 0), [uv(0, 0), uv(d, 0), uv(d, h), uv(0, h)]);
  if (sides.right) quad([[w, 0, 0], [w, d, 0], [w, d, h], [w, 0, h]], dir(1, 0), [uv(0, 0), uv(d, 0), uv(d, h), uv(0, h)]);
}

const blockStack: Maker = ({ m, w, d, h, solid, rnd }) => {
  const layers = Math.round(h / 0.2);
  const t = h / layers;
  const n = Math.max(1, Math.round(w / 0.4));
  const bw = w / n - 0.006;
  const bd = d / Math.max(1, Math.round(d / 0.3));
  const tones = [0xffffff, 0xeeeae2, 0xe2ded6, 0xf6efe4];
  // how many stand in each column: a stair, as they are carried off from one end
  const tall = Array.from({ length: n }, (_, i) => layers - Math.max(0, i - n + 3));
  tall.forEach((high, i) => {
    const x = (w / n) * i + 0.003;
    const beside = tall[i + 1] ?? 0;
    for (let k = 0; k < high; k++) {
      block(m, x + (rnd() - 0.5) * 0.006, d - bd - 0.006 - rnd() * 0.01, k * t, bw, bd - 0.004, t - 0.003, tones[Math.floor(rnd() * 4)], { left: i === 0, right: k >= beside, top: true }, (rnd() - 0.5) * 0.02);
      // the row behind: only what shows of it
      const [z0, long] = [0.01, d - bd - 0.022];
      const look = page(tones[(i + k) % 4], 0.95);
      const uv = [spot('concrete', 0, 0), spot('concrete', 0.75, 0), spot('concrete', 0.75, 0.5), spot('concrete', 0, 0.5)];
      const [y0, y1] = [k * t, k * t + t - 0.002];
      if (i === 0) m.face([[x, z0, y0], [x, z0 + long, y0], [x, z0 + long, y1], [x, z0, y1]], [-1, 0, 0], look, uv, 'fit');
      if (k >= beside) m.face([[x + bw, z0, y0], [x + bw, z0 + long, y0], [x + bw, z0 + long, y1], [x + bw, z0, y1]], [1, 0, 0], look, uv, 'fit');
      if (k === high - 1) m.face([[x, z0, y1], [x + bw, z0, y1], [x + bw, z0 + long, y1], [x, z0 + long, y1]], [0, 0, 1], look, uv, 'fit');
    }
    // (dark behind the joints)
    const joint = (o: P3, u: P3, up: number, out: P3): void => m.plane(o, u, [0, 0, up], out, DARK, { layer: 'fit', loose: true });
    joint([x - 0.006, d - bd + 0.03, 0], [w / n, 0, 0], high * t - 0.01, [0, 1, 0]);
    if (i === 0) joint([x + 0.009, 0.02, 0], [0, d - 0.08, 0], high * t - 0.01, [-1, 0, 0]);
    if (high > beside) joint([x + bw - 0.009, 0.02, beside * t], [0, d - 0.08, 0], (high - beside) * t - 0.01, [1, 0, 0]);
    solid(x, x + bw, 0.01, d - 0.005, 0, high * t);
  });
  // a bag of cement on the lowest step, off the damp floor
  const s = tall[n - 1] * t;
  paperSack(m, w - bw + 0.012, w - 0.004, 0.03, d - 0.01, s + 0.006, s + 0.14, true, 'cement');
  solid(w - bw + 0.02, w - 0.01, 0.04, d - 0.02, s, s + 0.14);
};

/** One trestle: a rail on four spread legs, braced. */
function trestleAt(m: RoomMesh, x: number, d: number, h: number, f: Finish): void {
  m.box(x - 0.035, x + 0.035, 0.02, d - 0.02, h - 0.1, h, f, { bevel: 0.004, skip: ['y0'] });
  for (const z of [0.09, d - 0.09]) {
    for (const s of [-1, 1]) beam(m, [x + s * 0.17, z, 0.012], [x + s * 0.045, z, h - 0.02], [0, 1, 0], 0.07, 0.03, f, { ends: 'far' });
    const out = z + (z > d / 2 ? 0.044 : -0.044);
    beam(m, [x - 0.125, out, h * 0.42], [x + 0.125, out, h * 0.42], [0, 0, 1], 0.06, 0.018, f);
  }
  for (const s of [-1, 1]) beam(m, [x + s * 0.138, 0.06, h * 0.3], [x + s * 0.138, d - 0.06, h * 0.3], [s * 0.15, 0, 1], 0.06, 0.018, f);
}

/** Wet mortar in a heap. */
function mortar(m: RoomMesh, x: number, z: number, y: number, r: P2, h: number, rough = 0): void {
  const n = 12;
  const rim = ring(x, z, y, r[0], r[1], n).map((p, i): P3 => add(p, [rough * Math.sin(i * 2.1), rough * Math.cos(i * 1.7), 0]));
  skin(m, [rim, ring(x - r[0] * 0.1, z, y + h * 0.75, r[0] * 0.48, r[1] * 0.5, n), ring(x - r[0] * 0.1, z, y + h, 0, 0, n)], page(0xdcd8ce, 0.8), (i, j) => heapSpot('concrete', i / n, 1 - j / 2));
}

const trestle: Maker = ({ m, w, d, h, solid }) => {
  const t = 0.04;
  const at = [w * 0.19, w * 0.81];
  for (const x of at) trestleAt(m, x, d, h - t, finish('wood', 0xa69173, 0.85));
  // three scaffold boards, grey with old mortar, none quite the same length
  for (const [x0, x1, z0, z1, c] of [[0, w - 0.02, 0.015, 0.2, 0xb3a184], [0.03, w, 0.206, 0.39, 0xa28f72], [0.005, w - 0.04, 0.397, d - 0.015, 0xb9a88b]]) m.box(x0, x1, z0, z1, h - t, h, finish('wood', c, 0.95), { bevel: 0.004, uv0: [z0 * 5, z0], loose: true });
  // a rubber bucket of mortar
  const [bx, bz] = [w * 0.27, d * 0.42];
  m.lathe(bx, bz, h, [[0.1, 0], [0.13, 0.2], [0.139, 0.204], [0.139, 0.216], [0.127, 0.216], [0.12, 0.15]], finish('smooth', 0x35363a, 0.75), 16);
  mortar(m, bx, bz, h + 0.166, [0.124, 0.124], 0.034);
  m.tube(Array.from({ length: 7 }, (_, k): P3 => [bx - 0.139 * Math.cos((k * Math.PI) / 6), bz + 0.05 + 0.11 * Math.sin((k * Math.PI) / 6), h + 0.2 - 0.045 * Math.sin((k * Math.PI) / 6)]), 0.0045, IRON, 5, 'fit', false);
  // a dab of it on the board, and the trowel in the dab
  const [tx, tz] = [w * 0.52, d * 0.62];
  mortar(m, tx - 0.02, tz, h + 0.001, [0.1, 0.075], 0.036, 0.014);
  const blade = finish('steel', 0x9c9a92, 0.45);
  const u = unit([0.97, 0.2, 0]);
  const o: P3 = [tx - 0.02, tz + 0.012, h + 0.038];
  m.plate(o, u, [0.2, -0.97, 0], [[-0.02, 0], [0.1, 0.058], [0.15, 0.05], [0.15, -0.05], [0.1, -0.058]], 0.005, blade, { back: true });
  const g = add(o, u, 0.15);
  m.tube([g, add(add(g, u, 0.03), [0, 0, 0.035]), add(add(g, u, 0.05), [0, 0, 0.04])], 0.006, blade, 5);
  m.tube([add(add(g, u, 0.045), [0, 0, 0.04]), add(add(g, u, 0.17), [0, 0, 0.042])], 0.0145, HANDLE, 7);
  // the level: yellow, its three windows
  const [lx, lz] = [w * 0.42, 0.075];
  m.box(lx, lx + 0.6, lz, lz + 0.024, h, h + 0.055, finish('smooth', 0xc19a2c, 0.45), { bevel: 0.003, skip: ['y0'] });
  for (const x of [lx + 0.06, lx + 0.27, lx + 0.49]) m.box(x, x + 0.05, lz + 0.024, lz + 0.028, h + 0.014, h + 0.042, finish('smooth', 0x9cb84e, 0.15), { skip: ['b0'] });
  for (const x of [lx - 0.004, lx + 0.592]) m.box(x, x + 0.012, lz - 0.002, lz + 0.026, h, h + 0.057, DARK, { skip: ['y0'] });
  solid(0, w, 0.01, d - 0.01, h - t, h);
  solid(bx - 0.125, bx + 0.125, bz - 0.125, bz + 0.125, h, h + 0.21);
  solid(lx, lx + 0.6, lz, lz + 0.026, h, h + 0.056);
  for (const x of at) {
    solid(x - 0.05, x + 0.05, 0.02, d - 0.02, h - t - 0.12, h - t);
    for (const z of [0.05, d - 0.13]) solid(x - 0.14, x + 0.14, z, z + 0.08, 0, h - t - 0.12);
  }
};

const aLadder: Maker = ({ m, w, d, h, solid }) => {
  const wood = page(0xf0e8da, 0.85);
  const plain = finish('wood', 0xb4a183, 0.85);
  // two frames that lean on one iron pin: treads in front, rungs behind
  const top = h - 0.03;
  const [zt, half, narrow] = [d * 0.42, w / 2 - 0.03, w * 0.27];
  const cx = w / 2;
  const front = (t: number, s: number): P3 => [cx + s * (half + (narrow - half) * t), d - 0.035 + (zt + 0.03 - d + 0.035) * t, top * t];
  const back = (t: number, s: number): P3 => [cx + s * (half - 0.03 + (narrow - 0.002 - half) * t), 0.03 + (zt - 0.06) * t, top * t];
  for (const s of [-1, 1]) {
    beam(m, front(0, s), front(1.0, s), [0, 1, 0], 0.075, 0.026, wood, { place: 'splash' });
    beam(m, back(0, s), back(0.985, s), [0, 1, 0], 0.055, 0.024, plain, { ends: 'far' });
  }
  const treads = 6;
  const tread = (k: number): number => k / (treads + 0.75);
  for (let k = 1; k <= treads; k++) beam(m, add(front(tread(k), -1), [0.012, 0, 0]), add(front(tread(k), 1), [-0.012, 0, 0]), [0, 1, 0], 0.09, 0.022, wood, { ends: 'none', place: 'splash', part: [(k * 0.37) % 0.7, ((k * 0.37) % 0.7) + 0.3] });
  for (const t of [0.17, 0.42, 0.67]) beam(m, add(back(t, -1), [0.01, 0, 0]), add(back(t, 1), [-0.01, 0, 0]), [0, 0, 1], 0.045, 0.02, plain, { ends: 'none' });
  // the little table at the top, and the hinge plates
  m.box(cx - narrow - 0.035, cx + narrow + 0.035, zt - 0.075, zt + 0.095, top, h, plain, { bevel: 0.003 });
  for (const s of [-1, 1]) {
    const x = cx + s * (narrow + 0.0245);
    m.box(x - 0.005, x + 0.005, zt - 0.05, zt + 0.055, top - 0.075, top - 0.02, RUST, { bevel: 0.002 });
  }
  // a cord keeps the feet from sliding apart
  for (const s of [-1, 1]) {
    const [p, q] = [front(0.3, s), back(0.3, s)];
    m.tube([p, add(mean([p, q]), [0, 0, -0.05]), q], 0.005, TWINE, 5, 'fit', false);
  }
  // a pot of paint left on a tread, dribbled down its side, the brush in it
  const on = front(tread(5), 0);
  const [px, pz, py] = [cx - 0.03, on[1] - 0.02, on[2] + 0.012];
  m.lathe(px, pz, py, [[0.062, 0], [0.062, 0.115], [0.066, 0.118], [0.066, 0.126], [0.058, 0.126], [0.056, 0.105], [0, 0.105]], finish('steel', 0xa7a49a, 0.45), 12);
  wrap(m, px, pz, 0.067, py + 0.02, py + 0.095, shows('cement', 0xffffff, 0.5, [0.02, 0.01, 0.98, 0.19]), -1.4, 2.8, 5);
  disc(m, px, pz, py + 0.109, 0.055, 10, finish('smooth', 0x8fa6a4, 0.3));
  m.tube([[px - 0.02, pz - 0.01, py + 0.1], [px + 0.045, pz + 0.03, py + 0.235]], 0.009, HANDLE, 6);
  solid(cx - narrow - 0.03, cx + narrow + 0.03, zt - 0.075, zt + 0.095, top - 0.02, h);
  // the two frames lean: each as a stair of boxes
  for (let k = 0; k < 4; k++) {
    const [y0, y1] = [(top * k) / 4, (top * (k + 1)) / 4];
    for (const [p, r] of [[front((k + 0.5) / 4, -1), 0.06], [back((k + 0.5) / 4, -1), 0.05]] as const) solid(p[0] - 0.01, w - p[0] + 0.01, p[1] - r, p[1] + r, y0, y1);
  }
};

const tileBoxes: Maker = ({ m, w, h, solid }) => {
  const [bw, bd, bh] = [Math.min(0.335, w / 2 - 0.01), 0.335, 0.115];
  const n = Math.floor((h - 0.05) / bh);
  const card = finish('smooth', 0xa5896a, 0.95);
  const inner = finish('smooth', 0x8b745a, 0.95);
  const tile = finish('slab', 0xd6cbb6, 0.28);
  const thick = bh - 0.004;
  const carton = (x: number, z: number, y: number): void => {
    const cut = [0, 0.04, 1, 0.9] as const;
    print(m, [x, z + bd, y], [bw, 0, 0], [0, 0, thick], shows('carton', 0xffffff, 0.95, cut));
    print(m, [x, z, y], [0, bd, 0], [0, 0, thick], shows('carton', 0xeee4d6, 0.95, cut));
    print(m, [x + bw, z + bd, y], [0, -bd, 0], [0, 0, thick], shows('carton', 0xeee4d6, 0.95, cut));
  };
  const z = 0.02;
  for (let k = 0; k < n; k++) {
    const [x, z1, y] = [0.004 + (k % 2) * 0.008, z + ((k * 7) % 3) * 0.005, k * bh];
    carton(x, z1, y);
    m.plane([x, z1, y + thick], [bw, 0, 0], [0, bd, 0], [0, 0, 1], card, { layer: 'fit', loose: k < n - 1 });
    if (k < n - 1) continue;
    // the parcel tape along the join
    m.plane([x + bw / 2 - 0.024, z1, y + thick + 0.004], [0.048, 0, 0], [0, bd, 0], [0, 0, 1], finish('smooth', 0x8a6f50, 0.3), { layer: 'fit' });
  }
  const right = n - 2;
  for (let k = 0; k < right; k++) {
    const [x, z1] = [w - bw - 0.012 + (k % 2) * 0.007, z + 0.012 + ((k * 5) % 3) * 0.004];
    carton(x, z1, k * bh);
    m.plane([x, z1, k * bh + thick], [bw, 0, 0], [0, bd, 0], [0, 0, 1], card, { layer: 'fit', loose: true });
  }
  // the open one: tiles on edge between its flaps, some gone already
  const [x, y, zo] = [w - bw - 0.008, right * bh, z + 0.014];
  carton(x, zo, y);
  const y1 = y + thick;
  m.plane([x, zo, y1 - 0.05], [bw, 0, 0], [0, bd, 0], [0, 0, 1], inner, { layer: 'fit', loose: true });
  for (let k = 0; k < 14; k++) if (k !== 9 && k !== 10) m.box(x + 0.012, x + bw - 0.012, zo + 0.012 + k * 0.0125, zo + 0.0205 + k * 0.0125, y1 - 0.05, y1 + 0.004, tile, { skip: ['y0'] });
  // (inside of the box above the tiles)
  for (const [o, u, out] of [[[x + 0.002, zo, y1 - 0.05], [0, bd, 0], [1, 0, 0]], [[x + bw - 0.002, zo, y1 - 0.05], [0, bd, 0], [-1, 0, 0]], [[x, zo + bd - 0.002, y1 - 0.05], [bw, 0, 0], [0, -1, 0]]] as [P3, P3, P3][]) m.plane(o, u, [0, 0, 0.05], out, inner, { layer: 'fit' });
  // its flaps: one hangs in front, two stand up at the sides
  for (const [p, q, u, out] of [
    [[x, zo + bd, y1], [0, 0.075, -0.045], [bw, 0, 0], [0, 0.4, 1]],
    [[x + bw, zo, y1], [0.018, 0, 0.07], [0, bd, 0], [1, 0, 0]],
    [[x, zo, y1], [-0.02, 0, 0.075], [0, bd, 0], [-1, 0, 0]],
  ] as [P3, P3, P3, P3][]) for (const s of [1, -1]) m.face([p, add(p, u), add(add(p, u), q), add(p, q)].map((v) => add(v, unit(out), s * 0.002)), add([0, 0, 0], out, s), s > 0 ? card : inner, [[0, 0], [0.3, 0], [0.3, 0.08], [0, 0.08]], 'fit');
  // one tile leant against the pile, to see how it looks
  const [tx, tz] = [w * 0.14, z + bd + 0.083];
  m.plate([tx + 0.3, tz, 0.001], [-1, 0, 0], unit([0, -0.2, 1]), oblong(0, 0.3, 0, 0.3), 0.009, tile);
  solid(0, bw + 0.012, 0.02, z + bd + 0.01, 0, n * bh);
  solid(w - bw - 0.012, w, 0.02, z + bd + 0.016, 0, y1 + 0.005);
  solid(tx, tx + 0.3, z + bd, tz + 0.01, 0, 0.295);
};

const sandHeap: Maker = ({ m, w, d, h, solid, rnd }) => {
  // tipped from a barrow, dug into on the right; its edge runs out thin and ragged
  const [n, rings] = [18, 7];
  const [cx, cz] = [w * 0.46, d * 0.47];
  const ragged = Array.from({ length: n }, () => 0.93 + rnd() * 0.07);
  const k = h - 0.03;
  const high = (r: number, x: number, z: number): number => {
    const slope = k * (1 - r) ** 1.05 * (1 + 0.35 * r * (1 - r));
    // the bite the shovel took
    const bite = Math.exp(-(((x - w * 0.76) / 0.18) ** 2 + ((z - d * 0.72) / 0.17) ** 2));
    return Math.max(0.001, slope * (1 - 0.62 * bite) + 0.012 * Math.sin(x * 31 + z * 17) * r * (1 - r) * 4);
  };
  const rows = Array.from({ length: rings + 1 }, (_, j) => {
    const r = 1 - j / rings;
    return ring(0, 0, 0, 1, 1, n, 0.95).map((p, i): P3 => {
      const q = r * (r > 0.5 ? ragged[i] : 1);
      const [x, z] = [cx + p[0] * q * (p[0] < 0 ? cx - 0.01 : w - cx - 0.01), cz + p[1] * q * (p[1] < 0 ? cz - 0.01 : d - cz - 0.01)];
      return [x, z, j === 0 ? 0.001 : high(r, x, z)];
    });
  });
  skin(m, rows, page(0xf2ece2, 1), (i, j) => spot('sand', rows[j][i % n][0] / w, rows[j][i % n][1] / d));
  // the shovel lies across it, its blade in the bite
  const blade = finish('steel', 0x8b857b, 0.5);
  const tip: P3 = [w * 0.88, d * 0.71, 0.05];
  const l = unit(sub([w * 0.5, d * 0.81, 0.12], tip));
  const a = unit(cross(l, [0, 0, 1]));
  m.plate(tip, l, add([0, 0, 0], a, -1), [[-0.03, 0], [0.05, 0.085], [0.24, 0.1], [0.265, 0.06], [0.265, -0.06], [0.24, -0.1], [0.05, -0.085]], 0.006, blade);
  const [neck, start, end]: P3[] = [add(tip, l, 0.33), add(tip, l, 0.24), [0.02, d * 0.95, 0.15]];
  const join = add(neck, unit(sub(end, neck)), 0.12);
  m.tube([join, end], 0.0165, finish('wood', 0xa78b68, 0.7), 8);
  m.tube([start, neck, join], 0.021, blade, 8);
  solid(w * 0.1, w * 0.88, d * 0.1, d * 0.88, 0, k * 0.22);
  solid(w * 0.2, w * 0.74, d * 0.2, d * 0.75, k * 0.22, k * 0.5);
  solid(w * 0.32, w * 0.6, d * 0.32, d * 0.61, k * 0.5, k * 0.85);
};

export const PIECES: Record<string, Maker> = {
  bigJars,
  smallJars,
  tallJar,
  jarShelves,
  oilTins,
  appleCrates,
  sacks,
  flourSacks,
  workbench,
  toolBoard,
  boiler,
  fuelTank,
  woodStack,
  firewood,
  copperStill,
  coolingBarrel,
  demijohns,
  breadOven,
  ovenHood,
  peels,
  doughBench,
  bakeryCounter,
  trayRack,
  doughMixer,
  formicaTable,
  blockStack,
  trestle,
  aLadder,
  tileBoxes,
  sandHeap,
};
