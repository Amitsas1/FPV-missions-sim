import type { Vec3 } from '../../flight/math';
import type { PassRing } from '../passRing';
import type { RingPose } from '../ringTag';
import type { Bot } from './bot';
import type { NavGraph } from './navGraph';
import { TAG_BRAIN } from './tagBrain';

/**
 * How the bots play pass the ring. Every half second each bot decides:
 *  - it has the ring: run. Away from everyone close (the nearer, the more
 *    it counts), to a waypoint well away; nobody close: keep moving, to a
 *    waypoint a little way off, so the ring isn't left hanging still.
 *  - it hasn't: go for the ring. Get lined up on one side of it and fly
 *    straight through (a held ring from behind, the side it trails from).
 *    A shy bot (low aggression) only goes for it when it is near; further
 *    away it closes in slowly, halfway at a time.
 */
export const PASS_BRAIN = {
  /** How often a bot decides again, s. */
  decide: 0.5,
  /** Quads nearer than this make the holder run, m. */
  threat: 50,
  /** How far away it runs to, m. */
  fleeTo: 35,
  /** With nobody close it wanders to a waypoint this far off, m. */
  wander: 30,
  /** Goes straight for the ring when nearer than this (plus more the keener it is), m. */
  range: 30,
  rangeKeen: 150,
  /** A bot carrying the ring flies at this share of its top speed (or nobody of the same level could ever catch it). */
  holderPace: 0.8,
};

type Plan = { kind: 'run'; to: Vec3 } | { kind: 'go' } | { kind: 'close'; to: Vec3 };

export class PassBrain {
  private readonly plans: Plan[];
  private readonly clocks: number[];

  constructor(
    private readonly game: PassRing,
    /** The bots; bot k is player k + 1 in the game (the player is 0). */
    private readonly bots: Bot[],
    private readonly nav: NavGraph,
    private readonly rand: () => number = Math.random,
  ) {
    this.plans = bots.map(() => ({ kind: 'go' }) as Plan);
    this.clocks = bots.map((_, k) => (k / Math.max(1, bots.length)) * PASS_BRAIN.decide);
  }

  /** Once a frame: where everyone is and how fast they go (player first). */
  think(dt: number, pos: Vec3[], vel: Vec3[]): void {
    for (let k = 0; k < this.bots.length; k++) {
      const me = k + 1;
      this.clocks[k] += dt;
      // a bot that just took the ring runs at once
      const holding = this.game.holder === me;
      this.bots[k].pace = holding ? PASS_BRAIN.holderPace : 1;
      if (this.clocks[k] >= PASS_BRAIN.decide || holding !== (this.plans[k].kind === 'run')) {
        this.clocks[k] = 0;
        this.decide(k, me, pos);
      }
      this.steer(k, me, pos, vel);
    }
  }

  /** What bot k is doing (for tests). */
  plan(k: number): Plan {
    return this.plans[k];
  }

  private decide(k: number, me: number, pos: Vec3[]): void {
    const p = pos[me];
    if (this.game.holder === me) {
      // away from everyone close, the nearest counting most
      let ax = 0;
      let az = 0;
      for (let j = 0; j < pos.length; j++) {
        if (j === me || this.game.players[j].down) continue;
        const dx = p.x - pos[j].x;
        const dz = p.z - pos[j].z;
        const d = Math.hypot(dx, dz);
        if (d > PASS_BRAIN.threat || d < 0.01) continue;
        ax += dx / (d * d);
        az += dz / (d * d);
      }
      const l = Math.hypot(ax, az);
      const plan = this.plans[k];
      if (l > 1e-9) {
        const to = { x: p.x + (ax / l) * PASS_BRAIN.fleeTo, y: p.y, z: p.z + (az / l) * PASS_BRAIN.fleeTo };
        this.plans[k] = { kind: 'run', to: this.nav.point(this.nav.nearest(to)[0]) };
      } else if (plan.kind !== 'run' || Math.hypot(plan.to.x - p.x, plan.to.z - p.z) < 6) {
        const a = this.rand() * 2 * Math.PI;
        const to = { x: p.x + Math.cos(a) * PASS_BRAIN.wander, y: p.y, z: p.z + Math.sin(a) * PASS_BRAIN.wander };
        this.plans[k] = { kind: 'run', to: this.nav.point(this.nav.nearest(to)[0]) };
      }
      return;
    }
    const c = this.game.ring.c;
    const d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z);
    const reach = PASS_BRAIN.range + PASS_BRAIN.rangeKeen * this.bots[k].skill.aggression;
    if (d < reach) {
      this.plans[k] = { kind: 'go' };
    } else {
      this.plans[k] = { kind: 'close', to: { x: p.x + (c.x - p.x) * 0.5, y: Math.max(p.y, c.y), z: p.z + (c.z - p.z) * 0.5 } };
    }
  }

  private steer(k: number, me: number, pos: Vec3[], vel: Vec3[]): void {
    const bot = this.bots[k];
    const plan = this.plans[k];
    if (plan.kind === 'run' || plan.kind === 'close') {
      bot.chase(plan.to);
      return;
    }
    const h = this.game.holder;
    flyThrough(bot, pos[me], this.game.ring, h >= 0 ? vel[h] : undefined, h < 0);
  }
}

/**
 * Line up on a ring and fly straight through it. A trailed ring is taken
 * from behind (the side it trails from, against `n`); a floating one from
 * whichever side the bot is on (`eitherWay`).
 */
export function flyThrough(bot: Bot, p: Vec3, ring: RingPose, v: Vec3 | undefined, eitherWay: boolean): void {
  const { c, n } = ring;
  const rx = p.x - c.x;
  const ry = p.y - c.y;
  const rz = p.z - c.z;
  const along = rx * n.x + ry * n.y + rz * n.z;
  // which side it comes from: -1 behind (against n), +1 in front
  const from = eitherWay && along > 0 ? 1 : -1;
  const out = from * along;
  const side = Math.sqrt(Math.max(0, rx * rx + ry * ry + rz * rz - along * along));
  if (out > 0.5 && side < TAG_BRAIN.lineUp + out * 0.3) {
    // lined up: straight through, aiming a little beyond
    bot.chase({ x: c.x - from * n.x * 1.5, y: c.y - from * n.y * 1.5, z: c.z - from * n.z * 1.5 }, v);
  } else {
    // get lined up first
    const a = TAG_BRAIN.approach;
    bot.chase({ x: c.x + from * n.x * a, y: c.y + from * n.y * a, z: c.z + from * n.z * a }, v);
  }
}
