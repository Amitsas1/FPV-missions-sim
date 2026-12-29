import type { Built } from './built';
import type { TownPiece } from './buildingGen';
import type { Place } from './place';
import { type Atlas, type RoomMesh, packAtlas } from './rooms';

/** The inside of one house, with what is built onto its outside, and where it stands. */
export interface HouseInside {
  id: string;
  place: Place;
  mesh: RoomMesh;
  built: Built;
}

/**
 * The houses with rooms fall in two sets, each with a picture of its light:
 * `full`, the five that are open from top to bottom (housePlans.ts), and
 * `open`, the ordinary ones with a room or two (openRooms.ts).
 */
export type RoomSet = 'full' | 'open';

/** How big each set's picture of the light is. */
const PICTURE: Record<RoomSet, { width: number; height: number } | undefined> = { full: undefined, open: { width: 1024, height: 1024 } };

/** Every house of a set, and where their walls lie on the one picture of the light. */
export function townRooms(pieces: readonly TownPiece[], set: RoomSet = 'full'): { houses: HouseInside[]; atlas: Atlas } {
  const houses: HouseInside[] = [];
  for (const { built, place, spec } of pieces) {
    if (built.rooms && place && spec && (spec.kind === 'shell') === (set === 'full')) houses.push({ id: spec.id, place, mesh: built.rooms, built });
  }
  return { houses, atlas: packAtlas(houses.map((h) => h.mesh), PICTURE[set]) };
}
