import type { Frame } from './frame';
import { CELLAR } from './cellar';
import type { Rect } from './rects';
import type { Finish } from './rooms';
import type { Kit, Opening } from './roomKit';
import { sideRoom } from './spaces';

/**
 * The stairs' place, the same in all the houses with rooms: in the back
 * left corner, a flight along the side wall to a landing, a short one along
 * the back wall, and beside them a shaft open from the cellar to the top
 * floor.
 */
export const WELL = {
  wall: 0.3,
  /** The flight's width, the shaft's far edge (a), the landing's depth. */
  flight: 1.1,
  far: 2.9,
  gallery: 1.1,
  going: 0.28,
  /** Steps to the landing, and from it. */
  lower: 13,
  upper: 4,
  /** Of the stairs down: steps in the short flight at the foot. */
  foot: 3,
};

export interface Well {
  /** b where the flight up starts, where the landing starts, and the back wall. */
  start: number;
  gallery: number;
  back: number;
  /** a of the flight's open side, and of the top step of the short flight. */
  side: number;
  top: number;
  /** Holes in the floor above, and in the ground floor over a cellar. */
  up: Rect[];
  down: Rect;
}

export function wellOf(f: Frame): Well {
  const back = f.D - WELL.wall;
  const gallery = back - WELL.gallery;
  const start = gallery - (WELL.lower - 1) * WELL.going;
  const side = WELL.wall + WELL.flight;
  const top = side + (WELL.upper - 1) * WELL.going;
  const hole = { s0: WELL.wall, s1: WELL.far, t0: start - 0.05, t1: gallery };
  return { start, gallery, back, side, top, up: [hole, { s0: WELL.wall, s1: top, t0: gallery, t1: back }], down: hole };
}

/** Where the long flight down ends, on its landing (b). */
export const footOf = (w: Well): number => w.gallery - (CELLAR.steps - WELL.foot - 1) * WELL.going;

/** The house's own walls where the well passes a floor, from the ceiling below to the floor above. */
export function wellWalls(k: Kit, w: Well, y0: number, y1: number, f: Finish, openings: readonly Opening[] = []): void {
  const { t0 } = w.down;
  k.wall(sideRoom({ wall: 'L', at: WELL.wall, s0: t0, s1: w.back }, y0, y1), 'L', f, openings);
  k.wall(sideRoom({ wall: 'B', at: w.back, s0: WELL.wall, s1: w.top }, y0, y1), 'B', f);
}
