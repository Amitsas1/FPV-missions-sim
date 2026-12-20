import { COUNTDOWN } from './gateRace';

/**
 * The balloon hunt:
 *  - 10 balloons are hidden round the village, picked at random from the
 *    spots in public/missions/balloons.json
 *  - fly into a balloon to pop it
 *  - the quad waits at the start; arming starts a 3-second countdown
 *  - Easy: big balloons, all outdoors, the clock counts up until all 10 are popped
 *  - Hard: small balloons, some inside buildings, the outdoor ones drift in the
 *    wind, and a time limit; the score is how many you popped, then the time left
 *  - a hint shows the way to the nearest balloon for 5 seconds and costs 10 seconds
 *  - crashing doesn't stop the clock (continue from the crash spot)
 */
export type HuntLevel = 'easy' | 'hard';
export type HuntPhase = 'waiting' | 'countdown' | 'hunting' | 'finished';

type V3 = [number, number, number];
type P = { x: number; y: number; z: number };

/** A place a balloon can float. */
export interface SpotDef {
  x: number;
  y: number;
  z: number;
  /** Inside a building (only used on Hard). */
  inside?: boolean;
  /** For a spot inside: the way in from outside, ending near the balloon. */
  via?: V3[];
  /** Where it is, in words (for the tests' messages). */
  name?: string;
}

export const HUNT = {
  count: 10,
  /** How many of Hard's balloons are inside buildings. */
  hardInside: 4,
  /** Balloon radius, m: about 1 m across on Easy, half that on Hard. */
  radius: { easy: 0.5, hard: 0.25 } as Record<HuntLevel, number>,
  /** How far Hard's outdoor balloons drift in the wind, m. */
  drift: 0.7,
  /** Up and down bob, m. */
  bob: 0.15,
  /** Hard's time limit, s. */
  timeLimit: 240,
  /** A hint costs this many seconds, and shows the way for `hintShows` s. */
  hintCost: 10,
  hintShows: 5,
  /** The quad pops a balloon when its middle comes this close to the balloon's skin (props). */
  reach: 0.15,
  /** Picked balloons are at least this far apart where possible, m. */
  apart: 20,
  /** The string under a balloon, m (shorter indoors). */
  string: { outside: 1.2, inside: 0.6 },
};

/** The spots file: checks every spot has a position. */
export function parseSpots(raw: unknown): SpotDef[] {
  const list = (raw as { spots?: unknown })?.spots;
  if (!Array.isArray(list) || list.length === 0) throw new Error('balloons: no spots');
  return list.map((s, i) => {
    const d = s as SpotDef;
    if (![d.x, d.y, d.z].every((v) => typeof v === 'number' && Number.isFinite(v))) throw new Error(`balloons: spot ${i + 1} has no position`);
    const via = Array.isArray(d.via) ? d.via.map((p) => [p[0], p[1], p[2]] as V3) : undefined;
    return { x: d.x, y: d.y, z: d.z, inside: d.inside === true, via, name: typeof d.name === 'string' ? d.name : undefined };
  });
}

/**
 * 10 spots for a run: Easy only outdoors; Hard with `hardInside` of them
 * inside. Spread out (at least `apart` m) when there are enough spots.
 */
export function pickSpots(spots: SpotDef[], level: HuntLevel, rand: () => number = Math.random): SpotDef[] {
  const shuffle = (a: SpotDef[]): SpotDef[] => {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };
  const outside = shuffle(spots.filter((s) => !s.inside));
  const inside = shuffle(spots.filter((s) => s.inside));
  const wantIn = level === 'hard' ? Math.min(HUNT.hardInside, inside.length) : 0;
  const picked: SpotDef[] = [];
  const far = (s: SpotDef, d: number): boolean => picked.every((q) => Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z) >= d);
  const take = (from: SpotDef[], n: number): void => {
    // as far apart as possible: relax the distance only when nothing else fits
    for (let d = HUNT.apart; n > 0 && d >= 0; d = d > 1 ? d / 2 : -1) {
      for (const s of from) {
        if (n === 0) break;
        if (!picked.includes(s) && far(s, d)) {
          picked.push(s);
          n--;
        }
      }
    }
  };
  take(inside, wantIn);
  take(outside, HUNT.count - picked.length);
  return picked;
}

/** One balloon: where it floats now (bobbing, and drifting on Hard outdoors). */
export class Balloon {
  x: number;
  y: number;
  z: number;
  popped = false;
  readonly radius: number;
  readonly drift: number;
  private readonly ph: number[];

  constructor(
    readonly spot: SpotDef,
    level: HuntLevel,
    rand: () => number = Math.random,
  ) {
    this.radius = HUNT.radius[level];
    this.drift = level === 'hard' && !spot.inside ? HUNT.drift : 0;
    this.ph = [0, 0, 0, 0, 0].map(() => rand() * Math.PI * 2);
    this.x = spot.x;
    this.y = spot.y;
    this.z = spot.z;
  }

  /** Move to where it is at time t. */
  at(t: number): void {
    const [a, b, c, d, e] = this.ph;
    this.y = this.spot.y + HUNT.bob * Math.sin(t * 1.3 + a);
    // the wind: two slow swings that don't repeat in step
    const w = this.drift;
    this.x = this.spot.x + w * (0.7 * Math.sin(t * 0.55 + b) + 0.3 * Math.sin(t * 1.21 + d));
    this.z = this.spot.z + w * (0.7 * Math.sin(t * 0.43 + c) + 0.3 * Math.sin(t * 1.07 + e));
  }
}

