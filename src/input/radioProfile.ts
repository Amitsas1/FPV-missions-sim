import type { StickInput } from './types';

/**
 * How one radio's channels map to the four sticks and the arm switch.
 * EdgeTX/OpenTX radios show up as a generic USB joystick whose axis order
 * and direction differ per radio, OS and browser, so this comes from the
 * calibration wizard and is saved per radio name.
 */
export interface AxisCal {
  /** Index into Gamepad.axes. */
  axis: number;
  min: number;
  /** Rest position (sticks only; for throttle it equals min or max). */
  center: number;
  max: number;
  /** Flip direction so up / right / forward come out positive. */
  invert: boolean;
}

export interface ArmCal {
  kind: 'axis' | 'button';
  index: number;
  /** Axis only: armed when the value is on this side of `threshold`. */
  threshold: number;
  onAbove: boolean;
}

export interface RadioProfile {
  /** Gamepad.id of the radio, e.g. "EdgeTX RadioMaster TX16S Joystick". */
  padId: string;
  throttle: AxisCal;
  roll: AxisCal;
  pitch: AxisCal;
  yaw: AxisCal;
  /** null = no arm switch chosen: arm with the sticks (throttle down + yaw right). */
  arm: ArmCal | null;
  created: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Throttle channel → 0..1. */
export function throttleValue(v: number, c: AxisCal): number {
  const span = c.max - c.min || 1;
  const t = clamp((v - c.min) / span, 0, 1);
  return c.invert ? 1 - t : t;
}

/** Centred stick channel → -1..1, scaled separately on each side of centre. */
export function stickValue(v: number, c: AxisCal, deadband: number): number {
  let n = v >= c.center ? (v - c.center) / (c.max - c.center || 1) : (v - c.center) / (c.center - c.min || 1);
  n = clamp(n, -1, 1);
  if (c.invert) n = -n;
  const a = Math.abs(n);
  if (a <= deadband) return 0;
  return (Math.sign(n) * (a - deadband)) / (1 - deadband);
}

/** null when there is no arm switch (stick arming is handled by the caller). */
export function armValue(axes: readonly number[], buttons: readonly boolean[], arm: ArmCal | null): boolean | null {
  if (!arm) return null;
  if (arm.kind === 'button') return buttons[arm.index] === true;
  const v = axes[arm.index] ?? 0;
  return arm.onAbove ? v > arm.threshold : v < arm.threshold;
}

/** Fill throttle/roll/pitch/yaw from raw radio channels. Arm is left to the caller. */
export function mapRadio(axes: readonly number[], p: RadioProfile, out: StickInput, deadband = 0.02): StickInput {
  const ax = (i: number): number => (typeof axes[i] === 'number' ? axes[i] : 0);
  out.throttle = throttleValue(ax(p.throttle.axis), p.throttle);
  out.roll = stickValue(ax(p.roll.axis), p.roll, deadband);
  out.pitch = stickValue(ax(p.pitch.axis), p.pitch, deadband);
  out.yaw = stickValue(ax(p.yaw.axis), p.yaw, deadband);
  return out;
}

// ---- saved profiles, one per radio name ----

const KEY = 'fpvmissions.radios.v1';

export function loadProfiles(): Record<string, RadioProfile> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw) as Record<string, RadioProfile>;
      if (data && typeof data === 'object') return data;
    }
  } catch {
    // ignore corrupt or blocked storage
  }
  return {};
}

export function saveProfile(p: RadioProfile): void {
  const all = loadProfiles();
  all[p.padId] = p;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // storage blocked: the profile works until the page is closed
  }
}

export function deleteProfile(padId: string): void {
  const all = loadProfiles();
  delete all[padId];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

/**
 * Was a spare switch flipped since the last reading? Any channel that isn't
 * a stick or the arm switch jumping by at least half its range (a knob turned
 * slowly doesn't count), or any button but the arm button pressed.
 */
export function spareSwitchFlipped(
  prevAxes: readonly number[],
  axes: readonly number[],
  prevButtons: readonly boolean[],
  buttons: readonly boolean[],
  p: RadioProfile,
): boolean {
  const used = new Set([p.throttle.axis, p.roll.axis, p.pitch.axis, p.yaw.axis]);
  if (p.arm?.kind === 'axis') used.add(p.arm.index);
  for (let i = 0; i < axes.length; i++) {
    if (used.has(i) || typeof prevAxes[i] !== 'number') continue;
    if (Math.abs(axes[i] - prevAxes[i]) >= 0.9) return true;
  }
  for (let i = 0; i < buttons.length; i++) {
    if (p.arm?.kind === 'button' && p.arm.index === i) continue;
    if (buttons[i] === true && prevButtons[i] !== true) return true;
  }
  return false;
}
