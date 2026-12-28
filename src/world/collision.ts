import type { Vec3 } from '../flight/math';

/**
 * A box: walls, floors, furniture, buildings. min/max are in the box's own
 * frame; without `turn` that is the world (an axis-aligned box).
 */
export interface AABB {
  min: Vec3;
  max: Vec3;
  /** Turned about the up axis: see `Turn`. */
  turn?: Turn;
}

/**
 * Where a turned box's own frame sits in the world: its origin is at (x, z),
 * turned by `yaw` (positive turns left, like the drone's heading).
 * world x = x + lx·cos + lz·sin,  world z = z − lx·sin + lz·cos.
 */
export interface Turn {
  x: number;
  z: number;
  cos: number;
  sin: number;
}

export function turn(x: number, z: number, yaw: number): Turn {
  return { x, z, cos: Math.cos(yaw), sin: Math.sin(yaw) };
}

/** A world point in a turned frame. */
export function toLocal(t: Turn, x: number, z: number): { x: number; z: number } {
  const dx = x - t.x;
  const dz = z - t.z;
  return { x: dx * t.cos - dz * t.sin, z: dx * t.sin + dz * t.cos };
}

/** A turned frame's point in the world. */
export function toWorld(t: Turn, lx: number, lz: number): { x: number; z: number } {
  return { x: t.x + lx * t.cos + lz * t.sin, z: t.z - lx * t.sin + lz * t.cos };
}

/** The axis-aligned world box around a (possibly turned) box. */
export function worldBounds(b: AABB): { x0: number; z0: number; x1: number; z1: number } {
  if (!b.turn) return { x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z };
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const lx of [b.min.x, b.max.x]) {
    for (const lz of [b.min.z, b.max.z]) {
      const w = toWorld(b.turn, lx, lz);
      x0 = Math.min(x0, w.x);
      z0 = Math.min(z0, w.z);
      x1 = Math.max(x1, w.x);
      z1 = Math.max(z1, w.z);
    }
  }
  return { x0, z0, x1, z1 };
}

/** The ground under everything: flat, or the terrain. */
export interface Ground {
  /** Writes at most one contact for a sphere at p; returns how many. */
  contact(p: Vec3, r: number, out: Contact): number;
  /** Height of the ground at (x, z). */
  surface(x: number, z: number): number;
  /** The same, but the bottom of a hole dug there (a cellar). */
  floor?(x: number, z: number): number;
  /** The hole dug at (x, z), or within `margin` metres of it, if there is one. */
  pitAt?(x: number, z: number, margin?: number): object | null;
}

/** A touch between the drone's sphere and the world. n points away from the surface. */
export interface Contact {
  nx: number;
  ny: number;
  nz: number;
  /** How fast the thing touched is moving (0 for the town; a moving car's speed). */
  vx: number;
  vy: number;
  vz: number;
  /** How far the sphere is inside the surface, metres. */
  depth: number;
  /** A soft bump (a delivery drone you are meant to touch): it pushes you off but never crashes you. */
  gentle?: boolean;
}

export function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): AABB {
  return {
    min: { x: Math.min(x0, x1), y: Math.min(y0, y1), z: Math.min(z0, z1) },
    max: { x: Math.max(x0, x1), y: Math.max(y0, y1), z: Math.max(z0, z1) },
  };
}

/** Sphere against one box. Returns false if they do not touch. */
export function sphereVsBox(p: Vec3, r: number, b: AABB, out: Contact): boolean {
  if (!b.turn) return sphereVsAlignedBox(p, r, b, out);
  // a turned box: do the test in the box's own frame, then turn the answer back
  const t = b.turn;
  const l = toLocal(t, p.x, p.z);
  if (!sphereVsAlignedBox({ x: l.x, y: p.y, z: l.z }, r, b, out)) return false;
  const nx = out.nx * t.cos + out.nz * t.sin;
  const nz = -out.nx * t.sin + out.nz * t.cos;
  out.nx = nx;
  out.nz = nz;
  return true;
}

function sphereVsAlignedBox(p: Vec3, r: number, b: AABB, out: Contact): boolean {
  const cx = p.x < b.min.x ? b.min.x : p.x > b.max.x ? b.max.x : p.x;
  const cy = p.y < b.min.y ? b.min.y : p.y > b.max.y ? b.max.y : p.y;
  const cz = p.z < b.min.z ? b.min.z : p.z > b.max.z ? b.max.z : p.z;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const dz = p.z - cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    out.nx = dx / d;
    out.ny = dy / d;
    out.nz = dz / d;
    out.depth = r - d;
    return true;
  }
  // centre inside the box: push out through the nearest face
  const faces = [
    [p.x - b.min.x, -1, 0, 0],
    [b.max.x - p.x, 1, 0, 0],
    [p.y - b.min.y, 0, -1, 0],
    [b.max.y - p.y, 0, 1, 0],
    [p.z - b.min.z, 0, 0, -1],
    [b.max.z - p.z, 0, 0, 1],
  ];
  let best = faces[0];
  for (const f of faces) if (f[0] < best[0]) best = f;
  out.nx = best[1];
  out.ny = best[2];
  out.nz = best[3];
  out.depth = best[0] + r;
  return true;
}

