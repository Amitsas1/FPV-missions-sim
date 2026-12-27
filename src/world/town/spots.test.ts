import { describe, expect, it } from 'vitest';
import { parseSpots } from '../../game/balloons';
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

  it('spots are in the village, not out at the farms', () => {
    for (const s of spots) {
      expect(Math.abs(s.x - 25)).toBeLessThan(185);
      expect(Math.abs(s.z + 20)).toBeLessThan(140);
    }
  });
});
