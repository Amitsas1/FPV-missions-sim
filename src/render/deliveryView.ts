import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { type Deliveries, DELIVERY_SIZE } from '../world/town/deliveries';

/** Colours of a delivery drone. */
export const DELIVERY_COLOURS = {
  shell: 0xeeeeea,
  stripe: 0xff7a1a,
  arm: 0x2a2d33,
  motor: 0x6f747c,
  parcel: 0xb8875a,
  tape: 0xd8c19a,
  prop: 0x1a1a1a,
};

/** Where a motor sits from the middle (along x and z), and the props' radius, m. */
const MOTOR = 0.4;
const PROP = DELIVERY_SIZE.half - MOTOR;

/** A box of size (sx, sy, sz) at (x, y, z), turned `yaw` about the up axis, in one colour. */
function part(sx: number, sy: number, sz: number, x: number, y: number, z: number, colour: number, yaw = 0, shape: 'box' | 'soft' | 'tube' | 'ball' = 'box'): THREE.BufferGeometry {
  const g =
    shape === 'tube' ? new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 18)
    : shape === 'ball' ? new THREE.SphereGeometry(sx / 2, 16, 12)
    : shape === 'soft' ? new RoundedBoxGeometry(sx, sy, sz, 3, Math.min(sx, sy, sz) * 0.42)
    : new THREE.BoxGeometry(sx, sy, sz);
  g.deleteAttribute('uv');
  if (yaw) g.rotateY(yaw);
  g.translate(x, y, z);
  const c = new THREE.Color().setHex(colour); // to the linear colours the renderer works in
  const n = g.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g.index ? g.toNonIndexed() : g;
}

/** The drone's body in its own frame (its middle at 0, front −z): frame, arms, motors, legs and the parcel. */
export function deliveryGeometry(): THREE.BufferGeometry {
  const C = DELIVERY_COLOURS;
  const S = DELIVERY_SIZE;
  const parts: THREE.BufferGeometry[] = [
    // the shell, a lid, and an orange band round it
    part(0.44, 0.15, 0.52, 0, 0, 0, C.shell, 0, 'soft'),
    part(0.3, 0.1, 0.38, 0, 0.07, 0.02, C.shell, 0, 'soft'),
    part(0.18, 0.03, 0.2, 0, 0.113, 0.04, C.arm, 0, 'soft'),
    part(0.452, 0.03, 0.4, 0, -0.012, 0, C.stripe),
    part(0.3, 0.03, 0.528, 0, -0.012, 0, C.stripe),
    part(0.012, 0.14, 0.012, 0.09, 0.15, 0.2, C.arm, 0, 'tube'),
    // a camera at the front
    part(0.1, 0.07, 0.08, 0, -0.06, -0.24, C.arm, 0, 'soft'),
    part(0.055, 0.055, 0.055, 0, -0.06, -0.275, C.prop, 0, 'ball'),
  ];
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const yaw = Math.atan2(sx, sz);
    const L = Math.hypot(MOTOR, MOTOR);
    // the arm out to the motor, the motor, an orange tip under it
    parts.push(part(0.05, 0.036, L, (sx * MOTOR) / 2, 0.01, (sz * MOTOR) / 2, C.arm, yaw, 'soft'));
    parts.push(part(0.1, 0.06, 0.1, sx * MOTOR, 0.055, sz * MOTOR, C.motor, 0, 'tube'));
    parts.push(part(0.07, 0.04, 0.07, sx * MOTOR, -0.01, sz * MOTOR, C.stripe, 0, 'tube'));
    parts.push(part(0.03, 0.05, 0.03, sx * MOTOR, 0.1, sz * MOTOR, C.arm, 0, 'tube'));
  }
  // two landing legs
  for (const sx of [-1, 1]) {
    parts.push(part(0.022, 0.16, 0.022, sx * 0.2, -0.14, -0.15, C.arm, 0, 'tube'));
    parts.push(part(0.022, 0.16, 0.022, sx * 0.2, -0.14, 0.15, C.arm, 0, 'tube'));
    parts.push(part(0.026, 0.026, 0.5, sx * 0.2, S.bottom - 0.1, 0, C.arm, 0, 'soft'));
  }
  // the hanger the parcel hangs from
  parts.push(part(0.03, 0.12, 0.03, 0, S.bottom - 0.06, 0, C.arm));
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** The parcel under a drone, taped round. */
export function parcelGeometry(): THREE.BufferGeometry {
  const C = DELIVERY_COLOURS;
  const S = DELIVERY_SIZE;
  const top = S.bottom - 0.12;
  const h = top - S.parcelBottom;
  const w = 2 * S.parcelHalf - 0.02;
  const parts = [part(w, h, w * 0.85, 0, top - h / 2, 0, C.parcel), part(w + 0.01, h + 0.01, 0.06, 0, top - h / 2, 0, C.tape)];
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** The four props, spinning too fast to see: see-through discs. */
function propGeometry(): THREE.BufferGeometry {
  const discs: THREE.BufferGeometry[] = [];
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const d = new THREE.CircleGeometry(PROP, 24);
    d.rotateX(-Math.PI / 2);
    d.translate(sx * MOTOR, 0.115, sz * MOTOR);
    discs.push(d);
  }
  const g = mergeGeometries(discs);
  for (const d of discs) d.dispose();
  return g;
}

/** Draws the delivery drones: one draw call each for the bodies, the parcels and the props, moved every frame. */
export class DeliveryView {
  readonly group = new THREE.Group();
  private readonly bodies: THREE.InstancedMesh;
  private readonly props: THREE.InstancedMesh;
  private readonly parcels: THREE.InstancedMesh;
  private readonly none = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(private readonly deliveries: Deliveries) {
    const n = deliveries.drones.length;
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
    this.bodies = new THREE.InstancedMesh(deliveryGeometry(), mat, n);
    this.bodies.castShadow = true;
    this.bodies.receiveShadow = true;
    const propMat = new THREE.MeshBasicNodeMaterial({ color: DELIVERY_COLOURS.prop, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    this.props = new THREE.InstancedMesh(propGeometry(), propMat, n);
    this.parcels = new THREE.InstancedMesh(parcelGeometry(), mat, n);
    this.parcels.castShadow = true;
    this.parcels.receiveShadow = true;
    this.parcels.frustumCulled = false;
    // they fly all over: never skip drawing them for being out of an old bounding box
    this.bodies.frustumCulled = false;
    this.props.frustumCulled = false;
    this.group.add(this.bodies, this.parcels, this.props);
    this.update();
  }

  update(): void {
    this.deliveries.drones.forEach((d, i) => {
      // turned to its heading, then tilted: nose down with speed, into the bends
      this.e.set(-d.pitch, d.yaw, -d.roll, 'YXZ');
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(d.x, d.y, d.z), this.q, this.one);
      // gone (the chase: delivered, or not here yet): not drawn
      const here = d.state !== 'gone';
      this.bodies.setMatrixAt(i, here ? this.m : this.none);
      this.props.setMatrixAt(i, here ? this.m : this.none);
      // a parcel only while it has one
      this.parcels.setMatrixAt(i, here && d.parcel ? this.m : this.none);
    });
    this.bodies.instanceMatrix.needsUpdate = true;
    this.parcels.instanceMatrix.needsUpdate = true;
    this.props.instanceMatrix.needsUpdate = true;
  }
}
