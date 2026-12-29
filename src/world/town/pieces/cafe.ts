import { type Finish, type P2, type P3, type RoomMesh, finish } from '../rooms';
import { type Print, legs, print } from './parts';
import { ALU, STEEL, drinkingGlass, glassWall, gleams, shining } from './kitchen';
import type { Maker } from './piece';

/**
 * The coffee house by the square: its bar, machine and tables, the club room
 * over it (billiards, cards), and the cellar with its bottles and barrels.
 */

// --- The printed page (tools/houses/prints/cafe.py) ---------------------------------------------------------------------

/** Where each print lies on the page, in its points: from the left, from the top, across, down. */
const AT = {
  menu: [0, 0, 160, 220],
  pic0: [166, 2, 112, 87],
  pic1: [282, 2, 112, 87],
  pic2: [398, 2, 112, 87],
  pic3: [166, 93, 112, 87],
  pic4: [282, 93, 112, 87],
  news: [398, 93, 112, 87],
  script: [166, 184, 160, 36],
  maker: [330, 184, 84, 30],
  keys: [418, 184, 92, 36],
  board: [0, 224, 168, 160],
  clock: [172, 224, 112, 112],
  glass: [172, 341, 52, 43],
  chrome: [228, 341, 56, 43],
  clear: [290, 367, 104, 18],
  flags: [400, 367, 62, 18],
  tin0: [2, 389, 88, 58],
  tin1: [2, 452, 88, 58],
  inlay: [96, 484, 158, 24],
  sweet0: [260, 389, 98, 60],
  sweet1: [260, 452, 98, 58],
  end0: [362, 389, 46, 46],
  end1: [412, 389, 46, 46],
  gauge: [462, 389, 48, 46],
  crate: [362, 440, 96, 36],
  tag0: [362, 481, 46, 28],
  tag1: [412, 481, 46, 28],
  disc0: [463, 440, 22, 22],
  disc1: [488, 440, 22, 22],
  ledger: [463, 466, 47, 43],
} as const satisfies Record<string, readonly [number, number, number, number]>;

const spot = (x: number, y: number, w: number, h: number, colour?: number, roughness?: number): Print => ({ page: 'cafe', at: [x / 512, y / 512, (x + w) / 512, (y + h) / 512], colour, roughness });
const shown = (name: keyof typeof AT, colour?: number, roughness?: number): Print => {
  const [x, y, w, h] = AT[name];
  return spot(x, y, w, h, colour, roughness);
};
const label = (i: number): Print => spot(289 + (i % 4) * 56, 225 + Math.floor(i / 4) * 71, 52, 67);
/** The faces: ace, king, ten, seven, queen, five, nine, three, jack; 9 is the back. */
const card = (i: number): Print => spot(95 + (i % 5) * 32, 389 + Math.floor(i / 5) * 47, 29, 42);

// --- Skins: a finish, or something that mirrors the room ------------------------------------------------------------------

/** Polished metal or glass: rooms keep no picture of themselves to mirror, so it wears a drawn one, laid on by the way each point faces. */
interface Mirror {
  mirror: 'chrome' | 'glass' | 'clear';
  colour: number;
  roughness: number;
}
type Skin = Finish | Mirror;

const CHROME: Mirror = { mirror: 'chrome', colour: 0xf4f4f2, roughness: 0.14 };
const BRASS: Mirror = { mirror: 'chrome', colour: 0xf0c263, roughness: 0.2 };
const glass = (colour: number): Mirror => ({ mirror: 'glass', colour, roughness: 0.1 });
const clear = (colour: number): Mirror => ({ mirror: 'clear', colour, roughness: 0.1 });
const CLEAR = clear(0xe9efeb);

const WALNUT = finish('wood', 0x7f573a, 0.52);
const MAHOGANY = finish('wood', 0x8f5c3a, 0.5);
const OAK = finish('wood', 0x9a7046, 0.5);
const PLAIN = finish('wood', 0x8b6a48, 0.7);
const DARK = finish('smooth', 0x1c1a18, 0.8);
const BLACK = finish('smooth', 0x24211f, 0.3);
const CAST = finish('iron', 0x2c2d2c, 0.55);
const CHINA = finish('smooth', 0xe9e3d6, 0.22);
const COFFEE = finish('smooth', 0x2e1a10, 0.25);
const STONE = finish('slab', 0xf3efe6, 0.24);

const unit = (p: readonly number[]): [number, number, number] => {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};
const add = (p: P3, q: readonly number[], k = 1): P3 => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const sub = (p: P3, q: P3): P3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p: readonly number[], q: readonly number[]): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p: readonly number[], q: readonly number[]): P3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];

const DEG = 180 / Math.PI;
const turnBack = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180;

/** One face in any skin. `n`: which way it faces, one for all or one per corner. */
function patch(m: RoomMesh, points: P3[], out: readonly number[], n: readonly (readonly number[])[], skin: Skin, uv: [number, number][]): void {
  if (!('mirror' in skin)) {
    m.face(points, out, skin, uv, 'fit', null, [], n.length > 1 ? n : undefined);
    return;
  }
  const [x, y, w, h] = AT[skin.mirror];
  const round = (q: readonly number[]): number => Math.atan2(q[0], q[1]) * DEG;
  const mid = round(out);
  const place = points.map((_, i): [number, number] => {
    const q = n[n.length > 1 ? i : 0];
    // (straight up or down there is no "round"; on a flat face the view still shifts a little from end to end)
    let a = Math.hypot(q[0], q[1]) < 0.15 ? mid : mid + turnBack(round(q) - mid);
    let e = Math.asin(Math.max(-1, Math.min(1, q[2]))) * DEG;
    if (n.length === 1) {
      a += i === 1 || i === 2 ? 16 : -16;
      e += i > 1 ? 9 : -9;
    }
    a = Math.max(-179, Math.min(179, a));
    return [(x + 0.5 + ((a + 180) / 360) * (w - 1)) / 512, (y + 0.5 + ((90 - e) / 180) * (h - 1)) / 512];
  });
  m.face(points, out, finish('cafe', skin.colour, skin.roughness), place, 'fit', null, [], n.length > 1 ? n : undefined);
}

/** How a profile's edges are smoothed: the way out at each end of leg `k`, sharp where it bends by more than about 50 degrees. */
function bends(profile: readonly P2[], k: number, round: boolean): { own: P2; low: P2; high: P2 } {
  const leg = (i: number): P2 => {
    const [p, q] = [profile[i], profile[i + 1]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
  };
  const own = leg(k);
  const blend = (i: number): P2 => {
    if (!round || i < 0 || i + 1 >= profile.length) return own;
    const q = leg(i);
    if (q[0] * own[0] + q[1] * own[1] < 0.62) return own;
    const l = Math.hypot(q[0] + own[0], q[1] + own[1]);
    return [(q[0] + own[0]) / l, (q[1] + own[1]) / l];
  };
  return { own, low: blend(k - 1), high: blend(k + 1) };
}

interface TurnOptions {
  /** Which way its axis points (up unless said). */
  axis?: P3;
  /** Grain (or whatever the picture shows) along the axis, as on a turned leg or a barrel's staves. */
  grain?: boolean;
  round?: boolean;
  /** Only part of the way round: from this angle, over this much (radians; upright things: 0 is to the front). */
  from?: number;
  sweep?: number;
  /** How far along the grain its picture begins, metres. */
  shift?: number;
}

/** Something turned about any axis: `profile` is [radius, along the axis] from its low end, going up outside and down inside. */
function turned(m: RoomMesh, o: P3, profile: readonly P2[], skin: Skin, sides: number, opt: TurnOptions = {}): void {
  const k = unit(opt.axis ?? [0, 0, 1]);
  const side = unit(Math.abs(k[2]) > 0.99 ? [0, 1, 0] : cross(k, [0, 0, 1]));
  const other = Math.abs(k[2]) > 0.99 ? ([1, 0, 0] as P3) : cross(k, side);
  const [from, sweep] = [opt.from ?? 0, opt.sweep ?? 2 * Math.PI];
  const way = (i: number): P3 => {
    const t = from + (sweep * i) / sides;
    return add([side[0] * Math.cos(t), side[1] * Math.cos(t), side[2] * Math.cos(t)], other, Math.sin(t));
  };
  const widest = Math.max(...profile.map((p) => p[0]));
  let run = opt.shift ?? 0;
  for (let j = 0; j + 1 < profile.length; j++) {
    const [[r0, t0], [r1, t1]] = [profile[j], profile[j + 1]];
    const len = Math.hypot(r1 - r0, t1 - t0);
    if (len < 1e-6) continue;
    const { own, low, high } = bends(profile, j, opt.round !== false);
    for (let i = 0; i < sides; i++) {
      const [d0, d1, dm] = [way(i), way(i + 1), way(i + 0.5)];
      const at = (d: P3, r: number, t: number): P3 => add(add(o, d, r), k, t);
      const nn = (d: P3, q: P2): number[] => [d[0] * q[0] + k[0] * q[1], d[1] * q[0] + k[1] * q[1], d[2] * q[0] + k[2] * q[1]];
      const wide = (sweep * widest) / sides;
      const uv = (a: number, b: number): [number, number] => (opt.grain ? [b, a + (opt.shift ?? 0) * 0.7] : [a, b]);
      const ring: [P3, number[], [number, number]][] = [
        [at(d0, r0, t0), nn(d0, low), uv(i * wide, run)],
        [at(d1, r0, t0), nn(d1, low), uv((i + 1) * wide, run)],
        [at(d1, r1, t1), nn(d1, high), uv((i + 1) * wide, run + len)],
        [at(d0, r1, t1), nn(d0, high), uv(i * wide, run + len)],
      ];
      if (r0 < 1e-5) ring.splice(1, 1);
      else if (r1 < 1e-5) ring.splice(2, 1);
      patch(m, ring.map((q) => q[0]), nn(dm, own), ring.map((q) => q[1]), skin, ring.map((q) => q[2]));
    }
    run += len;
  }
}

/** A round lid or tabletop, one flat face. `up` is the way it faces. */
function disc(m: RoomMesh, o: P3, r: number, sides: number, skin: Skin, up: P3 = [0, 0, 1], page?: Print): void {
  const side = unit(Math.abs(up[2]) > 0.99 ? [1, 0, 0] : cross(up, [0, 0, 1]));
  const other = cross(side, up);
  const ring = Array.from({ length: sides }, (_, i): P2 => [Math.cos(((i + 0.5) * 2 * Math.PI) / sides), Math.sin(((i + 0.5) * 2 * Math.PI) / sides)]);
  const pts = ring.map(([c, s]) => add(add(o, side, c * r), other, s * r));
  if (page) {
    const [u0, v0, u1, v1] = page.at;
    m.face(pts, up, finish(page.page, page.colour ?? 0xffffff, page.roughness), ring.map(([c, s]) => [u0 + ((u1 - u0) * (c + 1)) / 2, v0 + ((v1 - v0) * (1 - s)) / 2]), 'fit');
  } else patch(m, pts, up, [up], skin, ring.map(([c, s]) => [c * r, s * r]));
}

/** A bar along a path, round or flattened, as thick as you like at each point: [half its width, half its height]. */
function limb(m: RoomMesh, path: readonly P3[], size: (i: number) => number | P2, skin: Skin, sides = 6, caps = true): void {
  const n = path.length;
  const way = path.map((_, i) => unit(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)])));
  let side = unit(cross(way[0], Math.abs(way[0][2]) > 0.95 ? [0, 1, 0] : [0, 0, 1]));
  const rings = path.map((p, i) => {
    side = unit(add(side, way[i], -dot(side, way[i])));
    const other = cross(way[i], side);
    const s = size(i);
    const [a, b] = typeof s === 'number' ? [s, s] : s;
    return Array.from({ length: sides }, (_, k) => {
      const t = (2 * Math.PI * (k + 0.5)) / sides;
      const [c, e] = [Math.cos(t), Math.sin(t)];
      const flat: P3 = [side[0] * c * b + other[0] * e * a, side[1] * c * b + other[1] * e * a, side[2] * c * b + other[2] * e * a];
      return { n: unit(flat), p: add(add(p, side, c * a), other, e * b) };
    });
  });
  let run = 0;
  for (let i = 0; i + 1 < n; i++) {
    const len = Math.hypot(...sub(path[i + 1], path[i]));
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const c = [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]];
      const v = Math.hypot(...sub(c[0].p, c[1].p));
      patch(m, c.map((q) => q.p), unit([0, 1, 2].map((q) => c.reduce((s, e) => s + e.n[q], 0))), c.map((q) => q.n), skin, [[run, k * v], [run, k * v + v], [run + len, k * v + v], [run + len, k * v]]);
    }
    run += len;
  }
  if (!caps) return;
  for (const [i, s] of [[0, -1], [n - 1, 1]] as const) patch(m, rings[i].map((c) => c.p), way[i].map((x) => x * s), [way[i].map((x) => x * s)], skin, rings[i].map((_, k) => [k * 0.01, 0]));
}

/** A smooth line through `points`, in `n` even steps. */
function curve(points: readonly P3[], n: number): P3[] {
  const last = points.length - 1;
  return Array.from({ length: n + 1 }, (_, i): P3 => {
    const s = (last * i) / n;
    const k = Math.min(last - 1, Math.floor(s));
    const t = s - k;
    const [a, b, c, d] = [points[Math.max(0, k - 1)], points[k], points[k + 1], points[Math.min(last, k + 2)]];
    return [0, 1, 2].map((q) => b[q] + 0.5 * t * (c[q] - a[q] + t * (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q] + t * (3 * (b[q] - c[q]) + d[q] - a[q])))) as unknown as P3;
  });
}

/** A point of an outline seen from above, and the way out there. */
interface Turn {
  p: P2;
  n: P2;
}

/** A rectangle with round corners, from the back left the way round by the left end and the front; radii: back, front. `n` steps to a corner. */
function roundRect(x0: number, x1: number, z0: number, z1: number, back: number, front: number, n: number): Turn[] {
  const corner = (cx: number, cz: number, r: number, from: number): Turn[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = from + ((Math.PI / 2) * i) / n;
      const q: P2 = [Math.cos(t), Math.sin(t)];
      return { p: [cx + q[0] * r, cz + q[1] * r], n: q };
    });
  return [...corner(x1 - front, z1 - front, front, 0), ...corner(x0 + front, z1 - front, front, Math.PI / 2), ...corner(x0 + back, z0 + back, back, Math.PI), ...corner(x1 - back, z0 + back, back, 1.5 * Math.PI)];
}

/** A skin round an outline: `profile` is [out from it, height], from the bottom up. */
function shell(m: RoomMesh, plan: readonly Turn[], profile: readonly P2[], skin: Skin, closed = true): void {
  const n = plan.length;
  let run = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b] = [plan[i], plan[(i + 1) % n]];
    const len = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    for (let j = 0; j + 1 < profile.length; j++) {
      const { own, low, high } = bends(profile, j, true);
      const at = (t: Turn, q: P2): P3 => [t.p[0] + t.n[0] * q[0], t.p[1] + t.n[1] * q[0], q[1]];
      const nn = (t: Turn, q: P2): number[] => [t.n[0] * q[0], t.n[1] * q[0], q[1]];
      const mid: Turn = { p: a.p, n: [(a.n[0] + b.n[0]) / 2, (a.n[1] + b.n[1]) / 2] };
      patch(m, [at(a, profile[j]), at(b, profile[j]), at(b, profile[j + 1]), at(a, profile[j + 1])], unit(nn(mid, own)), [nn(a, low), nn(b, low), nn(b, high), nn(a, high)], skin, [[run, profile[j][1]], [run + len, profile[j][1]], [run + len, profile[j + 1][1]], [run, profile[j + 1][1]]]);
    }
    run += len;
  }
}

/** The flat top inside an outline drawn in by `out` (negative: smaller). */
function lid(m: RoomMesh, plan: readonly Turn[], out: number, y: number, skin: Skin): void {
  const pts = plan.map(({ p, n }): P3 => [p[0] + n[0] * out, p[1] + n[1] * out, y]);
  patch(m, pts, [0, 0, 1], [[0, 0, 1]], skin, pts.map((p) => [p[0], p[1]]));
}

/**
 * Nested rectangles: mouldings round a panel, a drawer front, a frame. `o` is
 * its bottom left corner as you face it, `u` right, `v` up (whole edges);
 * `steps` are [in from the edge, out towards you]. The middle is filled with `fill`.
 */
