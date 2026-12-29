import type { FlightConfig, Toughness } from '../flight/config';
import { FlightController, type FlightMode, type Sticks } from '../flight/controller';
import { type Vec3, copyQuat, copyVec, quat, quatFromYaw, rotateVec, vec3 } from '../flight/math';
import { type QuadState, createQuadState, stepQuad } from '../flight/quad';
import type { CollisionWorld, Contact } from '../world/collision';
import { Battery } from './battery';

export type ArmBlock = 'none' | 'throttle' | 'switch' | 'battery';

/**
 * One drone in the game: flight model + flight controller + arming + crashes.
 * The player and (later) every bot use this same class.
 */
interface SafePoint extends Vec3 {
  yaw: number;
  /** Simulation time it was recorded. */
  t: number;
}

/** Fastest a soft bump (a delivery drone in the parcel game) pushes the quad away, m/s. */
export const GENTLE_BUMP = 1.5;

/** Safe points kept: 4 s of flying, enough to look back past a slow climb up the stairs. */
const TRAIL = 16;

export class Drone {
  readonly state: QuadState = createQuadState();
  /** State before the last physics step, for smooth drawing between steps. */
  readonly prevP = vec3();
  readonly prevQ = quat();
  readonly controller: FlightController;

  armed = false;
  crashed = false;
  /** Why the last arm request was refused (shown on the OSD). */
  armBlock: ArmBlock = 'none';
  /** Seconds since the drone was last armed (flight timer). */
  flightTime = 0;
  /** How easily it crashes (the Crashes setting). */
  toughness: Toughness = 'normal';
  /** Easy only: it lay upside down too long and disarmed (not a crash, but it needs a continue). */
  upsideDown = false;
  /** Set when the pilot disarms after a crash: put the quad back where it crashed. */
  wantsContinue = false;
  /** The flight pack: voltage, current and mAh, driven by the motors. */
  readonly battery = new Battery();
  /** The battery died in the air: motors off, and it crashes on whatever it hits first. */
  powerLost = false;
  /** What the accelerometer feels, in g (1 sitting still), smoothed. */
  gForce = 1;

  /** Recent places it flew through with room around it, to continue from after a crash. */
  private readonly trail: SafePoint[] = [];
  private trailTimer = 0;
  private time = 0;
  private downTime = -Infinity;
  private turtle = 0;

  /** Was it in a tree's leaves on the last step (so entering them can be a crash)? */
  private inLeaves = false;
  /** Repeatable random numbers for the shaking in the leaves. */
  private shakeSeed = 0x9e3779b9;

  private lastArmSwitch = false;
  private needsSwitchCycle = false;
  private readonly contacts: Contact[] = [];
  private readonly up = vec3();
  private readonly lastV = vec3();

  constructor(private readonly cfg: FlightConfig) {
    this.controller = new FlightController(cfg);
  }

  /** Crashed, or (Easy) disarmed upside down: waiting for a continue or a reset. */
  get down(): boolean {
    return this.crashed || this.upsideDown;
  }

  get mode(): FlightMode {
    return this.controller.mode;
  }
  set mode(m: FlightMode) {
    this.controller.mode = m;
  }

  /**
   * Put the drone at `pos` (its middle: on the floor, that is the floor's
   * height plus its radius), facing `yaw` (0 = -z), disarmed. The village is
   * on a hillside, so a floor can be below 0: the height is used as given.
   */
  reset(pos: Vec3, yaw: number): void {
    const s = this.state;
    copyVec(s.p, pos);
    s.v.x = s.v.y = s.v.z = 0;
    s.w.x = s.w.y = s.w.z = 0;
    quatFromYaw(s.q, yaw);
    s.motor[0] = s.motor[1] = s.motor[2] = s.motor[3] = 0;
    copyVec(this.prevP, s.p);
    copyQuat(this.prevQ, s.q);
    this.armed = false;
    this.crashed = false;
    this.upsideDown = false;
    this.powerLost = false;
    this.wantsContinue = false;
    this.armBlock = 'none';
    this.flightTime = 0;
    this.turtle = 0;
    this.inLeaves = false;
    this.trail.length = 0;
    this.trailTimer = 0;
    // a radio's arm switch may still be on after a reset: make the pilot flip it
    this.needsSwitchCycle = this.lastArmSwitch;
    this.controller.reset();
  }

