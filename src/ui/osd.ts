import type { Drone } from '../game/drone';
import type { StickInput } from '../input/types';

/**
 * On-screen display, styled like a Betaflight OSD: arm state, flight mode,
 * throttle, speed, height, flight timer. Plain HTML over the 3D view.
 */
export class Osd {
  private readonly root: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly left: HTMLDivElement;
  private readonly right: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly padLine: HTMLDivElement;
  private lastText = '';
  private lastPad = '';

  constructor(parent: HTMLElement) {
    this.root = el('div', 'osd', parent);
    this.status = el('div', 'osd-status', this.root);
    this.left = el('div', 'osd-left', this.root);
    this.right = el('div', 'osd-right', this.root);
    el('div', 'osd-cross', this.root);
    this.help = el('div', 'osd-help', this.root);
    this.padLine = el('div', '', this.help);
    const text = el('div', '', this.help);
    text.innerHTML =
      '<b>Keyboard</b>\n' +
      'W / S      throttle up / down\n' +
      'A / D      yaw\n' +
      'arrows     pitch and roll\n' +
      'Enter      arm / disarm\n' +
      'R continue from crash · Shift+R start\n' +
      'M Acro/Angle · C camera\n' +
      'Esc settings · H hide help\n' +
      '<b>Xbox / PlayStation</b>\n' +
      'A ✕ arm    B ○ continue (hold: start)\n' +
      'X □ mode   Y △ camera\n' +
      'Menu       settings';
  }

  setHelpVisible(visible: boolean): void {
    this.help.hidden = !visible;
  }

  /** First line of the help box: is a controller connected? */
  setControllerStatus(text: string, ok: boolean): void {
    const key = text + ok;
    if (key === this.lastPad) return;
    this.lastPad = key;
    this.padLine.className = ok ? 'pad-ok' : 'pad-warn';
    this.padLine.textContent = text;
  }

  /**
   * @param armHint how to arm with the device in use, e.g. "Enter to arm"
   * @param crashHint how to carry on after a crash, e.g. "R continue · Shift+R start"
   */
  update(d: Drone, input: StickInput, view: string, armHint = 'Enter to arm', crashHint = 'R continue · Shift+R start'): void {
    const s = d.state;
    let status = '';
    let cls = '';
    if (d.crashed) {
      status = `CRASHED · ${crashHint}`;
      cls = 'bad';
    } else if (d.upsideDown) {
      status = `UPSIDE DOWN · ${crashHint}`;
      cls = 'warn';
    } else if (d.armed) {
      status = '';
    } else if (d.armBlock === 'throttle') {
      status = 'THROTTLE DOWN TO ARM';
      cls = 'warn';
    } else if (d.armBlock === 'switch') {
      status = 'DISARM, THEN ARM AGAIN';
      cls = 'warn';
    } else {
      status = `DISARMED · ${armHint}`;
    }
    const speed = Math.hypot(s.v.x, s.v.y, s.v.z) * 3.6;
    const t = d.flightTime;
    const timer = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const left = `${d.mode === 'acro' ? 'ACRO' : 'ANGLE'}${d.controller.airMode ? ' AIR' : ''}\nTHR ${Math.round(input.throttle * 100)}%\n${view.toUpperCase()}`;
    const right = `${Math.round(speed)} KM/H\nALT ${s.p.y.toFixed(1)} M\n${timer}`;

    const text = status + cls + left + right;
    if (text === this.lastText) return;
    this.lastText = text;
    this.status.textContent = status;
    this.status.className = `osd-status ${cls}`;
    this.status.hidden = status === '';
    this.left.textContent = left;
    this.right.textContent = right;
  }
}

function el(tag: string, cls: string, parent: HTMLElement): HTMLDivElement {
  const e = document.createElement(tag) as HTMLDivElement;
  e.className = cls;
  parent.appendChild(e);
  return e;
}
