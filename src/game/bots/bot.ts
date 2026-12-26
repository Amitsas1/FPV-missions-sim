import { type FlightConfig, RATE_PRESETS, type Toughness } from '../../flight/config';
import { type Vec3, vec3 } from '../../flight/math';
import type { StickInput } from '../../input/types';
import type { CollisionWorld, Contact } from '../../world/collision';
import { Drone } from '../drone';
import { Autopilot, botProfile, headingOf } from './autopilot';
import type { NavGraph } from './navGraph';

/** How good a bot is. */
export interface BotSkill {
  /** Top speed, m/s. */
  speed: number;
  /** Angle-mode tilt at full stick, degrees (more tilt: faster turns and stops). */
  tilt: number;
  /** Seconds before it notices where its target went. */
  reaction: number;
  /** How far off it aims, m. */
  aim: number;
  /** 0..1: how keen it is to chase rather than run away. */
  aggression: number;
}

export type BotLevel = 'rookie' | 'pilot' | 'ace';

export const BOT_LEVELS: Record<BotLevel, BotSkill> = {
  rookie: { speed: 7, tilt: 25, reaction: 0.35, aim: 0.6, aggression: 0.4 },
  pilot: { speed: 11, tilt: 35, reaction: 0.2, aim: 0.35, aggression: 0.6 },
  ace: { speed: 16, tilt: 50, reaction: 0.08, aim: 0.15, aggression: 0.8 },
};

/** The Custom bot sliders (Settings → Missions). */
export interface CustomBot {
  /** Top speed, % of the player's quad (40–110). */
  speed: number;
  /** How hard they turn and change height, % (0–100). */
  agility: number;
  /** Hide (0: mostly dodge) to hunt (100: mostly chase), %. */
  aggression: number;
  /** Seconds before it notices where its target went (0.1–1). */
  reaction: number;
}

/** "100% of the player's quad": about how fast a good pilot flies through the village, m/s (72 km/h). */
export const PLAYER_SPEED = 20;

/** A bot's skill from the Custom sliders. Agility sets the tilt and how close it aims (Rookie-like at 0, Ace-like at 100). */
export function customSkill(c: CustomBot): BotSkill {
  const agility = Math.max(0, Math.min(1, c.agility / 100));
  return {
    speed: (PLAYER_SPEED * Math.max(40, Math.min(110, c.speed))) / 100,
    tilt: 20 + 35 * agility,
    reaction: Math.max(0.1, Math.min(1, c.reaction)),
    aim: 0.6 - 0.45 * agility,
    aggression: Math.max(0, Math.min(1, c.aggression / 100)),
  };
}

export const BOT = {
  /** Seconds lying crashed before it continues (like a pilot flipping the switch). */
  downTime: 2,
  /** How often the route is worked out again, s. */
  replan: 0.5,
  /** How often it looks for a shortcut along the route, s. */
  look: 0.1,
  /** Room kept from walls when checking a straight line, m. */
  sightRoom: 0.4,
  /** Fly straight at the target when it is in sight and nearer than this, m. */
  directRange: 45,
  /** Keeps this far from walls (pushes away inside it), m. */
  wallRoom: 0.9,
  /** Room checked ahead along its momentum, m. */
  probeRoom: 0.5,
  /** Slows to this before flying into leaves or a wire, m/s. */
  leafSpeed: 4,
  /** Gives up on a route after this long without getting closer, s. */
  stuckTime: 3,
};

/** Where along its stopping time it checks for trouble (shares of it). */
const LOOK_AHEAD = [0.15, 0.35, 0.6, 1];

type Phase = 'arming' | 'flying' | 'down';

/**
 * One computer pilot: a Drone of its own (the same flight model as the
 * player's), flown through the Autopilot in Angle mode. Tell it where to go
 * with `chase` (a target point and its velocity); it finds its way through
 * the village along the waypoint map, cuts corners where it can see
 * further, keeps off walls and continues after a crash.
 */
