import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../flight/math';
import { parseSpots } from '../../game/balloons';
import { hintWay } from '../../game/hintWay';
import type { Contact } from '../collision';
import { interiorZones, isInside } from '../zones';
import { HOUSE_PLANS } from './housePlans';
import { checkSpots } from './spotCheck';
import { townWorld } from './townWorld';
import { villageRoute } from './traffic';
import raw from '../../../public/missions/balloons.json?raw';

const spots = parseSpots(JSON.parse(raw));

describe('balloon spots in the village', () => {
  it('has enough spots: plenty outside, and inside the café, garage, bell tower and meeting hall', () => {
    const inside = spots.filter((s) => s.inside);
    expect(spots.length - inside.length).toBeGreaterThanOrEqual(24);
    expect(inside.length).toBeGreaterThanOrEqual(18);
    for (const b of ['Café', 'Parking garage', 'Bell tower', 'Meeting hall']) expect(inside.some((s) => s.name?.includes(b))).toBe(true);
  });

  it('every house you can fly into has a balloon in its cellar and one upstairs (the bakery: in the shop and upstairs)', () => {
    const { layout } = townWorld();
    for (const [name, { cellar }] of Object.entries(HOUSE_PLANS)) {
      const b = layout.buildings.find((h) => h.name === name)!;
      const zones = interiorZones({ ...layout, buildings: [b] });
      const storeys = spots.filter((s) => s.inside && isInside(zones, s)).map((s) => Math.floor((s.y - b.place!.y) / 3.2));
      expect(storeys, name).toContain(1);
      expect(storeys, name).toContain(cellar ? -1 : 0);
    }
  });

  it('every spot has room, is out of the leaves and the traffic, and can be reached', () => {
    const { world, layout } = townWorld();
    expect(checkSpots(spots, world, interiorZones(layout), villageRoute())).toEqual([]);
  });

  it('the hint for a balloon in a house leads in through its door, from all round it', () => {
    const { world, layout } = townWorld();
    const zones = interiorZones(layout);
    const touched: Contact[] = [];
    const clear = (a: Vec3, b: Vec3, r = 0.08): boolean => {
      const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.15);
      for (let i = 1; i <= n; i++) {
        const q = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n };
        if (world.sphereContacts(q, r, touched, false)) return false;
      }
      return true;
    };
    let seenOnce = 0;
    for (const s of spots.filter((q) => q.inside)) {
      const way = [...s.via!.map(([x, y, z]) => ({ x, y, z })), { x: s.x, y: s.y, z: s.z }];
      for (let k = 0; k < 24; k++) {
        const p = { x: way[0].x + Math.cos(k) * (2 + k), y: way[0].y + (k % 4) * 1.5, z: way[0].z + Math.sin(k) * (2 + k) };
        if (isInside(zones, p) || world.sphereContacts(p, 0.2, touched, false)) continue;
        const { line, seen } = hintWay(p, way, clear);
        expect(line.at(-1)).toEqual(way.at(-1));
        // (from where none of the way can be reached in a straight line, it goes to where the way starts)
        if (!seen) expect(line[1]).toEqual(way[0]);
        else seenOnce++;
        for (let i = seen ? 0 : 1; i + 1 < line.length; i++) expect(clear(line[i], line[i + 1], 0.07), `${s.name} from ${k}, part ${i}`).toBe(true);
      }
    }
    expect(seenOnce).toBeGreaterThan(100);
  });

  it('spots are in the village, not out at the farms', () => {
    for (const s of spots) {
      expect(Math.abs(s.x - 25)).toBeLessThan(185);
      expect(Math.abs(s.z + 20)).toBeLessThan(140);
    }
  });
});