function panel(m: RoomMesh, o: P3, u: P3, v: P3, steps: readonly P2[], skin: Skin, fill: Skin | Print | null, loose = false, upright = Math.hypot(...v) > Math.hypot(...u)): void {
  const [w, h] = [Math.hypot(...u), Math.hypot(...v)];
  const [du, dv] = [unit(u), unit(v)];
  const out: P3 = [du[2] * dv[1] - du[1] * dv[2], du[0] * dv[2] - du[2] * dv[0], du[1] * dv[0] - du[0] * dv[1]];
  const at = (s: number, t: number, q: number): P3 => add(add(add(o, du, s), dv, t), out, q);
  const ring = ([i, q]: P2): P3[] => [at(i, i, q), at(w - i, i, q), at(w - i, h - i, q), at(i, h - i, q)];
  const inward = [dv, du.map((x) => -x), dv.map((x) => -x), du];
  for (let k = 0; k + 1 < steps.length; k++) {
    const [a, b] = [ring(steps[k]), ring(steps[k + 1])];
    const [di, dq] = [steps[k + 1][0] - steps[k][0], steps[k + 1][1] - steps[k][1]];
    for (let s = 0; s < 4; s++) {
      const e = (s + 1) % 4;
      const long = s % 2 ? h : w;
      const n = unit(add([out[0] * di, out[1] * di, out[2] * di], inward[s], -dq));
      const v0 = steps[k][0] + s * 0.13;
      patch(m, [a[s], a[e], b[e], b[s]], n, [n], skin, [[steps[k][0], v0], [long - steps[k][0], v0], [long - steps[k + 1][0], v0 + Math.abs(di) + Math.abs(dq)], [steps[k + 1][0], v0 + Math.abs(di) + Math.abs(dq)]]);
    }
  }
  if (!fill) return;
  const [i, q] = steps[steps.length - 1];
  const [fw, fh] = [w - 2 * i, h - 2 * i];
  const [fu, fv]: [P3, P3] = [[du[0] * fw, du[1] * fw, du[2] * fw], [dv[0] * fh, dv[1] * fh, dv[2] * fh]];
  if ('page' in fill) print(m, at(i, i, q), fu, fv, fill);
  else if ('mirror' in fill) patch(m, ring(steps[steps.length - 1]), out, [out], fill, [[0, 0], [0, 0], [0, 0], [0, 0]]);
  // (the grain of a panel runs along its longer side, and up a door)
  else m.plane(at(i, i, q), fu, fv, out, fill, { layer: 'fit', turned: upright, uv0: [o[0] + i, o[2] + i], loose });
}

/** A plain bar of polished metal, square cut. */
function rod(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, skin: Skin): void {
  const q = (x: number, z: number, y: number): P3 => [x, z, y];
  const sides: [P3[], P3][] = [
    [[q(x0, z1, y0), q(x1, z1, y0), q(x1, z1, y1), q(x0, z1, y1)], [0, 1, 0]],
    [[q(x1, z0, y0), q(x0, z0, y0), q(x0, z0, y1), q(x1, z0, y1)], [0, -1, 0]],
    [[q(x1, z1, y0), q(x1, z0, y0), q(x1, z0, y1), q(x1, z1, y1)], [1, 0, 0]],
    [[q(x0, z0, y0), q(x0, z1, y0), q(x0, z1, y1), q(x0, z0, y1)], [-1, 0, 0]],
    [[q(x0, z1, y1), q(x1, z1, y1), q(x1, z0, y1), q(x0, z0, y1)], [0, 0, 1]],
    [[q(x0, z0, y0), q(x1, z0, y0), q(x1, z1, y0), q(x0, z1, y0)], [0, 0, -1]],
  ];
  // (its ends, where it runs into the next bar, are left out)
  const long = [x1 - x0, z1 - z0, y1 - y0];
  const k = long.indexOf(Math.max(...long));
  for (const [pts, n] of sides) if (Math.abs(n[k]) < 0.5) patch(m, pts, n, [n], skin, [[0, 0], [0, 0], [0, 0], [0, 0]]);
}

/** Veined marble, level, as slabs side by side about a metre long. */
function veined(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y: number): void {
  const [w, d] = [x1 - x0, z1 - z0];
  const chart = m.chart(w, d);
  const n = Math.max(1, Math.round(w / 1.05));
  for (let i = 0; i < n; i++) {
    const [s0, s1] = [(w * i) / n, (w * (i + 1)) / n];
    // (the picture has black strips every 60 cm: each slab is cut from inside one square, every other one turned over)
    const k = 0.55 / Math.max(s1 - s0, d);
    const c: P2[] = [[s0, 0], [s1, 0], [s1, d], [s0, d]];
    m.face(c.map(([s, t]): P3 => [x0 + s, z0 + t, y]), [0, 0, 1], finish('marble', 0xefeae0, 0.2), c.map(([s, t]) => [0.025 + 0.6 * (i % 2) + (i % 3 === 1 ? s1 - s : s - s0) * k, 0.025 + t * k]), 'fit', chart, c.map(([s, t]) => [s, t]));
  }
}

/** A marble top, its edges rounded where they are seen: the front, and the ends unless `ends` is false. */
function marbleTop(m: RoomMesh, x0: number, x1: number, d: number, y0: number, y1: number, ends = true): void {
  const r = (y1 - y0) / 2;
  const e = ends ? r : 0;
  veined(m, x0 + e, x1 - e, 0, d - r, y1);
  const nose = [-90, -40, 10, 50, 90].map((a): P2 => [Math.cos(a / DEG) * r, (y0 + y1) / 2 + Math.sin(a / DEG) * r]);
  const path: P3[] = ends ? [[x0 + r, 0, 0], [x0 + r, d - r, 0], [x1 - r, d - r, 0], [x1 - r, 0, 0]] : [[x0, d - r, 0], [x1, d - r, 0]];
  m.moulding(nose, path, 1, STONE, { smooth: true });
}

/** A knob on something facing `out`. */
const knob = (m: RoomMesh, p: P3, out: P3, r: number, skin: Skin = BRASS, sides = 7): void => turned(m, p, [[r * 0.6, 0], [r, r * 1.05], [0, r * 1.8]], skin, sides, { axis: out });

// --- What stands on tables ----------------------------------------------------------------------------------------------------

/** A small coffee cup without a handle, as they are here: a painted band under its rim. */
function cup(m: RoomMesh, x: number, z: number, y: number, full = true, saucer = true, band = 0x2f5f86): void {
  if (saucer) {
    turned(m, [x, z, y], [[0.03, 0.001], [0.058, 0.014], [0.016, 0.006]], CHINA, 15);
    y += 0.006;
  }
  turned(m, [x, z, y], [[0.018, 0], [0.025, 0.018], [0.029, 0.04]], CHINA, 12);
  turned(m, [x, z, y], [[0.029, 0.04], [0.031, 0.052], [0.026, 0.04]], finish('smooth', band, 0.25), 12);
  disc(m, [x, z, y + (full ? 0.044 : 0.041)], 0.0272, 12, full ? COFFEE : finish('smooth', 0x6a5a48, 0.4));
}

/** A cup upside down (drying, or warming on the machine). */
const cupDown = (m: RoomMesh, x: number, z: number, y: number, skin: Skin = CHINA, top = true): void => turned(m, [x, z, y], [[0.031, 0], [0.023, 0.048], ...(top ? [[0, 0.048] as P2] : [])], skin, 8);

/** A pile of saucers, `n` rims to be seen. */
const saucers = (m: RoomMesh, x: number, z: number, y: number, n: number): void => turned(m, [x, z, y], [...Array.from({ length: n }, (_, i): P2[] => [[0.036, i * 0.011], [0.058, i * 0.011 + 0.01]]).flat(), [0, n * 0.011 + 0.001]], CHINA, 9);

/** A small straight glass with something in it: `level` is how far up. */
const tumbler = (m: RoomMesh, x: number, z: number, y: number, drink: number, level = 0.7, h = 0.09, r = 0.03): void => drinkingGlass(m, x, z, y, r, h, { drink, level });
const TEA = 0xa8561e;
const ARAK = 0xece9de;
const WATER = 0xbccbca;

type Shape = 'wine' | 'arak' | 'soda' | 'brandy';
/** Outlines of bottles: [part of its radius, part of its height], up to where its cap begins. */
const SHAPES: Record<Shape, { r: number; h: number; to: P2[]; cap: number; band: P2; sweep: number }> = {
  wine: { r: 0.038, h: 0.3, to: [[1, 0], [1, 0.62], [0.4, 0.78], [0.38, 0.86]], cap: 0.4, band: [0.16, 0.52], sweep: 3 },
  arak: { r: 0.036, h: 0.31, to: [[1, 0], [1, 0.5], [0.42, 0.8], [0.36, 0.89]], cap: 0.42, band: [0.12, 0.44], sweep: 3 },
  soda: { r: 0.029, h: 0.23, to: [[1, 0], [0.94, 0.5], [0.46, 0.8], [0.42, 0.94]], cap: 0.52, band: [0.14, 0.46], sweep: 3 },
  brandy: { r: 0.045, h: 0.25, to: [[1, 0], [1, 0.58], [0.36, 0.72], [0.36, 0.86]], cap: 0.44, band: [0.12, 0.54], sweep: 3 },
};

/** A bottle, turned by `turn` so its label looks where it should, no taller than `most`. Cheap: about 70 triangles. */
function bottle(m: RoomMesh, x: number, z: number, y: number, shape: Shape, look: { glass: Mirror; cap: number; label: number }, turn = 0, most = 1): void {
  const s = { ...SHAPES[shape], h: Math.min(SHAPES[shape].h, most) };
  const sides = 8;
  // (they stand against a wall: the two sides that look at it are left out)
  const seen = 6;
  // (a flat side to the front, so the label lies on whole sides of it)
  const from = turn - (Math.PI * seen) / sides;
  const body = s.to.map(([r, h]): P2 => [r * s.r, h * s.h]);
  turned(m, [x, z, y], body, look.glass, seen, { from, sweep: (2 * Math.PI * seen) / sides });
  turned(m, [x, z, y], [[s.cap * s.r, body[body.length - 1][1] - 0.006], [s.cap * s.r, s.h], [0, s.h]], finish('smooth', look.cap, 0.32), 6);
  const p = label(look.label);
  const [u0, v0, u1, v1] = p.at;
  const f = finish('cafe', 0xf2eee6, 0.6);
  const [low, high] = [s.band[0] * s.h, s.band[1] * s.h];
  const r = s.r + 0.0032;
  for (let i = 0; i < s.sweep; i++) {
    const dir = (k: number): P3 => {
      const t = turn + ((k - s.sweep / 2) * 2 * Math.PI) / sides;
      return [Math.sin(t), Math.cos(t), 0];
    };
    const [d0, d1] = [dir(i), dir(i + 1)];
    const u = (k: number): number => u0 + ((u1 - u0) * k) / s.sweep;
    m.face([[x + d0[0] * r, z + d0[1] * r, y + low], [x + d1[0] * r, z + d1[1] * r, y + low], [x + d1[0] * r, z + d1[1] * r, y + high], [x + d0[0] * r, z + d0[1] * r, y + high]], dir(i + 0.5), f, [[u(i), v1], [u(i + 1), v1], [u(i + 1), v0], [u(i), v0]], 'fit', null, [], [d0, d1, d1, d0]);
  }
}
const ARAK_0 = { glass: clear(0x9fb8ae), cap: 0x2c5f8c, label: 0 };
const ARAK_1 = { glass: clear(0xa3b7a4), cap: 0xa8362c, label: 1 };
const RED = { glass: glass(0x4f6b42), cap: 0x6a1f28, label: 2 };
const WHITE = { glass: glass(0x9aa660), cap: 0xb89448, label: 3 };
const ORANGE = { glass: glass(0xd98a3c), cap: 0xb9b6ac, label: 4 };
const LEMON = { glass: glass(0x9ec08a), cap: 0xc9a63c, label: 5 };
const BRANDY = { glass: glass(0xa35a24), cap: 0x2a2624, label: 6 };
const ROSE = { glass: glass(0xc04a5c), cap: 0xcfc8b8, label: 7 };

/** A coffee tin with its label on the front. */
function tin(m: RoomMesh, x: number, z: number, y: number, w: number, d: number, h: number, which: 'tin0' | 'tin1'): void {
  const colour = which === 'tin0' ? 0x962219 : 0x1d544e;
  m.box(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y, y + h - 0.014, finish('smooth', colour, 0.35), { skip: ['y0', 'y1', 'b1', 'b0'] });
  print(m, [x - w / 2, z + d / 2, y], [w, 0, 0], [0, 0, h - 0.014], shown(which, 0xf2eee6, 0.35));
  m.box(x - w / 2 - 0.002, x + w / 2 + 0.002, z - d / 2, z + d / 2 + 0.002, y + h - 0.014, y + h, finish('smooth', 0xb08c46, 0.35), { skip: ['y0'], bevel: 0.003 });
}

/** A playing card lying flat (`up`: its height over the table), turned by `turn`. */
function playing(m: RoomMesh, x: number, z: number, y: number, turn: number, which: number): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [w, h] = [0.058, 0.086];
  const u: P3 = [c * w, s * w, 0];
  const v: P3 = [s * h, -c * h, 0];
  print(m, [x - (u[0] + v[0]) / 2, z - (u[1] + v[1]) / 2, y], u, v, { ...card(which), colour: 0xf4f0e8, roughness: 0.5 });
}

/** A player's cards put down in a fan. */
function fan(m: RoomMesh, x: number, z: number, y: number, turn: number, which: readonly number[]): void {
  which.forEach((c, i) => {
    const t = turn + (i - (which.length - 1) / 2) * 0.27;
    playing(m, x + Math.sin(t) * 0.05, z - Math.cos(t) * 0.05, y + 0.003 + i * 0.004, t, c);
  });
}

/** A brass ashtray with a stub in it. */
function ashtray(m: RoomMesh, x: number, z: number, y: number): void {
  turned(m, [x, z, y], [[0.045, 0], [0.056, 0.02], [0.05, 0.022], [0.04, 0.006], [0, 0.006]], BRASS, 15);
  limb(m, [[x - 0.005, z, y + 0.012], [x + 0.052, z + 0.01, y + 0.026]], () => 0.004, CHINA, 5);
}

/** A newspaper folded in two. */
function newspaper(m: RoomMesh, x0: number, z0: number, y: number): void {
  m.box(x0, x0 + 0.3, z0, z0 + 0.22, y, y + 0.012, finish('smooth', 0xcfc7b2, 0.9), { skip: ['y0', 'y1'] });
  print(m, [x0, z0 + 0.22, y + 0.012], [0.3, 0, 0], [0, -0.22, 0], shown('news', 0xf4f0e6, 0.9));
}

// --- The bar ---------------------------------------------------------------------------------------------------------------------

/** A panel's edge in a frame: a bead, a hollow, then the field raised again in the middle. */
const FIELD: P2[] = [[-0.005, -0.003], [0.011, 0.006], [0.028, -0.012], [0.046, -0.012], [0.08, -0.002]];

/** A scrolled bracket under an overhang: its top `out` deep, its back `tall`, `t` thick, centred on x. */
function bracket(m: RoomMesh, x: number, z: number, y: number, out: number, tall: number, t: number, f: Finish): void {
  const s: P2[] = [[0, -tall], [0.12, -tall * 0.98], [0.2, -tall * 0.8], [0.26, -tall * 0.5], [0.46, -tall * 0.34], [0.8, -tall * 0.27], [1, -tall * 0.14], [1, 0]].map(([a, b]) => [a * out, b]);
  const at = (p: P2, side: number): P3 => [x + (side * t) / 2, z + p[0], y + p[1]];
  for (let i = 0; i + 1 < s.length; i++) {
    const [p, q] = [s[i], s[i + 1]];
    const n = unit([0, q[1] - p[1], p[0] - q[0]]);
    m.face([at(p, -1), at(p, 1), at(q, 1), at(q, -1)], n, f, [[p[1], 0], [p[1], t], [q[1], t], [q[1], 0]], 'fit');
    // (the sides fan out from the corner against the wall and the top)
    for (const side of [-1, 1]) m.face([at([0, 0], side), at(p, side), at(q, side)], [side, 0, 0], f, [[0, 0], [p[1], p[0]], [q[1], q[0]]], 'fit');
  }
}

