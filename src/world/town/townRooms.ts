import type { Built } from './built';
import type { TownPiece } from './buildingGen';
import type { Place } from './place';
import { type Atlas, type RoomMesh, packAtlas } from './rooms';

/** The inside of one house (or the passage outside its cellar), and where it stands. */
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
    if (!built.rooms || !place) continue;
    // (a passage comes straight after its house)
    houses.push({ id: spec ? spec.id : `${houses[houses.length - 1].id}-way`, place, mesh: built.rooms, built });
  }
  return { houses, atlas: packAtlas(houses.map((h) => h.mesh)) };
}
