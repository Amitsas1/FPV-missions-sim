import { Calibration, type CalStep } from '../input/calibration';
import { type RawPad, isIOS, listPads } from '../input/gamepad';
import { type RadioProfile, armValue, deleteProfile, mapRadio, saveProfile } from '../input/radioProfile';

const STEP_TEXT: Record<CalStep, string> = {
  centre:
    'Put your radio in USB joystick mode. Centre both sticks, pull the throttle all the way DOWN, and put every switch in its OFF position. Then press Start.',
  throttle: 'Push the THROTTLE all the way UP, hold it there, then bring it back down.',
  yaw: 'Push YAW all the way RIGHT, hold it, then let it centre.',
  pitch: 'Push PITCH all the way FORWARD (nose down), hold it, then let it centre.',
  roll: 'Push ROLL all the way RIGHT, hold it, then let it centre.',
  range: 'Now roll both sticks around their full circles a few times, so every corner is reached. Then let them centre.',
  arm: 'Flip the switch you want to use to ARM (and hold it on). Or press "No arm switch" to arm with the sticks instead (throttle down + yaw right).',
  done: 'Done! Check the bars below move the right way. Tick "reverse" for any that go backwards, then Save.',
};

const STICK_LABEL = { throttle: 'Throttle', yaw: 'Yaw', pitch: 'Pitch', roll: 'Roll' } as const;
type StickKey = keyof typeof STICK_LABEL;

/**
 * The calibration dialog. Shows every raw channel as a live bar (so you can
 * see what the radio sends), walks through the steps, then previews the result.
 */
export class CalibrationWizard {
  private readonly root: HTMLDivElement;
  private readonly device: HTMLParagraphElement;
  private readonly text: HTMLParagraphElement;
  private readonly progress: HTMLDivElement;
  private readonly raw: HTMLDivElement;
  private readonly preview: HTMLDivElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly skipBtn: HTMLButtonElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly forgetBtn: HTMLButtonElement;

  private cal: Calibration | null = null;
  private profile: RadioProfile | null = null;
  private padId = '';
  private rawBars: { row: HTMLDivElement; fill: HTMLDivElement; label: HTMLSpanElement; value: HTMLSpanElement }[] = [];
  private previewBars = new Map<string, HTMLDivElement>();
  private lastStep: CalStep | null = null;

  constructor(
    parent: HTMLElement,
    /** Called after a profile is saved or forgotten. */
    private readonly onSaved: () => void,
    private readonly onClose: () => void,
  ) {
    this.root = div('panel-backdrop', parent);
    this.root.hidden = true;
    const panel = div('panel wizard', this.root);
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Radio calibration');
    const h = document.createElement('h2');
    h.textContent = 'Radio calibration';
    panel.appendChild(h);
    this.device = document.createElement('p');
    this.device.className = 'panel-status';
    panel.appendChild(this.device);
    this.text = document.createElement('p');
    this.text.className = 'wizard-text';
    panel.appendChild(this.text);
    this.progress = div('wizard-progress', panel);
    this.progress.appendChild(document.createElement('div'));
    this.raw = div('wizard-bars', panel);
    this.preview = div('wizard-bars', panel);

    const buttons = div('panel-buttons', panel);
    this.forgetBtn = btn('Forget this radio', buttons, () => {
      deleteProfile(this.padId);
      this.onSaved();
      this.begin();
    });
    btn('Restart', buttons, () => this.begin());
    btn('Cancel', buttons, () => this.close());
    this.startBtn = btn('Start', buttons, () => {
      const pad = this.currentPad();
      if (pad && this.cal) this.cal.start(pad.axes, pad.buttons);
    });
    this.skipBtn = btn('No arm switch', buttons, () => this.cal?.skipArm());
    this.saveBtn = btn('Save', buttons, () => {
      if (!this.profile) return;
      saveProfile(this.profile);
      this.onSaved();
      this.close();
    });
    this.startBtn.classList.add('primary');
    this.saveBtn.classList.add('primary');
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
    this.begin();
  }

  close(): void {
    this.root.hidden = true;
    this.cal = null;
    this.onClose();
  }

  private begin(): void {
    this.cal = null;
    this.profile = null;
    this.padId = '';
    this.lastStep = null;
    this.raw.replaceChildren();
    this.preview.replaceChildren();
    this.rawBars = [];
    this.previewBars.clear();
  }

  /** The radio being calibrated: a non-standard joystick if there is one. */
  private currentPad(): RawPad | null {
    const pads = listPads();
    if (this.padId) return pads.find((p) => p.id === this.padId) ?? null;
    return pads.find((p) => !p.standard) ?? pads[0] ?? null;
  }

