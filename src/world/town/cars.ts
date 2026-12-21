import { box } from '../collision';
import type { Built } from './built';

/** Vehicle dimensions shared by rendering, parking and collision. */
export type CarKind = 'hatchback' | 'sedan' | 'pickup' | 'van';

export const CAR_KINDS: readonly CarKind[] = ['hatchback', 'sedan', 'pickup', 'van'];

/** Faded paint: mostly white and silver, a few old reds, blues, greens and beiges. */
export const CAR_PAINT = [0xe6e3dc, 0xe9e7e2, 0xb6b9bb, 0xa9adb0, 0x8f3a31, 0x2e3b50, 0xc4b08a, 0x5b6b52, 0x6b6e70, 0x8ea3b2, 0xd9cfa8] as const;
/** Windows, tyres, bumpers, lights and number plates. */
export const CAR_TRIM = { glass: 0x39454b, tyre: 0x1f1f1f, bumper: 0x34363a, front: 0xf2f0e6, rear: 0x9a1f1a, plate: 0xd6c397, bed: 0x2b2a28 } as const;

interface CarShape {
  /** Length and width, metres. */
  L: number;
  W: number;
  /** The body's side outline as (z, y) points round the edge, front at +z (convex). */
  body: number[][];
  /** The cabin's side outline (convex), starting with its bottom-front corner and going up over the roof. */
  cabin: number[][];
  /** For each cabin edge (from point i to i+1): glass, paint, or not drawn (the edge sitting on the body). */
  cabinEdges: ('glass' | 'paint' | null)[];
  /** Side windows, as (z, y) outlines. */
  windows: number[][][];
  wheelR: number;
  /** Where the axles are along the car. */
  axles: [number, number];
  /** A pickup's open load bed: from z0 to z1 on top of the body. */
  bed?: [number, number];
}

export const SHAPES: Record<CarKind, CarShape> = {
  hatchback: {
    L: 3.8,
    W: 1.66,
    body: [[-1.9, 0.26], [1.9, 0.26], [1.93, 0.52], [1.72, 0.8], [0.55, 0.9], [-1.86, 0.93], [-1.93, 0.6]],
    cabin: [[0.55, 0.89], [-0.3, 1.43], [-1.55, 1.45], [-1.88, 0.92]],
    cabinEdges: ['glass', 'paint', 'glass', null],
    windows: [[[0.32, 0.97], [-0.32, 1.37], [-0.85, 1.38], [-0.85, 0.97]], [[-0.95, 0.97], [-0.95, 1.38], [-1.5, 1.39], [-1.75, 0.98]]],
    wheelR: 0.29,
    axles: [-1.25, 1.25],
  },
  sedan: {
    L: 4.4,
    W: 1.72,
    body: [[-2.2, 0.27], [2.2, 0.27], [2.23, 0.54], [2.0, 0.79], [0.75, 0.88], [-1.95, 0.93], [-2.22, 0.62]],
    cabin: [[0.75, 0.87], [-0.05, 1.42], [-1.1, 1.43], [-1.85, 0.92]],
    cabinEdges: ['glass', 'paint', 'glass', null],
    windows: [[[0.52, 0.96], [-0.07, 1.36], [-0.45, 1.37], [-0.45, 0.96]], [[-0.55, 0.96], [-0.55, 1.37], [-1.05, 1.37], [-1.55, 0.97]]],
    wheelR: 0.3,
    axles: [-1.4, 1.35],
  },
  pickup: {
    L: 4.9,
    W: 1.78,
    body: [[-2.45, 0.38], [2.45, 0.38], [2.48, 0.72], [2.3, 0.98], [1.0, 1.06], [-2.42, 1.07], [-2.47, 0.74]],
    cabin: [[1.0, 1.05], [0.35, 1.76], [-0.55, 1.77], [-0.62, 1.06]],
    cabinEdges: ['glass', 'paint', 'glass', null],
    windows: [[[0.82, 1.13], [0.33, 1.7], [-0.45, 1.7], [-0.45, 1.13]]],
    wheelR: 0.36,
    axles: [-1.6, 1.55],
    bed: [-2.32, -0.72],
  },
  van: {
    L: 4.5,
    W: 1.8,
    body: [[-2.25, 0.3], [2.25, 0.3], [2.28, 0.6], [2.12, 0.92], [1.9, 0.98], [-2.25, 1.0], [-2.28, 0.62]],
    cabin: [[1.9, 0.97], [1.15, 1.95], [-2.17, 1.97], [-2.27, 0.99]],
    cabinEdges: ['glass', 'paint', 'paint', null],
    windows: [[[1.7, 1.07], [1.12, 1.84], [0.55, 1.84], [0.55, 1.07]]],
    wheelR: 0.3,
    axles: [-1.45, 1.45],
  },
};

/** A car's length, width and height, metres. */
export function carSize(kind: CarKind): [number, number, number] {
  const s = SHAPES[kind];
  return [s.L, s.W, Math.max(...s.cabin.map((p) => p[1]))];
}

/**
 * Add a car to `out`, standing on y at (x, z), its front facing +z turned by
 * `quarter` quarter turns to the left (0: +z, 1: +x, 2: -z, 3: -x).
 */
export function addCar(out: Built, kind: CarKind, paint: number, x: number, y: number, z: number, quarter = 0): void {
  const s = SHAPES[kind];
  const q = ((quarter % 4) + 4) % 4;
  // a point in the car's own frame (x across, z along) into out's frame
  const P = (lx: number, ly: number, lz: number): number[] => {
    const [a, b] = q === 0 ? [lx, lz] : q === 1 ? [lz, -lx] : q === 2 ? [-lx, -lz] : [-lz, lx];
    return [x + a, y + ly, z + b];
  };
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    const a = P(x0, y0, z0);
    const b = P(x1, y1, z1);
    out.parts.push({ b: box(Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2]), Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])), colour: paint, solid: true, drawn: false });
  };
  (out.cars ??= []).push({kind,paint,x,y,z,yaw:q*Math.PI/2});
  const hw = s.W/2;
  const y1 = carSize(kind)[2];
  // solid: the body (down to the ground: no flying under a parked car) and the cabin
  const bodyTop = Math.max(...s.body.map((p) => p[1]));
  solid(-hw, 0, -s.L / 2, hw, bodyTop, s.L / 2);
  const cz = s.cabin.map((p) => p[0]);
  solid(-hw + 0.05, bodyTop, Math.min(...cz), hw - 0.05, y1, Math.max(...cz));
}
