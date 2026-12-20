import type { Vec3 } from '../flight/math';

/**
 * Ring tag: every quad trails a ring a little way behind it along the path
 * it flew. Fly through someone else's ring: +1 for you, −1 for them, and
 * their ring goes dark for a while (it can't be scored again yet). After a
 * crash a quad is protected for a moment (its ring is dark). Most points
 * after 5 minutes wins.
 *
 * Pure rules and maths, no drawing: the game feeds in where each quad is,
 * once a physics step or a frame.
 */
export const TAG = {
  /** How far behind the quad its ring trails, m (along the path flown). */
  behind: 2.5,
  /** The ring's radius (inside, where you fly through), m. */
  radius: 0.8,
  /** After being scored on, the ring is dark this long, s. */
  cooldown: 3,
  /** After continuing from a crash, the ring is dark this long, s. */
  protect: 3,
  /** Round length, s. */
  roundTime: 300,
  /** Countdown before the start, s. */
  countdown: 3,
  /** The path is remembered every this many metres. */
  step: 0.2,
};

export type TagPhase = 'waiting' | 'countdown' | 'playing' | 'finished';

export type TagEvent =
  | { kind: 'go' }
  | { kind: 'score'; by: number; of: number }
  | { kind: 'finish' };

/** A ring's pose: its centre and the way it faces (along the path), unit length. */
export interface RingPose {
  c: Vec3;
  n: Vec3;
}

/**
 * The path a quad flew (the last few metres), and its ring on it.
 */
export class Trail {
  /** Points, oldest first: x, y, z. */
  private readonly pts: number[] = [];
  readonly ring: RingPose = { c: { x: 0, y: 0, z: 0 }, n: { x: 0, y: 0, z: -1 } };
  private readonly max = Math.ceil(TAG.behind / TAG.step) + 4;

  /** Start fresh at p, facing `yaw` (0 = −z): the path so far is a straight line behind it. */
  reset(p: Vec3, yaw: number): void {
    this.pts.length = 0;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    for (let k = this.max - 1; k >= 0; k--) this.pts.push(p.x - fx * k * TAG.step, p.y, p.z - fz * k * TAG.step);
    this.place();
  }

  /** The quad is at p now. */
  update(p: Vec3): void {
    const n = this.pts.length;
    const dx = p.x - this.pts[n - 3];
    const dy = p.y - this.pts[n - 2];
    const dz = p.z - this.pts[n - 1];
    const d = Math.hypot(dx, dy, dz);
    if (d >= TAG.step) {
      // a fast quad moves several steps at once: fill them in
      const k = Math.min(this.max, Math.floor(d / TAG.step));
      const x0 = this.pts[n - 3];
      const y0 = this.pts[n - 2];
      const z0 = this.pts[n - 1];
      for (let i = 1; i <= k; i++) this.pts.push(x0 + (dx * i) / k, y0 + (dy * i) / k, z0 + (dz * i) / k);
      if (this.pts.length > this.max * 3) this.pts.splice(0, this.pts.length - this.max * 3);
    }
    this.place(p);
  }

  /** Put the ring `behind` metres back along the path from the quad (or its newest point). */
  private place(p?: Vec3): void {
    const pts = this.pts;
    let i = pts.length - 3;
    let ax = p ? p.x : pts[i];
    let ay = p ? p.y : pts[i + 1];
    let az = p ? p.z : pts[i + 2];
    let left = TAG.behind;
    for (; i >= 0; i -= 3) {
      const bx = pts[i];
      const by = pts[i + 1];
      const bz = pts[i + 2];
      const d = Math.hypot(ax - bx, ay - by, az - bz);
      if (d >= left && d > 0) {
        const f = left / d;
        this.set(ax + (bx - ax) * f, ay + (by - ay) * f, az + (bz - az) * f, ax - bx, ay - by, az - bz);
        return;
      }
      left -= d;
      if (i === 0) break;
      ax = bx;
      ay = by;
      az = bz;
    }
    // the path is shorter than that: the ring sits at its start
    const x = pts[0];
    const y = pts[1];
    const z = pts[2];
    this.set(x, y, z, pts[3] - x || this.ring.n.x, pts[4] - y || this.ring.n.y, pts[5] - z || this.ring.n.z);
  }

