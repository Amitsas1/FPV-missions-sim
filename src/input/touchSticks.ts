import { HOLD_FOR_START, type InputAction, type StickInput } from './types';

/** Where the two sticks sit and how big they are (CSS pixels). */
export interface TouchLayout {
  /** Radius of each stick's circle. */
  size: number;
  /** Distance of each circle's edge from the left/right screen edge. */
  insetX: number;
  /** Distance of each circle's edge from the bottom of the screen. */
  insetY: number;
}

/** Throttle stick → 0..1, other axes → -1..1, from a finger position. Unit-tested. */
export function touchToStick(
  x: number,
  y: number,
  cx: number,
  cy: number,
  radius: number,
): { h: number; v: number } {
  const c = (n: number): number => Math.max(-1, Math.min(1, n));
  // screen y grows downwards; stick "up" is positive
  return { h: c((x - cx) / radius), v: c((cy - y) / radius) };
}

interface Stick {
  base: HTMLDivElement;
  knob: HTMLDivElement;
  pointer: number | null;
  h: number;
  v: number;
  /** This stick's vertical axis is the throttle: it stays where it is left. */
  holdsV: boolean;
}

/**
 * Two on-screen sticks for phones and tablets, plus a row of buttons.
 * Left half of the screen drives the left stick, right half the right stick,
 * so a thumb does not have to land exactly on the circle. Multi-touch.
 *   Mode 2: left = throttle + yaw, right = pitch + roll
 *   Mode 1: left = pitch + yaw,    right = throttle + roll
 * The throttle does not spring back; everything else re-centres on release.
 */
