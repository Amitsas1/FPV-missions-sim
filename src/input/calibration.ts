import type { ArmCal, AxisCal, RadioProfile } from './radioProfile';

/**
 * The radio calibration wizard's logic, separate from its screen so it can
 * be tested with a pretend radio.
 *
 * The pilot moves one stick at a time; we watch which channel moves most and
 * in which direction. No pressing "Next" with a hand off the sticks: each
 * step moves on by itself once the stick is held, then released.
 */
export type CalStep =
  | 'centre' // sticks centred, throttle down, switches off → press Start
  | 'throttle' // throttle fully up
  | 'yaw' // yaw right
  | 'pitch' // pitch forward
  | 'roll' // roll right
  | 'range' // circle both sticks to every corner
  | 'arm' // flip the arm switch
  | 'done';

export const STEP_ORDER: CalStep[] = ['centre', 'throttle', 'yaw', 'pitch', 'roll', 'range', 'arm', 'done'];

type StickName = 'throttle' | 'yaw' | 'pitch' | 'roll';

interface Detected {
  axis: number;
  /** Value while held at the end (top / right / forward). */
  held: number;
}

/** Deviation from rest that counts as "this stick was moved". */
const MOVE = 0.5;
/** Back within this of rest counts as "released". */
const RELEASED = 0.15;
/** How long a position must be held before it is accepted, seconds. */
const HOLD = 0.4;
/** Axes reading beyond this at rest are not sticks (e.g. a Windows hat switch reads 1.28). */
const NOT_A_STICK = 1.05;

export class Calibration {
  step: CalStep = 'centre';
  /** true while we wait for the pilot to let go of the stick just detected. */
  waitingForRelease = false;
  /** Axis currently being held (for highlighting in the UI), -1 if none. */
  candidate = -1;

  baseline: number[] = [];
  baseButtons: boolean[] = [];
  readonly min: number[] = [];
  readonly max: number[] = [];
  readonly found: Partial<Record<StickName, Detected>> = {};
  arm: ArmCal | null = null;

  private holdTime = 0;
  private releaseAxis = -1;
  private stillTime = 0;

  constructor(readonly padId: string) {}

  /** Axes already given a job. */
  usedAxes(): number[] {
    return Object.values(this.found).map((d) => d!.axis);
  }

  /** Step 1: the pilot says sticks are centred, throttle down, switches off. */
  start(axes: readonly number[], buttons: readonly boolean[]): void {
    this.baseline = [...axes];
    this.baseButtons = [...buttons];
    this.min.length = 0;
    this.max.length = 0;
    axes.forEach((v, i) => {
      this.min[i] = v;
      this.max[i] = v;
    });
    for (const k of Object.keys(this.found)) delete this.found[k as StickName];
    this.arm = null;
    this.goto('throttle');
  }

  restart(): void {
    this.goto('centre');
  }

  skipArm(): void {
    if (this.step === 'arm') {
      this.arm = null;
      this.goto('done');
    }
  }

  /** Coverage 0..1 of each stick during the 'range' step (for progress bars). */
  rangeProgress(): number {
    const sticks: StickName[] = ['yaw', 'pitch', 'roll'];
    let total = 0;
    for (const s of sticks) {
      const d = this.found[s];
      if (!d) continue;
      const b = this.baseline[d.axis];
      const lo = Math.min(1, (b - this.min[d.axis]) / 0.6);
      const hi = Math.min(1, (this.max[d.axis] - b) / 0.6);
      total += (Math.max(0, lo) + Math.max(0, hi)) / 2;
    }
    return total / sticks.length;
  }

  /** Feed the radio's current state every frame. */
  feed(axes: readonly number[], buttons: readonly boolean[], dt: number): void {
    if (this.step === 'centre' || this.step === 'done') return;
    axes.forEach((v, i) => {
      if (this.min[i] === undefined || v < this.min[i]) this.min[i] = v;
      if (this.max[i] === undefined || v > this.max[i]) this.max[i] = v;
    });

    if (this.waitingForRelease) {
      const i = this.releaseAxis;
      if (Math.abs(axes[i] - this.baseline[i]) < RELEASED) {
        this.waitingForRelease = false;
        this.advance();
      }
      return;
    }

    switch (this.step) {
      case 'throttle':
      case 'yaw':
      case 'pitch':
      case 'roll':
        this.detectStick(this.step, axes, dt);
        break;
      case 'range':
        this.checkRange(axes, dt);
        break;
      case 'arm':
        this.detectArm(axes, buttons, dt);
        break;
    }
  }

