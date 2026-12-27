import { FURNITURE, type FurnitureKind } from './furniture';
import type { Item, Lamp } from './housePlans';
import { PIECES } from './pieces';
import { stand as drawPiece } from './pieces/piece';
import { bulb, pendant } from './roomJoinery';
import type { Kit, Wall } from './roomKit';
import { type P2, finish } from './rooms';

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

export function stand(k: Kit, [name, a0, a1, b0, b1, h, back, more]: Item, floor: number): void {
  const y = floor + (more?.y ?? 0);
  const make = PIECES[name];
  if (make) {
    drawPiece(k.mesh, k.out, make, { a0, a1, b0, b1, y, h, front: FRONT[back] }, { kind: more?.kind, turn: more?.turn });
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
  k.mesh.lathe(a, b, top, [[0.07, -0.03], [0.12, -0.026], [0.15, -0.012], [0.27, -0.014], [0.31, -0.03], [0.35, -0.026], [0.38, 0]], PLASTER, 20);
  k.mesh.lamp([a, b, top - h - 0.05], 16);
}
