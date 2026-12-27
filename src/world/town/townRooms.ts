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

/** Every house with rooms, and where their walls lie on the one picture of the light. */
export function townRooms(pieces: readonly TownPiece[]): { houses: HouseInside[]; atlas: Atlas } {
  const houses: HouseInside[] = [];
  for (const { built, place, spec } of pieces) {
    if (built.rooms && place && spec) houses.push({ id: spec.id, place, mesh: built.rooms, built });
  }
  return { houses, atlas: packAtlas(houses.map((h) => h.mesh)) };
}
