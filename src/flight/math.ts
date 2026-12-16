/**
 * Tiny vector and quaternion helpers for the flight model.
 *
 * The flight code must not depend on Three.js (so it can be unit-tested and
 * later run in a worker), and it runs 500 times a second for up to 8 drones,
 * so these functions write into an `out` argument instead of allocating.
 *
 * Axes follow Three.js: +x right, +y up, -z forward.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const quat = (x = 0, y = 0, z = 0, w = 1): Quat => ({ x, y, z, w });

export const DEG = Math.PI / 180;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function copyVec(out: Vec3, a: Vec3): Vec3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function copyQuat(out: Quat, a: Quat): Quat {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  out.w = a.w;
  return out;
}

export function lengthVec(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

export function dotVec(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** out = a × b (out may alias a or b). */
export function crossVec(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  const x = a.y * b.z - a.z * b.y;
  const y = a.z * b.x - a.x * b.z;
  const z = a.x * b.y - a.y * b.x;
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

/** out = q · v · q⁻¹ : turns a body-frame vector into a world-frame one. */
export function rotateVec(out: Vec3, q: Quat, v: Vec3): Vec3 {
  // t = 2 (q.xyz × v);  v' = v + w t + q.xyz × t
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  const x = v.x + q.w * tx + (q.y * tz - q.z * ty);
  const y = v.y + q.w * ty + (q.z * tx - q.x * tz);
  const z = v.z + q.w * tz + (q.x * ty - q.y * tx);
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

/** out = q⁻¹ · v · q : turns a world-frame vector into a body-frame one. */
export function inverseRotateVec(out: Vec3, q: Quat, v: Vec3): Vec3 {
  const c = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  return rotateVec(out, c, v);
}

/** out = a · b (apply b first, then a). out may alias a or b. */
export function multiplyQuat(out: Quat, a: Quat, b: Quat): Quat {
  const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
  const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
  const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
  const w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
  out.x = x;
  out.y = y;
  out.z = z;
  out.w = w;
  return out;
}

export function normalizeQuat(q: Quat): Quat {
  const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) || 1;
  q.x /= l;
  q.y /= l;
  q.z /= l;
  q.w /= l;
  return q;
}

export function conjugateQuat(out: Quat, q: Quat): Quat {
  out.x = -q.x;
  out.y = -q.y;
  out.z = -q.z;
  out.w = q.w;
  return out;
}

export function quatFromAxisAngle(out: Quat, ax: number, ay: number, az: number, angle: number): Quat {
  const h = angle / 2;
  const s = Math.sin(h);
  out.x = ax * s;
  out.y = ay * s;
  out.z = az * s;
  out.w = Math.cos(h);
  return out;
}

/**
 * Rotate q by a body-frame angular velocity w (rad/s) for dt seconds:
 * q ← q · exp(w dt / 2). Exact for constant w over the step.
 */
export function integrateBodyRate(q: Quat, w: Vec3, dt: number, tmp: Quat): Quat {
  const rate = Math.sqrt(w.x * w.x + w.y * w.y + w.z * w.z);
  if (rate < 1e-12) return q;
  const angle = rate * dt;
  quatFromAxisAngle(tmp, w.x / rate, w.y / rate, w.z / rate, angle);
  multiplyQuat(q, q, tmp);
  return normalizeQuat(q);
}

/**
 * The rotation vector (axis × angle, radians) of q, taking the short way
 * round. Used to measure attitude error in Angle mode.
 */
export function rotationVector(out: Vec3, q: Quat): Vec3 {
  let { x, y, z, w } = q;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const s = Math.sqrt(x * x + y * y + z * z);
  if (s < 1e-9) {
    out.x = 2 * x;
    out.y = 2 * y;
    out.z = 2 * z;
    return out;
  }
  const angle = 2 * Math.atan2(s, w);
  out.x = (x / s) * angle;
  out.y = (y / s) * angle;
  out.z = (z / s) * angle;
  return out;
}

/** Heading-only rotation about world up; yaw 0 faces -z. */
export function quatFromYaw(out: Quat, yaw: number): Quat {
  return quatFromAxisAngle(out, 0, 1, 0, yaw);
}
