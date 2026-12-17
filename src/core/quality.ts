/**
 * Graphics quality.
 *  - Ultra (desktop only): High, plus soft shading in corners and creases
 *    (ambient occlusion).
 *  - High: sharp (device pixel ratio, capped at 1.5 on phones, 2 on desktop).
 *  - Low: one render pixel per screen point (much less work on phones).
 * In both, if frames take longer than ~18 ms (below 55 fps) the resolution
 * drops in 10% steps (down to 60%), and climbs back when there is headroom.
 */
export type QualityMode = 'low' | 'high' | 'ultra';

/** The quality chosen in the settings ('auto' or a mode), as used on this device: Auto is Low on phones and High elsewhere; phones never get Ultra. */
export function effectiveQuality(setting: 'auto' | QualityMode, touchScreen: boolean): QualityMode {
  if (setting === 'auto') return touchScreen ? 'low' : 'high';
  if (setting === 'ultra' && touchScreen) return 'high';
  return setting;
}

export class Quality {
  mode: QualityMode = 'high';
  /** Dynamic resolution factor, 0.6..1. */
  scale = 1;

  private sum = 0;
  private frames = 0;
  private goodWindows = 0;

  constructor(
    private readonly maxPixelRatio: number,
    private readonly setPixelRatio: (pr: number) => void,
  ) {}

  setMode(mode: QualityMode): void {
    this.mode = mode;
    this.scale = 1;
    this.apply();
  }

  /** Pixel ratio before dynamic scaling. */
  base(): number {
    const dpr = window.devicePixelRatio || 1;
    return this.mode === 'low' ? Math.min(dpr, 1) : Math.min(dpr, this.maxPixelRatio);
  }

  apply(): void {
    this.setPixelRatio(this.base() * this.scale);
  }

  /** Call every frame with the frame time in ms. Decisions are made once a second. */
  frame(ms: number): void {
    if (ms > 100) return; // tab was in the background or a dialog was open: not a real frame
    this.sum += ms;
    this.frames++;
    if (this.sum < 1000) return;
    const next = nextScale(this.scale, this.sum / this.frames, this.goodWindows);
    this.goodWindows = next.goodWindows;
    if (next.scale !== this.scale) {
      this.scale = next.scale;
      this.apply();
    }
    this.sum = 0;
    this.frames = 0;
  }
}

/**
 * The resolution rule on its own (unit-tested): slow second → 10% down at
 * once; three fast seconds in a row → 10% back up.
 */
export function nextScale(scale: number, avgMs: number, goodWindows: number): { scale: number; goodWindows: number } {
  const round = (v: number): number => Math.round(v * 10) / 10;
  if (avgMs > 18) return { scale: round(Math.max(0.6, scale - 0.1)), goodWindows: 0 };
  if (avgMs < 17.2 && scale < 1) {
    const g = goodWindows + 1;
    if (g >= 3) return { scale: round(Math.min(1, scale + 0.1)), goodWindows: 0 };
    return { scale, goodWindows: g };
  }
  return { scale, goodWindows: 0 };
}
