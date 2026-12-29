import type { Built } from '../built';
import type { P2, RoomMesh } from '../rooms';
import { RoomMesh as Mesh } from '../rooms';

/**
 * A piece of furniture (or anything else that stands in a room), drawn in
 * code. It draws itself in its own coordinates, whatever way it is turned:
 *
 *   [x, z, y]: x from its left end to its right (as you stand in front of it),
 *              z from its back (0) to its front, y up from the floor.
 *
 * It fills the box `w` by `d` by `h` it is given, and nothing of it sticks
 * out by more than a couple of centimetres.
 */
export interface Piece {
  /** Draw with this: every P3 is [x, z, y] (see rooms.ts). */
  m: RoomMesh;
  /** Size of its box, metres: across, front to back, up. */
  w: number;
  d: number;
  h: number;
  /**
   * What you hit: [x0, x1, z0, z1, y0, y1]. A piece that calls this never is solid
   * as its whole box; one that does says all of it (leave out room under a table you could fly through).
   */
  solid(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void;
  /** A different number each time (0 to 1), the same on every run: for things standing a little askew. */
  rnd(): number;
  /** Two of a kind that should not look alike: 0, 1, 2... */
  kind: number;
}

export type Maker = (p: Piece) => void;

/** Where a piece stands in its building: its box (a, b, y) and the way its front faces along a and b. */
export interface Spot {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  y: number;
  h: number;
  front: P2;
}

/** Draws a piece into a building's rooms and makes it solid. `turn` (radians) sets it a little askew: only what is drawn. */
export function stand(mesh: RoomMesh, out: Built, make: Maker, s: Spot, opt: { kind?: number; turn?: number; name?: string } = {}): void {
  const [fa, fb] = s.front;
  // its own x: to the right of someone facing it, so against the way it faces turned a quarter
  const [w, d] = Math.abs(fb) > 0.5 ? [s.a1 - s.a0, s.b1 - s.b0] : [s.b1 - s.b0, s.a1 - s.a0];
  const [ma, mb] = [(s.a0 + s.a1) / 2, (s.b0 + s.b1) / 2];
  const { frame } = mesh;
  // (a and b may be a left-handed pair in the world: "right" is worked out there)
  const [fx, fz] = frame.dir(fa, fb);
  const [ax, az] = frame.dir(1, 0);
  const [bx, bz] = frame.dir(0, 1);
  const right = [fz, -fx];
  const ra = Math.round(right[0] * ax + right[1] * az);
  const rb = Math.round(right[0] * bx + right[1] * bz);
  const t = opt.turn ?? 0;
  const [c, n] = [Math.cos(t), Math.sin(t)];
  const spin = (x: number, z: number): P2 => [x * c - z * n, x * n + z * c];
  const dirAB = (x: number, z: number): P2 => [ra * x + fa * z, rb * x + fb * z];
  const own = {
    local: (x: number, z: number, y: number): [number, number, number] => {
      const [da, db] = dirAB(...spin(x - w / 2, z - d / 2));
      return frame.local(ma + da, mb + db, s.y + y);
    },
    dir: (x: number, z: number): [number, number] => frame.dir(...dirAB(...spin(x, z))),
  };
  let seed = 2166136261;
  for (const v of [s.a0, s.b0, s.y, w, d]) seed = Math.imul(seed ^ Math.round(v * 1000), 16777619);
  let told = false;
  const hit = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void => {
    if (x1 - x0 < 1e-6 || z1 - z0 < 1e-6 || y1 - y0 < 1e-6) return; // (a rug: nothing to hit)
    const [p, q] = [dirAB(x0 - w / 2, z0 - d / 2), dirAB(x1 - w / 2, z1 - d / 2)];
    const [lo, hi] = [[Math.min(p[0], q[0]), Math.min(p[1], q[1])], [Math.max(p[0], q[0]), Math.max(p[1], q[1])]];
    const [l, g] = [frame.local(ma + lo[0], mb + lo[1], s.y + y0), frame.local(ma + hi[0], mb + hi[1], s.y + y1)];
    out.parts.push({
      b: { min: { x: Math.min(l[0], g[0]), y: l[1], z: Math.min(l[2], g[2]) }, max: { x: Math.max(l[0], g[0]), y: g[1], z: Math.max(l[2], g[2]) } },
      colour: 0,
      solid: true,
      drawn: false,
    });
  };
  make({
    m: new Mesh(own, mesh),
    w,
    d,
    h: s.h,
    kind: opt.kind ?? 0,
    solid: (...q) => {
      told = true;
      hit(...q);
    },
    rnd: () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    },
  });
  if (!told) hit(0, w, 0, d, 0, s.h);
}
