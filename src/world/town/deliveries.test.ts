import { describe, expect, it } from 'vitest';
import { cloneConfig } from '../../flight/config';
import { Drone } from '../../game/drone';
import { CollisionWorld } from '../collision';
import { DELIVERY, DELIVERY_ROOM, DELIVERY_SPEEDS, DELIVERY_SIZE, Deliveries, type DeliveryRouteData, DeliveryRoute, LANDING, angleDiff, deliveryClear, deliveryGround } from './deliveries';
import { createVillage } from './layout';
import { villageRoute } from './traffic';
import ROUTES from './deliveries.json';
import { townWorld } from './townWorld';

const routes = ROUTES as DeliveryRouteData[];
const { world, land } = townWorld();
/** The tallest vehicle in the traffic (the van), and room to spare above it, m. */
const TRAFFIC_TOP = 2.0 + 0.3;

describe('delivery drone loops', () => {
  it('are six closed loops of points about a metre apart, each with somewhere to stop', () => {
    expect(routes.length).toBe(6);
    for (const r of routes) {
      const n = r.points.length;
      expect(n).toBeGreaterThan(150);
      for (let i = 0; i < n; i++) {
        const a = r.points[i];
        const b = r.points[(i + 1) % n];
        expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeLessThan(1.3);
      }
      expect(r.stops.length).toBeGreaterThanOrEqual(1);
      for (const s of r.stops) expect(s).toBeLessThan(n);
    }
  });

  it('keep clear of walls, roofs, trunks, leaves and wires all the way round, and where they sink at a stop', () => {
    const bad: string[] = [];
    routes.forEach((r, k) => {
      const n = r.points.length;
      for (let i = 0; i < n; i++) {
        const [ax, ay, az] = r.points[i];
        const [bx, by, bz] = r.points[(i + 1) % n];
        for (const f of [0, 0.5]) {
          const p = { x: ax + (bx - ax) * f, y: ay + (by - ay) * f, z: az + (bz - az) * f };
          const why = deliveryClear(world, p);
          if (why) bad.push(`loop ${k} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}: ${why}`);
        }
      }
      for (const s of r.stops) {
        const [x, y, z] = r.points[s];
        const why = deliveryClear(world, { x, y: y - DELIVERY.drop, z });
        if (why) bad.push(`loop ${k} stop ${s}: ${why}`);
      }
    });
    expect(bad).toEqual([]);
  });

  it('fly over the traffic: the parcel stays above the tallest van, even lowered at a stop', () => {
    let lowest = Infinity;
    for (const r of routes) {
      for (const [x, y, z] of r.points) lowest = Math.min(lowest, y + DELIVERY_SIZE.parcelBottom - land.surface(x, z));
      for (const s of r.stops) {
        const [x, y, z] = r.points[s];
        lowest = Math.min(lowest, y - DELIVERY.drop + DELIVERY_SIZE.parcelBottom - land.surface(x, z));
      }
    }
    expect(lowest).toBeGreaterThan(TRAFFIC_TOP);
  });

  it('stay low, in the streets and round the houses, and three come past the square', () => {
    let near = 0;
    for (const r of routes) {
      for (const [x, y, z] of r.points) {
        expect(Math.hypot(x, z)).toBeLessThan(160);
        expect(y - land.surface(x, z)).toBeLessThan(10);
      }
      if (r.points.some(([x, , z]) => Math.hypot(x, z) < 45)) near++;
    }
    expect(near).toBeGreaterThanOrEqual(3);
  });

  it('never fly head-on along the same street as another loop', () => {
    const R = DELIVERY_ROOM;
    const head = (r: DeliveryRouteData, i: number): number => {
      const a = r.points[i];
      const b = r.points[(i + 1) % r.points.length];
      return Math.atan2(b[0] - a[0], b[2] - a[2]);
    };
    for (let a = 0; a < routes.length; a++) {
      for (let b = a + 1; b < routes.length; b++) {
        const A = routes[a];
        const B = routes[b];
        A.points.forEach((p, i) => {
          B.points.forEach((q, j) => {
            if (Math.hypot(p[0] - q[0], p[2] - q[2]) > R.apart || Math.abs(p[1] - q[1]) > R.above + DELIVERY.drop) return;
            expect(Math.cos(head(A, i) - head(B, j))).toBeGreaterThanOrEqual(-0.5);
          });
        });
      }
    }
  });

  it('have a speed limit for every bend that keeps the turn slow', () => {
    for (const data of routes) {
      const r = new DeliveryRoute(data);
      for (let i = 0; i < r.n; i++) {
        expect(r.limit[i]).toBeLessThanOrEqual(DELIVERY.top + 1e-9);
        const j = (i + 1) % r.n;
        const k = Math.abs(angleDiff(r.yaw[j], r.yaw[i])) / r.dist(i, j);
        // heading change per second at the limit, and sideways pull
        expect(Math.min(r.limit[i], r.limit[j]) * k).toBeLessThan(DELIVERY.turnRate * 1.6);
      }
    }
  });
});

