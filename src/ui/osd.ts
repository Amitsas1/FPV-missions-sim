import type { Drone } from '../game/drone';
import type { StickInput } from '../input/types';

/** A marker on the screen over something to find (a balloon): where (-1..1, like the camera's view), its colour and a label. */
export interface HudMarker {
  x: number;
  y: number;
  colour: string;
  text: string;
}

/** What the OSD shows during a mission (gate race, balloon hunt). */
export interface MissionHud {
  /** Top line, e.g. "LAP 1/3  GATE 4/9" or "BALLOONS 3/10". */
  line: string;
  /** The clock, and the best so far ('' for none). */
  clock: string;
  best: string;
  /** Big text in the middle: countdown, GO, missed gate; '' for none. */
  big: string;
  bigClass: '' | 'good' | 'warn' | 'bad';
  /** Time against the best lap at the last gate, e.g. "-0.31"; '' for none. */
  split: string;
  splitClass: '' | 'good' | 'bad';
  /** Which way the next gate is when it is off the screen (radians, 0 = up, clockwise), or null. */
  arrow: number | null;
  /** The results when it is over ('' until then). */
  results: string;
  /** Markers over things to find (Easy balloon hunt); empty for none. */
  markers: HudMarker[];
  /** A scoreboard down the right side (ring tag): one line each, yours marked. */
  board?: { text: string; colour: string; me: boolean }[];
  /** A short flash round the screen's edge: green when you scored, red when scored on. A new id flashes again. */
  flash?: { kind: 'good' | 'bad'; id: number };
}

/** Shown top centre, like the craft name set in Betaflight. */
export const CRAFT_NAME = 'FPV MISSIONS';

const SVG = 'http://www.w3.org/2000/svg';
/** Artificial horizon: screen units (of the 320 × 260 centre box) per degree of pitch. */
const PITCH_SCALE = 2.4;
const HORIZON_LIMIT = 105;

/**
 * On-screen display laid out like a Betaflight OSD on analog/HD goggles:
 *
 *   top left     flight mode, altitude, g-force, speed
 *   top centre   craft name
 *   top right    battery: cell voltage (sags under load), current, mAh used
 *   centre       crosshair, side bars and the artificial horizon
 *   bottom left  FLY and ON timers
 *   bottom centre where the two sticks are (controller and radio only)
 *
 * Plain HTML/SVG over the 3D view.
 */
export class Osd {
  private readonly root: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly warn: HTMLDivElement;
  private readonly mode: HTMLSpanElement;
  private readonly alt: HTMLSpanElement;
  private readonly g: HTMLSpanElement;
  private readonly speed: HTMLSpanElement;
  private readonly battFill: HTMLDivElement;
  private readonly cellV: HTMLSpanElement;
  private readonly amps: HTMLSpanElement;
  private readonly mah: HTMLSpanElement;
  private readonly fly: HTMLSpanElement;
  private readonly on: HTMLSpanElement;
  private readonly horizon: SVGGElement;
  private readonly help: HTMLDivElement;
  private readonly padLine: HTMLDivElement;
  private readonly race: HTMLDivElement;
  private readonly raceLine: HTMLSpanElement;
  private readonly raceClock: HTMLSpanElement;
  private readonly raceBest: HTMLSpanElement;
  private readonly raceSplit: HTMLDivElement;
  private readonly raceBig: HTMLDivElement;
  private readonly raceResults: HTMLDivElement;
  private readonly marks: HTMLDivElement;
  private readonly board: HTMLDivElement;
  private readonly flashEl: HTMLDivElement;
  private flashId = 0;
  private flashTimer = 0;
  private readonly arrow: SVGGElement;
  private readonly last = new Map<Element, string>();
  private lastPad = '';
  private readonly sticksBox: HTMLDivElement;
  /** The dot on each stick box: left, right. */
  private readonly stickDots: SVGCircleElement[];

