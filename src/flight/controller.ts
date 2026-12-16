import type { FlightConfig, FlightProfile } from './config';
import { maxMotorThrust } from './config';
import {
  type Quat,
  type Vec3,
  DEG,
  clamp,
  conjugateQuat,
  multiplyQuat,
  quat,
  quatFromAxisAngle,
  quatFromYaw,
  rotateVec,
  rotationVector,
  vec3,
} from './math';
import { MOTOR_PITCH, MOTOR_ROLL, MOTOR_YAW, type QuadState } from './quad';
import { actualRate } from './rates';

export type FlightMode = 'acro' | 'angle';

/**
 * What the pilot's sticks say, after calibration.
 *  throttle 0..1, roll/pitch/yaw -1..1.
 *  roll +1  = roll right
 *  pitch +1 = stick forward = nose down
 *  yaw +1   = yaw right (clockwise seen from above)
 */
export interface Sticks {
  throttle: number;
  roll: number;
  pitch: number;
  yaw: number;
}

/**
 * The flight controller, like Betaflight on a real quad: it turns sticks
 * into four motor commands.
 *  - Acro: sticks set rotation SPEED; let go and the quad holds its angle.
 *  - Angle: roll/pitch sticks set the TILT; let go and it levels itself.
 *  - Air mode: keeps full control even at zero throttle (for flips and dives).
 */
export class FlightController {
  mode: FlightMode = 'acro';
  airMode = true;
  /** Rates and Angle-mode limits in use; swap freely (keyboard vs radio). */
  profile: FlightProfile;

  /** Rotation speed the controller is aiming for, body frame, rad/s (for the OSD/tests). */
  readonly targetRate = vec3();
  private readonly integral = vec3();
  private readonly lastRate = vec3();
  private hasLastRate = false;
  private readonly command: [number, number, number, number] = [0, 0, 0, 0];

  constructor(private readonly cfg: FlightConfig) {
    this.profile = cfg.profile;
  }

  reset(): void {
    this.integral.x = this.integral.y = this.integral.z = 0;
    this.hasLastRate = false;
    this.targetRate.x = this.targetRate.y = this.targetRate.z = 0;
  }

  /** Motor commands 0..1 for this physics step. Disarmed → all zero. */
  update(s: QuadState, sticks: Sticks, armed: boolean, dt: number): readonly number[] {
    const cmd = this.command;
    if (!armed) {
      this.reset();
      cmd[0] = cmd[1] = cmd[2] = cmd[3] = 0;
      return cmd;
    }
    const c = this.cfg.controller;
    const p = this.profile;
    const r = p.rates;

    // --- 1. what rotation speed do we want? ---
    const yawRate = actualRate(sticks.yaw, r.yaw) * DEG;
    if (this.mode === 'acro') {
      this.targetRate.x = -actualRate(sticks.pitch, r.pitch) * DEG;
      this.targetRate.z = -actualRate(sticks.roll, r.roll) * DEG;
    } else {
      angleModeRates(s.q, sticks, p.angleMaxTilt * DEG, c.angleGain, p.angleMaxRate * DEG, this.targetRate);
    }
    this.targetRate.y = -yawRate;

    // --- 2. rate loop: angular acceleration needed to reach that speed ---
    const w = s.w;
    const I = this.cfg.quad.inertia;
    const ex = this.targetRate.x - w.x;
    const ey = this.targetRate.y - w.y;
    const ez = this.targetRate.z - w.z;
    const lim = c.rateILimit;
    const relax = (e: number): number => Math.max(0, 1 - Math.abs(e) / c.rateIRelax);
    this.integral.x = clamp(this.integral.x + c.rateI.x * ex * relax(ex) * dt, -lim, lim);
    this.integral.y = clamp(this.integral.y + c.rateI.y * ey * relax(ey) * dt, -lim, lim);
    this.integral.z = clamp(this.integral.z + c.rateI.z * ez * relax(ez) * dt, -lim, lim);
    // D on measurement: how fast the rotation speed itself is changing
    let dx = 0;
    let dy = 0;
    let dz = 0;
    if (this.hasLastRate) {
      dx = (w.x - this.lastRate.x) / dt;
      dy = (w.y - this.lastRate.y) / dt;
      dz = (w.z - this.lastRate.z) / dt;
    }
    this.lastRate.x = w.x;
    this.lastRate.y = w.y;
    this.lastRate.z = w.z;
    this.hasLastRate = true;
    const ax = c.rateP.x * ex - c.rateD.x * dx + this.integral.x;
    const ay = c.rateP.y * ey - c.rateD.y * dy + this.integral.y;
    const az = c.rateP.z * ez - c.rateD.z * dz + this.integral.z;

    // torque = I·α + w × (I·w)  (cancels the gyroscopic coupling during flips)
    const Lx = I.x * w.x;
    const Ly = I.y * w.y;
    const Lz = I.z * w.z;
    const tx = I.x * ax + (w.y * Lz - w.z * Ly);
    const ty = I.y * ay + (w.z * Lx - w.x * Lz);
    const tz = I.z * az + (w.x * Ly - w.y * Lx);

    // --- 3. mixer: share collective thrust and torques between the motors ---
    const q = this.cfg.quad;
    const tMax = maxMotorThrust(q, this.cfg.gravity);
    const idle = q.motorIdle;
    const base = idle + (1 - idle) * clamp(sticks.throttle, 0, 1);
    mixToCommands(base * base * tMax, tx, ty, tz, q.armLength, q.yawTorquePerThrust, tMax, idle * idle * tMax, this.airMode, cmd);
    return cmd;
  }
}

