import { type Finish, type P2, type P3, type RoomMesh, finish } from '../rooms';
import type { Maker } from './piece';

/** Things to sit and lie on, and what lies on the floor. Woven and printed pictures: tools/houses/prints/rug.py. */

// --- looks -------------------------------------------------------------------------------------------------

/** A stretch of a picture: from where, to where (metres, or parts of a page), and how much of the thing it covers. */
type Band = readonly [from: number, to: number, share: number];

/** What a cloth looks like: its picture along s (`cols`) and along t (`rows`). `turned`: the picture lies on its side. */
interface Look {
  f: Finish;
  cols: readonly Band[];
  rows: readonly Band[];
  turned?: boolean;
}

/** Plain stuff over something `w` by `h` metres. */
const plain = (f: Finish, w: number, h: number, turned = false): Look => ({ f, cols: [[0, w, 1]], rows: [[0, h, 1]], turned });

const RUG = finish('rug');
const PX = 1 / 512;
type Rect4 = readonly [x0: number, y0: number, x1: number, y1: number];
/** The blocks of the page, in its points. */
const block = (i: number, j: number): Rect4 => [165 + i * 87, 2 + j * 75, 247 + i * 87, 72 + j * 75];
const [CANE, CROSS, STAR, SATIN] = [0, 1, 2, 3].map((i) => block(i, 0));
const [RINGS, ROSES, PATCHES, DAMASK] = [0, 1, 2, 3].map((i) => block(i, 1));
const [CHECKS, , LINEN, NAVY] = [0, 1, 2, 3].map((i) => block(i, 2));
const FIELD: Rect4 = [0, 0, 160, 224];
/** The strips: they go on for ever along the page; [top, bottom]. */
const STRIP = {
  border: [227, 273],
  chain: [275, 309],
  guls: [311, 343],
  hooks: [345, 371],
  peaks: [373, 391],
  esses: [393, 411],
  lines: [413, 427],
  gems: [429, 449],
  crochet: [451, 483],
  stripes: [485, 490],
  ticking: [492, 496],
  fringe: [498, 510],
} as const;
type StripName = keyof typeof STRIP;

/** `n` stretches from `a` to `b` and back again, so the picture meets itself. */
const mirrored = (a: number, b: number, n: number, first: 0 | 1 = 0): Band[] =>
  Array.from({ length: n }, (_, i) => ((i + first) % 2 ? [(b - 0.5) * PX, (a + 0.5) * PX, 1] : [(a + 0.5) * PX, (b - 0.5) * PX, 1]));

/** A block of the page laid mirrored, `nx` by `ny` times; its top left corner comes in the middle of a pair. */
const tiled = (r: Rect4, nx: number, ny: number, f: Finish = RUG, turned = false): Look => ({
  f,
  cols: turned ? mirrored(r[1], r[3], nx, 1) : mirrored(r[0], r[2], nx, 1),
  rows: turned ? mirrored(r[0], r[2], ny, 1) : mirrored(r[1], r[3], ny, 1),
  turned,
});

/** One band of a strip: `cm` wide; `-name` is the same upside down. */
type Weave = readonly [name: StripName | `-${StripName}`, cm: number];
/** Bands of weaving side by side, `run` metres long; one page is `page` metres of it. `turned`: the bands run along t. */
const woven = (bands: readonly Weave[], run: number, page = 1.5, turned = false, f: Finish = RUG): Look => {
  const across = bands.map(([name, cm]): Band => {
    const up = name.startsWith('-');
    const [a, b] = STRIP[(up ? name.slice(1) : name) as StripName];
    return up ? [(b - 0.5) * PX, (a + 0.5) * PX, cm] : [(a + 0.5) * PX, (b - 0.5) * PX, cm];
  });
  const along: Band[] = [[0, run / page, 1]];
  return turned ? { f, cols: across, rows: along, turned } : { f, cols: along, rows: across };
};

const cloth = (colour: number, roughness?: number): Finish => finish('cloth', colour, roughness);
const wood = (colour: number, roughness?: number): Finish => finish('wood', colour, roughness);

const WALNUT = wood(0x89603f, 0.44);
const WALNUT_DARK = wood(0x644632, 0.44);
const OAK = wood(0xa87f55);
const BEECH = wood(0x82523a, 0.42);
const BRASS = finish('brass', 0xc29a50);
const SHEET = cloth(0xe6dfcd);

// --- shapes ------------------------------------------------------------------------------------------------

const add = (p: P3, q: P3, k = 1): P3 => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const sub = (p: P3, q: P3): P3 => add(p, q, -1);
const cross = (p: P3, q: P3): P3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const dot = (p: P3, q: P3): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const unit = (p: P3): P3 => {
  const l = Math.hypot(...p) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** `n` equal steps from 0 to 1. */
const steps = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => i / n);

/** The places where the picture starts afresh, put in among the corners a shape needs anyway. */
function breaks(own: readonly number[], bands: readonly Band[]): number[] {
  const total = bands.reduce((s, b) => s + b[2], 0);
  let run = 0;
  const all = [...own, ...bands.map((b) => (run += b[2]) / total)].sort((a, b) => a - b);
  // (two that nearly meet: the picture's own is kept)
  const firm = new Set(all.filter((v) => !own.includes(v)));
  return all.filter((v, i) => {
    const near = [all[i - 1], all[i + 1]].filter((o) => o !== undefined && Math.abs(o - v) < 0.012);
    if (v <= 0 || v >= 1) return i === 0 || i === all.length - 1;
    return firm.has(v) || !near.some((o) => firm.has(o) || o === 0 || o === 1);
  });
}
/** Where on the picture `v` (0 to 1) lies, in the stretch that `mid` is in. */
function placeOn(bands: readonly Band[], v: number, mid: number): number {
  const total = bands.reduce((s, b) => s + b[2], 0);
  let run = 0;
  for (const [i, [a, b, share]] of bands.entries()) {
    const next = run + share / total;
    if (mid < next || i === bands.length - 1) return a + (b - a) * ((v - run) / (next - run));
    run = next;
  }
  return 0;
}

/**
 * A smooth skin: `at(s, t)`, both 0 to 1, with corners at `ss` and `ts`.
 * `out` says which side is the outside at a point. `chart`: lit from the
 * shared picture (big, nearly flat things) and not corner by corner.
 */
function skin(m: RoomMesh, at: (s: number, t: number) => P3, ss: readonly number[], ts: readonly number[], look: Look, out: (p: P3, s: number, t: number) => P3, chart = false): void {
  const [us, vs] = [breaks(ss, look.cols), breaks(ts, look.rows)];
  const e = 1e-3;
  const grid = us.map((s) =>
    vs.map((t) => {
      const p = at(s, t);
      const du = sub(at(Math.min(1, s + e), t), at(Math.max(0, s - e), t));
      const dv = sub(at(s, Math.min(1, t + e)), at(s, Math.max(0, t - e)));
      const n = unit(cross(du, dv));
      return { p, n: dot(n, out(p, s, t)) < 0 ? ([-n[0], -n[1], -n[2]] as P3) : n };
    }),
  );
  const far = (a: P3, b: P3): number => Math.hypot(...sub(a, b));
  const over = [0];
  const down = [0];
  const [mi, mj] = [us.length >> 1, vs.length >> 1];
  for (let i = 1; i < us.length; i++) over.push(over[i - 1] + far(grid[i][mj].p, grid[i - 1][mj].p));
  for (let j = 1; j < vs.length; j++) down.push(down[j - 1] + far(grid[mi][j].p, grid[mi][j - 1].p));
  const id = chart ? m.chart(over[over.length - 1], down[down.length - 1]) : null;
  for (let i = 0; i + 1 < us.length; i++) {
    for (let j = 0; j + 1 < vs.length; j++) {
      const [ms, mt] = [(us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2];
      const cells = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].filter(([a, b], k, l) => {
        const [c, d] = l[(k + 3) % 4];
        return far(grid[a][b].p, grid[c][d].p) > 1e-5;
      });
      if (cells.length < 3) continue;
      const uv = cells.map(([a, b]): [number, number] => {
        const [u, v] = [placeOn(look.cols, us[a], ms), placeOn(look.rows, vs[b], mt)];
        return look.turned ? [v, u] : [u, v];
      });
      const ns = cells.map(([a, b]) => grid[a][b].n);
      m.face(
        cells.map(([a, b]) => grid[a][b].p),
        unit(ns.reduce((s, n) => add(s, n), [0, 0, 0] as P3)),
        look.f,
        uv,
        'fit',
        id,
        id === null ? [] : cells.map(([a, b]): [number, number] => [over[a], down[b]]),
        ns,
      );
    }
  }
}

/** A point `t` (0 to 1) of the way along a line of points. */
function walk<T extends readonly number[]>(path: readonly T[]): { at: (t: number) => T; stops: number[]; length: number } {
  const run = [0];
  for (let i = 1; i < path.length; i++) run.push(run[i - 1] + Math.hypot(...path[i].map((v, k) => v - path[i - 1][k])));
  const length = run[run.length - 1];
  return {
    length,
    stops: run.map((r) => r / length),
    at: (t) => {
      const r = Math.max(0, Math.min(1, t)) * length;
      let i = 1;
      while (i < path.length - 1 && run[i] < r) i++;
      const k = (r - run[i - 1]) / (run[i] - run[i - 1] || 1);
      return path[i].map((v, q) => mix(path[i - 1][q], v, k)) as unknown as T;
    },
  };
}

/** A smooth line through the given points, `n` pieces to each stretch. */
function bend<T extends readonly number[]>(pts: readonly T[], n = 3): T[] {
  const out: T[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    for (let q = 0; q < n; q++) {
      const t = q / n;
      out.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)) as unknown as T);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * A bar along `path` whose thickness changes: `r` at each point, or one for
 * all. `flat`: how thick it is across `side` (1: as thick as the other way).
 */
