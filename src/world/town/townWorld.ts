import { type Yard, yards } from './yards';
import { CollisionWorld, Foliage, type SoftZone } from '../collision';
import type { Terrain } from '../terrain';
import { type TownPiece, townPieces } from './buildingGen';
import { createClutter } from './clutter';
import { createVillage, type TownLayout } from './layout';
import { placeBox, placePoint } from './place';
import { canopyOf, type Tree, trunkOf } from './trees';

export interface TownWorld {
  layout: TownLayout;
  land: Terrain;
  trees: Tree[];
  /** Every building and the clutter, each with where it stands. */
  pieces: TownPiece[];
  courts: Yard[];
  /** What is solid (buildings, clutter, tree trunks) and soft (leaves, wires): no traffic. */
  world: CollisionWorld;
  /** The most anything stands above the land under it (the bell tower). */
  tallest: number;
}

let cached: TownWorld | null = null;

/** The village's collision world, without anything drawn (made once). */
export function townWorld(): TownWorld {
  if (cached) return cached;
  const { layout, land, trees } = createVillage();
  // each building in its own coordinates, turned and raised onto its plot; then the clutter
  const clutter = createClutter();
  const courts = yards(layout, land, trees, clutter.spots);
  const pieces = [...townPieces(layout), ...clutter.pieces, ...courts];
  // wires and washing lines are soft, like leaves
  const soft: SoftZone[] = trees.map(canopyOf);
  for (const { built, place } of pieces) {
    for (const w of built.wires) {
      const pts = w.points.map((p) => placePoint(place, p[0], p[1], p[2]));
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i], pts[i + 1]];
        soft.push({ x: a[0], y: a[1], z: a[2], rx: w.radius, ry: w.radius, to: { x: b[0], y: b[1], z: b[2] } });
      }
    }
  }
  const parts = pieces.flatMap(({ built, place }) => built.parts.map((p) => ({ ...p, b: placeBox(p.b, place) })));
  const solids = parts.filter((p) => p.solid).map((p) => p.b);
  let tallest = 0;
  for (const { b } of parts) {
    // a turned box is in its building's coordinates: measure from the building's own spot
    const x = b.turn ? b.turn.x : (b.min.x + b.max.x) / 2;
    const z = b.turn ? b.turn.z : (b.min.z + b.max.z) / 2;
    tallest = Math.max(tallest, b.max.y - land.height(x, z));
  }
  for (const t of trees) {
    const b = trunkOf(t);
    if (b) solids.push(b);
  }
  const world = new CollisionWorld(solids, 0, 8, land);
  world.foliage = new Foliage(soft);
  cached = { layout, land, trees, pieces, courts, world, tallest };
  return cached;
}
