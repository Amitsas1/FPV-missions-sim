import { describe, expect, it } from 'vitest';
import { buildBuilding } from './buildingGen';
import { createVillage } from './layout';

describe('the marks furniture leaves on the floor', () => {
  const houses = createVillage()
    .layout.buildings.filter((b) => b.kind === 'shell')
    .map((spec) => ({ spec, built: buildBuilding(spec) }))
    .filter((h) => h.built.rooms);

  it('has some in every house, inside it, each on something solid', () => {
    expect(houses.length).toBe(5);
    for (const { spec, built } of houses) {
      const feet = built.rooms?.feet ?? [];
      expect(feet.length, spec.name).toBeGreaterThan(40);
      const solids = built.parts.filter((p) => p.solid).map((p) => p.b);
      for (const [x0, x1, z0, z1, y] of feet) {
        expect(x0 <= x1 && z0 <= z1 && x0 > spec.x0 && x1 < spec.x1 && z0 > spec.z0 && z1 < spec.z1, `${spec.name}: ${[x0, x1, z0, z1]}`).toBe(true);
        const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
        const floor = solids.some((b) => Math.abs(b.max.y - y) < 0.02 && x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z);
        expect(floor, `${spec.name}: no floor under ${[x, y, z]}`).toBe(true);
      }
    }
  });

  it('puts one under each leg of a chair', () => {
    for (const { spec, built } of houses) {
      for (const m of built.models.filter((q) => q.kind === 'chair')) {
        const { min, max } = m.box;
        const mine = (built.rooms?.feet ?? []).filter(([x0, x1, z0, z1, y]) => x0 > min.x && x1 < max.x && z0 > min.z && z1 < max.z && Math.abs(y - min.y) < 1e-6);
        expect(mine.length, spec.name).toBe(4);
        // the front legs stand wider apart than the back ones
        const mid = { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 };
        const out = [Math.sin(m.yaw), Math.cos(m.yaw)];
        const wide = (front: boolean): number => {
          const two = mine.filter(([x0, x1, z0, z1]) => ((x0 + x1) / 2 - mid.x) * out[0] + ((z0 + z1) / 2 - mid.z) * out[1] > 0 === front);
          return Math.hypot(two[0][0] - two[1][0], two[0][2] - two[1][2]);
        };
        expect(wide(true)).toBeGreaterThan(wide(false));
      }
    }
  });
});