/**
 * Everything solid in a level: a flat ground plus a list of boxes.
 * Boxes are sorted into a 2D grid of cells so a query only tests the few
 * boxes near the drone, not the whole town.
 */
export class CollisionWorld {
  private readonly cells = new Map<number, AABB[]>();
  /** Trees' leaves: soft places that slow you down (none in a level without trees). */
  foliage: Foliage | null = null;
  /** Things that move (the traffic): their boxes and speed, updated as they go. */
  movers: Mover[] = [];
  /** Things put up for a while (a race's gates): solid like walls, but not floors to continue onto. */
  props: Mover[] = [];

  constructor(
    readonly boxes: AABB[],
    readonly groundY = 0,
    private readonly cellSize = 8,
    /** The terrain, if any; otherwise the ground is flat at groundY. */
    readonly ground: Ground | null = null,
  ) {
    for (const b of boxes) {
      const wb = worldBounds(b);
      const x0 = Math.floor(wb.x0 / cellSize);
      const x1 = Math.floor(wb.x1 / cellSize);
      const z0 = Math.floor(wb.z0 / cellSize);
      const z1 = Math.floor(wb.z1 / cellSize);
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const key = cellKey(x, z);
          let list = this.cells.get(key);
          if (!list) this.cells.set(key, (list = []));
          list.push(b);
        }
      }
    }
  }

  /**
   * Drop a sphere straight down from p until it rests on something facing up
   * (a floor, deck, ramp, roof or the ground). Returns the sphere centre's
   * height there. Walls it slides past on the way down are ignored. A floor
   * more than `drop` below p is not looked for (-Infinity).
   */
  floorBelow(p: Vec3, r: number, drop = Infinity): number {
    const out: Contact[] = [];
    const step = 0.05;
    const groundY = this.groundAt(p.x, p.z);
    const q = { x: p.x, y: Math.max(p.y, groundY + r), z: p.z };
    // where a bigger sphere touches nothing, a small one can fall as far as that is bigger: in a high hall
    // that takes a few strides, not hundreds of small steps (and ends at the same height)
    let stride = 0.8;
    let wait = 0;
    for (; q.y > groundY + r - step; q.y -= step) {
      if (p.y - q.y > drop + 2 * step) return -Infinity;
      // not onto a passing car's roof
      const n = this.sphereContacts(q, r, out, false);
      let lift = -1;
      for (let i = 0; i < n; i++) if (out[i].ny > 0.7) lift = Math.max(lift, out[i].depth);
      if (lift >= 0) return q.y + lift;
      if (n > 0 || wait-- > 0) continue;
      if (this.sphereContacts(q, r + stride, out, false) === 0) {
        q.y -= stride;
        stride = Math.min(1.6, stride * 2);
      } else if (stride > 0.1) stride /= 2;
      else wait = 5;
    }
    return groundY + r;
  }

  /** Are there leaves, a wire or washing at p or within `margin` (up to 1 m) of it? */
  foliageNear(p: Vec3, margin: number): boolean {
    return this.foliage ? this.foliage.near(p, margin) : false;
  }

  /** How thick the leaves are at p: 0 outside every tree, up to 1 at a canopy's middle. */
  foliageAt(p: Vec3): number {
    return this.foliage ? this.foliage.density(p) : 0;
  }

  /** Height of the ground (flat or terrain; the bottom, in a cellar's hole) at (x, z), ignoring boxes. */
  groundAt(x: number, z: number): number {
    if (!this.ground) return this.groundY;
    return this.ground.floor ? this.ground.floor(x, z) : this.ground.surface(x, z);
  }

  /**
   * All surfaces a sphere at p touches (with the moving ones and the props,
   * unless `movers` is false). Fills `out` from the start and returns how many
   * contacts were written.
   */
  sphereContacts(p: Vec3, r: number, out: Contact[], movers = true): number {
    let n = 0;
    const take = (): Contact => {
      if (!out[n]) out[n] = { nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0, depth: 0 };
      const c = out[n];
      c.vx = c.vy = c.vz = 0;
      c.gentle = false;
      return c;
    };
    if (this.ground) {
      if (this.ground.contact(p, r, take()) > 0) n++;
    } else if (p.y - r < this.groundY) {
      const c = take();
      c.nx = 0;
      c.ny = 1;
      c.nz = 0;
      c.depth = this.groundY - (p.y - r);
      n++;
    }
    const s = this.cellSize;
    const x0 = Math.floor((p.x - r) / s);
    const x1 = Math.floor((p.x + r) / s);
    const z0 = Math.floor((p.z - r) / s);
    const z1 = Math.floor((p.z + r) / s);
    const seen = x0 === x1 && z0 === z1 ? null : new Set<AABB>();
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const list = this.cells.get(cellKey(x, z));
        if (!list) continue;
        for (const b of list) {
          if (seen) {
            if (seen.has(b)) continue;
            seen.add(b);
          }
          if (sphereVsBox(p, r, b, take())) n++;
        }
      }
    }
    if (movers) {
      n = this.moverContacts(this.movers, p, r, out, n);
      n = this.moverContacts(this.props, p, r, out, n);
    }
    return n;
  }

  private moverContacts(list: Mover[], p: Vec3, r: number, out: Contact[], n: number): number {
    for (const m of list) {
      if (Math.abs(p.x - m.x) > m.reach + r || Math.abs(p.z - m.z) > m.reach + r) continue;
      for (const b of m.boxes) {
        if (!out[n]) out[n] = { nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0, depth: 0 };
        const c = out[n];
        if (!sphereVsBox(p, r, b, c)) continue;
        c.vx = m.vx;
        c.vy = m.vy;
        c.vz = m.vz;
        c.gentle = m.gentle === true;
        n++;
      }
    }
    return n;
  }
}

