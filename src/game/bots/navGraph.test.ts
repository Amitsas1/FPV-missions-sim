import { describe, expect, it } from 'vitest';
import navRaw from '../../../public/missions/nav.json?raw';
import { townWorld } from '../../world/town/townWorld';
import { interiorZones, isInside } from '../../world/zones';
import type { Contact } from '../../world/collision';
import { NavGraph, type NavData } from './navGraph';
import { NAV_RULES as R } from './navRules';

const data = JSON.parse(navRaw) as NavData;
const nav = new NavGraph(data);

describe('the bots\u2019 waypoint map', () => {
  it('covers the village with links both ways', () => {
    expect(nav.n).toBeGreaterThan(3000);
    for (let i = 0; i < nav.n; i++) {
      for (const j of nav.links[i]) {
        expect(j).not.toBe(i);
        expect(nav.links[j]).toContain(i);
      }
    }
  });

  it('every waypoint is clear of walls, leaves and rooms', () => {
    const { world, layout } = townWorld();
    const zones = interiorZones(layout);
    const out: Contact[] = [];
    for (let i = 0; i < nav.n; i++) {
      const p = nav.point(i);
      expect(world.sphereContacts(p, R.nodeRoom - 0.05, out, false), `waypoint ${i}`).toBe(0);
      expect(world.foliageNear(p, R.nodeRoom - 0.05)).toBe(false);
      expect(isInside(zones, p)).toBe(false);
    }
  });

  it('links are clear all along (a sample)', () => {
    const { world } = townWorld();
    const out: Contact[] = [];
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 600; k++) {
      const i = Math.floor(rand() * nav.n);
      const l = nav.links[i];
      if (!l.length) continue;
      const a = nav.point(i);
      const b = nav.point(l[Math.floor(rand() * l.length)]);
      const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.25);
      for (let s = 0; s <= n; s++) {
        const p = { x: a.x + ((b.x - a.x) * s) / n, y: a.y + ((b.y - a.y) * s) / n, z: a.z + ((b.z - a.z) * s) / n };
        expect(world.sphereContacts(p, R.edgeRoom - 0.1, out, false), `link ${i}`).toBe(0);
        expect(world.foliageNear(p, R.leafRoom - 0.05), `link ${i}`).toBe(false);
      }
    }
  });

  it('finds the nearest waypoint', () => {
    const p = { x: 3.3, y: 5, z: 12.1 };
    const [best] = nav.nearest(p);
    let bd = Infinity;
    for (let i = 0; i < nav.n; i++) bd = Math.min(bd, nav.dist(i, p));
    expect(nav.dist(best, p)).toBeCloseTo(bd, 5);
    const three = nav.nearest(p, 3);
    expect(three.length).toBe(3);
    expect(nav.dist(three[0], p)).toBeLessThanOrEqual(nav.dist(three[2], p));
  });

  it('finds a way from the square to the garage and to the far corners', () => {
    const from = nav.nearest({ x: 0, y: 4, z: 14 })[0];
    for (const to of [{ x: 190, y: 12, z: -15 }, { x: -150, y: 10, z: -150 }, { x: 200, y: 10, z: 110 }]) {
      const goal = nav.nearest(to)[0];
      const path = nav.path(from, goal, 20000);
      expect(path.length).toBeGreaterThan(5);
      expect(path[0]).toBe(from);
      expect(path[path.length - 1]).toBe(goal);
      for (let k = 0; k + 1 < path.length; k++) expect(nav.links[path[k]]).toContain(path[k + 1]);
      // close to straight: no more than 1.6 times the straight distance
      let len = 0;
      for (let k = 0; k + 1 < path.length; k++) len += nav.dist(path[k + 1], nav.point(path[k]));
      expect(len).toBeLessThan(1.6 * nav.dist(goal, nav.point(from)) + 10);
    }
  });
});
