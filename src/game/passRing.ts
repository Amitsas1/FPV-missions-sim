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
 * The bots only fly outdoors, so a holder indoors soon stops scoring, and a
 * ring dropped indoors goes back over the fountain.
 *
 * Pure rules and maths, no drawing.
 */
export const PASS = {
  /** After taking the ring, it can't be taken from you for this long, s. */
  protect: 2,
  /** Points for each second you carry it. */
  perSecond: 1,
  /** Indoors, the holder still scores for this long (flying through a house is fine, hiding in it isn't), s. */
  indoors: 3,
  /** Staying in there still longer loses it the ring, which goes back over the fountain: the bots can't come in for it, s. */
  hide: 7,
  /** Round length and countdown, s (as the other game). */
  roundTime: TAG.roundTime,
  countdown: TAG.countdown,
};

export type PassPhase = 'waiting' | 'countdown' | 'playing' | 'finished';

export type PassEvent =
  | { kind: 'go' }
  /** `from` is -1 when the ring was floating (at the start, or dropped). */
  | { kind: 'take'; by: number; from: number }
  /** `back`: it was indoors (or its holder hid there too long), so it went back to where it floats at GO. */
  | { kind: 'drop'; of: number; back: boolean }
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
  /** How long the holder has been indoors, s: runs back down outdoors, so popping out for a moment doesn't start it afresh. */
  private hidden = 0;
  /** How long it has been hiding there without points, s: runs back down in the same way. */
  private stuck = 0;
  private readonly lastP: Vec3[];
  private events: PassEvent[] = [];

  /** `start`: where the ring floats at GO, facing along `n` (either way through counts); `indoors`: is a place inside a building? */
  constructor(
    names: string[],
    private readonly start: RingPose,
    private readonly indoors: (p: Vec3) => boolean = () => false,
  ) {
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

  /** The holder has been indoors too long: no points until it is out again. */
  get hiding(): boolean {
    return this.hidden >= PASS.indoors;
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
      if (this.holder >= 0) {
        // (the ring too: hovering outside with your back to a door leaves it in the room)
        const within = this.indoors(at[this.holder]) || this.indoors(this.ring.c);
        this.hidden = within ? Math.min(PASS.indoors, this.hidden + dt) : Math.max(0, this.hidden - dt);
        if (!this.hiding) this.players[this.holder].score += dt * PASS.perSecond;
        this.stuck = this.hiding ? this.stuck + dt : Math.max(0, this.stuck - dt);
        if (this.stuck >= PASS.hide) this.drop(this.holder, true);
      }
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
    this.hidden = this.stuck = 0;
    this.followHolder(true);
    this.events.push({ kind: 'take', by: a, from });
  }

  /** The holder crashed: the ring stays where it was, upright, facing the way it was flying (or goes back to the start from indoors). */
  private drop(i: number, back = this.indoors(this.ring.c)): void {
    this.holder = -1;
    this.hidden = this.stuck = 0;
    if (back) copyPose(this.start, this.ring);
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
    this.events.push({ kind: 'drop', of: i, back });
  }

  /** Players in order: most points first; then more takes. */
  standings(): number[] {
    return this.players
      .map((_, i) => i)
      .sort((x, y) => this.players[y].score - this.players[x].score || this.players[y].takes - this.players[x].takes);
  }
}