function bar(m: RoomMesh, path: readonly P3[], r: number | readonly number[], f: Finish, sides = 6, opt: { caps?: boolean; side?: P3; flat?: number } = {}): void {
  const n = path.length;
  const thick = (i: number): number => (typeof r === 'number' ? r : r[i]);
  const way = path.map((_, i) => unit(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)])));
  let side = opt.side ?? unit(cross(way[0], Math.abs(way[0][2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  const rings = path.map((p, i) => {
    side = unit(add(side, way[i], -dot(side, way[i])));
    const other = cross(way[i], side);
    return Array.from({ length: sides }, (_, k) => {
      const a = (2 * Math.PI * (k + 0.5)) / sides;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const flat = opt.flat ?? 1;
      const n3 = unit(add([side[0] * c, side[1] * c, side[2] * c], other, s * flat));
      return { p: add(add(p, side, c * thick(i) * flat), other, s * thick(i)), n: n3, a };
    });
  });
  let run = 0;
  for (let i = 0; i + 1 < n; i++) {
    const len = Math.hypot(...sub(path[i + 1], path[i]));
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const q = [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]];
      const wide = (2 * Math.PI * thick(0)) / sides;
      m.face(q.map((c) => c.p), unit(q.reduce((s, c) => add(s, c.n), [0, 0, 0] as P3)), f, [[run, k * wide], [run, (k + 1) * wide], [run + len, (k + 1) * wide], [run + len, k * wide]], 'fit', null, [], q.map((c) => c.n));
    }
    run += len;
  }
  if (!opt.caps) return;
  for (const [i, s] of [[0, -1], [n - 1, 1]] as const) m.face(rings[i].map((c) => c.p), way[i].map((v) => v * s), f, rings[i].map((c): [number, number] => [Math.cos(c.a) * thick(i), Math.sin(c.a) * thick(i)]));
}

/** From 0..1 across a cushion to -1..1; with `more` above 1 its picture goes down its sides without being drawn out. */
const flow = (s: number, more = 1): number => Math.sign(s - 0.5) * (1 - (1 - Math.abs(s * 2 - 1)) ** more);

/** Where a cushion's cloth lies when it is stuffed, `a` and `b` from -1 to 1: sides drawn in by `ear` between blunt corners. */
const sewn = (a: number, b: number, w: number, h: number, ear: number): P2 => {
  const c = 1 - 0.075 * (a * b) ** 6;
  return [(w / 2) * a * c * (1 - ear * (1 - b * b) * a * a), (h / 2) * b * c * (1 - ear * (1 - a * a) * b * b)];
};

/**
 * A stuffed cushion: two skins sewn together at the edge, its sides drawn in
 * a little between the corners. `o`: its middle; `right` and `up`: unit
 * directions of its width and height; its front is towards `right` x `up`
 * turned to the viewer. `back`: how its other side looks (left out: not seen). `flow`: see above.
 */
function cushion(m: RoomMesh, o: P3, right: P3, up: P3, w: number, h: number, t: number, look: Look, opt: { back?: Look; n?: readonly number[]; plump?: number; ears?: number; dent?: number; flow?: number } = {}): void {
  const out = unit(cross(up, right));
  const line = opt.n ?? [0, 0.08, 0.27, 0.5, 0.73, 0.92, 1];
  const face = (side: 1 | -1) => (s: number, v: number): P3 => {
    const [a, b] = [flow(s, opt.flow), flow(v, opt.flow)];
    const ear = opt.ears ?? 0.045;
    const [x, y] = sewn(a, b, w, h, ear);
    const z = (t / 2) * side * ((1 - a * a) * (1 - b * b)) ** (opt.plump ?? 0.52) - (opt.dent ?? 0) * Math.exp(-((a - 0.12) ** 2 + (b + 0.1) ** 2) * 6) * side;
    return add(add(add(o, right, x), up, y), out, z);
  };
  const flip: P3 = [-out[0], -out[1], -out[2]];
  // (rows of a picture run down)
  skin(m, (s, v) => face(1)(s, 1 - v), line, line, look, () => out);
  if (opt.back) skin(m, (s, v) => face(-1)(s, 1 - v), [0, 0.15, 0.85, 1], [0, 0.15, 0.85, 1], opt.back, () => flip);
}

/** Half round corners for a mattress seen from its end: from the back over the top and down the front, [z, y]. */
function over(z0: number, z1: number, y0: number, y1: number, r: number, crown = 0, n = 3): P2[] {
  const arc = steps(n).map((k): P2 => [z1 - r + r * Math.sin((k * Math.PI) / 2), y1 - r + r * Math.cos((k * Math.PI) / 2)]);
  return [[z0, y1], ...(crown ? [[(z0 + z1) / 2, y1 + crown] as P2] : []), ...arc, [z1 - 0.012, y0]];
}

/**
 * Something with the same outline all along: a mattress, a folded quilt.
 * `line`: its outline [z, y]; it runs from x0 to x1, its ends drawn in by
 * `end`. `ends`: what the ends are covered with.
 */
function roll(m: RoomMesh, line: readonly P2[], x0: number, x1: number, look: (length: number) => Look, end: { by: number; f?: Finish }, xs: readonly number[] = [0, 1], sag = 0): void {
  const w = walk(line);
  const mid: P2 = [line.reduce((s, p) => s + p[0], 0) / line.length, line.reduce((s, p) => s + p[1], 0) / line.length];
  const long = x1 - x0;
  const k = end.by / long;
  const at = (s: number, t: number): P3 => {
    const p = w.at(t);
    // (0 in the middle, 1 at the very end: a quarter round)
    const e = Math.max(0, 1 - Math.min(s, 1 - s) / k);
    const q = (1 - Math.sqrt(Math.max(0, 1 - e * e))) * end.by;
    const l = Math.hypot(p[0] - mid[0], p[1] - mid[1]);
    const dip = sag * (0.5 - 0.5 * Math.cos(s * Math.PI * 6));
    const k2 = Math.min(0.9, q / l);
    // (its underside stays where it lies)
    return [x0 + s * long, mix(p[0], mid[0], k2), (p[1] > mid[1] ? mix(p[1], mid[1], k2) : p[1]) - dip * Math.max(0, p[1] - mid[1]) * 8];
  };
  const all = end.by ? [...new Set([0, k * 0.3, k, ...xs.filter((v) => v > k * 1.5 && v < 1 - k * 1.5), 1 - k, 1 - k * 0.3, 1])] : [...xs];
  skin(m, at, all, w.stops, look(w.length), (p) => [0, p[1] - mid[0], p[2] - mid[1]]);
  if (!end.f) return;
  for (const s of [0, 1]) {
    // (and back along the bottom, where the skin does not go)
    const pts = [...w.stops.map((t) => at(s, t)), [s ? x1 - end.by : x0 + end.by, line[0][0], line[line.length - 1][1]] as P3];
    m.face(pts, [s ? 1 : -1, 0, 0], end.f, pts.map((p): [number, number] => [p[1], p[2]]));
  }
}

/** A bolster lying front to back, its front end gathered round a button; its back end is out of sight. */
function bolster(m: RoomMesh, x: number, y: number, z0: number, z1: number, r: number, look: Look, end: Finish): void {
  const n = 14;
  const p = walk<P2>([[z0, r * 0.9], [z1 - 0.034, r], [z1 - 0.01, r * 0.86], [z1, r * 0.6]]);
  const on = (s: number, q: number, z: number): P3 => [x + Math.sin(s * 2 * Math.PI) * q, z, y + Math.cos(s * 2 * Math.PI) * q * 0.94];
  skin(m, (s, t) => {
    const [z, q] = p.at(t);
    return on(s, q, z);
  }, steps(n), p.stops, look, (c) => [c[0] - x, 0, c[2] - y]);
  // pleats run in to the button: every other one stands a little proud
  for (let i = 0; i < n; i++) {
    const tilt = i % 2 ? 0.45 : -0.45;
    const a = ((i + 0.5) / n) * 2 * Math.PI;
    m.face([on(i / n, r * 0.6, z1), on((i + 1) / n, r * 0.6, z1), [x, z1 - 0.014, y]], unit([Math.cos(a) * tilt, 1, -Math.sin(a) * tilt]), end, [[0, 0], [0.05, 0], [0.02, 0.08]]);
  }
  const button = steps(6).slice(0, 6);
  m.face(button.map((s) => on(s, 0.013, z1 + 0.001)), [0, 1, 0], end, button.map((s): [number, number] => [Math.sin(s * 6.28) * 0.013, Math.cos(s * 6.28) * 0.013]), 'fit', null, [], button.map((s) => unit([Math.sin(s * 2 * Math.PI), 0.7, Math.cos(s * 2 * Math.PI)])));
}

// --- pieces ------------------------------------------------------------------------------------------------

// A chamfered box stops short of a side it leaves out, by the width of the chamfer: such ends reach that much further into
// what hides them.

// (from the wall to the front edge and down: the hooked band where one sits, the peaks along the edge)
const KILIM: Weave[] = [['-lines', 7], ['gems', 8], ['lines', 6], ['-hooks', 11], ['hooks', 11], ['-lines', 6], ['peaks', 9], ['-esses', 9], ['lines', 6], ['-gems', 8], ['-lines', 7]];

/** What the diwans are dressed in: the mattress (`side`: its ends), the piping, the cushions (every other one `first`, the rest silk in colour `silk`), the bolsters and the small ones. */
const DIWANS: readonly { base: 'panels' | 'masonry'; wood: Finish; cover: (w: number, l: number) => Look; side: Finish; pipe: number; back: Finish; first?: (w: number) => Look; silk: number; round: () => Look; tip: Finish; small: Rect4 }[] = [
  {
    base: 'panels', wood: WALNUT, cover: (w) => woven(KILIM, w, 2.1), side: cloth(0x96584a), pipe: 0x33291f, back: cloth(0x8c5446), first: () => tiled(STAR, 2, 2), silk: 0xb0705c,
    round: () => woven([['gems', 6], ['lines', 6], ['-hooks', 9], ['hooks', 9], ['-lines', 6], ['gems', 6]], 0.56, 1.7), tip: cloth(0x7a3428), small: CROSS,
  },
  {
    base: 'masonry', wood: OAK, cover: (w) => woven([['stripes', 1]], w, 1.15), side: cloth(0xd6cbb2), pipe: 0x4a5f80, back: cloth(0x71828f), first: (wide) => woven([['stripes', 1]], wide, 1.15), silk: 0x8fa2b0,
    round: () => plain(cloth(0xd2c7ae), 0.56, 0.4), tip: cloth(0xc4b89e), small: STAR,
  },
  {
    base: 'panels', wood: WALNUT_DARK, cover: (w, l) => plain(cloth(0x5c6c54, 0.8), w, l), side: cloth(0x505f4a), pipe: 0xa58a4e, back: cloth(0x64735a, 0.8), silk: 0x768c70,
    round: () => plain(cloth(0x84683c, 0.8), 0.56, 0.4), tip: cloth(0x745a34, 0.8), small: CROSS,
  },
  {
    base: 'panels', wood: OAK, cover: (w, l) => tiled(CHECKS, 2 * Math.round(w / 0.5), Math.round(l / 0.22)), side: cloth(0x86705a), pipe: 0x4a3a2c, back: cloth(0x7c5a40), first: (wide) => plain(cloth(0xa8674f), wide, 0.4), silk: 0xc9b184,
    round: () => plain(cloth(0xa8674f), 0.56, 0.4), tip: cloth(0x8a4632), small: ROSES,
  },
];

const diwan: Maker = ({ m, w, d, h, kind, solid, rnd }) => {
  const style = DIWANS[kind % DIWANS.length];
  const seat = 0.42;
  const base = 0.27;
  const front = d - 0.035;
  if (style.base === 'panels') {
    // a boxed-in frame: a plinth set back, rails and posts, sunk panels
    m.box(0.02, w - 0.02, 0, front - 0.045, 0, 0.05, wood(0x2e211a), { skip: ['y0', 'y1', 'b0'] });
    m.box(0, w, front - 0.03, front, base - 0.055, base, style.wood, { bevel: 0.005, skip: ['b0'] });
    m.box(0, w, front - 0.03, front, 0.045, 0.095, style.wood, { bevel: 0.004, skip: ['b0'] });
    const n = Math.max(2, Math.round(w / 0.62));
    for (let i = 0; i <= n; i++) {
      const x = mix(0.03, w - 0.03, i / n);
      m.box(x - 0.03, x + 0.03, front - 0.025, front - 0.004, 0.085, base - 0.045, style.wood, { skip: ['b0', 'y0', 'y1'] });
    }
    m.plane([0.03, front - 0.02, 0.09], [w - 0.06, 0, 0], [0, 0, base - 0.14], [0, 1, 0], style.wood, { layer: 'fit', uv0: [0.3, 0.1] });
    for (const [x, out] of [[0, -1], [w, 1]]) m.plane([x, 0, 0.045], [0, front - 0.025, 0], [0, 0, base - 0.05], [out, 0, 0], style.wood, { layer: 'fit', loose: true });
  } else {
    // built of stone and plastered, with a board along the edge
    m.box(0, w, 0, front - 0.02, 0, base - 0.035, finish('lime', 0xe2d8c4), { skip: ['y0', 'y1', 'b0'] });
    m.box(-0.004, w + 0.004, front - 0.12, front, base - 0.035, base, style.wood, { bevel: 0.006, skip: ['b0'] });
    // (and back to the wall along both ends)
    for (const [x0, x1] of [[-0.004, 0.05], [w - 0.05, w + 0.004]]) m.box(x0, x1, 0, front - 0.117, base - 0.035, base, style.wood, { skip: ['b0', 'b1', 'y0'] });
  }

  m.plane([0, 0, base - 0.005], [w, 0, 0], [0, front - 0.01, 0], [0, 0, 1], style.wood, { layer: 'fit', loose: true });

  // the mattress, its cover hanging over the front edge
  const line = over(0.01, front + 0.018, base + 0.004, seat, 0.045, 0.012);
  const n = Math.max(2, Math.round(w / 0.58));
  roll(m, line, 0.004, w - 0.004, (l) => style.cover(w, l), { by: 0.04, f: style.side }, steps(6), 0.012);
  // piping where the top meets the front
  m.tube([[0.06, front + 0.016, base + 0.011], [w - 0.06, front + 0.016, base + 0.011]], 0.007, cloth(style.pipe), 5, 'fit', false);

  // cushions along the wall, leaning on it
  const high = h - seat + 0.045;
  const wide = (w - 0.06) / n;
  const lean = 0.26;
  for (let i = 0; i < n; i++) {
    const roll_ = (rnd() - 0.5) * 0.05;
    const a = lean + (rnd() - 0.5) * 0.05;
    const right: P3 = [Math.cos(roll_), 0, Math.sin(roll_)];
    const up = unit([-Math.sin(roll_), -Math.sin(a), Math.cos(a)]);
    const o: P3 = [0.03 + wide * (i + 0.5), 0.155, seat - 0.025 + high / 2];
    const look = i % 2 === 0 && style.first ? style.first(wide) : tiled(DAMASK, 2, 2, finish('rug', style.silk, 0.85));
    cushion(m, o, right, up, wide * 1.01, high, 0.26, look, { back: plain(style.back, wide, high) });
  }

  // a bolster at each end, and a small cushion somebody has used
  const [r, y] = [0.092, seat + 0.082];
  const ends = w > 2 ? [0.105, w - 0.105] : [w - 0.105];
  for (const x of ends) bolster(m, x, y, 0.2, front - 0.02, r, style.round(), style.tip);
  for (const [x, turn] of w > 2 ? [[0.42, 0.35], [w * 0.64, -0.12]] : [[0.3, 0.3]]) {
    const up = unit([0.05, -0.5, 0.86]);
    const right = unit([Math.cos(turn), Math.sin(turn) * 0.86, Math.sin(turn) * 0.5]);
    cushion(m, [x, 0.33, seat + 0.165], right, unit(sub(up, [right[0] * dot(up, right), right[1] * dot(up, right), right[2] * dot(up, right)])), 0.38, 0.36, 0.15, tiled(style.small, 2, 2), { back: plain(cloth(0xb8a684), 0.38, 0.36) });
  }
  solid(0, w, 0, d, 0, seat);
  solid(0, w, 0, 0.27, seat, h);
  for (const x of ends) solid(x - r, x + r, 0.2, front - 0.02, seat, seat + 0.17);
};

/** A flat shape (corners [x, z] going round) at height y, covered with a mirrored block of the page whose cells are `cw` by `cd`. */
function covered(m: RoomMesh, corners: readonly P2[], y: number, r: Rect4, cw: number, cd: number): void {
  const cut = (poly: P2[], k: 0 | 1, at: number, keep: 1 | -1): P2[] =>
    poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const [a, b] = [(p[k] - at) * keep, (q[k] - at) * keep];
      const list: P2[] = a >= 0 ? [p] : [];
      if (a * b < 0) list.push([mix(p[0], q[0], a / (a - b)), mix(p[1], q[1], a / (a - b))]);
      return list;
    });
  const lo = (k: 0 | 1): number => Math.min(...corners.map((c) => c[k]));
  const hi = (k: 0 | 1): number => Math.max(...corners.map((c) => c[k]));
  for (let i = Math.floor(lo(0) / cw); i * cw < hi(0); i++) {
    for (let j = Math.floor(lo(1) / cd); j * cd < hi(1); j++) {
      const poly = cut(cut(cut(cut([...corners], 0, i * cw, 1), 0, (i + 1) * cw, -1), 1, j * cd, 1), 1, (j + 1) * cd, -1);
      if (poly.length < 3) continue;
      const fold = (v: number, n: number): number => (Math.abs(n % 2) === 1 ? n + 1 - v : v - n);
      const uv = poly.map(([x, z]): [number, number] => [(r[0] + 0.5 + fold(x / cw, i) * (r[2] - r[0] - 1)) * PX, (r[1] + 0.5 + fold(z / cd, j) * (r[3] - r[1] - 1)) * PX]);
      m.face(poly.map(([x, z]): P3 => [x, z, y]), [0, 0, 1], RUG, uv);
    }
  }
}

