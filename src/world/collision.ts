import type { Vec3 } from '../flight/math';

/** An axis-aligned box: walls, floors, furniture, buildings. */
export interface AABB {
  min: Vec3;
  max: Vec3;
}

/** A touch between the drone's sphere and the world. n points away from the surface. */
export interface Contact {
  nx: number;
  ny: number;
  nz: number;
  /** How far the sphere is inside the surface, metres. */
  depth: number;
}

export function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): AABB {
  return {
    min: { x: Math.min(x0, x1), y: Math.min(y0, y1), z: Math.min(z0, z1) },
    max: { x: Math.max(x0, x1), y: Math.max(y0, y1), z: Math.max(z0, z1) },
  };
}

/** Sphere against one box. Returns false if they do not touch. */
export function sphereVsBox(p: Vec3, r: number, b: AABB, out: Contact): boolean {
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

  constructor(
    readonly boxes: AABB[],
    readonly groundY = 0,
    private readonly cellSize = 8,
  ) {
    for (const b of boxes) {
      const x0 = Math.floor(b.min.x / cellSize);
      const x1 = Math.floor(b.max.x / cellSize);
      const z0 = Math.floor(b.min.z / cellSize);
      const z1 = Math.floor(b.max.z / cellSize);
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
   * height there. Walls it slides past on the way down are ignored.
   */
  floorBelow(p: Vec3, r: number): number {
    const out: Contact[] = [];
    const step = 0.05;
    const q = { x: p.x, y: p.y, z: p.z };
    for (; q.y > this.groundY + r - step; q.y -= step) {
      const n = this.sphereContacts(q, r, out);
      let lift = -1;
      for (let i = 0; i < n; i++) if (out[i].ny > 0.7) lift = Math.max(lift, out[i].depth);
      if (lift >= 0) return q.y + lift;
    }
    return this.groundY + r;
  }

  /**
   * All surfaces a sphere at p touches. Fills `out` from the start and
   * returns how many contacts were written.
   */
  sphereContacts(p: Vec3, r: number, out: Contact[]): number {
    let n = 0;
    const take = (): Contact => {
      if (!out[n]) out[n] = { nx: 0, ny: 0, nz: 0, depth: 0 };
      return out[n];
    };
    if (p.y - r < this.groundY) {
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
    return n;
  }
}

function cellKey(x: number, z: number): number {
  // pack two signed 16-bit cell indices into one number
  return ((x + 32768) << 16) | ((z + 32768) & 0xffff);
}
