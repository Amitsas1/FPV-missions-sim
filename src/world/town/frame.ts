import { type AABB, box } from '../collision';
import type { BuildingSpec } from './layout';
import type { Axis } from './meshData';
import { placePoint } from './place';

/**
 * Coordinates across and into a building, so a room layout is written once
 * whichever way the building faces:
 *   a = metres across the front (0 at one end, W at the other),
 *   b = metres in from the front face (0 at the front, D at the back).
 */
export class Frame {
  /** Width along the front, and depth front to back. */
  readonly W: number;
  readonly D: number;
  /** World axis that a and b run along (0 = x, 2 = z). */
  readonly aAxis: Axis;
  readonly bAxis: Axis;
  private readonly ns: boolean;

  constructor(readonly spec: BuildingSpec) {
    this.ns = spec.front === 'n' || spec.front === 's';
    this.W = this.ns ? spec.x1 - spec.x0 : spec.z1 - spec.z0;
    this.D = this.ns ? spec.z1 - spec.z0 : spec.x1 - spec.x0;
    this.aAxis = this.ns ? 0 : 2;
    this.bAxis = this.ns ? 2 : 0;
  }

  /** World coordinate (on aAxis) of a. */
  worldA(a: number): number {
    return (this.ns ? this.spec.x0 : this.spec.z0) + a;
  }

  /** World coordinate (on bAxis) of b. */
  worldB(b: number): number {
    const s = this.spec;
    switch (s.front) {
      case 's':
        return s.z1 - b;
      case 'n':
        return s.z0 + b;
      case 'e':
        return s.x1 - b;
      default:
        return s.x0 + b;
    }
  }

  /** a measured from a world coordinate on aAxis (inverse of worldA). */
  localA(world: number): number {
    return world - (this.ns ? this.spec.x0 : this.spec.z0);
  }

  /** World [lo, hi] of a local range on b (b may run backwards in world terms). */
  rangeB(b0: number, b1: number): [number, number] {
    const p = this.worldB(b0);
    const q = this.worldB(b1);
    return [Math.min(p, q), Math.max(p, q)];
  }

  /** A box in the building's own coordinates from a box in a and b. */
  box(a0: number, a1: number, b0: number, b1: number, y0: number, y1: number): AABB {
    const [w0, w1] = this.rangeB(b0, b1);
    return this.ns
      ? box(this.worldA(a0), y0, w0, this.worldA(a1), y1, w1)
      : box(w0, y0, this.worldA(a0), w1, y1, this.worldA(a1));
  }

  /** A direction (along a, along b) in the building's own x and z. */
  dir(da: number, db: number): [number, number] {
    const sb = this.spec.front === 's' || this.spec.front === 'e' ? -1 : 1;
    return this.ns ? [da, db * sb] : [db * sb, da];
  }

  /** The yaw (in the building's own coordinates) that turns a model's front (+z) to face (da, db). */
  yaw(da: number, db: number): number {
    const [x, z] = this.dir(da, db);
    return Math.atan2(x, z);
  }

  /** A point in the building's own coordinates from (a, b, y). */
  local(a: number, b: number, y: number): [number, number, number] {
    return this.ns ? [this.worldA(a), y, this.worldB(b)] : [this.worldB(b), y, this.worldA(a)];
  }

  /** The world point at (a, b, y) of the placed building (y above its floor). */
  point(a: number, b: number, y: number): [number, number, number] {
    const [x, yy, z] = this.local(a, b, y);
    return placePoint(this.spec.place, x, yy, z);
  }
}