const caneChair: Maker = ({ m, w, d, h, solid }) => {
  const cx = w / 2;
  const f = BEECH;
  const cz = d - 0.212;
  const seat = 0.465;
  const both = (pts: P3[]): P3[] => [...pts, ...pts.slice(0, -1).reverse().map((p): P3 => [2 * cx - p[0], p[1], p[2]])];
  // one long rod, steamed and bent: up from the floor, round the top and down again
  const hoop = both([[cx - 0.205, 0.016, 0], [cx - 0.176, 0.07, 0.24], [cx - 0.166, 0.108, 0.455], [cx - 0.182, 0.078, 0.63], [cx - 0.15, 0.036, h - 0.115], [cx - 0.082, 0.02, h - 0.032], [cx, 0.017, h - 0.014]]);
  bar(m, bend(hoop, 2), 0.0145, f, 6);
  // the smaller hoop inside it
  const inner = both([[cx - 0.112, 0.068, seat - 0.02], [cx - 0.124, 0.062, 0.6], [cx - 0.1, 0.04, 0.71], [cx - 0.05, 0.03, 0.762], [cx, 0.028, 0.776]]);
  bar(m, bend(inner, 2), 0.0105, f, 5);
  // the seat: a bent ring, cane drawn through it
  m.lathe(cx, cz, seat - 0.04, [[0.178, 0], [0.202, 0.006], [0.21, 0.024], [0.202, 0.04], [0.176, 0.041], [0.17, 0.034]], f, 17);
  covered(m, Array.from({ length: 18 }, (_, i): P2 => [cx + Math.cos((i * Math.PI) / 9) * 0.172, cz + Math.sin((i * Math.PI) / 9) * 0.172]), seat - 0.005, CANE, 0.084, 0.071);
  // front legs, a ring to hold all four
  for (const s of [-1, 1]) bar(m, [[cx + s * 0.118, cz + 0.128, seat - 0.035], [cx + s * 0.128, cz + 0.15, 0.3], [cx + s * 0.143, cz + 0.173, 0.12], [cx + s * 0.153, cz + 0.196, 0]], [0.016, 0.0165, 0.0145, 0.0125], f, 7);
  const ring = Array.from({ length: 14 }, (_, i): P3 => [cx + Math.sin((i * 2 * Math.PI) / 13) * 0.176, cz - 0.004 + Math.cos((i * 2 * Math.PI) / 13) * 0.182, 0.24]);
  bar(m, ring, 0.0085, f, 4);
  solid(cx - 0.21, cx + 0.21, cz - 0.21, cz + 0.21, seat - 0.04, seat);
  solid(cx - 0.19, cx + 0.19, 0.01, 0.09, seat, h);
  for (const x of [cx - 0.2, cx + 0.16]) for (const z of [0.01, d - 0.07]) solid(x, x + 0.04, z, z + 0.05, 0, seat - 0.04);
};

const stool: Maker = ({ m, w, d, h, kind, solid }) => {
  const [cx, cz] = [w / 2, d / 2];
  const r = Math.min(w, d) / 2 - 0.015;
  const f = [OAK, wood(0x5f7a64, 0.55), WALNUT][kind % 3];
  const top = kind % 3 === 1 ? OAK : f;
  m.lathe(cx, cz, h - 0.036, [[r - 0.03, 0], [r - 0.006, 0.008], [r, 0.02], [r - 0.012, 0.036]], top, 16);
  // (a board: its grain runs straight across)
  const disc = Array.from({ length: 16 }, (_, i): P2 => [cx + (r - 0.012) * Math.cos((i * Math.PI) / 8), cz + (r - 0.012) * Math.sin((i * Math.PI) / 8)]);
  m.face(disc.map(([x, z]): P3 => [x, z, h]), [0, 0, 1], top, disc.map(([x, z]): [number, number] => [x + 0.3, z]));
  const at = (i: number, y: number): P3 => {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const q = mix(r + 0.045, r - 0.045, y / h);
    return [cx + Math.cos(a) * q, cz + Math.sin(a) * q, y];
  };
  for (let i = 0; i < 4; i++) {
    bar(m, [at(i, 0), at(i, h * 0.45), at(i, h - 0.03)], [0.014, 0.0185, 0.0145], f, 6);
    const y = i % 2 ? 0.2 : 0.27;
    bar(m, [at(i, y), at(i + 1, y)], 0.0105, f, 5);
  }
  solid(cx - r, cx + r, cz - r, cz + r, h - 0.036, h);
  for (let i = 0; i < 4; i++) {
    const p = at(i, h * 0.4);
    solid(p[0] - 0.03, p[0] + 0.03, p[1] - 0.03, p[1] + 0.03, 0, h - 0.036);
  }
};


/** A bed's cover: its outline across the bed ([x, y], from one hem over the top to the other), and where it starts and ends. */
interface Spread {
  line: P2[];
  z0: number;
  z1: number;
  hem: number;
}

