import * as THREE from 'three/webgpu';

export type CameraView = 'fpv' | 'chase';

/**
 * The player's camera.
 *  - fpv: bolted to the quad, tilted up by `uptilt` like a real FPV camera.
 *  - chase: follows from behind and above, smoothed (for debugging and for learning).
 */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(90, 1, 0.03, 1500);
  view: CameraView = 'fpv';
  /** Camera tilt above the quad's top plane, degrees. */
  uptilt = 25;
  /** Horizontal field of view, degrees (what FPV pilots usually quote). */
  hFov = 110;

  private readonly tilt = new THREE.Quaternion();
  private readonly chasePos = new THREE.Vector3();
  private chaseReady = false;
  private readonly tmp = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();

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
    this.chasePos.y = Math.max(this.chasePos.y, 0.3);
    cam.position.copy(this.chasePos);
    cam.lookAt(pos.x, pos.y + 0.25, pos.z);
  }
}
