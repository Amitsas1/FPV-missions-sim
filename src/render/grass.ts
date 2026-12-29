import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraViewMatrix, float, mix, positionGeometry, select, sin, smoothstep, time, varying, vec3 } from 'three/tsl';
import { foliage } from './trees';
import { Noise2D } from '../world/noise';
import type { Terrain } from '../world/terrain';
import type { TownLayout } from '../world/town/layout';
import { footprintOf } from '../world/town/layout';
import { SQUARE_HALF } from '../world/town/roads';
import { Buildings, random } from '../world/town/trees';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/**
 * Real blades of grass around the camera, and wild flowers in patches.
 *
 * The land is split into squares; the squares near the camera get their
 * tufts planted when they come into range (always the same ones in the same
 * place). All tufts are one draw call. Each takes its colour from the
 * picture of the land under it, so the grass fades into the ground further
 * out instead of ending in a line.
 */
const CELL = 7;
/** Squares in each direction from the camera's. */
const REACH = 5;
const SIDE = 2 * REACH + 1;
/** Tufts per square. */
const TUFTS = 330;
const BLADES = 8;

/** One tuft: curved blades leaning out from the middle, and one flower (hidden unless the tuft has it). */
function tuft(): THREE.BufferGeometry {
  const rand = random(77);
  const p: number[] = [];
  const extra: number[] = []; // how far up the blade (0..1), which way it leans (x, z), flower 0/1
  const index: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + rand() * 0.8;
    const r = 0.02 + rand() * 0.10;
    const x = Math.cos(a * 1.7) * r;
    const z = Math.sin(a * 1.7) * r;
    const h = 0.55 + rand() * 0.45;
    const bend = (0.25 + rand() * 0.5) * h;
    const w = 0.008 + rand() * 0.005;
    const [sx, sz] = [-Math.sin(a), Math.cos(a)];
    const k = p.length / 3;
    for (const [t, side] of [[0, -1], [0, 1], [0.5, -0.85], [0.5, 0.85], [1, 0]] as const) {
      const out = bend * t * t;
      p.push(x + Math.cos(a) * out + sx * w * side, h * t * (1 - 0.18 * t), z + Math.sin(a) * out + sz * w * side);
      extra.push(t, Math.cos(a), Math.sin(a), 0);
    }
    index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
  }
  // the flower: a stem's end with five petals, seen from any side
  const k = p.length / 3;
  p.push(0, 1.02, 0);
  extra.push(0.4, 0, 0, 1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    p.push(Math.cos(a) * 0.03, 1.06, Math.sin(a) * 0.03);
    extra.push(1, 0, 0, 1);
  }
  for (let i = 1; i < 5; i++) index.push(k + 1, k + 2 + i, k + 1 + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('blade', new THREE.Float32BufferAttribute(extra, 4));
  g.setIndex(index);
  return g;
}

export class GrassView {
  readonly mesh: THREE.Mesh;
  private readonly spot: THREE.InstancedBufferAttribute;
  private readonly kind: THREE.InstancedBufferAttribute;
  /** Which square of land each part of the buffer holds. */
  private readonly held: string[] = [];
  /** The tufts of each square, eight numbers each (`spot`, then `kind`); only these are sent to be drawn. */
  private readonly planted: Float32Array[] = [];
  private packedAt = '';
  private readonly buildings: Buildings;
  private readonly lush = new Noise2D(811);
  private readonly flowers = new Noise2D(377);

