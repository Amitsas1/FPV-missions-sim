import { describe, expect, it } from 'vitest';
import { cloneConfig } from '../../flight/config';
import { Drone } from '../../game/drone';
import { interiorZones, isInside } from '../zones';
import { shellPlan } from './buildingGen';
import { CELLAR } from './cellar';
import { HOUSE_PLANS } from './housePlans';
import type { BuildingSpec } from './layout';
import { placePoint } from './place';
import { townWorld } from './townWorld';

const { world, layout } = townWorld();
const cfg = cloneConfig();
const idle = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
const R = cfg.quad.radius;
const house = (name: string): BuildingSpec => layout.buildings.find((b) => b.name === name) as BuildingSpec;

/** Places to be flying when it goes wrong, in every house: [what, a, b, y]. */
function places(name: string): [string, number, number, number][] {
  const { cellar } = HOUSE_PLANS[name];
  const { D } = shellPlan(house(name)).frame;
  const list: [string, number, number, number][] = [
    ['beside the stairs', 2.15, D - 5.2, 1.4],
    ['over the flight up', 2.15, D - 3, 2.4],
    ['at the top of the stairs', 4, D - 2.4, 4.6],
  ];
  if (cellar) list.push(['over the flight down', 1.0, D - 3.2, 0.3], ['at the foot of the stairs', 2.4, D - 2.7, cellar.floor + 1.2], ['in the cellar', 4.4, D - 3, cellar.floor + 1.2]);
  return list;
}