  constructor(parent: HTMLElement) {
    this.root = el('div', 'osd', parent);

    // top left
    const tl = el('div', 'osd-tl', this.root);
    this.mode = span('osd-big', el('div', '', tl));
    const altRow = el('div', '', tl);
    span('osd-label', altRow).textContent = 'ALT ';
    this.alt = span('', altRow);
    this.g = span('', el('div', '', tl));
    this.speed = span('', el('div', '', tl));

    // top centre
    el('div', 'osd-name', this.root).textContent = CRAFT_NAME;

    // top right
    const tr = el('div', 'osd-tr', this.root);
    const battRow = el('div', 'osd-batt-row', tr);
    const batt = el('div', 'osd-batt', battRow);
    this.battFill = el('div', 'osd-batt-fill', batt);
    this.cellV = span('osd-big', battRow);
    this.amps = span('', el('div', '', tr));
    this.mah = span('', el('div', '', tr));

    // bottom left
    const bl = el('div', 'osd-bl', this.root);
    stacked(bl, 'fly', 'mn');
    this.fly = span('osd-big', bl);
    stacked(bl, 'on', 'mn');
    this.on = span('osd-big', bl);

    // centre: side bars, artificial horizon, crosshair
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'osd-center');
    svg.setAttribute('viewBox', '-160 -130 320 260');
    svg.innerHTML =
      '<defs><clipPath id="osd-ah-clip"><rect x="-130" y="-125" width="260" height="250"/></clipPath></defs>' +
      sideBar(-140, 1) +
      sideBar(140, -1) +
      '<g clip-path="url(#osd-ah-clip)"><g class="osd-ah">' +
      Array.from({ length: 9 }, (_, i) => `<line x1="${-84 + i * 21}" y1="0" x2="${-76 + i * 21}" y2="0"/>`).join('') +
      '</g></g>' +
      '<g class="osd-cross"><circle r="6"/><line x1="-18" y1="0" x2="-10" y2="0"/><line x1="10" y1="0" x2="18" y2="0"/>' +
      '<line x1="0" y1="-14" x2="0" y2="-9"/></g>' +
      '<g class="osd-arrow" visibility="hidden"><polyline points="-11,-96 0,-110 11,-96"/><polyline points="-11,-86 0,-100 11,-86"/></g>';
    this.root.appendChild(svg);
    this.horizon = svg.querySelector('.osd-ah') as SVGGElement;
    this.arrow = svg.querySelector('.osd-arrow') as SVGGElement;

    // gate race: lap and gate, race clock and best lap under the craft name
    this.race = el('div', 'osd-race', this.root);
    this.race.hidden = true;
    this.raceLine = span('', el('div', '', this.race));
    this.raceClock = span('osd-big', el('div', '', this.race));
    this.raceBest = span('osd-label', el('div', '', this.race));
    this.raceSplit = el('div', 'osd-split', this.root);
    this.raceBig = el('div', 'osd-race-big', this.root);
    this.raceResults = el('div', 'osd-results', this.root);
    this.raceSplit.hidden = this.raceBig.hidden = this.raceResults.hidden = true;
    this.marks = el('div', 'osd-marks', this.root);
    this.board = el('div', 'osd-board', this.root);
    this.board.hidden = true;
    this.flashEl = el('div', 'osd-flash', this.root);

    // bottom centre: the two sticks, as boxes with a dot where each stick is
    this.sticksBox = el('div', 'osd-sticks', this.root);
    this.sticksBox.hidden = true;
    this.stickDots = [0, 1].map(() => {
      const box = document.createElementNS(SVG, 'svg');
      box.setAttribute('viewBox', '-50 -50 100 100');
      box.innerHTML =
        '<rect x="-46" y="-46" width="92" height="92" rx="6"/>' +
        '<line x1="-8" y1="0" x2="8" y2="0"/><line x1="0" y1="-8" x2="0" y2="8"/>' +
        '<circle class="osd-stick-dot" r="9"/>';
      this.sticksBox.appendChild(box);
      return box.querySelector('circle') as SVGCircleElement;
    });

