import { describe, expect, it } from 'vitest';
import {
  DELIVERY,
  DELIVERY_ROOM,
  DELIVERY_SIZE,
  Deliveries,
  type DeliveryEntryData,
  type DeliveryRouteData,
  DeliveryRoute,
  ENTRY_LENGTH,
  LANDING,
  SEARCH,
  angleDiff,
  deliveryClear,
  deliveryGround,
  entryPath,
} from './deliveries';
import ROUTES from './deliveries.json';
import ENTRIES from './deliveryEntries.json';
import { createVillage } from './layout';
import { townWorld } from './townWorld';
import { villageRoute } from './traffic';

const routes = ROUTES as DeliveryRouteData[];
const entries = ENTRIES as DeliveryEntryData[];
const { world, land } = townWorld();
const { layout } = createVillage();
const lanes = villageRoute();
const ground = deliveryGround(world, lanes, layout.spawn);

describe('the ways into the village for the chase', () => {
  it('every loop has at least two, coming from high over the edge of the village', () => {
    for (let i = 0; i < routes.length; i++) expect(entries.filter((e) => e.loop === i).length).toBeGreaterThanOrEqual(2);
    for (const e of entries) {
      const P = routes[e.loop].points[e.join];
      const [x, y, z] = e.from;
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(75);
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(Math.hypot(P[0], P[2]) + 25);
      expect(y - land.surface(x, z)).toBeGreaterThanOrEqual(8);
      // a gentle glide down into the street, not a dive
      expect(y - P[1]).toBeGreaterThan(0);
      expect((y - P[1]) / Math.hypot(x - P[0], z - P[2])).toBeLessThanOrEqual(0.33);
    }
  });

  it('the glide in is clear of roofs, walls, trees and wires all the way', () => {
    for (const e of entries) {
      const path = entryPath(routes, e);
      const glide = Math.round(Math.hypot(e.from[0] - routes[e.loop].points[e.join][0], e.from[2] - routes[e.loop].points[e.join][2]));
      for (let k = 0; k + 1 < glide; k++) {
        const [ax, ay, az] = path.points[k];
        const [bx, by, bz] = path.points[k + 1];
        for (const t of [0, 0.5]) {
          const p = { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, z: az + (bz - az) * t };
          const why = deliveryClear(world, p);
          if (why) throw new Error(`entry ${entries.indexOf(e)} at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}: ${why}`);
        }
      }
    }
  });

  it('the glide never meets another loop head-on', () => {
    const R = DELIVERY_ROOM;
    for (const e of entries) {
      const P = routes[e.loop].points[e.join];
      const [fx, fy, fz] = e.from;
      const L = Math.hypot(P[0] - fx, P[2] - fz);
      const ux = (P[0] - fx) / L;
      const uz = (P[2] - fz) / L;
      routes.forEach((r, li) => {
        if (li === e.loop) return;
        r.points.forEach((p, k) => {
          const q = r.points[(k + 1) % r.points.length];
          const t = Math.max(0, Math.min(1, ((p[0] - fx) * ux + (p[2] - fz) * uz) / L));
          const near = Math.hypot(p[0] - (fx + (P[0] - fx) * t), p[2] - (fz + (P[2] - fz) * t)) < R.apart && Math.abs(p[1] - (fy + (P[1] - fy) * t)) < R.above;
          if (!near) return;
          const dl = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1;
          expect(((q[0] - p[0]) * ux + (q[2] - p[2]) * uz) / dl).toBeGreaterThan(0);
        });
      });
    }
  });

  it('an entry path is open: glide in, then round its loop far enough for any search', () => {
    const r = new DeliveryRoute(entryPath(routes, entries[0]));
    expect(r.open).toBe(true);
    expect(r.length).toBeGreaterThan(ENTRY_LENGTH);
    expect(r.wrap(r.length + 50)).toBe(r.length);
    expect(r.wrap(-5)).toBe(0);
    const at = { x: 0, y: 0, z: 0, yaw: 0 };
    r.pose(0, at);
    expect(at.x).toBeCloseTo(entries[0].from[0], 5);
    expect(at.z).toBeCloseTo(entries[0].from[2], 5);
  });
});

/** A little random number maker that gives the same numbers each run. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * A chase round with nobody catching: five drones, 10 s apart, each on a
 * different loop by a random way in, searching 20–40 s.
 */