/** The bar: panelled front, marble top, brass rail for your foot. The caller's machine stands to the right on it, the pastry case to the left. */
const bar: Maker = ({ m, w, d, h, solid }) => {
  const front = d - 0.2;
  const under = h - 0.04;
  const [x0, x1] = [0.035, w - 0.035];
  marbleTop(m, 0, w, d, under, h);
  m.plane([0.02, front, under], [w - 0.04, 0, 0], [0, d - front - 0.02, 0], [0, 0, -1], STONE, { layer: 'fit' });
  m.box(x0 + 0.02, x1 - 0.02, 0.06, front - 0.03, 0, 0.1, DARK, { skip: ['y0', 'y1', 'b0'], loose: true });
  // the front: rails and stiles, panels between
  const [low, high] = [0.1, under];
  const [foot, head] = [low + 0.11, high - 0.15];
  const n = Math.max(2, Math.round(w / 0.6));
  const stile = 0.09;
  const step = (x1 - x0 - stile) / n;
  m.plane([x0, front, low], [x1 - x0, 0, 0], [0, 0, foot - low], [0, 1, 0], WALNUT, { layer: 'fit' });
  m.plane([x0, front, head], [x1 - x0, 0, 0], [0, 0, high - head], [0, 1, 0], WALNUT, { layer: 'fit', uv0: [0.4, 0.2] });
  for (let i = 0; i <= n; i++) {
    const x = x0 + i * step;
    m.plane([x, front, foot], [stile, 0, 0], [0, 0, head - foot], [0, 1, 0], WALNUT, { layer: 'fit', turned: true, uv0: [i * 0.17, i * 0.37] });
    bracket(m, x + stile / 2, front + 0.003, high - 0.003, 0.15, 0.2, 0.046, WALNUT);
    if (i < n) panel(m, [x + stile, front, foot], [step - stile, 0, 0], [0, 0, head - foot], FIELD, WALNUT, MAHOGANY);
  }
  m.moulding([[0, low], [0.016, low], [0.016, low + 0.05], [0.009, low + 0.066], [0, low + 0.07]], [[x0, 0.05, 0], [x0, front, 0], [x1, front, 0], [x1, 0.05, 0]], 1, WALNUT, { smooth: true });
  for (const [x, ux] of [[x0, 1], [x1, -1]] as const) panel(m, [x, ux > 0 ? 0.05 : front, low], [0, ux * (front - 0.05), 0], [0, 0, high - low], [[0, 0], [0.07, 0], [0.075, 0.005], [0.083, 0.005], [0.095, -0.012]], WALNUT, MAHOGANY);
  // behind it, where the barman stands: open shelves with crates and spare cups
  const inner = front - 0.03;
  m.plane([x0, inner, low], [x1 - x0, 0, 0], [0, 0, high - low], [0, -1, 0], PLAIN, { layer: 'fit', loose: true });
  m.plane([x0, 0.05, low], [x1 - x0, 0, 0], [0, inner - 0.05, 0], [0, 0, 1], PLAIN, { layer: 'fit', loose: true });
  // (outside, the end ones are the panels)
  [x0, x0 + (x1 - x0) / 3, x0 + ((x1 - x0) * 2) / 3, x1 - 0.025].forEach((x, i) => m.box(x, x + 0.025, 0.05, inner, low, high, WALNUT, { skip: ['y0', 'y1', 'b1', ...([['a0'], [], [], ['a1']] as const)[i]], loose: true }));
  m.box(x0 + 0.02, x1 - 0.02, 0.065, inner, 0.58, 0.605, PLAIN, { skip: ['a0', 'a1', 'b1'], loose: true });
  for (const [x, y, which] of [[x0 + 0.12, low, 0], [x0 + 0.62, low, 1]] as const) {
    if (x + 0.42 > x1) continue;
    m.box(x, x + 0.42, 0.09, 0.36, y + 0.004, y + 0.27, PLAIN, { skip: ['y0', 'b0', 'b1', 'y1'] });
    print(m, [x + 0.42, 0.09, y + 0.004], [-0.42, 0, 0], [0, 0, 0.266], shown('crate', which ? 0xd8d0c4 : 0xf2ece2, 0.7));
    for (let i = 0; i < 4; i++) turned(m, [x + 0.06 + i * 0.1, 0.16 + (i % 2) * 0.05, y + 0.2], [[0.028, 0], [0.011, 0.09], [0, 0.09]], glass(which ? 0x9ec08a : 0xd98a3c), 6);
  }
  for (let i = 0; i < 3; i++) saucers(m, x1 - 0.2 - i * 0.14, 0.16 + (i % 2) * 0.03, 0.605, 4 - i);
  // the rail for your foot
  const [rail, ry] = [d - 0.075, 0.17];
  limb(m, [[0.05, rail, ry], [w - 0.05, rail, ry]], () => 0.021, BRASS, 10, false);
  for (const s of [-1, 1]) turned(m, [s < 0 ? 0.05 : w - 0.05, rail, ry], [[0.026, -0.012], [0.03, 0.008], [0, 0.034]], BRASS, 8, { axis: [s, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const x = 0.2 + ((w - 0.4) * i) / 3;
    limb(m, [[x, front - 0.018, ry - 0.045], [x, rail - 0.05, ry - 0.045], [x, rail, ry - 0.012]], () => 0.013, BRASS, 6, false);
  }
  // what is on it, in the middle
  const c = w * 0.46;
  cup(m, c - 0.12, d - 0.2, h);
  cup(m, c + 0.03, d - 0.15, h, false);
  turned(m, [c - 0.02, d - 0.36, h], [[0.032, 0], [0.054, 0.035], [0.046, 0.066]], BRASS, 9);
  turned(m, [c - 0.02, d - 0.36, h], [[0.05, 0.066], [0.034, 0.084], [0.008, 0.092], [0.01, 0.108], [0, 0.11]], BRASS, 9);
  tumbler(m, c + 0.16, d - 0.27, h, WATER, 0.75, 0.1, 0.031);
  newspaper(m, c + 0.24, d - 0.4, h);
  solid(0, w, 0, d, under, h);
  solid(x0, x1, 0.05, front, 0, under);
  solid(0.04, w - 0.04, rail - 0.022, rail + 0.022, ry - 0.022, ry + 0.022);
  solid(c - 0.18, c + 0.2, d - 0.42, d - 0.1, h, h + 0.1);
};

/** The till: a brass cash register of the twenties, still in use. Its keys face the front. */
function till(m: RoomMesh, x: number, z: number, y: number): void {
  const [w, d] = [0.4, 0.34];
  const [x0, x1] = [x - w / 2, x + w / 2];
  const wood = MAHOGANY;
  m.box(x0 - 0.015, x1 + 0.015, z, z + d, y, y + 0.02, wood, { skip: ['y0'], bevel: 0.005 });
  m.box(x0, x1, z, z + d - 0.01, y + 0.02, y + 0.1, wood, { skip: ['y0', 'b1'] });
  panel(m, [x0, z + d - 0.01, y + 0.02], [w, 0, 0], [0, 0, 0.08], [[0, 0], [0.008, 0], [0.01, -0.01], [0.012, 0.004]], wood, wood);
  knob(m, [x, z + d - 0.006, y + 0.06], [0, 1, 0], 0.013);
  // its body: from the front up over the keys, the round hood, down the back
  const side: P2[] = [[d - 0.02, 0.1], [d - 0.02, 0.135], [0.2, 0.225], [0.19, 0.29], [0.165, 0.33], [0.125, 0.35], [0.06, 0.35], [0.025, 0.33], [0.012, 0.29], [0.012, 0.1]];
  const at = (sx: number, p: P2): P3 => [sx, z + p[0], y + p[1]];
  const normal = (i: number): P3 => unit([0, side[i + 1][1] - side[i][1], side[i][0] - side[i + 1][0]]);
  for (let i = 0; i + 1 < side.length; i++) {
    const n = normal(i);
    const round = i > 1 && i < 8;
    const [lo, hi] = [round && i > 2 ? unit(add(n, normal(i - 1))) : n, round && i < 7 ? unit(add(n, normal(i + 1))) : n];
    patch(m, [at(x0, side[i]), at(x1, side[i]), at(x1, side[i + 1]), at(x0, side[i + 1])], n, [lo, lo, hi, hi], BRASS, [[0, 0], [0, 0], [0, 0], [0, 0]]);
  }
  for (const [sx, s] of [[x0, -1], [x1, 1]] as const) {
    // (seen from the end it is hollow over the keys: two shapes)
    for (const list of [[0, 1, 2, 9], [2, 3, 4, 5, 6, 7, 8, 9]]) patch(m, list.map((i) => at(sx, side[i])), [s, 0, 0], [[s, 0, 0]], BRASS, list.map(() => [0, 0]));
  }
  // keys on the slope, the window with the sum, a scrolled crest
  const up = unit([0, 0.2 - (d - 0.02), 0.09]);
  const out: P3 = [0, up[2] * 0.005, -up[1] * 0.005];
  print(m, add(at(x0 + 0.02, [d - 0.028, 0.139]), out), [w - 0.04, 0, 0], [0, up[1] * 0.125, up[2] * 0.125], shown('keys', 0xf6efe0, 0.35));
  panel(m, [x0 + 0.05, z + 0.2, y + 0.231], [w - 0.1, 0, 0], [0, -0.0085, 0.055], [[0, 0], [0, 0.009], [0.006, 0.009], [0.009, 0.004]], BRASS, shown('flags', 0xf4eee0, 0.4));
  m.plate([x - 0.11, z + 0.085, y + 0.349], [1, 0, 0], [0, 0, 1], [[0, 0], [0.22, 0], [0.22, 0.04], [0.17, 0.066], [0.11, 0.076], [0.05, 0.066], [0, 0.04]], 0.014, finish('brass', 0xcfa24e, 0.3));
  // the crank at its right side
  limb(m, [[x1, z + 0.14, y + 0.19], [x1 + 0.03, z + 0.14, y + 0.19], [x1 + 0.03, z + 0.2, y + 0.25]], () => 0.007, BRASS, 5);
  limb(m, [[x1 + 0.03, z + 0.2, y + 0.25], [x1 + 0.034, z + 0.2, y + 0.25], [x1 + 0.09, z + 0.2, y + 0.25]], (i) => (i ? 0.012 : 0.008), WALNUT, 6);
}

/** An electric coffee grinder: enamelled foot, beans in its glass. */
function grinder(m: RoomMesh, x: number, z: number, y: number): void {
  const red = finish('smooth', 0x9c2f26, 0.24);
  turned(m, [x, z, y], [[0.09, 0], [0.09, 0.012], [0.06, 0.045], [0.062, 0.13], [0.074, 0.155], [0.05, 0.19]], red, 10);
  // the hopper: beans below, clear above, a lid
  turned(m, [x, z, y + 0.19], [[0.036, 0], [0.076, 0.07], [0.082, 0.11]], glass(0x7a4a2c), 10);
  turned(m, [x, z, y + 0.19], [[0.082, 0.11], [0.085, 0.155]], CLEAR, 10);
  turned(m, [x, z, y + 0.345], [[0.088, 0], [0.086, 0.014], [0.012, 0.03], [0.014, 0.046], [0, 0.048]], CHROME, 10);
  // the ground coffee falls out in front, into a drawer
  limb(m, [[x, z + 0.05, y + 0.13], [x, z + 0.09, y + 0.12], [x, z + 0.098, y + 0.085]], (i) => 0.022 - i * 0.003, CHROME, 7);
}

/** The cupboards behind the bar, and what the barman reaches for. Things on it stand up to 45 cm over it. */
const backBar: Maker = ({ m, w, d, h, solid }) => {
  const front = d - 0.03;
  const under = h - 0.035;
  marbleTop(m, 0, w, d, under, h, false);
  m.box(0.01, w - 0.01, 0.02, front - 0.05, 0, 0.09, DARK, { skip: ['y0', 'y1', 'b0'], loose: true });
  const low = 0.09;
  for (const x of [0, w]) m.plane([x, 0, low], [0, front, 0], [0, 0, under - low], [x ? 1 : -1, 0, 0], WALNUT, { layer: 'fit', turned: true });
  const n = Math.max(2, Math.round(w / 0.62));
  const post = 0.04;
  const step = (w - post) / n;
  const rail = under - 0.19;
  // the frame: long rails, short posts; what shows between them and the doors is dark
  for (const [y0, y1] of [[low, low + 0.04], [rail, rail + 0.03], [under - 0.025, under]]) m.plane([0, front, y0], [w, 0, 0], [0, 0, y1 - y0], [0, 1, 0], WALNUT, { layer: 'fit', uv0: [y0, y0] });
  m.plane([0, front - 0.016, low], [w, 0, 0], [0, 0, under - low], [0, 1, 0], DARK, { layer: 'fit', loose: true });
  const gap = 0.004;
  for (let i = 0; i <= n; i++) {
    const x = i * step;
    for (const [y0, y1] of [[low + 0.04, rail], [rail + 0.03, under - 0.025]]) {
      m.plane([x, front, y0], [post, 0, 0], [0, 0, y1 - y0], [0, 1, 0], WALNUT, { layer: 'fit', turned: true, uv0: [i * 0.11, i * 0.3] });
      if (i === n) continue;
      const [a, b] = [x + post, x + step];
      const drawer = y0 > rail;
      // (one drawer never shuts quite)
      const pull = drawer && i === n - 2 ? 0.025 : 0;
      const o: P3 = [a + gap, front + pull, y0 + gap];
      const steps: P2[] = drawer ? [[0, -0.012 - pull], [0, 0], [0.004, 0.003], [0.018, -0.002]] : [[0, -0.012], [0, 0], [0.055, 0], [0.062, 0.005], [0.078, -0.01]];
      panel(m, o, [b - a - 2 * gap, 0, 0], [0, 0, y1 - y0 - 2 * gap], steps, WALNUT, MAHOGANY, false, !drawer);
      const [kx, ky] = drawer ? [(a + b) / 2, (y0 + y1) / 2] : [i % 2 ? a + 0.032 : b - 0.032, rail - 0.2];
      knob(m, [kx, front + pull + (drawer ? -0.003 : -0.001), ky], [0, 1, 0], 0.014, BRASS, 6);
      if (!drawer) for (const y of [y0 + 0.08, y1 - 0.08]) rod(m, (i % 2 ? b : a) - 0.005, (i % 2 ? b : a) + 0.005, front, front + 0.006, y - 0.03, y + 0.03, BRASS);
    }
  }
  till(m, 0.42, 0.03, h);
  grinder(m, 0.98, 0.17, h);
  tin(m, 1.22, 0.14, h, 0.16, 0.11, 0.21, 'tin0');
  tin(m, 1.39, 0.12, h, 0.13, 0.1, 0.17, 'tin1');
  // cups in piles, saucers, a tray of glasses drying upside down
  const c = w * 0.56;
  for (let i = 0; i < 5; i++) for (let j = 0, n = [3, 3, 2, 1, 1][i]; j < n; j++) cupDown(m, c - 0.18 + i * 0.075, 0.11 + (i % 2) * 0.012, h + j * 0.034, CHINA, j === n - 1);
  for (const [x, k] of [[c + 0.33, 3], [c + 0.47, 1]]) saucers(m, x, 0.14, h, k);
  const t = w - 0.52;
  m.box(t - 0.2, t + 0.2, 0.06, 0.34, h, h + 0.006, finish('brass', 0xb98a3c, 0.35), { skip: ['y0'], loose: true });
  panel(m, [t - 0.2, 0.34, h + 0.006], [0.4, 0, 0], [0, -0.28, 0], [[0, 0], [-0.006, 0.014], [-0.001, 0.014], [0.006, 0.002]], BRASS, null);
  for (let i = 0; i < 6; i++) drinkingGlass(m, t - 0.12 + (i % 3) * 0.115, 0.14 + Math.floor(i / 3) * 0.11, h + 0.008, 0.032, 0.085, { down: true, sides: 8 });
  // a cloth hung over the edge to dry
  const cloth = finish('cloth', 0xcdbfa2);
  const cx = c - 0.02;
  m.plane([cx, d - 0.12, h + 0.004], [0.2, 0, 0], [0, 0.127, 0], [0, 0, 1], cloth, { layer: 'fit', loose: true });
  m.plane([cx, d + 0.007, h - 0.2], [0.2, 0, 0], [0, 0, 0.204], [0, 1, 0], cloth, { layer: 'fit', loose: true });
  for (const x of [cx + 0.02, cx + 0.17]) m.plane([x, d + 0.01, h - 0.2], [0.012, 0, 0], [0, 0, 0.206], [0, 1, 0], finish('cloth', 0xa8483a), { layer: 'fit' });
  solid(0, w, 0, d, 0, h);
  solid(0.2, 0.64, 0.03, 0.37, h, h + 0.35);
  solid(0.9, 1.07, 0.08, 0.27, h, h + 0.38);
  solid(1.14, 1.46, 0.07, 0.2, h, h + 0.2);
  solid(c - 0.21, c + 0.05, 0.08, 0.15, h, h + 0.12);
  solid(c + 0.27, c + 0.53, 0.08, 0.2, h, h + 0.08);
  solid(t - 0.2, t + 0.2, 0.06, 0.34, h, h + 0.09);
};

/** Shelves of bottles with a mirror behind, hung over the back bar. */
const bottleShelves: Maker = ({ m, w, d, h, kind, solid, rnd }) => {
  const t = 0.022;
  const cap = 0.05;
  m.plane([t, 0.012, 0], [w - 2 * t, 0, 0], [0, 0, h - cap], [0, 1, 0], finish('steel', 0xa9b2ae, 0.1), { layer: 'fit' });
  for (const x of [0, w - t]) m.box(x, x + t, 0, d - 0.02, 0, h - cap, WALNUT, { skip: ['b0', 'y1'], bevel: 0.003, loose: true });
  const rows = Math.max(2, Math.round((h - cap) / 0.34));
  const gap = (h - cap) / rows;
  for (let i = 0; i < rows; i++) {
    m.box(t, w - t, 0.012, d - 0.03, i * gap, i * gap + t, WALNUT, { skip: ['a0', 'a1', 'b0'], loose: true });
    // a brass rail keeps the bottles in
    if (i) m.tube([[t, d - 0.042, i * gap + 0.065], [w - t, d - 0.042, i * gap + 0.065]], 0.0045, finish('brass', 0xc99b45), 5, 'fit', false);
  }
  m.box(-0.012, w + 0.012, 0, d - 0.01, h - cap, h - cap + 0.02, WALNUT, { skip: ['b0', 'y1'], loose: true });
  m.moulding([[0.012, -0.001], [0.013, 0.012], [0.019, 0.022], [0.02, 0.03]], [[0, 0, h - cap + 0.02], [0, d - 0.02, h - cap + 0.02], [w, d - 0.02, h - cap + 0.02], [w, 0, h - cap + 0.02]], 1, WALNUT);
  m.plane([-0.012, 0, h - 0.001], [w + 0.024, 0, 0], [0, d - 0.004, 0], [0, 0, 1], WALNUT, { layer: 'fit', loose: true });
  // a fixed order, as someone set them out: arak together, wine together; glasses at the end you reach first
  type Look = Parameters<typeof bottle>[5];
  const sets: [Shape, Look][][] = [
    [['wine', RED], ['wine', RED], ['wine', WHITE], ['wine', WHITE], ['brandy', BRANDY], ['brandy', BRANDY], ['wine', RED]],
    [['arak', ARAK_0], ['arak', ARAK_0], ['arak', ARAK_1], ['arak', ARAK_0], ['arak', ARAK_1], ['arak', ARAK_1]],
    [['soda', ORANGE], ['soda', ORANGE], ['soda', LEMON], ['soda', LEMON], ['soda', ORANGE], ['wine', ROSE], ['wine', ROSE]],
  ];
  for (let i = 0; i < rows; i++) {
    const set = sets[(i + kind) % 3];
    const y = i * gap + t;
    const left = (i + kind) % 2 === 1;
    // (five glasses, two deep, on the shelves with room for them)
    const room = i === 0 ? 0 : 0.24;
    const wide = (w - 2 * t - 0.05 - room) / set.length;
    set.forEach(([shape, look], k) => bottle(m, t + 0.03 + (left ? room : 0) + wide * (k + 0.5) + (rnd() - 0.5) * 0.012, 0.115 + (rnd() - 0.5) * 0.02, y, shape, look, (rnd() - 0.5) * 0.5, gap - t - 0.02));
    if (room) for (let k = 0; k < 5; k++) drinkingGlass(m, (left ? t + 0.055 : w - t - 0.055) + (left ? 1 : -1) * (k * 0.072 - (k < 3 ? 0 : 0.18)), k < 3 ? 0.165 : 0.09, y, 0.031, 0.09, { down: true, sides: 7 });
  }
  solid(0, w, 0, d, h - cap, h);
  for (const x of [0, w - t]) solid(x, x + t, 0, d - 0.02, 0, h - cap);
  for (let i = 0; i < rows; i++) solid(0, w, 0, d - 0.03, i * gap, i * gap + t + 0.29);
};

/** The lever machine, late fifties: chrome over red enamel, cups warming on its back. Its name faces the customers (the front). */
const espressoMachine: Maker = ({ m, w, d, h, solid }) => {
  const red = finish('smooth', 0x9a211b, 0.18);
  const top = h - 0.08;
  for (const x of [0.09, w - 0.09]) for (const z of [0.07, d - 0.09]) turned(m, [x, z, 0], [[0.024, 0], [0.02, 0.012], [0.026, 0.03]], BLACK, 8);
  // the tray under it all, its grid towards the barman
  const base = roundRect(0.012, w - 0.012, 0.012, d - 0.012, 0.03, 0.14, 4);
  shell(m, base, [[-0.012, 0.022], [0, 0.03], [0.002, 0.06], [-0.004, 0.078], [-0.016, 0.084]], CHROME);
  lid(m, base, -0.016, 0.084, STEEL);
  const back = 0.215;
  m.plane([0.05, 0.035, 0.087], [w - 0.1, 0, 0], [0, back - 0.05, 0], [0, 0, 1], DARK, { layer: 'fit', loose: true });
  for (let i = 0; i < 7; i++) rod(m, 0.05, w - 0.05, 0.043 + i * 0.022, 0.052 + i * 0.022, 0.088, 0.095, CHROME);
  // the body: a chrome skirt with ribs, a band of enamel, a hood drawn in to the top
  const plan = roundRect(0.03, w - 0.03, back, d - 0.03, 0.02, 0.15, 5);
  shell(m, plan, [[0.004, 0.084], [0.004, 0.118], [-0.002, 0.122], [-0.002, 0.127], [0.006, 0.132], [0.006, 0.143], [-0.002, 0.148], [-0.002, 0.153], [0.008, 0.158], [0.008, 0.17], [-0.003, 0.176]], CHROME);
  const [b0, b1] = [0.176, top - 0.125];
  shell(m, plan, [[-0.003, b0], [-0.001, (b0 + b1) / 2], [-0.003, b1]], red);
  shell(m, plan, [[-0.003, b1], [0.01, b1 + 0.005], [0.011, b1 + 0.017], [0.002, b1 + 0.024], [0.002, b1 + 0.03], [0.006, b1 + 0.04], [0, b1 + 0.075], [-0.018, b1 + 0.105], [-0.044, b1 + 0.121], [-0.06, top]], CHROME);
  lid(m, plan, -0.06, top - 0.004, STEEL);
  // its name on a plate, between two winged bars
  const mid = w / 2;
  const [pw, ph] = [Math.min(0.42, w - 0.37), b1 - b0 - 0.018];
  const pz = d - 0.03;
  panel(m, [mid - pw / 2, pz, b0 + 0.009], [pw, 0, 0], [0, 0, ph], [[0, -0.004], [0.001, 0.007], [0.006, 0.007], [0.008, 0.003]], CHROME, shown('script', 0xf6f0e8, 0.2));
  // a pilot lamp and a switch below the name
  turned(m, [mid + pw / 2 - 0.02, pz + 0.007, 0.137], [[0.011, 0], [0.011, 0.006], [0.007, 0.012], [0, 0.014]], finish('glow', 0x300802), 8, { axis: [0, 1, 0] });
  turned(m, [mid + pw / 2 - 0.055, pz + 0.007, 0.137], [[0.013, 0], [0.012, 0.012], [0, 0.013]], BLACK, 8, { axis: [0, 1, 0] });
  // the rail round the cups
  const rail = roundRect(0.076, w - 0.076, back + 0.05, d - 0.078, 0.03, 0.1, 3).map(({ p }): P3 => [p[0], p[1], top + 0.04]);
  limb(m, [...rail, rail[0]], () => 0.0055, CHROME, 5, false);
  for (const i of [0, 3, 4, 7, 10, 13]) limb(m, [[rail[i][0], rail[i][1], top - 0.012], rail[i]], () => 0.005, CHROME, 5, false);
  const [cx0, cx1] = [0.135, w - 0.135];
  const across = Math.round((cx1 - cx0) / 0.072);
  for (let i = 0; i <= across; i++) for (let j = 0; j < 2; j++) if (i + j * 8 !== 10) cupDown(m, cx0 + ((cx1 - cx0) * i) / across + (j ? 0.012 : 0), back + 0.105 + j * 0.076, top - 0.003);
  // the barman's side: groups with their levers, the gauge between them, steam at both ends
  const groups = w > 0.95 ? 3 : 2;
  for (let g = 0; g < groups; g++) {
    const x = w / 2 + (g - (groups - 1) / 2) * 0.27;
    const z = 0.12;
    turned(m, [x, back + 0.004, 0.268], [[0.046, 0], [0.046, 0.012], [0.032, 0.018], [0.032, 0.07]], CHROME, 10, { axis: [0, -1, 0] });
    turned(m, [x, z, 0.205], [[0.04, 0], [0.043, 0.008], [0.043, 0.03], [0.034, 0.038], [0.034, 0.1], [0.038, 0.106], [0.038, 0.12], [0.028, 0.13], [0.026, 0.165], [0.012, 0.172], [0, 0.174]], CHROME, 12);
    // the filter's handle points a little to the left, as a barman's right hand leaves it
    turned(m, [x, z, 0.166], [[0.03, 0], [0.037, 0.006], [0.037, 0.036]], CHROME, 10);
    const lean = g ? -0.05 : -0.07;
    limb(m, [[x + lean * 0.35, z - 0.03, 0.184], [x + lean * 0.7, z - 0.06, 0.181], [x + lean * 1.3, 0.006, 0.172]], (i) => [0.007, 0.012, 0.015][i], BLACK, 7);
    for (const s of [-1, 1]) limb(m, [[x, z, 0.164], [x + s * 0.016, z, 0.152], [x + s * 0.017, z, 0.142]], () => 0.007, CHROME, 5);
    // the lever: up at rest, one drawn down
    const down = g === 1;
    const [lz, ly] = down ? [0.0, 0.345] : [0.03, h - 0.012];
    const pin: P3 = [x, z, 0.352];
    limb(m, [[x - 0.03, z, 0.352], [x + 0.03, z, 0.352]], () => 0.011, CHROME, 7);
    const on = (k: number): P3 => [x + 0.012 * k, z + (lz - z) * k, pin[2] + (ly - pin[2]) * k];
    limb(m, [on(0), on(0.6)], () => 0.0065, CHROME, 6, false);
    limb(m, [on(0.52), on(0.62), on(0.9), on(1)], (i) => [0.009, 0.0125, 0.015, 0.009][i], BLACK, 7);
  }
  const back1: P3 = [0, -1, 0];
  turned(m, [mid, back, 0.24], [[0.034, 0], [0.034, 0.016], [0.029, 0.018], [0.028, 0.012]], CHROME, 12, { axis: back1 });
  disc(m, [mid, back - 0.0125, 0.24], 0.029, 12, CHROME, back1, shown('gauge', 0xf0ece0, 0.3));
  for (const s of [-1, 1]) {
    const x = mid + s * (w / 2 - 0.075);
    limb(m, [[x, back, 0.3], [x, back - 0.05, 0.3], [x + s * 0.01, back - 0.075, 0.27], [x + s * 0.02, back - 0.09, 0.135]], (i) => (i < 2 ? 0.008 : 0.006), CHROME, 6);
    turned(m, [x, back + 0.002, 0.335], [[0.008, 0], [0.008, 0.03], [0.021, 0.034], [0.021, 0.052], [0, 0.055]], BLACK, 8, { axis: back1 });
  }
  // a glass cup filling under the first group
  cup(m, w / 2 - (groups - 1) * 0.135, 0.12, 0.095, true, false);
  solid(0.01, w - 0.01, 0.01, d - 0.01, 0, 0.095);
  solid(0.03, w - 0.03, back, d - 0.03, 0.095, top);
  solid(0.11, w - 0.11, back + 0.05, d - 0.1, top, top + 0.05);
  for (let g = 0; g < groups; g++) {
    const x = w / 2 + (g - (groups - 1) / 2) * 0.27;
    solid(x - 0.045, x + 0.045, 0.075, back, 0.14, 0.38);
    if (g !== 1) solid(x - 0.015, x + 0.025, 0.02, 0.12, 0.38, h);
  }
};

/** Baklawa under a brass frame, on the bar. */
const pastryCase: Maker = ({ m, w, d, h, solid }) => {
  const s = 0.013;
  const base = 0.045;
  m.box(0, w, 0, d, 0, base, WALNUT, { skip: ['y0', 'y1'], bevel: 0.004 });
  veined(m, 0.004, w - 0.004, 0.004, d - 0.004, base);
  const [x0, x1, z0, z1] = [0.012, w - 0.012, 0.012, d - 0.012];
  // the frame: posts, rails at the top, and the mid shelf's
  for (const x of [x0, x1 - s]) for (const z of [z0, z1 - s]) rod(m, x, x + s, z, z + s, base, h, BRASS);
  const shelf = base + (h - base) * 0.52;
  for (const [y0, y1] of [[h - s, h], [shelf - s, shelf]]) {
    const deep = y0 < h - 0.05 ? z1 - 0.14 : z1;
    for (const z of [z0, deep - s]) rod(m, x0 + (z > z0 && deep < z1 ? 0 : s), x1 - (z > z0 && deep < z1 ? 0 : s), z, z + s, y0, y1, BRASS);
    for (const x of [x0, x1 - s]) rod(m, x, x + s, z0 + s, deep - s, y0, y1, BRASS);
  }
  for (const x of [x0, x1 - s]) for (const z of [z0, z1 - s]) turned(m, [x + s / 2, z + s / 2, h - 0.003], [[0.009, 0], [0.012, 0.006], [0.008, 0.016], [0, 0.019]], BRASS, 6);
  m.plane([x0 + s, z0 + s, shelf - 0.003], [x1 - x0 - 2 * s, 0, 0], [0, z1 - 0.14 - z0 - 2 * s, 0], [0, 0, 1], finish('smooth', 0xb7c6c0, 0.08), { layer: 'fit' });
  m.plane([x0 + s, z0 + s, shelf - 0.009], [x1 - x0 - 2 * s, 0, 0], [0, z1 - 0.14 - z0 - 2 * s, 0], [0, 0, -1], finish('smooth', 0x93a29c, 0.2), { layer: 'fit', loose: true });
  /** A tray with a cake cut in it; `left` of it is still there (one corner is sold). */
  const tray = (tx: number, tz: number, y: number, tw: number, td: number, what: 'sweet0' | 'sweet1', sold: boolean): void => {
    panel(m, [tx, tz + td, y + 0.002], [tw, 0, 0], [0, -td, 0], [[0, 0], [-0.004, 0.02], [0.002, 0.02], [0.008, 0.003]], ALU, ALU);
    const [a, b] = [tx + 0.012, tx + tw - 0.012];
    const [f, e] = [tz + 0.012, tz + td - 0.012];
    const cutX = sold ? a + (b - a) * 0.62 : b;
    const cutZ = f + (e - f) * 0.5;
    const page = shown(what, 0xf4ece0, 0.32);
    const [u0, v0, u1, v1] = page.at;
    const top = y + 0.032;
    const side = finish('smooth', 0xa86a2c, 0.6);
    const block = (p0: number, p1: number, q0: number, q1: number): void => {
      const uv = (p: number, q: number): [number, number] => [u0 + ((u1 - u0) * (p - a)) / (b - a), v0 + ((v1 - v0) * (q - f)) / (e - f)];
      m.face([[p0, q0, top], [p1, q0, top], [p1, q1, top], [p0, q1, top]], [0, 0, 1], finish('cafe', 0xf4ece0, 0.32), [uv(p0, q0), uv(p1, q0), uv(p1, q1), uv(p0, q1)], 'fit');
      m.box(p0, p1, q0, q1, y + 0.004, top, side, { skip: ['y0', 'y1', 'b0'] });
    };
    block(a, b, f, cutZ);
    block(a, cutX, cutZ, e);
  };
  const tw = (x1 - x0 - 2 * s - 0.06) / 2;
  const deep = z1 - z0 - 2 * s - 0.04;
  tray(x0 + s + 0.02, z0 + s + 0.05, base + 0.003, tw, deep - 0.08, 'sweet0', true);
  tray(x0 + s + tw + 0.04, z0 + s + 0.05, base + 0.003, tw, deep - 0.08, 'sweet1', false);
  tray(x0 + s + 0.02, z0 + s + 0.01, shelf, tw, deep - 0.13, 'sweet1', true);
  // maamoul in rows, dusted with sugar
  const plate = x0 + s + tw + 0.04;
  panel(m, [plate, z1 - 0.16, shelf + 0.002], [tw, 0, 0], [0, -(deep - 0.13), 0], [[0, 0], [-0.004, 0.012], [0.002, 0.012], [0.008, 0.003]], CHINA, CHINA);
  for (let i = 0; i < 15; i++) {
    if (i === 14 || i === 9) continue;
    turned(m, [plate + 0.045 + (i % 5) * ((tw - 0.09) / 4), z0 + 0.075 + Math.floor(i / 5) * 0.078, shelf + 0.005], [[0.03, 0], [0.032, 0.012], [0.02, 0.028], [0, 0.033]], finish('smooth', i % 4 ? 0xdcc196 : 0xe6d3ae, 0.9), 7);
  }
  // what is what
  for (const [x, i] of [[x0 + tw * 0.5, 0], [x0 + tw * 1.55, 0]] as const) {
    print(m, [x, z1 - 0.018, base + 0.004], [0.085, 0, 0], [0, -0.016, 0.05], shown(i ? 'tag1' : 'tag0', 0xf2ece0, 0.6));
  }
  print(m, [plate + tw * 0.4, z1 - 0.137, shelf + 0.002], [0.085, 0, 0], [0, -0.014, 0.048], shown('tag1', 0xf2ece0, 0.6));
  solid(0, w, 0, d, 0, base + 0.036);
  solid(x0, x1, z0, z1 - 0.14, shelf - s, shelf + 0.034);
  for (const x of [x0, x1 - s]) for (const z of [z0, z1 - s]) solid(x, x + s, z, z + s, base, h);
  for (const z of [z0, z1 - s]) solid(x0, x1, z, z + s, h - s, h);
  for (const x of [x0, x1 - s]) solid(x, x + s, z0, z1, h - s, h);
};

/** A cast-iron foot: a column with rings, on splayed feet. */
function ironFoot(m: RoomMesh, x: number, z: number, top: number, reach: number, feet: number): void {
  turned(m, [x, z, 0.085], [[0.042, 0], [0.06, 0.03], [0.05, 0.06], [0.031, 0.085], [0.048, 0.108], [0.031, 0.132], [0.026, top - 0.25], [0.043, top - 0.215], [0.026, top - 0.185], [0.04, top - 0.11]], CAST, 8);
  for (let i = 0; i < feet; i++) {
    const t = (2 * Math.PI * i) / feet + (feet === 4 ? Math.PI / 4 : 0);
    const on = (r: number, y: number): P3 => [x + Math.sin(t) * r, z + Math.cos(t) * r, y];
    // each foot arches out from the column, thins, and ends in a flat toe
    const arch: [number, number, P2][] = [[0.12, 0.125, [0.017, 0.036]], [0.34, 0.14, [0.016, 0.031]], [0.54, 0.118, [0.0145, 0.026]], [0.72, 0.074, [0.014, 0.022]], [0.86, 0.034, [0.016, 0.018]], [0.95, 0.019, [0.022, 0.017]], [1, 0.016, [0.02, 0.014]]];
    limb(m, arch.map(([r, y]) => on(r * reach, y)), (k) => arch[k][2], CAST, 5);
    // a short arm under the top
    limb(m, [on(0.012, top - 0.075), on(reach * 0.4, top - 0.035), on(reach * 0.75, top - 0.012)], (k) => [0.022, 0.015, 0.011][k], CAST, 5, false);
  }
}

/** The coffee house's table: a round of marble with a brass band, on cast iron. 0 is bare, 1 has just been served, 2 has cards on it. */
const marbleTable: Maker = ({ m, w, d, h, kind, solid }) => {
  const r = Math.min(w, d) / 2;
  const [x, z] = [w / 2, d / 2];
  const n = 26;
  const ring = Array.from({ length: n }, (_, i): P2 => [Math.sin((2 * Math.PI * i) / n), Math.cos((2 * Math.PI * i) / n)]);
  const r0 = r - 0.006;
  // (the veins come from inside one square of the picture)
  m.face(ring.map(([a, b]): P3 => [x + a * r0, z + b * r0, h]), [0, 0, 1], finish('marble', 0xefeae0, 0.18), ring.map(([a, b]) => [0.3 + a * 0.275, 0.3 + b * 0.275]), 'fit', m.chart(2 * r0, 2 * r0), ring.map(([a, b]) => [r0 * (1 + a), r0 * (1 + b)]));
  turned(m, [x, z, h - 0.026], [[r - 0.004, 0], [r, 0.004], [r, 0.02], [r0, 0.026]], BRASS, n);
  m.face(ring.map(([a, b]): P3 => [x + a * (r - 0.004), z + b * (r - 0.004), h - 0.026]), [0, 0, -1], DARK, ring.map(([a, b]) => [a, b]), 'fit');
  ironFoot(m, x, z, h - 0.026, r * 0.72, 3);
  if (kind % 3 === 1) {
    cup(m, x - 0.13, z + 0.12, h);
    cup(m, x + 0.15, z - 0.1, h);
    tumbler(m, x - 0.02, z + 0.17, h, WATER, 0.8);
    tumbler(m, x + 0.05, z - 0.17, h, WATER, 0.35);
    ashtray(m, x - 0.04, z - 0.03, h);
  } else if (kind % 3 === 2) {
    fan(m, x - 0.02, z + 0.22, h, 0.1, [3, 0, 5, 7]);
    fan(m, x + 0.03, z - 0.2, h, Math.PI - 0.2, [9, 9, 9]);
    pack(m, x - 0.16, z - 0.02, h, 0.25);
    playing(m, x - 0.03, z + 0.01, h + 0.003, 0.3, 1);
    playing(m, x + 0.01, z - 0.005, h + 0.007, -0.35, 2);
    tumbler(m, x + 0.2, z + 0.07, h, TEA, 0.75, 0.085, 0.029);
  }
  solid(x - r * 0.72, x + r * 0.72, z - r * 0.72, z + r * 0.72, h - 0.026, h);
  solid(x - r, x + r, z - r * 0.36, z + r * 0.36, h - 0.026, h);
  solid(x - r * 0.36, x + r * 0.36, z - r, z + r, h - 0.026, h);
  solid(x - 0.04, x + 0.04, z - 0.04, z + 0.04, 0, h - 0.026);
  // (its three feet: high near the column, flat further out)
  solid(x - r * 0.3, x + r * 0.3, z - r * 0.3, z + r * 0.3, 0, 0.15);
  solid(x - r * 0.6, x + r * 0.6, z - r * 0.36, z + r * 0.68, 0, 0.05);
};

/** The rest of the pack, face down, a little untidy. */
function pack(m: RoomMesh, x: number, z: number, y: number, turn: number): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (a: number, b: number, up: number): P3 => [x + c * a - s * b, z + s * a + c * b, y + up];
  const e: P2[] = [[-0.029, 0.043], [0.029, 0.043], [0.029, -0.043], [-0.029, -0.043]];
  e.forEach((p, i) => {
    const q = e[(i + 1) % 4];
    const n: P2 = [p[0] + q[0], p[1] + q[1]];
    m.face([at(p[0], p[1], 0), at(q[0], q[1], 0), at(q[0], q[1], 0.014), at(p[0], p[1], 0.014)], [c * n[0] - s * n[1], s * n[0] + c * n[1], 0], CHINA, [[0, 0], [1, 0], [1, 1], [0, 1]], 'fit');
  });
  playing(m, x, z, y + 0.0145, turn, 9);
}

/** Backgammon in the middle of a game, on a low table of its own. */
const backgammonTable: Maker = ({ m, w, d, h, solid }) => {
  const box = 0.045;
  const top = h - box;
  const t = 0.018;
  m.box(0, w, 0, d, top - t, top, WALNUT, { bevel: 0.004, loose: true });
  const [a, b] = [0.03, 0.05];
  legs(m, a, w - a, a, d - a, top - t, 0.042, WALNUT, 0.6);
  // an apron with a pointed arch cut in it, as on their carved tables
  const arch = (o: P3, u: P3, out: P3): void => {
    const len = Math.hypot(...u);
    const du = unit(u);
    const at = (s: number, y: number): P3 => add(add(o, du, s), [0, 0, 1], y);
    const under: P2[] = [[0, -0.12], [0.03, -0.085], [0.16, -0.062], [0.34, -0.052], [0.5, -0.03]];
    const half = under.map(([k, y]): P2 => [k * len, y]);
    const all = [...half, ...half.slice(0, -1).reverse().map(([s, y]): P2 => [len - s, y])];
    for (let i = 0; i + 1 < all.length; i++) {
      const [p, q] = [all[i], all[i + 1]];
      m.face([at(p[0], p[1]), at(q[0], q[1]), at(q[0], 0), at(p[0], 0)], out, WALNUT, [p, q, [q[0], 0], [p[0], 0]].map(([s, y]) => [s, y]), 'fit');
      m.face([at(p[0], p[1]), at(q[0], q[1]), add(at(q[0], q[1]), out, -0.018), add(at(p[0], p[1]), out, -0.018)], [du[0] * (q[1] - p[1]), du[1] * (q[1] - p[1]), p[0] - q[0]], WALNUT, [[0, 0], [1, 0], [1, 0.02], [0, 0.02]], 'fit');
    }
  };
  const y = top - t;
  arch([a + 0.04, d - b + 0.012, y], [w - 2 * a - 0.08, 0, 0], [0, 1, 0]);
  arch([w - a - 0.04, b - 0.012, y], [2 * a + 0.08 - w, 0, 0], [0, -1, 0]);
  arch([w - b + 0.012, d - a - 0.04, y], [0, 2 * a + 0.08 - d, 0], [1, 0, 0]);
  arch([b - 0.012, a + 0.04, y], [0, d - 2 * a - 0.08, 0], [-1, 0, 0]);
  // the box lies open: two halves with a rim, the board let into them, a band of inlay outside
  const [x0, x1, z0, z1] = [w / 2 - 0.235, w / 2 + 0.235, d / 2 - 0.222, d / 2 + 0.222];
  const rim = 0.013;
  const bed = top + 0.014;
  const wall = finish('wood', 0x5f3a24, 0.3);
  const band = shown('inlay', 0xf0e6d6, 0.35);
  panel(m, [x0, z1, h - 0.004], [x1 - x0, 0, 0], [0, z0 - z1, 0], [[0, 0], [0.003, 0.004], [rim - 0.002, 0.004], [rim, 0.002], [rim, bed - h + 0.004]], wall, shown('board', 0xf2e8d8, 0.3));
  const side = h - 0.004 - top;
  print(m, [x0, z1, top], [x1 - x0, 0, 0], [0, 0, side], band);
  print(m, [x1, z0, top], [x0 - x1, 0, 0], [0, 0, side], band);
  print(m, [x1, z1, top], [0, z0 - z1, 0], [0, 0, side], band);
  print(m, [x0, z0, top], [0, z1 - z0, 0], [0, 0, side], band);
  m.box(w / 2 - 0.0065, w / 2 + 0.0065, z0 + rim, z1 - rim, bed, h - 0.001, wall, { skip: ['y0', 'b0', 'b1'] });
  // the men: which point (0 to 11 from the left, 12 on: the far side), how many, whose
  const points: [number, number, 0 | 1][] = [[0, 2, 0], [4, 3, 1], [5, 4, 0], [7, 3, 0], [11, 4, 1], [12, 3, 1], [16, 3, 0], [18, 3, 1], [19, 2, 1], [23, 2, 0]];
  const [bx0, wide] = [x0 + rim, (x1 - x0 - 2 * rim) / 168];
  const man = (mx: number, mz: number, who: 0 | 1, my = bed + 0.003): void => {
    turned(m, [mx, mz, my], [[0.0148, 0], [0.0148, 0.008]], finish('smooth', who ? 0x3c241c : 0xd8c69c, 0.3), 8, { from: Math.PI / 8 });
    disc(m, [mx, mz, my + 0.008], 0.0148, 8, BLACK, [0, 0, 1], shown(who ? 'disc1' : 'disc0', 0xf2ece0, 0.3));
  };
  for (const [p, n, who] of points) {
    const far = p > 11;
    const q = p % 12;
    const px = bx0 + ((q > 5 ? 87 : 3) + 4.5 + ((q % 6) + 0.5) * 11.5) * wide;
    for (let i = 0; i < n; i++) man(px, far ? z0 + rim + 0.031 + i * 0.0302 : z1 - rim - 0.031 - i * 0.0302, who);
  }
  for (const [dx, dz, s] of [[0.09, -0.012, 0.4], [0.125, 0.016, -0.5]]) {
    const die = Array.from({ length: 4 }, (_, i): P2 => [w / 2 + dx + 0.0088 * Math.cos(s + (i * Math.PI) / 2), d / 2 + dz + 0.0088 * Math.sin(s + (i * Math.PI) / 2)]);
    m.plate([0, 0, bed + 0.003], [1, 0, 0], [0, 1, 0], die, 0.012, finish('smooth', 0xe6dcc4, 0.35), { back: false });
  }
  solid(0, w, 0, d, top - t, h);
  for (const x of [a, w - a - 0.042]) for (const z of [a, d - a - 0.042]) solid(x, x + 0.042, z, z + 0.042, 0, top - t);
};

/** A water pipe on the floor, its hose laid round it. 0: blue glass, 1: green. */
const waterPipe: Maker = ({ m, w, d, h, kind, solid }) => {
  const [x, z] = [w / 2, d / 2];
  const k = h / 0.85;
  const vase = glass(kind % 2 ? 0x4f9c6a : 0x4a78c8);
  turned(m, [x, z, 0], [[0.05, 0], [0.066, 0.008], [0.088, 0.045 * k], [0.094, 0.08 * k], [0.082, 0.12 * k], [0.05, 0.158 * k], [0.032, 0.19 * k], [0.027, 0.23 * k], [0.032, 0.262 * k], [0.029, 0.268 * k]], vase, 12);
  // painted flowers of gold round the belly, as bands
  turned(m, [x, z, 0], [[0.0962, 0.074 * k], [0.0962, 0.086 * k]], BRASS, 12);
  turned(m, [x, z, 0], [[0.0535, 0.158 * k], [0.0485, 0.166 * k]], BRASS, 12);
  // the stem: rings, bulbs, waists
  const stem: P2[] = [[0.036, 0.262], [0.036, 0.276], [0.018, 0.288], [0.029, 0.325], [0.013, 0.352], [0.011, 0.4], [0.023, 0.425], [0.011, 0.45], [0.02, 0.54], [0.01, 0.57], [0.012, 0.64]];
  turned(m, [x, z, 0], stem.map(([r, y]): P2 => [r, y * k]), BRASS, 9);
  turned(m, [x, z, 0.64 * k], [[0.016, 0], [0.076, 0.008], [0.082, 0.02], [0.012, 0.009]], BRASS, 13);
  // the clay head, tobacco under foil, three coals
  turned(m, [x, z, 0.655 * k], [[0.014, 0], [0.019, 0.03], [0.036, 0.062], [0.041, 0.092], [0.036, 0.094], [0.03, 0.084]], finish('smooth', 0xa5603f, 0.85), 10);
  disc(m, [x, z, 0.655 * k + 0.086], 0.034, 10, ALU);
  for (const [dx, dz, c] of [[-0.012, 0.006, 0x3a3431], [0.013, 0.01, 0x5c5550], [0.002, -0.014, 0x2d2826]]) m.box(x + dx - 0.009, x + dx + 0.009, z + dz - 0.008, z + dz + 0.008, 0.655 * k + 0.088, 0.655 * k + 0.103, finish('smooth', c, 0.95), { skip: ['y0'], bevel: 0.003 });
  // the brass collar the hose plugs into, the hose, its wooden mouthpiece hooked back on the tray
  const port = 0.325 * k;
  const hose: P3[] = curve([[x + 0.06, z + 0.012, port + 0.012], [x + 0.095, z + 0.02, port - 0.005], [x + 0.12, z + 0.03, port - 0.09], [x + 0.127, z + 0.035, 0.13 * k]], 6);
  const loop = 18;
  for (let i = 0; i <= loop; i++) {
    const t = 1.33 - (i / loop) * 1.45 * 2 * Math.PI;
    const r = 0.127 + 0.006 * Math.sin(i * 1.3);
    hose.push([x + Math.sin(t) * r, z + Math.cos(t) * r, Math.max(0.013, 0.075 - i * 0.01) + (i > loop * 0.62 ? 0.024 : 0)]);
  }
  const end = hose[hose.length - 1];
  const lean = (s: number, y: number): P3 => [end[0] + (x - end[0]) * s, end[1] + (z - end[1]) * s, y];
  hose.push(lean(-0.02, 0.1), lean(0.0, 0.2 * k), lean(0.1, 0.36 * k));
  limb(m, [[x + 0.024, z + 0.004, port], hose[0]], (i) => [0.013, 0.01][i], BRASS, 7, false);
  limb(m, hose, () => 0.0105, finish('cloth', 0x8e2f2c, 0.8), 5, false);
  limb(m, [lean(0.1, 0.355 * k), lean(0.12, 0.38 * k), lean(0.3, 0.6 * k), lean(0.36, 0.67 * k)], (i) => [0.0135, 0.0125, 0.008, 0.007][i], WALNUT, 7);
  solid(x - 0.09, x + 0.09, z - 0.09, z + 0.09, 0, 0.16 * k);
  solid(x - 0.14, x + 0.14, z - 0.14, z + 0.14, 0, 0.04);
  solid(x - 0.035, x + 0.035, z - 0.035, z + 0.035, 0.16 * k, h * 0.95);
  solid(x - 0.075, x + 0.075, z - 0.075, z + 0.075, 0.63 * k, 0.665 * k);
};

// --- The club room -----------------------------------------------------------------------------------------------------------------

const BAIZE = finish('cloth', 0x447a58);

/** A ball: `n` sides, half as many rings. */
function ball(m: RoomMesh, x: number, z: number, y: number, r: number, colour: number, n = 12): void {
  const rings = n / 2;
  turned(m, [x, z, y], Array.from({ length: rings + 1 }, (_, i): P2 => [i % rings ? Math.sin((Math.PI * i) / rings) * r : 0, -Math.cos((Math.PI * i) / rings) * r]), finish('smooth', colour, 0.12), n);
}

/** A cue: butt at `a`, tip at `b`. */
function cue(m: RoomMesh, a: P3, b: P3, butt: number): void {
  const on = (k: number): P3 => add(a, sub(b, a), k);
  limb(m, [on(0), on(0.02)], () => 0.0152, BLACK, 6);
  limb(m, [on(0.02), on(0.3)], (i) => [0.015, 0.013][i], finish('wood', butt, 0.25), 6, false);
  limb(m, [on(0.3), on(0.97)], (i) => [0.0128, 0.007][i], finish('wood', 0xcaa56c, 0.25), 5, false);
  limb(m, [on(0.97), on(1)], () => 0.0068, CHINA, 4);
}

/** A billiard table without pockets, three balls, a cue left across it. */
const billiardTable: Maker = ({ m, w, d, h, solid }) => {
  const rail = 0.125;
  const [ix, iz] = [w - 2 * rail, d - 2 * rail];
  const bed = h - 0.037;
  // the rails: polished, with a bead at the outer edge, then the cushion's slope of cloth, under it the bed
  panel(m, [0, d, h], [w, 0, 0], [0, -d, 0], [[0, -0.012], [0.004, -0.003], [0.012, 0], [rail - 0.03, 0], [rail - 0.026, -0.003]], MAHOGANY, null);
  panel(m, [rail - 0.026, d - rail + 0.026, h - 0.003], [ix + 0.052, 0, 0], [0, -iz - 0.052, 0], [[0, 0], [0.004, 0.003], [0.02, 0], [0.026, -0.006], [0.018, -0.034]], finish('cloth', 0x3c6c4e), null);
  m.plane([rail - 0.01, rail - 0.01, bed], [ix + 0.02, 0, 0], [0, iz + 0.02, 0], [0, 0, 1], BAIZE, { layer: 'fit' });
  // the side: a deep apron with a moulding under the rail and a bead at its foot
  m.moulding([[-0.055, -0.225], [-0.02, -0.225], [-0.014, -0.216], [-0.022, -0.206], [-0.026, -0.1], [-0.014, -0.082], [-0.004, -0.07], [0, -0.05], [0, -0.012]], [[0, 0, h], [0, d, h], [w, d, h], [w, 0, h]], 1, MAHOGANY, { closed: true, smooth: true });
  m.plane([0.05, 0.05, h - 0.22], [w - 0.1, 0, 0], [0, d - 0.1, 0], [0, 0, -1], PLAIN, { layer: 'fit', loose: true });
  // six turned legs under square blocks
  const low = h - 0.225;
  const leg: P2[] = [[0.034, 0], [0.052, 0.035], [0.036, 0.075], [0.042, 0.1], [0.064, low - 0.24], [0.056, low - 0.19], [0.036, low - 0.165], [0.062, low - 0.135], [0.062, low - 0.12]];
  for (const x of [0.15, w / 2, w - 0.15]) {
    for (const z of [0.15, d - 0.15]) {
      turned(m, [x, z, 0], leg, WALNUT, 9, { grain: true });
      m.box(x - 0.062, x + 0.062, z - 0.062, z + 0.062, low - 0.12, low, WALNUT, { skip: ['y1'], bevel: 0.004 });
    }
  }
  // mother-of-pearl marks along the rails, every eighth of the length
  const step = ix / 8;
  const mark = (x: number, z: number, along: boolean): void => {
    const [a, b] = along ? [0.013, 0.007] : [0.007, 0.013];
    m.face([[x - a, z, h + 0.003], [x, z + b, h + 0.003], [x + a, z, h + 0.003], [x, z - b, h + 0.003]], [0, 0, 1], finish('smooth', 0xe8e0cc, 0.15), [[0, 0], [1, 0], [1, 1], [0, 1]], 'fit');
  };
  for (let i = 1; i < 8; i++) for (const z of [0.052, d - 0.052]) mark(rail + i * step, z, true);
  for (let i = 1; i < 4; i++) for (const x of [0.052, w - 0.052]) mark(x, rail + (iz * i) / 4, false);
  const r = 0.0305;
  ball(m, w * 0.33, d * 0.42, bed + r, r, 0xeae2cc);
  ball(m, w * 0.42, d * 0.6, bed + r, r, 0xd9b544);
  ball(m, w * 0.68, d * 0.36, bed + r, r, 0xa82a22);
  cue(m, [w * 0.93, d - 0.02, h + 0.019], [w * 0.55, d * 0.17, h + 0.004], 0x6a2f22);
  m.box(w * 0.2, w * 0.2 + 0.022, d - 0.075, d - 0.053, h, h + 0.02, finish('smooth', 0x3f6f9a, 0.95), { skip: ['y0'], bevel: 0.002 });
  solid(0, w, 0, d, h - 0.225, h - 0.02);
  solid(0, w, 0, rail, h - 0.02, h);
  solid(0, w, d - rail, d, h - 0.02, h);
  solid(0, rail, rail, d - rail, h - 0.02, h);
  solid(w - rail, w, rail, d - rail, h - 0.02, h);
  for (const x of [0.15, w / 2, w - 0.15]) for (const z of [0.15, d - 0.15]) solid(x - 0.06, x + 0.06, z - 0.06, z + 0.06, 0, h - 0.225);
};

/** Three enamelled shades on a brass bar over the billiard table; two rods go up to `h`. */
const billiardLamp: Maker = ({ m, w, d, h, solid }) => {
  const z = d / 2;
  const r = Math.min(d / 2, 0.18);
  const green = finish('smooth', 0x24563c, 0.2);
  const inside = finish('smooth', 0xefe9dc, 0.35);
  const bar = 0.27;
  const at = [r + 0.012, w / 2, w - r - 0.012];
  for (const x of at) {
    turned(m, [x, z, 0], [[r, 0], [r - 0.002, 0.008], [r * 0.8, 0.044], [r * 0.45, 0.099], [0.034, 0.15]], green, 18);
    turned(m, [x, z, 0], [[0.03, 0.142], [r, 0]], inside, 18);
    turned(m, [x, z, 0.146], [[0.036, 0], [0.032, 0.018], [0.014, 0.036], [0.013, bar - 0.146]], BRASS, 6);
    turned(m, [x, z, 0.04], [[0, 0], [0.029, 0.022], [0.018, 0.07]], finish('glow', 0xffd9a0), 7);
    m.lamp([x, z, 0.025], 14);
  }
  limb(m, [[at[0] - 0.05, z, bar], [at[2] + 0.05, z, bar]], () => 0.013, BRASS, 8, false);
  for (const s of [-1, 1]) turned(m, [s < 0 ? at[0] - 0.05 : at[2] + 0.05, z, bar], [[0.018, -0.006], [0.022, 0.012], [0, 0.036]], BRASS, 8, { axis: [s, 0, 0] });
  // two rods up to the ceiling, a ball where each takes hold of the bar, a rose at the top
  for (const s of [-1, 1]) {
    const x = w / 2 + s * w * 0.25;
    turned(m, [x, z, bar], [[0.021, -0.016], [0.021, 0.016]], BRASS, 6, { axis: [1, 0, 0] });
    turned(m, [x, z, bar], [[0.012, 0.012], [0.02, 0.028], [0.0075, 0.046], [0.0075, h - bar - 0.03], [0.034, h - bar - 0.012], [0.036, h - bar]], BRASS, 7);
  }
  for (const x of at) solid(x - r * 0.75, x + r * 0.75, z - r * 0.75, z + r * 0.75, 0, 0.13);
  solid(at[0] - 0.08, at[2] + 0.08, z - 0.018, z + 0.018, 0.13, bar + 0.015);
  for (const s of [-1, 1]) solid(w / 2 + s * w * 0.25 - 0.02, w / 2 + s * w * 0.25 + 0.02, z - 0.012, z + 0.012, bar + 0.015, h);
};

/** Cues on the wall, and between them the beads that keep the score. */
const cueRack: Maker = ({ m, w, d, h, solid }) => {
  const board = 0.018;
  for (const [y0, y1] of [[0, 0.07], [h * 0.68, h * 0.68 + 0.09]]) {
    m.box(0, w, 0, board, y0, y1, WALNUT, { skip: ['b0'], bevel: 0.004 });
  }
  m.box(0.01, w - 0.01, board, d - 0.004, 0.012, 0.034, WALNUT, { skip: ['b0'], bevel: 0.004 });
  for (const x of [0.07, w - 0.07]) m.box(x - 0.03, x + 0.03, 0, board - 0.004, 0.07, h * 0.68, WALNUT, { skip: ['b0', 'y0', 'y1'] });
  const z = 0.066;
  const slots = [0.06, 0.13, 0.2, w - 0.2, w - 0.13, w - 0.06];
  slots.forEach((x, i) => {
    // a brass spring holds each; one place is empty: that cue is on the table
    limb(m, [[x - 0.019, z + 0.008, h * 0.68 + 0.05], [x, z - 0.021, h * 0.68 + 0.05], [x + 0.019, z + 0.008, h * 0.68 + 0.05]], () => [0.0035, 0.008], BRASS, 4, false);
    m.box(x - 0.006, x + 0.006, board, z - 0.018, h * 0.68 + 0.044, h * 0.68 + 0.056, finish('brass', 0xc99b45), { skip: ['b0', 'b1'] });
    if (i !== 3) cue(m, [x, z, 0.034], [x, z - 0.004, h - 0.01 - (i % 2) * 0.03], [0x6a2f22, 0x2f2420, 0x7a4a26, 0, 0x2f2420, 0x6a2f22][i]);
  });
  // the score: two wires of beads in a frame
  const [x0, x1, y0, y1] = [w / 2 - 0.19, w / 2 + 0.19, h * 0.36, h * 0.6];
  panel(m, [x0, 0.012, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], [[0, -0.012], [0, 0.014], [0.004, 0.018], [0.022, 0.018], [0.026, 0.004]], WALNUT, BAIZE, true);
  for (const [k, y] of [y0 + 0.075, y0 + (y1 - y0) - 0.075].entries()) {
    m.tube([[x0 + 0.02, 0.034, y], [x1 - 0.02, 0.034, y]], 0.004, finish('brass', 0xd0a552), 4, 'fit', false);
    for (let i = 0; i < 6; i++) {
      const bx = i < (k ? 4 : 2) ? x0 + 0.045 + i * 0.024 : x1 - 0.045 - (5 - i) * 0.024;
      turned(m, [bx, 0.034, y], [[0.007, -0.01], [0.013, 0], [0.007, 0.01]], finish('smooth', k ? 0xa03428 : 0xe0d2ac, 0.25), 5, { axis: [1, 0, 0] });
    }
  }
  solid(0, w, 0, board, 0, h * 0.68 + 0.09);
  solid(0, w, 0, d, 0, 0.036);
  for (const [a, b] of [[0.04, 0.22], [w - 0.15, w - 0.04]]) solid(a, b, 0, z + 0.016, 0.036, h);
  solid(x0, x1, 0, 0.05, y0, y1);
};

/** The card table: baize let into a wooden edge, a hand left half played. */
const cardTable: Maker = ({ m, w, d, h, solid }) => {
  panel(m, [0, d, h], [w, 0, 0], [0, -d, 0], [[0.003, -0.028], [0, -0.024], [0, -0.005], [0.005, 0], [0.052, 0], [0.056, -0.004]], MAHOGANY, BAIZE);
  m.plane([0.05, 0.05, h - 0.026], [w - 0.1, 0, 0], [0, d - 0.1, 0], [0, 0, -1], PLAIN, { layer: 'fit', loose: true });
  const f = 0.045;
  const under = h - 0.026;
  m.moulding([[-0.02, -0.085], [0.003, -0.085], [0.0085, -0.081], [0.0085, -0.073], [0, -0.067], [0, 0]], [[f, f, under], [f, d - f, under], [w - f, d - f, under], [w - f, f, under]], 1, MAHOGANY, { closed: true });
  legs(m, f - 0.004, w - f + 0.004, f - 0.004, d - f + 0.004, under - 0.003, 0.046, WALNUT, 0.52);
  const [x, z] = [w / 2, d / 2];
  const y = h - 0.004;
  // four hands: two face up (it is over), the last trick in the middle
  fan(m, x + 0.01, d - 0.15, y, 0.06, [3, 5, 2, 7]);
  fan(m, x - 0.02, 0.15, y, Math.PI + 0.1, [9, 9, 9]);
  fan(m, 0.15, z + 0.04, y, Math.PI / 2 + 0.1, [9, 9, 9]);
  fan(m, w - 0.16, z - 0.05, y, -Math.PI / 2 - 0.15, [6, 0, 8]);
  cup(m, 0.235, d - 0.09, y);
  playing(m, x - 0.03, z + 0.02, y + 0.003, 0.4, 1);
  playing(m, x + 0.02, z + 0.012, y + 0.007, -0.3, 4);
  playing(m, x + 0.0, z - 0.03, y + 0.011, 1.4, 2);
  pack(m, x + 0.13, z + 0.12, y, -0.2);
  tumbler(m, 0.13, 0.14, y, ARAK, 0.62, 0.1, 0.029);
  tumbler(m, w - 0.12, d - 0.13, y, TEA, 0.7, 0.085, 0.029);
  ashtray(m, w - 0.15, 0.14, y);
  // the score so far, and a stub of pencil
  const paper = finish('smooth', 0xe6dfc8, 0.9);
  m.face([[0.1, d - 0.2, y + 0.004], [0.17, d - 0.17, y + 0.004], [0.13, d - 0.08, y + 0.004], [0.06, d - 0.11, y + 0.004]], [0, 0, 1], paper, [[0, 0], [1, 0], [1, 1], [0, 1]], 'fit');
  limb(m, [[0.15, d - 0.19, y + 0.009], [0.105, d - 0.105, y + 0.009]], () => 0.004, finish('smooth', 0xb8862e, 0.4), 5);
  solid(0, w, 0, d, h - 0.11, h);
  for (const a of [f, w - f - 0.042]) for (const b of [f, d - f - 0.042]) solid(a, a + 0.042, b, b + 0.042, 0, h - 0.11);
};

/** The takings: an iron safe, and a steel cabinet of papers beside it. */
const safe: Maker = ({ m, w, d, h, solid }) => {
  const green = finish('smooth', 0x3f5a48, 0.42);
  const deep = finish('smooth', 0x34493c, 0.42);
  const split = Math.max(0.6, w - 0.47);
  const sw = split - 0.03;
  const [y0, y1] = [0.07, h * 0.84];
  const front = d - 0.075;
  // the safe: thick-walled, round-edged, on four castors
  m.box(0, sw, 0.01, front, y0, y1, green, { bevel: 0.014, skip: ['b0', 'y0'] });
  for (const x of [0.07, sw - 0.07]) for (const z of [0.08, front - 0.07]) turned(m, [x - 0.018, z, 0.034], [[0.034, 0], [0.034, 0.036], [0, 0.036]], CAST, 9, { axis: [1, 0, 0], round: false });
  m.box(0.02, sw - 0.02, 0.04, front - 0.03, 0.05, y0, CAST, { skip: ['y1', 'b0'], loose: true });
  // the door stands 5 mm off the body all round, stepped, with a gilt line
  const o: P3 = [0.045, front, y0 + 0.045];
  const [dw, dh] = [sw - 0.09, y1 - y0 - 0.09];
  panel(m, [o[0] - 0.008, front + 0.004, o[2] - 0.008], [dw + 0.016, 0, 0], [0, 0, dh + 0.016], [[0, 0], [0.012, 0]], DARK, null);
  panel(m, o, [dw, 0, 0], [0, 0, dh], [[0, 0.003], [0, 0.026], [0.006, 0.032], [0.055, 0.032], [0.066, 0.022]], green, deep);
  const gilt = finish('brass', 0xc79a48, 0.4);
  panel(m, [o[0] + 0.024, front + 0.0355, o[2] + 0.024], [dw - 0.048, 0, 0], [0, 0, dh - 0.048], [[0, 0], [0.008, 0]], gilt, null);
  for (const y of [y0 + 0.2, y1 - 0.2]) {
    turned(m, [0.034, front + 0.014, y - 0.05], [[0.014, 0], [0.014, 0.1], [0, 0.11]], CHROME, 7);
    m.box(0.036, 0.13, front + 0.03, front + 0.04, y - 0.022, y + 0.022, green, { skip: ['b0', 'a0'], bevel: 0.003 });
  }
  // the wheel, the dial, a keyhole with its cover pushed aside, the maker's plate
  const [cx, cy, face] = [sw / 2, y0 + (y1 - y0) * 0.5, front + 0.022];
  turned(m, [cx, face, cy], [[0.034, 0], [0.03, 0.012], [0.013, 0.018], [0.013, 0.05], [0.022, 0.054], [0.02, 0.07], [0, 0.074]], BRASS, 10, { axis: [0, 1, 0] });
  const hub = face + 0.052;
  const ring = Array.from({ length: 15 }, (_, i): P3 => [cx + 0.078 * Math.sin((i * 2 * Math.PI) / 14), hub, cy + 0.078 * Math.cos((i * 2 * Math.PI) / 14)]);
  limb(m, ring, () => 0.0075, BRASS, 5, false);
  for (let i = 0; i < 5; i++) {
    const t = 0.3 + (i * 2 * Math.PI) / 5;
    limb(m, [[cx, hub, cy], [cx + 0.078 * Math.sin(t), hub, cy + 0.078 * Math.cos(t)]], () => 0.006, BRASS, 4, false);
  }
  turned(m, [cx + 0.15, face, cy + 0.15], [[0.036, 0], [0.034, 0.012], [0.017, 0.016], [0.015, 0.034], [0, 0.036]], CHROME, 10, { axis: [0, 1, 0] });
  turned(m, [cx - 0.15, face, cy + 0.15], [[0.02, 0], [0.018, 0.005], [0, 0.005]], BRASS, 9, { axis: [0, 1, 0] });
  m.box(cx - 0.1535, cx - 0.1465, face + 0.006, face + 0.009, cy + 0.138, cy + 0.156, DARK, { skip: ['b0'] });
  print(m, [cx - 0.09, face + 0.004, y1 - 0.2], [0.18, 0, 0], [0, 0, 0.064], shown('maker', 0xf0dfb4, 0.35));
  // the account book on it
  const [bx, bz] = [sw * 0.3, d * 0.28];
  m.box(bx, bx + 0.24, bz, bz + 0.17, y1 + 0.003, y1 + 0.034, finish('smooth', 0xd9cfb4, 0.9), { skip: ['y0', 'y1'] });
  print(m, [bx - 0.006, bz + 0.176, y1 + 0.036], [0.25, 0, 0], [0, -0.182, 0], shown('ledger', 0xf0ece2, 0.7));

  // the cabinet: four drawers with dark lines between, a label and a pull on each
  const grey = finish('smooth', 0x7f8a80, 0.4);
  const cab = d - 0.03;
  m.box(split, w, 0.01, cab - 0.004, 0.03, h, grey, { bevel: 0.004, skip: ['b0', 'y0'] });
  m.box(split + 0.02, w - 0.02, 0.03, cab - 0.05, 0, 0.03, DARK, { skip: ['y0', 'y1', 'b0'], loose: true });
  m.plane([split + 0.016, cab, 0.05], [w - split - 0.032, 0, 0], [0, 0, h - 0.07], [0, 1, 0], DARK, { layer: 'fit', loose: true });
  const dy = (h - 0.07) / 4;
  for (let i = 0; i < 4; i++) {
    const y = 0.05 + i * dy + 0.003;
    const pull = i === 2 ? 0.02 : 0;
    panel(m, [split + 0.02, cab + pull, y], [w - split - 0.04, 0, 0], [0, 0, dy - 0.006], [[0, 0.002 - pull], [0, 0.012], [0.004, 0.016], [0.03, 0.016], [0.034, 0.012]], grey, grey);
    const [px, py, pz] = [(split + w) / 2, y + dy * 0.56, cab + pull + 0.012];
    panel(m, [px - 0.045, pz, py + 0.045], [0.09, 0, 0], [0, 0, 0.034], [[0, 0], [0.002, 0.005], [0.006, 0.005], [0.006, 0.003]], CHROME, finish('smooth', 0xe4dcc4, 0.8));
    m.box(px - 0.06, px + 0.06, pz, pz + 0.022, py - 0.004, py + 0.018, STEEL, { skip: ['b0'], bevel: 0.006 });
  }
  turned(m, [w - 0.055, cab + 0.012, h - 0.05], [[0.009, 0], [0.009, 0.007], [0, 0.007]], CHROME, 8, { axis: [0, 1, 0] });
  solid(0, sw, 0, front + 0.03, 0, y1);
  solid(cx - 0.088, cx + 0.088, front, face + 0.075, cy - 0.088, cy + 0.088);
  solid(split, w, 0, cab + 0.012, 0, h);
};

// --- The cellar --------------------------------------------------------------------------------------------------------------------

/** Bottles laid in crossed bins against the cellar wall. */
const bottleRack: Maker = ({ m, w, d, h, solid, rnd }) => {
  const t = 0.032;
  const base = 0.07;
  const cols = Math.max(1, Math.round(w / 0.84));
  const rows = Math.max(1, Math.round((h - base) / 0.84));
  const [cw, ch] = [(w - t) / cols, (h - base - t) / rows];
  const front = d - 0.012;
  m.plane([0, 0.012, base], [w, 0, 0], [0, 0, h - base], [0, 1, 0], finish('wood', 0x3a2e24, 0.9), { layer: 'fit', loose: true });
  for (let i = 0; i <= cols; i++) m.box(i * cw, i * cw + t, 0, front, 0, h, OAK, { skip: ['b0', 'y0'], loose: true });
  for (let j = 0; j <= rows; j++) for (let i = 0; i < cols; i++) m.box(i * cw + t, (i + 1) * cw, 0.012, front - 0.004, base + j * ch, base + j * ch + t, OAK, { skip: ['b0', 'a0', 'a1'], loose: true });
  const r = 0.04;
  /** The end of a bottle: a print of its hollow foot. The ones on top of a pile show their sides as well. */
  const end = (x: number, y: number, open: boolean): void => {
    const z = front - 0.03 - rnd() * 0.012;
    const spin = rnd() * 0.7;
    const which = rnd() < 0.72 ? 'end0' : 'end1';
    const n = 7;
    const [px, py, pw, ph] = AT[which];
    const ring = Array.from({ length: n }, (_, i): P2 => [Math.cos(spin + (i * 2 * Math.PI) / n), Math.sin(spin + (i * 2 * Math.PI) / n)]);
    const tint = [0xf2f0e4, 0xd8d8cc, 0xe8e2cc][Math.floor(rnd() * 3)];
    m.face(ring.map(([c, s]): P3 => [x + c * r, z, y + s * r]), [0, 1, 0], finish('cafe', tint, 0.35), ring.map(([c, s]) => [(px + pw / 2 + c * pw * 0.48) / 512, (py + ph / 2 - s * ph * 0.48) / 512]), 'fit');
    if (!open) return;
    const side = finish('smooth', which === 'end0' ? 0x2e3a28 : 0x3d2c1c, 0.45);
    ring.forEach(([c, s], i) => {
      const [c1, s1] = ring[(i + 1) % n];
      if (s + s1 < 0.8) return;
      const at = (a: number, b: number, back: number): P3 => [x + a * r, z - back, y + b * r];
      m.face([at(c, s, 0), at(c1, s1, 0), at(c1, s1, 0.2), at(c, s, 0.2)], [c + c1, 0, s + s1], side, [[0, 0], [1, 0], [1, 1], [0, 1]], 'fit', null, [], [[c, 0, s], [c1, 0, s1], [c1, 0, s1], [c, 0, s]]);
    });
  };
  // how full each of a bin's four parts is: below, left, right, above
  const full = [[0.9, 0.45, 0.7, 0.35], [0.55, 0.8, 0.3, 0.6], [1, 0.2, 0.55, 0.3], [0.7, 0.6, 0.15, 0.8], [0.35, 0.5, 0.8, 0.2], [0.8, 0.25, 0.4, 0.55], [0.6, 0.75, 0.5, 0.15], [0.95, 0.4, 0.25, 0.45]];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const [x0, y0] = [i * cw + t, base + j * ch + t];
      const [bw, bh] = [cw - t, ch - t];
      const [cx, cy] = [x0 + bw / 2, y0 + bh / 2];
      // the crossed boards: one runs through, the other is let into it
      const b = 0.011;
      const cross = (ax: number, ay: number, ex: number, ey: number, back: number): void => {
        const l = Math.hypot(ex - ax, ey - ay);
        const [nx, ny] = [(-(ey - ay) / l) * b, ((ex - ax) / l) * b];
        const z = front - 0.008 - back;
        m.face([[ax - nx, z, ay - ny], [ex - nx, z, ey - ny], [ex + nx, z, ey + ny], [ax + nx, z, ay + ny]], [0, 1, 0], OAK, [[0, 0], [l, 0], [l, 2 * b], [0, 2 * b]], 'fit');
        for (const s of [-1, 1]) m.face([[ax + s * nx, 0.014, ay + s * ny], [ex + s * nx, 0.014, ey + s * ny], [ex + s * nx, z, ey + s * ny], [ax + s * nx, z, ay + s * ny]], [s * nx, 0, s * ny], OAK, [[0, 0.1], [l, 0.1], [l, 0.1 + d], [0, 0.1 + d]], 'fit');
      };
      cross(x0, y0, x0 + bw, y0 + bh, 0);
      cross(x0, y0 + bh, x0 + bw, y0, 0.005);
      const level = full[(i * 3 + j * 5) % full.length];
      const e = r + 0.001;
      const slope = bh / bw;
      const off = (e + b) * Math.hypot(1, slope);
      // how far under the boards a point is, in each part
      const inside = [
        (x: number, y: number): boolean => y >= y0 + e - 1e-6 && y <= y0 + Math.min(x - x0, x0 + bw - x) * slope - off + 1e-6,
        (x: number, y: number): boolean => x >= x0 + e - 1e-6 && Math.abs(y - cy) <= (cx - x) * slope - off + 1e-6,
        (x: number, y: number): boolean => x <= x0 + bw - e + 1e-6 && Math.abs(y - cy) <= (x - cx) * slope - off + 1e-6,
        (x: number, y: number): boolean => y <= y0 + bh - e && y - cy >= Math.abs(x - cx) * slope + off - 1e-6,
      ];
      inside.forEach((fits, part) => {
        const spots: P2[] = [];
        if (part === 0) {
          // on the flat: rows, each in the hollows of the one below
          for (let k = 0; k < 6; k++) for (let q = -6; q <= 6; q++) spots.push([cx + (q + (k % 2) / 2) * 2 * r, y0 + e + k * r * 1.74]);
        } else {
          // in a V, or against a slope: square to the boards
          const c = Math.atan(slope);
          const u: P2 = [Math.cos(c) * 2 * r, Math.sin(c) * 2 * r];
          const v: P2 = [-Math.cos(c) * 2 * r, Math.sin(c) * 2 * r];
          // (the first lies in the corner: above the crossing, or where the board meets the post)
          const o: P2 = part === 3 ? [cx, cy + off] : part === 1 ? [x0 + e, y0 + e * slope + off] : [x0 + bw - e, y0 + e * slope + off];
          for (let p = -8; p <= 8; p++) for (let q = -8; q <= 8; q++) spots.push([o[0] + u[0] * p + v[0] * q, o[1] + u[1] * p + v[1] * q]);
        }
        // (those of one row are level, whatever the last digit of their heights says)
        const ok = spots.filter(([x, y]) => fits(x, y)).sort((p, q) => Math.round((p[1] - q[1]) * 1e4) || p[0] - q[0]);
        const lying = ok.slice(0, Math.max(1, Math.round(ok.length * level[part] * 0.6)));
        for (const [x, y] of lying) end(x, y, !lying.some(([p, q]) => q > y + 0.01 && q < y + 2.1 * r && Math.abs(p - x) < 2.1 * r));
      });
    }
  }
  solid(0, w, 0, front, 0, h);
};

