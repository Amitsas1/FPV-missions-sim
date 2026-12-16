import { describe, expect, it } from 'vitest';
import { Calibration } from './calibration';
import { armValue, mapRadio, type RadioProfile } from './radioProfile';
import type { StickInput } from './types';

/**
 * A pretend EdgeTX radio. Like real ones, its axis order and directions are
 * odd: throttle on axis 2 (reversed), roll 0, pitch 1 (reversed), yaw 3,
 * arm switch SA on axis 4, another switch on 5, and a hat-switch axis on 7
 * that reads 1.28 at rest (what Chrome on Windows reports).
 */
class FakeRadio {
  thr = 0; // 0..1
  roll = 0; // -1..1
  pitch = 0;
  yaw = 0;
  armSwitch = false;
  axes(): number[] {
    return [this.roll * 0.98, -this.pitch, 1 - 2 * this.thr, this.yaw, this.armSwitch ? 1 : -1, -1, 0, 1.28];
  }
}

const buttons: boolean[] = Array(8).fill(false);

function run(cal: Calibration, r: FakeRadio, seconds: number, set?: (t: number) => void): void {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    set?.(t);
    cal.feed(r.axes(), buttons, dt);
  }
}

/** arm: 'switch' flips SA, 'skip' skips the step, 'stop' returns while waiting at the arm step. */
function calibrate(r: FakeRadio, arm: 'switch' | 'skip' | 'stop' = 'switch', btns: boolean[] = buttons): Calibration {
  const cal = new Calibration('Fake EdgeTX Joystick');
  cal.start(r.axes(), btns);
  expect(cal.step).toBe('throttle');
  // throttle up, hold, back down
  run(cal, r, 0.8, () => (r.thr = 1));
  run(cal, r, 0.3, () => (r.thr = 0));
  expect(cal.step).toBe('yaw');
  run(cal, r, 0.8, () => (r.yaw = 1));
  run(cal, r, 0.3, () => (r.yaw = 0));
  expect(cal.step).toBe('pitch');
  run(cal, r, 0.8, () => (r.pitch = 1));
  run(cal, r, 0.3, () => (r.pitch = 0));
  expect(cal.step).toBe('roll');
  run(cal, r, 0.8, () => (r.roll = 1));
  run(cal, r, 0.3, () => (r.roll = 0));
  expect(cal.step).toBe('range');
  // circle both sticks
  run(cal, r, 2, (t) => {
    const a = t * Math.PI * 2;
    r.roll = Math.cos(a);
    r.pitch = Math.sin(a);
    r.yaw = Math.cos(a);
  });
  run(cal, r, 0.6, () => {
    r.roll = r.pitch = r.yaw = 0;
  });
  expect(cal.step).toBe('arm');
  if (arm === 'stop') return cal;
  if (arm === 'switch') run(cal, r, 0.6, () => (r.armSwitch = true));
  else cal.skipArm();
  expect(cal.step).toBe('done');
  r.armSwitch = false;
  return cal;
}

const out = (): StickInput => ({ throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false });

describe('radio calibration wizard', () => {
  it('finds every channel and its direction', () => {
    const r = new FakeRadio();
    const p = calibrate(r).result() as RadioProfile;
    expect(p).not.toBeNull();
    expect(p.throttle.axis).toBe(2);
    expect(p.throttle.invert).toBe(true);
    expect(p.roll.axis).toBe(0);
    expect(p.roll.invert).toBe(false);
    expect(p.pitch.axis).toBe(1);
    expect(p.pitch.invert).toBe(true);
    expect(p.yaw.axis).toBe(3);
    expect(p.arm).toMatchObject({ kind: 'axis', index: 4, onAbove: true });
  });

  it('maps the radio to correct sticks afterwards', () => {
    const r = new FakeRadio();
    const p = calibrate(r).result() as RadioProfile;
    const s = out();
    r.thr = 0;
    expect(mapRadio(r.axes(), p, s).throttle).toBeCloseTo(0, 3);
    r.thr = 1;
    expect(mapRadio(r.axes(), p, s).throttle).toBeCloseTo(1, 3);
    r.thr = 0.5;
    expect(mapRadio(r.axes(), p, s).throttle).toBeCloseTo(0.5, 3);
    r.pitch = 1;
    r.roll = -1;
    r.yaw = 0.5;
    mapRadio(r.axes(), p, s);
    expect(s.pitch).toBeCloseTo(1, 3);
    expect(s.roll).toBeCloseTo(-1, 3); // the 0.98-scaled axis still reaches full stick
    expect(s.yaw).toBeGreaterThan(0.45);
    expect(s.yaw).toBeLessThan(0.5);
    r.pitch = r.roll = r.yaw = 0;
    mapRadio(r.axes(), p, s);
    expect([s.pitch, s.roll, s.yaw]).toEqual([0, 0, 0]);
  });

  it('reads the arm switch', () => {
    const r = new FakeRadio();
    const p = calibrate(r).result() as RadioProfile;
    expect(armValue(r.axes(), buttons, p.arm)).toBe(false);
    r.armSwitch = true;
    expect(armValue(r.axes(), buttons, p.arm)).toBe(true);
  });

  it('can skip the arm switch (stick arming instead)', () => {
    const p = calibrate(new FakeRadio(), 'skip').result() as RadioProfile;
    expect(p.arm).toBeNull();
    expect(armValue([], [], p.arm)).toBeNull();
  });

  it('ignores the hat-switch axis and waits for a real hold', () => {
    const r = new FakeRadio();
    const cal = new Calibration('x');
    cal.start(r.axes(), buttons);
    // a quick flick is not enough
    run(cal, r, 0.2, () => (r.thr = 1));
    run(cal, r, 0.2, () => (r.thr = 0));
    expect(cal.step).toBe('throttle');
    expect(cal.found.throttle).toBeUndefined();
  });

  it('detects a switch reported as a button', () => {
    const r = new FakeRadio();
    const cal = calibrate(r, 'stop');
    const pressed = [...buttons];
    pressed[3] = true;
    for (let i = 0; i < 30; i++) cal.feed(r.axes(), pressed, 1 / 60);
    expect(cal.step).toBe('done');
    expect(cal.arm).toMatchObject({ kind: 'button', index: 3 });
  });
});
