import { type RadioProfile, armValue, loadProfiles, mapRadio, spareSwitchFlipped } from './radioProfile';
import { BTN, mapPadSticks, readPadSticks } from './standardMap';
import { HOLD_FOR_START, type InputAction, type StickInput } from './types';

export type PadStatus =
  /** No controller seen yet (browsers hide it until a stick moves or a button is pressed). */
  | 'none'
  /** Xbox / PlayStation style controller, ready to fly. */
  | 'standard'
  /** A calibrated radio, ready to fly. */
  | 'radio'
  /** A radio or other joystick that still needs calibrating. */
  | 'other'
  /** This page is not allowed to read controllers (e.g. inside some embeds). */
  | 'blocked';

export interface RawPad {
  id: string;
  axes: readonly number[];
  buttons: boolean[];
  standard: boolean;
}

/**
 * Reads controllers every frame with the Gamepad API.
 *
 * Xbox / PlayStation (standard mapping), Mode 2:
 *   left stick throttle + yaw, right stick pitch + roll
 *   A / ✕ arm · B / ○ continue from the crash spot (hold: back to the start) · X / □ Acro/Angle · Y / △ camera · Menu settings
 *
 * Radios (EdgeTX/OpenTX USB joystick) use the profile saved by the
 * calibration wizard. With no arm switch chosen, arm like Betaflight:
 * throttle down + yaw right for half a second (yaw left to disarm).
 */