/** Fly the six for a while at a top speed (km/h) and measure them. */
function flyAll(kmh: number, seconds: number) {
    const d = new Deliveries(routes);
    d.setSpeed(kmh);
    const dt = 0.01;
    const laps = d.drones.map(() => 0);
    const stops = d.drones.map(() => 0);
    const last = d.drones.map((q) => q.s);
    const yaw = d.drones.map((q) => q.yaw);
    let maxSpeed = 0;
    let maxTurn = 0;
    let maxAcc = 0;
    let closest = Infinity;
    const vOld = d.drones.map(() => ({ x: 0, y: 0, z: 0 }));
    const ticks = d.drones.map(() => 0);
    for (let t = 0; t < seconds; t += dt) {
      d.step(dt);
      d.drones.forEach((q, i) => {
        const m = q.mover;
        const sp = Math.hypot(m.vx, m.vz);
        maxSpeed = Math.max(maxSpeed, sp);
        maxTurn = Math.max(maxTurn, Math.abs(angleDiff(q.yaw, yaw[i])) / dt);
        yaw[i] = q.yaw;
        // speeding up, braking and turning, measured over a fifth of a second
        if (++ticks[i] % 20 === 0) {
          if (t > 1) maxAcc = Math.max(maxAcc, Math.hypot(m.vx - vOld[i].x, m.vz - vOld[i].z) / 0.2);
          vOld[i] = { x: m.vx, y: m.vy, z: m.vz };
        }
        if (q.s < last[i] - q.route.length / 2) laps[i]++;
        last[i] = q.s;
        if (q.wait > 0 && q.wait > DELIVERY.wait - dt * 1.5) stops[i]++;
      });
      // the bodies (frame and parcel) never overlap
      for (let i = 0; i < d.drones.length; i++) {
        for (let j = i + 1; j < d.drones.length; j++) {
          const a = d.drones[i];
          const b = d.drones[j];
          if (Math.abs(a.y - b.y) > 0.8) continue;
          closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
        }
      }
    }
    return { d, maxSpeed, maxTurn, maxAcc, closest, laps, stops };
}

describe('delivery drones flying', () => {
  it('go round and round for ten minutes: slow, turning gently, stopping to deliver, never bumping into each other', () => {
    const { maxSpeed, maxTurn, maxAcc, closest, laps, stops } = flyAll(DELIVERY_SPEEDS.usual, 600);
    expect(maxSpeed).toBeLessThanOrEqual(DELIVERY.top + 0.05);
    expect(maxTurn).toBeLessThanOrEqual(DELIVERY.turnRate * 1.31);
    // never a jerk sideways or a sudden stop (bar braking hard for another in the way)
    expect(maxAcc).toBeLessThan(DELIVERY.hardBrake + 1);
    expect(closest).toBeGreaterThan(2 * DELIVERY_SIZE.half * Math.SQRT2);
    for (const n of laps) expect(n).toBeGreaterThanOrEqual(1);
    for (const n of stops) expect(n).toBeGreaterThanOrEqual(2);
  });

  it('set to 60 km/h: faster, turning quicker in step, still stopping and never bumping into each other', () => {
    const f = DELIVERY_SPEEDS.max / DELIVERY_SPEEDS.usual;
    const { d, maxSpeed, maxTurn, maxAcc, closest, laps, stops } = flyAll(DELIVERY_SPEEDS.max, 300);
    expect(d.topSpeed * 3.6).toBeCloseTo(60.5, 0);
    expect(maxSpeed).toBeLessThanOrEqual(DELIVERY.top * f * 1.01);
    expect(maxSpeed).toBeGreaterThan(DELIVERY.top * 1.8);
    expect(maxTurn).toBeLessThanOrEqual(DELIVERY.turnRate * f * 1.31);
    expect(maxAcc).toBeLessThan((DELIVERY.hardBrake + 1) * f * f);
    expect(closest).toBeGreaterThan(2 * DELIVERY_SIZE.half * Math.SQRT2);
    for (const n of laps) expect(n).toBeGreaterThanOrEqual(1);
    for (const n of stops) expect(n).toBeGreaterThanOrEqual(2);
  });

  it('set to 20 km/h: slower than usual', () => {
    const { maxSpeed, closest, laps } = flyAll(DELIVERY_SPEEDS.min, 300);
    expect(maxSpeed).toBeLessThanOrEqual(DELIVERY.top * 0.8 + 0.05);
    expect(closest).toBeGreaterThan(2 * DELIVERY_SIZE.half * Math.SQRT2);
    for (const n of laps) expect(n).toBeGreaterThanOrEqual(1);
  });
});

