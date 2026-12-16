/**
 * Phone helpers: fullscreen + landscape lock, keeping the screen awake.
 * Every call is safe on browsers that lack the feature (it just does nothing).
 */

export function canFullscreen(): boolean {
  return document.fullscreenEnabled === true;
}

export function isFullscreen(): boolean {
  return document.fullscreenElement !== null;
}

/** Must be called straight from a tap or click. Android Chrome only allows the landscape lock in fullscreen. */
export async function toggleFullscreen(): Promise<void> {
  try {
    if (isFullscreen()) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await orientation.lock?.('landscape').catch(() => undefined);
  } catch {
    // not allowed here (e.g. iPhone Safari): the Add to Home Screen tip covers it
  }
}

/** Running from the home screen as an installed web app (no browser bars). */
export function isStandalone(): boolean {
  return (
    matchMedia('(display-mode: fullscreen)').matches ||
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Keeps the screen on while `want` is true (Screen Wake Lock API).
 * The browser drops the lock when the tab is hidden, so we take it again
 * when the page comes back.
 */
export class ScreenAwake {
  private lock: WakeLockSentinel | null = null;
  private want = false;
  private pending = false;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.sync();
    });
  }

  set(want: boolean): void {
    if (want === this.want) return;
    this.want = want;
    this.sync();
  }

  private sync(): void {
    if (!('wakeLock' in navigator) || this.pending) return;
    if (this.want && !this.lock && document.visibilityState === 'visible') {
      this.pending = true;
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          this.lock = l;
          l.addEventListener('release', () => {
            this.lock = null;
          });
        })
        .catch(() => undefined)
        .finally(() => {
          this.pending = false;
          if (!this.want) this.sync();
        });
    } else if (!this.want && this.lock) {
      void this.lock.release();
      this.lock = null;
    }
  }
}
