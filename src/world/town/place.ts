import { type AABB, type Turn, turn } from '../collision';

/**
 * Where a building stands: its own coordinates (the footprint in its spec)
 * are turned by `yaw` about the up axis (positive turns left, like the
 * drone's heading), moved so their origin is at (x, z), and raised to
 * height y (the ground under the building).
 *   world x = x + lx·cos + lz·sin,  world z = z − lx·sin + lz·cos,  world y = y + ly.
 * A building's front ('s' side, its own +z) then faces (sin yaw, cos yaw).
 */
export interface Place {
  x: number;
  z: number;
  y: number;
  yaw: number;
}

export function placeTurn(p: Place): Turn {
  return turn(p.x, p.z, p.yaw);
}

/** A box in a building's own coordinates, placed in the world. */
export function placeBox(b: AABB, p: Place | null | undefined): AABB {
  if (!p) return b;
  return {
    min: { x: b.min.x, y: b.min.y + p.y, z: b.min.z },
    max: { x: b.max.x, y: b.max.y + p.y, z: b.max.z },
    turn: placeTurn(p),
  };
}

/** A point in a building's own coordinates, placed in the world. */
export function placePoint(p: Place | null | undefined, x: number, y: number, z: number): [number, number, number] {
  if (!p) return [x, y, z];
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [p.x + x * c + z * s, p.y + y, p.z - x * s + z * c];
}

/** A direction in a building's own coordinates, turned into the world. */
export function placeDir(p: Place | null | undefined, x: number, y: number, z: number): [number, number, number] {
  if (!p) return [x, y, z];
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [x * c + z * s, y, -x * s + z * c];
}

/** The yaw that turns a building's front ('s', own +z) to face world direction (dx, dz). */
export function yawFacing(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}
