/**
 * Golden traces for the Unreal port: flies scripted scenarios through the web
 * game's own simulation (src/flight, src/game, src/world/collision) and writes
 * what happened to unreal/core-tests/traces/*.trace. The C++ core
 * (unreal/FPVMissions/Source/FpvCore) replays the same sticks and must end
 * up in the same place: same flight physics in both games.
 *
 *   npm run traces
 *
 * Format (plain text, one record per line):
 *   header lines (key values…), then `every N`, then rows:
 *   row k throttle roll pitch yaw arm | state after k·N steps …
 * The sticks on a row are held for the next N steps.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RATE_PRESETS, type Toughness, cloneConfig } from '../src/flight/config';
import type { FlightMode, Sticks } from '../src/flight/controller';
import { Drone } from '../src/game/drone';
import { type AABB, CollisionWorld, Foliage, type SoftZone, box, turn } from '../src/world/collision';

interface Key {
  /** Time this key starts, seconds. Sticks are held until the next key. */
  t: number;
  throttle: number;
  roll?: number;
  pitch?: number;
  yaw?: number;
  arm: boolean;
}

interface Scenario {
  name: string;
  mode: FlightMode;
  rates: 'soft' | 'radio';
  toughness: Toughness;
  drain?: boolean;
  /** mAh already taken out of the pack at the start. */
  spent?: number;
  start: { x: number; y: number; z: number; yaw: number };
  boxes?: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; turn?: [number, number, number] }[];
  soft?: SoftZone[];
  seconds: number;
  keys: Key[];
}

const EVERY = 50; // rows every 0.1 s at 500 Hz

const HOVER = 0.3; // a little under the keyboard's ~35% hover with drag; scenarios add to it

