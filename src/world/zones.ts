import { type AABB, box, toLocal } from './collision';
import { OPENINGS } from './town/buildingGen';
import { CELLAR, housePits } from './town/cellar';
import { GARAGE } from './town/garage';
import { floorFrame, openRooms } from './town/openRooms';
import { ceilingOf } from './town/openHouse';
import type { TownLayout } from './town/layout';
import { placeBox } from './town/place';

/**
 * Indoor spaces: the inside of every building you can fly into (rooms,
 * the bell tower's shaft, the covered garage decks). Used to darken
 * indoor surfaces when the town is built, and for the camera's
 * auto-exposure while flying.
 */
export function interiorZones(layout: TownLayout): AABB[] {
  const zones: AABB[] = [];
  for (const b of layout.buildings) {
    const h = b.floors * b.floorHeight;
    let z: AABB | null = null;
    if (b.kind === 'shell') {
      const t = OPENINGS.wall;
      z = box(b.x0 + t, 0, b.z0 + t, b.x1 - t, h - 0.3, b.z1 - t);
    } else if (b.kind === 'tower') {
      const t = 0.5;
      z = box(b.x0 + t, 0, b.z0 + t, b.x1 - t, h - 0.4, b.z1 - t);
    } else if (b.kind === 'garage') {
      // everything under the top deck (the top deck is open to the sky)
      z = box(b.x0, 0, b.z0, b.x1, b.floors * GARAGE.level - GARAGE.slab, b.z1);
    }
    if (z) zones.push(placeBox(z, b.place));
    for (const { floor, area } of openRooms(b)) {
      const f = floorFrame(b, floor);
      zones.push(placeBox(f.box(area.s0, area.s1, area.t0, area.t1, floor * b.floorHeight, ceilingOf(b, floor)), b.place));
    }
    if (b.cellar) {
      const e = CELLAR.wall;
      zones.push(placeBox(box(b.x0 + e, b.cellar.floor, b.z0 + e, b.x0 + b.cellar.a1, 0, b.z0 + e + CELLAR.depth), b.place));
    }
  }
  return zones;
}

/** The open ways down to the cellars' doors: outdoors, but too narrow for the bots to fly. */
export function cellarWays(layout: TownLayout): AABB[] {
  return layout.buildings.flatMap((b) => {
    if (!b.cellar) return [];
    const way = housePits(b, 0).at(-1)!;
    return [placeBox(box(way.x0, way.y, way.z0, way.x1, 0, way.z1), b.place)];
  });
}

/** Is point p inside any of the zones? */
export function isInside(zones: readonly AABB[], p: { x: number; y: number; z: number }): boolean {
  for (const z of zones) {
    let x = p.x;
    let zz = p.z;
    if (z.turn) ({ x, z: zz } = toLocal(z.turn, p.x, p.z));
    if (x > z.min.x && x < z.max.x && p.y > z.min.y && p.y < z.max.y && zz > z.min.z && zz < z.max.z) return true;
  }
  return false;
}

/** How much darker indoor surfaces are drawn (the sky light does not reach in). */
export const INDOOR_SHADE = 0.6;
/** Ceilings are lit by light bouncing off the floor, so they are darkened less. */
export const CEILING_SHADE = 0.8;

/**
 * Brightness factor for a face of the town: faces that look into a room
 * are darker. A face counts as indoors when a point just in front of it is
 * inside, so the outside of a wall stays bright and its inside goes dark.
 */
export function faceShade(zones: readonly AABB[], centre: readonly number[], normal: readonly number[]): number {
  const p = { x: centre[0] + normal[0] * 0.05, y: centre[1] + normal[1] * 0.05, z: centre[2] + normal[2] * 0.05 };
  if (!isInside(zones, p)) return 1;
  return normal[1] < -0.5 ? CEILING_SHADE : INDOOR_SHADE;
}

/** The camera's exposure outdoors and indoors, and how fast it adjusts. */
export const EXPOSURE = { outside: 1, inside: 1.6, seconds: 0.6 };

/**
 * Auto-exposure, like a real FPV camera: flying into a building, the
 * picture brightens over about half a second; flying out, it darkens again.
 */
export class AutoExposure {
  value = EXPOSURE.outside;

  /** Moves the exposure towards the target for `inside`; returns the new value. */
  update(inside: boolean, dt: number): number {
    const target = inside ? EXPOSURE.inside : EXPOSURE.outside;
    // most of the way (95%) in EXPOSURE.seconds
    const k = 1 - Math.exp((-3 * Math.max(0, dt)) / EXPOSURE.seconds);
    this.value += (target - this.value) * k;
    this.value = Math.min(EXPOSURE.inside, Math.max(EXPOSURE.outside, this.value));
    return this.value;
  }

  /** Jump straight to the right exposure (after a reset). */
  snap(inside: boolean): void {
    this.value = inside ? EXPOSURE.inside : EXPOSURE.outside;
  }
}