describe('two delivery drones at a crossing', () => {
  it('one gives way to the other, then both fly on', () => {
    // two long straight loops crossing at right angles at (0, 4, 0), both arriving at the same moment
    const line = (dx: number, dz: number): DeliveryRouteData => ({
      points: Array.from({ length: 600 }, (_, i) => [dx * (i - 40), 4, dz * (i - 40)] as [number, number, number]),
      stops: [],
    });
    const d = new Deliveries([line(1, 0), line(0, 1)]);
    for (const q of d.drones) {
      q.s = 10;
      q.v = DELIVERY.top;
    }
    let closest = Infinity;
    for (let t = 0; t < 40; t += 0.01) {
      d.step(0.01);
      const [a, b] = d.drones;
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    }
    expect(closest).toBeGreaterThan(2 * DELIVERY_SIZE.half * Math.SQRT2);
    // both well past the crossing
    for (const q of d.drones) expect(q.s).toBeGreaterThan(80);
  });
});

describe('a drone and a delivery drone', () => {
  const cfg = cloneConfig();
  const idle = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  /** A straight loop along −z at 4 m high (long, so it comes back round only much later), no stops. */
  const straight: DeliveryRouteData = {
    points: Array.from({ length: 800 }, (_, i) => [0, 4, -i] as [number, number, number]),
    stops: [],
  };

  const setup = (speed: number, game = false) => {
    const del = new Deliveries([straight]);
    if (game) del.startRound();
    const q = del.drones[0];
    q.s = 20;
    q.v = speed;
    q.yaw = 0;
    del.step(0.002);
    const w = new CollisionWorld([], 0);
    w.movers = del.movers;
    const d = new Drone(cfg);
    d.mode = 'acro';
    // hovering just ahead of it
    d.reset({ x: 0, y: 4, z: q.z - DELIVERY_SIZE.half - 0.4 }, 0);
    d.step(0.002, idle, false, w);
    d.step(0.002, idle, true, w);
    d.state.p.y = 4;
    const step = (seconds: number): void => {
      for (let i = 0; i < seconds / 0.002 && !d.crashed; i++) {
        q.v = speed; // as if it held its speed
        del.step(0.002);
        d.step(0.002, idle, true, w);
        d.state.p.y = 4;
        d.state.v.y = 0;
      }
    };
    return { d, step, start: d.state.p.z, del: Object.assign(del, { world: w }) };
  };

  it('flying into you at full speed crashes you (Normal)', () => {
    const { d, step } = setup(DELIVERY.top);
    step(1);
    expect(d.crashed).toBe(true);
  });

  it('in the parcel game, one with its parcel flying into you at full speed only bumps you off', () => {
    const { d, step, del } = setup(DELIVERY.top, true);
    step(1);
    expect(d.crashed).toBe(false);
    // and once its parcel is taken it is a wall again
    del.grab(0);
    const q = del.drones[0];
    d.reset({ x: 0, y: 4, z: q.z - DELIVERY_SIZE.half - 0.4 }, 0);
    d.step(0.002, idle, false, del.world);
    d.step(0.002, idle, true, del.world);
    step(1);
    expect(d.crashed).toBe(true);
  });

  it('nudging you slowly just pushes you along: it does not swerve', () => {
    const { d, step, start } = setup(1);
    step(2);
    expect(d.crashed).toBe(false);
    expect(start - d.state.p.z).toBeGreaterThan(0.8);
  });
});

