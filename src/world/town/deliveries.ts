import { type AABB, type CollisionWorld, type Contact, type Mover, box } from '../collision';

/**
 * Delivery drones: big, heavy quadcopters (about 1 m across, a parcel
 * hanging under each) flying slow loops through the streets and round the
 * houses. They never change direction quickly: every bend has a speed limit
 * so the turn takes time, they speed up and brake gently, and they stop now
 * and then to lower a parcel. Solid like a wall that moves (a hit counts
 * their speed too), and they don't swerve for anybody.
 *
 * Their loops are made once by a generator from the bots' waypoint map and
 * kept in deliveries.json; the tests check them against the village.
 *
 * Pure data and maths (no drawing), so it can be tested.
 */
export const DELIVERY = {
  /** Top speed, m/s (about 18 km/h). */
  top: 5,
  /** Sideways acceleration allowed in a bend, m/s². */
  sideAcc: 1.2,
  /** Fastest the heading may change, rad/s (about 30°/s). */
  turnRate: 0.5,
  /** Fastest climb or descent, m/s. */
  climb: 1.2,
  /** Speeding up and braking, m/s². */
  accel: 0.8,
  brake: 1,
  /** Looking ahead for another delivery drone in the way, beyond the distance it needs to stop, m; and how often, s. */
  lookAhead: 5,
  look: 0.1,
  /** How close it waits behind one, m. */
  keep: 2.5,
  /** Braking hard (only when one turns up in the way), m/s². */
  hardBrake: 3.5,
  /** A stop: how long it hovers, s, and how far it sinks to lower the parcel, m. */
  wait: 3,
  drop: 0.6,
  /** Leaning forward with speed (rad per m/s), and how quickly the tilt follows, s. */
  lean: 0.035,
  tiltEase: 0.6,
};

/** The solid parts in the drone's own frame (front −z... any way: they are square): its middle is at y = 0. */
export const DELIVERY_SIZE = {
  /** Half the width of the frame and its props, m. */
  half: 0.65,
  /** Frame and props, top and bottom. */
  top: 0.14,
  bottom: -0.12,
  /** The parcel and its hanger. */
  parcelHalf: 0.24,
  parcelBottom: -0.64,
};

/** The room a loop keeps from walls, leaves and wires, and from the other loops. */
export const DELIVERY_ROOM = {
  /** A sphere round the frame. */
  body: 1.1,
  /** A sphere round the parcel, its middle this far below the frame. */
  parcel: 0.5,
  parcelAt: -0.42,
  /** From leaves and wires (on top of the spheres: a margin). */
  leaves: 0.6,
  /** Two loops closer than this sideways ... */
  apart: 2.6,
  /** ... must be this far apart in height. */
  above: 1.4,
};

/** One loop, as made by the generator: points about 1 m apart (back to the first), and where it stops. */
export interface DeliveryRouteData {
  points: [number, number, number][];
  /** Indices into points. */
  stops: number[];
}

const scratch: Contact[] = [];

/** Is a delivery drone with its middle at p clear of walls, leaves and wires? Why not, or null. */
export function deliveryClear(world: CollisionWorld, p: { x: number; y: number; z: number }): string | null {
  const R = DELIVERY_ROOM;
  if (world.sphereContacts(p, R.body, scratch, false) > 0) return 'frame touches something';
  const q = { x: p.x, y: p.y + R.parcelAt, z: p.z };
  if (world.sphereContacts(q, R.parcel, scratch, false) > 0) return 'parcel touches something';
  if (world.foliageNear(p, Math.min(1, R.leaves + 0.4)) || world.foliageNear(q, R.leaves)) return 'leaves or a wire';
  return null;
}

/** b − a as an angle in (−π, π]. */
export function angleDiff(b: number, a: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Catmull-Rom between b and c, t from 0 to 1. */
function curve(a: number, b: number, c: number, d: number, t: number): number {
  const t2 = t * t;
  return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t2 * t);
}

