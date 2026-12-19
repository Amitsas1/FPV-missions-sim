import { type AABB, type Mover, box } from '../collision';
import type { Terrain } from '../terrain';
import { emptyBuilt } from './built';
import { CAR_PAINT, type CarKind, addCar, carSize } from './cars';
import { createClutter, type Spot } from './clutter';
import { type TownLayout, createVillage, footprintOf } from './layout';
import { MOPED_COLOURS, MOPED_SIZE, type MopedLook, addMoped } from './moped';
import type { Road } from './roads';
import { Buildings, type Tree, trunkOf } from './trees';

/**
 * Street life: a few cars and mopeds driving slowly round one loop. They
 * keep to the right-hand lane of the Main road and the Valley road, go round
 * the fountain on the square, and turn round in a wide U-turn at each far
 * end. They slow for bends, keep their distance from the one in front, and
 * stop for a drone sitting in their lane (but not for one flying: hit one
 * and it is like flying into a wall that moves).
 *
 * Pure data and maths (no drawing), so it can be tested.
 */

/** The lanes: how far right of a road's centre line the traffic drives, metres. */
export const LANE: Record<string, number> = { 'Main road': 1.75, 'Valley road': 1.3 };
/** Driving: sideways grip used in bends (m/s²), speeding up, comfortable and hard braking (m/s²), slowest on the square (m/s). */
export const DRIVE = { grip: 2.5, accel: 1.6, ease: 2, brake: 6, square: 6, gap: 4, waitGap: 2.5 };

export type VehicleKind = CarKind | 'moped';

export interface VehicleSpec {
  kind: VehicleKind;
  /** Car paint, or a moped's look. */
  paint: number;
  moped?: MopedLook;
  /** Top speed, m/s. */
  vmax: number;
}

/** Five cars (30–40 km/h) and two mopeds. */
export const VEHICLES: VehicleSpec[] = [
  { kind: 'hatchback', paint: CAR_PAINT[0], vmax: 10 },
  { kind: 'moped', paint: MOPED_COLOURS.paint[0], moped: { paint: MOPED_COLOURS.paint[0], jacket: MOPED_COLOURS.jacket[0], helmet: MOPED_COLOURS.helmet[0] }, vmax: 8.5 },
  { kind: 'pickup', paint: CAR_PAINT[3], vmax: 9 },
  { kind: 'sedan', paint: CAR_PAINT[5], vmax: 11 },
  { kind: 'van', paint: CAR_PAINT[1], vmax: 8.5 },
  { kind: 'moped', paint: MOPED_COLOURS.paint[2], moped: { paint: MOPED_COLOURS.paint[2], jacket: MOPED_COLOURS.jacket[2], helmet: MOPED_COLOURS.helmet[1] }, vmax: 8 },
  { kind: 'hatchback', paint: CAR_PAINT[4], vmax: 10 },
];

/** Length, width and height of a vehicle, metres. */
export function vehicleSize(kind: VehicleKind): [number, number, number] {
  return kind === 'moped' ? MOPED_SIZE : carSize(kind);
}

/** A vehicle's solid boxes in its own frame (front +z, standing on y = 0). */
export function vehicleBoxes(v: VehicleSpec): AABB[] {
  const out = emptyBuilt();
  if (v.kind === 'moped') addMoped(out, v.moped!, 0, 0, 0);
  else addCar(out, v.kind, v.paint, 0, 0, 0);
  return out.parts.filter((p) => p.solid).map((p) => p.b);
}

interface Pt {
  x: number;
  z: number;
}

/** Where a vehicle's middle is on the loop: position, heading (front = own +z) and nose-up pitch. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** The loop the traffic drives, as points 1 m apart: where a vehicle's middle goes, its heading there, and the speed limit. */
export class Route {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly yaw: Float64Array;
  readonly pitch: Float64Array;
  /** Fastest anything may go here (bends, the square, turning round, slowing down before them), m/s. */
  readonly limit: Float64Array;
  readonly length: number;
  readonly n: number;

  constructor(pts: (Pose & { limit: number })[]) {
    this.n = pts.length;
    this.length = pts.length; // 1 m apart
    this.x = Float64Array.from(pts, (p) => p.x);
    this.y = Float64Array.from(pts, (p) => p.y);
    this.z = Float64Array.from(pts, (p) => p.z);
    this.yaw = Float64Array.from(pts, (p) => p.yaw);
    this.pitch = Float64Array.from(pts, (p) => p.pitch);
    this.limit = Float64Array.from(pts, (p) => p.limit);
  }

