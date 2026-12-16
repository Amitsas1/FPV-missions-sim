import { BTN, mapPadSticks, readPadSticks } from './standardMap';
import type { InputAction, StickInput } from './types';

export type PadStatus =
  /** No controller seen yet (browsers hide it until a stick moves or a button is pressed). */
  | 'none'
  /** Xbox / PlayStation style controller, ready to fly. */
  | 'standard'
  /** A radio or other joystick without the standard layout: needs calibration (step 4). */
  | 'other'
  /** This page is not allowed to read controllers (e.g. inside some embeds). */
  | 'blocked';

/**
 * Reads the first connected controller every frame with the Gamepad API.
 *   Mode 2: left stick throttle + yaw, right stick pitch + roll
 *   A / ✕  arm / disarm      B / ○  reset
 *   X / □  Acro / Angle      Y / △  FPV / chase camera
 *   Menu / Options  settings
 */
export class GamepadInput {
  readonly sticks: StickInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false };
  status: PadStatus = 'none';
  /** Name the browser gives the controller, e.g. "Xbox Wireless Controller". */
  name = '';
  /** True if a stick is off-centre or a button is held this frame. */
  active = false;
  /** True once the controller has been touched since it connected. */
  used = false;

  stickMode: 1 | 2 = 2;
  throttleStyle: 'stick' | 'hold' = 'stick';
  deadband = 0.08;

  private prevButtons: boolean[] = [];
  private readonly actions: InputAction[] = [];

  takeActions(): InputAction[] {
    return this.actions.splice(0);
  }

  resetSticks(): void {
    this.sticks.arm = false;
    if (this.throttleStyle === 'hold') this.sticks.throttle = 0;
  }

  update(dt: number): StickInput | null {
    this.active = false;
    const pad = this.findPad();
    if (!pad) return null;
    if (pad.mapping !== 'standard') {
      this.status = 'other';
      return null;
    }
    this.status = 'standard';

    const pressed = pad.buttons.map((b) => b.pressed);
    const edge = (i: number): boolean => pressed[i] === true && this.prevButtons[i] !== true;
    if (edge(BTN.A)) this.sticks.arm = !this.sticks.arm;
    if (edge(BTN.B)) this.actions.push('reset');
    if (edge(BTN.X)) this.actions.push('mode');
    if (edge(BTN.Y)) this.actions.push('camera');
    if (edge(BTN.MENU) || edge(BTN.VIEW)) this.actions.push('settings');
    this.prevButtons = pressed;

    const p = readPadSticks(pad.axes, this.deadband);
    // in 'stick' throttle style the throttle stick rests at centre, so off-centre = touched
    this.active = pressed.some(Boolean) || p.lx !== 0 || p.ly !== 0 || p.rx !== 0 || p.ry !== 0;
    if (this.active) this.used = true;
    mapPadSticks(p, this.stickMode, this.throttleStyle, dt, this.sticks);
    return this.sticks;
  }

  private findPad(): Gamepad | null {
    if (this.status === 'blocked') return null;
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() : [];
    } catch {
      // the page's permissions policy forbids gamepads: say so instead of failing silently
      this.status = 'blocked';
      return null;
    }
    for (const p of pads) {
      if (p && p.connected) {
        this.name = p.id;
        return p;
      }
    }
    if (this.status !== 'none') {
      this.status = 'none';
      this.used = false;
      this.sticks.arm = false;
    }
    return null;
  }
}