/**
 * Something solid that moves (a car in the traffic): its boxes where it is
 * now, roughly where it is and how far its boxes reach from there, and its
 * speed (a hit counts the speed of both).
 */
export interface Mover {
  boxes: AABB[];
  x: number;
  z: number;
  reach: number;
  vx: number;
  vy: number;
  vz: number;
  /** A touch only bumps you away, however hard (never a crash). */
  gentle?: boolean;
}

/**
 * A soft place: an upright ellipsoid (a tree's canopy), or, with `to`, a
 * rope-like tube of radius `rx` from (x, y, z) to `to` (a wire, a laundry
 * line with its washing).
 */
export interface SoftZone {
  x: number;
  y: number;
  z: number;
  /** Radius across, and half the height (a tube's radius is rx). */
  rx: number;
  ry: number;
  to?: Vec3;
}

/**
 * Leaves, branches, wires and washing: soft zones sorted into a grid like
 * the boxes. They don't stop the quad; the drone slows down and shakes
 * inside them (and crashes only if it hits them fast).
 */
export class Foliage {
  private readonly cells = new Map<number, SoftZone[]>();

  constructor(
    readonly zones: SoftZone[],
    private readonly cellSize = 16,
  ) {
    for (const z of zones) {
      // filed with room to spare, so `near` can look a little way around
      const pad = z.rx + NEAR_MAX;
      const x0 = Math.min(z.x, z.to?.x ?? z.x) - pad;
      const x1 = Math.max(z.x, z.to?.x ?? z.x) + pad;
      const z0 = Math.min(z.z, z.to?.z ?? z.z) - pad;
      const z1 = Math.max(z.z, z.to?.z ?? z.z) + pad;
      for (let x = Math.floor(x0 / cellSize); x <= Math.floor(x1 / cellSize); x++) {
        for (let k = Math.floor(z0 / cellSize); k <= Math.floor(z1 / cellSize); k++) {
          const key = cellKey(x, k);
          let list = this.cells.get(key);
          if (!list) this.cells.set(key, (list = []));
          list.push(z);
        }
      }
    }
  }

  /** Is p inside any zone, or within `margin` (up to 1 m) of one? */
  near(p: Vec3, margin: number): boolean {
    return this.density(p, Math.min(margin, NEAR_MAX)) > 0;
  }

  /** 0 outside every zone, rising to 1 at a canopy's middle (or a tube's centre line). */
  density(p: Vec3, margin = 0): number {
    const list = this.cells.get(cellKey(Math.floor(p.x / this.cellSize), Math.floor(p.z / this.cellSize)));
    if (!list) return 0;
    let best = 0;
    for (const z of list) {
      let q: number;
      if (z.to) {
        // distance to the segment, as a fraction of the radius
        const ax = z.to.x - z.x;
        const ay = z.to.y - z.y;
        const az = z.to.z - z.z;
        const len2 = ax * ax + ay * ay + az * az;
        const t = len2 > 0 ? Math.min(1, Math.max(0, ((p.x - z.x) * ax + (p.y - z.y) * ay + (p.z - z.z) * az) / len2)) : 0;
        const dx = p.x - (z.x + ax * t);
        const dy = p.y - (z.y + ay * t);
        const dz = p.z - (z.z + az * t);
        q = (dx * dx + dy * dy + dz * dz) / ((z.rx + margin) * (z.rx + margin));
      } else {
        const dx = (p.x - z.x) / (z.rx + margin);
        const dy = (p.y - z.y) / (z.ry + margin);
        const dz = (p.z - z.z) / (z.rx + margin);
        q = dx * dx + dy * dy + dz * dz;
      }
      if (q < 1) best = Math.max(best, 1 - q);
    }
    return best;
  }
}

/** The most `Foliage.near` looks around a point, m. */
const NEAR_MAX = 1;

function cellKey(x: number, z: number): number {
  // pack two signed 16-bit cell indices into one number
  return ((x + 32768) << 16) | ((z + 32768) & 0xffff);
}
