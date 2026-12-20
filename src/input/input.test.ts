import { describe, expect, it } from 'vitest';
import { RATE_PRESETS } from '../flight/config';
import { DEFAULT_SETTINGS, defaultSettings, sanitize, type Settings } from '../core/settings';
import { BTN, deadband, mapPadSticks, readPadSticks } from './standardMap';
import { GamepadInput } from './gamepad';
import { KeyboardInput } from './keyboard';
import { type RadioProfile, spareSwitchFlipped } from './radioProfile';
import { HOLD_FOR_START, type StickInput } from './types';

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
    expect(s.padRates.rates.roll.max).toBe(300); // soft
  });

  it('turns the old preset names into editable rates', () => {
    const old = { ...DEFAULT_SETTINGS, ratePreset: 'radio', radioRatePreset: 'soft' } as unknown as Settings;
    const s = sanitize(old);
    expect(s.padRates.rates.roll.max).toBe(670);
    expect(s.radioRates.rates.roll.max).toBe(300);
    expect('ratePreset' in s).toBe(false);
  });

  it('keeps rates sensible and never shares the preset objects', () => {
    const s = defaultSettings();
    s.radioRates.rates.yaw.max = 5;
    expect(RATE_PRESETS.radio.rates.yaw.max).toBe(670);
    const t = sanitize({ ...s, padRates: { ...s.padRates, rates: { ...s.padRates.rates, roll: { center: 400, max: 100, expo: 3 } } } });
    expect(t.padRates.rates.roll).toEqual({ center: 400, max: 400, expo: 1 });
    expect(t.radioRates.rates.yaw.max).toBe(70); // 5 → at least the centre speed (70)
  });
});

describe('continue or start again after a crash', () => {
  it('keyboard: R continues from the crash spot, Shift+R goes back to the start', () => {
    const handlers: Record<string, (e: unknown) => void> = {};
    const target = { addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn) };
    const kb = new KeyboardInput(target as unknown as Window);
    const key = (shiftKey: boolean): void => {
      handlers.keydown({ code: 'KeyR', shiftKey, repeat: false, target: null, preventDefault: () => {} });
      handlers.keyup({ code: 'KeyR', shiftKey, repeat: false, target: null, preventDefault: () => {} });
    };
    key(false);
    key(true);
    expect(kb.takeActions()).toEqual(['continue', 'reset']);
  });

  it('gamepad: tapping B continues, holding it goes back to the start (once)', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
    const pad = { id: 'Xbox Wireless Controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    const nav = navigator as Navigator & { getGamepads?: () => unknown[] };
    const had = Object.getOwnPropertyDescriptor(nav, 'getGamepads');
    Object.defineProperty(nav, 'getGamepads', { value: () => [pad], configurable: true });
    try {
      const g = new GamepadInput();
      const frames = (pressed: boolean, seconds: number): void => {
        buttons[BTN.B].pressed = pressed;
        for (let t = 0; t < seconds; t += 1 / 60) g.update(1 / 60);
      };
      frames(true, 0.2);
      frames(false, 0.1);
      expect(g.takeActions()).toEqual(['continue']);
      frames(true, HOLD_FOR_START + 0.5);
      expect(g.takeActions()).toEqual(['reset']); // while still held, and only once
      frames(false, 0.1);
      expect(g.takeActions()).toEqual([]); // letting go after a hold is not a continue too
    } finally {
      if (had) Object.defineProperty(nav, 'getGamepads', had);
      else delete (nav as { getGamepads?: unknown }).getGamepads;
    }
  });

  it('keeps the Crashes setting sensible (Normal by default and for old saves)', () => {
    expect(DEFAULT_SETTINGS.crashes).toBe('normal');
    expect(sanitize({ ...DEFAULT_SETTINGS, crashes: 'silly' } as unknown as Settings).crashes).toBe('normal');
    expect(sanitize({ ...DEFAULT_SETTINGS, crashes: 'easy' }).crashes).toBe('easy');
    const old = { ...DEFAULT_SETTINGS } as Partial<Settings>;
    delete old.crashes;
    expect(sanitize(old as Settings).crashes).toBe('normal');
  });

  it('keeps the delivery drone speed between 20 and 60 km/h in steps of 5 (25 by default and for old saves)', () => {
    const speed = (v: unknown) => sanitize({ ...DEFAULT_SETTINGS, deliverySpeed: v } as unknown as Settings).deliverySpeed;
    expect(DEFAULT_SETTINGS.deliverySpeed).toBe(25);
    expect(speed(45)).toBe(45);
    expect(speed(43)).toBe(45);
    expect(speed(5)).toBe(20);
    expect(speed(200)).toBe(60);
    expect(speed('fast')).toBe(25);
    const old = { ...DEFAULT_SETTINGS } as Partial<Settings>;
    delete old.deliverySpeed;
    expect(sanitize(old as Settings).deliverySpeed).toBe(25);
  });
});

describe('the balloon hunt hint', () => {
  it('keyboard: G asks for a hint', () => {
    const handlers: Record<string, (e: unknown) => void> = {};
    const target = { addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn) };
    const kb = new KeyboardInput(target as unknown as Window);
    handlers.keydown({ code: 'KeyG', shiftKey: false, repeat: false, target: null, preventDefault: () => {} });
    expect(kb.takeActions()).toEqual(['hint']);
  });

  it('gamepad: LB or RB asks for a hint', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
    const pad = { id: 'Xbox Wireless Controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    const nav = navigator as Navigator & { getGamepads?: () => unknown[] };
    const had = Object.getOwnPropertyDescriptor(nav, 'getGamepads');
    Object.defineProperty(nav, 'getGamepads', { value: () => [pad], configurable: true });
    try {
      const g = new GamepadInput();
      g.update(1 / 60);
      buttons[BTN.LB].pressed = true;
      g.update(1 / 60);
      g.update(1 / 60);
      buttons[BTN.LB].pressed = false;
      buttons[BTN.RB].pressed = true;
      g.update(1 / 60);
      expect(g.takeActions()).toEqual(['hint', 'hint']);
    } finally {
      if (had) Object.defineProperty(nav, 'getGamepads', had);
      else delete (nav as { getGamepads?: unknown }).getGamepads;
    }
  });

  it('radio: flipping a spare switch asks for a hint; sticks, the arm switch and a slow knob do not', () => {
    const cal = (axis: number) => ({ axis, min: -1, center: 0, max: 1, invert: false });
    const p: RadioProfile = { padId: 'r', throttle: cal(0), roll: cal(1), pitch: cal(2), yaw: cal(3), arm: { kind: 'axis', index: 4, threshold: 0, onAbove: true }, created: 0 };
    const base = [0, 0, 0, 0, -1, -1, 0];
    const flip = (i: number, v: number): number[] => base.map((x, k) => (k === i ? v : x));
    expect(spareSwitchFlipped(base, flip(5, 1), [], [], p)).toBe(true); // switch on channel 6
    expect(spareSwitchFlipped(base, flip(4, 1), [], [], p)).toBe(false); // the arm switch
    expect(spareSwitchFlipped(base, flip(0, 1), [], [], p)).toBe(false); // full throttle
    expect(spareSwitchFlipped(base, flip(6, 0.1), [], [], p)).toBe(false); // a knob turned a bit
    expect(spareSwitchFlipped(base, base, [false], [true], p)).toBe(true); // a button
    expect(spareSwitchFlipped(base, base, [true], [true], p)).toBe(false); // held, not pressed again
  });
});