export type HuntEvent =
  | { kind: 'go' }
  | { kind: 'pop'; index: number; popped: number; time: number }
  | { kind: 'hint'; index: number }
  | { kind: 'finish'; all: boolean };

/** A run's result: how many popped, and the time (Easy) or the time left (Hard). */
export interface HuntScore {
  popped: number;
  /** Easy: the time with hints added. Hard: the time left. */
  time: number;
}

/** Is a better than b? More balloons first; then the faster time (Easy) or more time left (Hard). */
export function betterScore(level: HuntLevel, a: HuntScore, b: HuntScore | null): boolean {
  if (!b) return a.popped > 0;
  if (a.popped !== b.popped) return a.popped > b.popped;
  return level === 'easy' ? a.time < b.time : a.time > b.time;
}

export class BalloonHunt {
  readonly balloons: Balloon[];
  phase: HuntPhase = 'waiting';
  countdown = COUNTDOWN;
  /** Flying time since GO. */
  clock = 0;
  /** Seconds added by hints. */
  penalty = 0;
  popped = 0;
  /** The balloon the hint is showing, until `hintUntil` (clock time). */
  hint: number | null = null;
  hintUntil = 0;
  /** Time for the balloons' bob (runs all the time, so they move before the start too). */
  private t = 0;
  private readonly last: P = { x: 0, y: 0, z: 0 };
  private hasLast = false;
  private readonly events: HuntEvent[] = [];

  constructor(
    readonly level: HuntLevel,
    spots: SpotDef[],
    rand: () => number = Math.random,
  ) {
    this.balloons = spots.map((s) => new Balloon(s, level, rand));
    for (const b of this.balloons) b.at(0);
  }

  get count(): number {
    return this.balloons.length;
  }

  get timeLimit(): number | null {
    return this.level === 'hard' ? HUNT.timeLimit : null;
  }

  /** Easy: the time so far with the hints added. */
  get time(): number {
    return this.clock + this.penalty;
  }

  /** Hard: the time left (hints take time off). */
  get timeLeft(): number {
    return Math.max(0, HUNT.timeLimit - this.clock - this.penalty);
  }

  get score(): HuntScore {
    return { popped: this.popped, time: this.level === 'hard' ? this.timeLeft : this.time };
  }

  arm(): void {
    if (this.phase === 'waiting') {
      this.phase = 'countdown';
      this.countdown = COUNTDOWN;
    }
  }

  disarm(): void {
    if (this.phase === 'countdown') {
      this.phase = 'waiting';
      this.countdown = COUNTDOWN;
    }
  }

  /** The quad was moved without flying: nothing pops on the jump. */
  teleported(p: P): void {
    this.last.x = p.x;
    this.last.y = p.y;
    this.last.z = p.z;
    this.hasLast = true;
  }

  takeEvents(): HuntEvent[] {
    return this.events.splice(0);
  }

  /** The nearest balloon still there (null when all are popped). */
  nearest(p: P): number | null {
    let best: number | null = null;
    let bd = Infinity;
    this.balloons.forEach((b, i) => {
      if (b.popped) return;
      const d = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  /** Is a hint showing now? */
  get hinting(): boolean {
    return this.hint !== null && this.clock < this.hintUntil && !this.balloons[this.hint].popped;
  }

  /** Ask for a hint (costs `hintCost` s); not while one is showing. */
  askHint(p: P): boolean {
    if (this.phase !== 'hunting' || this.hinting) return false;
    const i = this.nearest(p);
    if (i === null) return false;
    this.penalty += HUNT.hintCost;
    this.hint = i;
    this.hintUntil = this.clock + HUNT.hintShows;
    this.events.push({ kind: 'hint', index: i });
    if (this.level === 'hard' && this.timeLeft <= 0) this.finish(false);
    return true;
  }

  /** Move on by dt with the quad now at p. */
  step(dt: number, p: P): void {
    this.t += dt;
    for (const b of this.balloons) if (!b.popped) b.at(this.t);
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'hunting';
        this.clock = 0;
        this.events.push({ kind: 'go' });
      }
    } else if (this.phase === 'hunting') {
      this.clock += dt;
      if (this.hasLast) this.check(this.last, p);
      if (this.phase === 'hunting' && this.level === 'hard' && this.timeLeft <= 0) this.finish(false);
    }
    this.teleported(p);
  }

  private check(a: P, b: P): void {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    this.balloons.forEach((bl, i) => {
      if (bl.popped || this.phase !== 'hunting') return;
      // closest point of this step's path to the balloon
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((bl.x - a.x) * dx + (bl.y - a.y) * dy + (bl.z - a.z) * dz) / len2)) : 0;
      const d = Math.hypot(a.x + dx * t - bl.x, a.y + dy * t - bl.y, a.z + dz * t - bl.z);
      if (d > bl.radius + HUNT.reach) return;
      bl.popped = true;
      this.popped++;
      this.events.push({ kind: 'pop', index: i, popped: this.popped, time: this.time });
      if (this.popped === this.count) this.finish(true);
    });
  }

  private finish(all: boolean): void {
    this.phase = 'finished';
    this.hint = null;
    this.events.push({ kind: 'finish', all });
  }
}