/** A colour `k` times as bright. */
const shade = (c: number, k: number): number => [16, 8, 0].reduce((s, b) => s | (Math.min(255, Math.round(((c >> b) & 255) * k)) << b), 0);

/**
 * An oak barrel of staves about `axis`, from the middle of one head (`o`):
 * `r0` at its heads, `r1` at the belly, `long` from end to end.
 */
function barrel(m: RoomMesh, o: P3, axis: P3, r0: number, r1: number, long: number, sides: number, tone: number): void {
  const wood = finish('wood', tone, 0.62);
  const bulge = (t: number): number => r1 - (r1 - r0) * ((2 * t) / long - 1) ** 2;
  // every stave is a board of its own: a shade lighter or darker, its grain begun elsewhere
  const staves = [1, 0.9, 1.07, 0.95, 1.02, 0.86, 1.05].map((k) => finish('wood', shade(tone, k), 0.62));
  const body = [0, 0.055, 0.235, 0.5, 0.765, 0.945, 1].map((k): P2 => [bulge(k * long), k * long]);
  for (let i = 0; i < sides; i++) turned(m, o, body, staves[(i * 3) % 7], 1, { axis, grain: true, from: (i * 2 * Math.PI) / sides, sweep: (2 * Math.PI) / sides, shift: i * 0.37 });
  for (const a of [0.03, 0.21, 0.74, 0.92]) turned(m, o, [[bulge(a * long) - 0.002, a * long], [bulge(a * long) + 0.004, a * long], [bulge((a + 0.05) * long) + 0.004, (a + 0.05) * long], [bulge((a + 0.05) * long) - 0.002, (a + 0.05) * long]], finish('iron', 0x4a4640, 0.6), sides, { axis });
  // the end of the staves, and the head set back in them
  turned(m, o, [[r0 - 0.02, 0.028], [r0 - 0.018, 0], [r0, 0]], wood, sides, { axis, grain: true });
}

