import { type Built, addPoly } from './built';
import { type Face, HOUSE_COLOURS as C, wallBox } from './houses';
import type { ShellOpening } from './houseRooms';

/**
 * The mason's work on the outside of the houses with rooms: the stone round
 * doors and windows, sills, doorsteps, corner stones, and the mouldings that
 * run along a wall. Everything stands a few centimetres proud and has all its
 * edges, so it holds up when you fly past it at arm's length.
 */

/** An opening as it looks on its outside face: along the wall seen from outside, and up to its highest point. */
export interface FaceHole {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
  kind: ShellOpening['kind'];
  /** Its top is a half circle. */
  round: boolean;
  /** How far folded shutters reach either side. */
  shutter: number;
}

/** The stone round an opening: how wide, and how far it stands out (round-topped ones have a slimmer, deeper ring). */
export const TRIM = { wide: 0.11, deep: 0.03, ring: 0.09, ringDeep: 0.07 };

/** Stones from one quarry are never all one colour. */
const STONES = [C.dressed, ...C.quarry];
const pick = (rand: () => number): number => STONES[Math.floor(rand() * STONES.length)];

type Point = readonly [s: number, y: number];

/** The direction (along the wall, up, out from it) in the building's own x, y, z. */
function towards(f: Face, s: number, y: number, d: number): number[] {
  const [o, p] = [f.at(0, 0, 0), f.at(s, y, d)];
  return p.map((v, i) => v - o[i]);
}

/** One stone on a wall: a flat face `d` out (corners in order round the edge), and the sides listed in `sides` (side i runs from corner i). */
export function stone(out: Built, f: Face, corners: readonly Point[], d: number, colour: number, sides: readonly number[]): void {
  addPoly(out, corners.map(([s, y]) => f.at(s, y, d)), f.out, colour);
  const mid = [0, 1].map((k) => corners.reduce((sum, c) => sum + c[k], 0) / corners.length);
  for (const i of sides) {
    const [p, q] = [corners[i], corners[(i + 1) % corners.length]];
    // (away from the stone's middle)
    const n: Point = [q[1] - p[1], p[0] - q[0]];
    const way = n[0] * (p[0] - mid[0]) + n[1] * (p[1] - mid[1]) < 0 ? -1 : 1;
    addPoly(out, [f.at(...p, 0), f.at(...q, 0), f.at(...q, d), f.at(...p, d)], towards(f, n[0] * way, n[1] * way, 0), colour, true);
  }
}

/**
 * A moulding along a wall from `a` to `b`: `profile` is [out from the wall, up],
 * from the bottom up. An end that turns a corner of the house (`turn`) runs on to meet
 * the next wall's; the others are closed.
 */
export function moulding(out: Built, f: Face, a: number, b: number, profile: readonly Point[], colour: number, turn: readonly [boolean, boolean]): void {
  const start = (d: number): number => (turn[0] ? a - d : a);
  const end = (d: number): number => (turn[1] ? b + d : b);
  for (let i = 0; i + 1 < profile.length; i++) {
    const [[d0, y0], [d1, y1]] = [profile[i], profile[i + 1]];
    addPoly(out, [f.at(start(d0), y0, d0), f.at(end(d0), y0, d0), f.at(end(d1), y1, d1), f.at(start(d1), y1, d1)], towards(f, 0, d0 - d1, y1 - y0), colour);
  }
  const mid: Point = [0, (profile[0][1] + profile[profile.length - 1][1]) / 2];
  for (const [s, closed, way] of [[a, !turn[0], -1], [b, !turn[1], 1]] as const) {
    if (closed) for (let i = 0; i + 1 < profile.length; i++) addPoly(out, [mid, profile[i], profile[i + 1]].map(([d, y]) => f.at(s, y, d)), towards(f, way, 0, 0), colour, true);
  }
}

