import type { ArchWall } from './arches';
import { type Built, addWall } from './built';
import type { BuildingSpec, Side } from './layout';

/** The outside walls of a building with real openings in them, in its own x, y, z. */

/** Sizes for doors and windows, metres. */
export const OPENINGS = {
  wall: 0.3,
  slab: 0.25,
};

export interface WallOpening {
  /** Centre along the wall. */
  s: number;
  w: number;
  y0: number;
  y1: number;
}

/** One wall on side `side` of the footprint, with openings; returns its boxes. */
export function wall(
  out: Built,
  spec: BuildingSpec,
  side: Side,
  y0: number,
  y1: number,
  t: number,
  openings: WallOpening[],
  colour: number,
  inside = colour,
  /** The inside is drawn by the rooms (houseRooms.ts). */
  roomed = false,
): void {
  const { x0, x1, z0, z1 } = spec;
  // north/south walls run along x and cover the corners; east/west walls fit between them
  const alongX = side === 'n' || side === 's';
  const s0 = alongX ? x0 : z0 + t;
  const s1 = alongX ? x1 : z1 - t;
  const outer = { s0, s1, t0: y0, t1: y1 };
  const holes = openings.map((o) => ({ s0: o.s - o.w / 2, s1: o.s + o.w / 2, t0: o.y0, t1: o.y1 }));
  const [d0, d1] =
    side === 'n' ? [z0, z0 + t] : side === 's' ? [z1 - t, z1] : side === 'w' ? [x0, x0 + t] : [x1 - t, x1];
  // the inside face is +d on the north and west walls, -d on the south and east
  const insidePos = side === 'n' || side === 'w';
  addWall(out, { s: alongX ? 0 : 2, t: 1, d: alongX ? 2 : 0, outer, holes, d0, d1, colour, ...(insidePos ? { colour2: inside } : { colour1: inside }), ...(roomed ? { only: insidePos ? -1 : 1, joined: !alongX } : {}) });
}

/** Which way into the building is along the wall's thickness axis (+1 or -1). */
export function insideSign(side: Side): 1 | -1 {
  return side === 'n' || side === 'w' ? 1 : -1;
}

/** The wall on `side` as a round-arch wall (axes and thickness). */
export function archWall(spec: BuildingSpec, side: Side, t: number): ArchWall {
  const { x0, x1, z0, z1 } = spec;
  const alongX = side === 'n' || side === 's';
  const [d0, d1] = side === 'n' ? [z0, z0 + t] : side === 's' ? [z1 - t, z1] : side === 'w' ? [x0, x0 + t] : [x1 - t, x1];
  return { s: alongX ? 0 : 2, d: alongX ? 2 : 0, d0, d1 };
}

/** Where along an outside face (see `wallFaces`) a point `s` of the wall's own axis is. */
export function alongFace(spec: BuildingSpec, side: Side, s: number): number {
  return side === 's' ? s - spec.x0 : side === 'n' ? spec.x1 - s : side === 'e' ? spec.z1 - s : s - spec.z0;
}
