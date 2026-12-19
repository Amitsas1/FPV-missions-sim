import { describe, expect, it } from 'vitest';
import { cloneConfig } from '../../flight/config';
import { Drone } from '../../game/drone';
import { CollisionWorld, type Contact } from '../collision';
import { townParts } from './buildingGen';
import { createClutter, WIRE_RADIUS } from './clutter';
import { SQUARE_HALF, createVillage } from './layout';
import { placeBox } from './place';
import { DRIVE, Route, Traffic, VEHICLES, type VehicleSpec, vehicleBoxes, vehicleSize, villageRoute } from './traffic';
import { trunkOf } from './trees';

const route = villageRoute();
const { layout, land, trees } = createVillage();
const clutter = createClutter();

/** A straight, flat test road along +z. */
function straight(n = 600, limit = 20): Route {
  return new Route(Array.from({ length: n }, (_, i) => ({ x: 0, y: 0, z: i, yaw: 0, pitch: 0, limit })));
}

/** Corners of a vehicle of length L and width W whose middle is at route distance s. */
function corners(s: number, L: number, W: number): { x: number; z: number }[] {
  const p = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  route.at(s, p);
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  return [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1]].map(([a, b]) => ({ x: p.x + (fx * L * a) / 2 + (fz * W * b) / 2, z: p.z + (fz * L * a) / 2 - (fx * W * b) / 2 }));
}

describe('traffic route', () => {
  it('is one closed loop of points about a metre apart', () => {
    expect(route.length).toBeGreaterThan(1200);
    expect(route.length).toBeLessThan(3000);
    for (let i = 0; i < route.n; i++) {
      const j = (i + 1) % route.n;
      const d = Math.hypot(route.x[j] - route.x[i], route.z[j] - route.z[i]);
      // (where it stops and backs up while turning round, the path folds back on itself)
      const h = (i - 1 + route.n) % route.n;
      const folds = (route.x[i] - route.x[h]) * (route.x[j] - route.x[i]) + (route.z[i] - route.z[h]) * (route.z[j] - route.z[i]) < 0;
      const k = (j + 1) % route.n;
      const foldsNext = (route.x[j] - route.x[i]) * (route.x[k] - route.x[j]) + (route.z[j] - route.z[i]) * (route.z[k] - route.z[j]) < 0;
      if (!folds && !foldsNext) expect(d, `step at ${i}`).toBeGreaterThan(0.5);
      expect(d, `step at ${i}`).toBeLessThan(1.5);
      // it never turns sharply from one point to the next
      expect(Math.abs(((route.yaw[j] - route.yaw[i] + 3 * Math.PI) % (2 * Math.PI)) - Math.PI), `turn at ${i}`).toBeLessThan(0.35);
    }
  });

  it('goes round the fountain both ways and out along the Main and Valley roads', () => {
    const near = (x: number, z: number, r: number) => {
      for (let i = 0; i < route.n; i++) if (Math.hypot(route.x[i] - x, route.z[i] - z) < r) return true;
      return false;
    };
    expect(near(0, -8.4, 1)).toBe(true); // north of the fountain
    expect(near(0, 8.4, 1)).toBe(true); // south of it
    expect(near(120, 2, 3)).toBe(true); // on the Main road
    expect(near(-120, 2, 3)).toBe(true); // on the Valley road
  });

  it('keeps every vehicle on the paving and shoulders (or the square)', () => {
    const [L, W] = [4.9, 1.8];
    for (let s = 0; s < route.length; s += 0.5) {
      for (const c of corners(s, L, W)) {
        if (Math.abs(c.x) < SQUARE_HALF && Math.abs(c.z) < SQUARE_HALF) continue;
        expect(land.roadGap(c.x, c.z), `corner at ${c.x.toFixed(1)}, ${c.z.toFixed(1)} (s ${s})`).toBeLessThan(0.05);
      }
    }
  });

  it('is clear of buildings, the fountain, parked cars, poles, trees and everything else solid', () => {
    const solids = [
      ...townParts(layout).filter((p) => p.solid).map((p) => p.b),
      ...clutter.pieces.flatMap(({ built, place }) => built.parts.filter((p) => p.solid).map((p) => placeBox(p.b, place))),
      ...trees.map(trunkOf).filter((b) => b !== null),
    ];
    const world = new CollisionWorld(solids, -1e4);
    const out: Contact[] = [];
    const [L, W, H] = [4.9, 1.8, 2.0];
    const r = W / 2 + 0.1;
    const p = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    for (let s = 0; s < route.length; s += 0.5) {
      route.at(s, p);
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      for (let a = -L / 2 + r; a <= L / 2 - r + 0.01; a += 0.5) {
        for (const h of [r + 0.15, H - r]) {
          const q = { x: p.x + fx * a, y: p.y + h, z: p.z + fz * a };
          expect(world.sphereContacts(q, r, out), `something in the way at ${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}`).toBe(0);
        }
      }
    }
  });

  it('passes under every wire', () => {
    const p = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    for (const w of clutter.wires) {
      for (let i = 0; i + 1 < w.points.length; i++) {
        for (let t = 0; t <= 1; t += 0.25) {
          const q = w.points[i].map((v, k) => v + (w.points[i + 1][k] - v) * t);
          for (let s = 0; s < route.length; s += 1) {
            if (Math.abs(route.x[s] - q[0]) > 4 || Math.abs(route.z[s] - q[2]) > 4) continue;
            route.at(s, p);
            if (Math.hypot(p.x - q[0], p.z - q[2]) < 1.5) expect(q[1] - p.y, `wire over ${q[0].toFixed(1)}, ${q[2].toFixed(1)}`).toBeGreaterThan(2.0 + WIRE_RADIUS);
          }
        }
      }
    }
  });
});