  private set(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const r = this.ring;
    r.c.x = x;
    r.c.y = y;
    r.c.z = z;
    const l = Math.hypot(nx, ny, nz);
    if (l > 1e-6) {
      r.n.x = nx / l;
      r.n.y = ny / l;
      r.n.z = nz / l;
    }
  }
}

/**
 * Did a quad moving from a0 to a1 fly through a ring that moved from
 * pose r0 to pose r1 meanwhile? Either way through counts, as long as the
 * quad itself moved through it.
 */
export function throughRing(a0: Vec3, a1: Vec3, r0: RingPose, r1: RingPose, radius = TAG.radius): boolean {
  // the ring swung round (its quad turned back on itself): its face flipped, nobody flew through
  if (r0.n.x * r1.n.x + r0.n.y * r1.n.y + r0.n.z * r1.n.z < 0.5) return false;
  const d0 = (a0.x - r0.c.x) * r0.n.x + (a0.y - r0.c.y) * r0.n.y + (a0.z - r0.c.z) * r0.n.z;
  const d1 = (a1.x - r1.c.x) * r1.n.x + (a1.y - r1.c.y) * r1.n.y + (a1.z - r1.c.z) * r1.n.z;
  if (d0 === 0 && d1 === 0) return false;
  if ((d0 > 0 && d1 > 0) || (d0 < 0 && d1 < 0)) return false;
  // the quad must fly through it itself (a ring sweeping over a hovering quad doesn't count)
  const own = (a1.x - a0.x) * r1.n.x + (a1.y - a0.y) * r1.n.y + (a1.z - a0.z) * r1.n.z;
  const cross = d1 - d0;
  if (own * cross <= 0 || Math.abs(own) < 0.3 * Math.abs(cross)) return false;
  const f = d0 / (d0 - d1);
  // where it crossed, measured from the ring's centre at that moment, across the ring's face
  const px = a0.x + (a1.x - a0.x) * f - (r0.c.x + (r1.c.x - r0.c.x) * f);
  const py = a0.y + (a1.y - a0.y) * f - (r0.c.y + (r1.c.y - r0.c.y) * f);
  const pz = a0.z + (a1.z - a0.z) * f - (r0.c.z + (r1.c.z - r0.c.z) * f);
  const nx = r0.n.x + (r1.n.x - r0.n.x) * f;
  const ny = r0.n.y + (r1.n.y - r0.n.y) * f;
  const nz = r0.n.z + (r1.n.z - r0.n.z) * f;
  const nl = Math.hypot(nx, ny, nz) || 1;
  const along = (px * nx + py * ny + pz * nz) / nl;
  const across2 = px * px + py * py + pz * pz - along * along;
  return across2 < radius * radius;
}

/** One quad in the game: the player or a bot. */
export interface Tagger {
  name: string;
  score: number;
  /** Rings it flew through. */
  tags: number;
  /** Times its ring was flown through. */
  tagged: number;
  readonly trail: Trail;
  /** Seconds its ring stays dark (0: it can be scored). */
  dark: number;
  /** Crashed (its ring is dark until it continues). */
  down: boolean;
}

const COPY = (r: RingPose): RingPose => ({ c: { ...r.c }, n: { ...r.n } });

export class RingTag {
  phase: TagPhase = 'waiting';
  countdown = TAG.countdown;
  clock = 0;
  readonly players: Tagger[];
  private events: TagEvent[] = [];
  private readonly lastP: Vec3[];
  private readonly lastRing: RingPose[];