/** The outline of a cover over a mattress from x0 to x1 with its top at `top`, hanging to `hem`; `r`: how round its edges are. */
function spreadOver(x0: number, x1: number, z0: number, z1: number, top: number, hem: number, r = 0.07, crown = 0.02): Spread {
  const half = [[x0, hem], [x0 + 0.002, mix(hem, top - r, 0.55)], ...steps(3).map((k): P2 => [x0 + r - r * Math.cos((k * Math.PI) / 2), top - r + r * Math.sin((k * Math.PI) / 2)]), [mix(x0, x1, 0.3), top + crown * 0.8]] as P2[];
  return { line: [...half, [(x0 + x1) / 2, top + crown], ...half.slice().reverse().map((p): P2 => [x0 + x1 - p[0], p[1]])], z0, z1, hem };
}

/** The part of a picture between two places (0 to 1) along it. */
function crop(bands: readonly Band[], from: number, to: number): Band[] {
  const total = bands.reduce((s, b) => s + b[2], 0);
  let run = 0;
  return bands.flatMap(([a, b, share]): Band[] => {
    const [lo, hi] = [Math.max(from, run), Math.min(to, run + share / total)];
    const at = (v: number): number => mix(a, b, ((v - run) * total) / share);
    const part: Band[] = hi - lo > 1e-4 ? [[at(lo), at(hi), hi - lo]] : [];
    run += share / total;
    return part;
  });
}

/** Draws a cover: over the top, down both sides in soft folds, and (`foot`) down the end of the bed, its picture going on. */
function drape(m: RoomMesh, c: Spread, dress: (across: number, long: number) => Look, opt: { zs?: readonly number[]; fold?: number; foot?: boolean } = {}): void {
  const w = walk(c.line);
  const [x0, x1] = [c.line[0][0], c.line[c.line.length - 1][0]];
  const mid = (x0 + x1) / 2;
  const top = Math.max(...c.line.map((p) => p[1]));
  const long = c.z1 - c.z0;
  const fold = opt.fold ?? 0.012;
  const look = dress(w.length, long);
  const at = (s: number, t: number): P3 => {
    const [x, y] = w.at(s);
    const z = c.z0 + long * t;
    const loose = Math.max(0, (top - 0.08 - y) / (top - c.hem)) * fold * Math.min(1, (1 - t) * 5);
    return [x + Math.sign(x - mid) * loose * (0.4 + 0.6 * Math.sin(z * 9.1) + 0.5 * Math.sin(z * 17.3 + 1)), z, y];
  };
  skin(m, at, w.stops, opt.zs ?? steps(6), look, (p) => [p[0] - mid, 0, (p[2] - c.hem) * 1.4]);
  if (!opt.foot) return;
  const edge = walk(c.line.slice(2, -2));
  const r = 0.055;
  const drop = top - c.hem;
  const fall = walk<P2>([...steps(3).map((k): P2 => [r * Math.sin((k * Math.PI) / 2), r * (1 - Math.cos((k * Math.PI) / 2))]), [r, drop]]);
  const under: Look = { ...look, cols: crop(look.cols, w.stops[2], 1 - w.stops[2]), rows: crop(look.rows, 0, Math.min(1, fall.length / long)) };
  skin(m, (s, t) => {
    const [x, y] = edge.at(s);
    const [out, down] = fall.at(t);
    // (round corners, meeting the sides)
    const k = Math.min(1, (Math.min(x - x0, x1 - x) - 0.002) / 0.07);
    return [x, c.z1 + (out + 0.012 * t * (0.5 + 0.5 * Math.sin(x * 13))) * Math.sqrt(Math.max(0, 1 - (1 - k) ** 2)), y - (down * (y - c.hem)) / drop];
  }, edge.stops, fall.stops, under, (p) => [(p[0] - mid) * 0.3, 1, 0.4]);
}

/** Something folded and laid across a bed over its cover, from z0 to z1, `thick` high, in two layers; it hangs `hang` down each side; `wave`: how far its front edge wanders. */
function across(m: RoomMesh, c: Spread, z0: number, z1: number, thick: number, hang: number, look: (across: number, long: number) => Look, wave = 0): void {
  const all = walk(c.line);
  const top = Math.max(...c.line.map((p) => p[1]));
  // the stretch of the cover's outline it lies on
  const from = steps(60).find((k) => all.at(k)[1] > top - hang) ?? 0;
  const e = thick;
  const over_ = walk<P2>(e > 0.03 ? [[z0, 0], [z0, e * 0.8], [z0 + 0.018, e], [z1 - 0.018, e], [z1 + 0.004, e * 0.78], [z1 - 0.006, e * 0.5], [z1 + 0.006, e * 0.25], [z1, 0]] : [[z0, 0], [z0 + 0.004, e], [z1 - 0.006, e], [z1, 0]]);
  const at = (s: number, t: number): P3 => {
    const k = mix(from, 1 - from, s);
    const [a, b] = [all.at(Math.max(0, k - 0.02)), all.at(Math.min(1, k + 0.02))];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const p = all.at(k);
    const [z, up] = over_.at(t);
    return [p[0] - ((b[1] - a[1]) / l) * up, z + (t > 0.5 ? wave * (Math.sin(s * 17) + 0.6 * Math.sin(s * 41 + 1)) : 0), p[1] + ((b[0] - a[0]) / l) * up];
  };
  const mid = (c.line[0][0] + c.line[c.line.length - 1][0]) / 2;
  const ss = all.stops.map((k) => (k - from) / (1 - 2 * from)).filter((k, i) => k > 0.01 && k < 0.99 && i % 2 === 0);
  skin(m, at, [0, ...ss, 1], over_.stops, look(all.length * (1 - 2 * from), over_.length), (p, _, t) => [(p[0] - mid) * 0.5, t < 0.12 ? -1 : t > 0.88 ? 1 : 0, 1]);
}

/** A pillow lying at the head of a bed, its head end raised a little; `turn`: not quite straight. */
function pillow(m: RoomMesh, x: number, z: number, y: number, w: number, d: number, t: number, look: Look, turn = 0, tilt = 0.16): void {
  const right: P3 = [Math.cos(turn), Math.sin(turn), 0];
  const up: P3 = [Math.sin(turn) * Math.cos(tilt), -Math.cos(turn) * Math.cos(tilt), Math.sin(tilt)];
  // (a head has lain in it)
  cushion(m, [x, z, y + t * 0.42 + Math.sin(tilt) * d * 0.4], right, up, w, d, t, look, { back: plain(SHEET, w, d), n: [0, 0.05, 0.2, 0.42, 0.62, 0.82, 0.95, 1], plump: 0.42, ears: 0.055, dent: t * 0.2 });
}
/** Pillow linen: embroidered towards both ends. */
const linen = (colour = 0xffffff): Look => ({ f: finish('rug', colour), cols: [[(LINEN[3] - 0.5) * PX, (LINEN[1] + 0.5) * PX, 1], [(LINEN[1] + 0.5) * PX, (LINEN[3] - 0.5) * PX, 1]], rows: mirrored(LINEN[0], LINEN[2], 2), turned: true });

/** A sheet with the same embroidery along the edge that is turned back. */
const turnedSheet = (a: number): Look => ({ f: RUG, cols: mirrored(LINEN[0], LINEN[2], 2 * Math.round(a / 0.36)), rows: [[(LINEN[1] + 0.5) * PX, (LINEN[3] - 0.5) * PX, 1]] });

/** What a bed under its cover hits: all of it but the air underneath. */
const bedSolid = (p: Parameters<Maker>[0], under: number, top: number, head: number, foot: number): void => {
  p.solid(0.02, p.w - 0.02, 0.05, p.d - 0.03, under, top);
  p.solid(0, p.w, 0, 0.07, 0, head);
  p.solid(0, p.w, p.d - 0.08, p.d, 0, foot);
};

const ironBed: Maker = (p) => {
  const { m, w, d, h, kind } = p;
  const paint = finish('smooth', [0x2a2724, 0xd9cfb6][kind % 2], 0.38);
  const knob: P2[] = [[0.013, 0], [0.021, 0.007], [0.012, 0.016], [0.025, 0.03], [0.027, 0.041], [0.018, 0.056], [0, 0.062]];
  const top = 0.6;
  /** One end of the bed: two posts, two rails, a bow over them, upright bars, and scrolls in the middle (`turns`: how finely they bend). */
  const end = (z: number, high: number, low: number, rail: number, bow: number, turns: number): void => {
    for (const x of [0.034, w - 0.034]) {
      m.tube([[x, z, 0], [x, z, high - 0.062]], 0.0165, paint, 7, 'fit', false);
      m.lathe(x, z, high - 0.062, knob, BRASS, 8);
      m.lathe(x, z, 0, [[0.024, 0], [0.024, 0.02], [0.0165, 0.034]], paint, 8);
      m.lathe(x, z, rail - 0.02, [[0.0165, 0], [0.024, 0.008], [0.024, 0.032], [0.0165, 0.04]], BRASS, 8);
    }
    for (const y of [low, rail]) m.tube([[0.034, z, y], [w - 0.034, z, y]], 0.0105, paint, 6, 'fit', false);
    // the bow springs from the posts, dips, and rises to the middle
    const line = (x: number): number => {
      const u = Math.abs((x - w / 2) / (w / 2 - 0.034));
      return rail + (bow - rail) * (u > 0.72 ? 0.16 + 0.3 * ((u - 0.72) / 0.28) ** 2 : 0.16 + 0.84 * (0.5 + 0.5 * Math.cos((u / 0.72) * Math.PI)));
    };
    bar(m, steps(16).map((k): P3 => [mix(0.034, w - 0.034, k), z, line(mix(0.034, w - 0.034, k))]), 0.0115, paint, 5);
    const n = 10;
    for (let i = 1; i < n; i++) {
      const x = mix(0.034, w - 0.034, i / n);
      if (i === n / 2) continue;
      m.tube([[x, z, low], [x, z, line(x)]], 0.007, paint, 4, 'fit', false);
      if (i % 2 === 0) m.lathe(x, z, mix(low, rail, 0.62), [[0.007, 0], [0.0165, 0.016], [0.007, 0.032]], BRASS, 6);
    }
    // two scrolls back to back on the middle bar, held by a brass collar
    const cy = (low + rail) / 2;
    const r = Math.min(0.075, (rail - low) * 0.26);
    for (const s of [-1, 1]) {
      const curl = steps(turns).map((k): P3 => {
        const e = Math.abs(k * 2 - 1);
        const a = (k * 2 - 1) * 1.65 * Math.PI;
        const q = r * (1 - 0.72 * Math.max(0, (e - 0.3) / 0.7) ** 1.1);
        return [w / 2 + s * (0.008 + r - q * Math.cos(a)), z, cy + 1.35 * q * Math.sin(a)];
      });
      bar(m, curl, curl.map((_, i) => (i === 0 || i === turns ? 0.0095 : 0.0065)), paint, 4, { caps: true });
    }
    m.tube([[w / 2, z, low], [w / 2, z, line(w / 2)]], 0.0065, paint, 5, 'fit', false);
    m.lathe(w / 2, z, cy - 0.02, [[0.009, 0], [0.017, 0.01], [0.017, 0.03], [0.009, 0.04]], BRASS, 6);
  };
  end(0.03, h, 0.62, h - 0.2, h - 0.07, 14);
  end(d - 0.03, h * 0.76, 0.3, h * 0.6, h * 0.71, 22);
  for (const x of [0.056, w - 0.056]) m.box(x - 0.012, x + 0.012, 0.03, d - 0.03, 0.32, 0.36, paint);
  // the bedspread, its squares in rows down the bed
  const c = spreadOver(0.026, w - 0.026, 0.055, d - 0.125, top, 0.22, 0.075);
  drape(m, c, (a, l): Look => {
    // (its bands run down the bed, side by side across it; whole squares both ways)
    const n = 2 * Math.round(a / 0.28);
    const bands = Array.from({ length: n }, (_, i): Weave => [i % 2 ? '-crochet' : 'crochet', 1]);
    return { ...woven(bands, l, 1, true), rows: [[0, Math.round((l * n) / a / 2) / 8, 1]] };
  }, { zs: steps(4), foot: true });
  const pw = w * 0.45;
  pillow(m, w * 0.265, 0.25, top + 0.01, pw, 0.42, 0.17, linen(), 0.03);
  pillow(m, w * 0.735, 0.25, top + 0.01, pw, 0.42, 0.17, linen(), -0.02);
  across(m, c, d - 0.62, d - 0.2, 0.045, 0.2, (a) => tiled(CHECKS, 2 * Math.round(a / 0.46), 3));
  bedSolid(p, 0.24, top + 0.03, h, h * 0.74);
  p.solid(0.06, w - 0.06, 0.06, 0.45, top, top + 0.17);
};

