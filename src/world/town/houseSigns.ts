import type { Kit } from './roomKit';
import { finish } from './rooms';

/** Where each sign is on the page `signs` (tools/houses/prints/signs.py): left, top, width, height, of 512. */
const PLACES = {
  cafe: [0, 0, 512, 88],
  grocer: [0, 92, 512, 88],
  bakery: [0, 184, 512, 88],
  n12: [3, 279, 66, 50],
  n7: [75, 279, 66, 50],
  n3: [147, 279, 66, 50],
  n21: [219, 279, 66, 50],
  n9: [291, 279, 66, 50],
  square: [3, 335, 170, 56],
  lane: [179, 335, 170, 56],
  valley: [3, 397, 170, 56],
  main: [179, 397, 170, 56],
  soda: [363, 279, 146, 230],
} as const;

/** A sign on the front of a house: which, the middle of its foot across the front, how high, how wide (its height follows), how thick. */
export type SignSpec = readonly [name: keyof typeof PLACES, a: number, y: number, w: number, thick?: number];

const EDGE = finish('wood', 0x4a3524, 0.6);
const TIN = finish('smooth', 0x3a3f4c, 0.5);

export function signs(k: Kit, list: readonly SignSpec[]): void {
  for (const [name, a, y, w, thick = 0.012] of list) {
    const [u, v, pw, ph] = PLACES[name];
    const h = (w * ph) / pw;
    const [a0, a1] = [a - w / 2, a + w / 2];
    // (off the plaster's own bands and stones, which stand out 2 to 3 cm)
    const back = -0.012;
    const face = back - thick;
    k.mesh.box(a0, a1, face, back, y, y + h, thick > 0.02 ? EDGE : TIN, { skip: ['b0', 'b1'], layer: 'shell' });
    const at = (s: number, t: number): [number, number] => [(u + pw * s) / 512, (v + ph * (1 - t)) / 512];
    k.mesh.face([[a0, face, y], [a1, face, y], [a1, face, y + h], [a0, face, y + h]], [0, -1, 0], finish('signs', 0xffffff), [at(0, 0), at(1, 0), at(1, 1), at(0, 1)], 'shell');
    if (thick > 0.02) k.solid(a0, a1, face, 0, y, y + h);
  }
}
