import { FURNITURE, type FurnitureKind } from './furniture';
import type { Item, Lamp } from './housePlans';
import { PIECES } from './pieces';
import { stand as drawPiece } from './pieces/piece';
import { bulb, pendant } from './roomJoinery';
import type { Kit, Wall } from './roomKit';
import { type P2, type RoomMesh, finish } from './rooms';

/** Puts the things of a house plan in its rooms: pieces drawn in code, and 3D models (furniture.ts). */

/** The way a piece looks that has its back to this wall. */
const FRONT: Record<Wall, P2> = { L: [1, 0], R: [-1, 0], F: [0, 1], B: [0, -1] };

/** What you hit of a 3D model: [from the back, to the front, from this high, to this high], metres (nothing: all of its box). */
const SOLID: Partial<Record<FurnitureKind, [number, number, number, number][]>> = {
  sofa: [[0, 0.68, 0, 0.45], [0, 0.2, 0.45, 0.8]],
  armchair: [[0, 0.78, 0, 0.45], [0, 0.2, 0.45, 1.0]],
  chair: [[0, 0.52, 0, 0.46], [0, 0.07, 0.46, 0.96]],
  plasticChair: [[0, 0.62, 0, 0.46], [0, 0.09, 0.46, 0.88]],
};

/** Where the 3D models touch the floor: [from, to] across and [from, to] from the back, as parts of their size. (Pieces drawn in code: see feetOf.) */
const FEET: Partial<Record<FurnitureKind, [number, number, number, number][]>> = {
  sofa: [[0, 0.03, 0.9, 0.98], [0.49, 0.51, 0.93, 1], [0.97, 1, 0.9, 0.98], [0.02, 0.05, 0.13, 0.19], [0.95, 0.98, 0.13, 0.19]],
  armchair: [[0.02, 0.07, 0.93, 0.98], [0.93, 0.98, 0.93, 0.98], [0.14, 0.19, 0.11, 0.16], [0.81, 0.86, 0.11, 0.16]],
  chair: [[0.12, 0.19, 0.17, 0.23], [0.81, 0.89, 0.17, 0.23], [0.06, 0.13, 0.87, 0.94], [0.87, 0.94, 0.87, 0.94]],
  plasticChair: [[0, 0.09, 0.91, 1], [0.91, 1, 0.91, 1], [0.13, 0.22, 0.06, 0.14], [0.78, 0.87, 0.06, 0.14]],
  sideboard: [[0.02, 0.97, 0.02, 0.85]],
  nightstand: [[0.06, 0.11, 0.06, 0.11], [0.9, 0.94, 0.06, 0.11], [0.06, 0.11, 0.87, 0.92], [0.9, 0.94, 0.87, 0.92]],
  plant: [[0.39, 0.75, 0.44, 0.83]],
  cementBag: [[0.02, 0.98, 0.02, 0.98]],
};

/** Feet nearer each other than this make one mark on the floor, metres. */
const APART = 0.03;

/** Where the faces drawn since the `from`th touch the floor. */
function feetOf(mesh: RoomMesh, from: number, floor: number): void {
  const found: [number, number, number, number][] = [];
  const points: [number, number][] = [];
  for (let i = from; i < mesh.faces.length; i++) {
    const low = mesh.faces[i].points.filter((p) => Math.abs(p[1] - floor) < 0.02);
    if (!low.length) continue;
    for (const p of low) points.push([p[0], p[2]]);
    const [x, z] = [low.map((p) => p[0]), low.map((p) => p[2])];
    let foot: (typeof found)[0] = [Math.min(...x), Math.max(...x), Math.min(...z), Math.max(...z)];
    // (it may bridge two feet found before)
    for (let j = found.length - 1; j >= 0; j--) {
      const o = found[j];
      if (o[0] - APART > foot[1] || foot[0] - APART > o[1] || o[2] - APART > foot[3] || foot[2] - APART > o[3]) continue;
      found.splice(j, 1);
      foot = [Math.min(o[0], foot[0]), Math.max(o[1], foot[1]), Math.min(o[2], foot[2]), Math.max(o[3], foot[3])];
      j = found.length;
    }
    found.push(foot);
  }
  for (const f of found) {
    // round: nothing touches the floor near the corners of the box round it
    const [cx, cz, w, d] = [(f[0] + f[1]) / 2, (f[2] + f[3]) / 2, (f[1] - f[0]) / 2, (f[3] - f[2]) / 2];
    const round = Math.min(w, d) > 0.05 && !points.some(([x, z]) => x >= f[0] - 1e-6 && x <= f[1] + 1e-6 && z >= f[2] - 1e-6 && z <= f[3] + 1e-6 && Math.hypot((x - cx) / w, (z - cz) / d) > 1.12);
    mesh.feet.push([...f, floor, round]);
  }
}