  private detectStick(name: StickName, axes: readonly number[], dt: number): void {
    const used = this.usedAxes();
    let best = -1;
    let bestDev = 0;
    axes.forEach((v, i) => {
      if (used.includes(i) || Math.abs(this.baseline[i]) > NOT_A_STICK) return;
      const dev = Math.abs(v - this.baseline[i]);
      if (dev > bestDev) {
        bestDev = dev;
        best = i;
      }
    });
    if (best < 0 || bestDev < MOVE) {
      this.candidate = -1;
      this.holdTime = 0;
      return;
    }
    if (best !== this.candidate) {
      this.candidate = best;
      this.holdTime = 0;
      return;
    }
    this.holdTime += dt;
    if (this.holdTime >= HOLD) {
      this.found[name] = { axis: best, held: axes[best] };
      this.candidate = -1;
      this.waitingForRelease = true;
      this.releaseAxis = best;
    }
  }

  private checkRange(axes: readonly number[], dt: number): void {
    if (this.rangeProgress() < 0.98) {
      this.stillTime = 0;
      return;
    }
    // all corners reached: move on once the sticks are back at rest
    const atRest = (['yaw', 'pitch', 'roll'] as StickName[]).every((s) => {
      const a = this.found[s]!.axis;
      return Math.abs(axes[a] - this.baseline[a]) < RELEASED;
    });
    this.stillTime = atRest ? this.stillTime + dt : 0;
    if (this.stillTime >= 0.3) this.advance();
  }

  private detectArm(axes: readonly number[], buttons: readonly boolean[], dt: number): void {
    const used = this.usedAxes();
    // a switch reported as a button
    const b = buttons.findIndex((p, i) => p && !this.baseButtons[i]);
    // or as an axis (EdgeTX usually sends switches as extra axes)
    let best = -1;
    let bestDev = 0;
    axes.forEach((v, i) => {
      if (used.includes(i) || Math.abs(this.baseline[i]) > NOT_A_STICK) return;
      const dev = Math.abs(v - this.baseline[i]);
      if (dev > bestDev) {
        bestDev = dev;
        best = i;
      }
    });
    const key = b >= 0 ? 1000 + b : bestDev >= MOVE ? best : -1;
    if (key < 0) {
      this.candidate = -1;
      this.holdTime = 0;
      return;
    }
    if (key !== this.candidate) {
      this.candidate = key;
      this.holdTime = 0;
      return;
    }
    this.holdTime += dt;
    if (this.holdTime < 0.3) return;
    if (b >= 0) {
      this.arm = { kind: 'button', index: b, threshold: 0, onAbove: true };
    } else {
      const on = axes[best];
      const off = this.baseline[best];
      this.arm = { kind: 'axis', index: best, threshold: (on + off) / 2, onAbove: on > off };
    }
    this.candidate = -1;
    this.goto('done');
  }

  private advance(): void {
    const i = STEP_ORDER.indexOf(this.step);
    this.goto(STEP_ORDER[Math.min(i + 1, STEP_ORDER.length - 1)]);
  }

  private goto(step: CalStep): void {
    this.step = step;
    this.holdTime = 0;
    this.stillTime = 0;
    this.candidate = -1;
    this.waitingForRelease = false;
  }

  /** The finished profile (only valid once step is 'done'). */
  result(): RadioProfile | null {
    const f = this.found;
    if (!f.throttle || !f.yaw || !f.pitch || !f.roll) return null;
    const thr = f.throttle;
    const down = this.baseline[thr.axis];
    const throttle: AxisCal = {
      axis: thr.axis,
      min: Math.min(this.min[thr.axis], down),
      max: Math.max(this.max[thr.axis], down),
      center: down,
      invert: thr.held < down,
    };
    const stick = (d: Detected): AxisCal => {
      const c = this.baseline[d.axis];
      // if a side was never reached, assume the radio is symmetric
      const reachHi = this.max[d.axis] - c;
      const reachLo = c - this.min[d.axis];
      return {
        axis: d.axis,
        center: c,
        min: reachLo > 0.2 ? this.min[d.axis] : c - Math.max(reachHi, 0.2),
        max: reachHi > 0.2 ? this.max[d.axis] : c + Math.max(reachLo, 0.2),
        invert: d.held < c,
      };
    };
    return {
      padId: this.padId,
      throttle,
      yaw: stick(f.yaw),
      pitch: stick(f.pitch),
      roll: stick(f.roll),
      arm: this.arm,
      created: Date.now(),
    };
  }
}
