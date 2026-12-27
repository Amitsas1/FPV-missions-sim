import { describe, expect, it } from 'vitest';
import { Frame } from '../world/town/frame';
import { HOUSE_PLANS } from '../world/town/housePlans';
import { type BuildingSpec, createVillage } from '../world/town/layout';
import { LEAF, buildChunk } from './terrainChunk';

const { layout, land } = createVillage();

/** The drawn ground's height every quarter of a metre over one piece of land, walls and their ledges included. */
function drawn(x0: number, z0: number): (x: number, z: number) => number {
  const { positions: P, index } = buildChunk(land, x0, z0, LEAF);
  const R = 4;
  const n = LEAF * R;
  const top = new Float64Array(n * n).fill(-Infinity);
  const I = index as Uint32Array;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [P[I[t + k] * 3] - x0, P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2] - z0]);
    const det = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    if (Math.abs(det) < 1e-7) continue;
    const from = (k: number): number => Math.max(0, Math.ceil(Math.min(a[k], b[k], c[k]) * R - 0.5));
    const to = (k: number): number => Math.min(n - 1, Math.floor(Math.max(a[k], b[k], c[k]) * R - 0.5));
    for (let j = from(2); j <= to(2); j++) {
      for (let i = from(0); i <= to(0); i++) {
        const [x, z] = [(i + 0.5) / R - a[0], (j + 0.5) / R - a[2]];
        const u = (x * (c[2] - a[2]) - (c[0] - a[0]) * z) / det;
        const v = ((b[0] - a[0]) * z - x * (b[2] - a[2])) / det;
        if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) top[j * n + i] = Math.max(top[j * n + i], a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]));
      }
    }
  }
  return (x, z) => top[Math.floor((z - z0) * R) * n + Math.floor((x - x0) * R)];
}

describe('the ground behind the walls that hold up a plot', () => {
  it('is closed: the yards of the houses you can fly into have next to no pits that are only drawn', () => {
    let [spots, open] = [0, 0];
    const pieces = new Map<string, ReturnType<typeof drawn>>();
    for (const name of Object.keys(HOUSE_PLANS)) {
      const spec = layout.buildings.find((b) => b.name === name) as BuildingSpec;
      const f = new Frame(spec);
      for (let a = -3; a <= f.W + 3; a += 0.25) {
        for (let b = -4; b <= f.D + 3; b += 0.25) {
          if (a > -0.3 && a < f.W + 0.3 && b > -0.3 && b < f.D + 0.3) continue; // under the house
          const [px, , pz] = f.point(a, b, 0);
          // (the middle of the quarter metre it is in)
          const [x, z] = [px, pz].map((v) => (Math.floor(v * 4) + 0.5) / 4);
          if (land.gap(x, z) > -0.3 || land.pitAt(x, z, 0.8)) continue;
          const [x0, z0] = [x, z].map((v) => Math.floor(v / LEAF) * LEAF);
          const key = `${x0},${z0}`;
          if (!pieces.has(key)) pieces.set(key, drawn(x0, z0));
          spots++;
          if (land.surface(x, z) - pieces.get(key)!(x, z) > 0.3) open++;
        }
      }
    }
    // (a few spots right behind a wall's end stay open; it was once one in thirty)
    expect(spots).toBeGreaterThan(3000);
    expect(open / spots).toBeLessThan(0.005);
  });
});
