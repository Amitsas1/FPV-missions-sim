import { type FlightProfile, type RateCurve, type Toughness, RATE_PRESETS } from '../flight/config';
import type { FlightMode } from '../flight/controller';
import type { BotLevel } from '../game/bots/bot';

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
  /** Rates (and Angle mode tilt) for keyboard, gamepad and touch. */
  padRates: FlightProfile;
  /** Rates (and Angle mode tilt) for a calibrated radio. */
  radioRates: FlightProfile;
  flightMode: FlightMode;
  airMode: boolean;
  /** How easily you crash: Easy never, Normal above ~17 km/h, Hard above ~13 km/h (straight into a wall). */
  crashes: Toughness;
  /** Battery management: the pack runs down and warns LOW BATTERY at 3.5 V a cell. Off: it never empties. */
  battery: boolean;
  /** FPV camera tilt, degrees (0–60). */
  uptilt: number;
  /** Horizontal field of view, degrees. */
  fov: number;
  camera: 'fpv' | 'chase';
  showHelp: boolean;
  /** Two boxes at the bottom of the screen showing where the sticks are (controller and radio). */
  showSticks: boolean;
  /** Graphics: 'auto' = Low on phones and tablets, High on computers. */
  quality: 'auto' | 'low' | 'high' | 'ultra';
  /** Gate race: a dotted line from the quad to the next gate. */
  raceLine: boolean;
  /** Gate race: fly against a ghost of your best lap. */
  raceGhost: boolean;
  /** Game sounds (balloon pops, ring tag). */
  sound: boolean;
  /** Ring tag: how many bots (1–7) and how good they are. */
  tagBots: number;
  tagLevel: BotLevel | 'custom';
  /** Custom bots (when tagLevel is 'custom'): top speed % of your quad (40–110), agility % (0–100), aggression % (0 hide – 100 hunt), reaction s (0.1–1). */
  tagSpeed: number;
  tagAgility: number;
  tagAggression: number;
  tagReaction: number;
  /** Delivery drones' top speed, km/h (20–60 in steps of 5). */
  deliverySpeed: number;
  /** Touch sticks: radius, and distance from the side and bottom edges (CSS px). */
  stickSize: number;
  stickInsetX: number;
  stickInsetY: number;
}

/** Read-only: use defaultSettings() for a copy you can change. */
export const DEFAULT_SETTINGS: Readonly<Settings> = {
  stickMode: 2,
  throttleStyle: 'stick',
  padRates: RATE_PRESETS.soft,
  radioRates: RATE_PRESETS.radio,
  flightMode: 'angle',
  airMode: true,
  crashes: 'normal',
  battery: true,
  uptilt: 25,
  fov: 110,
  camera: 'fpv',
  showHelp: true,
  showSticks: true,
  quality: 'auto',
  raceLine: true,
  raceGhost: true,
  sound: true,
  tagBots: 3,
  tagLevel: 'pilot',
  tagSpeed: 70,
  tagAgility: 50,
  tagAggression: 60,
  tagReaction: 0.3,
  deliverySpeed: 25,
  stickSize: 70,
  stickInsetX: 40,
  stickInsetY: 30,
};

/** A fresh copy of the defaults (the rate objects are not shared). */
export function defaultSettings(): Settings {
  return sanitize({ ...DEFAULT_SETTINGS });
}

/** Limits for the rate sliders (Betaflight "Actual" rates). */
export const RATE_LIMITS = {
  center: { min: 10, max: 1000, step: 5 },
  max: { min: 50, max: 1800, step: 10 },
  expo: { min: 0, max: 1, step: 0.01 },
  angleMaxTilt: { min: 10, max: 80, step: 1 },
} as const;

const KEY = 'fpvmissions.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitize({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } as Settings);
  } catch {
    // private browsing or corrupt data: fall back to defaults
  }
  // first visit: the keyboard help box is no use on a phone
  const touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
  return { ...defaultSettings(), showHelp: !touch };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage full or blocked: settings just won't persist
  }
}

/** Keep hand-edited or old saved values inside sensible limits. */
function num(v: unknown, lo: number, hi: number, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
}

