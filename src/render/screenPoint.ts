import * as THREE from 'three/webgpu';

type V = { x: number; y: number; z: number };

const v = new THREE.Vector3();

/**
 * Which way to point an arrow at the edge of the screen so it shows where p
 * is (radians, 0 = up, clockwise), or null when p is on the screen.
 */
export function edgeArrow(p: V, camera: THREE.PerspectiveCamera): number | null {
  v.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
  const behind = v.z > 0;
  const x = v.x;
  const y = v.y;
  v.applyMatrix4(camera.projectionMatrix);
  if (!behind && Math.abs(v.x) <= 0.85 && Math.abs(v.y) <= 0.85) return null;
  return Math.atan2(x, behind && Math.abs(x) < 0.01 ? -1 : y);
}

/** Where p is on the screen (-1..1 across and up), or null if it is behind or well off the screen. */
export function onScreen(p: V, camera: THREE.PerspectiveCamera): { x: number; y: number } | null {
  v.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
  if (v.z > -0.1) return null;
  v.applyMatrix4(camera.projectionMatrix);
  if (Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95) return null;
  return { x: v.x, y: v.y };
}