function chase(seed: number, kmh = 25, catchAt: number[] = []) {
  const rand = seeded(seed);
  const d = new Deliveries(routes, entries);
  d.setGround(ground);
  d.setSpeed(kmh);
  d.startChase();
  const loops = [0, 1, 2, 3, 4, 5].sort(() => rand() - 0.5).slice(0, 5);
  const plan = loops.map((loop, k) => {
    const ways = entries.map((e, i) => (e.loop === loop ? i : -1)).filter((i) => i >= 0);
    return { at: k * 10, entry: ways[Math.floor(rand() * ways.length)], search: SEARCH.min + rand() * (SEARCH.max - SEARCH.min) };
  });
  const dt = 0.01;
  const launched: number[] = [];
  const landedAt: number[] = [];
  let maxSpeed = 0;
  let maxTurn = 0;
  let closest = Infinity;
  const yaw = d.drones.map(() => 0);
  for (let t = 0; t < 200; t += dt) {
    plan.forEach((p, k) => {
      if (launched[k] === undefined && t >= p.at) {
        d.launch(k, p.entry, p.search);
        launched[k] = t;
        yaw[k] = d.drones[k].yaw;
      }
      if (launched[k] !== undefined && catchAt[k] !== undefined && t >= launched[k] + catchAt[k] && d.drones[k].parcel) d.grab(k);
    });
    d.step(dt);
    d.drones.forEach((q, k) => {
      if (q.state === 'gone') return;
      maxSpeed = Math.max(maxSpeed, Math.hypot(q.mover.vx, q.mover.vz));
      maxTurn = Math.max(maxTurn, Math.abs(angleDiff(q.yaw, yaw[k])) / dt);
      yaw[k] = q.yaw;
      if (q.state === 'landed' && landedAt[k] === undefined) landedAt[k] = t;
    });
    for (let i = 0; i < 6; i++) {
      for (let j = i + 1; j < 6; j++) {
        const a = d.drones[i];
        const b = d.drones[j];
        if (a.state === 'gone' || b.state === 'gone' || Math.abs(a.y - b.y) > 0.8) continue;
        const h = Math.hypot(a.x - b.x, a.z - b.z);
        closest = Math.min(closest, h);
      }
    }
    if (landedAt.filter((x) => x !== undefined).length === 5) break;
  }
  return { d, plan, launched, landedAt, maxSpeed, maxTurn, closest };
}

describe('the chase: drones looking for their address', () => {
  it('until launched, a drone is gone: not there to touch or bump into', () => {
    const d = new Deliveries(routes, entries);
    d.startChase();
    for (let i = 0; i < 6; i++) {
      const q = d.drones[i];
      expect(q.state).toBe('gone');
      expect(d.touching(i, { x: q.x, y: q.y, z: q.z }, 0.2, 0.1)).toBe(false);
      for (const b of q.mover.boxes) expect(b.max.y).toBeLessThan(-1000);
    }
    d.step(0.01);
    for (const q of d.drones) expect(q.state).toBe('gone');
  });

  for (const [seed, kmh] of [
    [1, 25],
    [2, 25],
    [3, 60],
    [4, 20],
  ] as const) {
    it(`at ${kmh} km/h (round ${seed}): each searches at least its time, then lands at an address; they never bump into each other`, () => {
      const { plan, launched, landedAt, maxSpeed, maxTurn, closest, d } = chase(seed, kmh);
      const f = kmh / 25;
      for (let k = 0; k < 5; k++) {
        expect(landedAt[k]).toBeDefined();
        // in the air for at least the search time (never under 20 s)
        expect(landedAt[k] - launched[k]).toBeGreaterThanOrEqual(plan[k].search);
        expect(landedAt[k] - launched[k]).toBeGreaterThanOrEqual(SEARCH.min);
        // and not long after it
        expect(landedAt[k] - launched[k]).toBeLessThan(plan[k].search + 40);
        const q = d.drones[k];
        expect(q.parcel).toBe(true);
        expect(world.sphereContacts({ x: q.x, y: q.y + DELIVERY_SIZE.feet - 0.02, z: q.z }, 0.1, [], false)).toBeGreaterThan(0);
        expect(Math.hypot(q.x - layout.spawn.x, q.z - layout.spawn.z)).toBeGreaterThanOrEqual(LANDING.spawn);
      }
      // the sixth one stays away
      expect(d.drones[5].state).toBe('gone');
      expect(maxSpeed).toBeLessThanOrEqual(DELIVERY.top * f * 1.01);
      expect(maxTurn).toBeLessThanOrEqual(DELIVERY.turnRate * f * 1.31);
      expect(closest).toBeGreaterThan(2 * DELIVERY_SIZE.half * Math.SQRT2);
    });
  }

  it('one caught (its parcel taken) lands nearby instead, without its parcel', () => {
    const { d, launched, landedAt } = chase(5, 25, [12, undefined as unknown as number, 3]);
    for (const k of [0, 2]) {
      const q = d.drones[k];
      expect(q.state).toBe('landed');
      expect(q.parcel).toBe(false);
    }
    expect(landedAt[1] - launched[1]).toBeGreaterThanOrEqual(SEARCH.min);
    expect(d.drones[1].parcel).toBe(true);
  });

  it('delivered drones can be removed, and after the round every drone is back on its loop', () => {
    const { d } = chase(6);
    d.remove(0);
    expect(d.drones[0].state).toBe('gone');
    d.endRound();
    expect(d.chasing).toBe(false);
    for (let t = 0; t < 5; t += 0.01) d.step(0.01);
    for (const q of d.drones) {
      expect(q.state).toBe('fly');
      expect(q.parcel).toBe(true);
      expect(q.route).toBe(q.home);
      expect(q.v).toBeGreaterThan(0);
    }
  });
});
