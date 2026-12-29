import { openRooms } from './openRooms';
import type { Pit } from '../terrain';
import type { BuildingSpec } from './layout';
import type { Wall } from './roomKit';

/** A cellar: dug under the back of a house, with a door to the lower ground beside it. */
export interface Cellar {
  /** Its floor, below the ground floor, metres (negative). */
  floor: number;
  /** It reaches from the house's left side to here (its last inside face). */
  a1: number;
  /** Arches from the foot of the stairs into the big room: [from b, to b, height]. */
  halls: readonly (readonly [number, number, number])[];
  /** The side its outside door is on, the door's centre along that side (b for L and R, a for B), and its width. */
  side: Wall;
  at: number;
  door: number;
  /** How far the open passage outside runs from the wall to the lower ground, metres. */
  passage: number;
  /** Steps up at the far end of the passage: [from this far out, height]. */
  steps?: readonly (readonly [number, number])[];
  /** The passage's walls step down with the ground: [to this far out, height of the top], the last to the end of the paving; `low` is the side of smaller a or b. */
  tops: { low: readonly (readonly [number, number])[]; high: readonly (readonly [number, number])[] };
  /** Barrel: one long vault. Groin: two crossing vaults. Timber and steel: flat, on beams. */
  ceiling: 'barrel' | 'groin' | 'timber' | 'steel';
}

export const CELLAR = {
  /** Walls in the ground, metres thick (a house's outside walls are as thick). */
  wall: 0.3,
  /** The outside door's height, and how much of that is its curved top. */
  door: { h: 2.1, rise: 0.35 },
  /** The passage's clear width, and how far its paving runs on past the hole. */
  passage: 2.0,
  apron: 0.2,
  /** Inside, from the back wall's inside face to the front one's: as deep as the back rooms. */
  depth: 5.2,
  /** Steps down to it. */
  steps: 15,
};

/** How far the soil is dug out under a floor, metres. */
export const UNDER_FLOOR = -0.12;

/** The same under the rooms on the ground floor of an ordinary house (openRooms.ts), if it has any. */
function roomPits(b: BuildingSpec, y: number): Pit[] {
  const e = CELLAR.wall / 2;
  return openRooms(b).filter((r) => !r.floor).map(({ area: r }) => ({ x0: b.x0 + r.s0 - e, x1: b.x0 + r.s1 + e, z0: b.z1 - r.t1 - e, z1: b.z1 - r.t0 + e, y: y + UNDER_FLOOR }));
}

/**
 * Where the ground is dug out under a house with rooms, in the house's own x
 * and z: a hand's depth for its floors, deeper for its cellar and the way in
 * to that. The edges run inside its walls, and no two holes overlap.
 */
export function housePits(b: BuildingSpec, y: number): Pit[] {
  if (b.kind === 'block') return roomPits(b, y);
  const c = b.cellar;
  const e = CELLAR.wall / 2;
  const [W, D] = [b.x1 - b.x0, b.z1 - b.z0];
  // (every house with a cellar faces its own 's' side: a runs with x, b against z)
  const pit = (a0: number, a1: number, b0: number, b1: number, floor: number): Pit => ({ x0: b.x0 + a0, x1: b.x0 + a1, z0: b.z1 - b1, z1: b.z1 - b0, y: y + floor });
  if (!c) return [pit(e, W - e, e, D - e, UNDER_FLOOR)];
  const half = CELLAR.passage / 2 + e;
  const way = c.side === 'R' ? pit(W - e, W + c.passage, c.at - half, c.at + half, c.floor) : c.side === 'L' ? pit(-c.passage, e, c.at - half, c.at + half, c.floor) : pit(c.at - half, c.at + half, D - e, D + c.passage, c.floor);
  const front = D - CELLAR.wall - CELLAR.depth - e;
  const end = c.a1 + e;
  return [
    pit(e, W - e, e, front, UNDER_FLOOR),
    pit(e, end, front, D - e, c.floor),
    ...(end < W - 2 * e ? [pit(end, W - e, front, D - e, UNDER_FLOOR)] : []),
    way,
  ];
}
