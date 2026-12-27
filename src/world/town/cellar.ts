import type { Pit } from '../terrain';
import type { BuildingSpec } from './layout';
import type { Wall } from './roomKit';

/** A cellar: dug under the back of a house, with a door to the lower ground beside it. */
export interface Cellar {
  /** Its floor, below the ground floor, metres (negative). */
  floor: number;
  /** The stair down to it: how many risers, and how deep each tread is. */
  steps: number;
  going: number;
  /** The side its outside door is on, and the door's centre along that side (b for L and R, a for B). */
  side: Wall;
  at: number;
  /** How far the open passage outside runs from the wall to the lower ground, metres. */
  passage: number;
}

export const CELLAR = {
  /** Walls in the ground, metres thick (a house's outside walls are as thick). */
  wall: 0.3,
  door: { w: 1.5, h: 2.05, rise: 0.35 },
  /** The passage's clear width. */
  passage: 2.0,
  vaultRise: 1.25,
  /** From the back wall to where the cellar starts: the back room and the wall in front of it. */
  depth: 0.3 + 5.2,
};

/** How far the soil is dug out under a floor, metres. */
const UNDER_FLOOR = -0.12;

/**
 * Where the ground is dug out under a house with rooms, in the house's own x
 * and z: a hand's depth for its floors, deeper for its cellar and the way in
 * to that. The edges run inside its walls.
 */
export function housePits(b: BuildingSpec, y: number): Pit[] {
  const c = b.cellar;
  const e = CELLAR.wall / 2;
  const [W, D] = [b.x1 - b.x0, b.z1 - b.z0];
  // (every house with a cellar faces its own 's' side: a runs with x, b against z)
  const pit = (a0: number, a1: number, b0: number, b1: number, floor: number): Pit => ({ x0: b.x0 + a0, x1: b.x0 + a1, z0: b.z1 - b1, z1: b.z1 - b0, y: y + floor });
  if (!c) return [pit(e, W - e, e, D - e, UNDER_FLOOR)];
  const half = CELLAR.passage / 2 + e;
  const way = c.side === 'R' ? pit(W - e, W + c.passage, c.at - half, c.at + half, c.floor) : c.side === 'L' ? pit(-c.passage, e, c.at - half, c.at + half, c.floor) : pit(c.at - half, c.at + half, D - e, D + c.passage, c.floor);
  return [pit(e, W - e, e, D - CELLAR.depth - e, UNDER_FLOOR), pit(e, W - e, D - CELLAR.depth - e, D - e, c.floor), way];
}