export function stand(k: Kit, [name, a0, a1, b0, b1, h, back, more]: Item, floor: number): void {
  const y = floor + (more?.y ?? 0);
  const make = PIECES[name];
  if (make) {
    const from = k.mesh.faces.length;
    drawPiece(k.mesh, k.out, make, { a0, a1, b0, b1, y, h, front: FRONT[back] }, { kind: more?.kind, turn: more?.turn });
    // (a rug lies flat: it touches everywhere and throws no shade)
    if (y === floor && h > 0.03) feetOf(k.mesh, from, floor);
    return;
  }
  if (!(name in FURNITURE)) {
    missing.add(name);
    return;
  }
  const kind = name as FurnitureKind;
  const [fa, fb] = FRONT[back];
  for (const [d0, d1, y0, y1] of SOLID[kind] ?? [[0, 9, 0, h]]) {
    const deep = fa ? a1 - a0 : b1 - b0;
    const [p, q] = [Math.min(d0, deep), Math.min(d1, deep)];
    const [lo, hi] = fa + fb > 0 ? [p, q] : [deep - q, deep - p];
    const box = fa ? k.f.box(a0 + lo, a0 + hi, b0, b1, y + y0, y + y1) : k.f.box(a0, a1, b0 + lo, b0 + hi, y + y0, y + y1);
    k.out.parts.push({ b: box, colour: 0x8b6a4a, solid: true, drawn: true, furniture: true });
  }
  if (y === floor) {
    for (const [x0, x1, z0, z1] of FEET[kind] ?? []) {
      // (left and right are alike, so only which end is the back matters)
      const [d0, d1] = fa + fb > 0 ? [z0, z1] : [1 - z1, 1 - z0];
      const { min, max } = fa
        ? k.f.box(a0 + d0 * (a1 - a0), a0 + d1 * (a1 - a0), b0 + x0 * (b1 - b0), b0 + x1 * (b1 - b0), 0, 1)
        : k.f.box(a0 + x0 * (a1 - a0), a0 + x1 * (a1 - a0), b0 + d0 * (b1 - b0), b0 + d1 * (b1 - b0), 0, 1);
      k.mesh.feet.push([min.x, max.x, min.z, max.z, y]);
    }
  }
  // its light: from above, and what comes from the room in front (taken over its top: before it may stand a table)
  const top = y + FURNITURE[kind].size[1];
  const [a, b] = [(a0 + a1) / 2, (b0 + b1) / 2];
  const [ux, uz] = k.f.dir(fa, fb);
  const lit = k.mesh.stands.length;
  k.mesh.stands.push([k.f.local(a, b, top + 0.2), [0, 1, 0]], [k.f.local(a, b, top + 0.12), [ux, 0, uz]]);
  k.out.models.push({ kind, box: k.f.box(a0, a1, b0, b1, y, top), yaw: k.f.yaw(fa, fb), stand: lit });
}

/** Pieces asked for that nobody drew (a test checks there are none). */
export const missing = new Set<string>();

const PLASTER = finish('paint', 0xf3f0e6);

/** Hangs a lamp from the ceiling at height `top`. */
export function hang(k: Kit, [kind, a, b]: Lamp, top: number): void {
  if (kind === 'bare') {
    k.mesh.tube([[a, b, top - 0.32], [a, b, top]], 0.004, finish('iron', 0x2a2a2b, 0.5), 5, 'fit', false);
    bulb(k, a, b, top - 0.37, 9);
    k.solid(a - 0.04, a + 0.04, b - 0.04, b + 0.04, top - 0.42, top - 0.3);
    return;
  }
  if (kind === 'pendant') {
    pendant(k, a, b, top, 0.6, 12);
    return;
  }
  const [w, h, d] = FURNITURE.chandelier.size;
  const lit = k.mesh.stands.length;
  const [ux, uz] = k.f.dir(0, 1);
  k.mesh.stands.push([k.f.local(a, b + d / 2 + 0.1, top - 0.15), [0, 1, 0]], [k.f.local(a, b + d / 2 + 0.1, top - h / 2), [ux, 0, uz]]);
  k.out.models.push({ kind, box: k.f.box(a - w / 2, a + w / 2, b - d / 2, b + d / 2, top - h, top), yaw: k.f.yaw(0, 1), stand: lit });
  k.out.parts.push({ b: k.f.box(a - w / 2 + 0.08, a + w / 2 - 0.08, b - d / 2 + 0.08, b + d / 2 - 0.08, top - h, top), colour: 0x9aa0a6, solid: true, drawn: true, furniture: true });
  // the plaster rose it hangs from
  k.mesh.lathe(a, b, top, [[0.07, -0.03], [0.12, -0.026], [0.15, -0.012], [0.27, -0.014], [0.31, -0.03], [0.35, -0.026], [0.38, 0]], PLASTER, 40);
  k.mesh.lamp([a, b, top - h - 0.05], 16);
}
