import type { Vec3 } from '../../flight/math';
import type { RingTag } from '../ringTag';
import type { Bot } from './bot';
import type { NavGraph } from './navGraph';

/**
 * How the bots play ring tag. Every half second each bot decides:
 *  - someone close behind it and coming? Run (how often depends on its
 *    aggression): head for a waypoint well away from them.
 *  - otherwise chase the nearest ring that can be scored, coming at it
 *    from behind (the side its quad flew from) and then straight through.
 *  - nothing to chase: drift towards the nearest quad.
 */
export const TAG_BRAIN = {
  /** How often a bot decides again, s. */
  decide: 0.5,
  /** A quad nearer than this, behind and closing, is a threat, m. */
  threat: 18,
  /** How long it runs once it decides to, s. */
  flee: 2.5,
  /** How far away it runs to, m. */
  fleeTo: 35,
  /** Lined up behind a ring (within this sideways), go through it, m. */
  lineUp: 2.5,
  /** Waits this far behind a ring before going through, m. */
  approach: 4,
  /** The player's ring looks this much nearer to them (bots like chasing you). */
  playerBias: 0.7,
  /** A chase that hasn't closed in this much in this long is given up for a while, m, s, s. */
  closeIn: 3,
  patience: 4,
  giveUp: 6,
};

type Plan = { kind: 'chase'; who: number } | { kind: 'flee'; to: Vec3 } | { kind: 'drift' };

export class TagBrain {
  private readonly plans: Plan[];
  private readonly clocks: number[];
  private readonly fleeClocks: number[];
  /** Each bot's chase so far: how far it was when it started, how long ago, and who it gave up on until when. */
  private readonly chases: { who: number; from: number; clock: number; skip: number; skipUntil: number }[];
  private time = 0;

  constructor(
    private readonly game: RingTag,
    /** The bots; bot k is player k + 1 in the game (the player is 0). */
    private readonly bots: Bot[],
    private readonly nav: NavGraph,
    private readonly rand: () => number = Math.random,
  ) {
    this.plans = bots.map(() => ({ kind: 'drift' }) as Plan);
    // spread their decisions over time
    this.clocks = bots.map((_, k) => (k / Math.max(1, bots.length)) * TAG_BRAIN.decide);
    this.fleeClocks = bots.map(() => 0);
    this.chases = bots.map(() => ({ who: -1, from: Infinity, clock: 0, skip: -1, skipUntil: 0 }));
  }

  /** Once a frame: where everyone is and how fast they go (player first). */
  think(dt: number, pos: Vec3[], vel: Vec3[]): void {
    this.time += dt;
    for (let k = 0; k < this.bots.length; k++) {
      this.chases[k].clock += dt;
      const me = k + 1;
      this.clocks[k] += dt;
      this.fleeClocks[k] -= dt;
      if (this.clocks[k] >= TAG_BRAIN.decide) {
        this.clocks[k] = 0;
        this.decide(k, me, pos, vel);
      }
      this.steer(k, me, pos, vel);
    }
  }

  /** What bot k is doing (for tests and the debug view). */
  plan(k: number): Plan {
    return this.plans[k];
  }

