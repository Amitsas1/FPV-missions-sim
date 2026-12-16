import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitize, type Settings } from '../core/settings';
import { deadband, mapPadSticks, readPadSticks } from './standardMap';
import type { StickInput } from './types';

const sticks = (): StickInput => ({ throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false });

describe('gamepad stick mapping', () => {
  it('ignores small wobble and still reaches full stick', () => {
    expect(deadband(0.05, 0.08)).toBe(0);
    expect(deadband(1, 0.08)).toBe(1);
    expect(deadband(-1, 0.08)).toBe(-1);
    expect(deadband(0.54, 0.08)).toBeCloseTo(0.5, 6);
  });

  it('flips the y axes so up is positive', () => {
    const p = readPadSticks([0, -1, 0, 1], 0.08);
    expect(p.ly).toBe(1);
    expect(p.ry).toBe(-1);
  });

  it('Mode 2: left stick is throttle + yaw, right stick is pitch + roll', () => {
    // left stick up and right; right stick forward and left
    const out = mapPadSticks({ lx: 0.5, ly: 1, rx: -0.5, ry: 1 }, 2, 'stick', 0.016, sticks());
    expect(out.throttle).toBe(1);
    expect(out.yaw).toBe(0.5);
    expect(out.pitch).toBe(1);
    expect(out.roll).toBe(-0.5);
  });

  it('Mode 1: left stick is pitch + yaw, right stick is throttle + roll', () => {
    const out = mapPadSticks({ lx: 0, ly: 1, rx: 0, ry: -1 }, 1, 'stick', 0.016, sticks());
    expect(out.pitch).toBe(1);
    expect(out.throttle).toBe(0);
  });

  it('stick throttle: bottom 0%, centre 50%, top 100%', () => {
    expect(mapPadSticks({ lx: 0, ly: -1, rx: 0, ry: 0 }, 2, 'stick', 0.016, sticks()).throttle).toBe(0);
    expect(mapPadSticks({ lx: 0, ly: 0, rx: 0, ry: 0 }, 2, 'stick', 0.016, sticks()).throttle).toBe(0.5);
  });

  it('hold throttle: changes while pushed, stays when released', () => {
    const s = sticks();
    for (let i = 0; i < 50; i++) mapPadSticks({ lx: 0, ly: 1, rx: 0, ry: 0 }, 2, 'hold', 0.01, s);
    expect(s.throttle).toBeCloseTo(0.3, 6); // 0.5 s × 60%/s
    for (let i = 0; i < 50; i++) mapPadSticks({ lx: 0, ly: 0, rx: 0, ry: 0 }, 2, 'hold', 0.01, s);
    expect(s.throttle).toBeCloseTo(0.3, 6);
    for (let i = 0; i < 200; i++) mapPadSticks({ lx: 0, ly: -1, rx: 0, ry: 0 }, 2, 'hold', 0.01, s);
    expect(s.throttle).toBe(0);
  });
});

describe('settings', () => {
  it('keeps bad saved values inside limits', () => {
    const bad = { ...DEFAULT_SETTINGS, uptilt: 400, fov: Number.NaN, stickMode: 3, ratePreset: 'x' } as unknown as Settings;
    const s = sanitize(bad);
    expect(s.uptilt).toBe(60);
    expect(s.fov).toBe(DEFAULT_SETTINGS.fov);
    expect(s.stickMode).toBe(2);
    expect(s.ratePreset).toBe('soft');
  });
});
