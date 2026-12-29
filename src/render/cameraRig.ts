import * as THREE from 'three/webgpu';
import type { CollisionWorld, Contact } from '../world/collision';

/** Near plane when close to things (the lens can almost touch a wall), metres. */
const NEAR_MIN = 0.03;
/** Near plane high above everything; under the chase camera's 3.4 m to the quad. */
const NEAR_MAX = 2;

/** The chase camera keeps this far from walls, metres. */
const CHASE_ROOM = 0.16;

export type CameraView = 'fpv' | 'chase';

/**
 * The player's camera.
 *  - fpv: bolted to the quad, tilted up by `uptilt` like a real FPV camera.
 *  - chase: follows from behind and above, smoothed (for debugging and for learning).
 */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(90, 1, NEAR_MIN, 1500);
  /** What the chase camera must not see through (walls, floors, the ground). */
  world: CollisionWorld | null = null;
  view: CameraView = 'fpv';
  /** Camera tilt above the quad's top plane, degrees. */
  uptilt = 25;
  /** Horizontal field of view, degrees (what FPV pilots usually quote). */
  hFov = 110;

  private readonly tilt = new THREE.Quaternion();
  private readonly chasePos = new THREE.Vector3();
  private chaseReady = false;
  private readonly touches: Contact[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

  /**
   * Moves the near plane out when nothing can be close: high above the
   * town, a 3 cm near plane leaves too little depth precision far away and
   * roofs and paving flicker against what lies just under them.
   * `clearance` is Level.clearance at the camera.
   */
  fitNear(clearance: number): void {
    const near = THREE.MathUtils.clamp(clearance * 0.1, NEAR_MIN, NEAR_MAX);
    if (Math.abs(near - this.camera.near) < this.camera.near * 0.05) return;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // three.js wants the VERTICAL field of view
    const v = 2 * Math.atan(Math.tan((this.hFov * Math.PI) / 360) / aspect);
    this.camera.fov = THREE.MathUtils.radToDeg(Math.min(v, Math.PI * 0.8));
    this.camera.updateProjectionMatrix();
  }

  toggle(): void {
    this.view = this.view === 'fpv' ? 'chase' : 'fpv';
    this.chaseReady = false;
  }

  update(pos: THREE.Vector3, rot: THREE.Quaternion, dt: number): void {
    const cam = this.camera;
    if (this.view === 'fpv') {
      this.tilt.setFromAxisAngle(this.tmp.set(1, 0, 0), THREE.MathUtils.degToRad(this.uptilt));
      cam.quaternion.copy(rot).multiply(this.tilt);
      // lens sits a little in front of and above the centre
      cam.position.copy(this.tmp.set(0, 0.03, -0.07).applyQuaternion(rot)).add(pos);
      return;
    }
    // chase: behind the quad's heading (flattened), a bit above
    this.fwd.set(0, 0, -1).applyQuaternion(rot);
    this.fwd.y = 0;
    if (this.fwd.lengthSq() < 0.01) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    this.tmp.copy(pos).addScaledVector(this.fwd, -3.2);
    this.tmp.y += 1.1;
    if (!this.chaseReady) {
      this.chasePos.copy(this.tmp);
      this.chaseReady = true;
    }
    this.chasePos.lerp(this.tmp, 1 - Math.exp(-dt * 5));
    cam.position.copy(this.chasePos);
    this.keepClear(pos, cam.position);
    cam.lookAt(pos.x, pos.y + 0.25, pos.z);
  }

  /** Pulls the chase camera in towards the quad until nothing stands between them (indoors, under a floor, by the ground). */
  private keepClear(quad: THREE.Vector3, at: THREE.Vector3): void {
    const world = this.world;
    if (!world) return;
    const reach = this.tmp.subVectors(at, quad);
    const steps = Math.ceil(reach.length() / 0.12);
    const p = { x: 0, y: 0, z: 0 };
    let free = 0.12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      p.x = quad.x + reach.x * t;
      p.y = quad.y + reach.y * t;
      p.z = quad.z + reach.z * t;
      // (whatever the quad itself touches is not in the way)
      if (t * reach.length() > 0.35 && world.sphereContacts(p, CHASE_ROOM, this.touches, false) > 0) break;
      free = t;
    }
    at.copy(quad).addScaledVector(reach, free);
  }
}