    this.status = el('div', 'osd-status', this.root);
    this.warn = el('div', 'osd-warn', this.root);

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
      'G hint (balloon hunt)\n' +
      'Esc settings and missions · H hide help\n' +
      '<b>Xbox / PlayStation</b>\n' +
      'A ✕ arm    B ○ continue (hold: start)\n' +
      'X □ mode   Y △ camera\n' +
      'LB / RB    hint (balloon hunt)\n' +
      'Menu       settings';
  }

  /** The race display, or null to hide it (free flight). */
  setRace(h: MissionHud | null): void {
    this.race.hidden = h === null;
    this.root.classList.toggle('racing', h !== null);
    this.root.classList.toggle('race-done', h !== null && h.results !== '');
    if (!h) {
      this.raceSplit.hidden = this.raceBig.hidden = this.raceResults.hidden = true;
      this.arrow.setAttribute('visibility', 'hidden');
      this.last.delete(this.arrow);
      this.setMarkers([]);
      this.setBoard(undefined);
      return;
    }
    this.setBoard(h.board);
    if (h.flash && h.flash.id !== this.flashId) {
      this.flashId = h.flash.id;
      this.flashEl.className = `osd-flash ${h.flash.kind} on`;
      window.clearTimeout(this.flashTimer);
      // on for a moment, then it fades out (CSS transition)
      this.flashTimer = window.setTimeout(() => this.flashEl.classList.remove('on'), 90);
    }
    this.text(this.raceLine, h.line);
    this.text(this.raceClock, h.clock);
    this.text(this.raceBest, h.best);
    this.setMarkers(h.markers);
    this.show(this.raceSplit, h.split, `osd-split ${h.splitClass}`);
    this.show(this.raceBig, h.big, `osd-race-big ${h.bigClass}`);
    this.show(this.raceResults, h.results, 'osd-results');
    const arrow = h.arrow === null ? 'hidden' : `rotate(${((h.arrow * 180) / Math.PI).toFixed(1)})`;
    if (this.set(this.arrow, arrow)) {
      this.arrow.setAttribute('visibility', h.arrow === null ? 'hidden' : 'visible');
      if (h.arrow !== null) this.arrow.setAttribute('transform', arrow);
    }
  }

  /**
   * Where the sticks are, drawn as two boxes at the bottom, the way they sit
   * on the controller: Mode 2 has throttle and yaw on the left, pitch and
   * roll on the right; Mode 1 swaps throttle and pitch. null hides them.
   * Throttle 0 is the bottom of its box.
   */
  setSticks(s: StickInput | null, mode: 1 | 2): void {
    if (!s) {
      if (!this.sticksBox.hidden) this.sticksBox.hidden = true;
      return;
    }
    this.sticksBox.hidden = false;
    const thr = s.throttle * 2 - 1;
    const [ly, ry] = mode === 2 ? [thr, s.pitch] : [s.pitch, thr];
    this.placeDot(this.stickDots[0], s.yaw, ly);
    this.placeDot(this.stickDots[1], s.roll, ry);
  }

  /** x right, y up, each -1..1, inside its box. */
  private placeDot(dot: SVGCircleElement, x: number, y: number): void {
    const c = (v: number): string => (Math.max(-1, Math.min(1, v)) * 37).toFixed(1);
    const at = `${c(x)} ${c(-y)}`;
    if (!this.set(dot, at)) return;
    dot.setAttribute('cx', c(x));
    dot.setAttribute('cy', c(-y));
  }

  /** The scoreboard lines, reusing the elements. */
  private setBoard(lines: MissionHud['board']): void {
    const b = this.board;
    if (!lines || lines.length === 0) {
      if (!b.hidden) b.hidden = true;
      return;
    }
    b.hidden = false;
    const kids = b.children;
    while (kids.length < lines.length) el('div', '', b);
    for (let i = 0; i < kids.length; i++) {
      const e = kids[i] as HTMLDivElement;
      const l = lines[i];
      e.hidden = !l;
      if (!l) continue;
      if (e.textContent !== l.text) e.textContent = l.text;
      e.style.color = l.colour;
      e.className = l.me ? 'me' : '';
    }
  }

  /** Little diamonds with the distance over each thing to find, reusing the elements. */
  private setMarkers(list: HudMarker[]): void {
    const kids = this.marks.children;
    while (kids.length < list.length) el('div', 'osd-mark', this.marks);
    for (let i = 0; i < kids.length; i++) {
      const e = kids[i] as HTMLDivElement;
      const m = list[i];
      if (!m) {
        if (!e.hidden) e.hidden = true;
        continue;
      }
      e.hidden = false;
      e.style.left = `${((m.x + 1) * 50).toFixed(2)}%`;
      e.style.top = `${((1 - m.y) * 50).toFixed(2)}%`;
      e.style.color = m.colour;
      if (e.textContent !== m.text) e.textContent = m.text;
    }
  }

  private show(e: HTMLDivElement, text: string, cls: string): void {
    if (!this.set(e, text + '|' + cls)) return;
    e.textContent = text;
    e.className = cls;
    e.hidden = text === '';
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
  update(d: Drone, _input: StickInput, _view: string, armHint = 'Enter to arm', crashHint = 'R continue · Shift+R start'): void {
    const s = d.state;
    const b = d.battery;

    let status = '';
    let cls = '';
    if (d.crashed) {
      status = `${d.powerLost ? 'BATTERY DEAD' : 'CRASHED'} · ${crashHint}`;
      cls = 'bad';
    } else if (d.powerLost) {
      status = 'BATTERY DEAD';
      cls = 'bad';
    } else if (d.upsideDown) {
      status = `UPSIDE DOWN · ${crashHint}`;
      cls = 'warn';
    } else if (d.armed) {
      status = '';
    } else if (d.armBlock === 'throttle') {
      status = 'THROTTLE DOWN TO ARM';
      cls = 'warn';
    } else if (d.armBlock === 'battery') {
      status = `BATTERY DEAD · ${crashHint}`;
      cls = 'bad';
    } else if (d.armBlock === 'switch') {
      status = 'DISARM, THEN ARM AGAIN';
      cls = 'warn';
    } else {
      status = `DISARMED · ${armHint}`;
    }
    if (this.set(this.status, status + '|' + cls)) {
      this.status.textContent = status;
      this.status.className = `osd-status ${cls}`;
      this.status.hidden = status === '';
    }

    const w = b.warning;
    const warn = b.dead ? '' : w === 'critical' ? 'LAND NOW' : w === 'low' ? 'LOW BATTERY' : '';
    if (this.set(this.warn, warn)) {
      this.warn.textContent = warn;
      this.warn.className = `osd-warn ${w}`;
      this.warn.hidden = warn === '';
    }

    // Betaflight: AIR in acro with air mode, ACRO without, ANGL in angle mode
    this.text(this.mode, d.mode === 'angle' ? 'ANGL' : d.controller.airMode ? 'AIR' : 'ACRO');
    this.text(this.alt, `${s.p.y.toFixed(1)}M`);
    this.text(this.g, `${d.gForce.toFixed(1)}G`);
    this.text(this.speed, `${Math.round(Math.hypot(s.v.x, s.v.y, s.v.z) * 3.6)}KM/H`);

    this.text(this.cellV, `${b.cellVoltage.toFixed(2)}V`);
    this.text(this.amps, `${b.current.toFixed(1)}A`);
    this.text(this.mah, `${Math.round(b.used)}MAH`);
    const fill = `${Math.round(b.charge * 100)}%`;
    if (this.set(this.battFill, fill)) this.battFill.style.height = fill;
    this.root.classList.toggle('batt-low', w !== 'ok');

    this.text(this.fly, clock(b.flyTime));
    this.text(this.on, clock(b.onTime));

    // artificial horizon from the quad's attitude (not the camera's uptilt), like the FC draws it
    const q = s.q;
    // body -z (nose) and +x (right) in world space: only their y parts are needed
    const noseY = 2 * (q.y * q.z - q.w * q.x) * -1;
    const rightY = 2 * (q.x * q.y + q.w * q.z);
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
    const pitch = (Math.asin(Math.max(-1, Math.min(1, noseY))) * 180) / Math.PI; // + nose up
    const roll = (Math.atan2(-rightY, upY) * 180) / Math.PI; // + right side down
    const off = Math.max(-HORIZON_LIMIT, Math.min(HORIZON_LIMIT, pitch * PITCH_SCALE));
    const tf = `rotate(${(-roll).toFixed(1)}) translate(0 ${off.toFixed(1)})`;
    if (this.set(this.horizon, tf)) this.horizon.setAttribute('transform', tf);
  }

  /** Remember the last value written to an element; true if it changed. */
  private set(e: Element, value: string): boolean {
    if (this.last.get(e) === value) return false;
    this.last.set(e, value);
    return true;
  }

  private text(e: HTMLElement, value: string): void {
    if (this.set(e, value)) e.textContent = value;
  }
}