export class TouchInput {
  readonly sticks: StickInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false };
  /** A finger is on a stick or a button was pressed this frame. */
  active = false;
  stickMode: 1 | 2 = 2;

  private readonly layer: HTMLDivElement;
  private readonly buttons: HTMLDivElement;
  private readonly armBtn: HTMLButtonElement;
  private readonly hintBtn: HTMLButtonElement;
  private readonly left: Stick;
  private readonly right: Stick;
  private readonly actions: InputAction[] = [];
  private layout: TouchLayout = { size: 70, insetX: 40, insetY: 30 };
  private touched = false;

  constructor(
    parent: HTMLElement,
    /** Runs straight inside the tap (fullscreen is only allowed there). */
    private readonly onFullscreen: () => void,
  ) {
    this.layer = div('touch-layer', parent);
    this.left = this.makeStick();
    this.right = this.makeStick();

    this.buttons = div('touch-buttons', parent);
    this.armBtn = this.button(
      'ARM',
      () => {
        this.sticks.arm = !this.sticks.arm;
      },
      true,
    );
    this.armBtn.classList.add('arm');
    this.button('MODE', () => this.actions.push('mode'));
    this.button('CAM', () => this.actions.push('camera'));
    this.resetButton();
    // only during a balloon hunt
    this.hintBtn = this.button('HINT', () => this.actions.push('hint'));
    this.hintBtn.hidden = true;
    this.button('⚙', () => this.actions.push('settings')).setAttribute('aria-label', 'Settings');
    const fs = this.button('⛶', () => this.onFullscreen());
    fs.setAttribute('aria-label', 'Fullscreen');
    fs.classList.add('fs');

    // Stop the browser's own follow-up "click" for a tap: a button that opens a
    // dialog would otherwise click whatever control appears under the finger.
    const noGhostClick = (e: TouchEvent): void => {
      if (e.cancelable) e.preventDefault();
    };
    this.buttons.addEventListener('touchstart', noGhostClick, { passive: false });
    this.buttons.addEventListener('touchend', noGhostClick, { passive: false });
    this.layer.addEventListener('touchstart', noGhostClick, { passive: false });

    this.layer.addEventListener('pointerdown', (e) => this.down(e));
    this.layer.addEventListener('pointermove', (e) => this.move(e));
    this.layer.addEventListener('pointerup', (e) => this.up(e));
    this.layer.addEventListener('pointercancel', (e) => this.up(e));
    window.addEventListener('resize', () => this.place());
    this.place();
  }

  /** Sticks shown? (They hide while a gamepad or radio is flying.) */
  setSticksVisible(v: boolean): void {
    this.layer.hidden = !v;
  }

  /** The whole touch UI (buttons too); only on touch screens. */
  setVisible(v: boolean): void {
    this.layer.hidden = !v;
    this.buttons.hidden = !v;
  }

  setFullscreenAvailable(v: boolean): void {
    (this.buttons.querySelector('.fs') as HTMLButtonElement).hidden = !v;
  }

  setLayout(l: TouchLayout): void {
    this.layout = l;
    this.place();
  }

  takeActions(): InputAction[] {
    return this.actions.splice(0);
  }

  resetSticks(): void {
    this.sticks.arm = false;
    this.left.v = this.left.holdsV ? -1 : 0;
    this.right.v = this.right.holdsV ? -1 : 0;
    this.paint();
  }

  update(): StickInput {
    const leftHolds = this.stickMode === 2;
    if (this.left.holdsV !== leftHolds || this.right.holdsV === leftHolds) {
      // first frame, or the stick mode changed: throttle to the bottom, the rest to centre
      this.left.holdsV = leftHolds;
      this.right.holdsV = !leftHolds;
      if (this.left.pointer === null) this.left.v = leftHolds ? -1 : 0;
      if (this.right.pointer === null) this.right.v = leftHolds ? 0 : -1;
    }
    const thr = this.stickMode === 2 ? this.left : this.right;
    const pitchStick = this.stickMode === 2 ? this.right : this.left;
    const s = this.sticks;
    s.throttle = (thr.v + 1) / 2;
    s.yaw = this.left.h;
    s.roll = this.right.h;
    s.pitch = pitchStick.v;
    this.active = this.touched || this.left.pointer !== null || this.right.pointer !== null;
    this.touched = false;
    this.armBtn.classList.toggle('on', s.arm);
    this.armBtn.textContent = s.arm ? 'DISARM' : 'ARM';
    this.paint();
    return s;
  }

  // ---- internals ----

  private makeStick(): Stick {
    const base = div('touch-base', this.layer);
    const knob = div('touch-knob', base);
    // update() puts the throttle stick at the bottom and the other at centre
    return { base, knob, pointer: null, h: 0, v: 0, holdsV: false };
  }

  /**
   * @param takesControl true only for ARM: pressing it makes touch the flying
   * device. The other buttons work alongside a radio or gamepad without
   * taking over (which would disarm it mid-flight).
   */
  /** RESET: tap to continue from the crash spot, hold to go back to the start. */
  private resetButton(): void {
    const b = this.button('RESET', () => {
      clearTimeout(timer);
      held = false;
      timer = setTimeout(() => {
        held = true;
        this.actions.push('reset');
      }, HOLD_FOR_START * 1000);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let held = false;
    const hint = document.createElement('small');
    hint.textContent = 'hold: start';
    b.appendChild(hint);
    b.classList.add('reset');
    const release = (): void => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      if (!held) this.actions.push('continue');
    };
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    b.addEventListener('pointerleave', release);
  }

  /** Show the HINT button (during a balloon hunt). */
  setHintVisible(visible: boolean): void {
    if (this.hintBtn.hidden === visible) this.hintBtn.hidden = !visible;
  }

  private button(text: string, onPress: () => void, takesControl = false): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (takesControl) this.touched = true;
      onPress();
    });
    this.buttons.appendChild(b);
    return b;
  }

  private place(): void {
    const { size, insetX, insetY } = this.layout;
    for (const [st, side] of [
      [this.left, 'left'],
      [this.right, 'right'],
    ] as const) {
      const b = st.base.style;
      b.width = b.height = `${size * 2}px`;
      b.bottom = `calc(${insetY}px + env(safe-area-inset-bottom))`;
      b.left = side === 'left' ? `calc(${insetX}px + env(safe-area-inset-left))` : '';
      b.right = side === 'right' ? `calc(${insetX}px + env(safe-area-inset-right))` : '';
      st.knob.style.width = st.knob.style.height = `${Math.round(size * 0.7)}px`;
    }
    this.paint();
  }

  private centre(st: Stick): { cx: number; cy: number; r: number } {
    const r = st.base.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.width / 2 };
  }

  private down(e: PointerEvent): void {
    e.preventDefault();
    const st = e.clientX < window.innerWidth / 2 ? this.left : this.right;
    if (st.pointer !== null) return;
    st.pointer = e.pointerId;
    this.layer.setPointerCapture(e.pointerId);
    this.touched = true;
    this.track(st, e);
  }

  private move(e: PointerEvent): void {
    for (const st of [this.left, this.right]) if (st.pointer === e.pointerId) this.track(st, e);
  }

  private up(e: PointerEvent): void {
    for (const st of [this.left, this.right]) {
      if (st.pointer !== e.pointerId) continue;
      st.pointer = null;
      st.h = 0;
      if (!st.holdsV) st.v = 0;
    }
  }

  private track(st: Stick, e: PointerEvent): void {
    const { cx, cy, r } = this.centre(st);
    const v = touchToStick(e.clientX, e.clientY, cx, cy, r);
    st.h = v.h;
    st.v = v.v;
  }

  private paint(): void {
    for (const st of [this.left, this.right]) {
      const travel = this.layout.size * 0.85;
      st.knob.style.transform = `translate(-50%, -50%) translate(${st.h * travel}px, ${-st.v * travel}px)`;
      st.base.classList.toggle('held', st.pointer !== null);
    }
  }
}

function div(cls: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  parent.appendChild(d);
  return d;
}
