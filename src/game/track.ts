import { type AABB, type Turn, turn } from '../world/collision';

/**
 * Gate race tracks: what is in a track file (public/missions/*.json), and
 * the gates made from it. No Three.js here, so it is all unit-tested.
 *
 * Gates are village style, like decorations for a village festival:
 *   'frame'  painted wooden frame on two posts, a cloth along the top
 *   'arch'   the same with a round top
 *   'hoop'   a wooden hoop on one post
 *   'banner' a cloth strung across a street between two thin poles; fly under it
 */
export type GateStyle = 'frame' | 'arch' | 'hoop' | 'banner';

/** One gate as written in a track file. */
export interface GateDef {
  /** Centre of the opening, world metres. */
  x: number;
  y: number;
  z: number;
  /** Direction you fly through it, degrees: 0 = north (-z), 90 = east (+x). */
  dir: number;
  /** Opening size, metres (a hoop's width is its diameter). */
  w: number;
  h: number;
  style: GateStyle;
  /** Paint colour index (see GATE_PAINT). */
  paint?: number;
  /** Hangs on a rope from the ceiling above instead of standing on posts (a hoop in the belfry). */
  hang?: boolean;
  /**
   * Points on the way from the gate before to this one, where the straight
   * line would go through a wall (round a corner, up a staircase). The line
   * to the next gate follows them.
   */
  via?: [number, number, number][];
}

export interface TrackDef {
  id: string;
  name: string;
  /** One line for the menu. */
  about: string;
  laps: number;
  /** Where the quad waits for the start, facing `dir` (degrees, as for gates). */
  start: { x: number; y: number; z: number; dir: number };
  gates: GateDef[];
}

/** Painted wood, like village shutters and doors: blue, green, red, yellow, white. */
export const GATE_PAINT = [0x2f6fa8, 0x3f8a4c, 0xb8402f, 0xd9a53a, 0xece6d8];
/** The festival cloth along a gate's top, one per paint. */
export const GATE_CLOTH = [0xd94b3a, 0xf0c445, 0x3c7fc4, 0x3f9a58, 0xc9483f];

/** Thickness of the wood (posts, beams, hoops), metres. */
export const WOOD = 0.14;
/** Thin poles of a banner. */
const POLE = 0.09;
/** How deep the cloth hangs below the top of the opening on a banner. */
export const BANNER_DROP = 0.7;

/** A track's heading in degrees as a unit vector in x and z. */
export function dirVector(deg: number): { x: number; z: number } {
  const r = (deg * Math.PI) / 180;
  return { x: Math.sin(r), z: -Math.cos(r) };
}

/** Drone yaw (0 = facing -z, positive turns left) for a heading in degrees. */
export function dirYaw(deg: number): number {
  return (-deg * Math.PI) / 180;
}

export type Crossing = 'through' | 'missed' | null;

/** How far outside the opening a crossing still counts as having missed this gate, metres. */
export const MISS_REACH = 8;

