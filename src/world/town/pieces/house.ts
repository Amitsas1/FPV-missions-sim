import { finish } from '../rooms';
import type { Maker } from './piece';

/** Parts of the house itself that stand in a room. */

const PLASTER = finish('paint', 0xe9dfcc);
const TRIM = finish('paint', 0xf3f0e6);

/** The bakery's flue on its way up through the flat above: a plastered breast, a moulded shelf across it, a soot door low down. */
const flueBreast: Maker = ({ m, w, d, h, solid }) => {
  const shelf = 1.28;
  m.box(0, w, 0, d, 0, h, PLASTER, { layer: 'shell', skip: ['b0', 'y0', 'y1'] });
  m.box(-0.012, w + 0.012, 0, d + 0.012, 0, 0.12, TRIM, { bevel: 0.004, skip: ['b0', 'y0'] });
  // the shelf: a bed moulding, a slab with a soft front edge
  m.box(-0.012, w + 0.012, 0, d + 0.012, shelf - 0.05, shelf - 0.024, TRIM, { bevel: 0.006, skip: ['b0'] });
  m.box(-0.018, w + 0.018, 0, d + 0.02, shelf - 0.024, shelf, finish('slab', 0xe8dfcd), { bevel: 0.006, skip: ['b0'] });
  // the iron door the soot comes out of, on two straps
  const iron = finish('iron', 0x2c2b2a, 0.6);
  const [x, y] = [w * 0.62, 0.34];
  m.box(x, x + 0.2, d, d + 0.012, y, y + 0.24, iron, { bevel: 0.004, skip: ['b0'] });
  m.box(x + 0.02, x + 0.18, d + 0.012, d + 0.018, y + 0.02, y + 0.22, iron, { bevel: 0.003, skip: ['b0'] });
  m.tube([[x + 0.165, d + 0.02, y + 0.1], [x + 0.165, d + 0.034, y + 0.12], [x + 0.165, d + 0.02, y + 0.14]], 0.004, iron, 5);
  solid(0, w, 0, d, 0, h);
};

export const PIECES: Record<string, Maker> = { flueBreast };
