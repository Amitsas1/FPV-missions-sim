import * as THREE from 'three/webgpu';
import { Noise2D } from '../world/noise';
import type { RoadPath } from '../world/terrain';

/** The distant land reaches this far from the village in every direction, metres. */
export const FAR_HALF = 12000;

/**
 * The pictures of the land (public/village/land-*.webp, made by
 * tools/landscape/bake.py) cover the same square, warped so that the
 * middle gets most of the pixels: about 2 m each at the village, 11 m on
 * the mountain. This is that warp's scale, metres.
 */
export const LAND_WARP = 900;
const WARP_END = Math.asinh(FAR_HALF / LAND_WARP);
/** Height of the sea, far down the valley. */
export const SEA_LEVEL = -380;
/** Squares along one side of the height picture. */
const GRID = 512;
/** The detailed land (terrainView.ts) covers the middle out to here; the distant land leaves that out. */
const HOLE = 960;

/** Position on the land pictures (0..1) for a distance from the village, metres. */
export const landUV = (metres: number): number => 0.5 + (0.5 * Math.asinh(metres / LAND_WARP)) / WARP_END;
const fromGrid = (i: number): number => LAND_WARP * Math.sinh(((i / GRID) * 2 - 1) * WARP_END);

const lin = (hex: number): [number, number, number] => {
  const k = new THREE.Color(hex);
  return [k.r, k.g, k.b];
};

/** The distant land's heights: red and green hold a 16-bit number, tenths of a metre above -600 m. */
export async function loadFarHeights(url: string): Promise<Float32Array> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const n = GRID + 1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!;
  ctx.drawImage(image, 0, 0);
  const px = ctx.getImageData(0, 0, n, n).data;
  const h = new Float32Array(n * n);
  for (let i = 0; i < h.length; i++) h[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / 10 - 600;
  return h;
}

/**
 * The mountain, the hills and the coast, kilometres away, as one mesh. Big
 * triangles where the land is smooth, small ones along ridges and gullies:
 * squares are halved again and again (a right-triangulated irregular
 * network) until the mesh is within `error` of the true height, as an angle
 * seen from the village.
 */
export function farLandGeometry(h: Float32Array, error: number): THREE.BufferGeometry {
  const n = GRID + 1;
  const pos = Float64Array.from({ length: n }, (_, i) => fromGrid(i));
  const far = (x: number, z: number): number => Math.max(900, Math.hypot(pos[x], pos[z]));
  const errors = new Float32Array(n * n);
  // from the smallest triangles up: how wrong is the middle of each long side if we stop there?
  const levels = Math.log2(GRID) * 2;
  const triangles = GRID * GRID * 2 - 2;
  const parents = triangles - GRID * GRID;
  for (let i = triangles - 1; i >= 0; i--) {
    let id = i + 2;
    let ax = 0, az = 0, bx = 0, bz = 0, cx = 0, cz = 0;
    if (id & 1) bx = bz = cx = GRID;
    else ax = az = cz = GRID;
    while ((id >>= 1) > 1) {
      const mx = (ax + bx) >> 1, mz = (az + bz) >> 1;
      if (id & 1) [bx, bz, ax, az] = [ax, az, cx, cz];
      else [ax, az, bx, bz] = [bx, bz, cx, cz];
      cx = mx;
      cz = mz;
    }
    const mx = (ax + bx) >> 1, mz = (az + bz) >> 1;
    const ccx = mx + mz - az, ccz = mz + ax - mx;
    const m = mz * n + mx;
    // the middle in metres isn't halfway on the warped grid: weigh the two ends by distance
    const span = Math.hypot(pos[bx] - pos[ax], pos[bz] - pos[az]);
    const t = span > 0 ? Math.hypot(pos[mx] - pos[ax], pos[mz] - pos[az]) / span : 0.5;
    const off = Math.abs(h[az * n + ax] * (1 - t) + h[bz * n + bx] * t - h[m]) / far(mx, mz);
    errors[m] = Math.max(errors[m], off);
    if (i < parents) {
      const left = ((az + ccz) >> 1) * n + ((ax + ccx) >> 1);
      const right = ((bz + ccz) >> 1) * n + ((bx + ccx) >> 1);
      errors[m] = Math.max(errors[m], errors[left], errors[right]);
    }
  }
  const at = new Map<number, number>();
  const xyz: number[] = [];
  const index: number[] = [];
  const corner = (x: number, z: number): number => {
    const k = z * n + x;
    let v = at.get(k);
    if (v === undefined) {
      at.set(k, (v = xyz.length / 3));
      xyz.push(pos[x], h[k], pos[z]);
    }
    return v;
  };
  const split = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, depth: number): void => {
    const mx = (ax + bx) >> 1, mz = (az + bz) >> 1;
    // (never bigger than an eighth of the map: long triangles would show in the colours' light)
    if (depth < levels && Math.abs(ax - cx) + Math.abs(az - cz) > 1 && (errors[mz * n + mx] > error || depth < 7)) {
      split(cx, cz, ax, az, mx, mz, depth + 1);
      split(bx, bz, cx, cz, mx, mz, depth + 1);
      return;
    }
    const inside = (x: number, z: number): boolean => Math.max(Math.abs(pos[x]), Math.abs(pos[z])) < HOLE;
    if (inside(ax, az) && inside(bx, bz) && inside(cx, cz)) return;
    // all under water: the sea hides it
    if (h[az * n + ax] < SEA_LEVEL - 8 && h[bz * n + bx] < SEA_LEVEL - 8 && h[cz * n + cx] < SEA_LEVEL - 8) return;
    index.push(corner(ax, az), corner(cx, cz), corner(bx, bz));
  };
  split(0, 0, GRID, GRID, GRID, 0, 0);
  split(GRID, GRID, 0, 0, 0, GRID, 0);
  // every triangle facing up
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const up = (xyz[b + 2] - xyz[a + 2]) * (xyz[c] - xyz[a]) - (xyz[b] - xyz[a]) * (xyz[c + 2] - xyz[a + 2]);
    if (up < 0) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