describe('traffic', () => {
  it('keeps everyone moving round the loop, never too fast, never bumping into each other', () => {
    const t = new Traffic(route);
    const travelled = t.vehicles.map(() => 0);
    const dt = 1 / 100;
    for (let k = 0; k < 100 * 400; k++) {
      const before = t.vehicles.map((v) => v.s);
      t.step(dt);
      t.vehicles.forEach((v, i) => {
        travelled[i] += route.wrap(v.s - before[i]);
        expect(v.v).toBeLessThanOrEqual(v.spec.vmax + 1e-6);
        if (Math.abs(v.x) < SQUARE_HALF - 3 && Math.abs(v.z) < SQUARE_HALF - 3) expect(v.v).toBeLessThanOrEqual(DRIVE.square + 0.2);
      });
      const vs = t.vehicles;
      for (let i = 0; i < vs.length; i++) {
        const a = vs[i];
        const b = vs[(i + 1) % vs.length];
        expect(route.wrap(b.s - a.s) - (a.L + b.L) / 2, `${a.spec.kind} behind ${b.spec.kind}`).toBeGreaterThan(1);
      }
    }
    // in 400 s each has been round the loop and through both turning places at least once
    for (const d of travelled) expect(d).toBeGreaterThan(route.length);
  });

  it('waits behind a drone sitting in the lane, then drives on', () => {
    const r = straight();
    const t = new Traffic(r, [VEHICLES[0]]);
    t.setObstacle({ x: 0, y: 0.1, z: 80 });
    for (let k = 0; k < 100 * 30; k++) t.step(0.01);
    const v = t.vehicles[0];
    expect(v.v).toBe(0);
    expect(80 - v.s).toBeGreaterThan(v.L / 2 + 1);
    expect(80 - v.s).toBeLessThan(v.L / 2 + 5);
    // a drone beside the lane doesn't stop anyone
    t.setObstacle({ x: 3, y: 0.1, z: 80 });
    for (let k = 0; k < 100 * 5; k++) t.step(0.01);
    expect(v.s).toBeGreaterThan(85);
  });

  it('has a few village cars and two mopeds', () => {
    expect(VEHICLES.filter((v) => v.kind === 'moped')).toHaveLength(2);
    expect(VEHICLES.filter((v) => v.kind !== 'moped').length).toBeGreaterThanOrEqual(5);
    for (const v of VEHICLES) {
      expect(v.vmax).toBeGreaterThan(7);
      expect(v.vmax).toBeLessThan(12); // 25–43 km/h
      const [L, , H] = vehicleSize(v.kind);
      const top = Math.max(...vehicleBoxes(v).map((b) => b.max.y));
      expect(top).toBeCloseTo(H, 0);
      expect(L).toBeGreaterThan(1.5);
    }
  });
});

describe('a drone and a moving car', () => {
  const cfg = cloneConfig();
  const idle = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  const sedan: VehicleSpec = { kind: 'sedan', paint: 0xffffff, vmax: 10 };

  /** A car driving along +z at `speed` on a flat road, and an armed drone hovering in its way. */
  const setup = (speed: number) => {
    const t = new Traffic(straight(), [{ ...sedan, vmax: speed }]);
    const car = t.vehicles[0];
    car.s = 20;
    car.v = speed;
    t.step(0.002);
    const world = new CollisionWorld([], 0);
    world.movers = t.movers;
    const d = new Drone(cfg);
    d.mode = 'acro';
    d.reset({ x: 0, y: 1.1, z: car.s + car.L / 2 + 0.6 }, 0);
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    d.state.p.y = 1.1;
    const step = (seconds: number): void => {
      for (let i = 0; i < seconds / 0.002 && !d.crashed; i++) {
        t.step(0.002);
        d.step(0.002, idle, true, world);
        d.state.p.y = Math.max(d.state.p.y, 1.1); // as if it held its height
      }
    };
    return { t, car, d, step, start: d.state.p.z };
  };

  it('a car hitting a hovering drone at 36 km/h crashes it (Normal), its speed counting like the drone flying into a wall', () => {
    const { d, step } = setup(10);
    step(0.5);
    expect(d.crashed).toBe(true);
  });

  it('a car creeping into a drone just pushes it along', () => {
    const { d, step, start } = setup(1.5);
    step(2);
    expect(d.crashed).toBe(false);
    // it hangs over the bonnet until the windscreen reaches it, then rides ahead of it
    expect(d.state.p.z - start).toBeGreaterThan(0.8);
    expect(d.state.v.z).toBeCloseTo(1.5, 0);
  });
});
