import type * as THREE from 'three/webgpu';
import type { AABB, CollisionWorld } from './collision';

/** A place to fly: what to draw, what is solid, and where the drone starts. */
export interface Level {
  scene: THREE.Scene;
  world: CollisionWorld;
  spawn: { x: number; y: number; z: number; yaw: number };
  /** Indoor spaces (for the camera's auto-exposure). */
  zones: AABB[];
  /** The ways down to the cellar doors: with the indoor spaces, where the bots can't get at a ring. */
  cellarWays: AABB[];
  /**
   * How far below `p` the nearest thing drawn in the near scene could be,
   * at least (the land's height and the tallest building taken off); 0 or
   * less when anything may be close.
   */
  clearance(p: { x: number; y: number; z: number }): number;
  /** Height of the land at (x, z). */
  ground(x: number, z: number): number;
  /** Call every frame with the camera position (e.g. to pick the land's detail). */
  update(camera: THREE.Vector3): void;
  /** Move what moves by itself (the traffic) on by one physics step. */
  step?(dt: number): void;
  /** Where the drone sits when it is not flying (landed, crashed, disarmed), or null: traffic waits for it. */
  droneDown?(p: { x: number; y: number; z: number } | null): void;
}