/** A barrel's head: boards side by side, facing `out`. A little wider than the hole it shows in (`hole`), so no light gets by. */
function head(m: RoomMesh, o: P3, hole: number, out: P3, sides: number, tone: number): void {
  const r = hole + 0.006;
  const flat = Math.abs(out[2]) < 0.5;
  const v: P3 = flat ? [0, 0, 1] : [0, -1, 0];
  const ring = Array.from({ length: sides }, (_, i): P2 => [Math.cos(((i + 0.5) * 2 * Math.PI) / sides) * r, Math.sin(((i + 0.5) * 2 * Math.PI) / sides) * r]);
  const pt = ([s, t]: P2, q = 0): P3 => add(add(add(o, [1, 0, 0], s), v, t), out, q);
  m.face(ring.map((p) => pt(p)), out, finish('wood', tone, 0.6), ring.map(([s, t]) => [t, s]), 'fit', m.chart(2 * r, 2 * r), ring.map(([s, t]) => [s + r, t + r]));
  // the joints between its boards
  for (const k of [-0.62, -0.3, 0.03, 0.36, 0.67]) {
    const s = k * r;
    const e = Math.sqrt(1 - k * k) * r * 0.97;
    m.face([pt([s - 0.002, -e], 0.004), pt([s + 0.002, -e], 0.004), pt([s + 0.002, e], 0.004), pt([s - 0.002, e], 0.004)], out, finish('wood', 0x2e2118, 0.9), [[0, 0], [0, 0.004], [e, 0.004], [e, 0]], 'fit');
  }
}

