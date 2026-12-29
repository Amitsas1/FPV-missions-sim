import { type AABB, type CollisionWorld, type Contact, type Mover, box, sphereVsBox } from '../collision';

/**
 * Delivery drones: big, heavy quadcopters (about 1 m across, a parcel
 * hanging under each) flying slow loops through the streets and round the
 * houses. They never change direction quickly: every bend has a speed limit
 * so the turn takes time, they speed up and brake gently, and they stop now
 * and then to lower a parcel. Solid like a wall that moves (a hit counts
 * their speed too), and they don't swerve for anybody.
 *
 * In the parcel game you grab their parcels: touching one that still has its
 * parcel only bumps you off. A drone that has lost its parcel flies on until
 * it finds somewhere to land (flat, clear above, away from the traffic), lands
 * and waits; when the round ends they all take off again with new parcels.
 *
 * Their loops are made once by a generator from the bots' waypoint map and
 * kept in deliveries.json; the tests check them against the village.
 *
 * Pure data and maths (no drawing), so it can be tested.
 */
export const DELIVERY = {
  /** Top speed, m/s (about 25 km/h). */
  top: 7,
  /** Sideways acceleration allowed in a bend, m/s². */
  sideAcc: 1.6,
  /** Fastest the heading may change, rad/s (about 37°/s). */
  turnRate: 0.65,
  /** Fastest climb or descent along the loop, m/s. */
  climb: 1.5,
  /** Speeding up and braking, m/s². */
  accel: 1,
  brake: 1.2,
  /** Landing and taking off: straight down or up, m/s. */
  landSpeed: 1.2,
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
  /** Leaning forward at most, rad (when they fly fast). */
  leanMost: 0.45,
};

/** The speed setting: slowest, usual and fastest top speed, km/h. Everything above is for the usual one. */
export const DELIVERY_SPEEDS = { min: 20, usual: 25, max: 60 };

/** The solid parts in the drone's own frame (front −z... any way: they are square): its middle is at y = 0. */
export const DELIVERY_SIZE = {
  /** Half the width of the frame and its props, m. */
  half: 0.65,
  /** Frame and props, top and bottom. */
  top: 0.14,
  bottom: -0.12,
  /** The parcel and its hanger. */
  parcelHalf: 0.16,
  parcelBottom: -0.5,
  /** The bottom of its landing legs. */
  feet: -0.24,
};

/** Where a drone may land after losing its parcel. */
export const LANDING = {
  /** This far from the traffic's lanes, and from the start, m. */
  traffic: 3.2,
  spawn: 6,
  /** Room round the frame on the way down (a sphere), m. */
  room: 0.95,
  /** Flat: the ground half a metre round it within this much of the middle, m. */
  flat: 0.15,
  /** This far from another landed drone, m. */
  apart: 2.5,
};

/** What a delivery drone is doing. */
export type DeliveryState = 'fly' | 'seek' | 'down' | 'landed' | 'up' | 'gone';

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
  /** An open path (from its first point to its last), not a loop. */
  open?: boolean;
}

/**
 * A way into the village for the chase game: from high over the edge of the
 * village (`from`) straight down a gentle slope to point `join` of loop
 * `loop`, then on round that loop.
 */
export interface DeliveryEntryData {
  loop: number;
  join: number;
  from: [number, number, number];
}

/** How long an entry path goes on round its loop after joining it, m (more than a search can use at top speed). */
export const ENTRY_LENGTH = 1500;