  /** s wrapped into [0, length). */
  wrap(s: number): number {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  /** The pose s metres along the loop. */
  at(s: number, out: Pose): void {
    const t = this.wrap(s);
    const i = Math.floor(t) % this.n;
    const j = (i + 1) % this.n;
    const f = t - Math.floor(t);
    out.x = this.x[i] + (this.x[j] - this.x[i]) * f;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * f;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * f;
    out.yaw = this.yaw[i] + angleDiff(this.yaw[j], this.yaw[i]) * f;
    out.pitch = this.pitch[i] + (this.pitch[j] - this.pitch[i]) * f;
  }

  limitAt(s: number): number {
    return this.limit[Math.floor(this.wrap(s)) % this.n];
  }
}

/** A smooth curve through control points (Catmull-Rom), finely sampled. */
function spline(control: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < control.length; i++) {
    const p0 = control[Math.max(0, i - 1)];
    const p1 = control[i];
    const p2 = control[i + 1];
    const p3 = control[Math.min(control.length - 1, i + 2)];
    for (let k = 0; k < 20; k++) {
      const t = k / 20;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: cr(p0.x, p1.x, p2.x, p3.x), z: cr(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push(control[control.length - 1]);
  return out;
}

/** A road's direction at point i (unit, along the road). */
function dirAt(road: Road, i: number): Pt {
  const p = road.points;
  const a = p[Math.max(0, i - 1)];
  const b = p[Math.min(p.length - 1, i + 1)];
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
}

/** Point i of a road moved `off` metres to the right of the road's own direction (left if negative). */
function lanePoint(road: Road, i: number, off: number): Pt {
  const p = road.points[i];
  const d = dirAt(road, i);
  // right of heading (dx, dz) is (-dz, dx)
  return { x: p.x - d.z * off, z: p.z + d.x * off };
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** A point of the loop being built: where the middle of a vehicle goes; with a heading (yaw) where it is not simply along the way (turning round). */
interface Way extends Pt {
  yaw?: number;
  /** Backing up. */
  back?: boolean;
}

/** Between the axles, for planning the turns round, metres. */
const BASE = 2.8;
/** The largest vehicle's length and width (the turns round must fit it). */
const BIGGEST = { L: 4.9, W: 1.8 };
/** Tightest circle the back axle can drive, metres. */
const TURN_RADIUS = 4.5;

/** Along and across a road at point i (across: + is right of the road's direction). */
function frameAt(road: Road, i: number) {
  const P = road.points[i];
  const d = dirAt(road, i);
  return {
    P,
    d,
    at: (along: number, across: number): Pt => ({ x: P.x + d.x * along - d.z * across, z: P.z + d.z * along + d.x * across }),
    along: (q: Pt): number => (q.x - P.x) * d.x + (q.z - P.z) * d.z,
  };
}

/**
 * Turning round at point i of a road, the way a driver does on a narrow
 * mountain road: forward and to the left across the road, back while
 * still turning, forward again (more goes if the road is narrow), never
 * past the gravel's edge. Returns the vehicle's middle at each step with
 * its heading, starting in the right-hand lane and ending going back the
 * other way (not yet in its lane), and where along the road it ends.
 */
function turnRound(road: Road, i: number, lane: number): { way: Way[]; endAlong: number; endAcross: number } {
  const f = frameAt(road, i);
  const edge = road.halfWidth + road.shoulder - 0.15;
  const { L, W } = BIGGEST;
  // the back axle at (a, c), heading phi (0: along the road, turning left makes it grow)
  let a = 0;
  let c = lane;
  let phi = 0;
  const way: Way[] = [];
  const middle = (): Pt & { a: number; c: number } => {
    const ma = a + (Math.cos(phi) * BASE) / 2;
    const mc = c - (Math.sin(phi) * BASE) / 2;
    return { ...f.at(ma, mc), a: ma, c: mc };
  };
  const fits = (): boolean => {
    const m = middle();
    const hc = -Math.sin(phi);
    const hx = Math.cos(phi);
    for (const e of [-1, 1]) for (const g of [-1, 1]) if (Math.abs(m.c + (hc * e * L) / 2 + (hx * g * W) / 2) > edge) return false;
    return true;
  };
  // the road's own heading, as a yaw (front = own +z)
  const roadYaw = Math.atan2(f.d.x, f.d.z);
  const ds = 0.05;
  for (let go = 0; go < 9 && phi < Math.PI; go++) {
    const dir = go % 2 ? -1 : 1;
    let moved = 0;
    for (;;) {
      const old = [a, c, phi];
      a += dir * Math.cos(phi) * ds;
      c -= dir * Math.sin(phi) * ds;
      phi = Math.min(Math.PI, phi + ds / TURN_RADIUS);
      if (!fits()) {
        [a, c, phi] = old;
        break;
      }
      moved += ds;
      if (Math.round(moved / ds) % 4 === 0) way.push({ ...middle(), yaw: roadYaw + phi, back: dir < 0 });
      if (phi >= Math.PI) break;
    }
    if (moved < ds) throw new Error(`no room to turn round on ${road.name}`);
  }
  if (phi < Math.PI) throw new Error(`could not turn round on ${road.name}`);
  const m = middle();
  return { way, endAlong: m.a, endAcross: m.c };
}

/** Points along a polyline, `step` metres apart (closed: back to the start); headings and backing up carried along. */
function resample(pts: Way[], step: number): Way[] {
  const closed = [...pts, pts[0]];
  const out: Way[] = [{ ...pts[0] }];
  let carry = 0;
  for (let i = 1; i < closed.length; i++) {
    const a = closed[i - 1];
    const b = closed[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let s = step - carry;
    while (s <= len) {
      const t = s / len;
      const p: Way = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (a.yaw !== undefined && b.yaw !== undefined) {
        p.yaw = a.yaw + angleDiff(b.yaw, a.yaw) * t;
        p.back = t < 0.5 ? a.back : b.back;
      }
      out.push(p);
      s += step;
    }
    carry = len - (s - step);
  }
  // the last point is (nearly) the first again
  if (Math.hypot(out[out.length - 1].x - out[0].x, out[out.length - 1].z - out[0].z) < step * 0.5) out.pop();
  return out;
}

/** b − a as an angle in (−π, π]. */
function angleDiff(b: number, a: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Where things stand that the traffic must keep clear of: buildings, trunks and the clutter. */
export interface Obstacles {
  buildings: Buildings;
  spots: Spot[];
  trunks: { x: number; z: number; r: number }[];
}

export function obstaclesOf(layout: TownLayout, trees: Tree[], spots: Spot[]): Obstacles {
  const trunks: { x: number; z: number; r: number }[] = [];
  for (const t of trees) {
    const b = trunkOf(t);
    if (b) trunks.push({ x: t.x, z: t.z, r: Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 });
  }
  return { buildings: new Buildings(layout.buildings.map((b) => footprintOf(b))), spots, trunks };
}

/**
 * Where on `road` to turn round: the first point after `after` metres
 * where the road is straight and not steep, and the road and its shoulders
 * there are clear of parked cars, poles, trunks and other roads.
 */
export function findTurn(road: Road, others: Road[], obstacles: Obstacles, after: number): number {
  const pts = road.points;
  const edge = road.halfWidth + road.shoulder + 0.3;
  const k = 5; // 10 m each way
  let s = 0;
  for (let i = 1; i + k < pts.length; i++) {
    s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (s < after || i < k) continue;
    const a = dirAt(road, i - k);
    const b = dirAt(road, i + k);
    if (a.x * b.x + a.z * b.z < Math.cos(0.2)) continue;
    if (Math.abs(pts[i + k].y - pts[i - k].y) > 0.06 * 4 * k) continue;
    const f = frameAt(road, i);
    let ok = true;
    for (let t = -4; t <= 10 && ok; t += 1) {
      for (let u = -edge; u <= edge + 0.01 && ok; u += 0.6) {
        const { x, z } = f.at(t, u);
        if (obstacles.buildings.gap(x, z) < 0.5) ok = false;
        else if (obstacles.spots.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.4)) ok = false;
        else if (obstacles.trunks.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.4)) ok = false;
        else if (others.some((o) => o.points.some((q) => Math.hypot(q.x - x, q.z - z) < o.halfWidth + o.shoulder + 0.5))) ok = false;
      }
    }
    if (ok) return i;
  }
  throw new Error(`no room to turn round on ${road.name}`);
}

/** Where each road's traffic turns round: after this many metres along it. */
export const TURN_AFTER: Record<string, number> = { 'Main road': 330, 'Valley road': 330 };

/**
 * The loop: Main road in towards the square, round the north of the
 * fountain, out along the Valley road, turn round, back in, round the south
 * of the fountain, out along the Main road, turn round, and round again.
 */
export function buildRoute(layout: TownLayout, land: Terrain, obstacles: Obstacles): Route {
  const road = (name: string): Road => layout.roads.find((r) => r.name === name)!;
  const main = road('Main road');
  const valley = road('Valley road');
  const others = layout.roads.filter((o) => o !== main && o !== valley);
  /** A road out and back: the lane out to the turning place, turning round, and the lane back in. */
  const outAndBack = (r: Road): { out: Way[]; turn: Way[]; back: Way[] } => {
    const lane = LANE[r.name];
    const i = findTurn(r, others, obstacles, TURN_AFTER[r.name]);
    const f = frameAt(r, i);
    const { way, endAlong, endAcross } = turnRound(r, i, lane);
    const out: Way[] = [];
    // up to just behind where it starts turning (the road is straight there)
    for (let j = 0; j < i; j++) out.push(lanePoint(r, j, lane));
    // forward, easing over into the lane back
    const merge: Way[] = [];
    for (let t = 1; t <= 12; t += 1) merge.push(f.at(endAlong - t, endAcross + (-lane - endAcross) * smooth(t / 12)));
    const back: Way[] = [];
    let j = i;
    while (j > 0 && f.along(r.points[j]) > endAlong - 13) j--;
    for (; j >= 0; j--) back.push(lanePoint(r, j, -lane));
    return { out, turn: [...way, ...merge], back };
  };
  const m = outAndBack(main);
  const v = outAndBack(valley);
  // round the fountain, anticlockwise seen from above (north up), as traffic keeping right does
  const north = spline([m.back.at(-2)!, m.back.at(-1)!, { x: 12, z: -3.2 }, { x: 5.6, z: -7.2 }, { x: 0, z: -8.4 }, { x: -5.6, z: -7.2 }, { x: -12, z: -3.2 }, v.out[0], v.out[1]]);
  const south = spline([v.back.at(-2)!, v.back.at(-1)!, { x: -12, z: 3.2 }, { x: -5.6, z: 7.2 }, { x: 0, z: 8.4 }, { x: 5.6, z: 7.2 }, { x: 12, z: 3.2 }, m.out[0], m.out[1]]);
  const loop: Way[] = [
    ...m.back.slice(0, -2),
    ...north,
    ...v.out.slice(2),
    ...v.turn,
    ...v.back.slice(0, -2),
    ...south,
    ...m.out.slice(2),
    ...m.turn,
  ];
  const pts = resample(loop, 1);
  const n = pts.length;
  // headings: along the way, but as planned while turning round
  const yaw = pts.map((p, i) => {
    if (p.yaw !== undefined) return p.yaw;
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    return Math.atan2(b.x - a.x, b.z - a.z);
  });
  // speed limit from how sharply it bends (over a few metres), slower on the square, crawling while turning round
  const limit = pts.map((p, i) => {
    if (p.yaw !== undefined) {
      const q = pts[(i + 1) % n];
      // stopping where it changes between forward and back
      return q.back !== p.back || pts[(i - 1 + n) % n].back !== p.back ? 0.3 : p.back ? 1.2 : 1.8;
    }
    const a = pts[(i - 3 + n) % n];
    const b = pts[(i + 3) % n];
    const turnAngle = Math.abs(angleDiff(Math.atan2(b.z - p.z, b.x - p.x), Math.atan2(p.z - a.z, p.x - a.x)));
    const k = turnAngle / 3; // per metre
    let v = k > 1e-4 ? Math.sqrt(DRIVE.grip / k) : 99;
    if (Math.abs(p.x) < 24 && Math.abs(p.z) < 24) v = Math.min(v, DRIVE.square);
    return v;
  });
  // slow down before each bend (twice round, as it is a loop)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const next = limit[(i + 1) % n];
      limit[i] = Math.min(limit[i], Math.sqrt(next * next + 2 * DRIVE.ease));
    }
  }
  return new Route(
    pts.map((p, i) => {
      const y = land.surface(p.x, p.z);
      const hx = Math.sin(yaw[i]);
      const hz = Math.cos(yaw[i]);
      const pitch = Math.atan2(land.surface(p.x + hx, p.z + hz) - land.surface(p.x - hx, p.z - hz), 2);
      return { x: p.x, y, z: p.z, yaw: yaw[i], pitch, limit: limit[i] };
    }),
  );
}

/** One vehicle on the loop. */
export interface Vehicle {
  spec: VehicleSpec;
  L: number;
  /** How far along the loop, metres, and its speed, m/s. */
  s: number;
  v: number;
  /** Where it stands (the middle of its underside), its heading (front = own +z) and nose-up pitch. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Its solid boxes, moved with it, for the collision world. */
  mover: Mover;
  local: AABB[];
}


export class Traffic {
  readonly vehicles: Vehicle[];
  /** Where a drone sits in a lane (route distances): the traffic waits behind it. */
  private blocked: number[] = [];

  constructor(
    readonly route: Route,
    specs: VehicleSpec[] = VEHICLES,
  ) {
    const gap = route.length / specs.length;
    this.vehicles = specs.map((spec, i) => {
      const [L] = vehicleSize(spec.kind);
      const local = vehicleBoxes(spec);
      const v: Vehicle = {
        spec,
        L,
        s: route.wrap(i * gap + 7),
        v: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        local,
        mover: { boxes: local.map((b) => box(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z)), x: 0, z: 0, reach: L / 2 + 0.6, vx: 0, vy: 0, vz: 0 },
      };
      for (const b of v.mover.boxes) b.turn = { x: 0, z: 0, cos: 1, sin: 0 };
      this.pose(v);
      return v;
    });
    // the order round the loop never changes (nobody overtakes)
    this.vehicles.sort((a, b) => a.s - b.s);
  }

  get movers(): Mover[] {
    return this.vehicles.map((v) => v.mover);
  }

  /**
   * Tell the traffic where a drone is that is not flying (landed, crashed or
   * disarmed), or null: anything coming along a lane it sits in waits behind it.
   */
  setObstacle(p: { x: number; y: number; z: number } | null): void {
    this.blocked.length = 0;
    if (!p) return;
    const r = this.route;
    let lastI = -10;
    for (let i = 0; i < r.n; i++) {
      if (Math.abs(r.x[i] - p.x) > 1.6 || Math.abs(r.z[i] - p.z) > 1.6) continue;
      if (Math.hypot(r.x[i] - p.x, r.z[i] - p.z) > 1.6 || Math.abs(r.y[i] - p.y) > 2.5) continue;
      if (i - lastI > 3) this.blocked.push(i);
      lastI = i;
    }
  }

  step(dt: number): void {
    const r = this.route;
    const list = this.vehicles;
    const m = list.length;
    for (let k = 0; k < m; k++) {
      const v = list[k];
      const ahead = list[(k + 1) % m];
      let target = Math.min(v.spec.vmax, r.limitAt(v.s), r.limitAt(v.s + v.L / 2));
      // keep a distance from the one in front
      if (m > 1) {
        const gap = r.wrap(ahead.s - v.s) - (ahead.L + v.L) / 2 - DRIVE.gap;
        target = Math.min(target, gap > 0 ? Math.sqrt(ahead.v * ahead.v + 2 * 3 * gap) : 0);
      }
      // wait behind a drone sitting in the lane
      for (const b of this.blocked) {
        const d = r.wrap(b - v.s);
        if (d > 40) continue;
        const gap = d - v.L / 2 - DRIVE.waitGap;
        target = Math.min(target, gap > 0 ? Math.sqrt(2 * 3 * gap) : 0);
      }
      const dv = target - v.v;
      v.v = Math.max(0, v.v + Math.max(-DRIVE.brake * dt, Math.min(DRIVE.accel * dt, dv)));
      v.s = r.wrap(v.s + v.v * dt);
      const px = v.x;
      const py = v.y;
      const pz = v.z;
      this.pose(v);
      v.mover.vx = (v.x - px) / dt;
      v.mover.vy = (v.y - py) / dt;
      v.mover.vz = (v.z - pz) / dt;
    }
  }

  /** Stand a vehicle on the route at its s, its boxes with it. */
  private pose(v: Vehicle): void {
    this.route.at(v.s, v);
    const c = Math.cos(v.yaw);
    const s = Math.sin(v.yaw);
    v.mover.x = v.x;
    v.mover.z = v.z;
    for (let i = 0; i < v.local.length; i++) {
      const b = v.mover.boxes[i];
      b.min.y = v.local[i].min.y + v.y;
      b.max.y = v.local[i].max.y + v.y;
      const t = b.turn!;
      t.x = v.x;
      t.z = v.z;
      t.cos = c;
      t.sin = s;
    }
  }
}

let cachedRoute: Route | null = null;

/** The traffic loop through the village (worked out once). */
export function villageRoute(): Route {
  if (!cachedRoute) {
    const { layout, land, trees } = createVillage();
    cachedRoute = buildRoute(layout, land, obstaclesOf(layout, trees, createClutter().spots));
  }
  return cachedRoute;
}