/** Chalk strokes on something flat facing the front: [from x, y, to x, y] from `o`. */
function chalk(m: RoomMesh, o: P3, strokes: readonly (readonly [number, number, number, number])[]): void {
  for (const [x0, y0, x1, y1] of strokes) {
    const l = Math.hypot(x1 - x0, y1 - y0);
    const [nx, ny] = [(-(y1 - y0) / l) * 0.0045, ((x1 - x0) / l) * 0.0045];
    m.face([[o[0] + x0 - nx, o[1], o[2] + y0 - ny], [o[0] + x1 - nx, o[1], o[2] + y1 - ny], [o[0] + x1 + nx, o[1], o[2] + y1 + ny], [o[0] + x0 + nx, o[1], o[2] + y0 + ny]], [0, 1, 0], finish('smooth', 0xcfc9b8, 1), [[0, 0], [1, 0], [1, 1], [0, 1]], 'fit');
  }
}

/** Numbers as they are written here, 10 cm high. */
const FIGURES: Record<1 | 6 | 7 | 8, [number, number, number, number][]> = {
  1: [[0.004, 0.1, 0, 0]],
  6: [[-0.03, 0.098, 0.022, 0.092], [0.02, 0.094, 0.026, 0]],
  7: [[-0.026, 0.1, 0, 0], [0, 0, 0.026, 0.1]],
  8: [[-0.026, 0, 0, 0.1], [0, 0.1, 0.026, 0]],
};