export class GamepadInput {
  readonly sticks: StickInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false };
  status: PadStatus = 'none';
  /** Name the browser gives the device, e.g. "Xbox Wireless Controller". */
  name = '';
  /** True if the device was touched this frame. */
  active = false;

  stickMode: 1 | 2 = 2;
  throttleStyle: 'stick' | 'hold' = 'stick';
  deadband = 0.08;

  private profiles: Record<string, RadioProfile> = loadProfiles();
  private prevButtons: boolean[] = [];
  private prevAxes: number[] = [];
  private prevRadio = { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false };
  private stickArmTime = 0;
  /** How long B has been held, and whether the hold already went back to the start. */
  private bHeld = 0;
  private bFired = false;
  private readonly actions: InputAction[] = [];

  takeActions(): InputAction[] {
    return this.actions.splice(0);
  }

  /** Call after the calibration wizard saves or deletes a profile. */
  reloadProfiles(): void {
    this.profiles = loadProfiles();
  }

  profileFor(id: string): RadioProfile | undefined {
    return this.profiles[id];
  }

  resetSticks(): void {
    // a radio's arm switch is physical: it stays where it is (the drone
    // then asks for it to be flipped off and on again)
    if (this.status !== 'radio' || !this.profileFor(this.name)?.arm) this.sticks.arm = false;
    if (this.throttleStyle === 'hold') this.sticks.throttle = 0;
  }

  update(dt: number): StickInput | null {
    this.active = false;
    const pad = this.pickPad(listPads(this));
    if (!pad) return null;
    this.name = pad.id;

    const profile = this.profiles[pad.id];
    if (profile) {
      this.status = 'radio';
      return this.updateRadio(pad, profile, dt);
    }
    if (!pad.standard) {
      this.status = 'other';
      return null;
    }
    this.status = 'standard';
    return this.updateStandard(pad, dt);
  }

  private updateStandard(pad: RawPad, dt: number): StickInput {
    const pressed = pad.buttons;
    const edge = (i: number): boolean => pressed[i] === true && this.prevButtons[i] !== true;
    if (edge(BTN.A)) this.sticks.arm = !this.sticks.arm;
    // B: tap to continue from the crash spot, hold to go back to the start
    if (pressed[BTN.B] === true) {
      this.bHeld += dt;
      if (!this.bFired && this.bHeld >= HOLD_FOR_START) {
        this.bFired = true;
        this.actions.push('reset');
      }
    } else {
      if (this.prevButtons[BTN.B] === true && !this.bFired) this.actions.push('continue');
      this.bHeld = 0;
      this.bFired = false;
    }
    if (edge(BTN.X)) this.actions.push('mode');
    if (edge(BTN.Y)) this.actions.push('camera');
    if (edge(BTN.LB) || edge(BTN.RB)) this.actions.push('hint');
    if (edge(BTN.MENU) || edge(BTN.VIEW)) this.actions.push('settings');
    this.prevButtons = pressed;

    const p = readPadSticks(pad.axes, this.deadband);
    // in 'stick' throttle style the throttle stick rests at centre, so off-centre = touched
    this.active = pressed.some(Boolean) || p.lx !== 0 || p.ly !== 0 || p.rx !== 0 || p.ry !== 0;
    mapPadSticks(p, this.stickMode, this.throttleStyle, dt, this.sticks);
    return this.sticks;
  }

  private updateRadio(pad: RawPad, profile: RadioProfile, dt: number): StickInput {
    const s = mapRadio(pad.axes, profile, this.sticks);
    // a spare switch flipped: the balloon hunt's hint
    if (this.prevAxes.length && spareSwitchFlipped(this.prevAxes, pad.axes, this.prevButtons, pad.buttons, profile)) this.actions.push('hint');
    this.prevAxes = pad.axes.slice();
    this.prevButtons = pad.buttons.slice();
    const sw = armValue(pad.axes, pad.buttons, profile.arm);
    if (sw !== null) {
      s.arm = sw;
    } else {
      // Betaflight stick arming: throttle down + yaw fully right (left disarms)
      const low = s.throttle < 0.05;
      const want = low && s.yaw > 0.9 ? true : low && s.yaw < -0.9 ? false : null;
      this.stickArmTime = want !== null && want !== s.arm ? this.stickArmTime + dt : 0;
      if (want !== null && this.stickArmTime > 0.5) {
        s.arm = want;
        this.stickArmTime = 0;
      }
    }
    // radios send constantly, so "touched" means something actually moved
    const p = this.prevRadio;
    this.active =
      Math.abs(s.throttle - p.throttle) > 0.02 ||
      Math.abs(s.roll - p.roll) > 0.02 ||
      Math.abs(s.pitch - p.pitch) > 0.02 ||
      Math.abs(s.yaw - p.yaw) > 0.02 ||
      s.arm !== p.arm;
    p.throttle = s.throttle;
    p.roll = s.roll;
    p.pitch = s.pitch;
    p.yaw = s.yaw;
    p.arm = s.arm;
    return s;
  }

  /** Prefer a calibrated radio, then an Xbox/PlayStation pad, then anything. */
  private pickPad(pads: RawPad[]): RawPad | null {
    if (pads.length === 0) {
      if (this.status !== 'none' && this.status !== 'blocked') {
        this.status = 'none';
        this.sticks.arm = false;
      }
      return null;
    }
    return pads.find((p) => this.profiles[p.id]) ?? pads.find((p) => p.standard) ?? pads[0];
  }
}

/**
 * Every connected controller, as plain data. Marks `owner.status` as
 * 'blocked' if the page may not read controllers at all.
 */
export function listPads(owner?: { status: PadStatus }): RawPad[] {
  if (owner?.status === 'blocked') return [];
  let pads: (Gamepad | null)[];
  try {
    pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
  } catch {
    // the page's permissions policy forbids gamepads: say so instead of failing silently
    if (owner) owner.status = 'blocked';
    return [];
  }
  const out: RawPad[] = [];
  for (const p of pads) {
    if (!p || !p.connected) continue;
    out.push({ id: p.id, axes: p.axes, buttons: p.buttons.map((b) => b.pressed), standard: p.mapping === 'standard' });
  }
  return out;
}

/** iPhone and iPad (including iPads that pretend to be Macs) cannot use USB radios. */
export function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