/** The open path of an entry: the straight glide in (points 1 m apart), then round its loop until ENTRY_LENGTH. */
export function entryPath(loops: DeliveryRouteData[], e: DeliveryEntryData): DeliveryRouteData {
  const loop = loops[e.loop].points;
  const P = loop[e.join];
  const [fx, fy, fz] = e.from;
  const L = Math.hypot(P[0] - fx, P[1] - fy, P[2] - fz);
  const n = Math.max(1, Math.round(L));
  const points: [number, number, number][] = [];
  for (let k = 0; k < n; k++) {
    const t = k / n;
    points.push([fx + (P[0] - fx) * t, fy + (P[1] - fy) * t, fz + (P[2] - fz) * t]);
  }
  let along = 0;
  for (let k = 0; along < ENTRY_LENGTH; k++) {
    const a = loop[(e.join + k) % loop.length];
    const b = loop[(e.join + k + 1) % loop.length];
    points.push(a);
    along += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return { points, stops: [], open: true };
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
  /** An open path, not a loop: it ends at its last point. */
  readonly open: boolean;

  constructor(data: DeliveryRouteData) {
    const pts = data.points;
    this.open = data.open === true;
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
      const a = this.near(i, -1);
      const b = this.near(i, 1);
      this.yaw[i] = Math.atan2(-(this.x[b] - this.x[a]), -(this.z[b] - this.z[a]));
    }
    const D = DELIVERY;
    this.limit = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      // how sharply it bends here: the sharpest over a couple of metres each way
      let k = 0;
      for (let o = -2; o <= 2; o++) {
        const a = this.near(i, o);
        const b = this.near(a, 1);
        if (a !== b) k = Math.max(k, Math.abs(angleDiff(this.yaw[b], this.yaw[a])) / Math.max(this.gap(a), 0.2));
      }
      // and how steeply it climbs
      const a = this.near(i, -2);
      const b = this.near(i, 2);
      const slope = Math.abs(this.y[b] - this.y[a]) / Math.max(Math.hypot(this.x[b] - this.x[a], this.z[b] - this.z[a]), 0.5);
      let v = D.top;
      if (k > 1e-4) v = Math.min(v, Math.sqrt(D.sideAcc / k), D.turnRate / k);
      if (slope > 1e-4) v = Math.min(v, D.climb / slope);
      this.limit[i] = v;
    }
    // brake gently before each bend (twice round, as it is a loop)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = this.open ? n - 2 : n - 1; i >= 0; i--) {
        const next = this.limit[(i + 1) % n];
        this.limit[i] = Math.min(this.limit[i], Math.sqrt(next * next + 2 * D.brake * this.gap(i)));
      }
    }
  }

  /** The point o on from i: round the loop, or stopping at the ends of an open path. */
  near(i: number, o: number): number {
    const j = i + o;
    return this.open ? Math.max(0, Math.min(this.n - 1, j)) : ((j % this.n) + this.n) % this.n;
  }

  /** Distance from point i to the next one (none after the end of an open path). */
  private gap(i: number): number {
    if (this.open && i >= this.n - 1) return 0;
    const j = (i + 1) % this.n;
    return Math.hypot(this.x[j] - this.x[i], this.y[j] - this.y[i], this.z[j] - this.z[i]);
  }

  /** Distance from point a forward to point b along the loop. */
  dist(a: number, b: number): number {
    return this.wrap(this.at[b] - this.at[a]);
  }

  /** s as a distance along: round the loop, or held to the ends of an open path. */
  wrap(s: number): number {
    const L = this.length;
    if (this.open) return Math.max(0, Math.min(L, s));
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
    const j = this.near(i, 1);
    const span = (j === 0 ? this.length : this.at[j]) - this.at[i];
    const f = span > 1e-9 ? Math.min(1, (t - this.at[i]) / span) : 0;
    // a smooth curve through the points (Catmull-Rom), so it never jerks at one
    const h = this.near(i, -1);
    const k = this.near(j, 1);
    out.x = curve(this.x[h], this.x[i], this.x[j], this.x[k], f);
    out.y = curve(this.y[h], this.y[i], this.y[j], this.y[k], f);
    out.z = curve(this.z[h], this.z[i], this.z[j], this.z[k], f);
    out.yaw = this.yaw[i] + angleDiff(this.yaw[j], this.yaw[i]) * f;
  }

  limitAt(s: number): number {
    const i = this.index(s);
    return Math.min(this.limit[i], this.limit[this.near(i, 1)]);
  }
}

/** One delivery drone on its loop. */
export interface DeliveryDrone {
  route: DeliveryRoute;
  /** Its own loop (the chase game sends it along an entry path instead). */
  readonly home: DeliveryRoute;
  /** The chase game: seconds left looking for its address before it lands to deliver (Infinity: not looking). */
  search: number;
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
  /** Has it still got its parcel? */
  parcel: boolean;
  state: DeliveryState;
  /** Seeking: where along its loop it will stop to land (NaN: no spot yet); landing: how high its middle ends up. */
  landS: number;
  landY: number;
  /** Its solid boxes, moved with it, for the collision world. */
  mover: Mover;
}

/** The chase game: how long a drone searches for its address before landing there, s. */
export const SEARCH = { min: 20, max: 40 };

