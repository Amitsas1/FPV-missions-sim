import { describe, expect, it } from 'vitest';
import { touchToStick } from '../input/touchSticks';
import { effectiveQuality, nextScale } from './quality';
import { type Settings, defaultSettings, sanitize } from './settings';

describe('dynamic resolution', () => {
  it('drops 10% after a slow second', () => {
    expect(nextScale(1, 22, 0)).toEqual({ scale: 0.9, goodWindows: 0 });
  });
  it('never goes below 60%', () => {
    expect(nextScale(0.6, 40, 0).scale).toBe(0.6);
  });
  it('climbs back only after three fast seconds in a row', () => {
    let st = { scale: 0.8, goodWindows: 0 };
    st = nextScale(st.scale, 16.7, st.goodWindows);
    st = nextScale(st.scale, 16.7, st.goodWindows);
    expect(st.scale).toBe(0.8);
    st = nextScale(st.scale, 16.7, st.goodWindows);
    expect(st.scale).toBe(0.9);
  });
  it('a slow second resets the count', () => {
    let st = { scale: 0.8, goodWindows: 2 };
    st = nextScale(st.scale, 17.6, st.goodWindows); // borderline: neither
    expect(st.goodWindows).toBe(0);
  });
  it('stays at 100% on a smooth 60 Hz screen', () => {
    expect(nextScale(1, 16.7, 0)).toEqual({ scale: 1, goodWindows: 0 });
  });
});

describe('graphics quality', () => {
  it('is Low on phones and High on computers when set to Auto', () => {
    expect(effectiveQuality('auto', true)).toBe('low');
    expect(effectiveQuality('auto', false)).toBe('high');
  });
  it('gives Ultra only to computers (a phone asking for it gets High)', () => {
    expect(effectiveQuality('ultra', false)).toBe('ultra');
    expect(effectiveQuality('ultra', true)).toBe('high');
    expect(effectiveQuality('low', false)).toBe('low');
    expect(effectiveQuality('high', true)).toBe('high');
  });
  it('keeps Ultra in the saved settings, and anything unknown becomes Auto', () => {
    const saved = (quality: string) => sanitize({ ...defaultSettings(), quality } as unknown as Settings).quality;
    expect(saved('ultra')).toBe('ultra');
    expect(saved('extreme')).toBe('auto');
  });
});

describe('touch sticks', () => {
  it('maps a finger position to stick values, up and right positive', () => {
    expect(touchToStick(150, 100, 100, 100, 50)).toEqual({ h: 1, v: 0 });
    expect(touchToStick(100, 50, 100, 100, 50)).toEqual({ h: 0, v: 1 });
    expect(touchToStick(75, 125, 100, 100, 50)).toEqual({ h: -0.5, v: -0.5 });
  });
  it('clamps a finger outside the circle to full stick', () => {
    expect(touchToStick(400, 400, 100, 100, 50)).toEqual({ h: 1, v: -1 });
  });
});
