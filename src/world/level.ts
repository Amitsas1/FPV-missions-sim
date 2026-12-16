import type * as THREE from 'three/webgpu';
import type { AABB, CollisionWorld } from './collision';

/** A place to fly: what to draw, what is solid, and where the drone starts. */
export interface Level {
  scene: THREE.Scene;
  world: CollisionWorld;
  spawn: { x: number; y: number; z: number; yaw: number };
  /** Indoor spaces (for the camera's auto-exposure). */
  zones: AABB[];
  /** Call every frame with the camera position (e.g. to pick the land's detail). */
  update(camera: THREE.Vector3): void;
}
