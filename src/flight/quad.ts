import type { QuadConfig } from './config';
import { maxMotorThrust } from './config';
import {
  type Quat,
  type Vec3,
  copyQuat,
  copyVec,
  integrateBodyRate,
  inverseRotateVec,
  quat,
  rotateVec,
  vec3,
} from './math';

/**
 * The quad as a rigid body.
 *
 * Body frame (same as the camera): +x right, +y up (thrust), -z forward.
 * Motors in an X: 0 front-right, 1 rear-right, 2 rear-left, 3 front-left.
 *
 * Rotation conventions used everywhere in the flight code:
 *  - positive w.x  = nose UP
 *  - positive w.y  = nose LEFT (counter-clockwise seen from above)
 *  - positive w.z  = roll LEFT (left side down)
 */
export interface QuadState {
  /** Position, world, m. */
  p: Vec3;
  /** Velocity, world, m/s. */
  v: Vec3;
  /** Orientation, body → world. */
  q: Quat;
  /** Angular velocity, body frame, rad/s. */
  w: Vec3;
  /** Current motor speeds, 0..1 (thrust grows with the square). */
  motor: [number, number, number, number];
}

/** Per-motor sign of its contribution to each body torque (see derivation in mixTorque). */
export const MOTOR_PITCH = [1, -1, -1, 1] as const; // front motors lift → nose up
export const MOTOR_ROLL = [1, 1, -1, -1] as const; // right motors lift → roll left
export const MOTOR_YAW = [1, -1, 1, -1] as const; // prop drag reaction torque

export function createQuadState(): QuadState {
  return { p: vec3(), v: vec3(), q: quat(), w: vec3(), motor: [0, 0, 0, 0] };
}

export function copyQuadState(out: QuadState, s: QuadState): QuadState {
  copyVec(out.p, s.p);
  copyVec(out.v, s.v);
  copyQuat(out.q, s.q);
  copyVec(out.w, s.w);
  for (let i = 0; i < 4; i++) out.motor[i] = s.motor[i];
  return out;
}

/** Thrust in newtons of each motor right now. */
export function motorThrusts(s: QuadState, cfg: QuadConfig, gravity: number, out: number[]): number[] {
  const tMax = maxMotorThrust(cfg, gravity);
  for (let i = 0; i < 4; i++) out[i] = tMax * s.motor[i] * s.motor[i];
  return out;
}

// scratch space, so stepping allocates nothing
const _thrust = [0, 0, 0, 0];
const _f = vec3();
const _vb = vec3();
const _tmpQ = quat();

/**
 * Advance the body by dt seconds with the given motor commands (0..1).
 * Collisions are handled outside, by the game layer.
 */
export function stepQuad(
  s: QuadState,
  command: readonly number[],
  cfg: QuadConfig,
  gravity: number,
  dt: number,
  /** Share of the rated thrust the motors can make (a sagging battery gives less). */
  thrustScale = 1,
): void {
  // --- motors: first-order lag towards the command ---
  for (let i = 0; i < 4; i++) {
    const target = command[i];
    const tau = target > s.motor[i] ? cfg.motorTauUp : cfg.motorTauDown;
    s.motor[i] += (target - s.motor[i]) * (1 - Math.exp(-dt / tau));
  }
  const t = motorThrusts(s, cfg, gravity, _thrust);
  if (thrustScale !== 1) for (let i = 0; i < 4; i++) t[i] *= thrustScale;
  const total = t[0] + t[1] + t[2] + t[3];

  // --- torques from differential thrust (body frame) ---
  const d = cfg.armLength;
  const k = cfg.yawTorquePerThrust;
  let tx = 0;
  let ty = 0;
  let tz = 0;
  for (let i = 0; i < 4; i++) {
    tx += d * MOTOR_PITCH[i] * t[i];
    ty += k * MOTOR_YAW[i] * t[i];
    tz += d * MOTOR_ROLL[i] * t[i];
  }

  // --- rotation: I dw/dt = τ − w × (I w), plus air damping ---
  const I = cfg.inertia;
  const w = s.w;
  const Lx = I.x * w.x;
  const Ly = I.y * w.y;
  const Lz = I.z * w.z;
  const gx = w.y * Lz - w.z * Ly;
  const gy = w.z * Lx - w.x * Lz;
  const gz = w.x * Ly - w.y * Lx;
  w.x += ((tx - gx) / I.x - cfg.angularDrag * w.x) * dt;
  w.y += ((ty - gy) / I.y - cfg.angularDrag * w.y) * dt;
  w.z += ((tz - gz) / I.z - cfg.angularDrag * w.z) * dt;
  integrateBodyRate(s.q, w, dt, _tmpQ);

  // --- forces: thrust along body up, quadratic drag per body axis, gravity ---
  inverseRotateVec(_vb, s.q, s.v);
  const speed = Math.sqrt(_vb.x * _vb.x + _vb.y * _vb.y + _vb.z * _vb.z);
  _f.x = -cfg.drag.x * speed * _vb.x;
  _f.y = total - cfg.drag.y * speed * _vb.y;
  _f.z = -cfg.drag.z * speed * _vb.z;
  rotateVec(_f, s.q, _f);
  _f.y -= cfg.mass * gravity;

  // semi-implicit Euler: velocity first, then position with the new velocity
  const inv = dt / cfg.mass;
  s.v.x += _f.x * inv;
  s.v.y += _f.y * inv;
  s.v.z += _f.z * inv;
  s.p.x += s.v.x * dt;
  s.p.y += s.v.y * dt;
  s.p.z += s.v.z * dt;
}
