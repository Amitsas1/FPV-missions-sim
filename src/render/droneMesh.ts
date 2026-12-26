import * as THREE from 'three/webgpu';
import { Herd, type Look, type Models, Rotors, vehicleModels } from './models';

/** Where the motors are, front right first as in the flight model: x, z; and the propellers' height and radius, metres. */
export const MOTORS = [[0.08, -0.08], [0.08, 0.08], [-0.08, 0.08], [-0.08, -0.08]] as const;
const PROP = { y: 0.0225, r: 0.0635 };
/** Which way each propeller turns. */
const SPIN = [1, -1, 1, -1];

/**
 * Racing quads (tools/vehicles/drones.py): carbon frame, camera, battery and
 * propellers that spin as fast as their motors say.
 */
export class Quads {
  readonly group = new THREE.Group();
  private readonly frames: Herd;
  private readonly props: Rotors;
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly angles: number[];
  private readonly speeds: number[];

  constructor(room: number, low: boolean, models?: Models) {
    this.frames = new Herd('quad', room, low ? [0, 2] : [1.6, 9]);
    this.props = new Rotors('quad prop', 4 * room, PROP.r, 3, 0.42);
    this.angles = Array.from({ length: 4 * room }, (_, i) => i * 1.3);
    this.speeds = new Array<number>(4 * room).fill(0);
    this.group.add(this.frames.group, this.props.group);
    const build = (from: Models): void => {
      this.frames.build(from);
      this.props.build(from);
    };
    if (models) build(models);
    else {
      const { first, close } = vehicleModels(low);
      void first.then(build).then(async () => build(await close));
    }
  }

  start(): void {
    this.frames.start();
    this.props.start();
  }

  /** Quad `i` at `at`; `motors`: their speeds, 0 to 1. */
  add(i: number, at: THREE.Matrix4, look: Look, motors: readonly number[], distance: number, dt: number): void {
    this.frames.add(at, look, distance);
    for (let k = 0; k < 4; k++) {
      const n = i * 4 + k;
      // a propeller needs a moment to run down
      const aim = motors[k];
      this.speeds[n] += (aim - this.speeds[n]) * (1 - Math.exp(-dt * (aim > this.speeds[n] ? 25 : 5)));
      const v = this.speeds[n];
      this.angles[n] += SPIN[k] * dt * Math.min(38, v * 900);
      this.t.makeTranslation(MOTORS[k][0], PROP.y, MOTORS[k][1]);
      this.props.add(this.m.multiplyMatrices(at, this.t), look, this.angles[n], THREE.MathUtils.smoothstep(v, 0.008, 0.045) * (0.8 + 0.2 * Math.min(1, v * 2)));
    }
  }

  done(): void {
    this.frames.done();
    this.props.done();
  }

  dispose(): void {
    this.frames.dispose();
    this.props.dispose();
  }
}

/** The player's own quad. */
export class DroneMesh {
  readonly group = new THREE.Group();
  private readonly quads: Quads;
  private readonly at = new THREE.Matrix4();
  private readonly look: Look;

  constructor(low = false, accent = 0xff7a14) {
    this.look = { paint: new THREE.Color(accent), age: 0.1, plate: 0 };
    this.quads = new Quads(1, low);
    this.group.add(this.quads.group);
  }

  update(motors: readonly number[], dt: number, distance = 0): void {
    this.quads.start();
    this.quads.add(0, this.at, this.look, motors, distance, dt);
    this.quads.done();
  }
}