/** An end of the walnut bed: a skin with a bowed top edge, its veneer opened like a book, and a bead round its edge. */
function veneered(m: RoomMesh, w: number, z: number, bow: number, y0: number, top: (u: number) => number, bead: number): void {
  const xs = [0, 0.008, 0.03, 0.065, 0.11, 0.2, 0.34, 0.5, 0.66, 0.8, 0.89, 0.935, 0.97, 0.992, 1];
  const at = (s: number, y: number): P3 => [mix(bead, w - bead, s), z + bow * (1 - (s * 2 - 1) ** 2), y];
  const edge = (s: number): number => top(s * 2 - 1);
  const high = edge(0.5) - y0;
  const look: Look = { f: WALNUT, cols: [[0.06, w * 0.5, 1], [w * 0.5, 0.06, 1]], rows: [[0, high, 1]] };
  skin(m, (s, t) => at(s, mix(y0, edge(s), t)), xs, [0, 1], look, () => [0, 1, 0], true);
  // a line of pale wood let in, following the edge all the way round
  const inset = 0.075;
  const along = (q: number): number => mix(bead + inset, w - bead - inset, q);
  const line: P2[] = [...xs.map((q): P2 => [along(q), edge(q) - inset]), ...[1, 0.75, 0.5, 0.25, 0].map((q): P2 => [along(q), y0 + inset])];
  const pale = wood(0xc4a274, 0.44);
  const sides = line.map((_, i): P2 => {
    const [a, b] = [line[(i + line.length - 1) % line.length], line[(i + 1) % line.length]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [((b[1] - a[1]) / l) * 0.0055, (-(b[0] - a[0]) / l) * 0.0055];
  });
  const on = ([x, y]: P2, n: P2, k: number): P3 => {
    const q = x + n[0] * k;
    return [q, z + 0.006 + bow * (1 - ((2 * (q - bead)) / (w - 2 * bead) - 1) ** 2), y + n[1] * k];
  };
  for (let i = 0; i < line.length; i++) {
    const j = (i + 1) % line.length;
    m.face([on(line[i], sides[i], -1), on(line[j], sides[j], -1), on(line[j], sides[j], 1), on(line[i], sides[i], 1)], [0, 1, 0], pale, [[0, 0], [0.1, 0], [0.1, 0.012], [0, 0.012]]);
  }
  const round = [[bead, z, 0] as P3, ...xs.map((s): P3 => at(s, edge(s))), [w - bead, z, 0] as P3];
  bar(m, round, bead, WALNUT_DARK, 6, { side: [0, 1, 0], flat: 1.25 });
}

const walnutBed: Maker = (p) => {
  const { m, w, d, h, kind } = p;
  const top = 0.52;
  // (round shoulders, and a gentle rise between them)
  const arch = (r: number, rise: number, high: number) => (u: number): number => {
    const near = Math.min(r, ((1 - Math.abs(u)) * w) / 2);
    return high - rise * u * u - (r - Math.sqrt(r * r - (r - near) ** 2));
  };
  veneered(m, w, 0.026, 0.014, 0.22, arch(0.16, 0.12, h - 0.02), 0.02);
  veneered(m, w, d - 0.085, 0.045, 0.12, arch(0.11, 0.05, 0.56), 0.018);
  for (const x of [0.012, w - 0.036]) m.box(x, x + 0.024, 0.04, d - 0.07, 0.2, 0.36, WALNUT, { bevel: 0.004, skip: ['b0', 'b1'] });
  // sheet and mattress, then the eiderdown lying loose on top
  const sheet = spreadOver(0.05, w - 0.05, 0.06, d - 0.2, top, 0.34, 0.06, 0.01);
  drape(m, sheet, (a, l) => plain(SHEET, a, l), { zs: [0, 1], fold: 0, foot: true });
  const down = spreadOver(0.022, w - 0.022, 0.6, d - 0.16, top + 0.085, 0.36, 0.1, 0.035);
  const cover = kind % 2 ? ROSES : SATIN;
  drape(m, down, (a, l) => tiled(cover, 2 * Math.round(a / 0.4), 2 * Math.round(l / 0.36)), { zs: steps(4), fold: 0.008, foot: true });
  // the sheet turned back over it
  const turned = spreadOver(0.016, w - 0.016, 0.56, 0.86, top + 0.1, 0.4, 0.1, 0.036);
  across(m, turned, 0.56, 0.84, 0.016, 0.24, turnedSheet, 0.008);
  pillow(m, w * 0.27, 0.29, top, w * 0.44, 0.44, 0.18, linen(), 0.02, 0.3);
  pillow(m, w * 0.73, 0.29, top, w * 0.44, 0.44, 0.18, linen(), -0.03, 0.3);
  bedSolid(p, 0.2, top + 0.09, h, 0.56);
  p.solid(0.06, w - 0.06, 0.07, 0.5, top, top + 0.22);
};

const plainBed: Maker = (p) => {
  const { m, w, d, h, kind } = p;
  const teak = wood([0xa07c5a, 0x84705c][kind % 2], 0.4);
  const top = 0.5;
  const high = Math.min(h, 0.92);
  // the headboard: three boards between two posts, a shelf along the top
  for (const x of [0.0, w - 0.05]) m.box(x, x + 0.05, 0.004, 0.05, -0.004, high - 0.022, teak, { bevel: 0.004, skip: ['y0', 'b0'] });
  m.box(-0.004, w + 0.004, 0, 0.075, high - 0.026, high, teak, { bevel: 0.005, skip: ['b0'] });
  for (let i = 0; i < 3; i++) {
    const y = high - 0.03 - (i + 1) * 0.155;
    m.box(0.044, w - 0.044, 0.012, 0.034, y + 0.004, y + 0.151, teak, { bevel: 0.004, skip: ['b0', 'a0', 'a1'], uv0: [0.2 + i * 0.5, i * 0.13] });
  }
  m.plane([0.05, 0.01, high - 0.5], [w - 0.1, 0, 0], [0, 0, 0.47], [0, 1, 0], wood(0x33241a), { layer: 'fit', loose: true });
  // a plain box of boards on short legs
  for (const x of [0.012, w - 0.036]) m.box(x, x + 0.024, 0.05, d - 0.02, 0.17, 0.32, teak, { bevel: 0.004, skip: ['b0'] });
  m.box(0.03, w - 0.03, d - 0.044, d - 0.022, 0.17, 0.32, teak, { bevel: 0.004, skip: ['b0', 'a0', 'a1'] });
  for (const x of [0.06, w - 0.12]) m.box(x, x + 0.06, d - 0.13, d - 0.07, 0, 0.17, wood(0x3a2a20), { skip: ['y0', 'y1'] });
  const print_ = kind % 2 ? NAVY : RINGS;
  drape(m, spreadOver(0.016, w - 0.016, 0.055, 0.72, top - 0.012, 0.3, 0.065), (a, l) => plain(SHEET, a, l), { zs: [0, 1], fold: 0 });
  const c = spreadOver(0.004, w - 0.004, 0.56, d - 0.058, top, 0.31, 0.065);
  const cell = kind % 2 ? 0.34 : 0.17;
  drape(m, c, (a, l) => tiled(print_, 2 * Math.round(a / cell / 2), 2 * Math.round(l / (cell * 0.86) / 2)), { zs: steps(4), fold: 0.014, foot: true });
  // the sheet shows where the cover is turned back, one pillow pulled askew
  across(m, c, 0.545, 0.74, 0.014, 0.17, (a, l) => plain(SHEET, a, l), 0.012);
  const slip = kind % 2 ? cloth(0xb9c2c6) : cloth(0xd9c39a);
  pillow(m, w * 0.265, 0.29, top + 0.01, 0.68, 0.42, 0.16, plain(slip, 0.68, 0.42), 0.02);
  pillow(m, w * 0.72, 0.32, top + 0.01, 0.68, 0.42, 0.16, plain(SHEET, 0.68, 0.42), -0.17);
  bedSolid(p, 0.17, top + 0.02, high, 0.5);
  p.solid(0.06, w - 0.06, 0.07, 0.5, top, top + 0.16);
};

const guestBed: Maker = ({ m, w, d, h, kind, solid, rnd }) => {
  const top = 0.44;
  const front = d - 0.02;
  for (const x of [0.09, w - 0.15]) m.box(x, x + 0.06, front - 0.12, front - 0.06, 0, 0.12, WALNUT_DARK, { skip: ['y0', 'y1'] });
  m.box(0.012, w - 0.012, 0.02, front - 0.012, 0.1, 0.17, WALNUT, { bevel: 0.004, skip: ['b0', 'y1'] });
  // a fitted cover: the mattress and its edge
  const cover = kind % 2 ? ROSES : NAVY;
  const line = over(0.01, front, 0.155, top, 0.06, 0.015);
  roll(m, line, 0.004, w - 0.004, (l) => tiled(cover, 2 * Math.round(w / 0.66), Math.round(l / 0.28)), { by: 0.05, f: kind % 2 ? cloth(0xd8cdb4) : cloth(0x4c5c7a) }, steps(6), 0.008);
  const looks = kind % 2 ? [linen(0xaeb898), tiled(CROSS, 2, 2), tiled(DAMASK, 2, 2, finish('rug', 0xb8806c))] : [linen(), tiled(STAR, 2, 2), tiled(DAMASK, 2, 2, finish('rug', 0xcaa468))];
  const n = Math.max(2, Math.round(w / 0.5));
  const high = h - top + 0.03;
  for (let i = 0; i < n; i++) {
    const a = 0.3 + (rnd() - 0.5) * 0.08;
    const q = (rnd() - 0.5) * 0.09;
    const wide = Math.min(0.5, w / n + 0.02);
    cushion(m, [mix(wide / 2, w - wide / 2, i / (n - 1)), 0.15, top - 0.02 + high / 2], [Math.cos(q), 0, Math.sin(q)], unit([-Math.sin(q), -Math.sin(a), Math.cos(a)]), wide, high, 0.24, looks[i % 3], { back: plain(cloth(0xa89878), 0.5, 0.4) });
  }
  bolster(m, 0.105, top + 0.085, 0.3, front - 0.04, 0.092, kind % 2 ? plain(cloth(0x9aa386), 0.56, 0.5) : woven([['ticking', 1]], 0.56, 1.3, true), cloth(kind % 2 ? 0x7f8a6e : 0xbcb39f));
  // a blanket folded at the end
  roll(m, folded(d - 0.62, d - 0.12, top + 0.01, top + 0.075, 2), w - 0.4, w - 0.05, (l) => tiled(CHECKS, 2, Math.round(l / 0.2)), { by: 0.012, f: cloth(0x86705a) });
  solid(0, w, 0, d, 0.1, top);
  solid(0, w, 0, 0.26, top, h);
  solid(0.013, 0.197, 0.26, front - 0.04, top, top + 0.17);
};

/** The outline [z, y] of cloth folded in `n` layers: a round nose for each at the front, rounder still for `thick` ones. */
function folded(z0: number, z1: number, y0: number, y1: number, n: number, thick = false): P2[] {
  const t = (y1 - y0) / n;
  const nose = thick ? [[0.5, 0.0], [0.13, 0.17], [0, 0.48], [0.12, 0.82]] : [[0.4, 0], [0, 0.4], [0.12, 0.8]];
  const pts: P2[] = [[z0, y1], [mix(z0, z1, 0.5), y1 + 0.006]];
  for (let i = 0; i < n; i++) for (const [back, down] of nose) pts.push([z1 - 0.008 * (i % 2) - back * t, y1 - t * (i + down)]);
  pts.push([z1 - t * 0.5, y0]);
  return pts;
}

const cot: Maker = ({ m, w, d, h, kind, solid }) => {
  const f = kind % 2 ? OAK : finish('smooth', 0xdcd0b4, 0.45);
  const s = 0.036;
  const side = h - 0.17;
  const low = 0.34;
  // the ends: a board with a bowed top between two posts
  for (const x of [0, w - s]) {
    for (const z of [0, d - s]) {
      m.box(x, x + s, z, z + s, -0.005, h - 0.13, f, { bevel: 0.005, skip: ['y0'], loose: true });
      m.lathe(x + s / 2, z + s / 2, h - 0.13, [[0.012, 0], [0.019, 0.012], [0.017, 0.028], [0, 0.036]], f, 7);
    }
    // a bent rail over upright bars, a straight one under them
    const rise = (k: number): number => h - 0.19 + 0.15 * Math.sin(k * Math.PI) ** 0.75;
    const px = x + s / 2;
    bar(m, [0, 0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 1].map((k): P3 => [px, mix(s * 0.6, d - s * 0.6, k), rise(k)]), 0.021, f, 6, { side: [1, 0, 0], flat: 0.62 });
    m.box(px - 0.011, px + 0.011, s - 0.005, d - s + 0.005, low - 0.04, low, f, { bevel: 0.004, skip: ['b0', 'b1'] });
    for (let i = 1; i < 7; i++) {
      const z = mix(s, d - s, i / 7);
      m.tube([[px, z, low], [px, z, rise(i / 7)]], 0.0078, f, 4, 'fit', false);
    }
  }
  // two sides of rails and bars
  const n = Math.round((w - 2 * s) / 0.09);
  for (const z of [s / 2, d - s / 2]) {
    m.box(s - 0.007, w - s + 0.007, z - 0.011, z + 0.011, side - 0.045, side, f, { bevel: 0.006, skip: ['a0', 'a1'] });
    m.box(s - 0.005, w - s + 0.005, z - 0.011, z + 0.011, low - 0.04, low, f, { bevel: 0.004, skip: ['a0', 'a1'] });
    for (let i = 1; i < n; i++) {
      const x = mix(s, w - s, i / n);
      m.tube([[x, z, low], [x, z, side - 0.045]], 0.0078, f, 4, 'fit', false);
    }
  }
  // mattress, a pillow, a patchwork quilt drawn up
  const top = low + 0.13;
  const tick = cloth(0xdfd6c2);
  m.box(s + 0.004, w - s - 0.004, 0.03, d - 0.03, low - 0.02, top - 0.03, tick, { skip: ['y0', 'y1'], loose: true });
  // (its top, as far as the quilt)
  const pad = walk<P2>([[0.03, top - 0.03], [0.038, top - 0.008], [0.06, top], [d - 0.06, top], [d - 0.038, top - 0.008], [d - 0.03, top - 0.03]]);
  skin(m, (a, t) => {
    const [z, y] = pad.at(t);
    return [mix(s + 0.004, 0.5, a), z, mix(top - 0.03, y, Math.sqrt(Math.min(1, a / 0.06)))];
  }, [0, 0.02, 0.06, 1], pad.stops, plain(tick, 0.46, 0.66), () => [0, 0, 1], true);
  cushion(m, [0.22, d / 2, top + 0.04], [0, -1, 0], [-1, 0, 0.12], 0.42, 0.28, 0.09, tiled(ROSES, 2, 2), { plump: 0.36 });
  const q0 = 0.42;
  const quilt = walk<P2>([[0.034, top - 0.05], [0.036, top + 0.012], [0.07, top + 0.034], [d / 2, top + 0.052], [d - 0.07, top + 0.034], [d - 0.036, top + 0.012], [d - 0.034, top - 0.05]]);
  skin(m, (a, t) => {
    const [z, y] = quilt.at(t);
    const x = mix(q0, w - s - 0.02, a);
    // (its turned edge is round, and it is not quite flat)
    return [x, z, y - 0.03 * Math.max(0, 1 - a / 0.06) ** 2 + 0.006 * Math.sin(x * 13 + z * 7)];
  }, [0, 0.03, 0.08, 0.36, 0.68, 1], quilt.stops, tiled(PATCHES, 4, 4), () => [0, 0, 1]);
  solid(s, w - s, 0.03, d - 0.03, low - 0.02, top + 0.05);
  for (const z of [0, d - 0.03]) solid(0, w, z, z + 0.03, low - 0.04, side);
  for (const x of [0, w - s]) {
    solid(x, x + s, 0, d, low, h - 0.05);
    for (const z of [0, d - s]) solid(x, x + s, z, z + s, 0, low);
  }
};

/** The bands of the two flat-woven carpets, from an end to the middle. */
const BANDS: readonly Weave[][] = [
  [['-lines', 6], ['peaks', 11], ['lines', 7], ['-hooks', 13], ['hooks', 13], ['-lines', 7], ['-esses', 10], ['gems', 11], ['esses', 10], ['lines', 7], ['-peaks', 11]],
  [['-esses', 8], ['crochet', 13], ['-chain', 12], ['-crochet', 13], ['esses', 8], ['crochet', 20], ['-crochet', 20]],
];

/** A carpet on the floor. kind 0: knotted, with a medallion; 1: a banded kilim; 2: rows of guls; 3: cream and blue cotton; 4: checked wool with a dark border. */
const rug: Maker = ({ m, w, d, h, kind, solid }) => {
  solid(0, 0, 0, 0, 0, 0);
  // it lies along its longer side, with the fringe at the two ends
  const long = d >= w;
  const [W, L] = long ? [w, d] : [d, w];
  const put = (a: number, b: number, y: number): P3 => (long ? [a, b, y] : [b, a, y]);
  const fringe = Math.min(0.07, L * 0.025);
  const [y, e] = [h - 0.002, 0.012];
  const id = m.chart(W, L);
  const flat = (pts: P2[], uv: [number, number][]): void => m.face(pts.map(([a, b]) => put(a, b, y)), [0, 0, 1], RUG, uv, 'fit', id, pts.map(([a, b]): [number, number] => [a, b]));
  const [a0, a1, b0, b1] = [e, W - e, fringe + e, L - fringe - e];
  const flatWoven = kind === 1 || kind === 3;
  let trim = Math.min(0.28, W * 0.125);

  if (flatWoven) {
    // bands of weaving, the same from both ends to the middle
    const half = BANDS[kind === 1 ? 0 : 1];
    const times = Math.max(1, Math.round((b1 - b0) / 2.4));
    const part = Array.from({ length: times }, () => half).flat();
    const turnBack = ([n, cm]: Weave): Weave => [(n.startsWith('-') ? n.slice(1) : `-${n}`) as Weave[0], cm];
    const middle: Weave[] = kind === 1 ? [['-hooks', 13], ['hooks', 13]] : [['-chain', 12]];
    const all = [...part, ...middle, ...[...part].reverse().map(turnBack)];
    const unit_ = (b1 - b0) / all.reduce((s, q) => s + q[1], 0);
    const page = 2.1;
    let b = b0;
    for (const [n, cm] of all) {
      const [p, q] = STRIP[(n.startsWith('-') ? n.slice(1) : n) as StripName];
      const [v0, v1] = n.startsWith('-') ? [q - 0.5, p + 0.5] : [p + 0.5, q - 0.5];
      const next = b + cm * unit_;
      flat([[a0, b], [a1, b], [a1, next], [a0, next]], [[0, v0 * PX], [(a1 - a0) / page, v0 * PX], [(a1 - a0) / page, v1 * PX], [0, v1 * PX]]);
      b = next;
    }
  } else {
    // the border: one strip, cut slanting at the corners, so wide that a star fits on every corner
    const name = kind === 0 ? 'border' : 'chain';
    if (kind !== 0) trim *= 0.8;
    const [p, q] = STRIP[name];
    // (from one star to the next, on the page; two colours take turns, so each side holds an even number of steps)
    const pitch = kind === 0 ? 64 : 32;
    const count = (len: number, wide: number): number => 2 * Math.max(1, Math.round(((len - wide) * (q - p)) / (wide * pitch) / 2));
    const strain = (wide: number): number => Math.max(...[a1 - a0, b1 - b0].map((len) => Math.abs(Math.log(((len - wide) * (q - p)) / (wide * pitch * count(len, wide))))));
    trim = steps(40).map((k) => trim * mix(0.75, 1.1, k)).reduce((a, b) => (strain(b) < strain(a) ? b : a));
    const leg = (o: P2, along: P2, inward: P2, len: number): void => {
      const at = (s: number, t: number): P2 => [o[0] + along[0] * s + inward[0] * t, o[1] + along[1] * s + inward[1] * t];
      const u = (s: number): number => (pitch / 2 + ((s - trim / 2) / (len - trim)) * count(len, trim) * pitch) * PX;
      flat([at(0, 0), at(len, 0), at(len - trim, trim), at(trim, trim)], [[u(0), (p + 0.5) * PX], [u(len), (p + 0.5) * PX], [u(len - trim), (q - 0.5) * PX], [u(trim), (q - 0.5) * PX]]);
    };
    leg([a0, b0], [1, 0], [0, 1], a1 - a0);
    leg([a0, b1], [1, 0], [0, -1], a1 - a0);
    leg([a0, b0], [0, 1], [1, 0], b1 - b0);
    leg([a1, b0], [0, 1], [-1, 0], b1 - b0);
    const [f0, f1, g0, g1] = [a0 + trim, a1 - trim, b0 + trim, b1 - trim];
    if (kind !== 2) {
      const [part, high] = kind === 0 ? [FIELD, 0.75 * (f1 - f0)] : [CHECKS, 0.4];
      const nx = kind === 0 ? 2 : 2 * Math.max(1, Math.round((f1 - f0) / 0.94));
      const ny = 2 * Math.max(1, Math.round((g1 - g0) / high / 2));
      const [cols, rows] = [mirrored(part[0], part[2], nx, 1), mirrored(part[1], part[3], ny, 1)];
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
          const [s0, s1, t0, t1] = [mix(f0, f1, i / nx), mix(f0, f1, (i + 1) / nx), mix(g0, g1, j / ny), mix(g0, g1, (j + 1) / ny)];
          flat([[s0, t0], [s1, t0], [s1, t1], [s0, t1]], [[cols[i][0], rows[j][0]], [cols[i][1], rows[j][0]], [cols[i][1], rows[j][1]], [cols[i][0], rows[j][1]]]);
        }
      }
    } else {
      const n = 2 * Math.max(2, Math.round((g1 - g0) / Math.max(0.3, (f1 - f0) * 0.25)));
      const [p2, q2] = STRIP.guls;
      const page2 = ((g1 - g0) / n / 32) * 512;
      const u = (s: number): number => (s - W / 2) / page2 + 32 * PX;
      for (let j = 0; j < n; j++) {
        const [t0, t1] = [mix(g0, g1, j / n), mix(g0, g1, (j + 1) / n)];
        const [v0, v1] = j % 2 ? [(p2 + 0.5) * PX, (q2 - 0.5) * PX] : [(q2 - 0.5) * PX, (p2 + 0.5) * PX];
        flat([[f0, t0], [f1, t0], [f1, t1], [f0, t1]], [[u(f0), v0], [u(f1), v0], [u(f1), v1], [u(f0), v1]]);
      }
    }
  }

  // its rounded edge, bound in dark wool along the sides
  const bind = cloth([0x4a2a26, 0x5a2c26, 0x4a2a26, 0xb9ad94, 0x3a3f52][kind]);
  for (const [p, q, n] of [[[a0, b0], [a0, b1], [-1, 0]], [[a1, b0], [a1, b1], [1, 0]], [[a0, b0], [a1, b0], [0, -1]], [[a0, b1], [a1, b1], [0, 1]]] as [P2, P2, P2][]) {
    const low = (c: P2): P3 => put(c[0] + n[0] * e, c[1] + n[1] * e, 0.0005);
    m.face([put(p[0], p[1], y), put(q[0], q[1], y), low(q), low(p)], unit([...put(n[0], n[1], 0).slice(0, 2), 1] as unknown as P3), bind, [[0, 0], [1, 0], [1, 0.02], [0, 0.02]]);
  }
  // the fringe: bundles that part towards their ends
  const n = Math.max(6, Math.round(W / 0.17));
  const [v0, v1] = [(STRIP.fringe[0] + 0.5) * PX, (STRIP.fringe[1] - 0.5) * PX];
  for (const [b, s] of [[b0 - e * 0.6, -1], [b1 + e * 0.6, 1]]) {
    for (let i = 0; i < n; i++) {
      const [x0, x1] = [mix(a0, a1, i / n), mix(a0, a1, (i + 1) / n)];
      const lean = 0.006 * Math.sin(i * 2.3 + s);
      const [c0, c1] = [x0 + (x1 - x0) * 0.06 + lean, x1 - (x1 - x0) * 0.06 + lean];
      const u = (x: number): number => (x * 0.62) / 1;
      m.face([put(x0, b, 0.007), put(x1, b, 0.007), put(c1, b + s * (fringe + e * 0.6), 0.004), put(c0, b + s * (fringe + e * 0.6), 0.004)], [0, 0, 1], RUG, [[u(x0), v0], [u(x1), v0], [u(c1), v1], [u(c0), v1]]);
    }
  }
};

