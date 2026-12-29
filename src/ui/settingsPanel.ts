import { type Settings, defaultSettings, sanitize } from '../core/settings';
import { RatesEditor } from './ratesEditor';

type Field =
  | { key: keyof Settings; label: string; kind: 'choice'; options: [string, string][]; note?: string }
  | { key: keyof Settings; label: string; kind: 'range'; min: number; max: number; step: number; unit: string }
  | { key: keyof Settings; label: string; kind: 'toggle' };

/** The Custom bot sliders (shown only when the bots are set to Custom). */
const CUSTOM_BOT_KEYS: (keyof Settings)[] = ['tagSpeed', 'tagAgility', 'tagAggression', 'tagReaction'];

const FIELDS: { title: string; fields: Field[] }[] = [
  {
    title: 'Missions',
    fields: [
      { key: 'raceLine', label: 'Line to the next gate', kind: 'toggle' },
      { key: 'raceGhost', label: 'Best-lap ghost', kind: 'toggle' },
      {
        key: 'tagLevel',
        label: 'Ring tag bots',
        kind: 'choice',
        options: [
          ['rookie', 'Rookie: slower, often miss'],
          ['pilot', 'Pilot'],
          ['ace', 'Ace: fast and sharp'],
          ['custom', 'Custom (sliders below)'],
        ],
      },
      { key: 'tagSpeed', label: 'Bots\' top speed (of your quad)', kind: 'range', min: 40, max: 110, step: 5, unit: '%' },
      { key: 'tagAgility', label: 'Agility (turns and climbs)', kind: 'range', min: 0, max: 100, step: 5, unit: '%' },
      { key: 'tagAggression', label: 'Aggression (hide → hunt)', kind: 'range', min: 0, max: 100, step: 5, unit: '%' },
      { key: 'tagReaction', label: 'Reaction time', kind: 'range', min: 0.1, max: 1, step: 0.05, unit: ' s' },
      { key: 'tagBots', label: 'How many bots', kind: 'range', min: 1, max: 7, step: 1, unit: '' },
      { key: 'deliverySpeed', label: 'Delivery drones\' top speed', kind: 'range', min: 20, max: 60, step: 5, unit: ' km/h' },
      { key: 'sound', label: 'Sounds', kind: 'toggle' },
    ],
  },
  {
    title: 'Flying',
    fields: [
      { key: 'flightMode', label: 'Flight mode', kind: 'choice', options: [['angle', 'Angle (self-levelling)'], ['acro', 'Acro']] },
      { key: 'airMode', label: 'Air mode', kind: 'toggle' },
      {
        key: 'crashes',
        label: 'Crashes',
        kind: 'choice',
        options: [
          ['easy', 'Easy: bounce, never crash'],
          ['normal', 'Normal: crash above 17 km/h'],
          ['hard', 'Hard: crash above 13 km/h'],
        ],
      },
      { key: 'battery', label: 'Battery drains', kind: 'toggle' },
    ],
  },
  {
    title: 'Controller',
    fields: [
      { key: 'stickMode', label: 'Stick mode', kind: 'choice', options: [['2', 'Mode 2: throttle on left'], ['1', 'Mode 1: throttle on right']] },
      { key: 'throttleStyle', label: 'Gamepad throttle', kind: 'choice', options: [['stick', 'Stick position (centre = 50%)'], ['hold', 'Holds when released']] },
      { key: 'showSticks', label: 'Show sticks on screen', kind: 'toggle' },
    ],
  },
  {
    title: 'Radio',
    fields: [],
  },
  {
    title: 'Camera',
    fields: [
      { key: 'uptilt', label: 'Camera uptilt', kind: 'range', min: 0, max: 60, step: 1, unit: '°' },
      { key: 'fov', label: 'Field of view', kind: 'range', min: 70, max: 150, step: 1, unit: '°' },
      { key: 'camera', label: 'View', kind: 'choice', options: [['fpv', 'FPV'], ['chase', 'Chase']] },
      { key: 'quality', label: 'Graphics', kind: 'choice', options: [['auto', 'Auto (Low on phones)'], ['low', 'Low (faster)'], ['high', 'High (sharper)'], ['ultra', 'Ultra (soft corner shading; computers only)']], note: 'Shadows, trees, models and the insides of the houses change when you next load the page.' },
    ],
  },
  {
    title: 'Phone and touch',
    fields: [
      { key: 'stickSize', label: 'Touch stick size', kind: 'range', min: 45, max: 120, step: 1, unit: 'px' },
      { key: 'stickInsetX', label: 'From the sides', kind: 'range', min: 0, max: 250, step: 1, unit: 'px' },
      { key: 'stickInsetY', label: 'From the bottom', kind: 'range', min: 0, max: 200, step: 1, unit: 'px' },
    ],
  },
];

