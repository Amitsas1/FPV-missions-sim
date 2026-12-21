import { box } from '../collision';
import type { Built } from './built';

/** Scooter and rider collision envelope, shared by both paint variants. */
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
  // Mesh and rider are built in the renderer.
  out.parts.push({ b: box(x - 0.35, y, z - 0.9, x + 0.35, y + MOPED_SIZE[2], z + 0.9), colour: look.paint, solid: true, drawn: false });
}
