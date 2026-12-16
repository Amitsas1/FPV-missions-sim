/**
 * Runs physics at a fixed rate (e.g. 500 times a second) no matter how fast
 * the screen refreshes. Each rendered frame adds its real duration to a
 * "time bank"; we then take as many fixed steps as the bank pays for.
 * Same inputs → same flight on a 30 Hz phone and a 144 Hz monitor.
 */
export class FixedStep {
  readonly dt: number;
  private acc = 0;
  /** Steps taken by the last advance() call. */
  lastSteps = 0;

  constructor(
    hz: number,
    /** Never simulate more than this much time in one frame (tab was asleep, etc.). */
    private readonly maxFrame = 0.1,
  ) {
    this.dt = 1 / hz;
  }

  /**
   * Run `step` for every whole physics tick in `frameSeconds`.
   * Returns how far (0..1) we are into the next tick, for smooth drawing.
   */
  advance(frameSeconds: number, step: (dt: number) => void): number {
    this.acc += Math.min(Math.max(frameSeconds, 0), this.maxFrame);
    let n = 0;
    // tiny tolerance so float rounding doesn't drop a whole tick
    while (this.acc >= this.dt - 1e-9) {
      step(this.dt);
      this.acc -= this.dt;
      n++;
    }
    if (this.acc < 0) this.acc = 0;
    this.lastSteps = n;
    return this.acc / this.dt;
  }

  reset(): void {
    this.acc = 0;
  }
}
