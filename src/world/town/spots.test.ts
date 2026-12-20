import { describe, expect, it } from 'vitest';
import { parseSpots } from '../../game/balloons';
import { interiorZones } from '../zones';
import { checkSpots } from './spotCheck';
import { townWorld } from './townWorld';
import { villageRoute } from './traffic';
import raw from '../../../public/missions/balloons.json?raw';

const spots = parseSpots(JSON.parse(raw));

describe('balloon spots in the village', () => {
  it('has enough spots: plenty outside, and inside the café, garage, bell tower and assembly hall', () => {
    const inside = spots.filter((s) => s.inside);
    expect(spots.length - inside.length).toBeGreaterThanOrEqual(24);
    expect(inside.length).toBeGreaterThanOrEqual(8);
    for (const b of ['Café', 'Parking garage', 'Bell tower', 'Assembly hall']) expect(inside.some((s) => s.name?.includes(b))).toBe(true);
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