/** The solid boxes in the drone's own frame. */
export function deliveryBoxes(): AABB[] {
  const S = DELIVERY_SIZE;
  return [box(-S.half, S.bottom, -S.half, S.half, S.top, S.half), box(-S.parcelHalf, S.parcelBottom, -S.parcelHalf, S.parcelHalf, S.bottom, S.parcelHalf)];
}

const LOCAL = deliveryBoxes();
const pose = { x: 0, y: 0, z: 0, yaw: 0 };
/** Where a parcel box goes when there is no parcel: far out of the way. */
const NOWHERE = -1e4;

/** What the drones need to know to land: the village, and where the traffic drives. */
export interface LandingGround {
  world: CollisionWorld;
  /** Points along the traffic's lanes (about a metre apart). */
  lanes: { x: number; z: number }[];
  spawn: { x: number; z: number };
}

export class Deliveries {
  readonly drones: DeliveryDrone[];
  private lookClock = 0;
  /** The parcel game or the chase is on: drones with a parcel are soft to touch. */
  private game = false;
  /** The chase is on: the drones come in one by one along entry paths. */
  private chase = false;
  /** The ways into the village for the chase, and which loop each joins. */
  private readonly entryRoutes: DeliveryRoute[];
  readonly entryLoops: number[];
  private ground: LandingGround | null = null;
  private readonly lanes = new Map<number, { x: number; z: number }[]>();
  private readonly starts: number[];
  /**
   * How much faster than usual they fly (1 = about 25 km/h). Their bends
   * are the same, so turning gets quicker too: speeds and turn rates grow
   * with it, speeding up and braking with its square.
   */
  private speed = 1;

