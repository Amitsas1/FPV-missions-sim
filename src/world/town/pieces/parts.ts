import { type Finish, type Layer, type P2, type P3, PAGES, type RoomMesh, finish } from '../rooms';

/** Shapes many pieces of furniture share (see piece.ts for the coordinates: [x, z, y]). */

/** A printed page (rooms.ts) and the part of it to show: from the left, from the top, to the right, to the bottom, 0 to 1. */
export interface Print {
  page: (typeof PAGES)[number];
  at: readonly [number, number, number, number];
  colour?: number;
  roughness?: number;
}

/**
 * A flat print: `corner` is its bottom left as you look at it, `right` and
 * `up` its whole edges. Lay it at least 3 mm in front of what is behind it.
 */
export function print(m: RoomMesh, corner: P3, right: P3, up: P3, p: Print, layer: Layer = 'fit'): void {
  const at = (s: number, t: number): P3 => [corner[0] + right[0] * s + up[0] * t, corner[1] + right[1] * s + up[1] * t, corner[2] + right[2] * s + up[2] * t];
  const [u0, v0, u1, v1] = p.at;
  // (towards you: `right` cross `up`, in x right, z to the front, y up)
  const o = [right[2] * up[1] - right[1] * up[2], right[0] * up[2] - right[2] * up[0], right[1] * up[0] - right[0] * up[1]];
  const long = Math.hypot(...o) || 1;
  const out = o.map((v) => v / long) as unknown as P3;
  m.face([at(0, 0), at(1, 0), at(1, 1), at(0, 1)], out, finish(p.page, p.colour ?? 0xffffff, p.roughness), [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], layer);
}

/** A band of a print round something upright and round (a label on a tin, a bottle, a jar): from angle `from` (0 = to the front, radians) over `sweep`. */
export function wrap(m: RoomMesh, x: number, z: number, r: number, y0: number, y1: number, p: Print, from = -Math.PI / 2, sweep = Math.PI, sides = 8): void {
  const [u0, v0, u1, v1] = p.at;
  const f = finish(p.page, p.colour ?? 0xffffff, p.roughness);
  for (let i = 0; i < sides; i++) {
    const [s, t] = [i / sides, (i + 1) / sides];
    const dir = (k: number): P3 => [Math.sin(from + sweep * k), Math.cos(from + sweep * k), 0];
    const [d0, d1] = [dir(s), dir(t)];
    const at = (d: P3, y: number): P3 => [x + d[0] * r, z + d[1] * r, y];
    const u = (k: number): number => u0 + (u1 - u0) * k;
    m.face([at(d0, y0), at(d1, y0), at(d1, y1), at(d0, y1)], dir((s + t) / 2), f, [[u(s), v1], [u(t), v1], [u(t), v0], [u(s), v0]], 'fit', null, [], [d0, d1, d1, d0]);
  }
}

/**
 * Something stuffed (a cushion, a mattress, a sack lying down): a box with
 * all its edges rounded off. `round` 0.2 is a crisp mattress, 1 a ball.
 * `page`: a print stretched over it from above.
 */
export function stuffed(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, f: Finish, round: P2 = [0.35, 0.8], detail: P2 = [16, 8], page?: Print, layer: Layer = 'fit'): void {
  const [cx, cz, cy] = [(x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2];
  const [rx, rz, ry] = [(x1 - x0) / 2, (z1 - z0) / 2, (y1 - y0) / 2];
  const pow = (v: number, e: number): number => Math.sign(v) * Math.abs(v) ** e;
  const [n, k] = detail;
  // (flat sides need corners where the curve bends, so the angles crowd there)
  const lon = (i: number): number => (2 * Math.PI * i) / n;
  const at = (i: number, j: number): { p: P3; n: P3 } => {
    const u = lon(i);
    const v = -Math.PI / 2 + (Math.PI * j) / k;
    const [cu, su, cv, sv] = [pow(Math.cos(u), round[0]), pow(Math.sin(u), round[0]), pow(Math.cos(v), round[1]), pow(Math.sin(v), round[1])];
    const [nu, mu, nv, mv] = [pow(Math.cos(u), 2 - round[0]), pow(Math.sin(u), 2 - round[0]), pow(Math.cos(v), 2 - round[1]), pow(Math.sin(v), 2 - round[1])];
    const q = [(nu * nv) / rx, (mu * nv) / rz, mv / ry];
    const l = Math.hypot(q[0], q[1], q[2]) || 1;
    return { p: [cx + rx * cu * cv, cz + rz * su * cv, cy + ry * sv], n: [q[0] / l, q[1] / l, q[2] / l] };
  };
  const look = page ? finish(page.page, page.colour ?? 0xffffff, page.roughness) : f;
  const uv = (p: P3): [number, number] => {
    if (!page) return [p[0] - cx + (p[2] - cy), p[1] - cz + (p[2] - cy)];
    const [u0, v0, u1, v1] = page.at;
    return [u0 + ((u1 - u0) * (p[0] - x0)) / (x1 - x0), v0 + ((v1 - v0) * (p[1] - z0)) / (z1 - z0)];
  };
  for (let j = 0; j < k; j++) {
    for (let i = 0; i < n; i++) {
      const c = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const list = j === 0 ? [c[0], c[2], c[3]] : j === k - 1 ? [c[0], c[1], c[2]] : c;
      const mid: P3 = [0, 1, 2].map((q) => list.reduce((s, e) => s + e.n[q], 0)) as unknown as P3;
      m.face(list.map((e) => e.p), mid, look, list.map((e) => uv(e.p)), layer, null, [], list.map((e) => e.n));
    }
  }
}

/** Four square legs under a top, each `s` thick, `inset` from the corners of `w` by `d`; tapering to `foot` of their width if given. */
export function legs(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, h: number, s: number, f: Finish, foot = 1): void {
  for (const [x, ex] of [[x0, 1], [x1, -1]] as const) {
    for (const [z, ez] of [[z0, 1], [z1, -1]] as const) {
      // (the outside faces stay upright, the inside ones taper)
      const top: P2[] = [[0, 0], [s, 0], [s, s], [0, s]];
      const at = (c: P2, y: number, k: number): P3 => [x + ex * c[0] * k, z + ez * c[1] * k, y];
      top.forEach((c, i) => {
        const e = top[(i + 1) % 4];
        const out: P3 = [ex * (e[1] - c[1]), -ez * (e[0] - c[0]), 0];
        m.face([at(c, 0, foot), at(e, 0, foot), at(e, h, 1), at(c, h, 1)], out, f, [[0, 0], [0, s], [h, s], [h, 0]], 'fit');
      });
    }
  }
}
