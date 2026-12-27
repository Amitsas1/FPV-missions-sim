import { Noise2D } from '../world/noise';
import { TERRAIN, type Terrain } from '../world/terrain';
import { digPits } from './pits';
import { TUCK, type WallStrips, terraceWalls } from './terraceWalls';

/**
 * One square piece of the land as plain arrays (no Three.js, so a
 * background worker can build it): a grid of squares, plus a "skirt" hanging
 * down round the edge that hides gaps where it meets a neighbour drawn with
 * bigger squares. The smallest pieces have 1 m squares and real drystone
 * walls along the terraces; on bigger ones the walls are only painted.
 */
export const LEAF = 64;

/** Squares along each side of a piece `size` metres wide. */
export const cellsOf = (size: number): number => (size <= LEAF ? LEAF : 32);

export interface ChunkData {
  positions: Float32Array;
  normals: Float32Array;
  /** Grass colour (linear RGB) for each corner. */
  colours: Float32Array;
  /** For each corner: 0 = flat grass to 1 = steep bank (stone); 0 = grass to 1 = bare earth. */
  ground: Float32Array;
  /** On the walls: metres along and up, then 1 on stone or 0 on the ledge behind it. */
  laid: Float32Array;
  /** For painted walls: how many terraces up the hill, which way that grows (x, z, per metre), and how strong the wall is. */
  band: Float32Array;
  /** The triangles, if this piece does not share the common ones (it has walls, or holes). */
  index: Uint32Array | null;
}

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
function ringCorner(k: number, N: number): number {
  if (k < N) return k; // along z0, x increasing
  if (k < 2 * N) return (k - N) * (N + 1) + N; // along x1, z increasing
  if (k < 3 * N) return N * (N + 1) + (N - (k - 2 * N)); // along z1, x decreasing
  return (N - (k - 3 * N)) * (N + 1); // along x0, z decreasing
}

const shared = new Map<number, Uint32Array>();

/** The triangles of a piece with N squares a side (without walls). */
export function chunkIndex(N: number): Uint32Array {
  const known = shared.get(N);
  if (known) return known;
  const GRID = (N + 1) * (N + 1);
  const RING = 4 * N;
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
    const a = ringCorner(k, N);
    const b = ringCorner((k + 1) % RING, N);
    const a2 = GRID + k;
    const b2 = GRID + ((k + 1) % RING);
    idx.push(a, a2, b, b, a2, b2);
    idx.push(a, b, a2, b, b2, a2);
  }
  const made = new Uint32Array(idx);
  shared.set(N, made);
  return made;
}

const tintNoise = new Noise2D(4242);

/** What grows (or does not) at (x, z): how bare the earth is, and the grass colour, written to `to` at `at`. */
function grow(land: Terrain, x: number, z: number, to: Float32Array, at: number): number {
  // patchy grass: lush and spring green, dry patches, earth by the roads
  const g = 0.5 + 0.5 * tintNoise.fbm(x / 70, z / 70, 2);
  const dry = Math.max(0, tintNoise.fbm(x / 260 + 50, z / 260, 2)) * 1.4;
  const earth = Math.min(1, Math.max(land.dust(x, z), Math.max(0, tintNoise.get(x / 23 - 9, z / 23) - 0.45) * 1.6));
  for (let k = 0; k < 3; k++) {
    let col = LUSH[k] + (SPRING[k] - LUSH[k]) * g;
    col += (DRY[k] - col) * Math.min(1, dry);
    col += (EARTH[k] - col) * earth;
    to[at + k] = col;
  }
  return earth;
}

/**
 * Which corners of a piece with N squares of 1 m a side lie under one of its walls or the ledge behind it (1), and so
 * can be tucked away. By its edges all count, as the next piece's walls reach over them.
 */
