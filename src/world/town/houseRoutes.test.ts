import { describe, expect, it } from 'vitest';
import type { Contact } from '../collision';
import { shellPlan } from './buildingGen';
import { missing } from './houseFurniture';
import { HOUSE_PLANS } from './housePlans';
import { wellOf } from './houseWell';
import type { BuildingSpec } from './layout';
import { townWorld } from './townWorld';
import { flyWay } from './wayFlight';

type P = readonly [a: number, b: number, y: number];

/** Ways through the houses, each with the size of ball that fits all the way (the drone's is 0.11). */
const ROUTES: Record<string, Record<string, { r: number; way: P[] }>> = {
  'Lane house': {
    'in, down the stairs, through the cellar and round outside': { r: 0.3, way: [[6.9, -4, 1.5], [6.9, 5.6, 1.4], [6.6, 7.0, 1.35], [4.6, 7.6, 1.3], [2.15, 7.7, 1.25], [2.15, 9.3, -0.3], [2.3, 10.0, -1.1], [3.6, 9.1, -1.5], [12.9, 9.1, -1.5], [14.2, 8, -0.6], [13.5, 0, 1.5], [10, -4, 1.8], [6.9, -4, 1.5]] },
    'dive from the front window to the cellar': { r: 0.3, way: [[3.1, -2.5, 1.7], [3.1, 0.6, 1.7], [2.15, 5.6, 1.5], [2.15, 7.35, 1.25], [2.15, 8.9, 0.05], [2.15, 9.7, -0.9], [2.35, 9.3, -1.45], [3.6, 9.1, -1.5]] },
    'through the three arches': { r: 0.25, way: [[6.9, -2, 1.4], [6.9, 2, 1.4], [5.4, 3.34, 1.4], [3.6, 3.34, 1.4], [2.15, 5.2, 1.4], [2.15, 7, 1.4]] },
    'in at the stair window': { r: 0.3, way: [[-1.2, 9.25, 3.4], [2.15, 9.25, 3.4], [2.15, 9.0, 1.6]] },
  },
  'Village house': {
    'in, down the stairs and out of the cellar': { r: 0.3, way: [[3.35, -3, 1.75], [3.35, 0.6, 1.7], [2.15, 4.8, 1.5], [2.15, 6.3, 1.27], [2.15, 9.0, -0.5], [2.15, 10.1, -1.35], [2.15, 14.6, -1.45], [2.15, 17, -3.5]] },
    'round the pillar in the cellar': { r: 0.3, way: [[2.15, 9.9, -1.4], [2.4, 9.3, -1.45], [4.4, 9.3, -1.45], [5.6, 8.1, -1.45], [4.4, 6.9, -1.45], [2.4, 6.9, -1.4], [2.15, 8.5, -1.3]] },
    'up the stairs and out over the balcony': { r: 0.3, way: [[7.65, -2, 1.4], [7.65, 6.0, 1.4], [2.15, 6.0, 1.4], [2.15, 8.3, 1.4], [2.15, 8.3, 4.5], [2.15, 5.9, 4.5], [7.65, 5.9, 4.5], [7.65, -2.5, 4.55]] },
  },
  Café: {
    'straight through': { r: 0.3, way: [[8.4, -4, 1.4], [8.4, 13, 1.5]] },
    'the second door, past the bar': { r: 0.3, way: [[3.6, -3, 1.5], [3.6, 4.4, 1.5], [3.6, 9, 1.7], [3.6, 11.5, 1.7]] },
    'down the stairs and out of the cellar': { r: 0.3, way: [[8.4, -2, 1.4], [8.4, 4.9, 1.35], [5.2, 5.0, 1.3], [2.15, 5.0, 1.45], [2.15, 5.6, 1.3], [2.15, 8.0, -0.5], [2.3, 8.6, -1.1], [3.05, 8.3, -1.45], [5.15, 8.6, -1.45], [5.15, 13.2, -1.3], [5.15, 15.5, 0]] },
    'round the pillar in the cellar': { r: 0.3, way: [[2.15, 8.5, -1.3], [2.4, 8.3, -1.45], [4.2, 8.3, -1.45], [4.9, 7.1, -1.45], [4.2, 5.9, -1.45], [2.4, 5.9, -1.4], [2.15, 7.4, -1.2]] },
  },
  'Market shop': {
    'in, down the stairs and out of the cellar': { r: 0.3, way: [[6.9, -3, 1.4], [6.9, 6.6, 1.35], [4.8, 7.5, 1.35], [2.15, 7.6, 1.27], [2.15, 10.0, -0.5], [2.3, 10.3, -1.2], [4.0, 9.9, -1.5], [4.2, 11, -1.5], [4.2, 16.8, -1.5], [4.2, 18.5, 0.3]] },
    'round the racks in the cellar': { r: 0.3, way: [[2.15, 10, -1.3], [2.4, 9.9, -1.5], [5.2, 9.9, -1.5], [7.9, 10.2, -1.5], [7.9, 7.9, -1.5], [5.2, 7.7, -1.5], [2.4, 7.7, -1.5], [2.15, 9, -1.3]] },
    'in over the shelves': { r: 0.3, way: [[3.1, -2.5, 1.75], [3.1, 0.6, 1.8], [2.15, 5.7, 1.8], [2.15, 7.0, 1.5], [2.15, 7.6, 1.27], [2.15, 10, -0.45]] },
  },
  'Main road shop': {
    'in, up the stairs and out by the outside stair': { r: 0.3, way: [[8.4, -3, 1.4], [8.4, 5.9, 1.4], [4.5, 6.0, 1.4], [2.15, 6.3, 1.4], [2.15, 8.9, 3.0], [2.15, 8.4, 4.4], [2.6, 6.0, 4.45], [4.5, 6.35, 4.4], [12.6, 6.4, 4.5], [14.6, 6.8, 4.4], [13.9, 8.2, 3.6], [13.9, 11, 1.6], [14, -2, 1.4], [8.4, -3, 1.4]] },
    'the bakery hatch': { r: 0.3, way: [[3.6, -3, 1.7], [3.8, 1, 1.75], [3.8, 6, 1.5], [3.4, 10, 1.7], [3.6, 12.5, 1.7]] },
    'under the landing': { r: 0.3, way: [[9, 6.4, 1.7], [15, 6.4, 1.7]] },
    'down the outside stair': { r: 0.3, way: [[11, 6.4, 4.4], [12.5, 6.4, 4.45], [12.55, 7.3, 4.4], [12.55, 11.5, 1.35], [12.55, 13, 1.0]] },
  },
};

