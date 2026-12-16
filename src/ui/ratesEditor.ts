import { RATE_PRESETS, type FlightProfile, type RateCurve, type RatePresetName } from '../flight/config';
import type { Sticks } from '../flight/controller';
import { actualRate } from '../flight/rates';
import { RATE_LIMITS, sanitizeProfile, type Settings } from '../core/settings';

/** Which rate set is shown: the radio's, or the one keyboard, gamepad and touch share. */
export type RateGroup = 'radio' | 'pad';

const AXES = ['roll', 'pitch', 'yaw'] as const;
type Axis = (typeof AXES)[number];
const COLOURS: Record<Axis, string> = { roll: '#ff7a7a', pitch: '#54e08a', yaw: '#5fb0ff' };
const NAMES: Record<Axis, string> = { roll: 'Roll', pitch: 'Pitch', yaw: 'Yaw' };
const KEYS = ['center', 'max', 'expo'] as const;
type CurveKey = (typeof KEYS)[number];
const KEY_LABELS: Record<CurveKey, string> = { center: 'Centre', max: 'Max rate', expo: 'Expo' };

const settingsKey = (g: RateGroup): 'radioRates' | 'padRates' => (g === 'radio' ? 'radioRates' : 'padRates');

/**
 * The "Rates" part of the settings panel: Betaflight "Actual" rates per axis,
 * a graph of stick position → spin speed, and dots that follow the sticks live.
 * Changes apply straight away (the game reads the rates every frame).
 */
export class RatesEditor {
  readonly root: HTMLFieldSetElement;
  private group: RateGroup = 'pad';
  private activeGroup: RateGroup = 'pad';
  private live: Sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  private dirty = true;
  private drawnKey = '';
  private readonly select: HTMLSelectElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly sliders: { axis: Axis | null; key: CurveKey | 'angleMaxTilt'; input: HTMLInputElement; out: HTMLOutputElement }[] = [];

  constructor(
    private readonly settings: Settings,
    private readonly onChange: () => void,
  ) {
    this.root = document.createElement('fieldset');
    const lg = document.createElement('legend');
    lg.textContent = 'Rates';
    this.root.appendChild(lg);

    // which set to edit
    const which = row('Rates for');
    this.select = document.createElement('select');
    for (const [v, t] of [
      ['radio', 'Radio'],
      ['pad', 'Keyboard, gamepad, touch'],
    ] as const) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      this.select.appendChild(o);
    }
    this.select.addEventListener('change', () => {
      this.group = this.select.value === 'radio' ? 'radio' : 'pad';
      this.refresh();
    });
    which.appendChild(this.select);
    this.root.appendChild(which);