function underWalls({ positions: p, index }: WallStrips, x0: number, z0: number, N: number): Uint8Array {
  const reach = 4;
  const under = new Uint8Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) if (Math.min(i, j, N - i, N - j) < reach) under[j * (N + 1) + i] = 1;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const [ax, az] = [p[a] - x0, p[a + 2] - z0];
    const [bx, bz, cx, cz] = [p[b] - x0 - ax, p[b + 2] - z0 - az, p[c] - x0 - ax, p[c + 2] - z0 - az];
    const area = bx * cz - cx * bz;
    if (Math.abs(area) < 1e-7) continue;
    for (let j = Math.max(0, Math.ceil(az + Math.min(0, bz, cz))); j <= Math.min(N, az + Math.max(0, bz, cz)); j++) {
      for (let i = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx))); i <= Math.min(N, ax + Math.max(0, bx, cx)); i++) {
        const u = ((i - ax) * cz - cx * (j - az)) / area;
        const v = (bx * (j - az) - (i - ax) * bz) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) under[j * (N + 1) + i] = 1;
      }
    }
  }
  return under;
}

/** Is there a wall over corner (i, j), or within `round` corners of it? */
function anyUnder(under: Uint8Array, i: number, j: number, N: number, round: number): boolean {
  for (let b = Math.max(0, j - round); b <= Math.min(N, j + round); b++) for (let a = Math.max(0, i - round); a <= Math.min(N, i + round); a++) if (under[b * (N + 1) + a]) return true;
  return false;
}

