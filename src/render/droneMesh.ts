import * as THREE from 'three/webgpu';

/** A simple low-poly 5-inch quad: carbon frame, four motors, spinning prop discs. */
export class DroneMesh {
  readonly group = new THREE.Group();
  private readonly props: THREE.Mesh[] = [];

  constructor(accent = 0xff9e2c) {
    const carbon = new THREE.MeshStandardNodeMaterial({ color: 0x1b1e23, roughness: 0.6, metalness: 0.2 });
    const motorMat = new THREE.MeshStandardNodeMaterial({ color: 0x8a8f98, roughness: 0.35, metalness: 0.8 });
    const accentMat = new THREE.MeshStandardNodeMaterial({ color: accent, roughness: 0.5 });
    const propMat = new THREE.MeshBasicNodeMaterial({ color: accent, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 0.13), carbon);
    body.position.y = 0.02;
    this.group.add(body);
    const cam = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.02), accentMat);
    cam.position.set(0, 0.03, -0.07);
    this.group.add(cam);

    const armGeo = new THREE.BoxGeometry(0.016, 0.006, 0.23);
    for (const angle of [Math.PI / 4, -Math.PI / 4]) {
      const arm = new THREE.Mesh(armGeo, carbon);
      arm.rotation.y = angle;
      this.group.add(arm);
    }

    const motorGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.02, 10);
    const propGeo = new THREE.CircleGeometry(0.063, 18);
    propGeo.rotateX(-Math.PI / 2);
    const d = 0.08;
    for (const [x, z] of [[d, -d], [d, d], [-d, d], [-d, -d]]) {
      const motor = new THREE.Mesh(motorGeo, motorMat);
      motor.position.set(x, 0.012, z);
      this.group.add(motor);
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(x, 0.026, z);
      this.group.add(prop);
      this.props.push(prop);
    }
  }

  /** Props fade in as the motors spin up. */
  setMotorSpeeds(speeds: readonly number[]): void {
    for (let i = 0; i < 4; i++) {
      const m = this.props[i].material as THREE.MeshBasicNodeMaterial;
      m.opacity = 0.12 + 0.45 * Math.min(1, speeds[i] * 1.5);
    }
  }
}