/** Three barrels lying on their cradle, taps to the front. */
const barrels: Maker = ({ m, w, d, h, solid }) => {
  const n = Math.max(1, Math.round(w / 0.73));
  const step = w / n;
  const r1 = Math.min(step / 2 - 0.006, 0.36, (h - 0.12) / 2);
  const r0 = r1 * 0.86;
  const y = h - r1 - 0.002;
  const long = d - 0.1;
  const face = d - 0.075;
  const timber = finish('wood', 0x6e5136, 0.8);
  // the cradle: two beams across on feet, blocks cut to hold each barrel
  const bed = y - r1 * 0.985;
  for (const z of [0.12, face - 0.15]) {
    m.box(0, w, z - 0.04, z + 0.04, bed - 0.075, bed - 0.002, timber, { bevel: 0.004 });
    for (const x of [0.12, w / 2, w - 0.12]) m.box(x - 0.045, x + 0.045, z - 0.036, z + 0.036, 0, bed - 0.075, timber, { skip: ['y0', 'y1'] });
    for (let i = 0; i < n; i++) {
      const c = (i + 0.5) * step;
      for (const s of [-1, 1]) {
        const [a, b] = [c + s * r1 * 0.38, c + s * r1 * 0.7];
        const [ya, yb] = [y - Math.sqrt(r1 * r1 * 0.97 - (a - c) ** 2), y - Math.sqrt(r1 * r1 * 0.97 - (b - c) ** 2)];
        m.plate([0, z - 0.03, 0], [0, 0, 1], [1, 0, 0], [[bed - 0.002, a], [bed - 0.002, b], [yb, b], [ya, a]], 0.06, timber, { back: false });
      }
    }
  }
  const marks: (1 | 6 | 7 | 8)[][] = [[6, 1], [7, 8], [8, 1]];
  for (let i = 0; i < n; i++) {
    const c = (i + 0.5) * step;
    const tone = [0xa27a4c, 0x94693f, 0xa67f54][i % 3];
    barrel(m, [c, face, y], [0, -1, 0], r0, r1, long, 28, tone);
    head(m, [c, face - 0.026, y], r0 - 0.018, [0, 1, 0], 28, tone);
    const flat = face - 0.022;
    // the tap, low on the head, a drip dark under it
    const ty = y - r0 * 0.6;
    limb(m, [[c, flat - 0.004, ty], [c, flat + 0.03, ty], [c, flat + 0.082, ty - 0.004]], (k) => [0.024, 0.015, 0.013][k], PLAIN, 7);
    limb(m, [[c, flat + 0.066, ty - 0.002], [c, flat + 0.07, ty - 0.045]], (k) => [0.011, 0.009][k], BRASS, 6);
    limb(m, [[c, flat + 0.055, ty + 0.01], [c, flat + 0.055, ty + 0.05]], (k) => [0.008, [0.022, 0.007]][k] as number | P2, BRASS, 6);
    // its number and how often it has been drawn from, in chalk
    const o: P3 = [c, flat + 0.004, y + r0 * 0.16];
    marks[i % 3].forEach((q, k, l) => chalk(m, [o[0] + (k - (l.length - 1) / 2) * 0.09, o[1], o[2]], FIGURES[q]));
    const tally = 3 + ((i * 2) % 3);
    const strokes = Array.from({ length: Math.min(4, tally) }, (_, k): [number, number, number, number] => [-0.05 + k * 0.024, -0.065, -0.047 + k * 0.024, -0.02]);
    if (tally > 4) strokes.push([-0.064, -0.058, 0.04, -0.026]);
    chalk(m, o, strokes);
    // the bung on top
    turned(m, [c, face - long / 2, y + r1 - 0.004], [[0.03, 0], [0.026, 0.02], [0, 0.02]], PLAIN, 8);
    for (const [e, f] of [[0.72, 0.97], [0.97, 0.72]]) solid(c - r1 * e, c + r1 * e, face - long, face, y - r1 * f, y + r1 * f);
  }
  solid(0, w, 0.07, face - 0.1, 0, bed);
};

