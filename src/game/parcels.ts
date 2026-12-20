import { COUNTDOWN } from './gateRace';

/**
 * The parcel game: grab the delivery drones' parcels.
 *  - touch a delivery drone or its parcel to grab the parcel (a point); that
 *    drone then flies off to land somewhere and is out of the game
 *  - the quad waits at the start; arming starts a 3-second countdown
 *  - Easy: 3 minutes, as many parcels as you can (ties: who got them sooner)
 *  - Hard: all of them, as fast as you can
 *  - crashing doesn't stop the clock (continue from the crash spot)
 */
export type ParcelLevel = 'easy' | 'hard';
export type ParcelPhase = 'waiting' | 'countdown' | 'playing' | 'finished';

export const PARCELS = {
  /** Easy's time limit, s. */
  timeLimit: 180,
  /** You grab a parcel when the quad comes this close to the drone or the parcel, m. */
  reach: 0.12,
};

export type ParcelEvent = { kind: 'go' } | { kind: 'grab'; index: number; got: number; time: number } | { kind: 'finish'; all: boolean };

/** A round's result: how many parcels, and when the last one was grabbed (Hard: the time for all of them). */
export interface ParcelScore {
  parcels: number;
  time: number;
}

/** Is a better than b? More parcels first, then sooner. */
export function betterParcels(a: ParcelScore, b: ParcelScore | null): boolean {
  if (!b) return a.parcels > 0;
  if (a.parcels !== b.parcels) return a.parcels > b.parcels;
  return a.time < b.time;
}

export class ParcelHunt {
  phase: ParcelPhase = 'waiting';
  countdown = COUNTDOWN;
  /** Flying time since GO. */
  clock = 0;
  got = 0;
  /** When the last parcel was grabbed. */
  lastAt = 0;
  readonly taken: boolean[];
  private readonly events: ParcelEvent[] = [];

  constructor(
    readonly level: ParcelLevel,
    readonly count: number,
  ) {
    this.taken = new Array(count).fill(false);
  }

  get timeLimit(): number | null {
    return this.level === 'easy' ? PARCELS.timeLimit : null;
  }

  /** Easy: the time left. */
  get timeLeft(): number {
    return Math.max(0, PARCELS.timeLimit - this.clock);
  }

  get score(): ParcelScore {
    return { parcels: this.got, time: this.lastAt };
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

  takeEvents(): ParcelEvent[] {
    return this.events.splice(0);
  }

  /** The quad touched drone i: its parcel is yours (once, and only while playing). Returns whether it counted. */
  grab(i: number): boolean {
    if (this.phase !== 'playing' || this.taken[i]) return false;
    this.taken[i] = true;
    this.got++;
    this.lastAt = this.clock;
    this.events.push({ kind: 'grab', index: i, got: this.got, time: this.clock });
    if (this.got === this.count) this.finish(true);
    return true;
  }

  step(dt: number): void {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'playing';
        this.clock = 0;
        this.events.push({ kind: 'go' });
      }
    } else if (this.phase === 'playing') {
      this.clock += dt;
      if (this.level === 'easy' && this.clock >= PARCELS.timeLimit) {
        this.clock = PARCELS.timeLimit;
        this.finish(false);
      }
    }
  }

  private finish(all: boolean): void {
    this.phase = 'finished';
    this.events.push({ kind: 'finish', all });
  }
}