function sanitizeCurve(v: unknown, d: RateCurve): RateCurve {
  const c = (v ?? {}) as Partial<RateCurve>;
  const L = RATE_LIMITS;
  const center = num(c.center, L.center.min, L.center.max, d.center);
  return {
    center,
    // full stick is never slower than the centre speed
    max: Math.max(center, num(c.max, L.max.min, L.max.max, d.max)),
    expo: num(c.expo, L.expo.min, L.expo.max, d.expo),
  };
}

/** Always returns new objects, so editing the result never changes the presets. */
export function sanitizeProfile(v: unknown, d: FlightProfile): FlightProfile {
  const p = (v ?? {}) as Partial<FlightProfile>;
  const r = (p.rates ?? {}) as Partial<FlightProfile['rates']>;
  return {
    rates: {
      roll: sanitizeCurve(r.roll, d.rates.roll),
      pitch: sanitizeCurve(r.pitch, d.rates.pitch),
      yaw: sanitizeCurve(r.yaw, d.rates.yaw),
    },
    angleMaxTilt: num(p.angleMaxTilt, RATE_LIMITS.angleMaxTilt.min, RATE_LIMITS.angleMaxTilt.max, d.angleMaxTilt),
    angleMaxRate: num(p.angleMaxRate, 100, 1000, d.angleMaxRate),
  };
}

export function sanitize(s: Settings): Settings {
  // settings saved before step 6 held a preset name instead of the rates themselves
  const old = s as Settings & { ratePreset?: string; radioRatePreset?: string };
  const padStart = old.ratePreset === 'radio' ? RATE_PRESETS.radio : RATE_PRESETS.soft;
  const radioStart = old.radioRatePreset === 'soft' ? RATE_PRESETS.soft : RATE_PRESETS.radio;
  return {
    stickMode: s.stickMode === 1 ? 1 : 2,
    throttleStyle: s.throttleStyle === 'hold' ? 'hold' : 'stick',
    padRates: sanitizeProfile(old.ratePreset ? padStart : s.padRates, padStart),
    radioRates: sanitizeProfile(old.radioRatePreset ? radioStart : s.radioRates, radioStart),
    flightMode: s.flightMode === 'acro' ? 'acro' : 'angle',
    airMode: s.airMode !== false,
    crashes: s.crashes === 'easy' || s.crashes === 'hard' ? s.crashes : 'normal',
    battery: s.battery !== false,
    uptilt: num(s.uptilt, 0, 60, DEFAULT_SETTINGS.uptilt),
    fov: num(s.fov, 70, 150, DEFAULT_SETTINGS.fov),
    camera: s.camera === 'chase' ? 'chase' : 'fpv',
    showHelp: s.showHelp !== false,
    showSticks: s.showSticks !== false,
    quality: s.quality === 'low' || s.quality === 'high' || s.quality === 'ultra' ? s.quality : 'auto',
    raceLine: s.raceLine !== false,
    raceGhost: s.raceGhost !== false,
    sound: s.sound !== false,
    tagBots: Math.round(num(s.tagBots, 1, 7, DEFAULT_SETTINGS.tagBots)),
    tagLevel: s.tagLevel === 'rookie' || s.tagLevel === 'ace' || s.tagLevel === 'custom' ? s.tagLevel : 'pilot',
    tagSpeed: Math.round(num(s.tagSpeed, 40, 110, DEFAULT_SETTINGS.tagSpeed)),
    tagAgility: Math.round(num(s.tagAgility, 0, 100, DEFAULT_SETTINGS.tagAgility)),
    tagAggression: Math.round(num(s.tagAggression, 0, 100, DEFAULT_SETTINGS.tagAggression)),
    tagReaction: Math.round(num(s.tagReaction, 0.1, 1, DEFAULT_SETTINGS.tagReaction) * 100) / 100,
    deliverySpeed: Math.round(num(s.deliverySpeed, 20, 60, DEFAULT_SETTINGS.deliverySpeed) / 5) * 5,
    stickSize: num(s.stickSize, 45, 120, DEFAULT_SETTINGS.stickSize),
    stickInsetX: num(s.stickInsetX, 0, 250, DEFAULT_SETTINGS.stickInsetX),
    stickInsetY: num(s.stickInsetY, 0, 200, DEFAULT_SETTINGS.stickInsetY),
  };
}