  /**
   * Put the quad back on the floor just before where it crashed, upright,
   * disarmed and facing the way it was flying. Uses the newest safe point
   * from at least half a second before the crash (the newest one if it never
   * crashed), dropped onto whatever is below it: there, or the nearest
   * level spot a few metres round it, so it doesn't slide or roll down a
   * slope, and turned to where the way is open (`findLevel`; the bots just
   * drop straight down). With no safe point at all it goes to `start`.
   */
  continueHere(world: CollisionWorld, start: Vec3, startYaw: number, findLevel = true): void {
    // after the battery died you'd put in a fresh one before flying on
    if (this.battery.dead) this.battery.plugIn();
    const limit = this.down ? this.downTime - 0.5 : Infinity;
    let pick: SafePoint | undefined;
    for (let i = this.trail.length - 1; i >= 0 && !pick; i--) if (this.trail[i].t <= limit) pick = this.trail[i];
    pick ??= this.trail[0];
    if (!pick) {
      this.reset(start, startYaw);
      return;
    }
    const r = this.cfg.quad.radius;
    const at = findLevel ? this.landing(world, pick, r) : { x: pick.x, y: world.floorBelow(pick, r), z: pick.z, yaw: pick.yaw };
    const yaw = findLevel ? openWay(world, at, at.yaw) : at.yaw;
    this.reset(at, yaw);
    // crash again straight away and you come back here
    this.trail.push({ x: at.x, y: at.y, z: at.z, yaw, t: this.time });
  }

  /**
   * Where to go on from a safe point, and facing which way. Under a roof the
   * floor it was flying over counts: over a stairwell the floor below may be
   * the cellar's, two storeys down, so then another safe point near it is
   * used that has a floor close under it: a newer one (it got upstairs), or
   * else an older one (the hall it climbed from). In a hall as high as the
   * bell tower there is none: straight down.
   */
  private landing(world: CollisionWorld, pick: SafePoint, r: number): Vec3 & { yaw: number } {
    if (underRoof(world, pick)) {
      const i = this.trail.indexOf(pick);
      for (const p of [...this.trail.slice(i), ...this.trail.slice(0, i).reverse()]) {
        if (Math.hypot(p.x - pick.x, p.z - pick.z) > INDOORS.back) break;
        if (p !== pick && p.y - world.floorBelow(p, r, INDOORS.drop) > INDOORS.drop) continue;
        const at = underRoof(world, p) ? levelSpot(world, p, r, true) : null;
        if (at) return { ...at, yaw: p.yaw };
      }
      // it hung in the stairwell all along: look over the rail for the floor beside it
      for (let up = 0.3; up <= INDOORS.rail; up += 0.3) {
        const over = { x: pick.x, y: pick.y + up, z: pick.z };
        if (world.sphereContacts(over, r + 0.1, this.contacts, false) > 0) break;
        const at = levelSpot(world, over, r, true);
        if (at) return { ...at, yaw: pick.yaw };
      }
    }
    return { ...(levelSpot(world, pick, r) ?? { x: pick.x, y: world.floorBelow(pick, r), z: pick.z }), yaw: pick.yaw };
  }

  /** Remember where it is every quarter second while flying with room around it. */
  private updateTrail(dt: number, world: CollisionWorld): void {
    if (!this.armed || this.down) return;
    this.trailTimer += dt;
    if (this.trailTimer < 0.25) return;
    this.trailTimer = 0;
    const s = this.state;
    if (world.foliageAt(s.p) > 0) return;
    if (world.sphereContacts(s.p, 0.6, this.contacts) > 0) {
      // on a staircase or in a small room there is never that much room: a tighter spot is remembered
      // when the last good one is a few metres back (or it would put you out in the street)
      const last = this.trail[this.trail.length - 1];
      const near = last !== undefined && Math.hypot(last.x - s.p.x, last.y - s.p.y, last.z - s.p.z) < 2;
      if (near || world.sphereContacts(s.p, 0.28, this.contacts) > 0) return;
    }
    let yaw: number;
    if (Math.hypot(s.v.x, s.v.z) > 1) {
      yaw = Math.atan2(-s.v.x, -s.v.z);
    } else {
      rotateVec(this.up, s.q, { x: 0, y: 0, z: -1 });
      yaw = Math.atan2(-this.up.x, -this.up.z);
    }
    this.trail.push({ x: s.p.x, y: s.p.y, z: s.p.z, yaw, t: this.time });
    if (this.trail.length > TRAIL) this.trail.shift();
  }