describe('the parcel game', () => {
  const { layout } = createVillage();
  const lanes = villageRoute();
  const ground = deliveryGround(world, lanes, layout.spawn);
  const nearTraffic = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < lanes.n; i++) best = Math.min(best, Math.hypot(lanes.x[i] - x, lanes.z[i] - z));
    return best;
  };

  it('every loop passes places a drone can land, away from the traffic and the start', () => {
    const d = new Deliveries(routes);
    d.setGround(ground);
    d.drones.forEach((q) => {
      const r = q.route;
      let spots = 0;
      for (let i = 0; i < r.n; i += 3) {
        const y = d.landingAt(r.x[i], r.y[i], r.z[i]);
        if (y === null) continue;
        spots++;
        expect(nearTraffic(r.x[i], r.z[i])).toBeGreaterThanOrEqual(LANDING.traffic);
        expect(Math.hypot(r.x[i] - layout.spawn.x, r.z[i] - layout.spawn.z)).toBeGreaterThanOrEqual(LANDING.spawn);
        // its feet on the ground (or a roof, terrace or step) below
        expect(y + DELIVERY_SIZE.feet).toBeLessThan(r.y[i] - 2);
      }
      expect(spots).toBeGreaterThanOrEqual(5);
    });
  });

  it('a drone whose parcel is taken flies on, lands nearby, and takes off with a new one when the round ends', () => {
    const d = new Deliveries(routes);
    d.setGround(ground);
    d.startRound();
    const from = d.drones.map((q) => ({ x: q.x, z: q.z }));
    for (let i = 0; i < d.drones.length; i++) expect(d.grab(i)).toBe(true);
    expect(d.grab(0)).toBe(false);
    let closest = Infinity;
    for (let t = 0; t < 120 && d.drones.some((q) => q.state !== 'landed'); t += 0.01) {
      d.step(0.01);
      for (let i = 0; i < d.drones.length; i++) {
        for (let j = i + 1; j < d.drones.length; j++) {
          const a = d.drones[i];
          const b = d.drones[j];
          if (Math.abs(a.y - b.y) < 0.8) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
        }
      }
    }
    expect(closest).toBeGreaterThan(2 * DELIVERY_SIZE.half * Math.SQRT2);
    d.step(0.01);
    d.drones.forEach((q, i) => {
      expect(q.state).toBe('landed');
      expect(q.parcel).toBe(false);
      // still and standing on something: a ball just under its feet touches it
      expect(Math.hypot(q.mover.vx, q.mover.vy, q.mover.vz)).toBe(0);
      expect(world.sphereContacts({ x: q.x, y: q.y + DELIVERY_SIZE.feet - 0.02, z: q.z }, 0.1, [], false)).toBeGreaterThan(0);
      expect(nearTraffic(q.x, q.z)).toBeGreaterThanOrEqual(LANDING.traffic);
      // not far from where it lost the parcel
      expect(Math.hypot(q.x - from[i].x, q.z - from[i].z)).toBeLessThan(150);
    });
    d.endRound();
    for (let t = 0; t < 30; t += 0.01) d.step(0.01);
    for (const q of d.drones) {
      expect(q.state).toBe('fly');
      expect(q.parcel).toBe(true);
      expect(q.v).toBeGreaterThan(0);
    }
  });

  it('knows when you touch a drone or its parcel', () => {
    const d = new Deliveries(routes);
    const q = d.drones[0];
    const r = 0.11;
    expect(d.touching(0, { x: q.x, y: q.y + DELIVERY_SIZE.parcelBottom - r - 0.05, z: q.z }, r, 0.1)).toBe(true);
    expect(d.touching(0, { x: q.x, y: q.y + DELIVERY_SIZE.parcelBottom - r - 0.3, z: q.z }, r, 0.1)).toBe(false);
    expect(d.touching(0, { x: q.x + 2, y: q.y, z: q.z }, r, 0.1)).toBe(false);
    // without its parcel there is nothing under it to touch
    d.grab(0);
    expect(d.touching(0, { x: q.x, y: q.y + DELIVERY_SIZE.parcelBottom - r - 0.05, z: q.z }, r, 0.1)).toBe(false);
  });
});