const _thrust = [0, 0, 0, 0];

/**
 * Split thrust between motors. `perMotorThrust` is the collective share,
 * torques are body-frame N·m. Writes commands 0..1 into `out`.
 * If the motors cannot do everything, rotation wins over climb (like
 * Betaflight's mixer): first the torque part is scaled to fit, then the
 * whole set is shifted inside the [idle, max] window.
 */
export function mixToCommands(
  perMotorThrust: number,
  tx: number,
  ty: number,
  tz: number,
  arm: number,
  yawK: number,
  tMax: number,
  tIdle: number,
  airMode: boolean,
  out: number[],
): void {
  const t = _thrust;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < 4; i++) {
    const d = (tx * MOTOR_PITCH[i]) / (4 * arm) + (tz * MOTOR_ROLL[i]) / (4 * arm) + (ty * MOTOR_YAW[i]) / (4 * yawK);
    t[i] = d;
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  const window = tMax - tIdle;
  if (hi - lo > window) {
    const scale = window / (hi - lo);
    for (let i = 0; i < 4; i++) t[i] *= scale;
    lo *= scale;
    hi *= scale;
  }
  let shift = perMotorThrust;
  if (shift + hi > tMax) shift = tMax - hi;
  if (airMode && shift + lo < tIdle) shift = tIdle - lo;
  for (let i = 0; i < 4; i++) {
    const thrust = clamp(t[i] + shift, tIdle, tMax);
    out[i] = Math.sqrt(thrust / tMax);
  }
}

const _heading = quat();
const _tilt = quat();
const _tmpQ = quat();
const _desired = quat();
const _err = quat();
const _rv = vec3();
const _fwd = vec3();
const _up = vec3();

/**
 * Angle mode: turn the stick into a target tilt (keeping the current heading)
 * and return the body rotation speed that moves towards it.
 */
export function angleModeRates(
  q: Quat,
  sticks: Sticks,
  maxTilt: number,
  gain: number,
  maxRate: number,
  out: Vec3,
): Vec3 {
  // current heading: where the nose points, flattened onto the ground.
  // Pointing straight up or down, use the top of the quad instead.
  rotateVec(_fwd, q, { x: 0, y: 0, z: -1 });
  let hx = _fwd.x;
  let hz = _fwd.z;
  if (hx * hx + hz * hz < 0.09) {
    rotateVec(_up, q, { x: 0, y: 1, z: 0 });
    const s = _fwd.y < 0 ? 1 : -1;
    hx = _up.x * s;
    hz = _up.z * s;
  }
  quatFromYaw(_heading, Math.atan2(-hx, -hz));

  // desired attitude = heading, then pitch (nose down for stick forward), then roll
  quatFromAxisAngle(_tilt, 1, 0, 0, -clamp(sticks.pitch, -1, 1) * maxTilt);
  multiplyQuat(_desired, _heading, _tilt);
  quatFromAxisAngle(_tilt, 0, 0, 1, -clamp(sticks.roll, -1, 1) * maxTilt);
  multiplyQuat(_desired, _desired, _tilt);

  // error as a body-frame rotation vector
  conjugateQuat(_tmpQ, q);
  multiplyQuat(_err, _tmpQ, _desired);
  rotationVector(_rv, _err);
  out.x = clamp(_rv.x * gain, -maxRate, maxRate);
  out.z = clamp(_rv.z * gain, -maxRate, maxRate);
  return out;
}
