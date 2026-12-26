import * as THREE from 'three/webgpu';
import type { Terrain } from '../world/terrain';
import { MOPED_SIZE, type MopedLook } from '../world/town/moped';
import type { Traffic, Vehicle } from '../world/town/traffic';
import { GroundShade, drawnGround } from './groundShade';
import { Herd, type Look, type Models, PLATES, plainBox, vehicleModels } from './models';

/** The scooter's wheels: radius and where the axles are (tools/vehicles/people.py). */
const WHEEL = { r: 0.215, axles: [-0.6, 0.62] };
const RANGE = { high: [7, 24, 60], low: [0, 10, 32] };
/** How far a scooter may lean into a bend, radians: no further than its solid box is wide. */
const LEAN = 0.13;

interface Bike {
  v: Vehicle;
  look: Look;
  at: THREE.Matrix4;
  lean: number;
  yaw: number;
}

/** The scooters and their riders: they lean into bends and their wheels turn as fast as they ride. */
export class Scooters {
  readonly group = new THREE.Group();
  readonly ready: Promise<void>;
  private readonly bikes: Bike[] = [];
  private readonly bodies: Herd;
  private readonly wheels: Herd;
  private readonly shade: GroundShade;
  private readonly t = new THREE.Object3D();
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private time = 0;

  constructor(traffic: Traffic, private readonly land: Terrain, low: boolean, models?: Models) {
    this.t.rotation.order = 'YXZ';
    traffic.vehicles.forEach((v, i) => {
      const moped: MopedLook | undefined = v.spec.moped;
      if (!moped) return;
      const look: Look = { paint: new THREE.Color(moped.paint), age: 0.2 + 0.13 * (i % 5), plate: (i * 7 + 1) % PLATES, second: moped.jacket, third: moped.helmet, brake: 0 };
      this.bikes.push({ v, look, at: new THREE.Matrix4(), lean: 0, yaw: v.yaw });
    });
    const range = low ? RANGE.low : RANGE.high;
    this.bodies = new Herd('scooter', this.bikes.length, range);
    this.wheels = new Herd('scooter wheel', 2 * this.bikes.length, range);
    for (const b of this.bikes) this.stand(b);
    this.shade = new GroundShade(this.bikes.map(({ at }) => ({ at, width: 0.55, length: 1.7, tyres: { x: 0, z: WHEEL.axles } })), land, 0.6);
    this.group.add(this.bodies.group, this.wheels.group, this.shade.mesh);
    const build = (from: Models): void => {
      this.bodies.build(from);
      this.wheels.build(from);
    };
    if (models) build(models);
    this.ready = models ? Promise.resolve() : this.load(low, build);
  }

  private async load(low: boolean, build: (from: Models) => void): Promise<void> {
    const { first, close } = vehicleModels(low);
    const models = await first;
    build(models.size ? models : new Map([['scooter far', plainBox(0.4, 1.2, MOPED_SIZE[0], 0.9)]]));
    build(await close);
  }

  /** Where it stands on the road, upright. */
  private stand({ v, at }: Bike): void {
    this.t.position.set(v.x, v.y + drawnGround(this.land, v.x, v.z) - this.land.surface(v.x, v.z), v.z);
    this.t.rotation.set(-v.pitch, v.yaw, 0);
    this.t.scale.setScalar(1);
    this.t.updateMatrix();
    at.copy(this.t.matrix);
  }

  update(camera: THREE.Vector3, now = performance.now() / 1000): void {
    const dt = Math.min(0.1, Math.max(0, now - this.time));
    this.time = now;
    const { t, m, p } = this;
    this.bodies.start();
    this.wheels.start();
    this.bikes.forEach((b, i) => {
      const { v, at, look } = b;
      if (dt > 0) {
        const turn = Math.atan2(Math.sin(v.yaw - b.yaw), Math.cos(v.yaw - b.yaw)) / dt;
        const aim = Math.max(-LEAN, Math.min(LEAN, -Math.atan((turn * v.v) / 9.81)));
        b.lean += (aim - b.lean) * (1 - Math.exp(-dt * 4));
        b.yaw = v.yaw;
        look.brake = v.v < 0.05 ? 1 : 0;
      }
      this.stand(b);
      this.shade.lay(i);
      const d = p.set(v.x, v.y, v.z).distanceTo(camera);
      // the bike tips over about the line its tyres stand on
      t.position.set(0, 0, 0);
      t.rotation.set(0, 0, b.lean);
      t.scale.setScalar(1);
      t.updateMatrix();
      const body = m.multiplyMatrices(at, t.matrix).clone();
      this.bodies.add(body, look, d);
      t.scale.setScalar(WHEEL.r);
      for (const z of WHEEL.axles) {
        t.position.set(0, WHEEL.r, z);
        t.rotation.set(v.s / WHEEL.r, 0, 0);
        t.updateMatrix();
        this.wheels.add(m.multiplyMatrices(body, t.matrix), look, d);
      }
    });
    this.bodies.done();
    this.wheels.done();
  }
}