const settee: Maker = ({ m, w, d, h, kind, solid }) => {
  const f = WALNUT;
  const silk = finish('rug', [0xb5675a, 0x7f9a86, 0xc9a765][kind % 3], 0.55);
  const seat = 0.43;
  const z = 0.035;
  // the back: a line that swells in the middle and rolls down to the posts
  const crest = (s: number): number => {
    const u = Math.abs(s * 2 - 1);
    return h - 0.035 - 0.11 * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, u * 1.12))) - (u > 0.9 ? 0.5 * (u - 0.9) ** 1.3 : 0);
  };
  const x = (s: number): number => mix(0.075, w - 0.075, s);
  const lean = (y: number): number => z + 0.03 * Math.max(0, 1 - (y - seat) / (h - seat));
  const topLine = steps(16).slice(1, -1).map((s): P3 => [x(s), lean(crest(s)), crest(s)]);
  // (the post bends over into the crest)
  const posts = (s: 0 | 1): P3[] => {
    const [y, i] = [crest(0), s ? -1 : 1];
    return [[x(s), z, 0], [x(s), z + 0.035, 0.24], [x(s), lean(seat), seat], [x(s), lean(y - 0.05), y - 0.05], [x(s) + i * 0.007, lean(y - 0.018), y - 0.018], [x(s) + i * 0.034, lean(y), y + 0.006]];
  };
  bar(m, [...posts(0), ...topLine, ...posts(1).reverse()], 0.024, f, 6, { side: [0, 1, 0], flat: 0.85 });
  // a shell carved at the top, a leaf running off to each side
  const [cx, cy] = [w / 2, crest(0.5) + 0.006];
  const front = lean(crest(0.5)) + 0.018;
  const petal = (a: number, l: number, wide: number, bx: number, by: number): void => {
    const [ux, uy] = [Math.sin(a), Math.cos(a)];
    const p = (k: number, q: number, o: number): P3 => [bx + ux * l * k + uy * wide * q, front + o, by + uy * l * k - ux * wide * q];
    const [root, tip, ridge] = [p(0, 0, 0.002), p(1, 0, 0.002), p(0.66, 0, 0.016)];
    for (const s of [-1, 1]) {
      const edge = p(0.62, s * 0.5, -0.004);
      const n = unit([uy * s * 0.7, 1, -ux * s * 0.7]);
      m.face([root, edge, ridge], n, f, [[0, 0], [0.03, 0.01], [0.03, 0]]);
      m.face([edge, tip, ridge], n, f, [[0.03, 0.01], [0.05, 0], [0.03, 0]]);
    }
  };
  // (smaller on an armchair, whose crest is short and steep)
  const k = Math.min(1, w / 1.3);
  for (let i = -3; i <= 3; i++) petal(i * 0.42, (0.078 - Math.abs(i) * 0.005) * Math.sqrt(k), 0.034 * Math.sqrt(k), cx, cy - 0.044);
  for (const s of [-1, 1]) {
    petal(s * (k < 1 ? 2.05 : 1.75), 0.17 * k, 0.036 * k, cx + s * 0.04 * k, cy - 0.03);
    petal(s * (k < 1 ? 1.8 : 1.45), 0.11 * k, 0.026 * k, cx + s * 0.06 * k, cy - 0.014 - 0.012 * (1 - k));
  }
  // upholstery: the back, full in the middle
  const back = (s: number, t: number): P3 => {
    const q = mix(0.012, 0.988, s);
    const y = mix(seat - 0.02, crest(q) - 0.014, t);
    return [x(q), lean(y) + 0.012 + 0.055 * ((1 - (2 * s - 1) ** 6) * (1 - (2 * t - 1) ** 4)) ** 0.6, y];
  };
  const cell = 0.21;
  skin(m, back, [0, 0.03, 0.1, 0.3, 0.5, 0.7, 0.9, 0.97, 1], [0, 0.15, 0.5, 0.85, 1], tiled(DAMASK, 2 * Math.round((w - 0.15) / cell / 2), 1, silk), () => [0, 1, 0]);
  // the seat: its front edge runs in and out, and the rail under it does the same
  const bay = (s: number): number => d - 0.075 + 0.045 * Math.cos((s * 2 - 1) * Math.PI) ** 2 * (Math.abs(s * 2 - 1) < 0.5 ? 1 : 0.55);
  const seatLine = (s: number): { at: (t: number) => P2; stops: number[]; length: number } => {
    const e = bay(s);
    return walk<P2>([[0.05, seat + 0.012], [e * 0.55, seat + 0.03], [e - 0.06, seat + 0.018], [e - 0.018, seat - 0.002], [e, seat - 0.035], [e - 0.002, seat - 0.075]]);
  };
  const stops = seatLine(0.5).stops;
  const across_ = [0, 0.02, 0.08, 0.2, 0.32, 0.5, 0.68, 0.8, 0.92, 0.98, 1];
  skin(m, (s, t) => {
    const [zz, y] = seatLine(s).at(t);
    const u = Math.abs(2 * s - 1);
    return [mix(0.055, w - 0.055, s), zz, y - 0.022 * u ** 10];
  }, across_, stops, tiled(DAMASK, 2 * Math.round((w - 0.1) / cell / 2), 3, silk), (_, _s, t) => [0, t > 0.7 ? 1 : 0.1, 1]);
  const apron = (s: number): number => seat - 0.145 - 0.03 * Math.cos((2 * s - 1) * Math.PI * 2) * (1 - Math.abs(2 * s - 1) ** 4) - 0.012;
  const rail = walk<P2>([[0.004, 0], [0.013, 0.1], [0.013, 0.2], [0.005, 0.3], [0.005, 0.86], [0.012, 0.92], [0.004, 1]]);
  skin(m, (s, t) => {
    const [o, k] = rail.at(t);
    return [mix(0.05, w - 0.05, s), bay(s) + o - 0.004, mix(seat - 0.072, apron(s), k)];
  }, steps(12), [0, 0.12, 0.26, 0.86, 1], plain(f, w, 0.1), () => [0, 1, 0]);
  // (the rail at each side drops with the seat's front edge)
  for (const a of [0.052, w - 0.076]) m.plate([a, 0, 0], [0, 1, 0], [0, 0, 1], [[0.05, seat - 0.15], [d - 0.054, seat - 0.15], [d - 0.054, seat - 0.06], [d - 0.085, seat - 0.018], [d - 0.15, seat + 0.006], [0.05, seat + 0.006]], 0.024, f);
  // legs that bend like a goat's
  for (const s of [1, -1]) {
    const px = (v: number): number => (s > 0 ? v : w - v);
    const e = d - 0.09;
    bar(m, bend<P3>([[px(0.078), e, seat - 0.075], [px(0.066), e + 0.022, seat - 0.15], [px(0.076), e + 0.004, 0.16], [px(0.082), e - 0.012, 0.07], [px(0.068), e + 0.018, 0.012]], 2), [0.034, 0.041, 0.038, 0.028, 0.021, 0.0165, 0.015, 0.02, 0.024], f, 6, { caps: true });
    // the arm: from the post forward, over in a scroll, and down to the seat rail
    const arm = bend<P3>([[px(0.075), 0.055, 0.63], [px(0.062), 0.2, 0.645], [px(0.05), 0.38, 0.635], [px(0.046), 0.475, 0.618], [px(0.05), 0.515, 0.578], [px(0.058), 0.49, 0.54], [px(0.066), 0.482, 0.49], [px(0.074), 0.51, seat - 0.06]], 2);
    bar(m, arm, arm.map((_, i) => (i > 7 && i < 11 ? 0.026 : 0.021)), f, 6);
    cushion(m, [px(0.0565), 0.26, 0.652], [0, s, 0], [s, 0, 0], 0.24, 0.054, 0.07, plain(finish('cloth', [0x8d4f44, 0x64796a, 0xa2854f][kind % 3], 0.7), 0.25, 0.08), { n: [0, 0.07, 0.5, 0.93, 1], plump: 0.28, ears: 0 });
    solid(px(0.057) - 0.035, px(0.057) + 0.035, 0.05, 0.53, 0.58, 0.69);
  }
  solid(0.04, w - 0.04, 0.02, d - 0.03, seat - 0.15, seat + 0.02);
  solid(0.05, w - 0.05, 0, 0.11, seat, h);
  for (const a of [0.045, w - 0.105]) for (const b of [0.01, d - 0.12]) solid(a, a + 0.06, b, b + 0.07, 0, seat - 0.15);
};