  constructor(names: string[]) {
    this.players = names.map((name) => ({ name, score: 0, tags: 0, tagged: 0, trail: new Trail(), dark: 0, down: false }));
    this.lastP = names.map(() => ({ x: 0, y: 0, z: 0 }));
    this.lastRing = this.players.map((p) => COPY(p.trail.ring));
  }

  get timeLeft(): number {
    return Math.max(0, TAG.roundTime - this.clock);
  }

  /** Each quad's start: its ring trails straight behind it. */
  place(i: number, p: Vec3, yaw: number): void {
    const pl = this.players[i];
    pl.trail.reset(p, yaw);
    this.lastP[i] = { ...p };
    this.lastRing[i] = COPY(pl.trail.ring);
  }

  /** The player armed: start the countdown (bots wait for it). */
  arm(): void {
    if (this.phase === 'waiting') {
      this.phase = 'countdown';
      this.countdown = TAG.countdown;
    }
  }

  disarm(): void {
    if (this.phase === 'countdown') {
      this.phase = 'waiting';
      this.countdown = TAG.countdown;
    }
  }

  get playing(): boolean {
    return this.phase === 'playing';
  }

  /** Can this quad's ring be scored on right now? */
  live(i: number): boolean {
    const p = this.players[i];
    return this.phase === 'playing' && p.dark <= 0 && !p.down;
  }

  /** Quad i crashed (true) or flies again (false). Continuing after a crash protects it for a while. */
  setDown(i: number, down: boolean): void {
    const p = this.players[i];
    if (p.down && !down) p.dark = Math.max(p.dark, TAG.protect);
    p.down = down;
  }

  /** Quad i was put somewhere else (continue after a crash): its ring starts again behind it. */
  moved(i: number, p: Vec3, yaw: number): void {
    this.place(i, p, yaw);
  }

  takeEvents(): TagEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Advance the clock and check every quad against every other ring. `at[i]` is where quad i is now. */
  step(dt: number, at: Vec3[]): void {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'playing';
        this.events.push({ kind: 'go' });
      }
    } else if (this.phase === 'playing') {
      this.clock += dt;
    }
    const n = this.players.length;
    for (let i = 0; i < n; i++) {
      const pl = this.players[i];
      if (pl.dark > 0) pl.dark = Math.max(0, pl.dark - dt);
      pl.trail.update(at[i]);
    }
    if (this.phase === 'playing') {
      for (let a = 0; a < n; a++) {
        if (this.players[a].down) continue;
        for (let b = 0; b < n; b++) {
          if (a === b || !this.live(b)) continue;
          if (throughRing(this.lastP[a], at[a], this.lastRing[b], this.players[b].trail.ring)) this.score(a, b);
        }
      }
      if (this.clock >= TAG.roundTime) {
        this.phase = 'finished';
        this.events.push({ kind: 'finish' });
      }
    }
    for (let i = 0; i < n; i++) {
      const l = this.lastP[i];
      l.x = at[i].x;
      l.y = at[i].y;
      l.z = at[i].z;
      const r = this.players[i].trail.ring;
      const lr = this.lastRing[i];
      lr.c.x = r.c.x;
      lr.c.y = r.c.y;
      lr.c.z = r.c.z;
      lr.n.x = r.n.x;
      lr.n.y = r.n.y;
      lr.n.z = r.n.z;
    }
  }

  private score(a: number, b: number): void {
    const pa = this.players[a];
    const pb = this.players[b];
    pa.score++;
    pa.tags++;
    pb.score--;
    pb.tagged++;
    pb.dark = TAG.cooldown;
    // scoring lights your own ring again: no hiding behind protection
    pa.dark = 0;
    this.events.push({ kind: 'score', by: a, of: b });
  }

  /** Players in order: most points first; then fewer times tagged. */
  standings(): number[] {
    return this.players
      .map((_, i) => i)
      .sort((x, y) => this.players[y].score - this.players[x].score || this.players[x].tagged - this.players[y].tagged);
  }
}