/** What the settings panel needs to start and leave missions (gate races, balloon hunts). */
export interface MissionMenu {
  /** Each mission, under its group's heading ("Gate race", "Balloon hunt"). */
  missions: readonly { id: string; name: string; group: string }[];
  /** e.g. "Best lap 31.25 · race 1:40.12", or "" before the first go. */
  best(id: string): string;
  /** The mission being flown, or null in free flight. */
  current(): string | null;
  start(id: string): void;
  leave(): void;
}

/**
 * A simple settings dialog. The game pauses while it is open.
 * Every change is applied and saved immediately.
 */
export class SettingsPanel {
  private readonly root: HTMLDivElement;
  private readonly status: HTMLParagraphElement;
  private readonly phoneTip: HTMLParagraphElement;
  /** Rate curves; main.ts feeds it the live sticks while the panel is open. */
  readonly rates: RatesEditor;
  private readonly inputs = new Map<keyof Settings, HTMLInputElement | HTMLSelectElement>();
  private readonly raceBox = document.createElement('div');
  private race: MissionMenu | null = null;

  constructor(
    parent: HTMLElement,
    private readonly settings: Settings,
    private readonly onChange: (s: Settings) => void,
    onCalibrate: () => void,
  ) {
    this.rates = new RatesEditor(settings, () => this.onChange(this.settings));
    this.phoneTip = document.createElement('p');
    this.phoneTip.className = 'panel-note';
    this.root = document.createElement('div');
    this.root.className = 'panel-backdrop settings-backdrop';
    this.root.hidden = true;
    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Settings');
    this.root.appendChild(panel);

    const h = document.createElement('h2');
    h.textContent = 'Settings';
    panel.appendChild(h);
    this.status = document.createElement('p');
    this.status.className = 'panel-status';
    panel.appendChild(this.status);

    for (const group of FIELDS) {
      const fs = document.createElement('fieldset');
      const lg = document.createElement('legend');
      lg.textContent = group.title;
      fs.appendChild(lg);
      for (const f of group.fields) {
        fs.appendChild(this.row(f));
        if (f.kind !== 'choice' || !f.note) continue;
        const note = document.createElement('p');
        note.className = 'panel-note';
        note.textContent = f.note;
        fs.appendChild(note);
      }
      if (group.title === 'Radio') {
        const row = document.createElement('div');
        row.className = 'panel-row';
        const note = document.createElement('span');
        note.textContent = 'EdgeTX / OpenTX';
        row.append(note, button('Calibrate radio…', onCalibrate));
        fs.appendChild(row);
      }
      if (group.title === 'Phone and touch') fs.appendChild(this.phoneTip);
      if (group.title === 'Missions') fs.prepend(lg, this.raceBox);
      panel.appendChild(fs);
      if (group.title === 'Flying') panel.appendChild(this.rates.root);
    }

    const buttons = document.createElement('div');
    buttons.className = 'panel-buttons';
    const reset = button('Reset to defaults', () => {
      Object.assign(this.settings, defaultSettings());
      this.refresh();
      this.onChange(this.settings);
    });
    const close = button('Back to flying', () => this.close());
    close.classList.add('primary');
    buttons.append(reset, close);
    panel.appendChild(buttons);

    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    parent.appendChild(this.root);
    this.refresh();
  }

  /** Show the missions, best times and the start / leave buttons. */
  setMissionMenu(menu: MissionMenu): void {
    this.race = menu;
    this.refreshRace();
  }