const ASPHALT = 0x565455;
const WORN = 0x8d877c;

/**
 * The roads out of the village as ribbons lying on the carved land:
 * asphalt in the middle, a gravel edge either side, ragged edges (no
 * ruler-straight lines), and patches where the asphalt is worn.
 */
export function roadGeometry(roads: readonly RoadPath[]): THREE.BufferGeometry {
  const noise = new Noise2D(31);
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const uvs: number[] = [];
  /** How far past the asphalt's edge, metres (negative: on it): the material breaks the edge up there. */
  const edge: number[] = [];
  const idx: number[] = [];
  const asphalt = lin(ASPHALT);
  const worn = lin(WORN);
  for (const road of roads) {
    const pts = road.points;
    let s = 0;
    const base = positions.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      if (i > 0) s += Math.hypot(p.x - a.x, p.z - a.z);
      let tx = b.x - a.x;
      let tz = b.z - a.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      const close = roads.filter((o) => o !== road && o.points.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 14));
      // sideways (to the right of the direction of travel)
      const sx = -tz;
      const sz = tx;
      const hw = road.halfWidth * (1 + 0.04 * noise.get(s / 9, 1));
      const outer = road.halfWidth + road.shoulder * (0.75 + 0.35 * noise.get(s / 5, 7));
      const wear = Math.max(0, noise.get(s / 14, 3)) * 0.8;
      const mid = mixc(asphalt, worn, wear);
      // (the photo of the asphalt wanders sideways, or its long crack would run down the middle of every road)
      const drift = 1.1 * noise.get(s / 38, 11) + 0.25 * noise.get(s / 9, 13);
      const row: [number, number, [number, number, number]][] = [
        [-outer, 0.04, mid],
        [-hw, 0.06, mid],
        [-hw * 0.57, 0.06, mixc(mid, asphalt, 0.6)],
        [0, 0.06, mixc(mid, worn, 0.18)],
        [hw * 0.57, 0.06, mixc(mid, asphalt, 0.6)],
        [hw, 0.06, mid],
        [outer, 0.04, mid],
      ];
      for (const [off, dy, col] of row) {
        positions.push(p.x + sx * off, p.y + dy, p.z + sz * off);
        normals.push(0, 1, 0);
        colours.push(col[0], col[1], col[2]);
        uvs.push(off / 3 + drift, s / 3);
        // (where another road runs through, there is no edge)
        let past = Math.abs(off) - hw;
        for (const other of close) {
          for (let j = 0; j + 1 < other.points.length; j++) {
            const [c, d] = [other.points[j], other.points[j + 1]];
            const [vx, vz, wx, wz] = [d.x - c.x, d.z - c.z, positions[positions.length - 3] - c.x, positions[positions.length - 1] - c.z];
            const u = Math.max(0, Math.min(1, (vx * wx + vz * wz) / (vx * vx + vz * vz || 1)));
            past = Math.min(past, Math.hypot(wx - vx * u, wz - vz * u) - other.halfWidth);
          }
        }
        // (the ribbon's own end is past every bite, or its straight cut would show)
        edge.push(past > 0 && Math.abs(off) === outer ? Math.max(past, 1.15) : past);
      }
      if (i > 0) {
        const r0 = base + (i - 1) * row.length;
        const r1 = base + i * row.length;
        for (let k = 0; k < row.length - 1; k++) idx.push(r0 + k, r0 + k + 1, r1 + k, r1 + k, r0 + k + 1, r1 + k + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function mixc(a: readonly number[], b: readonly number[], t: number): [number, number, number] {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
