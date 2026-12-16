import type { StickInput } from './types';

/**
 * Turns an Xbox / PlayStation controller ("standard" mapping in the browser)
 * into sticks. Pure functions: no browser APIs, so they can be unit-tested.
 *
 * Standard mapping: axes 0/1 = left stick x/y, 2/3 = right stick x/y
 * (y is -1 when pushed UP). Buttons: 0 A/✕, 1 B/○, 2 X/□, 3 Y/△,
 * 4/5 bumpers, 6/7 triggers, 8 View/Share, 9 Menu/Options, 12–15 d-pad.
 */
export const BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  VIEW: 8,
  MENU: 9,
} as const;

/** Small stick wobble around centre is ignored; the rest is rescaled to stay smooth. */
export function deadband(v: number, db: number): number {
  const a = Math.abs(v);
  if (a <= db) return 0;
  return (Math.sign(v) * (a - db)) / (1 - db);
}

export interface PadSticks {
  /** Each -1..1, up/right positive. */
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

export function readPadSticks(axes: readonly number[], db: number): PadSticks {
  const ax = (i: number): number => (typeof axes[i] === 'number' ? axes[i] : 0);
  return {
    lx: deadband(ax(0), db),
    ly: -deadband(ax(1), db),
    rx: deadband(ax(2), db),
    ry: -deadband(ax(3), db),
  };
}

/**
 * Apply stick mode and throttle style. `out.throttle` must hold last frame's
 * throttle (used by the 'hold' style).
 */
export function mapPadSticks(
  p: PadSticks,
  stickMode: 1 | 2,
  throttleStyle: 'stick' | 'hold',
  dt: number,
  out: StickInput,
): StickInput {
  // Mode 2: left = throttle + yaw, right = pitch + roll
  // Mode 1: left = pitch + yaw,    right = throttle + roll
  const thrAxis = stickMode === 2 ? p.ly : p.ry;
  const pitchAxis = stickMode === 2 ? p.ry : p.ly;
  out.yaw = p.lx;
  out.roll = p.rx;
  out.pitch = pitchAxis;
  if (throttleStyle === 'stick') {
    out.throttle = (thrAxis + 1) / 2;
  } else {
    // full stick changes the throttle by 60% per second
    out.throttle = Math.min(1, Math.max(0, out.throttle + thrAxis * 0.6 * dt));
  }
  return out;
}
