import { cloneConfig, RATE_PRESETS } from '../../flight/config';
import type { Vec3 } from '../../flight/math';
import { Autopilot, botProfile } from '../../game/bots/autopilot';
import { Drone } from '../../game/drone';
import type { CollisionWorld } from '../collision';

/** The pilot of the tests: how far his hands wander off the line, m, his tilt, and how long he tries, s. */
const PILOT = { wander: 0.12, tilt: 45, stuck: 4 };
const DT = 1 / 500;
/** The way is followed in steps of this, m. */
const STEP = 0.1;
const IDLE = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };

const away = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * Flies a way through the village as a player would: the real flight model in
 * Angle mode, about `speed` m/s on the straights and slower round corners,
 * never quite on the line. Returns what went wrong and where, or null when it
 * got to the end. (`seed`: which small mistakes it makes.)
 */
export function flyWay(world: CollisionWorld, way: readonly Vec3[], speed: number, seed: number): { what: 'crashed' | 'stuck'; at: Vec3 } | null {
  let s = seed;
  const rand = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  const line: Vec3[] = [];
  for (let k = 0; k + 1 < way.length; k++) {
    const [p, q] = [way[k], way[k + 1]];
    const n = Math.max(1, Math.round(away(p, q) / STEP));
    for (let i = 0; i < n; i++) line.push({ x: p.x + ((q.x - p.x) * i) / n, y: p.y + ((q.y - p.y) * i) / n, z: p.z + ((q.z - p.z) * i) / n });
  }
  line.push(way[way.length - 1]);
  const end = line.length - 1;
  const along = (i: number): Vec3 => line[Math.max(0, Math.min(end, i))];

  // how fast to take each bit: slower in a bend or straight up and down, and braking in time for it
  const pace = line.map((p, i) => {
    const [a, b] = [along(i - 5), along(i + 5)];
    const [u, w] = [away(p, a), away(b, p)];
    if (u < 1e-6 || w < 1e-6) return speed;
    const straight = ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y) + (p.z - a.z) * (b.z - p.z)) / (u * w);
    const bend = straight > 0.97 ? 1 : straight > 0.8 ? 0.7 : straight > 0.3 ? 0.45 : 0.3;
    return Math.max(1.2, speed * bend * (Math.abs(b.y - p.y) / w > 0.8 ? 0.5 : 1));
  });
  for (let i = end - 1; i >= 0; i--) pace[i] = Math.min(pace[i], Math.sqrt(pace[i + 1] ** 2 + 2 * 2.5 * STEP));

  const drone = new Drone(cloneConfig());
  drone.mode = 'angle';
  drone.controller.profile = botProfile(RATE_PRESETS.soft, PILOT.tilt);
  const hands = new Autopilot(cloneConfig(), { kv: 4, kvUp: 5, kYaw: 2.5 });
  const sticks = { ...IDLE, arm: true };
  const heading = (i: number, now: number): number => {
    const [p, q] = [along(i), along(i + 10)];
    // (straight up or down it keeps facing the way it did)
    return Math.hypot(q.x - p.x, q.z - p.z) > 0.35 ? Math.atan2(p.x - q.x, p.z - q.z) : now;
  };
  let yaw = heading(0, 0);
  drone.reset(line[0], yaw);
  drone.step(DT, IDLE, false, world);
  drone.step(DT, IDLE, true, world);

  const p = drone.state.p;
  const off = { x: 0, y: 0, z: 0 };
  let i = 0;
  for (let waited = 0; waited < PILOT.stuck; waited += DT) {
    while (i < end && away(along(i + 1), p) < 1.2 && away(along(i + 1), p) <= away(along(i), p) + 0.02) {
      i++;
      waited = 0;
    }
    if (i > end - 3) return null;
    for (const c of ['x', 'y', 'z'] as const) {
      const drift = (rand() - 0.5) * 140 * PILOT.wander - off[c] * 1.2;
      off[c] = Math.max(-1.6 * PILOT.wander, Math.min(1.6 * PILOT.wander, off[c] + drift * DT));
    }
    const [near, next] = [along(i), along(i + 4)];
    const l = away(near, next);
    const want = (c: 'x' | 'y' | 'z'): number => ((next[c] - near[c]) / l) * pace[i] + (near[c] + off[c] - p[c]) * 2.5;
    yaw = heading(i, yaw);
    hands.fly(drone.state, { x: want('x'), y: want('y'), z: want('z') }, yaw, PILOT.tilt, DT, sticks);
    drone.step(DT, sticks, true, world);
    if (drone.crashed) return { what: 'crashed', at: { ...p } };
  }
  return { what: 'stuck', at: { ...p } };
}
