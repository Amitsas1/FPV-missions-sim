import * as THREE from 'three/webgpu';
import type { Terrain } from '../world/terrain';
import type { TownPiece } from '../world/town/buildingGen';
import { CAR_KINDS, type CarKind, SHAPES } from '../world/town/cars';
import { placePoint } from '../world/town/place';
import type { Traffic, Vehicle } from '../world/town/traffic';
import { Copies, type Look, type Models, PLATES, bodyMaterial, glassMaterial, loadModels } from './models';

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

/** Levels of detail, and how far away each is used, metres. */
const LEVELS = ['close', 'near', 'mid', 'far'] as const;
export const CAR_RANGE = { high: [9, 27, 80], low: [0, 11, 42] };
/** Tyre widths, metres: the wheels stand just inside the wings. */
const TYRE: Record<CarKind, number> = { hatchback: 0.185, sedan: 0.185, pickup: 0.215, van: 0.185 };

/** Soft shade on the ground under a car, `n` by `n` corners laid on the ground, darkest between the wheels. */
const SHADE = 9;

/** A number from 0 to 1 that belongs to a place, the same every time. */
const chance = (x: number, z: number, k: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** A box in place of a model that did not load. */
function plainBox(kind: CarKind): THREE.BufferGeometry {
  const s = SHAPES[kind];
  const g = new THREE.BoxGeometry(s.W, 0.75, s.L).translate(0, 0.65, 0);
  const n = g.getAttribute('position').count;
  const fill = (v: number[]): THREE.BufferAttribute => new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n }, () => v).flat()), 4, true);
  g.setAttribute('tint', fill([255, 255, 255, 255]));
  g.setAttribute('finish', fill([120, 0, 60, 255]));
  g.setAttribute('mark', fill([0, 0, 0, 0]));
  return g;
}

/**
 * Every car: parked ones and the traffic, drawn alike. Close to the camera a
 * car has its inside, seams and bolts; further off simpler models take over.
 */
export class Fleet {
  readonly group = new THREE.Group();
  /** Resolves when the models are in. */
  readonly ready: Promise<void>;
  private readonly cars: Car[] = [];
  private readonly bodies = new Map<string, Copies>();
  private readonly shade: THREE.Mesh;
  private readonly t = new THREE.Object3D();
  private readonly m = new THREE.Matrix4();
  private readonly solid = bodyMaterial();
  private readonly clear = glassMaterial();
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
          const ground = (u: number): number => land.surface(x + Math.sin(yaw) * u, z + Math.cos(yaw) * u);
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
      car.last = { yaw: driver.yaw, v: 0, s: driver.s };
    });
    for (const car of this.cars) this.place(car, 0);
    this.shade = this.groundShade();
    this.group.add(this.shade);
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
    const plain: Models = new Map(CAR_KINDS.map((k) => [`${k} far`, plainBox(k)]));
    this.build(await loadModels('models').catch((err: unknown) => {
      console.warn('The cars did not load.', err);
      return plain;
    }));
    // the closest look can come later: until then the next best is used
    if (!this.low) this.build(await loadModels('models-close').catch(() => new Map()));
  }

  private build(models: Models): void {
    for (const kind of CAR_KINDS) {
      const n = this.cars.filter((c) => c.kind === kind).length;
      if (!n) continue;
      for (const level of LEVELS) {
        for (const part of ['', ' glass', ' wheel']) {
          const name = part === ' wheel' ? `${kind} wheel ${level}` : `${kind} ${level}${part}`;
          const g = models.get(name);
          if (!g) continue;
          const c = new Copies(g, part === ' glass' ? this.clear : this.solid, part === ' wheel' ? 4 * n : n, part !== ' glass');
          this.bodies.set(name, c);
          this.group.add(c.mesh);
        }
      }
    }
  }

  /** Works out where a car is, and how its body leans on the springs. */
  private place(car: Car, dt: number): void {
    const { driver, pose, lean, last } = car;
    if (driver) {
      pose.position.set(driver.x, driver.y, driver.z);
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
        const braking = push < -0.5 || driver.v < 0.05 ? 1 : 0;
        car.look.brake += (braking - car.look.brake) * (1 - Math.exp(-dt * 18));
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
    for (const b of this.bodies.values()) b.start();
    const range = this.low ? CAR_RANGE.low : CAR_RANGE.high;
    const { t, m } = this;
    let moved = false;
    this.cars.forEach((car, at) => {
      const { driver, kind, look, pose } = car;
      if (driver) {
        this.place(car, dt);
        this.layShade(at);
        moved = true;
      }
      const d = pose.position.distanceTo(camera);
      let level = d < range[0] ? 0 : d < range[1] ? 1 : d < range[2] ? 2 : 3;
      while (level < 3 && !this.bodies.has(`${kind} ${LEVELS[level]}`)) level++;
      const name = LEVELS[level];
      this.bodies.get(`${kind} ${name}`)?.add(car.body, look);
      this.bodies.get(`${kind} ${name} glass`)?.add(car.body, look);
      const wheels = this.bodies.get(`${kind} wheel ${name}`);
      if (!wheels) return;
      const { W, axles, wheelR: r } = SHAPES[kind];
      const angle = driver ? driver.s / r : at * 1.7;
      t.scale.setScalar(r);
      for (const side of [-1, 1]) {
        for (const z of axles) {
          t.position.set(side * (W / 2 - TYRE[kind] / 2 - 0.012), r, z);
          // turned to face outwards, steered, then rolled about its own axle
          t.rotation.set(side < 0 ? -angle : angle, (side < 0 ? Math.PI : 0) + (z > 0 ? car.steer : 0), 0, 'YXZ');
          t.updateMatrix();
          wheels.add(m.multiplyMatrices(pose.matrix, t.matrix), look);
        }
      }
    });
    if (moved) this.shade.geometry.getAttribute('position').needsUpdate = true;
    for (const b of this.bodies.values()) b.done();
  }

  /** The soft shade under all cars: one mesh that lies on the ground. */
  private groundShade(): THREE.Mesh {
    const n = SHADE;
    const count = this.cars.length * n * n;
    const colour = new Float32Array(count * 4);
    const index: number[] = [];
    this.cars.forEach((_, c) => {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const at = c * n * n + i * n + j;
          const [u, v] = [(2 * i) / (n - 1) - 1, (2 * j) / (n - 1) - 1];
          const dark = Math.max(0, 1 - Math.abs(u) ** 3) * Math.max(0, 1 - Math.abs(v) ** 6);
          colour.set([0.012, 0.011, 0.012, 0.8 * dark], at * 4);
          if (i < n - 1 && j < n - 1) index.push(at, at + 1, at + n, at + n, at + 1, at + n + 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(colour, 4));
    g.setIndex(index);
    const material = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    this.cars.forEach((_, c) => this.layShade(c, mesh));
    return mesh;
  }

  /** Lays one car's shade on the ground where it stands. */
  private layShade(c: number, mesh = this.shade): void {
    const { kind, pose } = this.cars[c];
    const { W, L } = SHAPES[kind];
    const a = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    const n = SHADE;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        p.set(((2 * i) / (n - 1) - 1) * W * 0.66, 0.015, ((2 * j) / (n - 1) - 1) * L * 0.54).applyMatrix4(pose.matrix);
        // on the road's own bumps, but not down off a garage deck
        const ground = this.land.surface(p.x, p.z);
        if (Math.abs(ground - p.y) < 0.3) p.y = ground + 0.012;
        a.setXYZ(c * n * n + i * n + j, p.x, p.y, p.z);
      }
    }
  }
}