const SCENARIOS: Scenario[] = [
  {
    name: 'angle_roam',
    mode: 'angle',
    rates: 'soft',
    toughness: 'normal',
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    seconds: 12,
    keys: [
      { t: 0, throttle: 0, arm: false },
      { t: 0.2, throttle: 0, arm: true },
      { t: 0.5, throttle: 0.55, arm: true },
      { t: 1.5, throttle: HOVER + 0.05, arm: true },
      { t: 2, throttle: HOVER + 0.08, pitch: 0.6, arm: true },
      { t: 4, throttle: HOVER + 0.06, pitch: 0.3, roll: 0.5, yaw: 0.4, arm: true },
      { t: 6, throttle: HOVER + 0.04, pitch: -0.5, roll: -0.3, arm: true },
      { t: 7.5, throttle: HOVER, yaw: -1, arm: true },
      { t: 8.5, throttle: HOVER - 0.08, arm: true },
      { t: 11, throttle: 0, arm: false },
    ],
  },
  {
    name: 'acro_flips',
    mode: 'acro',
    rates: 'radio',
    toughness: 'normal',
    start: { x: 0, y: 0, z: 0, yaw: 0.7 },
    seconds: 8,
    keys: [
      { t: 0.1, throttle: 0, arm: true },
      { t: 0.3, throttle: 0.9, arm: true },
      { t: 1.3, throttle: 0.15, pitch: -1, arm: true },
      { t: 1.85, throttle: 0.4, arm: true },
      { t: 2.2, throttle: 0.15, roll: 1, arm: true },
      { t: 2.75, throttle: 0.45, arm: true },
      { t: 3.2, throttle: 0.4, yaw: 1, roll: 0.2, arm: true },
      { t: 4, throttle: 1, pitch: 0.3, arm: true },
      { t: 4.6, throttle: 0, roll: -0.8, pitch: 0.5, arm: true },
      { t: 5.4, throttle: 0.6, arm: true },
      { t: 6, throttle: 0.33, roll: 0.1, arm: true },
    ],
  },
  {
    name: 'wall_crash_continue',
    mode: 'angle',
    rates: 'soft',
    toughness: 'normal',
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    boxes: [{ x0: -10, y0: 0, z0: -16, x1: 10, y1: 30, z1: -15 }],
    seconds: 10,
    keys: [
      { t: 0.1, throttle: 0, arm: true },
      { t: 0.3, throttle: 0.5, arm: true },
      { t: 0.8, throttle: 0.42, pitch: 1, arm: true },
      { t: 5, throttle: 0, arm: false }, // disarm after the crash: continue from just before it
      { t: 5.5, throttle: 0, arm: true },
      { t: 6, throttle: 0.45, pitch: -0.4, arm: true },
      { t: 8, throttle: 0.3, arm: true },
    ],
  },
  {
    name: 'scrape_and_land',
    mode: 'angle',
    rates: 'soft',
    toughness: 'hard',
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    boxes: [
      { x0: -3, y0: 0, z0: -2, x1: 3, y1: 20, z1: 2, turn: [9.5, -12, 0.5] },
      { x0: -4, y0: 0, z0: -4, x1: 4, y1: 2, z1: 4, turn: [2.5, -30, -0.3] },
    ],
    seconds: 12,
    keys: [
      { t: 0.1, throttle: 0, arm: true },
      { t: 0.3, throttle: 0.5, arm: true },
      { t: 1, throttle: HOVER + 0.05, pitch: 0.35, roll: 0.25, arm: true },
      { t: 4, throttle: HOVER + 0.03, pitch: 0.3, roll: -0.35, arm: true },
      { t: 6.5, throttle: HOVER - 0.05, pitch: 0.2, arm: true },
      { t: 8, throttle: HOVER - 0.12, arm: true },
      { t: 10.5, throttle: 0, arm: false },
    ],
  },
  {
    name: 'punch_dead_battery',
    mode: 'acro',
    rates: 'radio',
    toughness: 'normal',
    spent: 1210,
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    seconds: 14,
    keys: [
      { t: 0.1, throttle: 0, arm: true },
      { t: 0.3, throttle: 1, arm: true },
      { t: 1.3, throttle: 0.3, arm: true },
      { t: 2.3, throttle: 1, arm: true },
      { t: 3.3, throttle: 0.35, arm: true },
      { t: 4, throttle: 1, arm: true },
      { t: 6, throttle: 0.5, arm: true },
    ],
  },
  {
    name: 'turtle_easy',
    mode: 'acro',
    rates: 'radio',
    toughness: 'easy',
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    seconds: 5,
    keys: [
      { t: 0.1, throttle: 0, arm: true },
      { t: 0.3, throttle: 0.55, arm: true },
      { t: 0.5, throttle: 0, roll: 1, arm: true },
      { t: 0.75, throttle: 0, arm: true },
    ],
  },
  {
    name: 'leaves_and_wire',
    mode: 'angle',
    rates: 'soft',
    toughness: 'normal',
    drain: false,
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    soft: [
      { x: 0.5, y: 15.5, z: -13.5, rx: 3, ry: 2.5 },
      { x: -8, y: 20.1, z: -23.6, rx: 0.4, ry: 0.4, to: { x: 8, y: 20.5, z: -23.6 } },
    ],
    seconds: 9,
    keys: [
      { t: 0.1, throttle: 0, arm: true },
      { t: 0.3, throttle: 0.5, arm: true },
      { t: 0.7, throttle: 0.37, pitch: 0.35, arm: true },
      { t: 6, throttle: 0.34, pitch: -0.3, arm: true },
    ],
  },
];