/** A gate ready for the race: where it is, which way it faces, and the shape of its opening. */
export class Gate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Way through (unit, horizontal). */
  readonly nx: number;
  readonly nz: number;
  /** Across, to the right as you fly through. */
  readonly ax: number;
  readonly az: number;
  readonly w: number;
  readonly h: number;
  readonly style: GateStyle;
  readonly paint: number;
  /** The gate's own frame: x across, z the way through (as a building's Place yaw). */
  readonly turn: Turn;
  readonly yaw: number;

  constructor(readonly def: GateDef) {
    this.x = def.x;
    this.y = def.y;
    this.z = def.z;
    const n = dirVector(def.dir);
    this.nx = n.x;
    this.nz = n.z;
    // right of the way through: forward (x, z) turned clockwise seen from above
    this.ax = -n.z;
    this.az = n.x;
    this.w = def.w;
    this.h = def.style === 'hoop' ? def.w : def.h;
    this.style = def.style;
    this.paint = def.paint ?? 0;
    // local +z is the way through, local +x is across (to the right)
    this.yaw = Math.atan2(this.nx, this.nz);
    this.turn = turn(this.x, this.z, this.yaw);
  }

  /** How far a point is in front of (negative) or past (positive) the gate. */
  along(p: { x: number; z: number }): number {
    return (p.x - this.x) * this.nx + (p.z - this.z) * this.nz;
  }

  /** Is a point on the gate's plane inside the opening? (across: right of centre; up: above centre) */
  inOpening(across: number, up: number): boolean {
    const hw = this.w / 2;
    const hh = this.h / 2;
    switch (this.style) {
      case 'hoop':
        return across * across + up * up <= hw * hw;
      case 'arch': {
        if (Math.abs(across) > hw || up < -hh) return false;
        const spring = hh - hw; // where the round top starts
        if (up <= spring) return true;
        const dy = up - spring;
        return across * across + dy * dy <= hw * hw;
      }
      default:
        return Math.abs(across) <= hw && Math.abs(up) <= hh;
    }
  }

  /**
   * Did moving from a to b cross the gate the right way? 'through' if it
   * passed through the opening, 'missed' if it crossed the gate's plane
   * close by but outside the opening, null otherwise (or going backwards).
   */
  cross(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): Crossing {
    const da = this.along(a);
    const db = this.along(b);
    if (!(da < 0 && db >= 0)) return null;
    const t = da / (da - db);
    const px = a.x + (b.x - a.x) * t - this.x;
    const py = a.y + (b.y - a.y) * t - this.y;
    const pz = a.z + (b.z - a.z) * t - this.z;
    const across = px * this.ax + pz * this.az;
    if (this.inOpening(across, py)) return 'through';
    const near = Math.abs(across) <= this.w / 2 + MISS_REACH && Math.abs(py) <= this.h / 2 + MISS_REACH;
    return near ? 'missed' : null;
  }

  /** A world point from the gate's own coordinates (across, up from the centre, along). */
  point(across: number, up: number, along = 0): [number, number, number] {
    return [this.x + across * this.ax + along * this.nx, this.y + up, this.z + across * this.az + along * this.nz];
  }

  /** A box in the gate's own frame (x across, y up from the centre, z along), turned into place. */
  private box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): AABB {
    // the frame's x runs across; Turn maps local (x, z) to world with x + lx·cos + lz·sin
    return { min: { x: x0, y: this.y + y0, z: z0 }, max: { x: x1, y: this.y + y1, z: z1 }, turn: this.turn };
  }

  /**
   * The gate's solid wood as boxes. `floor(across)` is the height of the
   * floor under a post (the ground, a roof, a room's floor), world metres.
   */
  solids(floor: (across: number) => number): AABB[] {
    const hw = this.w / 2;
    const hh = this.h / 2;
    const t = WOOD;
    const out: AABB[] = [];
    // the gate's local x must match `ax`: check the turn's sign once
    const sx = this.localSign();
    const post = (across: number, top: number, size = t): void => {
      if (this.def.hang) return; // the rope is only drawn
      const bottom = floor(across) - this.y;
      if (top <= bottom) return;
      const c = across * sx;
      out.push(this.box(c - size / 2, bottom, -size / 2, c + size / 2, top, size / 2));
    };
    /** Wood round part of a circle (centre `cy` up, radius r to the opening's edge) as small boxes. */
    const ring = (cy: number, r: number, from: number, to: number, n: number): void => {
      const R = r + t / 2;
      for (let i = 0; i < n; i++) {
        const a0 = from + ((to - from) * i) / n;
        const a1 = from + ((to - from) * (i + 1)) / n;
        const [x0, y0, x1, y1] = [Math.cos(a0) * R, Math.sin(a0) * R, Math.cos(a1) * R, Math.sin(a1) * R];
        const hx = Math.abs(x1 - x0) / 2 + t / 2;
        const hy = Math.abs(y1 - y0) / 2 + t / 2;
        const mx = ((x0 + x1) / 2) * sx;
        const my = cy + (y0 + y1) / 2;
        out.push(this.box(mx - hx, my - hy, -t / 2, mx + hx, my + hy, t / 2));
      }
    };
    if (this.style === 'hoop') {
      const r = hw;
      ring(0, r, 0, Math.PI * 2, 24);
      post(0, -r - t / 2);
      return out;
    }
    if (this.style === 'banner') {
      const top = hh + 0.25;
      post(-hw - POLE / 2, top, POLE);
      post(hw + POLE / 2, top, POLE);
      // the cloth hangs above the opening
      out.push(this.box(-hw, hh, -0.03, hw, hh + BANNER_DROP, 0.03));
      return out;
    }
    if (this.style === 'arch') {
      const spring = hh - hw;
      post(-hw - t / 2, spring);
      post(hw + t / 2, spring);
      ring(spring, hw, 0, Math.PI, 12);
      return out;
    }
    // frame: two posts and a beam
    post(-hw - t / 2, hh + t);
    post(hw + t / 2, hh + t);
    out.push(this.box(-hw - t, hh, -t / 2, hw + t, hh + t, t / 2));
    return out;
  }

  /** +1 if the turned frame's local x runs along `ax`, else -1. */
  private localSign(): number {
    // local (1, 0) in the world: (cos, -sin)
    return this.turn.cos * this.ax - this.turn.sin * this.az >= 0 ? 1 : -1;
  }
}

/** Gates from a track file. */
export function makeGates(track: TrackDef): Gate[] {
  return track.gates.map((g) => new Gate(g));
}

/** Check a track file's shape (it is loaded from the network); throws on anything missing. */
export function parseTrack(raw: unknown): TrackDef {
  const t = raw as TrackDef;
  const num = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
  if (!t || typeof t.id !== 'string' || !Array.isArray(t.gates) || t.gates.length < 2) throw new Error('not a track');
  if (!t.start || !num(t.start.x) || !num(t.start.y) || !num(t.start.z) || !num(t.start.dir)) throw new Error('track has no start');
  for (const g of t.gates) {
    if (![g.x, g.y, g.z, g.dir, g.w, g.h].every(num)) throw new Error('bad gate');
    if (!['frame', 'arch', 'hoop', 'banner'].includes(g.style)) throw new Error('bad gate style');
  }
  return { ...t, laps: num(t.laps) && t.laps >= 1 ? Math.round(t.laps) : 3 };
}