    // presets
    const presets = row('Start from', 'div');
    const btns = document.createElement('div');
    btns.className = 'rate-presets';
    for (const [name, text] of [
      ['soft', 'Soft'],
      ['radio', 'Betaflight default'],
    ] as [RatePresetName, string][]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => this.setProfile(RATE_PRESETS[name]));
      btns.appendChild(b);
    }
    presets.appendChild(btns);
    this.root.appendChild(presets);

    // graph
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'rate-graph';
    this.canvas.setAttribute('role', 'img');
    this.root.appendChild(this.canvas);

    // sliders, one block per axis
    for (const axis of AXES) {
      const head = document.createElement('div');
      head.className = 'rate-axis';
      head.style.setProperty('--axis', COLOURS[axis]);
      head.textContent = NAMES[axis];
      this.root.appendChild(head);
      for (const key of KEYS) this.root.appendChild(this.slider(axis, key));
    }
    const angleHead = document.createElement('div');
    angleHead.className = 'rate-axis plain';
    angleHead.textContent = 'Angle mode';
    this.root.appendChild(angleHead);
    this.root.appendChild(this.slider(null, 'angleMaxTilt'));

    const note = document.createElement('p');
    note.className = 'panel-note';
    note.textContent =
      'Centre: how fast it turns with the stick just off the middle. Max rate: spin speed at full stick. ' +
      'Expo: makes the middle softer without changing the max. Max tilt: how far Angle mode leans at full stick. ' +
      'The dots on the graph follow your sticks.';
    this.root.appendChild(note);
    this.refresh();
  }

  /** Called when the panel opens: show the rates of whatever is flying now. */
  showActive(): void {
    this.group = this.activeGroup;
    this.refresh();
  }

  /** Every frame: which rate set is flying right now (shown when the panel opens). */
  setActive(active: RateGroup): void {
    this.activeGroup = active;
  }

  /** Every frame while the panel is open: live stick dots. */
  update(sticks: Sticks): void {
    const l = this.live;
    if (l.roll !== sticks.roll || l.pitch !== sticks.pitch || l.yaw !== sticks.yaw) {
      l.roll = sticks.roll;
      l.pitch = sticks.pitch;
      l.yaw = sticks.yaw;
      this.dirty = true;
    }
    this.draw();
  }

  refresh(): void {
    this.select.value = this.group;
    const p = this.profile();
    for (const s of this.sliders) {
      const v = s.axis ? p.rates[s.axis][s.key as CurveKey] : p.angleMaxTilt;
      s.input.value = String(v);
      s.out.textContent = format(s.key, v);
    }
    this.dirty = true;
    this.draw();
  }

  private profile(): FlightProfile {
    return this.settings[settingsKey(this.group)];
  }

  private setProfile(p: FlightProfile): void {
    const key = settingsKey(this.group);
    this.settings[key] = sanitizeProfile(p, this.settings[key]);
    this.refresh();
    this.onChange();
  }

  private slider(axis: Axis | null, key: CurveKey | 'angleMaxTilt'): HTMLElement {
    const label = row(axis ? KEY_LABELS[key as CurveKey] : 'Max tilt');
    const lim = RATE_LIMITS[key];
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(lim.min);
    input.max = String(lim.max);
    input.step = String(lim.step);
    if (axis) input.setAttribute('aria-label', `${NAMES[axis]} ${KEY_LABELS[key as CurveKey]}`);
    const out = document.createElement('output');
    label.append(input, out);
    input.addEventListener('input', () => {
      const p = this.profile();
      const v = Number(input.value);
      const next: FlightProfile = axis
        ? { ...p, rates: { ...p.rates, [axis]: { ...p.rates[axis], [key]: v } as RateCurve } }
        : { ...p, angleMaxTilt: v };
      // raising the centre above max drags max along (and the other way round)
      if (axis && key === 'center' && v > next.rates[axis].max) next.rates[axis].max = v;
      if (axis && key === 'max' && v < next.rates[axis].center) next.rates[axis].center = v;
      this.setProfile(next);
    });
    this.sliders.push({ axis, key, input, out });
    return label;
  }

  private draw(): void {
    const c = this.canvas;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (w === 0 || h === 0) return; // panel hidden
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const key = `${w}x${h}@${dpr}`;
    if (!this.dirty && key === this.drawnKey) return;
    this.dirty = false;
    this.drawnKey = key;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const p = this.profile();
    const top = Math.max(200, ...AXES.map((a) => p.rates[a].max));
    const yMax = Math.ceil(top / 100) * 100;
    const L = 54;
    const R = 8;
    const T = 8;
    const B = 18;
    const x = (s: number): number => L + s * (w - L - R);
    const y = (deg: number): number => T + (1 - deg / yMax) * (h - T - B);

    // grid
    g.font = '11px system-ui, sans-serif';
    g.fillStyle = '#8b95a7';
    g.strokeStyle = '#263140';
    g.lineWidth = 1;
    const stepDeg = yMax > 1000 ? 500 : yMax > 400 ? 200 : 100;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    for (let d = 0; d <= yMax; d += stepDeg) {
      g.beginPath();
      g.moveTo(L, y(d) + 0.5);
      g.lineTo(w - R, y(d) + 0.5);
      g.stroke();
      g.fillText(d + stepDeg > yMax ? `${d}°/s` : `${d}`, L - 5, y(d));
    }
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillText('stick: centre', L, h - 4);
    g.textAlign = 'right';
    g.fillText('full', w - R, h - 4);

    // curves, then live dots
    const showLive = this.group === this.activeGroup;
    const same = (u: RateCurve, v: RateCurve): boolean => u.center === v.center && u.max === v.max && u.expo === v.expo;
    for (const a of AXES) {
      g.strokeStyle = COLOURS[a];
      g.lineWidth = 2;
      // pitch is often the same as roll: dash it so the roll line still shows underneath
      g.setLineDash(a === 'pitch' && same(p.rates.pitch, p.rates.roll) ? [7, 6] : a === 'yaw' && same(p.rates.yaw, p.rates.pitch) ? [3, 9] : []);
      g.beginPath();
      for (let i = 0; i <= 50; i++) {
        const s = i / 50;
        const px = x(s);
        const py = y(actualRate(s, p.rates[a]));
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.stroke();
    }
    g.setLineDash([]);
    if (showLive) {
      for (const a of AXES) {
        const s = Math.min(1, Math.abs(this.live[a]));
        if (s < 0.01) continue;
        g.fillStyle = COLOURS[a];
        g.beginPath();
        g.arc(x(s), y(actualRate(s, p.rates[a])), 4.5, 0, Math.PI * 2);
        g.fill();
      }
    }
    c.setAttribute(
      'aria-label',
      `Rate curves. Full stick: roll ${p.rates.roll.max}, pitch ${p.rates.pitch.max}, yaw ${p.rates.yaw.max} degrees per second.`,
    );
  }
}

function row(text: string, tag: 'label' | 'div' = 'label'): HTMLElement {
  const label = document.createElement(tag);
  label.className = 'panel-row';
  const name = document.createElement('span');
  name.textContent = text;
  label.appendChild(name);
  return label;
}

function format(key: CurveKey | 'angleMaxTilt', v: number): string {
  if (key === 'expo') return v.toFixed(2);
  if (key === 'angleMaxTilt') return `${v}°`;
  return `${v}°/s`;
}