  /** Arm switch handling, like Betaflight: arm only with throttle low. */
  private updateArming(armSwitch: boolean, throttle: number): void {
    if (!armSwitch) {
      // switching off after a crash means "put me back and let me fly on"
      if (this.down && this.lastArmSwitch) this.wantsContinue = true;
      this.armed = false;
      this.needsSwitchCycle = false;
      this.armBlock = 'none';
    } else if (!this.armed && !this.down) {
      if (this.battery.dead) this.armBlock = 'battery';
      else if (this.needsSwitchCycle) this.armBlock = 'switch';
      else if (throttle > 0.05) this.armBlock = 'throttle';
      else {
        this.armed = true;
        this.armBlock = 'none';
        this.flightTime = 0;
      }
    }
    this.lastArmSwitch = armSwitch;
  }

  step(dt: number, sticks: Sticks, armSwitch: boolean, world: CollisionWorld): void {
    const s = this.state;
    copyVec(this.prevP, s.p);
    copyQuat(this.prevQ, s.q);
    copyVec(this.lastV, s.v);

    this.updateArming(armSwitch, sticks.throttle);
    const cmd = this.controller.update(s, sticks, this.armed, dt);
    stepQuad(s, cmd, this.cfg.quad, this.cfg.gravity, dt, this.battery.powerScale);
    if (this.armed) this.flightTime += dt;
    this.time += dt;

    this.collide(dt, world);
    this.brush(dt, world);
    this.updateTrail(dt, world);
    this.battery.step(dt, s.motor, this.armed);
    if (this.battery.dead && this.armed) this.losePower();
    this.updateGForce(dt);
  }

  /** Accelerometer: acceleration plus gravity (so 1 g at rest), filtered like the FC's ~20 Hz. */
  private updateGForce(dt: number): void {
    const s = this.state;
    const g = this.cfg.gravity;
    const ax = (s.v.x - this.lastV.x) / dt;
    const ay = (s.v.y - this.lastV.y) / dt + g;
    const az = (s.v.z - this.lastV.z) / dt;
    const now = Math.hypot(ax, ay, az) / g;
    this.gForce += (now - this.gForce) * (1 - Math.exp(-dt / 0.05));
  }

  /**
   * Inside a tree's leaves: they slow the quad hard and knock it about, more
   * the deeper it is. Entering them much faster than the crash speed (×
   * leaves.crashFactor) is a crash, like hitting a wall.
   */
  private brush(dt: number, world: CollisionWorld): void {
    const s = this.state;
    const d = world.foliageAt(s.p);
    if (d <= 0) {
      this.inLeaves = false;
      return;
    }
    const leaves = this.cfg.leaves;
    const speed = Math.hypot(s.v.x, s.v.y, s.v.z);
    if (!this.inLeaves && !this.down && speed > this.cfg.crashSpeeds[this.toughness] * leaves.crashFactor) this.crash();
    this.inLeaves = true;
    const k = Math.exp(-leaves.drag * d * dt);
    s.v.x *= k;
    s.v.y *= k;
    s.v.z *= k;
    const kick = leaves.shake * d * Math.min(1, speed / 4) * dt;
    s.w.x += (this.shake() - 0.5) * 2 * kick;
    s.w.y += (this.shake() - 0.5) * 2 * kick;
    s.w.z += (this.shake() - 0.5) * 2 * kick;
  }