function run(sc: Scenario): string {
  const cfg = cloneConfig();
  cfg.profile = RATE_PRESETS[sc.rates];
  const boxes: AABB[] = (sc.boxes ?? []).map((b) => {
    const a = box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    if (b.turn) a.turn = turn(b.turn[0], b.turn[1], b.turn[2]);
    return a;
  });
  const world = new CollisionWorld(boxes);
  if (sc.soft) world.foliage = new Foliage(sc.soft);
  const drone = new Drone(cfg);
  drone.mode = sc.mode;
  drone.toughness = sc.toughness;
  drone.battery.drain = sc.drain !== false;
  drone.reset(sc.start, sc.start.yaw);
  if (sc.spent) {
    (drone.battery as unknown as { spent: number }).spent = sc.spent;
    drone.battery.voltage = drone.battery.restingVoltage;
  }

  const n = (v: number): string => (Number.isInteger(v) ? String(v) : v.toPrecision(17));
  const lines: string[] = [
    `scenario ${sc.name}`,
    `mode ${sc.mode}`,
    `rates ${sc.rates}`,
    `toughness ${sc.toughness}`,
    `drain ${sc.drain === false ? 0 : 1}`,
    `spent ${n(sc.spent ?? 0)}`,
    `start ${n(sc.start.x)} ${n(sc.start.y)} ${n(sc.start.z)} ${n(sc.start.yaw)}`,
  ];
  for (const b of sc.boxes ?? []) {
    const t = b.turn ? ` ${n(b.turn[0])} ${n(b.turn[1])} ${n(b.turn[2])}` : '';
    lines.push(`box ${n(b.x0)} ${n(b.y0)} ${n(b.z0)} ${n(b.x1)} ${n(b.y1)} ${n(b.z1)}${t}`);
  }
  for (const z of sc.soft ?? []) {
    const t = z.to ? ` ${n(z.to.x)} ${n(z.to.y)} ${n(z.to.z)}` : '';
    lines.push(`soft ${n(z.x)} ${n(z.y)} ${n(z.z)} ${n(z.rx)} ${n(z.ry)}${t}`);
  }
  lines.push(`every ${EVERY}`);
  lines.push(
    'columns k throttle roll pitch yaw arm | px py pz vx vy vz qx qy qz qw wx wy wz m0 m1 m2 m3 volts amps mah g armed crashed powerLost upsideDown',
  );

  const dt = 1 / cfg.physicsHz;
  let maxLeaves = 0;
  let contactSteps = 0;
  const probe: { nx: number; ny: number; nz: number; depth: number }[] = [];
  const rows = Math.round((sc.seconds * cfg.physicsHz) / EVERY);
  const sticks: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  for (let k = 0; k <= rows; k++) {
    const t = (k * EVERY) / cfg.physicsHz;
    let key = sc.keys[0];
    for (const c of sc.keys) if (c.t <= t + 1e-9) key = c;
    sticks.throttle = key.throttle;
    sticks.roll = key.roll ?? 0;
    sticks.pitch = key.pitch ?? 0;
    sticks.yaw = key.yaw ?? 0;
    const s = drone.state;
    const b = drone.battery;
    const state = [s.p.x, s.p.y, s.p.z, s.v.x, s.v.y, s.v.z, s.q.x, s.q.y, s.q.z, s.q.w, s.w.x, s.w.y, s.w.z, ...s.motor, b.voltage, b.current, b.used, drone.gForce];
    const flags = [drone.armed, drone.crashed, drone.powerLost, drone.upsideDown].map((f) => (f ? 1 : 0));
    lines.push(`row ${k} ${n(sticks.throttle)} ${n(sticks.roll)} ${n(sticks.pitch)} ${n(sticks.yaw)} ${key.arm ? 1 : 0} | ${state.map(n).join(' ')} ${flags.join(' ')}`);
    if (k === rows) break;
    for (let i = 0; i < EVERY; i++) {
      drone.step(dt, sticks, key.arm, world);
      maxLeaves = Math.max(maxLeaves, world.foliageAt(drone.state.p));
      if (world.sphereContacts(drone.state.p, cfg.quad.radius + 0.01, probe) > 0 && drone.state.p.y > 0.2) contactSteps++;
      // as the game loop does: disarming after a crash continues from just before it
      if (drone.wantsContinue) drone.continueHere(world, sc.start, sc.start.yaw);
    }
  }
  console.log(`${sc.name}: deepest in leaves ${maxLeaves.toFixed(2)}, steps touching a box ${contactSteps}`);
  return lines.join('\n') + '\n';
}

// run from the repo root (npm run traces)
const out = join(process.cwd(), 'unreal', 'core-tests', 'traces');
mkdirSync(out, { recursive: true });
for (const sc of SCENARIOS) {
  writeFileSync(join(out, `${sc.name}.trace`), run(sc));
  console.log(`wrote ${sc.name}.trace`);
}
