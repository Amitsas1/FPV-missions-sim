import type { Vec3 } from '../flight/math';
import { type RingPose, TAG, Trail, throughRing } from './ringTag';

/**
 * Pass the ring: one ring in the game. At GO it floats over the fountain;
 * fly through it to take it. Whoever has it trails it behind them (like the
 * other game) and scores a point for every second they carry it; fly
 * through the holder's ring to take it from them. A new holder can't lose
 * it for a moment. Crash with it and it is dropped: it hangs where it was
 * until someone flies through it. Most points after 5 minutes wins.
 *
 * Pure rules and maths, no drawing.
 */
export const PASS = {
  /** After taking the ring, it can't be taken from you for this long, s. */
  protect: 2,
  /** Points for each second you carry it. */
  perSecond: 1,
  /** Round length and countdown, s (as the other game). */
  roundTime: TAG.roundTime,
  countdown: TAG.countdown,
};

export type PassPhase = 'waiting' | 'countdown' | 'playing' | 'finished';

export type PassEvent =
  | { kind: 'go' }
  /** `from` is -1 when the ring was floating (at the start, or dropped). */
  | { kind: 'take'; by: number; from: number }
  | { kind: 'drop'; of: number }
  | { kind: 'finish' };

/** One quad in the game: the player or a bot. */
export interface Passer {
  name: string;
  /** Points: seconds carried so far. */
  score: number;
  /** Times it took the ring. */
  takes: number;
  /** Times the ring was taken from it. */
  lost: number;
  /** Its path, so the ring can trail behind it when it has it. */
  readonly trail: Trail;
  /** Crashed. */
  down: boolean;
}

const copyPose = (from: RingPose, to: RingPose): void => {
  to.c.x = from.c.x;
  to.c.y = from.c.y;
  to.c.z = from.c.z;
  to.n.x = from.n.x;
  to.n.y = from.n.y;
  to.n.z = from.n.z;
};

export class PassRing {
  phase: PassPhase = 'waiting';
  countdown = PASS.countdown;
  clock = 0;
  readonly players: Passer[];
  /** Who has the ring: -1 while it floats (at the start, or dropped). */
  holder = -1;
  /** Seconds until the ring can be taken again. */
  protect = 0;
  /** Where the ring is now. */
  readonly ring: RingPose;
  private readonly lastRing: RingPose;
  private readonly lastP: Vec3[];
  private events: PassEvent[] = [];

  /** `start`: where the ring floats at GO, facing along `n` (either way through counts). */
  constructor(names: string[], start: RingPose) {
    this.players = names.map((name) => ({ name, score: 0, takes: 0, lost: 0, trail: new Trail(), down: false }));
    this.lastP = names.map(() => ({ x: 0, y: 0, z: 0 }));
    this.ring = { c: { ...start.c }, n: { ...start.n } };
    this.lastRing = { c: { ...start.c }, n: { ...start.n } };
  }

  get timeLeft(): number {
    return Math.max(0, PASS.roundTime - this.clock);
  }

  get playing(): boolean {
    return this.phase === 'playing';
  }

  /** Can the ring be taken right now? */
  get live(): boolean {
    return this.phase === 'playing' && this.protect <= 0;
  }

  /** Each quad's start. */
  place(i: number, p: Vec3, yaw: number): void {
    this.players[i].trail.reset(p, yaw);
    this.lastP[i] = { ...p };
    if (i === this.holder) this.followHolder(true);
  }

  /** The player armed: start the countdown (bots wait for it). */
  arm(): void {
    if (this.phase === 'waiting') {
      this.phase = 'countdown';
      this.countdown = PASS.countdown;
    }
  }

  disarm(): void {
    if (this.phase === 'countdown') {
      this.phase = 'waiting';
      this.countdown = PASS.countdown;
    }
  }

  /** Quad i crashed (true) or flies again (false). The holder drops the ring when it crashes. */
  setDown(i: number, down: boolean): void {
    const p = this.players[i];
    if (down && !p.down && i === this.holder) this.drop(i);
    p.down = down;
  }

  /** Quad i was put somewhere else (continue after a crash). */
  moved(i: number, p: Vec3, yaw: number): void {
    this.place(i, p, yaw);
  }

  takeEvents(): PassEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Advance the clock, score the holder and check every quad against the ring. `at[i]` is where quad i is now. */
  step(dt: number, at: Vec3[]): void {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'playing';
        this.events.push({ kind: 'go' });
      }
    } else if (this.phase === 'playing') {
      this.clock += dt;
      if (this.protect > 0) this.protect = Math.max(0, this.protect - dt);
      if (this.holder >= 0) this.players[this.holder].score += dt * PASS.perSecond;
    }
    const n = this.players.length;
    for (let i = 0; i < n; i++) this.players[i].trail.update(at[i]);
    this.followHolder(false);
    if (this.live) {
      // the nearest one through it wins it (two at once: the first in the list)
      for (let a = 0; a < n; a++) {
        if (a === this.holder || this.players[a].down) continue;
        if (throughRing(this.lastP[a], at[a], this.lastRing, this.ring)) {
          this.take(a);
          break;
        }
      }
    }
    if (this.phase === 'playing' && this.clock >= PASS.roundTime) {
      this.phase = 'finished';
      this.events.push({ kind: 'finish' });
    }
    for (let i = 0; i < n; i++) {
      const l = this.lastP[i];
      l.x = at[i].x;
      l.y = at[i].y;
      l.z = at[i].z;
    }
    copyPose(this.ring, this.lastRing);
  }

  /** The ring trails behind its holder; `jump`: it was just put there (no sweep through anyone). */
  private followHolder(jump: boolean): void {
    if (this.holder < 0) return;
    copyPose(this.players[this.holder].trail.ring, this.ring);
    if (jump) copyPose(this.ring, this.lastRing);
  }

  private take(a: number): void {
    const from = this.holder;
    if (from >= 0) this.players[from].lost++;
    this.players[a].takes++;
    this.holder = a;
    this.protect = PASS.protect;
    this.followHolder(true);
    this.events.push({ kind: 'take', by: a, from });
  }

  /** The holder crashed: the ring stays where it was, upright, facing the way it was flying. */
  private drop(i: number): void {
    this.holder = -1;
    const n = this.ring.n;
    const l = Math.hypot(n.x, n.z);
    if (l > 0.2) {
      n.x /= l;
      n.y = 0;
      n.z /= l;
    } else {
      n.x = 0;
      n.y = 0;
      n.z = -1;
    }
    copyPose(this.ring, this.lastRing);
    this.events.push({ kind: 'drop', of: i });
  }

  /** Players in order: most points first; then more takes. */
  standings(): number[] {
    return this.players
      .map((_, i) => i)
      .sort((x, y) => this.players[y].score - this.players[x].score || this.players[y].takes - this.players[x].takes);
  }
}