  private shake(): number {
    let t = (this.shakeSeed = (this.shakeSeed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private collide(dt: number, world: CollisionWorld): void {
    const s = this.state;
    const n = world.sphereContacts(s.p, this.cfg.quad.radius, this.contacts);
    if (n === 0) {
      this.turtle = 0;
      return;
    }
    rotateVec(this.up, s.q, { x: 0, y: 1, z: 0 });
    const crashSpeed = this.cfg.crashSpeeds[this.toughness];
    let onBack = false;
    for (let i = 0; i < n; i++) {
      const c = this.contacts[i];
      // speeds measured against what it touches (a moving car's own speed counts too)
      s.v.x -= c.vx;
      s.v.y -= c.vy;
      s.v.z -= c.vz;
      const into = s.v.x * c.nx + s.v.y * c.ny + s.v.z * c.nz; // < 0 means moving into it
      const isFloor = c.ny > 0.7;
      // only the speed straight into the surface counts: scrapes and skids never crash.
      // Falling with a dead battery, the first thing it hits ends the flight.
      if (!this.crashed && !c.gentle && (-into > crashSpeed || this.powerLost)) this.crash();
      if (isFloor && this.up.y < 0) onBack = true;
      // sitting disarmed (after a reset or a continue, before arming) on ground no steeper than about 30°:
      // it grips like a real quad on grass. A crash still tumbles and slides as it always did.
      const resting = c.ny > REST.ny && !this.armed && !this.crashed;
      // push out, and bounce off a real hit (resting contact just stops); resting, straight up, so it doesn't creep downhill
      if (resting) {
        s.p.y += c.depth / c.ny;
      } else {
        s.p.x += c.nx * c.depth;
        s.p.y += c.ny * c.depth;
        s.p.z += c.nz * c.depth;
      }
      if (into < 0 && c.gentle) {
        // a soft bump: stop the speed into it, and float off gently (never faster than GENTLE_BUMP)
        const away = Math.min(GENTLE_BUMP, -into * this.cfg.bounce.wall);
        s.v.x += c.nx * (away - into);
        s.v.y += c.ny * (away - into);
        s.v.z += c.nz * (away - into);
      } else if (into < 0) {
        const e = -into > 1 ? (isFloor ? this.cfg.bounce.floor : this.cfg.bounce.wall) : 0;
        s.v.x -= c.nx * into * (1 + e);
        s.v.y -= c.ny * into * (1 + e);
        s.v.z -= c.nz * into * (1 + e);
      }
      // friction along the surface: only on the floor, or while pushing into a wall
      // (otherwise a crashed quad would stick to walls instead of dropping)
      if (!isFloor && into >= 0) {
        s.v.x += c.vx;
        s.v.y += c.vy;
        s.v.z += c.vz;
        continue;
      }
      const grip = this.crashed || (isFloor && !this.armed) ? 10 : 2;
      const f = Math.exp(-grip * dt);
      const vn = s.v.x * c.nx + s.v.y * c.ny + s.v.z * c.nz;
      s.v.x = (s.v.x - c.nx * vn) * f + c.nx * vn;
      s.v.y = (s.v.y - c.ny * vn) * f + c.ny * vn;
      s.v.z = (s.v.z - c.nz * vn) * f + c.nz * vn;
      if (resting) {
        // nearly still: it stays put (only the speed away from the ground is kept)
        const tx = s.v.x - c.nx * vn;
        const ty = s.v.y - c.ny * vn;
        const tz = s.v.z - c.nz * vn;
        if (Math.hypot(tx, ty, tz) < REST.speed) {
          const away = Math.max(0, vn);
          s.v.x = c.nx * away;
          s.v.y = c.ny * away;
          s.v.z = c.nz * away;
        }
      }
      if (isFloor && !this.armed) {
        const k = Math.exp(-12 * dt);
        s.w.x *= k;
        s.w.y *= k;
        s.w.z *= k;
      }
      s.v.x += c.vx;
      s.v.y += c.vy;
      s.v.z += c.vz;
    }

    // lying on its back with the motors armed: after a moment that is the end of the flight
    this.turtle = onBack && this.armed ? this.turtle + dt : 0;
    if (this.turtle > this.cfg.turtleTime) {
      this.turtle = 0;
      if (this.toughness === 'easy') {
        this.upsideDown = true;
        this.downTime = this.time;
        this.armed = false;
        this.needsSwitchCycle = true;
        this.controller.reset();
      } else {
        this.crash();
      }
    }
  }

  /** Like a real quad when the pack gives out: the motors stop and it drops. */
  private losePower(): void {
    this.powerLost = true;
    this.armed = false;
    this.needsSwitchCycle = true;
    this.controller.reset();
    const m = this.state.motor;
    m[0] = m[1] = m[2] = m[3] = 0;
  }

  crash(): void {
    this.downTime = this.time;
    this.crashed = true;
    this.armed = false;
    this.needsSwitchCycle = true;
    this.controller.reset();
  }
}

/** A quad sitting on the ground holds still on slopes up to about 30° (ny = cos 30°) once slower than `speed`, m/s. */
export const REST = { ny: 0.87, speed: 0.3 };

/** How far round a continue spot to look for level ground, m, and how uneven it may be (height change over LEVEL.span), m. */
export const LEVEL = { rings: [0, 0.5, 1, 1.5, 2, 3, 4, 5], span: 0.25, uneven: 0.05 };

/** Indoors: how far up a roof counts, how far down the floor may be (a storey is 3.2), how far across to look, how far back along the way it came, how far up to look over a rail, and how far a floor goes on at least one way of each two (a window sill does not), m. */
const INDOORS = { roof: 6, drop: 3, across: 3, back: 6, rail: 1.5, wide: 0.45 };

/**
 * Where to put the quad down near p: dropped straight onto whatever is below
 * p if that is level, or else onto the nearest level spot round it that p
 * can see straight across (clear of walls and leaves at p's height, so never
 * behind a wall or inside a house), with nothing beside it touching it. With
 * `indoors`, only onto the same storey's floor and under a roof (not out
 * through a window, nor on its sill). Null if nothing near is level.
 */
export function levelSpot(world: CollisionWorld, p: Vec3, r: number, indoors = false): Vec3 | null {
  const L = LEVEL;
  const out: Contact[] = [];
  const drop = indoors ? INDOORS.drop : Infinity;
  for (const ring of L.rings) {
    if (indoors && ring > INDOORS.across) break;
    const n = ring === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * ring) / 0.5));
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const q = { x: p.x + ring * Math.sin(a), y: p.y, z: p.z + ring * Math.cos(a) };
      if (ring > 0 && !clearLine(world, p, q, r + 0.1, out)) continue;
      const y = world.floorBelow(q, r, drop);
      if (p.y - y > drop) continue;
      if (world.sphereContacts({ x: q.x, y: y + 0.03, z: q.z }, r, out, false) > 0) continue;
      let level = true;
      for (const [ox, oz] of [[L.span, 0], [-L.span, 0], [0, L.span], [0, -L.span]]) {
        if (Math.abs(world.floorBelow({ x: q.x + ox, y: q.y, z: q.z + oz }, r, drop) - y) > L.uneven) {
          level = false;
          break;
        }
      }
      const goesOn = (ox: number, oz: number): boolean => Math.abs(world.floorBelow({ x: q.x + ox, y: q.y, z: q.z + oz }, r, drop) - y) <= L.uneven;
      const w = INDOORS.wide;
      if (level && (!indoors || (underRoof(world, q) && (goesOn(w, 0) || goesOn(-w, 0)) && (goesOn(0, w) || goesOn(0, -w))))) return { x: q.x, y, z: q.z };
    }
  }
  return null;
}