/** mm:ss, like the OSD timers. */
function clock(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** One of the two vertical tick ladders either side of the crosshair, with its arrow pointing in. */
function sideBar(x: number, dir: 1 | -1): string {
  let out = '<g class="osd-bar">';
  for (let y = -112; y <= 112; y += 28) {
    if (y === 0) continue;
    out += `<line x1="${x - 7}" y1="${y}" x2="${x + 7}" y2="${y}"/><circle cx="${x}" cy="${y + 14}" r="1"/>`;
  }
  out += `<line x1="${x - 7}" y1="0" x2="${x + 7}" y2="0"/>`;
  const ax = x + dir * 14;
  out += `<polyline points="${ax},-9 ${ax + dir * 9},0 ${ax},9"/>`;
  return out + '</g>';
}

function stacked(parent: HTMLElement, top: string, bottom: string): void {
  const e = span('osd-stack', parent);
  e.textContent = `${top}\n${bottom}`;
}

function el(tag: string, cls: string, parent: HTMLElement): HTMLDivElement {
  const e = document.createElement(tag) as HTMLDivElement;
  e.className = cls;
  parent.appendChild(e);
  return e;
}

function span(cls: string, parent: HTMLElement): HTMLSpanElement {
  const e = document.createElement('span');
  e.className = cls;
  parent.appendChild(e);
  return e;
}
