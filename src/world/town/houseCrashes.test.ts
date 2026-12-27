import { describe, expect, it } from 'vitest';
import { cloneConfig } from '../../flight/config';
import { Drone } from '../../game/drone';
import { interiorZones, isInside } from '../zones';
import { shellPlan } from './buildingGen';
import { CELLAR } from './cellar';
import { HOUSE_PLANS } from './housePlans';
import type { BuildingSpec } from './layout';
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
          // on a floor or a step below where it flew (at most down the open stairs to the cellar), never on the storey above
          expect(at.y, where).toBeLessThan(hit.y + 0.15);
          expect(at.y, where).toBeGreaterThan(hit.y - 5.8);
          expect(Math.hypot(at.x - hit.x, at.z - hit.z), where).toBeLessThan(8);
          expect(world.sphereContacts({ x: at.x, y: at.y + 0.03, z: at.z }, R, [], false), where).toBe(0);
          for (let i = 0; i < 1000; i++) d.step(0.002, idle, false, world);
          expect(at.y - d.state.p.y, where).toBeLessThan(0.05);
          expect(Math.hypot(d.state.p.x - at.x, d.state.p.z - at.z), where).toBeLessThan(0.1);
        }
      }
      expect(crashes).toBeGreaterThan(20);
    });
  }

  it('the camera gets used to the dark in a cellar, and to the light outside its door', () => {
    const zones = interiorZones(layout);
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