  private decide(k: number, me: number, pos: Vec3[], vel: Vec3[]): void {
    const bot = this.bots[k];
    const p = pos[me];
    const plan = this.plans[k];
    if (plan.kind === 'flee' && this.fleeClocks[k] > 0) return;
    // a threat: someone close behind my ring and flying at it, while it can be scored
    let threat = -1;
    let threatD = TAG_BRAIN.threat;
    if (this.game.live(me)) {
      const ring = this.game.players[me].trail.ring;
      for (let j = 0; j < pos.length; j++) {
        if (j === me || this.game.players[j].down) continue;
        const dx = ring.c.x - pos[j].x;
        const dy = ring.c.y - pos[j].y;
        const dz = ring.c.z - pos[j].z;
        const d = Math.hypot(dx, dy, dz);
        if (d >= threatD || d < 0.1) continue;
        // behind the ring (the side it trails from) and coming at it fast enough
        const behind = dx * ring.n.x + dy * ring.n.y + dz * ring.n.z > 0;
        const coming = (vel[j].x * dx + vel[j].y * dy + vel[j].z * dz) / d;
        if (behind && coming > 3) {
          threat = j;
          threatD = d;
        }
      }
    }
    if (threat >= 0 && this.rand() > bot.skill.aggression) {
      const t = pos[threat];
      const dx = p.x - t.x;
      const dz = p.z - t.z;
      const l = Math.hypot(dx, dz) || 1;
      const away = { x: p.x + (dx / l) * TAG_BRAIN.fleeTo, y: p.y, z: p.z + (dz / l) * TAG_BRAIN.fleeTo };
      this.plans[k] = { kind: 'flee', to: this.nav.point(this.nav.nearest(away)[0]) };
      this.fleeClocks[k] = TAG_BRAIN.flee;
      return;
    }
    // getting nowhere with this chase? leave that one alone for a while
    const ch = this.chases[k];
    if (plan.kind === 'chase' && ch.who === plan.who && ch.clock > TAG_BRAIN.patience) {
      const c = this.game.players[plan.who].trail.ring.c;
      const d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z);
      if (d > ch.from - TAG_BRAIN.closeIn) {
        ch.skip = plan.who;
        ch.skipUntil = this.time + TAG_BRAIN.giveUp;
      }
      ch.from = d;
      ch.clock = 0;
    }
    // the nearest ring that can be scored
    let best = -1;
    let bestD = Infinity;
    for (let j = 0; j < pos.length; j++) {
      if (j === me || !this.game.live(j)) continue;
      if (j === ch.skip && this.time < ch.skipUntil) continue;
      const c = this.game.players[j].trail.ring.c;
      const d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) * (j === 0 ? TAG_BRAIN.playerBias : 1);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    if (best >= 0 && best !== ch.who) {
      const c = this.game.players[best].trail.ring.c;
      ch.who = best;
      ch.from = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z);
      ch.clock = 0;
    }
    this.plans[k] = best >= 0 ? { kind: 'chase', who: best } : { kind: 'drift' };
  }

  private steer(k: number, me: number, pos: Vec3[], vel: Vec3[]): void {
    const bot = this.bots[k];
    const plan = this.plans[k];
    const p = pos[me];
    if (plan.kind === 'flee') {
      bot.chase(plan.to);
      return;
    }
    if (plan.kind === 'drift') {
      // towards the nearest other quad, keeping some distance
      let j = -1;
      let jd = Infinity;
      for (let i = 0; i < pos.length; i++) {
        if (i === me) continue;
        const d = Math.hypot(pos[i].x - p.x, pos[i].z - p.z);
        if (d < jd) [j, jd] = [i, d];
      }
      if (j >= 0) bot.chase(pos[j], vel[j]);
      return;
    }
    const ring = this.game.players[plan.who].trail.ring;
    const c = ring.c;
    const n = ring.n;
    // where am I from the ring: along its face's direction and sideways
    const rx = p.x - c.x;
    const ry = p.y - c.y;
    const rz = p.z - c.z;
    const along = rx * n.x + ry * n.y + rz * n.z;
    const side = Math.sqrt(Math.max(0, rx * rx + ry * ry + rz * rz - along * along));
    const v = vel[plan.who];
    if (along < -0.5 && side < TAG_BRAIN.lineUp + -along * 0.3) {
      // behind it and lined up: straight through, aiming a little beyond
      bot.chase({ x: c.x + n.x * 1.5, y: c.y + n.y * 1.5, z: c.z + n.z * 1.5 }, v);
    } else {
      // get behind it first
      const a = TAG_BRAIN.approach;
      bot.chase({ x: c.x - n.x * a, y: c.y - n.y * a, z: c.z - n.z * a }, v);
    }
  }
}