/** A barrel on end, a table for tasting: two glasses, a candle in a bottle. */
const tastingBarrel: Maker = ({ m, w, d, h, solid }) => {
  const [x, z] = [w / 2, d / 2];
  const r1 = Math.min(w, d) / 2 - 0.006;
  const r0 = r1 * 0.85;
  barrel(m, [x, z, 0], [0, 0, 1], r0, r1, h, 28, 0x9c7347);
  turned(m, [x, z, h], [[r0, 0], [r0 - 0.018, 0], [r0 - 0.022, -0.022]], finish('wood', 0x9c7347, 0.62), 28, { grain: true });
  head(m, [x, z, h - 0.02], r0 - 0.018, [0, 0, 1], 28, 0x9c7347);
  const y = h - 0.016;
  /** A small wine glass, `level` full. */
  const goblet = (gx: number, gz: number, wine: number): void => {
    turned(m, [gx, gz, y], [[0.03, 0.001], [0.006, 0.01], [0.0055, 0.056], [0.016, 0.064]], CLEAR, 12);
    turned(m, [gx, gz, y], [[0.016, 0.064], [0.028, 0.078], [0.034, 0.093]], glass(wine), 12);
    // (over the wine only its rim and the light on it)
    turned(m, [gx, gz, y], [[0.0317, 0.131], [0.031, 0.135], [0.0295, 0.131]], CLEAR, 12);
    glassWall(m, gx, gz, y, [0.034, 0.093], [0.0315, 0.132], 12);
    gleams(m, gx, gz, (t) => [0.034 - (t - 0.092) * 0.07, y + t], 0.093, 0.132, 2);
    disc(m, [gx, gz, y + 0.093], 0.034, 12, finish('smooth', 0x5a1420, 0.12));
  };
  goblet(x - 0.11, z + 0.07, 0xb03a48);
  goblet(x + 0.09, z + 0.11, 0xb03a48);
  // an old bottle with a candle in its neck, wax run down over its shoulder
  const [cx, cz] = [x + 0.02, z - 0.07];
  const s = SHAPES.brandy;
  turned(m, [cx, cz, y], s.to.map(([r, k]): P2 => [r * s.r, k * 0.21]), glass(0x4f6b42), 9);
  const wax = finish('smooth', 0xe4d8b8, 0.5);
  turned(m, [cx, cz, y], [[0.03, 0.135], [0.02, 0.158], [0.019, 0.182], [0.013, 0.192], [0.0115, 0.27], [0, 0.268]], wax, 8);
  for (const [t, low] of [[0.4, 0.075], [2.3, 0.1], [4.2, 0.055]]) limb(m, [[cx + Math.sin(t) * 0.024, cz + Math.cos(t) * 0.024, y + 0.152], [cx + Math.sin(t) * 0.044, cz + Math.cos(t) * 0.044, y + 0.118], [cx + Math.sin(t) * 0.046, cz + Math.cos(t) * 0.046, y + low]], (i) => [0.006, 0.006, 0.007][i], wax, 5);
  turned(m, [cx, cz, y + 0.268], [[0, 0], [0.0065, 0.012], [0.004, 0.026], [0, 0.042]], finish('glow', 0xffb45a), 6);
  // a cork beside it
  limb(m, [[x - 0.05, z + 0.15, y + 0.011], [x - 0.012, z + 0.165, y + 0.011]], () => 0.011, finish('smooth', 0xb98f60, 0.9), 7);
  solid(x - r1 * 0.72, x + r1 * 0.72, z - r1 * 0.95, z + r1 * 0.95, 0, h);
  solid(x - r1 * 0.95, x + r1 * 0.95, z - r1 * 0.72, z + r1 * 0.72, 0, h);
  solid(cx - 0.045, cx + 0.045, cz - 0.045, cz + 0.045, h, h + 0.24);
};

// --- On the walls, by the door ----------------------------------------------------------------------------------------------------

/** What there is and what it costs, chalked on a board. */
const menuBoard: Maker = ({ m, w, d, h }) => {
  panel(m, [0, 0, 0], [w, 0, 0], [0, 0, h], [[0, 0], [0, d - 0.01], [0.006, d - 0.002], [0.034, d - 0.002], [0.04, d - 0.008], [0.046, d - 0.022]], WALNUT, shown('menu', 0xf6f2ea, 0.85));
  // a ledge for the chalk, a stick of it, the rag
  m.box(w * 0.32, w * 0.68, d - 0.004, d + 0.018, 0.012, 0.026, WALNUT, { skip: ['b0'], bevel: 0.003 });
  limb(m, [[w * 0.42, d + 0.007, 0.031], [w * 0.42 + 0.05, d + 0.008, 0.031]], () => 0.005, CHINA, 5);
};

/** A round clock in a turned case. */
const cafeClock: Maker = ({ m, w, d, h }) => {
  const [x, y] = [w / 2, h / 2];
  const r = Math.min(w, h) / 2;
  const out: P3 = [0, 1, 0];
  turned(m, [x, 0, y], [[r - 0.012, 0], [r, 0.012], [r - 0.004, d * 0.5], [r - 0.022, d * 0.82], [r - 0.044, d * 0.86]], WALNUT, 24, { axis: out });
  turned(m, [x, 0, y], [[r - 0.044, d * 0.86], [r - 0.048, d - 0.001], [r - 0.058, d - 0.002], [r - 0.066, d * 0.62]], BRASS, 24, { axis: out });
  disc(m, [x, d * 0.62, y], r - 0.064, 24, CHINA, out, shown('clock', 0xf4efe2, 0.4));
  // ten past ten, as clocks stand in pictures; both hands taper past the middle
  const hand = (turn: number, long: number, wide: number, z: number): void => {
    const [s, c] = [Math.sin(turn), Math.cos(turn)];
    const at = (a: number, b: number): P3 => [x + s * a + c * b, z, y + c * a - s * b];
    m.face([at(-long * 0.2, -wide), at(long * 0.72, -wide * 0.8), at(long, 0), at(long * 0.72, wide * 0.8), at(-long * 0.2, wide)], out, BLACK, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], 'fit');
  };
  const f = r - 0.064;
  hand(-1.0, f * 0.52, 0.0075, d * 0.62 + 0.005);
  hand(1.08, f * 0.8, 0.0055, d * 0.62 + 0.01);
  turned(m, [x, d * 0.62, y], [[0.011, 0], [0.009, 0.014], [0, 0.016]], BRASS, 8, { axis: out });
};

/** Framed pictures: 0 the village, 1 the old street, 2 the coffee poster, 3 the rocks in the sea, 4 cedars in snow. */
const coffeePictures: Maker = ({ m, w, d, h, kind, solid }) => {
  const k = kind % 5;
  const frame: Skin = [WALNUT, finish('smooth', 0x24211f, 0.35), WALNUT, { ...BRASS, colour: 0xd8b066, roughness: 0.4 }, OAK][k];
  const page = shown(`pic${k}` as 'pic0', 0xf4f0e6, 0.3);
  const edge = Math.min(w, h) * 0.075;
  // (the old photograph and the cedars have a paper mount round them)
  const mount = k === 1 || k === 4 ? Math.min(w, h) * 0.1 : 0;
  const steps: P2[] = [[0, 0], [0, d - 0.006], [edge * 0.25, d], [edge * 0.75, d - 0.003], [edge, d - 0.014]];
  if (!mount) panel(m, [0, 0, 0], [w, 0, 0], [0, 0, h], steps, frame, page);
  else {
    panel(m, [0, 0, 0], [w, 0, 0], [0, 0, h], steps, frame, null);
    panel(m, [0, 0, 0], [w, 0, 0], [0, 0, h], [[edge, d - 0.014], [edge + mount, d - 0.014], [edge + mount + 0.002, d - 0.017]], finish('smooth', 0xe4dcc8, 0.9), page);
  }
  solid(0, 0, 0, 0, 0, 0);
};

/** A bentwood hat stand, a tarboosh left on it, a stick in its ring. */
const hatStand: Maker = ({ m, w, d, h, solid }) => {
  const [x, z] = [w / 2, d / 2];
  const wood = finish('wood', 0x5a3524, 0.28);
  const reach = Math.min(w, d) / 2 - 0.012;
  turned(m, [x, z, 0.3], [[0, -0.03], [0.022, -0.012], [0.018, 0.0], [0.024, 0.02], [0.021, h - 0.56], [0.013, h - 0.38], [0.025, h - 0.34], [0, h - 0.305]], wood, 8, { grain: true });
  for (let i = 0; i < 4; i++) {
    const t = Math.PI / 4 + (i * Math.PI) / 2;
    const on = (r: number, y: number): P3 => [x + Math.sin(t) * r, z + Math.cos(t) * r, y];
    // foot: bowed out from the post to the floor; hook: down, out, and up to a knob
    limb(m, curve([on(0.02, 0.5), on(0.07, 0.45), on(0.125, 0.28), on(0.155, 0.11), on(reach, 0.012)], 6), () => 0.0145, wood, 4, false);
    limb(m, curve([on(0.02, h - 0.3), on(0.045, h - 0.39), on(0.1, h - 0.43), on(0.148, h - 0.36), on(0.163, h - 0.24), on(0.198, h - 0.155)], 8), (k) => (k === 8 ? 0.012 : k === 7 ? 0.0165 : 0.013), wood, 4);
  }
  // the ring that keeps sticks up
  const ring = Array.from({ length: 15 }, (_, i): P3 => [x + 0.155 * Math.sin((i * Math.PI) / 7), z + 0.155 * Math.cos((i * Math.PI) / 7), 0.52]);
  limb(m, ring, () => 0.0105, wood, 4, false);
  for (let i = 0; i < 4; i++) {
    const [c, e] = [Math.sin(Math.PI / 4 + (i * Math.PI) / 2), Math.cos(Math.PI / 4 + (i * Math.PI) / 2)];
    limb(m, [[x + c * 0.02, z + e * 0.02, 0.52], [x + 0.155 * c, z + 0.155 * e, 0.52]], () => 0.007, wood, 4, false);
  }
  // the tarboosh over the front hook, its tassel
  const [hx, hz, hy] = [x + 0.13, z + 0.13, h - 0.21];
  turned(m, [hx, hz, hy], [[0.082, 0], [0.066, 0.118], [0.06, 0.124], [0, 0.126]], finish('cloth', 0x8f2520, 0.9), 12);
  limb(m, [[hx, hz, hy + 0.128], [hx + 0.045, hz + 0.045, hy + 0.128], [hx + 0.056, hz + 0.056, hy + 0.09], [hx + 0.06, hz + 0.06, hy + 0.03]], (i) => [0.004, 0.004, 0.006, 0.009][i], BLACK, 5);
  // a walking stick
  const stick: P3[] = [[x - 0.1, z + 0.085, 0.01], [x - 0.115, z + 0.08, 0.83], ...curve([[x - 0.1155, z + 0.0815, 0.86], [x - 0.112, z + 0.09, 0.905], [x - 0.094, z + 0.115, 0.932], [x - 0.074, z + 0.142, 0.912], [x - 0.068, z + 0.15, 0.87]], 5)];
  limb(m, stick, () => 0.0095, finish('wood', 0xa87a48, 0.35), 5);
  solid(x - 0.028, x + 0.028, z - 0.028, z + 0.028, 0, h);
  solid(x - 0.15, x + 0.15, z - 0.15, z + 0.15, 0.49, 0.53);
  solid(x - 0.14, x + 0.14, z - 0.14, z + 0.14, h - 0.42, h - 0.16);
  solid(hx - 0.07, hx + 0.07, hz - 0.07, hz + 0.07, hy, hy + 0.125);
  solid(x - reach * 0.6, x + reach * 0.6, z - reach * 0.6, z + reach * 0.6, 0, 0.07);
};

export const PIECES: Record<string, Maker> = Object.fromEntries(
  Object.entries({ bar, backBar, bottleShelves, espressoMachine, pastryCase, marbleTable, backgammonTable, waterPipe, billiardTable, billiardLamp, cueRack, cardTable, safe, bottleRack, barrels, tastingBarrel, menuBoard, cafeClock, coffeePictures, hatStand }).map(([name, make]) => [name, shining(make)]),
);