describe('ways through the houses', () => {
  // the whole village, with its trees, bins and wires
  const { layout, world } = townWorld();
  const out: Contact[] = [];
  const house = (name: string): BuildingSpec => layout.buildings.find((b) => b.name === name) as BuildingSpec;

  for (const [name, routes] of Object.entries(ROUTES)) {
    for (const [route, { r, way }] of Object.entries(routes)) {
      it(`${name}: ${route}`, () => {
        const { frame } = shellPlan(house(name));
        for (let k = 0; k + 1 < way.length; k++) {
          const [p, q] = [frame.point(...way[k]), frame.point(...way[k + 1])];
          const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / 0.05);
          for (let i = 0; i <= n; i++) {
            const [x, y, z] = [0, 1, 2].map((c) => p[c] + ((q[c] - p[c]) * i) / n);
            const at = way[k].map((v, c) => (v + ((way[k + 1][c] - v) * i) / n).toFixed(2));
            if (world.sphereContacts({ x, y, z }, r, out)) expect.fail(`blocked at ${at} (leg ${k})`);
            if (world.foliageAt({ x, y, z }) > 0) expect.fail(`in leaves or a wire at ${at} (leg ${k})`);
          }
        }
      });

      it(`${name}: ${route}: flown both ways, not quite straight`, () => {
        const { frame } = shellPlan(house(name));
        const line = way.map((p) => frame.point(...p)).map(([x, y, z]) => ({ x, y, z }));
        for (const [back, pts] of [['', line], [' back', line.slice().reverse()]] as const) {
          for (const speed of [3, 4.5]) for (const seed of [11, 12]) expect(flyWay(world, pts, speed, seed), `${speed} m/s${back}, pilot ${seed}`).toBeNull();
        }
      });
    }
  }

  it('has a floor under every free place on the ground floor, right through the doors', () => {
    const r = 0.11;
    for (const [name, { cellar }] of Object.entries(HOUSE_PLANS)) {
      const { frame } = shellPlan(house(name));
      const { W, D } = frame;
      const { down } = wellOf(frame);
      for (let i = 0; i <= W * 10; i++) {
        for (let j = 0; j <= D * 10; j++) {
          const [a, b] = [i / 10, j / 10];
          // (over the flight down to the cellar there is none)
          if (cellar && a < down.s1 + r && b > down.t0 - r && b < down.t1 + r) continue;
          const [x, y, z] = frame.point(a, b, 1);
          if (world.sphereContacts({ x, y, z }, r, out) > 0) continue;
          expect(world.floorBelow({ x, y, z }, r) - y + 1, `${name} at ${a}, ${b}`).toBeGreaterThan(r - 0.03);
        }
      }
    }
  });

  it('has every piece of furniture the plans ask for', () => {
    expect([...missing]).toEqual([]);
  });

  it('leaves room over every step for a drone to climb', () => {
    for (const [name, plan] of Object.entries(HOUSE_PLANS)) {
      const { frame: f } = shellPlan(house(name));
      // up the middle of the long flight, a ball of the drone's size plus a margin held just over the noses
      const start = f.D - 1.4 - 12 * 0.28;
      const rise = 3.2 / 17;
      const over = (steps: number, foot: number, y0: number, each: number): void => {
        for (let i = 0; i < steps; i++) {
          const [x, y, z] = f.point(0.85, foot + (i + 0.5) * 0.28, y0 + (i + 1) * each + 0.9);
          expect(world.sphereContacts({ x, y, z }, 0.35, out), `${name}: step ${i}`).toBe(0);
        }
      };
      over(12, start, 0, rise);
      if (plan.cellar) over(11, f.D - 1.4 - 11 * 0.28, plan.cellar.floor + (3 * -plan.cellar.floor) / 15, -plan.cellar.floor / 15);
    }
  });
});