/** A loop ready to fly: points, headings, and the speed limit at each point. */
export class DeliveryRoute {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  /** Heading along the loop (yaw 0 faces −z, like the player's quad). */
  readonly yaw: Float64Array;
  /** Fastest it may go here (bends, climbs, braking before them), m/s. */
  readonly limit: Float64Array;
  /** Distance along the loop at each point, and the whole length, m. */
  readonly at: Float64Array;
  readonly length: number;
  readonly n: number;
  readonly stops: number[];

  constructor(data: DeliveryRouteData) {
    const pts = data.points;
    const n = (this.n = pts.length);
    this.x = Float64Array.from(pts, (p) => p[0]);
    this.y = Float64Array.from(pts, (p) => p[1]);
    this.z = Float64Array.from(pts, (p) => p[2]);
    this.at = new Float64Array(n);
    for (let i = 1; i < n; i++) this.at[i] = this.at[i - 1] + this.gap(i - 1);
    this.length = this.at[n - 1] + this.gap(n - 1);
    this.stops = [...data.stops].sort((a, b) => a - b);
    this.yaw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      this.yaw[i] = Math.atan2(-(this.x[b] - this.x[a]), -(this.z[b] - this.z[a]));
    }
    const D = DELIVERY;
    this.limit = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      // how sharply it bends here: the sharpest over a couple of metres each way
      let k = 0;
      for (let o = -2; o <= 2; o++) {
        const a = (i + o + n) % n;
        const b = (a + 1) % n;
        k = Math.max(k, Math.abs(angleDiff(this.yaw[b], this.yaw[a])) / Math.max(this.gap(a), 0.2));
      }
      // and how steeply it climbs
      const a = (i - 2 + n) % n;
      const b = (i + 2) % n;
      const slope = Math.abs(this.y[b] - this.y[a]) / Math.max(Math.hypot(this.x[b] - this.x[a], this.z[b] - this.z[a]), 0.5);
      let v = D.top;
      if (k > 1e-4) v = Math.min(v, Math.sqrt(D.sideAcc / k), D.turnRate / k);
      if (slope > 1e-4) v = Math.min(v, D.climb / slope);
      this.limit[i] = v;
    }
    // brake gently before each bend (twice round, as it is a loop)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const next = this.limit[(i + 1) % n];
        this.limit[i] = Math.min(this.limit[i], Math.sqrt(next * next + 2 * D.brake * this.gap(i)));
      }
    }
  }

  /** Distance from point i to the next one. */
  private gap(i: number): number {
    const j = (i + 1) % this.n;
    return Math.hypot(this.x[j] - this.x[i], this.y[j] - this.y[i], this.z[j] - this.z[i]);
  }

  /** Distance from point a forward to point b along the loop. */
  dist(a: number, b: number): number {
    return this.wrap(this.at[b] - this.at[a]);
  }

  wrap(s: number): number {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  /** The point index just before s. */
  index(s: number): number {
    const t = this.wrap(s);
    let lo = 0;
    let hi = this.n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.at[mid] <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** Where s metres along the loop is, and the heading there. */
  pose(s: number, out: { x: number; y: number; z: number; yaw: number }): void {
    const t = this.wrap(s);
    const i = this.index(t);
    const j = (i + 1) % this.n;
    const span = (j === 0 ? this.length : this.at[j]) - this.at[i];
    const f = span > 1e-9 ? (t - this.at[i]) / span : 0;
    // a smooth curve through the points (Catmull-Rom), so it never jerks at one
    const h = (i - 1 + this.n) % this.n;
    const k = (j + 1) % this.n;
    out.x = curve(this.x[h], this.x[i], this.x[j], this.x[k], f);
    out.y = curve(this.y[h], this.y[i], this.y[j], this.y[k], f);
    out.z = curve(this.z[h], this.z[i], this.z[j], this.z[k], f);
    out.yaw = this.yaw[i] + angleDiff(this.yaw[j], this.yaw[i]) * f;
  }

  limitAt(s: number): number {
    const i = this.index(s);
    return Math.min(this.limit[i], this.limit[(i + 1) % this.n]);
  }
}

/** One delivery drone on its loop. */
export interface DeliveryDrone {
  route: DeliveryRoute;
  /** How far along its loop, m, and its speed along it, m/s. */
  s: number;
  v: number;
  /** Where its middle is, its heading (yaw 0 faces −z), and its tilt: nose down (pitch) and right side down (roll), rad. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Seconds left hovering at a stop (0: flying), and which stop is next. */
  wait: number;
  next: number;
  /** How far along its loop it may go before another delivery drone is in the way, m (Infinity: clear). */
  clear: number;
  /** Its solid boxes, moved with it, for the collision world. */
  mover: Mover;
}

/** The solid boxes in the drone's own frame. */
export function deliveryBoxes(): AABB[] {
  const S = DELIVERY_SIZE;
  return [box(-S.half, S.bottom, -S.half, S.half, S.top, S.half), box(-S.parcelHalf, S.parcelBottom, -S.parcelHalf, S.parcelHalf, S.bottom, S.parcelHalf)];
}

const LOCAL = deliveryBoxes();
const pose = { x: 0, y: 0, z: 0, yaw: 0 };

export class Deliveries {
  readonly drones: DeliveryDrone[];
  private lookClock = 0;

  constructor(routes: DeliveryRouteData[]) {
    this.drones = routes.map((data, i) => {
      const route = new DeliveryRoute(data);
      // spread out along their loops, each starting somewhere different
      const s = route.wrap(route.length * ((i * 0.37) % 1));
      const d: DeliveryDrone = {
        route,
        s,
        v: route.limitAt(s) * 0.6,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        wait: 0,
        next: 0,
        clear: Infinity,
        mover: {
          boxes: LOCAL.map((b) => {
            const w = box(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
            w.turn = { x: 0, z: 0, cos: 1, sin: 0 };
            return w;
          }),
          x: 0,
          z: 0,
          reach: Math.SQRT2 * DELIVERY_SIZE.half + 0.1,
          vx: 0,
          vy: 0,
          vz: 0,
        },
      };
      d.next = this.stopAfter(d);
      route.pose(s, pose);
      d.yaw = pose.yaw;
      this.place(d, pose.x, pose.y, pose.z);
      return d;
    });
  }

  get movers(): Mover[] {
    return this.drones.map((d) => d.mover);
  }

  /** The first stop ahead of where the drone is (by index into the route's stops), or −1 for none. */
  private stopAfter(d: DeliveryDrone): number {
    const r = d.route;
    if (!r.stops.length) return -1;
    let best = 0;
    let bestD = Infinity;
    r.stops.forEach((i, k) => {
      const ahead = r.wrap(r.at[i] - d.s);
      if (ahead > 0.5 && ahead < bestD) {
        bestD = ahead;
        best = k;
      }
    });
    return best;
  }

  /**
   * For each drone, how far it can fly before another one is in the way.
   * Two whose ways ahead come close (a crossing, or one in front of the
   * other): the one that gets there first goes, the other waits.
   */
  private lookOut(): void {
    const D = DELIVERY;
    const R = DELIVERY_ROOM;
    const list = this.drones;
    const m = list.length;
    // each drone's way ahead: where it is now, then the points of its loop it will reach soon
    const ahead = list.map((d) => {
      const r = d.route;
      const look = (d.v * d.v) / (2 * D.brake) + D.lookAhead + R.apart;
      const pts: { x: number; y: number; z: number; along: number }[] = [{ x: d.x, y: d.y, z: d.z, along: 0 }];
      for (let k = (r.index(d.s) + 1) % r.n, n = 0; n < r.n; k = (k + 1) % r.n, n++) {
        const along = r.wrap(r.at[k] - d.s);
        if (along > look) break;
        pts.push({ x: r.x[k], y: r.y[k], z: r.z[k], along });
      }
      return pts;
    });
    /** How far along a's way it first comes close to anything on b's way (Infinity: never). */
    const first = (a: typeof ahead[0], b: typeof ahead[0]): number => {
      for (const p of a) {
        for (const q of b) {
          if (Math.abs(p.x - q.x) < R.apart && Math.abs(p.z - q.z) < R.apart && Math.hypot(p.x - q.x, p.z - q.z) < R.apart && Math.abs(p.y - q.y) < R.above) return p.along;
        }
      }
      return Infinity;
    };
    for (const d of list) d.clear = Infinity;
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        const a = list[i];
        const b = list[j];
        if (Math.abs(a.x - b.x) > 60 || Math.abs(a.z - b.z) > 60) continue;
        const di = first(ahead[i], ahead[j]);
        if (di === Infinity) continue;
        const dj = first(ahead[j], ahead[i]);
        // who gets there first goes first
        const ti = di / Math.max(a.v, 0.5);
        const tj = dj / Math.max(b.v, 0.5);
        if (ti <= tj) b.clear = Math.min(b.clear, dj);
        else a.clear = Math.min(a.clear, di);
      }
    }
  }

  step(dt: number): void {
    const D = DELIVERY;
    this.lookClock -= dt;
    if (this.lookClock <= 0) {
      this.lookClock = D.look;
      this.lookOut();
    }
    for (const d of this.drones) {
      const r = d.route;
      const px = d.x;
      const py = d.y;
      const pz = d.z;
      let sink = 0;
      if (d.wait > 0) {
        // hovering at a stop: sink to lower the parcel, then climb back
        d.wait = Math.max(0, d.wait - dt);
        sink = D.drop * Math.sin((Math.PI * (D.wait - d.wait)) / D.wait);
        if (d.wait === 0) d.next = (d.next + 1) % r.stops.length;
      } else {
        let target = Math.min(r.limitAt(d.s), r.limitAt(d.s + 1));
        let toStop = Infinity;
        if (d.next >= 0) {
          toStop = r.wrap(r.at[r.stops[d.next]] - d.s);
          // just left it (the only stop on the loop): next time round
          if (toStop < 1e-6) toStop = r.length;
          target = Math.min(target, Math.max(0.25, Math.sqrt(2 * D.brake * toStop)));
        }
        // another delivery drone in the way: wait behind it
        let brake = D.brake * 1.5;
        if (d.clear < Infinity) {
          const room = d.clear - D.keep;
          const most = room > 0 ? Math.sqrt(2 * D.brake * room) : 0;
          if (most < d.v - 0.5) brake = D.hardBrake;
          target = Math.min(target, most);
        }
        const dv = target - d.v;
        d.v = Math.max(0, d.v + Math.max(-brake * dt, Math.min(D.accel * dt, dv)));
        const ds = d.v * dt;
        if (ds >= toStop) {
          d.s = r.at[r.stops[d.next]];
          d.v = 0;
          d.wait = D.wait;
        } else {
          d.s = r.wrap(d.s + ds);
        }
      }
      r.pose(d.s, pose);
      // the body turns towards where it is going, never faster than its turn rate
      const turn = angleDiff(pose.yaw, d.yaw);
      const most = D.turnRate * 1.3 * dt;
      d.yaw += Math.max(-most, Math.min(most, turn));
      this.place(d, pose.x, pose.y - sink, pose.z);
      d.mover.vx = (d.x - px) / dt;
      d.mover.vy = (d.y - py) / dt;
      d.mover.vz = (d.z - pz) / dt;
      // tilt: forward with speed and when speeding up, sideways into a bend
      const i = r.index(d.s);
      const k = angleDiff(r.yaw[(i + 1) % r.n], r.yaw[i]) / Math.max(r.dist(i, (i + 1) % r.n), 0.2);
      const wantPitch = D.lean * d.v;
      const wantRoll = Math.atan((d.v * d.v * k) / 9.81);
      const f = 1 - Math.exp(-dt / D.tiltEase);
      d.pitch += (wantPitch - d.pitch) * f;
      d.roll += (-wantRoll - d.roll) * f;
    }
  }

  /** Put a drone and its boxes at (x, y, z), turned to its heading. */
  private place(d: DeliveryDrone, x: number, y: number, z: number): void {
    d.x = x;
    d.y = y;
    d.z = z;
    d.mover.x = x;
    d.mover.z = z;
    const c = Math.cos(d.yaw);
    const s = Math.sin(d.yaw);
    for (let i = 0; i < LOCAL.length; i++) {
      const b = d.mover.boxes[i];
      b.min.y = LOCAL[i].min.y + y;
      b.max.y = LOCAL[i].max.y + y;
      const t = b.turn!;
      t.x = x;
      t.z = z;
      t.cos = c;
      t.sin = s;
    }
  }
}
