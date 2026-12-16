import type * as THREE from 'three/webgpu';
import type { CollisionWorld } from './collision';

/** A place to fly: what to draw, what is solid, and where the drone starts. */
export interface Level {
  scene: THREE.Scene;
  world: CollisionWorld;
  spawn: { x: number; y: number; z: number; yaw: number };
}