export class Bot {
  readonly drone: Drone;
  readonly sticks: StickInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false };
  /** Called when it is placed back after a crash (spawn protection). */
  onContinue: (() => void) | null = null;
  /** Wait on the ground, disarmed (before a game's GO). */
  hold = false;
  /** Share of its top speed it flies at (pass the ring: a bot with the ring flies a little slower). */
  pace = 1;

  private readonly pilot: Autopilot;
  private phase: Phase = 'arming';
  private armStep = 0;
  private downClock = 0;
  /** Where it crashed last. */
  private fell: Vec3 | null = null;
  private start = vec3();
  private startYaw = 0;

  // what it's after
  private readonly target = vec3();
  private readonly targetV = vec3();
  private hasTarget = false;
  private seenClock = 0;
  private readonly seen = vec3();
  private readonly seenV = vec3();
  private readonly aimOff = vec3();
  private aimClock = 0;

  // the route
  private path: number[] = [];
  private pathAt = 0;
  private planClock = 0;
  private lookClock = 0;
  private readonly carrot = vec3();
  private direct = false;
  private bestDist = Infinity;
  private stuckClock = 0;

  private readonly want = vec3();
  private readonly push = vec3();
  private readonly probe = vec3();
  private readonly fresh = vec3();
  private wantYaw = 0;
  private readonly contacts: Contact[] = [];

  constructor(
    private readonly cfg: FlightConfig,
    readonly skill: BotSkill,
    private readonly nav: NavGraph,
    private readonly world: CollisionWorld,
    private readonly rand: () => number = Math.random,
  ) {
    this.drone = new Drone(cfg);
    this.drone.mode = 'angle';
    this.drone.controller.profile = botProfile(RATE_PRESETS.soft, skill.tilt);
    this.drone.battery.drain = false;
    this.pilot = new Autopilot(cfg);
  }

  set toughness(t: Toughness) {
    this.drone.toughness = t;
  }

  get flying(): boolean {
    return this.phase === 'flying';
  }

  /** Put it on the ground at `pos`, facing `yaw`, ready to take off. */
  place(pos: Vec3, yaw: number): void {
    this.start = { ...pos };
    this.startYaw = yaw;
    this.drone.reset(pos, yaw);
    this.arm();
  }

  /** Where it wants to be, and how that place is moving. */
  chase(p: Vec3, v: Vec3 = { x: 0, y: 0, z: 0 }): void {
    this.target.x = p.x;
    this.target.y = p.y;
    this.target.z = p.z;
    this.targetV.x = v.x;
    this.targetV.y = v.y;
    this.targetV.z = v.z;
    if (!this.hasTarget) this.seenClock = Infinity;
    this.hasTarget = true;
  }

  private arm(): void {
    this.phase = 'arming';
    this.armStep = 0;
    this.pilot.reset();
    this.path = [];
    this.planClock = Infinity;
  }

  /** The bot's decisions, once a frame. */
  think(dt: number): void {
    const d = this.drone;
    if (this.phase === 'down') {
      this.downClock += dt;
      if (this.downClock >= BOT.downTime) {
        const p = d.state.p;
        const again = this.fell !== null && Math.hypot(p.x - this.fell.x, p.z - this.fell.z) < 2.5;
        this.fell = { x: p.x, y: p.y, z: p.z };
        const open = again ? this.nav.nearest(p)[0] : undefined;
        if (open === undefined) d.continueHere(this.world, this.start, this.startYaw, false);
        else {
          // twice in the same corner: it would only crash there again, so it starts from open air nearby
          const at = this.nav.point(open);
          d.reset({ x: at.x, y: this.world.floorBelow(at, this.cfg.quad.radius), z: at.z }, this.startYaw);
          this.fell = null;
        }
        this.arm();
        this.onContinue?.();
      }
      return;
    }
    if (d.down) {
      this.phase = 'down';
      this.downClock = 0;
      return;
    }
    if (this.phase !== 'flying') return;
    const p = d.state.p;

    // what it knows of its target: refreshed after its reaction time
    this.seenClock += dt;
    if (this.hasTarget && this.seenClock >= this.skill.reaction) {
      this.seenClock = 0;
      this.seen.x = this.target.x;
      this.seen.y = this.target.y;
      this.seen.z = this.target.z;
      this.seenV.x = this.targetV.x;
      this.seenV.y = this.targetV.y;
      this.seenV.z = this.targetV.z;
    }
    this.aimClock -= dt;
    if (this.aimClock <= 0) {
      this.aimClock = 0.8 + this.rand() * 0.6;
      const a = this.skill.aim;
      this.aimOff.x = (this.rand() * 2 - 1) * a;
      this.aimOff.y = (this.rand() * 2 - 1) * a * 0.5;
      this.aimOff.z = (this.rand() * 2 - 1) * a;
    }
    // aim ahead of a moving target, by about the time it takes to get there
    const dist = Math.hypot(this.seen.x - p.x, this.seen.y - p.y, this.seen.z - p.z);
    const lead = Math.min(1.2, dist / Math.max(3, this.skill.speed));
    const goal = {
      x: this.seen.x + this.seenV.x * lead + this.aimOff.x,
      y: this.seen.y + this.seenV.y * lead + this.aimOff.y,
      z: this.seen.z + this.seenV.z * lead + this.aimOff.z,
    };

    // getting nowhere? find a new way
    if (dist < this.bestDist - 1) {
      this.bestDist = dist;
      this.stuckClock = 0;
    } else {
      this.stuckClock += dt;
    }

    this.planClock += dt;
    this.lookClock += dt;
    if (this.planClock >= BOT.replan || this.stuckClock > BOT.stuckTime) {
      this.plan(goal, this.stuckClock > BOT.stuckTime);
      if (this.stuckClock > BOT.stuckTime) {
        this.stuckClock = 0;
        this.bestDist = dist;
      }
    }
    if (this.lookClock >= BOT.look) {
      this.lookClock = 0;
      this.pickCarrot(goal);
    }
    this.steer(goal, dt);
  }

  /** Work out the route to `goal` along the waypoint map. */
  private plan(goal: Vec3, fresh: boolean): void {
    this.planClock = 0;
    const p = this.drone.state.p;
    // carry on from the waypoint it's heading for, so it doesn't dither between two ways
    const ahead = this.path.length && !fresh ? this.path[this.pathAt] : -1;
    const from = ahead >= 0 && this.clear(p, this.nav.point(ahead)) ? ahead : this.nearestInSight(p);
    const to = this.nearestInSight(goal);
    this.path = this.nav.path(from, to);
    this.pathAt = 0;
    this.lookClock = BOT.look;
  }

  private nearestInSight(p: Vec3): number {
    const near = this.nav.nearest(p, 6);
    for (const i of near) if (this.clear(p, this.nav.point(i))) return i;
    return near[0];
  }

  /** Is the straight line from a to b free of walls and leaves (with some room)? */
  clear(a: Vec3, b: Vec3, room = BOT.sightRoom): boolean {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / 0.6));
    const q = { x: 0, y: 0, z: 0 };
    for (let s = 1; s <= n; s++) {
      q.x = a.x + ((b.x - a.x) * s) / n;
      q.y = a.y + ((b.y - a.y) * s) / n;
      q.z = a.z + ((b.z - a.z) * s) / n;
      if (this.world.sphereContacts(q, room, this.contacts, false) > 0 || this.world.foliageNear(q, room)) return false;
    }
    return true;
  }

  /** Where to head now: the target if it's in sight, otherwise the furthest waypoint it can see. */
  private pickCarrot(goal: Vec3): void {
    const p = this.drone.state.p;
    const dGoal = Math.hypot(goal.x - p.x, goal.y - p.y, goal.z - p.z);
    if (dGoal < BOT.directRange && this.clear(p, goal)) {
      this.direct = true;
      this.carrot.x = goal.x;
      this.carrot.y = goal.y;
      this.carrot.z = goal.z;
      return;
    }
    this.direct = false;
    const path = this.path;
    if (!path.length) {
      this.carrot.x = goal.x;
      this.carrot.y = goal.y;
      this.carrot.z = goal.z;
      return;
    }
    // look a few waypoints ahead, the furthest first
    const last = Math.min(path.length - 1, this.pathAt + 5);
    const v = this.drone.state.v;
    const room = Math.min(1, BOT.sightRoom + 0.04 * Math.hypot(v.x, v.y, v.z));
    for (let k = last; k > this.pathAt; k--) {
      if (this.clear(p, this.nav.point(path[k]), room)) {
        this.pathAt = k;
        break;
      }
    }
    // close to this one already, or past it: on to the next (never turn back for a waypoint)
    while (this.pathAt < path.length - 1) {
      const here = this.nav.point(path[this.pathAt]);
      const next = this.nav.point(path[this.pathAt + 1]);
      const near = Math.hypot(here.x - p.x, here.y - p.y, here.z - p.z) < Math.max(2, 0.25 * Math.hypot(v.x, v.y, v.z));
      const past = (next.x - here.x) * (p.x - here.x) + (next.y - here.y) * (p.y - here.y) + (next.z - here.z) * (p.z - here.z) > 0;
      if (!near && !past) break;
      this.pathAt++;
    }
    const c = this.nav.point(path[this.pathAt]);
    this.carrot.x = c.x;
    this.carrot.y = c.y;
    this.carrot.z = c.z;
  }

  /** The velocity it wants, and which way to face. */
  private steer(goal: Vec3, dt: number): void {
    const s = this.drone.state;
    const p = s.p;
    const c = this.carrot;
    const dx = c.x - p.x;
    const dy = c.y - p.y;
    const dz = c.z - p.z;
    const d = Math.hypot(dx, dy, dz);
    const sk = this.skill;
    // slow down for a corner: the speed it can still stop from (or turn at) by the waypoint
    const brake = 9.81 * Math.tan((sk.tilt * Math.PI) / 180) * 0.6;
    const top = sk.speed * this.pace;
    let endSpeed = top;
    if (!this.direct && this.pathAt < this.path.length - 1) {
      const n = this.nav.point(this.path[this.pathAt + 1]);
      const ox = n.x - c.x;
      const oz = n.z - c.z;
      const on = Math.hypot(ox, oz) || 1;
      const cos = d > 0.1 ? (dx * ox + dz * oz) / (Math.hypot(dx, dz) * on || 1) : 1;
      endSpeed = top * (0.35 + 0.65 * Math.max(0, cos));
    } else if (!this.direct) {
      endSpeed = 0;
    }
    const speed = Math.min(top, Math.sqrt(endSpeed * endSpeed + 2 * brake * d));
    const k = d > 0.01 ? speed / d : 0;
    this.want.x = dx * k;
    this.want.y = dy * k;
    this.want.z = dz * k;

    // keep off the walls: push away from anything closer than wallRoom
    const push = this.fresh;
    push.x = push.y = push.z = 0;
    const n = this.world.sphereContacts(p, BOT.wallRoom, this.contacts, true);
    for (let i = 0; i < n; i++) {
      const ct = this.contacts[i];
      const into = this.want.x * ct.nx + this.want.y * ct.ny + this.want.z * ct.nz;
      if (into < 0) {
        this.want.x -= into * ct.nx;
        this.want.y -= into * ct.ny;
        this.want.z -= into * ct.nz;
      }
      push.x += ct.nx * ct.depth * 30;
      push.y += ct.ny * ct.depth * 30;
      push.z += ct.nz * ct.depth * 30;
    }
    // look ahead along its momentum: about to hit something? brake away from it in time
    const v = s.v;
    const sp = Math.hypot(v.x, v.y, v.z);
    // how long it takes to stop from this speed, with some spare
    const stop = sp / brake + 0.25;
    for (const share of LOOK_AHEAD) {
      const t = stop * share;
      this.probe.x = p.x + v.x * t;
      this.probe.y = p.y + v.y * t;
      this.probe.z = p.z + v.z * t;
      const m = this.world.sphereContacts(this.probe, BOT.probeRoom, this.contacts, true);
      let hit = false;
      for (let i = 0; i < m; i++) {
        const ct = this.contacts[i];
        const into = v.x * ct.nx + v.y * ct.ny + v.z * ct.nz;
        if (into >= 0) continue;
        hit = true;
        const wantInto = this.want.x * ct.nx + this.want.y * ct.ny + this.want.z * ct.nz;
        if (wantInto < 0) {
          this.want.x -= wantInto * ct.nx;
          this.want.y -= wantInto * ct.ny;
          this.want.z -= wantInto * ct.nz;
        }
        // enough to stop the speed into it before getting there
        const k = -into / t;
        push.x += ct.nx * k;
        push.y += ct.ny * k;
        push.z += ct.nz * k;
      }
      // leaves or a wire ahead: they only hurt when hit fast, so slow down
      if (!hit && this.world.foliageNear(this.probe, 0.3)) {
        if (sp > BOT.leafSpeed) {
          const k = (sp - BOT.leafSpeed) / sp / t;
          push.x = push.y = push.z = 0;
          push.x -= v.x * k;
          push.y -= v.y * k;
          push.z -= v.z * k;
          hit = true;
        }
      }
      if (hit) break;
    }
    // a brake once started is held for a moment, then let go
    const fade = Math.exp(-dt / 0.25);
    const old = this.push;
    if (push.x * push.x + push.y * push.y + push.z * push.z >= (old.x * old.x + old.y * old.y + old.z * old.z) * fade * fade) {
      old.x = push.x;
      old.y = push.y;
      old.z = push.z;
    } else {
      old.x *= fade;
      old.y *= fade;
      old.z *= fade;
    }
    // face where it is going; when slow, face the goal
    const hx = Math.abs(this.want.x) + Math.abs(this.want.z) > 1.5 ? this.want.x : goal.x - p.x;
    const hz = Math.abs(this.want.x) + Math.abs(this.want.z) > 1.5 ? this.want.z : goal.z - p.z;
    if (Math.abs(hx) + Math.abs(hz) > 0.01) this.wantYaw = Math.atan2(-hx, -hz);
  }

  /** One physics step: sticks from the autopilot, then the flight model. */
  physicsStep(dt: number): void {
    const d = this.drone;
    const st = this.sticks;
    if (this.hold && this.phase !== 'down') {
      st.throttle = st.roll = st.pitch = st.yaw = 0;
      st.arm = false;
      this.phase = 'arming';
      this.armStep = 0;
      d.step(dt, st, false, this.world);
      return;
    }
    if (this.phase === 'arming') {
      // like a pilot: switch off, throttle down, switch on
      st.throttle = st.roll = st.pitch = st.yaw = 0;
      st.arm = this.armStep > 0;
      this.armStep++;
      d.step(dt, st, st.arm, this.world);
      if (d.armed) {
        this.phase = 'flying';
        this.wantYaw = headingOf(d.state);
        this.want.x = this.want.z = 0;
        this.want.y = 2;
        this.push.x = this.push.y = this.push.z = 0;
        this.bestDist = Infinity;
        this.stuckClock = 0;
      }
      return;
    }
    if (this.phase === 'flying') this.pilot.fly(d.state, this.want, this.wantYaw, this.skill.tilt, dt, st, this.push);
    else st.throttle = st.roll = st.pitch = st.yaw = 0;
    d.step(dt, st, st.arm, this.world);
  }
}
