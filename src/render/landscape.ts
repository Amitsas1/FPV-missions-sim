import * as THREE from 'three/webgpu';
import { Noise2D } from '../world/noise';
import type { RoadPath, Terrain } from '../world/terrain';

/** The distant land reaches this far from the village in every direction, metres. */
export const FAR_HALF = 12000;
const FAR_STEP = 96;

const c = new THREE.Color();
const lin = (hex: number): [number, number, number] => {
  c.setHex(hex);
  return [c.r, c.g, c.b];
};
const SNOW = lin(0xf1f3f6);
const ROCK = lin(0x887e70);
const ROCK_DARK = lin(0x6f6a62);
const FOREST = lin(0x555d44);
const FIELDS = lin(0x9c906f);
const DRY = lin(0xa39a66);

/**
 * The mountain and the hills on every horizon, kilometres away: one coarse
 * mesh (96 m triangles), coloured by height and steepness: snow on top,
 * bare rock, then forests and fields. Drawn in its own pass behind
 * everything else (see TownLook.render).
 */
export function farLandGeometry(land: Terrain): THREE.BufferGeometry {
  const n = Math.round((2 * FAR_HALF) / FAR_STEP);
  const noise = new Noise2D(77);
  const W = n + 1;
  const h = new Float32Array(W * W);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = -FAR_HALF + i * FAR_STEP;
      const z = -FAR_HALF + j * FAR_STEP;
      const y = land.height(x, z);
      // Lower the distant crest only, never the playable terrain.
      const ridge = smooth(1200, 3500, -z);
      h[j * W + i] = y * (1 - 0.38 * ridge) + ridge * noise.fbm(x / 320, z / 490, 4) * 105;
    }
  }
  // Round abrupt peaks in the distant mesh without affecting the playable valley.
  const raw = h.slice();
  for (let j = 1; j < n; j++) {
    for (let i = 1; i < n; i++) {
      const k = j * W + i;
      const neighbours = (raw[k - 1] + raw[k + 1] + raw[k - W] + raw[k + W]) / 4;
      h[k] += smooth(1100, 2100, Math.abs(j * FAR_STEP - FAR_HALF)) * 0.86 * (neighbours - h[k]);
    }
  }
  const positions = new Float32Array(W * W * 3);
  const normals = new Float32Array(W * W * 3);
  const colours = new Float32Array(W * W * 3);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const v = j * W + i;
      const x = -FAR_HALF + i * FAR_STEP;
      const z = -FAR_HALF + j * FAR_STEP;
      const y = h[v];
      positions.set([x, y, z], v * 3);
      const hl = h[j * W + Math.max(0, i - 1)];
      const hr = h[j * W + Math.min(n, i + 1)];
      const hd = h[Math.max(0, j - 1) * W + i];
      const hu = h[Math.min(n, j + 1) * W + i];
      const nv = new THREE.Vector3((hl - hr) / (2 * FAR_STEP), 1, (hd - hu) / (2 * FAR_STEP)).normalize();
      normals.set([nv.x, nv.y, nv.z], v * 3);
      // colour: fields and forest low down, rock higher and on steep slopes, snow on top
      const wobble = noise.fbm(x / 900, z / 900, 3);
      const forest = 0.5 + 0.5 * noise.fbm(x / 400 + 9, z / 400, 2);
      let col = mixc(FIELDS, FOREST, Math.min(1, Math.max(0, forest * 1.3 - 0.2)));
      col = mixc(col, DRY, Math.max(0, noise.get(x / 1500, z / 1500 - 4)) * 0.6);
      const rock = smooth(650 + 150 * wobble, 1000, y) + smooth(0.85, 0.65, nv.y);
      col = mixc(col, mixc(ROCK, ROCK_DARK, 0.5 + 0.5 * noise.get(x / 220, z / 220)), Math.min(1, rock));
      const snow = smooth(1270 + 210 * wobble, 1530 + 210 * wobble, y) * smooth(0.45, 0.65, nv.y);
      col = mixc(col, SNOW, snow);
      colours.set(col, v * 3);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const v00 = j * W + i;
      idx.push(v00, v00 + W, v00 + 1, v00 + W + 1, v00 + 1, v00 + W);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

const ASPHALT = 0x565455;
const WORN = 0x8d877c;
const GRAVEL = 0xb5a88c;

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
  const idx: number[] = [];
  const asphalt = lin(ASPHALT);
  const worn = lin(WORN);
  const gravel = lin(GRAVEL);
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
      // sideways (to the right of the direction of travel)
      const sx = -tz;
      const sz = tx;
      const hw = road.halfWidth * (1 + 0.04 * noise.get(s / 9, 1));
      const outer = road.halfWidth + road.shoulder * (0.75 + 0.35 * noise.get(s / 5, 7));
      const wear = Math.max(0, noise.get(s / 14, 3)) * 0.8;
      const mid = mixc(asphalt, worn, wear);
      const row: [number, number, [number, number, number]][] = [
        [-outer, 0.04, gravel],
        [-hw, 0.06, mid],
        [-hw * 0.57, 0.06, mixc(mid, asphalt, 0.6)],
        [0, 0.06, mixc(mid, worn, 0.18)],
        [hw * 0.57, 0.06, mixc(mid, asphalt, 0.6)],
        [hw, 0.06, mid],
        [outer, 0.04, gravel],
      ];
      for (const [off, dy, col] of row) {
        positions.push(p.x + sx * off, p.y + dy, p.z + sz * off);
        normals.push(0, 1, 0);
        colours.push(col[0], col[1], col[2]);
        uvs.push(off / 3, s / 3);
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
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function mixc(a: readonly number[], b: readonly number[], t: number): [number, number, number] {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
