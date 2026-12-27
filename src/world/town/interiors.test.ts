import { describe, expect, it } from 'vitest';
import { CollisionWorld, type Contact } from '../collision';
import { RAMP_STEP } from './built';
import { buildBuilding, OPENINGS, shellPlan, TOWER_LANDINGS, townParts } from './buildingGen';
import { GARAGE, garageRamp } from './garage';
import { HOUSE_PLANS } from './housePlans';
import { WELL, wellOf } from './houseWell';
import { createVillage, type BuildingSpec } from './layout';
import { placePoint } from './place';

type P = [number, number, number];

describe('enterable buildings', () => {
  const { layout, land } = createVillage();
  const world = new CollisionWorld(townParts(layout).filter((p) => p.solid).map((p) => p.b), 0, 8, land);
  const out: Contact[] = [];
  const named = (name: string): BuildingSpec => {
    const b = layout.buildings.find((x) => x.name === name);
    if (!b) throw new Error(`no ${name}`);
    return b;
  };

  /** Where (if anywhere) a drone-sized sphere plus margin first hits something along a polyline. */
  const blocked = (points: P[], r = 0.25): string | null => {
    for (let k = 0; k + 1 < points.length; k++) {
      const [a, b] = [points[k], points[k + 1]];
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.05));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const p = { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t };
        if (world.sphereContacts(p, r, out) > 0) return `leg ${k} blocked at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
      }
    }
    return null;
  };

  /** The front face of the wall between a house's front and back rooms, and the arch through it behind the front door. */
  const between = (name: string) => {
    const wall = HOUSE_PLANS[name].storeys[0].walls[0];
    return { pB: wall.at, arch: wall.holes[0] };
  };

  it('café: in the front door, between the tables, through the kitchen doorway and out the back', () => {
    const { frame: f, plan } = shellPlan(named('Café'));
    const a = plan.doorA;
    expect(blocked([f.point(a, -2, 1.3), f.point(a, between('Café').pB + 1, 1.3), f.point(a, f.D + 2, 1.3)])).toBeNull();
  });

  it('inside openings are round-topped arches, 1.4 m wide and 2.6 m high', () => {
    const { frame: f, plan } = shellPlan(named('Café'));
    const { pB, arch } = between('Café');
    expect([arch.s, arch.w, arch.y1]).toEqual([plan.doorA, 1.4, 2.6]);
    const through = (a: number, y: number) => blocked([f.point(a, pB - 0.5, y), f.point(a, pB + 0.6, y)], 0.11);
    const half = arch.w / 2;
    // wider than a door: 0.45 m off the centre line still gets through at chest height
    expect(through(plan.doorA + 0.45, 1.3)).toBeNull();
    // just past the side you hit the wall
    expect(through(plan.doorA + half + 0.15, 1.3)).not.toBeNull();
    // over the top you hit the wall
    expect(through(plan.doorA, arch.y1 + 0.2)).not.toBeNull();
    // the top is round: high up near the side you hit the curve, high up in the middle you don't
    const spring = arch.y1 - half;
    expect(through(plan.doorA + 0.55, spring + 0.55)).not.toBeNull();
    expect(through(plan.doorA, spring + 0.4)).toBeNull();
  });

  it('Lane house: front door, hall doorway, up beside the stairs, upstairs room, out a balcony door', () => {
    const house = named('Lane house');
    expect(house.floors).toBe(2);
    const { frame: f, plan } = shellPlan(house);
    const fh = house.floorHeight;
    const { pB } = between('Lane house');
    const well = wellOf(f);
    // the shaft beside the flight, open from the cellar to the top floor
    const gapA = (WELL.wall + WELL.flight + WELL.far) / 2;
    const gapB = (well.start + well.gallery) / 2;
    const d = plan.doorA;
    const lo = 1.3;
    const hi = fh + 1.2;
    const route: P[] = [
      f.point(d, -2, lo),
      f.point(d, pB + 0.5, lo),
      f.point(gapA, pB + 0.5, lo),
      f.point(gapA, gapB, lo),
      f.point(gapA, gapB, hi),
      f.point(gapA, pB + 0.5, hi),
      f.point(d, pB + 0.5, hi),
      f.point(d, -2, hi),
    ];
    expect(blocked(route)).toBeNull();
    // straight up from the front room hits the floor above
    expect(blocked([f.point(d, 2, lo), f.point(d, 2, hi)])).not.toBeNull();
    // and the stairs are really there: climbing them at chest height runs into the steps
    const stairA = WELL.wall + WELL.flight / 2;
    expect(blocked([f.point(stairA, well.gallery - 0.3, 1.3), f.point(stairA, well.start + 0.3, 1.3)], 0.11)).not.toBeNull();
  });

  it('meeting hall: in at the front door, over the rugs, round a chandelier and out the back', () => {
    const { frame: f, plan } = shellPlan(named('Meeting hall'));
    const d = plan.doorA;
    const backB = f.D - plan.wallT;
    const y = 1.5;
    const route: P[] = [
      f.point(d, -2, y),
      f.point(d, backB - 3.6, y),
      f.point(d + 2.0, backB - 3.0, y),
      f.point(d + 2.0, backB - 0.8, y),
      f.point(d + 1.0, backB - 0.8, y),
      f.point(d + 1.0, f.D + 2, y),
    ];
    expect(blocked(route)).toBeNull();
    // nothing on the floor any more: straight through from door to door
    expect(blocked([f.point(d, -2, y), f.point(d, f.D + 2, y)])).toBeNull();
  });

  it('garage: in from the Main road, up every ramp and off the open roof', () => {
    const g = named('Parking garage');
    const L = GARAGE.level;
    const r0 = garageRamp(g, 0);
    const r1 = garageRamp(g, 1);
    const r2 = garageRamp(g, 2);
    const cx = (r: typeof r0): number => (r.x0 + r.x1) / 2;
    const above = 1.2;
    // in the garage's own coordinates: the entrance (and the road) is on its -z side
    const gate = g.x0 + 11.5;
    const local: P[] = [
      [gate, 1.5, g.z0 - 1.5],
      [gate, 1.5, g.z0 + 2],
      [cx(r0), 1.5, r0.z0 - 2],
      [cx(r0), above, r0.z0],
      [cx(r0), L + above, r0.z1], // up ramp 0, climbing south
      [cx(r0), L + above, r0.z1 + 2],
      [cx(r1), L + above, r1.z1 + 2],
      [cx(r1), L + above, r1.z1],
      [cx(r1), 2 * L + above, r1.z0], // up ramp 1, climbing north
      [cx(r1), 2 * L + above, r1.z0 - 2],
      [cx(r2), 2 * L + above, r2.z0 - 2],
      [cx(r2), 2 * L + above, r2.z0],
      [cx(r2), 3 * L + above, r2.z1], // up ramp 2 onto the roof
      [cx(r2), 3 * L + above, r2.z1 + 2],
      [cx(r2), 3 * L + 4, r2.z1 + 2], // the roof is open to the sky
    ];
    const W = (p: P): P => placePoint(g.place, p[0], p[1], p[2]);
    expect(g.floors).toBe(3);
    expect(blocked(local.map(W))).toBeNull();
    // the decks are solid away from the ramp holes
    expect(blocked([W([g.x0 + 15.5, 1.5, g.z0 + 12]), W([g.x0 + 15.5, L + 1.5, g.z0 + 12])])).not.toBeNull();
  });

  it('garage ramps are solid close to the slope you see', () => {
    const g = named('Parking garage');
    const ramps = buildBuilding(g).ramps;
    expect(ramps.length).toBe(g.floors);
    const r = 0.11; // the drone's collision sphere
    for (const ramp of ramps) {
      const n = Math.ceil((ramp.z1 - ramp.z0) / RAMP_STEP);
      const rise = Math.abs(ramp.yz1 - ramp.yz0) / n;
      expect(rise).toBeLessThan(0.15);
      const x = (ramp.x0 + ramp.x1) / 2;
      const at = (lx: number, ly: number, lz: number) => {
        const [wx, wy, wz] = placePoint(g.place, lx, ly, lz);
        return { x: wx, y: wy, z: wz };
      };
      for (let i = 1; i < 40; i++) {
        const z = ramp.z0 + ((ramp.z1 - ramp.z0) * i) / 40;
        const y = ramp.yz0 + ((ramp.yz1 - ramp.yz0) * (z - ramp.z0)) / (ramp.z1 - ramp.z0);
        // a sphere just above the drawn surface touches nothing (well below the deck overhead)
        expect(world.sphereContacts(at(x, y + r + rise + 0.01, z), r, out), `ramp z ${z.toFixed(2)}`).toBe(0);
        // one sitting in the drawn surface hits it
        expect(world.sphereContacts(at(x, y, z), r, out)).toBeGreaterThan(0);
      }
    }
  });

  it('bell tower: in the door, up through both landing holes and out of the belfry', () => {
    const t = layout.buildings.find((b) => b.kind === 'tower') as BuildingSpec;
    const h = t.floors * t.floorHeight;
    const cx = (t.x0 + t.x1) / 2;
    const cz = (t.z0 + t.z1) / 2;
    const [l1, l2] = TOWER_LANDINGS;
    const W = (p: P): P => placePoint(t.place, p[0], p[1], p[2]);
    const route: P[] = [
      [cx, 1.5, t.z1 + 3],
      [cx, 1.5, cz],
      [cx + l1.dx, 1.5, cz + l1.dz],
      [cx + l1.dx, l1.y + 1.5, cz + l1.dz],
      [cx + l2.dx, l1.y + 1.5, cz + l2.dz],
      [cx + l2.dx, h - 3.6, cz + l2.dz],
      [cx + l2.dx, h - 3.6, t.z0 - 3],
    ];
    expect(blocked(route.map(W))).toBeNull();
    // the landings are real floors: straight up the middle hits the first one
    expect(blocked([W([cx, 1.5, cz]), W([cx, l1.y + 1.5, cz])])).not.toBeNull();
    // and the walls are solid
    expect(blocked([W([cx, 12, t.z1 + 3]), W([cx, 12, cz])])).not.toBeNull();
  });

  it('keeps every room, step and piece of furniture inside its building', () => {
    const e = 1e-6;
    for (const b of layout.buildings.filter((x) => x.kind === 'shell' || x.kind === 'garage')) {
      const top = b.floors * b.floorHeight;
      for (const { b: p, drawn } of buildBuilding(b).parts) {
        const inside = p.min.x >= b.x0 - e && p.max.x <= b.x1 + e && p.min.z >= b.z0 - e && p.max.z <= b.z1 + e && (p.min.y >= -0.1 || !drawn);
        // what the houses with rooms have on the outside: eaves over the walls, and a cooler, a pipe or an awning clear of them
        const against = p.max.x <= b.x0 + e || p.min.x >= b.x1 - e || p.max.z <= b.z0 + e || p.min.z >= b.z1 - e;
        const outside = b.interior !== 'church' && b.kind === 'shell' && (p.min.y >= top - 0.15 || (against && p.min.y >= -0.1));
        expect(inside || outside, `${b.name || b.id}: a box sticks out`).toBe(true);
      }
    }
  });

  it('furnishes the rooms (and keeps the hall and stairwell clear)', () => {
    for (const name of ['Café', 'Market shop', 'Main road shop', 'Lane house', 'Village house', 'Meeting hall']) {
      const b = named(name);
      expect(b.interior, name).toBeDefined();
      const { frame: f, plan } = shellPlan(b);
      const t = OPENINGS.wall;
      // more than the empty shell: walls + slabs + roof would be well under 60 boxes
      const solid = buildBuilding(b).parts.filter((p) => p.solid && p.b.max.y < b.floorHeight && p.b.max.y - p.b.min.y < 2.2);
      expect(solid.length, `${name}: furniture`).toBeGreaterThan(8);
      // the line from the front door to the back door stays open on the ground floor
      if (b.interior !== 'church') expect(blocked([f.point(plan.doorA, t + 0.3, 1.0), f.point(plan.doorA, f.D - t - 0.3, 1.0)]), name).toBeNull();
    }
  });
});
