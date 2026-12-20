import { type FlightConfig, type FlightProfile, maxMotorThrust } from '../../flight/config';
import { DEG, type Vec3, clamp, rotateVec, vec3 } from '../../flight/math';
import type { QuadState } from '../../flight/quad';
import type { StickInput } from '../../input/types';

/**
 * The bots' hands on the sticks. A bot decides where it wants to go (a
 * velocity) and which way to face; this turns that into the same stick
 * positions a pilot would give, flying in Angle mode on the real flight model:
 *  1. the acceleration that brings the velocity to the wanted one
 *  2. plus gravity and the air's drag: the push the props must give
 *  3. its direction → how far to tilt (pitch and roll sticks),
 *     its size → how much throttle
 *  4. yaw: turn the nose towards the wanted heading
 */
export interface AutopilotGains {
  /** How quickly the velocity is corrected, 1/s (sideways, up/down). */
  kv: number;
  kvUp: number;
  /** How quickly the nose turns to the wanted heading (stick per radian). */
  kYaw: number;
}

export const AUTOPILOT: AutopilotGains = { kv: 2.2, kvUp: 3, kYaw: 2.5 };

/** The bots' flight profile: soft rates, Angle mode up to `tiltDeg`. */
export function botProfile(base: FlightProfile, tiltDeg: number): FlightProfile {
  return { rates: base.rates, angleMaxTilt: tiltDeg, angleMaxRate: 400 };
}

const _fwd = vec3();

/** The quad's heading (yaw, 0 = facing −z, positive turns left). */
export function headingOf(s: QuadState): number {
  rotateVec(_fwd, s.q, { x: 0, y: 0, z: -1 });
  if (_fwd.x * _fwd.x + _fwd.z * _fwd.z < 0.01) {
    rotateVec(_fwd, s.q, { x: 0, y: 1, z: 0 });
    return Math.atan2(_fwd.x, _fwd.z);
  }
  return Math.atan2(-_fwd.x, -_fwd.z);
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export class Autopilot {
  /** A slow correction for what the model gets wrong (thrust, drag), m/s². */
  private liftTrim = 0;
  private readonly a = vec3();

  constructor(
    private readonly cfg: FlightConfig,
    private readonly gains: AutopilotGains = AUTOPILOT,
  ) {}

  reset(): void {
    this.liftTrim = 0;
  }

  /**
   * Sticks for this step. `maxTiltDeg` must be the Angle-mode tilt of the
   * drone's profile (full stick); `push` is extra acceleration (m/s²), e.g.
   * away from a wall the bot is about to touch.
   */
  fly(
    s: QuadState,
    vDes: Vec3,
    yawDes: number,
    maxTiltDeg: number,
    dt: number,
    out: StickInput,
    push?: Vec3,
  ): StickInput {
    const g = this.cfg.gravity;
    const q = this.cfg.quad;
    const m = q.mass;
    const maxTilt = maxTiltDeg * DEG;
    const a = this.a;
    // 1. the acceleration wanted
    a.x = this.gains.kv * (vDes.x - s.v.x);
    a.z = this.gains.kv * (vDes.z - s.v.z);
    a.y = this.gains.kvUp * (vDes.y - s.v.y);
    if (push) a.y += push.y;
    // the trim learns slowly what's left of the climb error
    this.liftTrim = clamp(this.liftTrim + (vDes.y - s.v.y) * 1.5 * dt, -3, 3);
    a.y += this.liftTrim;
    // 2. the air pushes back: drag ≈ c·|v|·v (the quad's flat top and sides together)
    const sp = Math.hypot(s.v.x, s.v.y, s.v.z);
    const c = (q.drag.x + q.drag.z) / 2;
    a.x += (c * sp * s.v.x) / m;
    a.z += (c * sp * s.v.z) / m;
    a.y += (q.drag.y * sp * s.v.y) / m;
    // never ask to fall faster than gravity, nor to tilt past the limit
    a.y = clamp(a.y, -0.7 * g, 2.5 * g);
    const ny = a.y + g;
    const hMax = ny * Math.tan(maxTilt * 0.97);
    // keeping off a wall comes first: the rest gets what tilt is left
    const px = push ? push.x : 0;
    const pz = push ? push.z : 0;
    const ph = Math.hypot(px, pz);
    const room = Math.max(0, hMax - Math.min(ph, hMax));
    const h = Math.hypot(a.x, a.z);
    if (h > room) {
      a.x *= room / h;
      a.z *= room / h;
    }
    const ps = ph > hMax ? hMax / ph : 1;
    a.x += px * ps;
    a.z += pz * ps;
    // 3. tilt, in the quad's own heading frame
    const yaw = headingOf(s);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const nF = a.x * fx + a.z * fz;
    const nR = a.x * rx + a.z * rz;
    const n = Math.hypot(nF, nR, ny);
    const pitchAng = Math.atan2(nF, ny);
    const rollAng = Math.asin(clamp(nR / n, -1, 1));
    out.pitch = clamp(pitchAng / maxTilt, -1, 1);
    out.roll = clamp(rollAng / maxTilt, -1, 1);
    // throttle: per motor thrust = base²·tMax
    const tMax = maxMotorThrust(q, g);
    const base = Math.sqrt(clamp((m * n) / (4 * tMax), 0, 1));
    const idle = q.motorIdle;
    out.throttle = clamp((base - idle) / (1 - idle), 0, 1);
    // 4. yaw: stick right turns right (the heading angle goes down)
    out.yaw = clamp(-wrapAngle(yawDes - yaw) * this.gains.kYaw, -1, 1);
    return out;
  }
}
