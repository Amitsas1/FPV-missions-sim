import { box } from '../collision';
import { type Built, addBox, addRamp, addWall } from './built';
import { CAR_PAINT, type CarKind, addCar } from './cars';
import type { BuildingSpec } from './layout';

/** Garage colours (all concrete; the cars are the village's cars, cars.ts). */
export const GARAGE_COLOURS = {
  concrete: 0xaaa69f,
  column: 0xbab6ae,
  parapet: 0xbab6ae, // same as the columns: their faces meet the parapets
  ramp: 0x9e9a93,
  floor: 0x8f8b85,
};
const { concrete: CONCRETE, column: COLUMN, parapet: PARAPET, ramp: RAMP, floor: FLOOR } = GARAGE_COLOURS;
/** The cars parked in the garage, in turn (all short enough for a bay). */
const GARAGE_CARS: CarKind[] = ['sedan', 'hatchback', 'van', 'hatchback', 'sedan'];

/** Garage sizes, metres. */
export const GARAGE = {
  level: 3,
  slab: 0.3,
  parapet: 1.0,
  column: 0.5,
  bay: 7.5,
  ramp: { width: 3.5, length: 12, fromFront: 7, fromSide: 2 },
};

/** Ramp `k` (from level k to k + 1): west side for even k, east for odd; even ones climb to the south. */
export function garageRamp(spec: BuildingSpec, k: number): { x0: number; x1: number; z0: number; z1: number; climbsSouth: boolean } {
  const r = GARAGE.ramp;
  const west = k % 2 === 0;
  const x0 = west ? spec.x0 + r.fromSide : spec.x1 - r.fromSide - r.width;
  const z0 = spec.z0 + r.fromFront;
  return { x0, x1: x0 + r.width, z0, z1: z0 + r.length, climbsSouth: west };
}

/**
 * A multi-storey car park: open sides, a concrete deck every 3 m with a
 * low wall round the edge, a grid of columns, and a ramp up to each level
 * through a hole in the deck above. The top deck is open to the sky.
 * The entrance faces north (the Main road side).
 */
export function garageParts(spec: BuildingSpec, out: Built): void {
  const g = GARAGE;
  const levels = spec.floors; // decks above the ground
  const { x0, x1, z0, z1 } = spec;
  const roofY = levels * g.level;

  // a darker floor on the ground level (drawn only: the ground is what you land on)
  addBox(out, box(x0, -0.05, z0, x1, 0.025, z1), FLOOR, false);

  for (let k = 1; k <= levels; k++) {
    const y = k * g.level;
    const below = garageRamp(spec, k - 1);
    addWall(out, {
      s: 0,
      t: 2,
      d: 1,
      outer: { s0: x0, s1: x1, t0: z0, t1: z1 },
      holes: [{ s0: below.x0, s1: below.x1, t0: below.z0, t1: below.z1 }],
      d0: y - g.slab,
      d1: y,
      colour: CONCRETE,
    });
    // low walls round the edge of every deck
    const p = 0.2;
    const top = y + g.parapet;
    addBox(out, box(x0, y, z0, x1, top, z0 + p), PARAPET);
    addBox(out, box(x0, y, z1 - p, x1, top, z1), PARAPET);
    addBox(out, box(x0, y, z0 + p, x0 + p, top, z1 - p), PARAPET);
    addBox(out, box(x1 - p, y, z0 + p, x1, top, z1 - p), PARAPET);
  }

  // ramps
  for (let k = 0; k < levels; k++) {
    const r = garageRamp(spec, k);
    const lo = k * g.level;
    const hi = lo + g.level;
    addRamp(out, { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, yz0: r.climbsSouth ? lo : hi, yz1: r.climbsSouth ? hi : lo, thickness: g.slab, colour: RAMP });
  }

  // columns on a grid, through every deck
  const c = g.column;
  const nx = Math.round((x1 - x0 - c) / g.bay);
  const nz = Math.round((z1 - z0 - c) / g.bay);
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= nz; j++) {
      const cx = x0 + c / 2 + ((x1 - x0 - c) * i) / nx;
      const cz = z0 + c / 2 + ((z1 - z0 - c) * j) / nz;
      addBox(out, box(cx - c / 2, 0, cz - c / 2, cx + c / 2, roofY, cz + c / 2), COLUMN);
    }
  }

  // parked cars along the south side of each deck below the roof (bays between the columns)
  let n = 0;
  for (let k = 0; k < levels; k++) {
    const y = k * g.level;
    for (let i = 0; i < nx; i++) {
      const bx0 = x0 + c + ((x1 - x0 - c) * i) / nx;
      const bx1 = x0 + ((x1 - x0 - c) * (i + 1)) / nx;
      for (const half of [0, 1]) {
        if ((i + half + k) % 3 === 0) continue; // some empty spaces
        const w = (bx1 - bx0) / 2;
        const cx = bx0 + w * half + w / 2;
        const m = n++;
        // nose in or nose out
        addCar(out, GARAGE_CARS[m % GARAGE_CARS.length], CAR_PAINT[(m * 7) % CAR_PAINT.length], cx, y, z1 - 2.85, m % 3 === 1 ? 0 : 2);
      }
    }
  }
}
