import * as THREE from 'three/webgpu';
import type { Terrain } from '../world/terrain';
import type { TownPiece } from '../world/town/buildingGen';
import { CAR_KINDS, type CarKind, SHAPES } from '../world/town/cars';
import { placePoint } from '../world/town/place';
import type { Traffic, Vehicle } from '../world/town/traffic';
import { GroundShade, drawnGround, type Standing } from './groundShade';
import { Herd, type Look, type Models, PLATES, plainBox, vehicleModels } from './models';

interface Car {
  kind: CarKind;
  look: Look;
  /** Where it stands on the road (the wheels), and the body on its springs. */
  pose: THREE.Object3D;
  body: THREE.Matrix4;
  driver?: Vehicle;
  /** Front wheels' angle, and last frame's heading, speed and place, for a moving car. */
  steer: number;
  last: { yaw: number; v: number; s: number };
  lean: { roll: number; pitch: number };
}

/** How far away each level of detail is used, metres. */
export const CAR_RANGE = { high: [9, 27, 80], low: [0, 11, 42] };
/** Tyre widths, metres: the wheels stand just inside the wings. */
const TYRE: Record<CarKind, number> = { hatchback: 0.185, sedan: 0.185, pickup: 0.215, van: 0.185 };

/** Where the driver sits in each car: across, the cushion's top, its front edge (tools/vehicles/people.py). */
const SEAT: Record<CarKind, [number, number, number]> = { sedan: [0.37, 0.57, -0.04], hatchback: [0.35, 0.58, -0.14], pickup: [0.38, 0.73, 0.2], van: [0.42, 0.69, 1.08] };
const SHIRTS = [0xd8d4c8, 0x35506e, 0x7a2f2a, 0x3d4a3c, 0x8d8f92, 0x22252b];