/** Is there something solid over p (a ceiling, a deck)? */
function underRoof(world: CollisionWorld, p: Vec3): boolean {
  const out: Contact[] = [];
  for (let up = 0.2; up <= INDOORS.roof; up += 0.2) if (world.sphereContacts({ x: p.x, y: p.y + up, z: p.z }, 0.15, out, false) > 0) return true;
  return false;
}

/** The way to face at p: `yaw`, unless something is close ahead there; then the nearest turn with room to fly off. */
function openWay(world: CollisionWorld, p: Vec3, yaw: number): number {
  const out: Contact[] = [];
  const room = (turn: number): number => {
    const q = { x: 0, y: p.y + 0.3, z: 0 };
    for (let d = 0.1; d <= 1.5; d += 0.1) {
      q.x = p.x - Math.sin(yaw + turn) * d;
      q.z = p.z - Math.cos(yaw + turn) * d;
      if (world.sphereContacts(q, 0.1, out, false) > 0 || world.foliageAt(q) > 0) return d;
    }
    return Infinity;
  };
  const ahead = room(0);
  if (ahead > 1) return yaw;
  let best = 0;
  let most = ahead;
  for (const eighths of [1, -1, 2, -2, 3, -3, 4]) {
    const turn = (eighths * Math.PI) / 4;
    const clear = room(turn);
    if (clear > most) [best, most] = [turn, clear];
    if (most === Infinity) break;
  }
  return yaw + best;
}

/** Is the straight line from a to b (level) clear for a sphere of radius r: no walls, no leaves? */
function clearLine(world: CollisionWorld, a: Vec3, b: Vec3, r: number, out: Contact[]): boolean {
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(L / 0.25));
  const q = { x: 0, y: a.y, z: 0 };
  for (let k = 1; k <= n; k++) {
    q.x = a.x + ((b.x - a.x) * k) / n;
    q.z = a.z + ((b.z - a.z) * k) / n;
    if (world.sphereContacts(q, r, out, false) > 0 || world.foliageAt(q) > 0) return false;
  }
  return true;
}