/** A low seat of the sixties for one or more: a teak frame with loose cushions. kind 0: mustard, 1: rust. */
const teakSeat: Maker = ({ m, w, d, h, kind, solid }) => {
  const f = wood([0x9a6b45, 0x7d5338][kind % 2], 0.4);
  const stuff = cloth([0xb09252, 0x9a6049][kind % 2], 0.85);
  const [rail, seat, arm] = [0.27, 0.42, 0.57];
  // the two ends: a leg in front, one that leans back behind, a flat arm over both
  for (const s of [1, -1]) {
    const px = (v: number): number => (s > 0 ? v : w - v);
    bar(m, [[px(0.036), d - 0.07, 0], [px(0.034), d - 0.09, rail], [px(0.034), d - 0.1, arm - 0.012]], [0.0135, 0.02, 0.016], f, 8);
    bar(m, [[px(0.036), 0.04, 0], [px(0.034), 0.12, rail - 0.02], [px(0.034), 0.09, arm], [px(0.034), 0.03, h - 0.07]], [0.0135, 0.021, 0.018, 0.014], f, 8, { caps: true });
    const edge: P2[] = [[0.02, 0.01], [d - 0.05, 0.002], [d - 0.012, 0.012], [d - 0.004, 0.034], [d - 0.012, 0.056], [d - 0.05, 0.066], [0.02, 0.05]];
    m.plate([px(0), 0, arm + 0.012], [0, 1, 0], [s, 0, 0], edge, 0.024, f);
    m.box(...(s > 0 ? ([0.022, 0.046] as const) : ([w - 0.046, w - 0.022] as const)), 0.1, d - 0.09, rail - 0.03, rail + 0.03, f, { bevel: 0.005 });
    solid(px(0.033) - 0.035, px(0.033) + 0.035, 0.02, d, arm - 0.02, arm + 0.015);
    for (const z of [0.05, d - 0.12]) solid(px(0.034) - 0.022, px(0.034) + 0.022, z, z + 0.05, 0, arm - 0.02);
  }
  // rails in front and behind, webbing between them, slats up the back
  m.box(0.04, w - 0.04, d - 0.115, d - 0.085, rail - 0.03, rail + 0.03, f, { bevel: 0.006, skip: ['a0', 'a1'] });
  m.box(0.04, w - 0.04, 0.024, 0.048, h - 0.13, h - 0.075, f, { bevel: 0.006, skip: ['a0', 'a1'] });
  m.box(0.04, w - 0.04, 0.1, 0.124, rail - 0.02, rail + 0.03, f, { bevel: 0.005, skip: ['a0', 'a1'] });
  m.plane([0.04, 0.12, rail + 0.012], [w - 0.08, 0, 0], [0, d - 0.21, 0], [0, 0, 1], cloth(0x3c342b), { layer: 'fit' });
  const slats = Math.round(w / 0.13);
  for (let i = 1; i < slats; i++) {
    const x = (w * i) / slats;
    bar(m, [[x, 0.11, rail + 0.02], [x, 0.046, h - 0.1]], 0.013, f, 4, { side: [0, 1, 0], flat: 0.5 });
  }
  // loose cushions: a flat one to sit on and one against the back, for each who sits
  const n = Math.max(1, Math.round((w - 0.1) / 0.62));
  const wide = (w - 0.108) / n;
  for (let i = 0; i < n; i++) {
    const x = 0.054 + wide * i;
    const line = [[0.135, rail + 0.02] as P2, [0.115, rail + 0.05] as P2, ...over(0.12, d - 0.045, rail + 0.045, seat, 0.045, 0.016), [d - 0.06, rail + 0.018] as P2];
    roll(m, line, x + 0.002, x + wide - 0.002, (l) => plain(stuff, wide, l), { by: 0.035, f: stuff }, steps(4), 0.01);
    m.tube([[x + 0.03, d - 0.046, rail + 0.047], [x + wide - 0.03, d - 0.046, rail + 0.047]], 0.005, stuff, 5, 'fit', false);
    const up = unit([0, -0.26, 1]);
    cushion(m, [x + wide / 2, 0.185, seat + (h - seat) / 2 + 0.005], [1, 0, 0], up, wide * 0.99, h - seat + 0.02, 0.2, plain(stuff, wide, 0.4), { back: plain(stuff, wide, 0.4), plump: 0.34, ears: 0.02 });
    // (its button)
    m.lathe(x + wide / 2, 0.45, seat + 0.012, [[0.016, 0], [0.012, 0.006], [0, 0.007]], stuff, 8);
  }
  if (n > 1) cushion(m, [w - 0.33, 0.33, seat + 0.17], unit([0.96, -0.24, 0]), unit([-0.05, -0.36, 0.93]), 0.36, 0.35, 0.14, tiled(ROSES, 2, 2), { back: plain(cloth(0xcbbf9f), 0.36, 0.35) });
  solid(0.04, w - 0.04, 0.09, d - 0.04, rail - 0.03, seat);
  solid(0.04, w - 0.04, 0.02, 0.27, seat, h - 0.02);
};