  private refreshRace(): void {
    const menu = this.race;
    const box = this.raceBox;
    box.replaceChildren();
    if (!menu) return;
    const current = menu.current();
    let group = '';
    for (const t of menu.missions) {
      if (t.group !== group) {
        group = t.group;
        const h = document.createElement('div');
        h.className = 'race-group';
        h.textContent = group;
        box.appendChild(h);
      }
      const row = document.createElement('div');
      row.className = 'panel-row race-row';
      const text = document.createElement('span');
      const best = menu.best(t.id);
      text.textContent = t.name;
      if (best) {
        const b = document.createElement('small');
        b.textContent = best;
        text.append(document.createElement('br'), b);
      }
      const go = button(current === t.id ? 'Restart' : 'Start', () => {
        menu.start(t.id);
        this.close();
      });
      go.dataset.mission = t.id;
      row.append(text, go);
      box.appendChild(row);
    }
    if (current) {
      const row = document.createElement('div');
      row.className = 'panel-row';
      const note = document.createElement('span');
      note.textContent = `Now: ${menu.missions.find((m) => m.id === current)?.name ?? ''}`;
      row.append(
        note,
        button('Leave (free flight)', () => {
          menu.leave();
          this.close();
        }),
      );
      box.appendChild(row);
    }
  }


  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.refresh();
    this.refreshRace();
    this.rates.showActive();
    this.root.hidden = false;
    // open at the top (the gate races), even on a short phone screen
    (this.root.querySelector('button.primary') as HTMLButtonElement | null)?.focus({ preventScroll: true });
    const panel = this.root.querySelector('.panel');
    if (panel) panel.scrollTop = 0;
  }

  close(): void {
    this.root.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** Hint in the phone section (fullscreen / Add to Home Screen); empty hides it. */
  setPhoneTip(text: string): void {
    this.phoneTip.textContent = text;
    this.phoneTip.hidden = text === '';
  }

  /** Line under the title, e.g. which controller is connected. */
  setStatus(text: string): void {
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  refresh(): void {
    for (const [key, input] of this.inputs) {
      const v = this.settings[key];
      if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = Boolean(v);
      else input.value = String(v);
      this.updateRangeLabel(key);
    }
    this.showCustom();
    this.rates.refresh();
  }

  /** The Custom bot sliders only show when Custom bots are picked. */
  private showCustom(): void {
    const custom = this.settings.tagLevel === 'custom';
    for (const key of CUSTOM_BOT_KEYS) {
      const label = this.inputs.get(key)?.parentElement;
      if (label && label.hidden === custom) label.hidden = !custom;
    }
  }

  private row(f: Field): HTMLElement {
    const label = document.createElement('label');
    label.className = 'panel-row';
    const name = document.createElement('span');
    name.textContent = f.label;
    label.appendChild(name);

    let input: HTMLInputElement | HTMLSelectElement;
    if (f.kind === 'choice') {
      const sel = document.createElement('select');
      for (const [value, text] of f.options) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = text;
        sel.appendChild(o);
      }
      input = sel;
    } else if (f.kind === 'range') {
      const r = document.createElement('input');
      r.type = 'range';
      r.min = String(f.min);
      r.max = String(f.max);
      r.step = String(f.step);
      const out = document.createElement('output');
      out.dataset.unit = f.unit;
      label.appendChild(r);
      label.appendChild(out);
      input = r;
    } else {
      const c = document.createElement('input');
      c.type = 'checkbox';
      input = c;
    }
    if (f.kind !== 'range') label.appendChild(input);

    input.addEventListener('input', () => {
      const raw: unknown =
        input instanceof HTMLInputElement && input.type === 'checkbox'
          ? input.checked
          : f.kind === 'range' || f.key === 'stickMode'
            ? Number(input.value)
            : input.value;
      const next = sanitize({ ...this.settings, [f.key]: raw } as Settings);
      Object.assign(this.settings, next);
      this.updateRangeLabel(f.key);
      this.showCustom();
      this.onChange(this.settings);
    });
    this.inputs.set(f.key, input);
    return label;
  }

  private updateRangeLabel(key: keyof Settings): void {
    const input = this.inputs.get(key);
    const out = input?.parentElement?.querySelector('output');
    if (input && out) out.textContent = `${input.value}${out.dataset.unit ?? ''}`;
  }
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}
