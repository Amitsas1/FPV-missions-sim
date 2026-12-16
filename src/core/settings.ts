import type { RatePresetName } from '../flight/config';
import type { FlightMode } from '../flight/controller';

/** Everything the player can change, saved in this browser (localStorage). */
export interface Settings {
  /** Mode 2 (most pilots): left stick throttle + yaw. Mode 1: left stick pitch + yaw. */
  stickMode: 1 | 2;
  /**
   * Gamepad throttle:
   *  'stick' = stick position is the throttle (bottom 0%, centre 50%, top 100%)
   *  'hold'  = push up/down to change it; let go and it stays
   */
  throttleStyle: 'stick' | 'hold';
  /** Rates for keyboard and gamepad. */
  ratePreset: RatePresetName;
  /** Rates for a calibrated radio. */
  radioRatePreset: RatePresetName;
  flightMode: FlightMode;
  airMode: boolean;
  /** FPV camera tilt, degrees (0–60). */
  uptilt: number;
  /** Horizontal field of view, degrees. */
  fov: number;
  camera: 'fpv' | 'chase';
  showHelp: boolean;
  /** Graphics: 'auto' = Low on phones and tablets, High on computers. */
  quality: 'auto' | 'low' | 'high';
  /** Touch sticks: radius, and distance from the side and bottom edges (CSS px). */
  stickSize: number;
  stickInsetX: number;
  stickInsetY: number;
}

export const DEFAULT_SETTINGS: Settings = {
  stickMode: 2,
  throttleStyle: 'stick',
  ratePreset: 'soft',
  radioRatePreset: 'radio',
  flightMode: 'angle',
  airMode: true,
  uptilt: 25,
  fov: 110,
  camera: 'fpv',
  showHelp: true,
  quality: 'auto',
  stickSize: 70,
  stickInsetX: 40,
  stickInsetY: 30,
};

const KEY = 'fpvmissions.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitize({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) });
  } catch {
    // private browsing or corrupt data: fall back to defaults
  }
  // first visit: the keyboard help box is no use on a phone
  const touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
  return { ...DEFAULT_SETTINGS, showHelp: !touch };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage full or blocked: settings just won't persist
  }
}

/** Keep hand-edited or old saved values inside sensible limits. */
export function sanitize(s: Settings): Settings {
  const num = (v: unknown, lo: number, hi: number, d: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  return {
    stickMode: s.stickMode === 1 ? 1 : 2,
    throttleStyle: s.throttleStyle === 'hold' ? 'hold' : 'stick',
    ratePreset: s.ratePreset === 'radio' ? 'radio' : 'soft',
    radioRatePreset: s.radioRatePreset === 'soft' ? 'soft' : 'radio',
    flightMode: s.flightMode === 'acro' ? 'acro' : 'angle',
    airMode: s.airMode !== false,
    uptilt: num(s.uptilt, 0, 60, DEFAULT_SETTINGS.uptilt),
    fov: num(s.fov, 70, 150, DEFAULT_SETTINGS.fov),
    camera: s.camera === 'chase' ? 'chase' : 'fpv',
    showHelp: s.showHelp !== false,
    quality: s.quality === 'low' || s.quality === 'high' ? s.quality : 'auto',
    stickSize: num(s.stickSize, 45, 120, DEFAULT_SETTINGS.stickSize),
    stickInsetX: num(s.stickInsetX, 0, 250, DEFAULT_SETTINGS.stickInsetX),
    stickInsetY: num(s.stickInsetY, 0, 200, DEFAULT_SETTINGS.stickInsetY),
  };
}