  update(dt: number, hasProfile: (id: string) => boolean): void {
    if (!this.isOpen) return;
    const pad = this.currentPad();
    if (!pad) {
      this.device.textContent = isIOS()
        ? 'iPhone and iPad do not support radios over USB. Use an Xbox or PlayStation controller instead.'
        : 'No radio found. Plug it in (choose "USB Joystick" on the radio), then move a stick.';
      this.text.textContent = '';
      for (const b of [this.startBtn, this.skipBtn, this.saveBtn, this.forgetBtn]) b.hidden = true;
      this.progress.hidden = true;
      return;
    }
    if (!this.cal) {
      this.padId = pad.id;
      this.cal = new Calibration(pad.id);
      this.buildRawBars(pad.axes.length);
    }
    const cal = this.cal;
    this.device.textContent = `${pad.id}${pad.standard ? ' (this looks like a game controller, not a radio)' : ''}`;
    cal.feed(pad.axes, pad.buttons, dt);

    if (cal.step !== this.lastStep) {
      this.lastStep = cal.step;
      this.text.textContent = STEP_TEXT[cal.step];
      if (cal.step === 'done') {
        this.profile = cal.result();
        this.buildPreview();
      } else {
        this.preview.replaceChildren();
        this.previewBars.clear();
      }
    }
    if (cal.waitingForRelease) this.text.textContent = 'Got it. Now let go.';
    else if (cal.step !== 'done') this.text.textContent = STEP_TEXT[cal.step];

    this.startBtn.hidden = cal.step !== 'centre';
    this.skipBtn.hidden = cal.step !== 'arm';
    this.saveBtn.hidden = cal.step !== 'done';
    this.forgetBtn.hidden = !hasProfile(pad.id);
    this.progress.hidden = cal.step !== 'range';
    if (cal.step === 'range') (this.progress.firstChild as HTMLDivElement).style.width = `${Math.round(cal.rangeProgress() * 100)}%`;

    this.paintRawBars(pad, cal);
    if (cal.step === 'done') this.paintPreview(pad);
  }

  private buildRawBars(n: number): void {
    this.raw.replaceChildren();
    this.rawBars = [];
    const title = div('wizard-bars-title', this.raw);
    title.textContent = 'What the radio sends';
    for (let i = 0; i < n; i++) {
      const row = div('bar-row', this.raw);
      const label = span(`CH${i + 1}`, row);
      const track = div('bar-track centred', row);
      const fill = div('bar-fill', track);
      const value = span('', row);
      this.rawBars.push({ row, fill, label, value });
    }
  }

  private paintRawBars(pad: RawPad, cal: Calibration): void {
    const names = new Map<number, string>();
    for (const [k, d] of Object.entries(cal.found)) names.set(d!.axis, STICK_LABEL[k as StickKey]);
    if (cal.arm?.kind === 'axis') names.set(cal.arm.index, 'Arm');
    this.rawBars.forEach((b, i) => {
      const v = pad.axes[i] ?? 0;
      setCentredBar(b.fill, v);
      b.value.textContent = v.toFixed(2);
      b.label.textContent = names.get(i) ?? `CH${i + 1}`;
      b.row.classList.toggle('assigned', names.has(i));
      b.row.classList.toggle('active', cal.candidate === i);
    });
  }

  private buildPreview(): void {
    this.preview.replaceChildren();
    this.previewBars.clear();
    const p = this.profile;
    if (!p) {
      this.text.textContent = 'Something went wrong: not every stick was found. Press Restart.';
      return;
    }
    const title = div('wizard-bars-title', this.preview);
    title.textContent = 'What the game will see';
    for (const key of ['throttle', 'yaw', 'pitch', 'roll'] as StickKey[]) {
      const row = div('bar-row assigned', this.preview);
      span(STICK_LABEL[key], row);
      const track = div(key === 'throttle' ? 'bar-track' : 'bar-track centred', row);
      this.previewBars.set(key, div('bar-fill', track));
      const lab = document.createElement('label');
      lab.className = 'reverse';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = false;
      box.addEventListener('change', () => {
        p[key].invert = !p[key].invert;
      });
      lab.append(box, ' reverse');
      row.appendChild(lab);
    }
    const row = div('bar-row assigned', this.preview);
    span('Arm', row);
    const armText = span('', row);
    armText.className = 'arm-state';
    this.previewBars.set('arm', armText as unknown as HTMLDivElement);
  }

  private paintPreview(pad: RawPad): void {
    const p = this.profile;
    if (!p) return;
    const s = mapRadio(pad.axes, p, { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false });
    const thr = this.previewBars.get('throttle');
    if (thr) {
      thr.style.left = '0';
      thr.style.width = `${s.throttle * 100}%`;
    }
    for (const k of ['yaw', 'pitch', 'roll'] as const) {
      const bar = this.previewBars.get(k);
      if (bar) setCentredBar(bar, s[k]);
    }
    const arm = this.previewBars.get('arm');
    if (arm) {
      const on = armValue(pad.axes, pad.buttons, p.arm);
      arm.textContent = on === null ? 'no switch: throttle down + yaw right to arm' : on ? 'ARMED' : 'disarmed';
    }
  }
}

function setCentredBar(fill: HTMLDivElement, v: number): void {
  const c = Math.max(-1, Math.min(1, v));
  fill.style.left = `${50 + Math.min(0, c) * 50}%`;
  fill.style.width = `${Math.abs(c) * 50}%`;
}

function div(cls: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  parent.appendChild(d);
  return d;
}

function span(text: string, parent: HTMLElement): HTMLSpanElement {
  const s = document.createElement('span');
  s.textContent = text;
  parent.appendChild(s);
  return s;
}

function btn(text: string, parent: HTMLElement, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.addEventListener('click', onClick);
  parent.appendChild(b);
  return b;
}
