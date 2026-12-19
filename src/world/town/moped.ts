import { box } from '../collision';
import type { Built } from './built';

/**
 * A small scooter with its rider, built in code from a few boxes: wheels,
 * a footboard, the seat cowl and leg shield in paint, and a rider in a
 * jacket and helmet sitting on it, hands on the bars. Solid as one box.
 */
export const MOPED_SIZE: [number, number, number] = [1.8, 0.7, 1.72];

/** Scooter paint, jackets, trousers, helmets, skin and the dark bits. */
export const MOPED_COLOURS = {
  paint: [0xb8352c, 0xe4e1d8, 0x2f4d6b, 0x8c8f91] as const,
  jacket: [0x3b4a3a, 0x5a3a2c, 0x2c3440, 0x8a7d63] as const,
  helmet: [0xe8e6e0, 0x222326, 0xa83a2e] as const,
  trousers: 0x3a4250,
  skin: 0xc49a7c,
  dark: 0x222222,
  tyre: 0x1f1f1f,
  light: 0xf2f0e6,
} as const;

export interface MopedLook {
  paint: number;
  jacket: number;
  helmet: number;
}

/** Add a scooter and rider to `out`, standing on y at (x, z), its front facing +z. */
export function addMoped(out: Built, look: MopedLook, x: number, y: number, z: number): void {
  const C = MOPED_COLOURS;
  const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, colour: number, detail = false): void => {
    out.parts.push({ b: box(x + Math.min(x0, x1), y + y0, z + z0, x + Math.max(x0, x1), y + y1, z + z1), colour, solid: false, drawn: true, detail });
  };
  // the wheels, and the leg shield's light
  for (const wz of [-0.6, 0.62]) add(-0.06, 0, wz - 0.24, 0.06, 0.48, wz + 0.24, C.tyre);
  add(-0.07, 0.82, 0.52, 0.07, 0.94, 0.56, C.light, true);
  // the scooter: footboard, seat cowl and seat, leg shield, handlebars
  add(-0.19, 0.28, -0.4, 0.19, 0.4, 0.42, look.paint);
  add(-0.2, 0.4, -0.82, 0.2, 0.74, -0.08, look.paint);
  add(-0.16, 0.74, -0.74, 0.16, 0.81, -0.1, C.dark);
  add(-0.22, 0.4, 0.36, 0.22, 1.0, 0.52, look.paint);
  add(-0.08, 0.95, 0.42, 0.08, 1.05, 0.52, look.paint);
  add(-0.34, 1.0, 0.4, 0.34, 1.05, 0.46, C.dark, true);
  // the rider: thighs on the seat, shins down to the footboard, body, arms to the bars, head in a helmet
  for (const s of [-1, 1]) {
    add(s * 0.04, 0.8, -0.42, s * 0.2, 0.95, 0.06, C.trousers);
    add(s * 0.05, 0.4, 0.04, s * 0.19, 0.95, 0.2, C.trousers);
    add(s * 0.19, 1.04, -0.34, s * 0.27, 1.14, 0.42, look.jacket);
    add(s * 0.24, 1.0, 0.36, s * 0.3, 1.07, 0.44, C.skin, true);
  }
  add(-0.21, 0.92, -0.5, 0.21, 1.42, -0.18, look.jacket);
  add(-0.06, 1.42, -0.38, 0.06, 1.48, -0.26, C.skin, true);
  add(-0.13, 1.47, -0.46, 0.13, 1.72, -0.18, look.helmet);
  add(-0.11, 1.53, -0.19, 0.11, 1.63, -0.17, C.dark, true);
  // solid: one box round it all
  out.parts.push({ b: box(x - 0.35, y, z - 0.9, x + 0.35, y + MOPED_SIZE[2], z + 0.9), colour: look.paint, solid: true, drawn: false });
}