/** A club sofa or armchair in worn brown leather, its arms and back rolled over. */
const clubSeat: Maker = ({ m, w, d, h, solid }) => {
  const hide = finish('smooth', 0x6e4a30, 0.4);
  const seam = finish('smooth', 0x44301f, 0.5);
  const stud = finish('brass', 0xa98548, 0.4);
  const [low, seat, arm, r] = [0.1, 0.43, 0.58, 0.085];
  const front = d - 0.05;
  for (const x of [0.07, w - 0.07]) for (const z of [0.07, front - 0.05]) m.lathe(x, z, 0, [[0.02, 0], [0.03, 0.03], [0.03, 0.05], [0.022, 0.06], [0.034, low]], WALNUT_DARK, 10);
  // the body, a welt along its lower edge
  m.box(0.02, w - 0.02, 0.02, front, low, 0.29, hide, { bevel: 0.012, skip: ['y0'] });
  m.tube([[0.024, 0.04, low + 0.012], [0.024, front + 0.001, low + 0.012], [w - 0.024, front + 0.001, low + 0.012], [w - 0.024, 0.04, low + 0.012]], 0.007, seam, 5, 'fit', false);
  // the arms: a panel up to a roll, brass nails round its front
  for (const s of [1, -1]) {
    const px = (v: number): number => (s > 0 ? v : w - v);
    m.box(...(s > 0 ? ([0.02, 0.15] as const) : ([w - 0.15, w - 0.02] as const)), 0.03, front, 0.28, arm - 0.02, hide, { bevel: 0.012, skip: ['y0', 'y1'] });
    bolster(m, px(r + 0.002), arm, 0.03, front + 0.016, r, plain(hide, 0.5, 0.6), hide);
    for (let i = 0; i < 9; i++) {
      const y = low + 0.04 + i * 0.044;
      const nail = steps(6).slice(0, 6).map((k): P2 => [Math.cos(k * 2 * Math.PI) * 0.0065, Math.sin(k * 2 * Math.PI) * 0.0065]);
      m.face(nail.map(([a, b]): P3 => [px(0.036) + a, front + 0.003, y + b]), [0, 1, 0], stud, nail.map(([a, b]): [number, number] => [a, b]), 'fit', null, [], nail.map(([a, b]) => unit([a * 90, 0.8, b * 90])));
    }
    solid(px(0.085) - r, px(0.085) + r, 0.02, front + 0.015, 0.29, arm + r * 0.9);
  }
  // the back, rolled over at the top
  const line: P2[] = [[0.02, h - 0.13], [0.022, h - 0.06], [0.05, h - 0.014], [0.1, h], [0.155, h - 0.014], [0.19, h - 0.055], [0.192, h - 0.1], [0.176, h - 0.14], [0.186, h - 0.24], [0.21, seat - 0.02]];
  roll(m, line, 0.1, w - 0.1, (l) => plain(hide, w, l), { by: 0.02, f: hide }, steps(8), 0);
  m.plane([0.1, 0.022, 0.28], [w - 0.2, 0, 0], [0, 0, h - 0.4], [0, -1, 0], hide, { layer: 'fit' });
  // the seat: one cushion for each, piped along its front
  const n = Math.max(1, Math.round((w - 0.34) / 0.62));
  const wide = (w - 0.33) / n;
  for (let i = 0; i < n; i++) {
    const x = 0.165 + wide * i;
    roll(m, over(0.17, front + 0.012, 0.29, seat, 0.05, 0.022), x + 0.002, x + wide - 0.002, (l) => plain(hide, wide, l), { by: 0.04, f: hide }, steps(6), 0.02);
    m.tube([[x + 0.03, front + 0.002, 0.296], [x + wide - 0.03, front + 0.002, 0.296]], 0.006, seam, 5, 'fit', false);
    // two buttons pull the back in
    for (const k of [0.28, 0.72]) m.tube([[x + wide * k, 0.176, h - 0.19], [x + wide * k, 0.188, h - 0.192]], 0.013, seam, 8);
  }
  solid(0.02, w - 0.02, 0.02, front, low, 0.29);
  solid(0.02, w - 0.02, 0.02, front + 0.01, 0.29, seat);
  solid(0.02, w - 0.02, 0.02, 0.2, seat, h);
  for (const x of [0.07, w - 0.07]) for (const z of [0.07, front - 0.05]) solid(x - 0.034, x + 0.034, z - 0.034, z + 0.034, 0, low);
};

export const PIECES: Record<string, Maker> = { diwan, caneChair, settee, teakSeat, clubSeat, stool, ironBed, walnutBed, plainBed, guestBed, cot, rug };