describe('crashing in the houses', () => {
  const zones = interiorZones(layout);
  for (const name of Object.keys(HOUSE_PLANS)) {
    it(`${name}: goes on from the same floor, on its feet, touching nothing`, () => {
      const { frame } = shellPlan(house(name));
      let crashes = 0;
      for (const [what, a, b, y] of places(name)) {
        for (let k = 0; k < 8; k++) {
          const [px, py, pz] = frame.point(a, b, y);
          const p = { x: px, y: py, z: pz };
          if (world.sphereContacts(p, 0.2, [], false) > 0) expect.fail(`${what} is not free`);
          const yaw = (k * Math.PI) / 4 + 0.2;
          const d = new Drone(cfg);
          d.mode = 'acro';
          d.reset(p, yaw);
          d.step(0.002, idle, false, world);
          d.step(0.002, idle, true, world);
          // a second on the spot, then straight on at 8 m/s until it hits something
          for (let i = 0; i < 3000 && !d.crashed; i++) {
            const v = i < 500 ? 0 : 8;
            d.state.v.x = -Math.sin(yaw) * v;
            d.state.v.y = 0;
            d.state.v.z = -Math.cos(yaw) * v;
            d.step(0.002, idle, true, world);
          }
          if (!d.crashed) continue; // (out through a door)
          crashes++;
          const hit = { ...d.state.p };
          for (let i = 0; i < 500; i++) d.step(0.002, idle, false, world);
          d.continueHere(world, { x: 0, y: 0.11, z: 14 }, 0);
          const at = { ...d.state.p };
          const where = `${what}, flying ${k}`;
          // on the floor or a step below where it flew: never a storey up, never two down (but out of the stair window it is a long drop to the street)
          expect(at.y, where).toBeLessThan(hit.y + 0.15);
          expect(at.y, where).toBeGreaterThan(hit.y - (isInside(zones, hit) ? 3.4 : 5.8));
          expect(Math.hypot(at.x - hit.x, at.z - hit.z), where).toBeLessThan(8);
          expect(world.sphereContacts({ x: at.x, y: at.y + 0.03, z: at.z }, R, [], false), where).toBe(0);
          for (let i = 0; i < 1000; i++) d.step(0.002, idle, false, world);
          expect(at.y - d.state.p.y, where).toBeLessThan(0.05);
          expect(Math.hypot(d.state.p.x - at.x, d.state.p.z - at.z), where).toBeLessThan(0.1);
        }
      }
      expect(crashes).toBeGreaterThan(20);
    });

    it(`${name}: up the stairs, then into a wall upstairs: goes on upstairs, or in the hall it came from`, () => {
      const { frame } = shellPlan(house(name));
      const { D } = frame;
      const up = (top: number): number[][] => [[2.15, D - 4.8, 1.4], [2.15, D - 2.7, 1.6], [2.15, D - 2.7, top]].map((p) => frame.point(p[0], p[1], p[2]));
      let crashes = 0;
      // how high up the well, how long it waits there, and the lowest floor it may go on from (5 s below the
      // rail: every safe point it remembers is in the well; then the landing of the stairs will do)
      for (const [top, pause, lowest] of [[4.5, 0, 0.1], [4.5, 1, 3.2], [3.8, 5, 2.5]]) {
        const [from, ...way] = up(top);
        for (let k = 0; k < 24; k++) {
          const d = new Drone(cfg);
          d.mode = 'acro';
          d.reset({ x: from[0], y: from[1], z: from[2] }, 0);
          d.step(0.002, idle, false, world);
          d.step(0.002, idle, true, world);
          const fly = (x: number, y: number, z: number): void => {
            Object.assign(d.state.v, { x, y, z });
            d.step(0.002, idle, true, world);
          };
          for (const [x, y, z] of way) {
            for (;;) {
              const p = d.state.p;
              const l = Math.hypot(x - p.x, y - p.y, z - p.z);
              if (l < 0.1) break;
              fly(((x - p.x) / l) * 3, ((y - p.y) / l) * 3, ((z - p.z) / l) * 3);
            }
          }
          for (let i = 0; i < pause * 500; i++) fly(0, 0, 0);
          for (let i = 0; i < 3000 && !d.crashed; i++) fly(Math.cos((k * Math.PI) / 12) * 6, 0, Math.sin((k * Math.PI) / 12) * 6);
          if (!d.crashed || !isInside(zones, d.state.p)) continue; // (out by a window)
          crashes++;
          for (let i = 0; i < 500; i++) d.step(0.002, idle, false, world);
          d.continueHere(world, { x: 0, y: 0.11, z: 14 }, 0);
          const floor = d.state.p.y - frame.point(0, 0, 0)[1];
          expect(floor, `flying ${k}, after ${pause} s upstairs`).toBeGreaterThan(lowest);
          // and it can fly off the way it faces
          const yaw = 2 * Math.atan2(d.state.q.y, d.state.q.w);
          for (let ahead = 0.1; ahead < 0.95; ahead += 0.1) {
            const p = { x: d.state.p.x - Math.sin(yaw) * ahead, y: d.state.p.y + 0.3, z: d.state.p.z - Math.cos(yaw) * ahead };
            expect(world.sphereContacts(p, 0.1, [], false), `flying ${k}, ${ahead.toFixed(1)} m ahead`).toBe(0);
          }
        }
      }
      expect(crashes).toBeGreaterThan(40);
    });
  }

  it('finding where to go on takes no time, even high up in the bell tower and the meeting hall', () => {
    let looks = 0;
    const counting = Object.create(world) as typeof world;
    counting.sphereContacts = (...a) => (looks++, world.sphereContacts(...a));
    for (const name of ['Bell tower', 'Meeting hall']) {
      const b = layout.buildings.find((q) => q.name === name)!;
      for (const [along, up] of [[0.5, 5], [0.35, 7], [0.6, 8]]) {
        const p = placePoint(b.place, b.x0 + (b.x1 - b.x0) * along, up, b.z0 + (b.z1 - b.z0) * along);
        const d = new Drone(cloneConfig());
        d.reset({ x: p[0], y: p[1], z: p[2] }, 0);
        d.step(0.002, idle, false, world);
        for (let i = 0; i < 2400; i++) {
          // climbing slowly, so that it remembers many places without a floor near them
          Object.assign(d.state.v, { x: 0, y: 0.3, z: 0 });
          d.step(0.002, idle, true, world);
        }
        for (let i = 0; i < 3000 && !d.crashed; i++) {
          Object.assign(d.state.v, { x: 7, y: 0, z: 0 });
          d.step(0.002, idle, true, world);
        }
        expect(d.crashed, name).toBe(true);
        looks = 0;
        d.continueHere(counting, { x: 0, y: 0.11, z: 14 }, 0);
        // (it was 350,000 once, which froze the game for seconds)
        expect(looks, `${name}, ${up} m up`).toBeLessThan(25000);
      }
    }
  });

  it('the camera gets used to the dark in a cellar, and to the light outside its door', () => {
    for (const [name, { cellar }] of Object.entries(HOUSE_PLANS)) {
      if (!cellar) continue;
      const { frame: f } = shellPlan(house(name));
      const inside = (a: number, b: number, y: number): boolean => {
        const [x, wy, z] = f.point(a, b, y);
        return isInside(zones, { x, y: wy, z });
      };
      const y = cellar.floor + 1.2;
      expect(inside(4, f.D - 3, y), name).toBe(true);
      expect(inside(2, f.D - 3, 0.6), name).toBe(true);
      // one metre outside its door
      const [a, b] = cellar.side === 'B' ? [cellar.at, f.D + 1] : [cellar.side === 'L' ? -1 : cellar.a1 + CELLAR.wall + 1, cellar.at];
      expect(inside(a, b, y), `${name}, in the way down`).toBe(false);
    }
  });
});