/** Builds the piece of land from (x0, z0), `size` metres square. */
export function buildChunk(land: Terrain, x0: number, z0: number, size: number): ChunkData {
  const N = cellsOf(size);
  const GRID = (N + 1) * (N + 1);
  const RING = 4 * N;
  const step = size / N;
  const near = size <= LEAF;
  const H = TERRAIN.terraceStep;
  // heights with two extra rings all round, for the normals; also the hillside before it is cut into terraces
  const W = N + 5;
  const h = new Float32Array(W * W);
  const e = new Float32Array(W * W);
  const levelled = new Float32Array(W * W);
  for (let j = 0; j < W; j++) {
    for (let i = 0; i < W; i++) {
      const c = j * W + i;
      const x = x0 + (i - 2) * step;
      const z = z0 + (j - 2) * step;
      h[c] = land.height(x, z);
      e[c] = land.eased(x, z);
      levelled[c] = land.level.core;
    }
  }
  // the banks by roads and houses: how steep the ground is here or one square
  // away (a bank is only about a square wide, so on its own it would show the grid's zigzag)
  const steepAt = (c: number): number => {
    const l = Math.hypot((h[c + 1] - h[c - 1]) / (2 * step), (h[c + W] - h[c - W]) / (2 * step));
    return Math.min(1, Math.max(0, (0.88 - 1 / Math.hypot(1, l)) / 0.2));
  };
  const bank = (c: number): number => Math.max(steepAt(c), 0.8 * Math.max(steepAt(c - 1), steepAt(c + 1), steepAt(c - W), steepAt(c + W)));
  const walls = near ? terraceWalls(land, x0, z0, size) : null;
  const under = walls && underWalls(walls, x0, z0, N);
  const total = GRID + RING + (walls ? walls.positions.length / 3 : 0);
  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const colours = new Float32Array(total * 3);
  const ground = new Float32Array(total * 2);
  const laid = new Float32Array(total * 3);
  const band = new Float32Array(total * 4);
  const hidden = new Uint8Array(GRID); // the corners tucked away behind a wall's face
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const v = j * (N + 1) + i;
      const x = x0 + i * step;
      const z = z0 + j * step;
      const c = (j + 2) * W + (i + 2);
      // the raw edge of a terrace is tucked away under its wall (where one is drawn: very short ones are not)
      const tucked = <T extends { s: number }>(w: T | null): T | null => (w && under && !anyUnder(under, i, j, N, w.s > 0 ? 0 : 2) ? null : w);
      const wall = near ? tucked(land.wallNear(x, z, TUCK)) : null;
      const cut = near ? tucked(land.cutNear(x, z, TUCK, 2.4)) : null;
      positions[v * 3] = x;
      // (and the bank at its foot is drawn lower than it is, or the grid would show as a row of peaks)
      positions[v * 3 + 1] = wall ? Math.min(h[c], wall.s > 0 ? wall.foot : wall.foot + (h[c] - wall.foot) * 0.35) : h[c];
      if (cut && cut.s > -1.2) positions[v * 3 + 1] = Math.min(positions[v * 3 + 1], cut.foot);
      if ((wall && wall.s > 0) || (cut && cut.s > 0)) hidden[v] = 1;
      // (on a coarse grid single corners catch a terrace's edge by chance, and the walls turn into zigzags:
      // further away the ground runs smoothly and the walls are painted on it)
      if (step > 3 && levelled[c] < 0.05) {
        let sum = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) sum += h[c + b * W + a] - e[c + b * W + a];
        positions[v * 3 + 1] = e[c] + sum / 9;
      }
      positions[v * 3 + 2] = z;
      // which way it faces. Away from roads and houses that is the smooth hillside's
      // way, nearly level on the terraces: the grid's own would show saw teeth along the walls.
      const ex = (e[c + 1] - e[c - 1]) / (2 * step);
      const ez = (e[c + W] - e[c - W]) / (2 * step);
      const terraced = 1 - Math.min(1, Math.max(0, (Math.hypot(x, z) - TERRAIN.terraceFade[0]) / (TERRAIN.terraceFade[1] - TERRAIN.terraceFade[0])));
      const own = cut ? 0 : Math.min(1, Math.max(levelled[c], levelled[c - 1], levelled[c + 1], levelled[c - W], levelled[c + W]) * 4);
      const soft = 1 - 0.8 * terraced;
      let nx = (ex * soft) * (own - 1) + ((h[c - 1] - h[c + 1]) / (2 * step)) * own;
      let nz = (ez * soft) * (own - 1) + ((h[c - W] - h[c + W]) / (2 * step)) * own;
      let ny = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      normals[v * 3] = nx;
      normals[v * 3 + 1] = ny;
      normals[v * 3 + 2] = nz;
      // steep = held up with stones; by roads and houses only from afar: near by, what needs stones there has a real
      // wall, and the corners round it would lie about the yard as patches of stone
      ground[v * 2] = cut || (near && own > 0) ? 0 : own > 0 ? bank(c) : Math.min(1, Math.max(0, (0.88 - ny) / 0.2));
      ground[v * 2 + 1] = grow(land, x, z, colours, v * 3);
      band[v * 4] = e[c] / H;
      band[v * 4 + 1] = ex / H;
      band[v * 4 + 2] = ez / H;
      band[v * 4 + 3] = near ? 0 : terraced * (1 - Math.min(1, levelled[c] * 2));
    }
  }
  // only the corners next to one in front of the wall had to go: the others come back up, or they would pull down
  // ground that no ledge covers
  for (let j = 1; j < N; j++) {
    for (let i = 1; i < N; i++) {
      const v = j * (N + 1) + i;
      if (!hidden[v]) continue;
      const own = h[(j + 2) * W + (i + 2)];
      if ([1, -1, N + 1, -N - 1, N, -N].some((k) => !hidden[v + k] && positions[(v + k) * 3 + 1] < own - 0.3)) continue;
      positions[v * 3 + 1] = own;
    }
  }
  // the skirt hangs a few metres below the edge
  const drop = 2 + step * 1.5;
  for (let k = 0; k < RING; k++) {
    const src = ringCorner(k, N);
    const v = GRID + k;
    positions.copyWithin(v * 3, src * 3, src * 3 + 3);
    positions[v * 3 + 1] -= drop;
    normals.copyWithin(v * 3, src * 3, src * 3 + 3);
    colours.copyWithin(v * 3, src * 3, src * 3 + 3);
    ground.copyWithin(v * 2, src * 2, src * 2 + 2);
    band.copyWithin(v * 4, src * 4, src * 4 + 4);
  }
  let index: Uint32Array | null = null;
  if (walls) {
    const first = GRID + RING;
    positions.set(walls.positions, first * 3);
    normals.set(walls.normals, first * 3);
    laid.set(walls.laid, first * 3);
    for (let v = first; v < total; v++) {
      ground[v * 2] = laid[v * 3 + 2];
      ground[v * 2 + 1] = grow(land, positions[v * 3], positions[v * 3 + 2], colours, v * 3);
    }
    const base = chunkIndex(N);
    index = new Uint32Array(base.length + walls.index.length);
    index.set(base);
    walls.index.forEach((k, i) => (index![base.length + i] = k + first));
  }
  return digPits({ positions, normals, colours, ground, laid, band, index }, land.pits, () => chunkIndex(N));
}