  constructor(routes: DeliveryRouteData[], entries: DeliveryEntryData[] = []) {
    this.entryRoutes = entries.map((e) => new DeliveryRoute(entryPath(routes, e)));
    this.entryLoops = entries.map((e) => e.loop);
    this.starts = [];
    this.drones = routes.map((data, i) => {
      const route = new DeliveryRoute(data);
      // spread out along their loops, each starting somewhere different
      const s = route.wrap(route.length * ((i * 0.37) % 1));
      this.starts.push(s);
      const d: DeliveryDrone = {
        route,
        home: route,
        search: Infinity,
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
        parcel: true,
        state: 'fly',
        landS: Number.NaN,
        landY: 0,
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

  /** Tell the drones about the village, so they can find somewhere to land. */
  setGround(ground: LandingGround): void {
    this.ground = ground;
    this.lanes.clear();
    for (const p of ground.lanes) {
      const k = laneKey(p.x, p.z);
      let list = this.lanes.get(k);
      if (!list) this.lanes.set(k, (list = []));
      list.push(p);
    }
  }

  /** A new round of the parcel game: every drone back to its start with a parcel, soft to touch. */
  startRound(): void {
    this.game = true;
    this.chase = false;
    this.home();
  }

  /** Every drone back on its own loop at its start, with a parcel. */
  private home(): void {
    this.drones.forEach((d, i) => {
      d.route = d.home;
      d.search = Infinity;
      d.s = this.starts[i];
      d.v = d.route.limitAt(d.s) * 0.6 * this.speed;
      d.wait = 0;
      d.parcel = true;
      d.state = 'fly';
      d.landS = Number.NaN;
      d.next = this.stopAfter(d);
      d.route.pose(d.s, pose);
      d.yaw = pose.yaw;
      d.pitch = d.roll = 0;
      this.place(d, pose.x, pose.y, pose.z);
      d.mover.vx = d.mover.vy = d.mover.vz = 0;
    });
    this.lookClock = 0;
  }

  /**
   * The chase game: the streets are cleared (every drone gone) and they
   * come in one at a time with launch().
   */
  startChase(): void {
    this.game = true;
    this.chase = true;
    for (const d of this.drones) this.vanish(d);
    this.lookClock = 0;
  }

  /** Is the chase on? */
  get chasing(): boolean {
    return this.chase;
  }

  /**
   * The chase: drone i comes in along entry path `entry` (from high over the
   * edge of the village, down into a street and round a loop), looks for
   * its address for `search` seconds, then lands there to deliver.
   */
  launch(i: number, entry: number, search: number): void {
    const d = this.drones[i];
    const r = this.entryRoutes[entry];
    d.route = r;
    d.s = 0;
    d.v = Math.min(r.limitAt(0), DELIVERY.top * 0.8) * this.speed;
    d.wait = 0;
    d.next = -1;
    d.parcel = true;
    d.state = 'fly';
    d.landS = Number.NaN;
    d.search = search;
    d.clear = Infinity;
    r.pose(0, pose);
    d.yaw = pose.yaw;
    d.pitch = d.roll = 0;
    this.place(d, pose.x, pose.y, pose.z);
    d.mover.vx = d.mover.vy = d.mover.vz = 0;
  }

  /** How many ways into the village there are for the chase. */
  get entries(): number {
    return this.entryRoutes.length;
  }

  /** Drone i is gone (delivered, or not here yet): not drawn, not solid. */
  remove(i: number): void {
    this.vanish(this.drones[i]);
  }

  private vanish(d: DeliveryDrone): void {
    d.state = 'gone';
    d.v = 0;
    d.search = Infinity;
    d.clear = Infinity;
    this.place(d, d.x, d.y, d.z);
    d.mover.vx = d.mover.vy = d.mover.vz = 0;
  }

  /** The round is over: the game's softness ends, and every drone gets a parcel and takes off again (after the chase: back on its loop). */
  endRound(): void {
    this.game = false;
    if (this.chase) {
      this.chase = false;
      this.home();
      return;
    }
    for (const d of this.drones) {
      if (d.state === 'seek') d.state = 'fly';
      else if (d.state === 'down' || d.state === 'landed') d.state = 'up';
      d.parcel = true;
      d.landS = Number.NaN;
      if (d.state === 'fly') d.next = this.stopAfter(d);
    }
  }

  /** Is the parcel game on? */
  get playing(): boolean {
    return this.game;
  }

  /** Take drone i's parcel: it goes off to find somewhere to land. Returns false if it had none. */
  grab(i: number): boolean {
    const d = this.drones[i];
    if (!d.parcel) return false;
    d.parcel = false;
    if (d.state === 'fly') {
      d.state = 'seek';
      d.wait = 0;
      d.landS = Number.NaN;
    }
    this.place(d, d.x, d.y, d.z);
    return true;
  }

  /** Is a sphere at p of radius r touching drone i (its frame, or its parcel if it has one), within `margin`? */
  touching(i: number, p: { x: number; y: number; z: number }, r: number, margin = 0): boolean {
    const m = this.drones[i].mover;
    if (Math.abs(p.x - m.x) > m.reach + r + margin || Math.abs(p.z - m.z) > m.reach + r + margin) return false;
    for (const b of m.boxes) if (sphereVsBox(p, r + margin, b, touch)) return true;
    return false;
  }

  /** Is there traffic within `d` m of (x, z)? */
  private nearLane(x: number, z: number, d: number): boolean {
    const c = Math.ceil(d / LANE_CELL);
    const cx = Math.floor(x / LANE_CELL);
    const cz = Math.floor(z / LANE_CELL);
    for (let i = -c; i <= c; i++) {
      for (let j = -c; j <= c; j++) {
        const list = this.lanes.get((cx + i + 4096) * 8192 + (cz + j + 4096));
        if (list) for (const p of list) if (Math.hypot(p.x - x, p.z - z) < d) return true;
      }
    }
    return false;
  }

  /**
   * Could a drone land straight below (x, y, z)? The height its middle
   * would end up at, or null: it must be away from the traffic, the start
   * and the other landed drones, on flat ground, with room all the way down.
   */
  landingAt(x: number, y: number, z: number, self?: DeliveryDrone): number | null {
    const g = this.ground;
    if (!g) return null;
    const L = LANDING;
    if (Math.hypot(x - g.spawn.x, z - g.spawn.z) < L.spawn) return null;
    if (this.nearLane(x, z, L.traffic)) return null;
    for (const o of this.drones) {
      if (o === self) continue;
      // only those landing or landed (with or without a parcel)
      const landing = o.state === 'down' || o.state === 'landed' || (o.state === 'seek' && !Number.isNaN(o.landS));
      if (!landing) continue;
      const ox = o.state === 'seek' && !Number.isNaN(o.landS) ? landPose(o) : o;
      if (Math.hypot(ox.x - x, ox.z - z) < L.apart) return null;
    }
    const w = g.world;
    // (nor down a cellar's steps)
    if (w.ground?.pitAt?.(x, z, 0.8)) return null;
    const r = 0.3;
    const floor = w.floorBelow({ x, y, z }, r);
    for (const [ox, oz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
      if (Math.abs(w.floorBelow({ x: x + ox, y, z: z + oz }, r) - floor) > L.flat) return null;
    }
    const landY = floor - r - DELIVERY_SIZE.feet;
    // the lowest the sphere goes: just clear of the ground its feet stand on
    const bottom = landY + DELIVERY_SIZE.feet + L.room + 0.05;
    if (bottom > y) return null;
    const q = { x, y, z };
    for (q.y = y; q.y >= bottom; q.y -= 0.3) if (w.sphereContacts(q, L.room, scratch, false) > 0 || w.foliageNear(q, 0.3)) return null;
    q.y = bottom;
    if (w.sphereContacts(q, L.room, scratch, false) > 0 || w.foliageNear(q, 0.3)) return null;
    return landY;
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
      if (d.state === 'gone') return [];
      if (d.state !== 'fly' && d.state !== 'seek') return [{ x: d.x, y: d.y, z: d.z, along: 0 }];
      const look = (d.v * d.v) / (2 * D.brake * this.speed * this.speed) + D.lookAhead + R.apart;
      const pts: { x: number; y: number; z: number; along: number }[] = [{ x: d.x, y: d.y, z: d.z, along: 0 }];
      for (let k = (r.index(d.s) + 1) % r.n, n = 0; n < r.n && !(r.open && k === 0); k = (k + 1) % r.n, n++) {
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
        if (a.state === 'gone' || b.state === 'gone') continue;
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

  /** Top speed in km/h (DELIVERY_SPEEDS.min to max). */
  setSpeed(kmh: number): void {
    const S = DELIVERY_SPEEDS;
    this.speed = Math.max(S.min, Math.min(S.max, kmh)) / S.usual;
  }

  get topSpeed(): number {
    return DELIVERY.top * this.speed;
  }

  step(dt: number): void {
    const D = DELIVERY;
    this.lookClock -= dt;
    const looking = this.lookClock <= 0;
    if (looking) {
      this.lookClock = D.look;
      this.lookOut();
    }
    for (const d of this.drones) {
      if (d.state === 'gone') continue;
      // the chase: searching for its address; time up, it lands at the next good spot
      if (d.search < Infinity && d.parcel && (d.state === 'fly' || d.state === 'seek')) {
        d.search -= dt;
        if (d.search <= 0 && d.state === 'fly') {
          d.state = 'seek';
          d.landS = Number.NaN;
        }
      }
      const px = d.x;
      const py = d.y;
      const pz = d.z;
      if (d.state === 'fly' || d.state === 'seek') this.fly(d, dt, looking);
      else this.upDown(d, dt);
      d.mover.vx = (d.x - px) / dt;
      d.mover.vy = (d.y - py) / dt;
      d.mover.vz = (d.z - pz) / dt;
      d.mover.gentle = this.game && d.parcel;
    }
  }

  /** Along its loop: delivering (fly), or looking for somewhere to land (seek). */
  private fly(d: DeliveryDrone, dt: number, looking: boolean): void {
    const D = DELIVERY;
    const r = d.route;
    const f = this.speed;
    const brakeAt = D.brake * f * f;
    let sink = 0;
    if (d.wait > 0) {
      // hovering at a stop: sink to lower the parcel, then climb back
      d.wait = Math.max(0, d.wait - dt);
      sink = D.drop * Math.sin((Math.PI * (D.wait - d.wait)) / D.wait);
      if (d.wait === 0) d.next = (d.next + 1) % r.stops.length;
    } else {
      let target = Math.min(r.limitAt(d.s), r.limitAt(d.s + 1)) * f;
      // where it must stop next: a delivery, or the place it is going to land
      let toStop = Infinity;
      if (d.state === 'seek') {
        if (Number.isNaN(d.landS) && looking) {
          // can it land where it would stop if it started braking now?
          const at = r.wrap(d.s + (d.v * d.v) / (2 * brakeAt) + 0.5);
          r.pose(at, pose);
          const y = this.landingAt(pose.x, pose.y, pose.z, d);
          if (y !== null) {
            d.landS = at;
            d.landY = y;
          }
        }
        if (!Number.isNaN(d.landS)) toStop = r.wrap(d.landS - d.s);
      } else if (d.next >= 0) {
        toStop = r.wrap(r.at[r.stops[d.next]] - d.s);
        // just left it (the only stop on the loop): next time round
        if (toStop < 1e-6) toStop = r.length;
      }
      if (toStop < Infinity) target = Math.min(target, Math.max(0.25, Math.sqrt(2 * brakeAt * toStop)));
      // the end of an open path: it stops there
      if (r.open) target = Math.min(target, Math.sqrt(2 * brakeAt * (r.length - d.s)));
      // another delivery drone in the way: wait behind it
      let brake = brakeAt * 1.5;
      if (d.clear < Infinity) {
        const room = d.clear - D.keep;
        const most = room > 0 ? Math.sqrt(2 * brakeAt * room) : 0;
        if (most < d.v - 0.5) brake = D.hardBrake * f * f;
        target = Math.min(target, most);
      }
      const dv = target - d.v;
      d.v = Math.max(0, d.v + Math.max(-brake * dt, Math.min(D.accel * f * f * dt, dv)));
      const ds = d.v * dt;
      if (ds >= toStop && d.state === 'seek') {
        // there: down it goes
        d.s = d.landS;
        d.v = 0;
        d.state = 'down';
      } else if (ds >= toStop) {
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
    const most = D.turnRate * f * 1.3 * dt;
    d.yaw += Math.max(-most, Math.min(most, turn));
    this.place(d, pose.x, pose.y - sink, pose.z);
    // tilt: forward with speed and when speeding up, sideways into a bend
    const i = r.index(d.s);
    const k = angleDiff(r.yaw[(i + 1) % r.n], r.yaw[i]) / Math.max(r.dist(i, (i + 1) % r.n), 0.2);
    this.tilt(d, Math.min(D.leanMost, D.lean * d.v), Math.atan((d.v * d.v * k) / 9.81), dt);
  }

  /** Straight down to land, sitting landed, or straight back up to its loop. */
  private upDown(d: DeliveryDrone, dt: number): void {
    const D = DELIVERY;
    d.v = 0;
    let y = d.y;
    if (d.state === 'down') {
      // slowing as it nears the ground
      const left = y - d.landY;
      y -= Math.min(left, Math.min(D.landSpeed, 0.25 + left * 0.8) * dt);
      if (y - d.landY < 1e-4) {
        y = d.landY;
        d.state = 'landed';
      }
    } else if (d.state === 'up') {
      d.route.pose(d.s, pose);
      const left = pose.y - y;
      y += Math.min(left, Math.min(D.landSpeed, 0.25 + left * 0.8) * dt);
      if (pose.y - y < 1e-4) {
        y = pose.y;
        d.state = 'fly';
        d.next = this.stopAfter(d);
      }
    }
    this.place(d, d.x, y, d.z);
    this.tilt(d, 0, 0, dt);
  }

  private tilt(d: DeliveryDrone, pitch: number, roll: number, dt: number): void {
    const f = 1 - Math.exp(-dt / DELIVERY.tiltEase);
    d.pitch += (pitch - d.pitch) * f;
    d.roll += (-roll - d.roll) * f;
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
      // no parcel: its box goes far out of the way
      const lift = d.state === 'gone' || (i === 1 && !d.parcel) ? NOWHERE : y;
      b.min.y = LOCAL[i].min.y + lift;
      b.max.y = LOCAL[i].max.y + lift;
      const t = b.turn!;
      t.x = x;
      t.z = z;
      t.cos = c;
      t.sin = s;
    }
  }
}

/** Grid cells for the traffic's lanes, m. */
const LANE_CELL = 4;
const laneKey = (x: number, z: number): number => (Math.floor(x / LANE_CELL) + 4096) * 8192 + (Math.floor(z / LANE_CELL) + 4096);
const touch: Contact = { nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0, depth: 0 };

/** Where a seeking drone will land (along its loop). */
function landPose(d: DeliveryDrone): { x: number; z: number } {
  d.route.pose(d.landS, pose2);
  return pose2;
}
const pose2 = { x: 0, y: 0, z: 0, yaw: 0 };

/** The landing info for the village: its collision world, the traffic's lanes and the start. */
export function deliveryGround(world: CollisionWorld, lanes: { n: number; x: ArrayLike<number>; z: ArrayLike<number> }, spawn: { x: number; z: number }): LandingGround {
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i < lanes.n; i++) pts.push({ x: lanes.x[i], z: lanes.z[i] });
  return { world, lanes: pts, spawn: { x: spawn.x, z: spawn.z } };
}
