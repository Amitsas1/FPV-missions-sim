import { Noise2D } from '../world/noise';
import type { Terrain } from '../world/terrain';
import { type TownLayout, footprintOf } from '../world/town/layout';
import { SQUARE_HALF } from '../world/town/roads';
import { Buildings, random, type Tree } from '../world/town/trees';

/** How far from the village's centre shrubs grow, metres. */
const RANGE = 620;

/**
 * Knee-high wild shrubs and flowering broom, as they grow where nobody
 * mows: along the feet and tops of the terrace walls, and in patches on
 * waste ground. Only for looks (you can fly through them), so they stay low
 * and clear of roads, doors and the square.
 */
export function shrubs(land: Terrain, layout: TownLayout, max: number): Tree[] {
  const rand = random(2207);
  const wild = new Noise2D(5150);
  const buildings = new Buildings(layout.buildings.map((b) => footprintOf(b)));
  const list: Tree[] = [];
  for (let k = 0; k < max * 14 && list.length < max; k++) {
    const r = Math.sqrt(rand()) * RANGE;
    const a = rand() * Math.PI * 2;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const size = 0.2 + rand() * rand() * 0.42;
    const luck = rand();
    if (Math.abs(x) < SQUARE_HALF + 2 && Math.abs(z) < SQUARE_HALF + 2) continue;
    const y = land.height(x, z);
    let step = 0;
    for (const [dx, dz] of [[1.7, 0], [-1.7, 0], [0, 1.7], [0, -1.7]]) step = Math.max(step, Math.abs(land.height(x + dx, z + dz) - y));
    const wall = Math.min(1, Math.max(0, (step - 0.5) / 0.7));
    const patch = Math.max(0, wild.fbm(x / 46, z / 46, 3) - 0.08) * 2.2;
    if (luck > wall * 0.8 + patch * 0.7) continue;
    if (land.dust(x, z) > 0.5 || land.roadGap(x, z) < 1 + size * 1.4 || buildings.gap(x, z) < 1.3) continue;
    list.push({ kind: 'bush', x, y: land.surface(x, z) - 0.06, z, scale: size, yaw: rand() * Math.PI * 2, shade: 0.8 + rand() * 0.35 });
  }
  // (afterwards, so the others stay where they are)
  return list.filter((s) => !land.pitAt(s.x, s.z, 0.8));
}
