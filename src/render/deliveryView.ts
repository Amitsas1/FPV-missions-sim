import * as THREE from 'three/webgpu';
import { type Deliveries, DELIVERY_SIZE } from '../world/town/deliveries';
import { Herd, type Look, type Models, Rotors, plainBox, vehicleModels } from './models';

/** Colour of the bands on a delivery drone. */
export const DELIVERY_COLOUR = 0xf07818;

/** Where a motor sits from the middle (along x and z), the propellers' height and radius, metres (tools/vehicles/drones.py). */
const MOTOR = 0.4;
const PROP = { y: 0.098, r: DELIVERY_SIZE.half - MOTOR };
const ARMS = [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const;

/** Draws the delivery drones, their parcels and their propellers, moved every frame. */
export class DeliveryView {
  readonly group = new THREE.Group();
  readonly ready: Promise<void>;
  private readonly bodies: Herd;
  private readonly parcels: Herd;
  private readonly props: Rotors;
  private readonly looks: Look[];
  private readonly speeds: number[];
  private readonly angles: number[];
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly blade: Look = { paint: new THREE.Color(0x16171a), age: 0, plate: 0 };
  private time = 0;

  constructor(private readonly deliveries: Deliveries, low = false, models?: Models) {
    const n = deliveries.drones.length;
    this.bodies = new Herd('delivery', n, low ? [0, 9] : [5, 22]);
    this.parcels = new Herd('parcel', n, low ? [0, 9] : [0, 22]);
    this.props = new Rotors('delivery prop', 4 * n, PROP.r, 2, 0.34);
    this.looks = deliveries.drones.map((_, i) => ({ paint: new THREE.Color(DELIVERY_COLOUR), age: 0.1 + 0.12 * (i % 4), plate: i }));
    this.speeds = new Array<number>(n).fill(1);
    this.angles = deliveries.drones.map((_, i) => i);
    this.group.add(this.bodies.group, this.parcels.group, this.props.group);
    const build = (from: Models): void => {
      for (const part of [this.bodies, this.parcels, this.props]) part.build(from);
    };
    if (models) build(models);
    this.ready = models ? Promise.resolve() : this.load(low, build);
  }

  private async load(low: boolean, build: (from: Models) => void): Promise<void> {
    const S = DELIVERY_SIZE;
    const { first, close } = vehicleModels(low);
    const models = await first;
    const w = 2 * S.parcelHalf;
    build(models.size ? models : new Map([['delivery far', plainBox(0.5, 0.2, 0.6, 0)], ['parcel far', plainBox(w, 0.26, w, S.parcelBottom + 0.13)]]));
    build(await close);
  }

  update(camera: THREE.Vector3, now = performance.now() / 1000): void {
    const dt = Math.min(0.1, Math.max(0, now - this.time));
    this.time = now;
    for (const part of [this.bodies, this.parcels, this.props]) part.start();
    this.deliveries.drones.forEach((d, i) => {
      // gone (the chase: delivered, or not here yet): not drawn
      if (d.state === 'gone') return;
      // turned to its heading, then tilted: nose down with speed, into the bends
      this.e.set(-d.pitch, d.yaw, -d.roll, 'YXZ');
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(d.x, d.y, d.z), this.q, this.one);
      const far = this.p.distanceTo(camera);
      this.bodies.add(this.m, this.looks[i], far);
      if (d.parcel) this.parcels.add(this.m, this.looks[i], far);
      // the propellers run down once it has landed
      const aim = d.state === 'landed' ? 0 : 1;
      this.speeds[i] += (aim - this.speeds[i]) * (1 - Math.exp(-dt * 1.6));
      const v = this.speeds[i];
      this.angles[i] += dt * 30 * Math.min(1, v * 3);
      ARMS.forEach(([x, z], k) => {
        this.t.makeTranslation(x * MOTOR, PROP.y, z * MOTOR).premultiply(this.m);
        this.props.add(this.t, this.blade, (k % 2 ? -1 : 1) * this.angles[i] + k, THREE.MathUtils.smoothstep(v, 0.06, 0.35));
      });
    });
    for (const part of [this.bodies, this.parcels, this.props]) part.done();
  }
}
