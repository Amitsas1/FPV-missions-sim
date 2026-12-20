import { Noise2D } from '../world/noise';
import type { Terrain } from '../world/terrain';

/**
 * One square piece of the land as plain arrays (no Three.js, so a
 * background worker can build it): a grid of CHUNK_CELLS × CHUNK_CELLS
 * squares, plus a "skirt" hanging down round the edge that hides gaps
 * where it meets a neighbour drawn with bigger squares.
 */
export const CHUNK_CELLS = 32;

export interface ChunkData {
  positions: Float32Array;
  normals: Float32Array;
  /** Grass colour (linear RGB) for each corner. */
  colours: Float32Array;
  /** 0 = flat grass, 1 = steep terrace wall (stone). */
  wall: Float32Array;
  /** 0 = grass, 1 = bare earth. */
  earth: Float32Array;
}

const N = CHUNK_CELLS;
const GRID = (N + 1) * (N + 1);
const RING = 4 * N;

/** sRGB hex colour to linear RGB, like the renderer works in. */
function linear(hex: number): [number, number, number] {
  const c = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
}

/** Early summer colours of the terraces (photo 10), and the dusty earth by roads and houses. */
const LUSH = linear(0x54613b);
const SPRING = linear(0x8e8856);
const DRY = linear(0xb8a175);
const EARTH = linear(0x937e68);

/** Index of the i-th corner round the edge (counter-clockwise from the corner at x0, z0). */
function ringCorner(k: number): number {
  if (k < N) return k; // along z0, x increasing
  if (k < 2 * N) return (k - N) * (N + 1) + N; // along x1, z increasing
  if (k < 3 * N) return N * (N + 1) + (N - (k - 2 * N)); // along z1, x decreasing
  return (N - (k - 3 * N)) * (N + 1); // along x0, z decreasing
}

let sharedIndex: Uint32Array | null = null;

/** The triangles of every chunk (they all share the same layout). */
export function chunkIndex(): Uint32Array {
  if (sharedIndex) return sharedIndex;
  const idx: number[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const v00 = j * (N + 1) + i;
      const v10 = v00 + 1;
      const v01 = v00 + N + 1;
      const v11 = v01 + 1;
      // split along the diagonal from (i, j+1) to (i+1, j), like Terrain.surface
      idx.push(v00, v01, v10, v11, v10, v01);
    }
  }
  // the skirt: each edge segment joined to the copy hanging below it, both sides drawn
  for (let k = 0; k < RING; k++) {
    const a = ringCorner(k);
    const b = ringCorner((k + 1) % RING);
    const a2 = GRID + k;
    const b2 = GRID + ((k + 1) % RING);
    idx.push(a, a2, b, b, a2, b2);
    idx.push(a, b, a2, b, b2, a2);
  }
  sharedIndex = new Uint32Array(idx);
  return sharedIndex;
}

const tintNoise = new Noise2D(4242);

/** Builds the piece of land from (x0, z0), `size` metres square. */
export function buildChunk(land: Terrain, x0: number, z0: number, size: number): ChunkData {
  const step = size / N;
  // heights with one extra ring all round, for the normals
  const W = N + 3;
  const h = new Float32Array(W * W);
  for (let j = 0; j < W; j++) {
    for (let i = 0; i < W; i++) h[j * W + i] = land.height(x0 + (i - 1) * step, z0 + (j - 1) * step);
  }
  const total = GRID + RING;
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const colours = new Float32Array(total * 3);
  const wall = new Float32Array(total);
  const earthW = new Float32Array(total);
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const v = j * (N + 1) + i;
      const x = x0 + i * step;
      const z = z0 + j * step;
      const c = (j + 1) * W + (i + 1);
      const y = h[c];
      positions[v * 3] = x;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z;
      let nx = (h[c - 1] - h[c + 1]) / (2 * step);
      let nz = (h[c - W] - h[c + W]) / (2 * step);
      let ny = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      normals[v * 3] = nx;
      normals[v * 3 + 1] = ny;
      normals[v * 3 + 2] = nz;
      // steep = a stone terrace wall
      wall[v] = Math.min(1, Math.max(0, (0.88 - ny) / 0.2));
      // patchy grass: lush and spring green, dry patches, earth by the roads
      const g = 0.5 + 0.5 * tintNoise.fbm(x / 70, z / 70, 2);
      const dry = Math.max(0, tintNoise.fbm(x / 260 + 50, z / 260, 2)) * 1.4;
      const earth = Math.min(1, Math.max(land.dust(x, z), Math.max(0, tintNoise.get(x / 23 - 9, z / 23) - 0.45) * 1.6));
      earthW[v] = earth;
      for (let k = 0; k < 3; k++) {
        let col = LUSH[k] + (SPRING[k] - LUSH[k]) * g;
        col += (DRY[k] - col) * Math.min(1, dry);
        col += (EARTH[k] - col) * earth;
        colours[v * 3 + k] = col;
      }
    }
  }
  // the skirt hangs a few metres below the edge
  const drop = 2 + step * 1.5;
  for (let k = 0; k < RING; k++) {
    const src = ringCorner(k);
    const v = GRID + k;
    positions[v * 3] = positions[src * 3];
    positions[v * 3 + 1] = positions[src * 3 + 1] - drop;
    positions[v * 3 + 2] = positions[src * 3 + 2];
    for (let q = 0; q < 3; q++) {
      normals[v * 3 + q] = normals[src * 3 + q];
      colours[v * 3 + q] = colours[src * 3 + q];
    }
    wall[v] = wall[src];
    earthW[v] = earthW[src];
  }
  return { positions, normals, colours, wall, earth: earthW };
}
