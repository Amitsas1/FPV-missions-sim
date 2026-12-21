import { box } from '../collision';
import { type Built, addPoly } from './built';

/**
 * Small, boxy village cars built in code (no 3D models, so they cost a few
 * hundred triangles each): a hatchback, a saloon, a pickup and a van, in
 * faded colours. Each is a rounded body and a cabin with dark windows, on
 * four wheels, and solid as two boxes (body and cabin).
 */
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

const SHAPES: Record<CarKind, CarShape> = {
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
export function addCar(out: Built, kind: CarKind, paint: number, x: number, y: number, z: number, quarter = 0, moving = false): void {
  const s = SHAPES[kind];
  const q = ((quarter % 4) + 4) % 4;
  // a point in the car's own frame (x across, z along) into out's frame
  const P = (lx: number, ly: number, lz: number): number[] => {
    const [a, b] = q === 0 ? [lx, lz] : q === 1 ? [lz, -lx] : q === 2 ? [-lx, -lz] : [-lz, lx];
    return [x + a, y + ly, z + b];
  };
  const D = (lx: number, ly: number, lz: number): number[] => {
    const p = P(lx, ly, lz);
    return [p[0] - x, p[1] - y, p[2] - z];
  };
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    const a = P(x0, y0, z0);
    const b = P(x1, y1, z1);
    out.parts.push({ b: box(Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2]), Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])), colour: paint, solid: true, drawn: false });
  };
  const poly = (pts: number[][], n: number[], colour: number, detail = false): void => addPoly(out, pts.map((p) => P(p[0], p[1], p[2])), D(n[0], n[1], n[2]), colour, detail);
  const hw = s.W / 2;

  /** An outline (z, y) as a solid slab across the car: both sides and every edge face. */
  const prism = (outline: number[][], half: (y: number) => number, edgeColour: (i: number) => number | null, side: number): void => {
    for (const sx of [-1, 1]) poly(outline.map(([lz, ly]) => [sx * half(ly), ly, lz]), [sx, 0, 0], side);
    for (let i = 0; i < outline.length; i++) {
      const colour = edgeColour(i);
      if (colour === null) continue;
      const [za, ya] = outline[i];
      const [zb, yb] = outline[(i + 1) % outline.length];
      // the edge's outward direction in the side view
      const cz = outline.reduce((t, p) => t + p[0], 0) / outline.length;
      const cy = outline.reduce((t, p) => t + p[1], 0) / outline.length;
      let nz = yb - ya;
      let ny = -(zb - za);
      if (nz * ((za + zb) / 2 - cz) + ny * ((ya + yb) / 2 - cy) < 0) [nz, ny] = [-nz, -ny];
      poly([[-half(ya), ya, za], [half(ya), ya, za], [half(yb), yb, zb], [-half(yb), yb, zb]], [0, ny, nz], colour);
    }
  };

  // the body: rounded at the bumpers and the bonnet; its underside is not drawn
  prism(s.body, () => hw, (i) => (i === 0 ? null : paint), paint);
  // the cabin leans in a little towards the roof
  const y0 = s.cabin[0][1];
  const y1 = Math.max(...s.cabin.map((p) => p[1]));
  const lean = (y: number): number => hw - 0.05 - (0.13 * (y - y0)) / (y1 - y0);
  prism(s.cabin, lean, (i) => (s.cabinEdges[i] === 'glass' ? CAR_TRIM.glass : s.cabinEdges[i] === 'paint' ? paint : null), paint);
  for (const w of s.windows) for (const sx of [-1, 1]) poly(w.map(([lz, ly]) => [sx * (lean(ly) + 0.012), ly, lz]), [sx, 0, 0], CAR_TRIM.glass);

  // Split the glass from the A and C pillars. The trim follows the slant
  // of each window and stays attached as the traffic climbs a slope.
  for (const sx of [-1, 1]) {
    for (const i of [0,2]) {
      if (s.cabinEdges[i] !== 'glass') continue;
      const [za, ya] = s.cabin[i], [zb, yb] = s.cabin[i+1];
      const offset = i === 0 ? 0.009 : -0.009;
      const edge = (z: number, y: number, inset: number) => [sx*(lean(y)-inset), y, z+offset];
      poly([edge(za,ya,0),edge(za,ya,0.084),edge(zb,yb,0.084),edge(zb,yb,0)], [0,1,offset*120], paint, true);
    }
    // Reserve sub-decimetre trim for the small moving fleet.
    if (!moving) continue;
    const x = sx * (hw + 0.008);
    const [front] = s.cabin[0];
    const trim = (z: number, h: number, w: number, t: number) =>
      poly([[x,h,z],[x,h,z+w],[x,h+t,z+w],[x,h+t,z]], [sx,0,0], CAR_TRIM.bumper, true);
    trim(s.axles[0]+s.wheelR, s.wheelR+0.05, s.axles[1]-s.axles[0]-2*s.wheelR, 0.055);
    for (const win of s.windows) trim(win[2][0]+0.045, y0-0.115, 0.16, 0.033);
    const a = front - 0.33;
    const mirror = (u: number, h: number, z: number) => [sx*(hw+u), y0+h, a+z];
    poly([mirror(-0.08,0.05,0),mirror(0.16,0.055,0),mirror(0.13,0.18,0),mirror(-0.06,0.15,0)], [0,0,-1], CAR_TRIM.bumper, true);
    poly([mirror(-0.08,0.05,0),mirror(0.16,0.055,0),mirror(0.13,0.18,0),mirror(-0.06,0.15,0)], [0,0,1], paint, true);
    poly([mirror(-0.06,0.15,0),mirror(0.13,0.18,0),mirror(0.1,0.12,0.095),mirror(-0.08,0.11,0.09)], [0,1,0], paint, true);
  }

  // a pickup's load bed: dark inside, seen from above
  if (s.bed) {
    const top = s.body[5][1]; // the flat top behind the cab
    poly([[-hw + 0.08, top + 0.006, s.bed[0]], [hw - 0.08, top + 0.006, s.bed[0]], [hw - 0.08, top + 0.006, s.bed[1]], [-hw + 0.08, top + 0.006, s.bed[1]]], [0, 1, 0], CAR_TRIM.bed);
  }

  // wheels: eight-sided, the outer face and the tread (with the small details: they need no shadow of their own)
  for (const az of s.axles) {
    for (const sx of [-1, 1]) {
      const xo = sx * (hw + 0.012);
      const xi = sx * (hw - 0.23);
      const ring = Array.from({ length: 8 }, (_, k) => {
        const a = ((k + 0.5) / 8) * Math.PI * 2;
        return [Math.cos(a) * s.wheelR, s.wheelR + Math.sin(a) * s.wheelR];
      });
      poly(ring.map(([dz, ly]) => [xo, ly, az + dz]), [sx, 0, 0], CAR_TRIM.tyre, true);
      poly(ring.map(([dz, ly]) => [xo + sx * 0.007, s.wheelR + (ly - s.wheelR) * 0.57, az + dz * 0.57]), [sx, 0, 0], CAR_PAINT[3], true);
      for (let k = 0; k < 8; k++) {
        const [za, ya] = ring[k];
        const [zb, yb] = ring[(k + 1) % 8];
        poly([[xo, ya, az + za], [xi, ya, az + za], [xi, yb, az + zb], [xo, yb, az + zb]], [0, (ya + yb) / 2 - s.wheelR, (za + zb) / 2], CAR_TRIM.tyre, true);
      }
    }
  }

  // bumpers, lights and number plates (small: in the details mesh)
  // Place trim outside the furthest bumper, even on the van.
  const front = Math.max(...s.body.map(([z]) => z)) + 0.008;
  const rear = Math.min(...s.body.map(([z]) => z)) - 0.008;
  const yb = s.body[0][1];
  for (const [z, nz] of [[front, 1], [rear, -1]] as const) {
    poly([[-hw + 0.04, yb, z], [hw - 0.04, yb, z], [hw - 0.04, yb + 0.14, z], [-hw + 0.04, yb + 0.14, z]], [0, 0, nz], CAR_TRIM.bumper, true);
    poly([[-0.22, yb + 0.16, z], [0.22, yb + 0.16, z], [0.22, yb + 0.28, z], [-0.22, yb + 0.28, z]], [0, 0, nz], CAR_TRIM.plate, true);
    const rim = z + nz*0.008;
    poly([[-0.18,yb+0.205,rim],[0.18,yb+0.205,rim],[0.18,yb+0.238,rim],[-0.18,yb+0.238,rim]], [0,0,nz], CAR_TRIM.bumper, true);
    if (nz > 0) {
      poly([[-0.35,yb+0.31,z],[0.35,yb+0.31,z],[0.39,yb+0.43,z],[-0.39,yb+0.43,z]], [0,0,nz], CAR_TRIM.bumper, true);
    }
    const light = nz > 0 ? CAR_TRIM.front : CAR_TRIM.rear;
    const ly = nz > 0 ? yb + 0.24 : yb + 0.3;
    for (const sx of [-1, 1]) {
      const a = sx * (hw - 0.12);
      const b = sx * (hw - 0.4);
      poly([[a, ly, z], [b, ly, z], [b, ly + 0.12, z], [a, ly + 0.12, z]], [0, 0, nz], light, true);
    }
  }

  // solid: the body (down to the ground: no flying under a parked car) and the cabin
  const bodyTop = Math.max(...s.body.map((p) => p[1]));
  solid(-hw, 0, -s.L / 2, hw, bodyTop, s.L / 2);
  const cz = s.cabin.map((p) => p[0]);
  solid(-hw + 0.05, bodyTop, Math.min(...cz), hw - 0.05, y1, Math.max(...cz));
}