  /** `colourAt` reads the picture of the land at a world position. */
  constructor(private readonly land: Terrain, layout: TownLayout, colourAt: (xz: ShaderNode) => ShaderNode) {
    this.buildings = new Buildings(layout.buildings.map((b) => footprintOf(b)));
    const shape = tuft();
    const g = new THREE.InstancedBufferGeometry();
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
    g.setIndex(shape.index);
    const n = SIDE * SIDE * TUFTS;
    this.spot = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); // x, y, z, height
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); // turn, dryness, flower colour, width
    g.setAttribute('spot', this.spot);
    g.setAttribute('kind', this.kind);
    g.instanceCount = n;

    const m = foliage(0, 0.9);
    m.side = THREE.DoubleSide;
    const spot = attribute('spot', 'vec4') as ShaderNode;
    const kind = attribute('kind', 'vec4') as ShaderNode;
    const blade = attribute('blade', 'vec4') as ShaderNode;
    const reach = CELL * REACH;
    m.positionNode = Fn(() => {
      const away = spot.xyz.sub(cameraPosition).length();
      const grown = smoothstep(reach, reach * 0.62, away).mul(spot.w);
      const p = positionGeometry as ShaderNode;
      const [s, c] = [kind.x.sin(), kind.x.cos()];
      const flower = blade.w;
      const hide = (select as ShaderNode)(flower.greaterThan(0.5).and(kind.z.lessThan(0.5)), float(0), float(1));
      const wide = mix(float(kind.w), float(1), flower);
      const x = p.x.mul(c).add(p.z.mul(s)).mul(wide).mul(hide);
      const z = p.z.mul(c).sub(p.x.mul(s)).mul(wide).mul(hide);
      const t = time as ShaderNode;
      const gust = sin(t.mul(1.3).add(spot.x.mul(0.22)).add(spot.z.mul(0.13))).mul(0.5).add(0.6);
      const shiver = sin(t.mul(4.3).add(spot.x.mul(2.7)).add(spot.z.mul(1.9)));
      const lean = p.y.mul(p.y).mul(spot.w).mul(gust.mul(0.16).add(shiver.mul(0.05)));
      // blades keep their thickness as they shrink away
      const size = grown.div(0.3).clamp(0, 1.2);
      return vec3(spot.x.add(x.mul(size)).add(lean), spot.y.add(p.y.mul(grown).mul(hide)), spot.z.add(z.mul(size)).add(lean.mul(0.5)));
    })();
    const under = varying(colourAt(spot.xz)) as ShaderNode;
    const up = varying(blade.x) as ShaderNode;
    const dry = varying(kind.y) as ShaderNode;
    const bloom = varying(vec3(blade.w, kind.z, 0)) as ShaderNode;
    const green = under.mul(up.mul(1.25).add(0.36));
    const straw = vec3(0.46, 0.37, 0.17).mul(up.mul(0.8).add(0.35));
    const petals = (select as ShaderNode)(bloom.y.lessThan(1.5), vec3(0.62, 0.035, 0.02), (select as ShaderNode)(bloom.y.lessThan(2.5), vec3(0.78, 0.56, 0.05), vec3(0.8, 0.8, 0.74)));
    const heart = (select as ShaderNode)(bloom.y.lessThan(1.5), vec3(0.02, 0.02, 0.02), vec3(0.55, 0.36, 0.03));
    m.colorNode = (select as ShaderNode)(bloom.x.greaterThan(0.5), mix(heart, petals, smoothstep(0.45, 0.75, up)), mix(green, straw, dry));
    m.normalNode = (vec3(0, 1, 0) as ShaderNode).transformDirection(cameraViewMatrix);
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  /** Plant the squares that have come into range (at most a few per frame, nearest first). */
  update(camera: THREE.Vector3, ground: number): void {
    // from high up no blade is bigger than a pixel
    this.mesh.visible = camera.y - ground < CELL * REACH;
    if (!this.mesh.visible) return;
    const ci = Math.floor(camera.x / CELL);
    const cj = Math.floor(camera.z / CELL);
    let budget = this.held.length ? 6 : Infinity;
    for (let ring = 0; ring <= REACH && budget > 0; ring++) {
      for (let di = -ring; di <= ring; di++) {
        for (let dj = -ring; dj <= ring; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== ring || budget <= 0) continue;
          const [i, j] = [ci + di, cj + dj];
          // each square has a fixed place in the buffer: the one it shares with squares SIDE away
          const slot = (((i % SIDE) + SIDE) % SIDE) * SIDE + (((j % SIDE) + SIDE) % SIDE);
          const key = `${i},${j}`;
          if (this.held[slot] === key) continue;
          this.held[slot] = key;
          this.planted[slot] = this.plant(i, j);
          this.packedAt = '';
          budget--;
        }
      }
    }
    if (this.packedAt !== `${ci},${cj}`) this.pack(ci, cj);
    this.packedAt = `${ci},${cj}`;
  }

  /** Puts the tufts of the squares in reach one after another at the front of the buffer. */
  private pack(ci: number, cj: number): void {
    const spots = this.spot.array as Float32Array;
    const kinds = this.kind.array as Float32Array;
    let n = 0;
    for (let di = -REACH; di <= REACH; di++) {
      for (let dj = -REACH; dj <= REACH; dj++) {
        // the corners of the block are out of reach from anywhere in the middle square
        if (Math.hypot(Math.max(0, Math.abs(di) - 1), Math.max(0, Math.abs(dj) - 1)) >= REACH) continue;
        const [i, j] = [ci + di, cj + dj];
        const slot = (((i % SIDE) + SIDE) % SIDE) * SIDE + (((j % SIDE) + SIDE) % SIDE);
        if (this.held[slot] !== `${i},${j}`) continue;
        const a = this.planted[slot];
        for (let o = 0; o < a.length; o += 8, n++) {
          for (let k = 0; k < 4; k++) {
            spots[n * 4 + k] = a[o + k];
            kinds[n * 4 + k] = a[o + 4 + k];
          }
        }
      }
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.max(1, n);
    if (n === 0) this.spot.setXYZW(0, 0, -999, 0, 0);
    for (const buffer of [this.spot, this.kind]) {
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, Math.max(1, n) * 4);
      buffer.needsUpdate = true;
    }
  }

  private plant(i: number, j: number): Float32Array {
    const rand = random((i * 73856093) ^ (j * 19349663));
    const { land } = this;
    const out: number[] = [];
    for (let k = 0; k < TUFTS; k++) {
      const x = (i + rand()) * CELL;
      const z = (j + rand()) * CELL;
      const luck = rand();
      const turn = rand() * 6.283;
      // (none hangs in the air over a cellar's steps)
      if (land.pitAt(x, z, 0.25)) continue;
      const lush = this.lush.fbm(x / 11, z / 11, 2) * 0.5 + 0.5;
      const dust = land.dust(x, z);
      // along the foot of a stone wall the weeds grow thick and tall; none inside a wall or on its capstones
      const wall = land.cutNear(x, z, 0.6, 0.7) ?? land.wallNear(x, z, 0.6);
      if (wall && wall.s > -0.06) continue;
      const foot = wall && wall.s > -0.7 && luck < 0.8;
      if (foot && land.roadGap(x, z) > 0.3 && this.buildings.gap(x, z) > 0.12) {
        out.push(x, Math.min(land.surface(x, z), wall.foot + 0.05) - 0.015, z, 0.16 + 0.26 * rand() * (1 + wall.s), turn, rand() * 0.75, rand() < 0.05 ? 2 : 0, 1 + rand());
        continue;
      }
      if (luck > 0.25 + 0.95 * lush || dust > 0.2 + 0.45 * rand() * lush + 0.25 * luck) continue;
      if (land.roadGap(x, z) < 0.25 + luck * 0.5) continue;
      if (Math.abs(x) < SQUARE_HALF + 0.3 && Math.abs(z) < SQUARE_HALF + 0.3) continue;
      if (this.buildings.gap(x, z) < 0.12) continue;
      const y = land.surface(x, z);
      const slope = Math.max(Math.abs(land.surface(x + 0.4, z) - y), Math.abs(land.surface(x, z + 0.4) - y)) / 0.4;
      // only the odd tuft roots between a wall's stones
      if (slope > 0.55 && luck > 0.07) continue;
      const height = (0.10 + 0.24 * lush * lush + 0.10 * rand()) * (slope > 0.2 ? 1.35 : 1) * (1 - 0.45 * dust);
      const patch = this.flowers.fbm(x / 17, z / 17, 2);
      const flower = patch > 0.16 && rand() < 0.20 ? 1 : patch < -0.18 && rand() < 0.16 ? 2 : rand() < 0.02 ? 3 : 0;
      // here and there a tall bunch gone to straw
      const bunch = luck < 0.09 && dust < 0.3;
      const dry = Math.max(0, rand() * 1.15 - 0.55 * lush - 0.25);
      const wide = 0.9 + rand() * 0.9;
      out.push(x, y - 0.015, z, bunch ? 0.26 + 2.6 * luck : height, turn, bunch ? 0.45 + 0.5 * rand() : dry, flower, bunch ? wide * 1.15 : wide);
    }
    return new Float32Array(out);
  }
}
