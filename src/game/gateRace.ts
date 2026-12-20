import { type Gate, makeGates, type TrackDef } from './track';

/**
 * The rules of a gate race:
 *  - the quad waits behind the start gate; arming starts a 3-second countdown,
 *    and it is held still until GO (motors can spin up, like a real start)
 *  - fly the gates in order; the start gate is also the finish line
 *  - miss a gate and it stays the next one: later gates don't count until
 *    you go back and fly through it, and the clock keeps running
 *  - crashing doesn't stop the clock either (continue from the crash spot)
 *  - lap and split times, compared with your best lap on this track
 */
export type RacePhase = 'waiting' | 'countdown' | 'racing' | 'finished';

/** Seconds of countdown before GO. */
export const COUNTDOWN = 3;

export type RaceEvent =
  | { kind: 'go' }
  /** Through a gate; `split` = time since the lap started, `delta` against the best lap there (null if none). */
  | { kind: 'gate'; gate: number; split: number; delta: number | null }
  | { kind: 'missed'; gate: number }
  /** A lap done (`lap` counts from 1). */
  | { kind: 'lap'; lap: number; time: number; best: boolean }
  | { kind: 'finish'; total: number };

type P = { x: number; y: number; z: number };

export class GateRace {
  readonly gates: Gate[];
  readonly laps: number;
  phase: RacePhase = 'waiting';
  /** Seconds left of the countdown. */
  countdown = COUNTDOWN;
  /** Race time since GO. */
  clock = 0;
  /** The gate to fly through next. */
  next = 0;
  /** The lap being flown, from 1 (0 before GO). */
  lap = 0;
  /** When this lap started (race time). */
  lapStart = 0;
  readonly lapTimes: number[] = [];
  /** Time since the lap started at each gate passed this lap (index = gate). */
  splits: number[] = [];
  /** Gate you flew past without going through it (it is `next` until you do). */
  missed: number | null = null;
  /** Have we flown through the start gate since GO? (it starts lap 1's gates) */
  private started = false;
  private readonly last: P = { x: 0, y: 0, z: 0 };
  private hasLast = false;
  private readonly events: RaceEvent[] = [];

  constructor(
    readonly track: TrackDef,
    /** Best lap so far on this track, and its splits, to compare against. */
    public bestLap: number | null = null,
    public bestSplits: number[] | null = null,
  ) {
    this.gates = makeGates(track);
    this.laps = track.laps;
  }

  /** Through the start gate yet? (before that, the next gate is the start gate) */
  get hasStarted(): boolean {
    return this.started;
  }

  get total(): number {
    return this.lapTimes.reduce((a, b) => a + b, 0);
  }

  /** The current lap's time so far. */
  get lapClock(): number {
    return this.clock - this.lapStart;
  }

  /** Waiting: the pilot armed, so start the countdown. */
  arm(): void {
    if (this.phase === 'waiting') {
      this.phase = 'countdown';
      this.countdown = COUNTDOWN;
    }
  }

  /** Disarmed during the countdown: wait again. */
  disarm(): void {
    if (this.phase === 'countdown') {
      this.phase = 'waiting';
      this.countdown = COUNTDOWN;
    }
  }

  /** The quad was moved without flying (continue after a crash): don't count gates on the jump. */
  teleported(p: P): void {
    this.last.x = p.x;
    this.last.y = p.y;
    this.last.z = p.z;
    this.hasLast = true;
  }

  /** Events since the last call (gates, laps, GO, finish). */
  takeEvents(): RaceEvent[] {
    return this.events.splice(0);
  }

  /** Move the race on by dt with the quad now at p. */
  step(dt: number, p: P): void {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'racing';
        this.clock = 0;
        this.lap = 1;
        this.lapStart = 0;
        this.events.push({ kind: 'go' });
      }
    } else if (this.phase === 'racing') {
      this.clock += dt;
      if (this.hasLast) this.check(this.last, p);
    }
    this.teleported(p);
  }

  private check(a: P, b: P): void {
    const n = this.gates.length;
    const want = this.next;
    const c = this.gates[want].cross(a, b);
    if (c === 'through') {
      this.pass(want);
      return;
    }
    if (c === 'missed') {
      this.miss(want);
      return;
    }
    // through a later gate of this lap without the one you should have: that one was missed
    for (let k = 1; k < n; k++) {
      const j = (want + k) % n;
      if (j === 0 && !this.started) break;
      if (this.gates[j].cross(a, b) === 'through') {
        this.miss(want);
        return;
      }
      if (j === 0) break; // the finish line ends this lap's gates
    }
  }

  private miss(gate: number): void {
    if (this.missed === gate) return;
    this.missed = gate;
    this.events.push({ kind: 'missed', gate });
  }

  private pass(gate: number): void {
    this.missed = null;
    const n = this.gates.length;
    if (gate === 0 && this.started) {
      // the finish line: a lap done
      const time = this.clock - this.lapStart;
      this.splits[0] = time;
      const best = this.bestLap === null || time < this.bestLap;
      this.lapTimes.push(time);
      const delta = this.bestSplits && this.bestSplits[0] !== undefined ? time - this.bestSplits[0] : null;
      this.events.push({ kind: 'gate', gate, split: time, delta });
      this.events.push({ kind: 'lap', lap: this.lap, time, best });
      if (best) {
        this.bestLap = time;
        this.bestSplits = this.splits.slice();
      }
      if (this.lap >= this.laps) {
        this.phase = 'finished';
        this.next = 0;
        this.events.push({ kind: 'finish', total: this.total });
        return;
      }
      this.lap++;
      this.lapStart = this.clock;
      this.splits = [];
      this.next = 1 % n;
      return;
    }
    // the start gate on lap 1 opens the lap's gates; every other gate is a split
    if (gate === 0) {
      this.started = true;
      this.events.push({ kind: 'gate', gate, split: this.clock - this.lapStart, delta: null });
      this.next = 1 % n;
      return;
    }
    const split = this.clock - this.lapStart;
    this.splits[gate] = split;
    const ref = this.bestSplits?.[gate];
    this.events.push({ kind: 'gate', gate, split, delta: ref === undefined ? null : split - ref });
    this.next = (gate + 1) % n;
  }
}