/** A number from 0 to 1 that belongs to a place, the same every time. */
const chance = (x: number, z: number, k: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Every car: parked ones and the traffic, drawn alike. Close to the camera a
 * car has its inside, seams and bolts; further off simpler models take over.
 */
export class Fleet {
  readonly group = new THREE.Group();
  /** Resolves when the models are in. */
  readonly ready: Promise<void>;
  private readonly cars: Car[] = [];
  private readonly herds = new Map<string, Herd>();
  private readonly shade: GroundShade;
  private readonly t = new THREE.Object3D();
  private readonly m = new THREE.Matrix4();
  private time = 0;

  constructor(pieces: TownPiece[], traffic: Traffic, private readonly land: Terrain, private readonly low: boolean, models?: Models) {
    for (const { built, place, spec } of pieces) {
      for (const car of built.cars ?? []) {
        const pose = new THREE.Object3D();
        const [x, y, z] = placePoint(place, car.x, car.y, car.z);
        const yaw = car.yaw + (place?.yaw ?? 0);
        pose.position.set(x, y, z);
        pose.rotation.set(0, yaw, 0, 'YXZ');
        if (!spec) {
          // Garage decks stay level. At the kerb, stand on the axles.
          const [a, b] = SHAPES[car.kind].axles;
          const ground = (u: number): number => drawnGround(land, x + Math.sin(yaw) * u, z + Math.cos(yaw) * u);
          const slope = (ground(b) - ground(a)) / (b - a);
          pose.rotation.x = -Math.atan(slope);
          pose.position.y = ground(a) - a * slope;
        }
        this.add(car.kind, car.paint, pose, chance(x, z, 1), Math.floor(chance(x, z, 2) * PLATES), chance(x, z, 3)).steer = (chance(x, z, 4) - 0.5) * 0.7;
      }
    }
    traffic.vehicles.forEach((driver, i) => {
      const { kind, paint } = driver.spec;
      if (kind === 'moped') return;
      const car = this.add(kind, paint, new THREE.Object3D(), 0.25 + 0.5 * chance(i, 5, 1), (i * 5 + 3) % PLATES, 0.5);
      car.driver = driver;
      car.look.second = SHIRTS[i % SHIRTS.length];
      car.last = { yaw: driver.yaw, v: 0, s: driver.s };
    });
    for (const car of this.cars) this.place(car, 0);
    this.shade = new GroundShade(this.cars.map(({ kind, pose }): Standing => ({ at: pose.matrix, width: SHAPES[kind].W, length: SHAPES[kind].L, tyres: { x: (SHAPES[kind].W - TYRE[kind]) / 2, z: SHAPES[kind].axles } })), land);
    this.group.add(this.shade.mesh);
    const range = low ? CAR_RANGE.low : CAR_RANGE.high;
    for (const kind of CAR_KINDS) {
      const n = this.cars.filter((c) => c.kind === kind).length;
      if (!n) continue;
      this.herds.set(kind, new Herd(kind, n, range));
      this.herds.set(`${kind} wheel`, new Herd(`${kind} wheel`, 4 * n, range));
    }
    this.herds.set('driver', new Herd('driver', traffic.vehicles.length, range));
    for (const h of this.herds.values()) this.group.add(h.group);
    if (models) {
      this.build(models);
      this.ready = Promise.resolve();
    } else this.ready = this.load();
  }

  private add(kind: CarKind, paint: number, pose: THREE.Object3D, age: number, plate: number, luck: number): Car {
    // now and then a door or a wing from another car
    const odd = luck < 0.10 && age > 0.35 ? [4, 5, 6, 7, 20, 21, 22][Math.floor(luck * 70) % 7] : -1;
    const look: Look = { paint: new THREE.Color(paint), age: 0.12 + 0.88 * age, plate, odd, brake: 0 };
    const car: Car = { kind, look, pose, body: new THREE.Matrix4(), steer: 0, last: { yaw: 0, v: 0, s: 0 }, lean: { roll: 0, pitch: 0 } };
    this.cars.push(car);
    return car;
  }

  private async load(): Promise<void> {
    const { first, close } = vehicleModels(this.low);
    const models = await first;
    this.build(models.size ? models : new Map(CAR_KINDS.map((k) => [`${k} far`, plainBox(SHAPES[k].W, 0.75, SHAPES[k].L, 0.65)])));
    // the closest look comes later: until then the next best is used
    this.build(await close);
  }

  private build(models: Models): void {
    for (const h of this.herds.values()) h.build(models);
  }

  /** Works out where a car is, and how its body leans on the springs. */
  private place(car: Car, dt: number): void {
    const { driver, pose, lean, last } = car;
    if (driver) {
      pose.position.set(driver.x, driver.y + drawnGround(this.land, driver.x, driver.z) - this.land.surface(driver.x, driver.z), driver.z);
      pose.rotation.set(-driver.pitch, driver.yaw, 0, 'YXZ');
      if (dt > 0) {
        const [back, front] = SHAPES[car.kind].axles;
        const turn = Math.atan2(Math.sin(driver.yaw - last.yaw), Math.cos(driver.yaw - last.yaw)) / dt;
        const push = (driver.v - last.v) / dt;
        const ease = 1 - Math.exp(-dt * 6);
        const aim = driver.v > 0.3 ? Math.atan((turn * (front - back)) / driver.v) : car.steer;
        car.steer += (Math.max(-0.6, Math.min(0.6, aim)) - car.steer) * ease;
        lean.roll += (Math.max(-0.05, Math.min(0.05, turn * driver.v * 0.011)) - lean.roll) * ease;
        lean.pitch += (Math.max(-0.03, Math.min(0.03, -push * 0.0085)) - lean.pitch) * ease;
        const lit = car.look.brake ?? 0;
        const braking = push < -0.5 || driver.v < 0.05 ? 1 : 0;
        car.look.brake = lit + (braking - lit) * (1 - Math.exp(-dt * 18));
        last.yaw = driver.yaw;
        last.v = driver.v;
      }
    }
    pose.updateMatrix();
    if (!driver) car.body.copy(pose.matrix);
    else {
      this.t.position.set(0, 0, 0);
      this.t.scale.setScalar(1);
      this.t.rotation.set(lean.pitch, 0, lean.roll, 'YXZ');
      this.t.updateMatrix();
      car.body.multiplyMatrices(pose.matrix, this.t.matrix);
    }
  }

  update(camera: THREE.Vector3, now = performance.now() / 1000): void {
    const dt = Math.min(0.1, Math.max(0, now - this.time));
    this.time = now;
    for (const h of this.herds.values()) h.start();
    const range = this.low ? CAR_RANGE.low : CAR_RANGE.high;
    const { t, m } = this;
    this.cars.forEach((car, at) => {
      const { driver, kind, look, pose } = car;
      if (driver) {
        this.place(car, dt);
        this.shade.lay(at);
      }
      const d = pose.position.distanceTo(camera);
      this.herds.get(kind)!.add(car.body, look, d);
      if (driver && d < range[1]) {
        const [x, y, z] = SEAT[kind];
        t.scale.setScalar(1);
        t.rotation.set(0, 0, 0);
        t.position.set(x - SEAT.sedan[0], y - SEAT.sedan[1], z - SEAT.sedan[2]);
        t.updateMatrix();
        this.herds.get('driver')!.add(m.multiplyMatrices(car.body, t.matrix), look, d);
      }
      // the furthest models have their wheels built in
      if (d > range[2]) return;
      const wheels = this.herds.get(`${kind} wheel`)!;
      const { W, axles, wheelR: r } = SHAPES[kind];
      const angle = driver ? driver.s / r : at * 1.7;
      t.scale.setScalar(r);
      for (const side of [-1, 1]) {
        for (const z of axles) {
          t.position.set(side * (W / 2 - TYRE[kind] / 2 - 0.012), r, z);
          // turned to face outwards, steered, then rolled about its own axle
          t.rotation.set(side < 0 ? -angle : angle, (side < 0 ? Math.PI : 0) + (z > 0 ? car.steer : 0), 0, 'YXZ');
          t.updateMatrix();
          wheels.add(m.multiplyMatrices(pose.matrix, t.matrix), look, d);
        }
      }
    });
    for (const h of this.herds.values()) h.done();
  }
}