/** The stone round one opening, standing on its sill or its doorstep. `near`: how close the next round-topped opening is. */
export function surround(out: Built, f: Face, h: FaceHole, near: number, rand: () => number): void {
  // (two rings side by side share what is between them)
  const [wide, deep] = h.round ? [Math.min(TRIM.ring, near / 2), TRIM.ringDeep] : [TRIM.wide, TRIM.deep];
  const r = (h.s1 - h.s0) / 2;
  const spring = h.round ? h.y1 - r : h.y1;
  const rows = Math.max(2, Math.round((spring - h.y0) / 0.5));
  for (const [s0, s1] of [[h.s0 - wide, h.s0], [h.s1, h.s1 + wide]]) {
    for (let i = 0; i < rows; i++) {
      const [y0, y1] = [0, 1].map((k) => h.y0 + ((spring - h.y0) * (i + k)) / rows);
      stone(out, f, [[s0, y0], [s1, y0], [s1, y1], [s0, y1]], deep, pick(rand), [1, 3]);
    }
  }
  if (h.round) {
    // wedges round the arch, the one in the middle a little prouder
    const n = 13;
    const mid = (h.s0 + h.s1) / 2;
    const at = (rad: number, i: number): Point => [mid + rad * Math.cos((Math.PI * i) / n), spring + rad * Math.sin((Math.PI * i) / n)];
    for (let i = 0; i < n; i++) {
      const key = i === (n - 1) / 2;
      const far = r + wide + (key ? 0.03 : 0);
      stone(out, f, [at(r, i), at(far, i), at(far, i + 1), at(r, i + 1)], deep + (key ? 0.02 : 0), pick(rand), key ? [0, 1, 2, 3] : [1, 3]);
    }
  } else {
    // a flat arch of a few stones across the top
    const [s0, s1] = [h.s0 - wide, h.s1 + wide];
    const n = Math.round((s1 - s0) / 0.45) | 1;
    for (let i = 0; i < n; i++) {
      const [p, q] = [s0 + ((s1 - s0) * i) / n, s0 + ((s1 - s0) * (i + 1)) / n];
      stone(out, f, [[p, h.y1], [q, h.y1], [q, h.y1 + wide], [p, h.y1 + wide]], deep, pick(rand), [0, 2, ...(i ? [] : [3]), ...(i < n - 1 ? [] : [1])]);
    }
  }
  if (h.kind === 'door' && h.y0 === 0) doorstep(out, f, h);
  else if (h.kind !== 'balcony' && h.kind !== 'door') {
    // the sill throws the rain clear of the wall (two that nearly meet are one long stone)
    const reach = h.round && near < 0.4 ? near / 2 : wide + 0.04;
    const far = h.round ? 0.15 : 0.1;
    out.parts.push({ b: wallBox(f, h.s0 - reach, h.s1 + reach, h.y0 - 0.085, h.y0, 0, far), colour: C.dressed, solid: true, drawn: true });
  }
}

/** A worn slab in front of a door, a finger higher than the ground. It runs in under the leaves, over the edge of the soil. */
function doorstep(out: Built, f: Face, h: FaceHole): void {
  moulding(out, f, h.s0 - 0.16, h.s1 + 0.16, [[0.36, -0.4], [0.36, 0.004], [0.344, 0.02], [-0.16, 0.02]], C.dressed, [false, false]);
}

/** A slim column between two round-topped windows, with a foot and a small capital: the front half of it, as it stands against the wall. */
export function colonnette(out: Built, f: Face, s: number, y0: number, y1: number): void {
  const profile: readonly (readonly [r: number, y: number])[] = [
    [0.075, y0], [0.075, y0 + 0.05], [0.052, y0 + 0.08], [0.052, y0 + 0.095], [0.045, y0 + 0.11],
    [0.041, y1 - 0.16], [0.052, y1 - 0.15], [0.045, y1 - 0.13], [0.078, y1 - 0.05], [0.078, y1],
  ];
  out.parts.push({ b: wallBox(f, s - 0.06, s + 0.06, y0, y1, 0, TRIM.ringDeep + 0.06), colour: C.dressed, solid: true, drawn: false });
  const n = 6;
  const spin = (i: number): Point => [Math.cos((Math.PI * i) / n), Math.sin((Math.PI * i) / n)];
  const at = (i: number, [r, y]: readonly [number, number]): number[] => f.at(s + spin(i)[0] * r, y, TRIM.ringDeep + spin(i)[1] * r);
  for (let k = 0; k + 1 < profile.length; k++) {
    const [p, q] = [profile[k], profile[k + 1]];
    const n1 = (i: number): number[] => {
      const v = towards(f, spin(i)[0] * (q[1] - p[1]), p[0] - q[0], spin(i)[1] * (q[1] - p[1]));
      const l = Math.hypot(...v);
      return v.map((x) => x / l);
    };
    for (let i = 0; i < n; i++) {
      const uv = (j: number, y: number): [number, number] => [j * 0.02, y];
      addPoly(out, [at(i, p), at(i + 1, p), at(i + 1, q), at(i, q)], n1(i + 0.5), C.dressed, true, { normals: [n1(i), n1(i + 1), n1(i + 1), n1(i)], uvs: [uv(i, p[1]), uv(i + 1, p[1]), uv(i + 1, q[1]), uv(i, q[1])] });
    }
  }
}

/** Corner stones up one wall's two ends, a long one and a short one by turns, from `y0` to `y1`; `free`: whether one can be there. */
export function quoins(out: Built, f: Face, y0: number, y1: number, free: (s0: number, s1: number, y0: number, y1: number) => boolean, rand: () => number): void {
  const n = Math.round((y1 - y0) / 0.41);
  const tall = (y1 - y0) / n;
  const [deep, joint] = [0.026, 0.008];
  for (let i = 0; i < n; i++) {
    const [lo, hi] = [y0 + i * tall + joint, y0 + (i + 1) * tall - joint];
    // (a stone that is long on one wall is short round the corner)
    const long = (i + (f.side === 'n' || f.side === 's' ? 0 : 1)) % 2 === 0 ? 0.56 : 0.34;
    for (const [a, b, inner] of [[-deep, long, 1], [f.len - long, f.len + deep, 3]] as const) {
      if (free(a, b, lo, hi)) stone(out, f, [[a, lo], [b, lo], [b, hi], [a, hi]], deep, pick(rand), [0, inner, 2]);
    }
  }
}
