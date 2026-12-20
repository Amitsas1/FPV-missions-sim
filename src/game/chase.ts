import { COUNTDOWN } from './gateRace';

/**
 * Catch the delivery: delivery drones come into the village one at a time,
 * each looking for an address you don't know. Catch each one (touch it or
 * its parcel) before it lands there to deliver.
 *  - five drones, the next one 10 s after the last; each searches at least
 *    20 s before it can deliver, and a delivered one is gone
 *  - the quad waits at the start; arming starts a 3-second countdown
 *  - the round ends when every drone is caught or delivered
 *  - Easy shows a marker on each drone and an arrow to the nearest;
 *    Hard shows nothing
 *  - crashing doesn't stop the clock (continue from the crash spot)
 */
export type ChaseLevel = 'easy' | 'hard';
export type ChasePhase = 'waiting' | 'countdown' | 'playing' | 'finished';
/** Each drone: not here yet, flying (searching), caught, or delivered. */
export type ChaseStatus = 'coming' | 'flying' | 'caught' | 'delivered';

export const CHASE = {
  /** How many drones come, and how long between them, s. */
  drones: 5,
  gap: 10,
  /** You catch one when the quad comes this close to the drone or its parcel, m. */
  reach: 0.12,
};

export type ChaseEvent =
  | { kind: 'go' }
  | { kind: 'launch'; index: number }
  | { kind: 'caught'; index: number; caught: number; time: number }
  | { kind: 'delivered'; index: number; delivered: number }
  | { kind: 'finish' };

/** A round's result: how many caught, and when the last one was caught. */
export interface ChaseScore {
  caught: number;
  time: number;
}

/** Is a better than b? More caught first, then sooner. */
export function betterChase(a: ChaseScore, b: ChaseScore | null): boolean {
  if (!b) return a.caught > 0;
  if (a.caught !== b.caught) return a.caught > b.caught;
  return a.time < b.time;
}

export class ChaseGame {
  phase: ChasePhase = 'waiting';
  countdown = COUNTDOWN;
  /** Time since GO. */
  clock = 0;
  caught = 0;
  delivered = 0;
  /** When the last one was caught. */
  lastAt = 0;
  /** How many drones have been sent in so far. */
  launched = 0;
  readonly status: ChaseStatus[];
  private readonly events: ChaseEvent[] = [];

  constructor(
    readonly level: ChaseLevel,
    readonly count = CHASE.drones,
    readonly gap = CHASE.gap,
  ) {
    this.status = new Array(count).fill('coming');
  }

  get score(): ChaseScore {
    return { caught: this.caught, time: this.lastAt };
  }

  /** Seconds until the next drone comes in (null: they have all come). */
  get nextIn(): number | null {
    if (this.launched >= this.count) return null;
    if (this.phase !== 'playing') return this.phase === 'finished' ? null : 0;
    return Math.max(0, this.launched * this.gap - this.clock);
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

  takeEvents(): ChaseEvent[] {
    return this.events.splice(0);
  }

  /** The quad touched drone i: caught (once, only while it is flying and the round is on). Returns whether it counted. */
  catch(i: number): boolean {
    if (this.phase !== 'playing' || this.status[i] !== 'flying') return false;
    this.status[i] = 'caught';
    this.caught++;
    this.lastAt = this.clock;
    this.events.push({ kind: 'caught', index: i, caught: this.caught, time: this.clock });
    this.checkEnd();
    return true;
  }

  /** Drone i reached its address with its parcel: delivered, gone. */
  deliver(i: number): boolean {
    if (this.phase !== 'playing' || this.status[i] !== 'flying') return false;
    this.status[i] = 'delivered';
    this.delivered++;
    this.events.push({ kind: 'delivered', index: i, delivered: this.delivered });
    this.checkEnd();
    return true;
  }

  step(dt: number): void {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'playing';
        this.clock = 0;
        this.events.push({ kind: 'go' });
        this.launchDue();
      }
    } else if (this.phase === 'playing') {
      this.clock += dt;
      this.launchDue();
    }
  }

  /** Send in every drone whose time has come. */
  private launchDue(): void {
    while (this.launched < this.count && this.clock >= this.launched * this.gap) {
      const i = this.launched++;
      this.status[i] = 'flying';
      this.events.push({ kind: 'launch', index: i });
    }
  }

  private checkEnd(): void {
    if (this.caught + this.delivered === this.count) {
      this.phase = 'finished';
      this.events.push({ kind: 'finish' });
    }
  }
}
