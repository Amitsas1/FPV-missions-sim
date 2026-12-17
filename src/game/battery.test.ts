import { describe, expect, it } from 'vitest';
import { hoverThrottle, cloneConfig } from '../flight/config';
import { Battery, restingCellVoltage } from './battery';

const DT = 1 / 500;
const hover = Math.sqrt(1 / cloneConfig().quad.thrustToWeight);

/** Hold the four motors at `m` for `seconds`. */
function run(b: Battery, m: number, seconds: number, armed = true): void {
  const motor = [m, m, m, m];
  for (let i = 0; i < seconds / DT; i++) b.step(DT, motor, armed);
}

describe('battery', () => {
  it('starts full at 4.2 V a cell', () => {
    const b = new Battery();
    expect(b.cellVoltage).toBeCloseTo(4.2, 2);
    expect(restingCellVoltage(0)).toBeLessThan(3.4);
  });

  it('draws about 10-15 A in a hover and over 100 A at full throttle', () => {
    expect(hoverThrottle(cloneConfig())).toBeGreaterThan(0);
    const b = new Battery();
    run(b, hover, 1);
    expect(b.current).toBeGreaterThan(9);
    expect(b.current).toBeLessThan(16);
    run(b, 1, 0.5);
    expect(b.current).toBeGreaterThan(100);
  });

  it('sags under a punch and recovers after', () => {
    const b = new Battery();
    run(b, hover, 1);
    const hoverV = b.cellVoltage;
    run(b, 1, 1.5);
    const punchV = b.cellVoltage;
    expect(hoverV - punchV).toBeGreaterThan(0.4);
    expect(punchV).toBeGreaterThan(3.3); // a fresh pack holds up
    run(b, hover, 4);
    expect(b.cellVoltage).toBeGreaterThan(punchV + 0.35);
  });

  it('counts mAh and runs down over a few minutes of flying', () => {
    const b = new Battery();
    run(b, hover * 1.3, 60);
    expect(b.used).toBeGreaterThan(250);
    expect(b.used).toBeLessThan(600);
    const after1min = b.cellVoltage;
    run(b, hover * 1.3, 150);
    expect(b.cellVoltage).toBeLessThan(after1min);
    expect(b.warning).not.toBe('ok');
  });

  it('with battery management off it never runs down or warns', () => {
    const b = new Battery();
    b.drain = false;
    run(b, hover * 1.3, 240);
    expect(b.used).toBeGreaterThan(1000);
    expect(b.charge).toBe(1);
    run(b, hover, 2);
    expect(b.cellVoltage).toBeGreaterThan(4);
    expect(b.warning).toBe('ok');
  });

  it('draws only the electronics while disarmed, and timers split ON from FLY', () => {
    const b = new Battery();
    run(b, 0, 2, false);
    expect(b.current).toBeLessThan(1);
    expect(b.onTime).toBeCloseTo(2, 1);
    expect(b.flyTime).toBe(0);
    run(b, hover, 1);
    expect(b.flyTime).toBeCloseTo(1, 1);
    b.plugIn();
    expect(b.used).toBe(0);
    expect(b.onTime).toBe(0);
  });
});

describe('battery power', () => {
  it('gives full thrust on a fresh pack in a hover, less on a punch and when tired', () => {
    const b = new Battery();
    run(b, hover, 1);
    expect(b.powerScale).toBe(1);
    run(b, 1, 1);
    const punch = b.powerScale;
    expect(punch).toBeLessThan(0.95);
    expect(punch).toBeGreaterThan(0.75);
    run(b, hover * 1.3, 150);
    run(b, hover, 1);
    expect(b.powerScale).toBeLessThan(1);
  });

  it('dies when the pack is flat, and a fresh one brings it back', () => {
    const b = new Battery();
    run(b, hover * 1.3, 400);
    expect(b.dead).toBe(true);
    expect(b.powerScale).toBe(0);
    b.plugIn();
    expect(b.dead).toBe(false);
    expect(b.powerScale).toBe(1);
  });

  it('gives out on a hard punch with a nearly flat pack', () => {
    const b = new Battery();
    run(b, hover * 1.3, 222);
    expect(b.dead).toBe(false);
    run(b, 1, 3);
    expect(b.dead).toBe(true);
  });

  it('never weakens or dies with battery management off', () => {
    const b = new Battery();
    b.drain = false;
    run(b, 1, 30);
    expect(b.powerScale).toBe(1);
    expect(b.dead).toBe(false);
  });
});
