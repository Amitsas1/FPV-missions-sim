import * as THREE from 'three/webgpu';
import { TERRAIN, type Terrain } from '../world/terrain';
import { type ChunkData, LEAF, buildChunk, cellsOf, chunkIndex } from './terrainChunk';

/** A position on the map (only x and z are used). */
type XZ = { readonly x: number; readonly y?: number; readonly z: number };

interface Chunk {
  key: string;
  x0: number;
  z0: number;
  size: number;
  mesh: THREE.Mesh | null;
  pending: boolean;
  lastUsed: number;
}

/**
 * Draws the land around the camera: pieces near you have 1 m triangles,
 * further pieces are bigger with coarser triangles (a quadtree), so the
 * whole 2 km of hillside costs about 40 draw calls in view. Pieces are built by a
 * background worker; while one is being made, the piece it replaces stays.
 */
export class TerrainView {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<string, Chunk>();
  private readonly middles = new Map<string, number>();
  /** The triangles shared by all the pieces without walls. */
  private readonly index = new THREE.BufferAttribute(chunkIndex(cellsOf(LEAF * 2)), 1);
  private worker: Worker | null = null;
  private shown = new Set<Chunk>();
  private frame = 0;
  private waiters: (() => void)[] = [];

  /**
   * splitFactor: a piece is split into four smaller ones when the camera is
   * closer than splitFactor × its size (counting height above the land, so
   * flying high draws coarser land). Lower draws coarser land (phones).
   */
  constructor(
    private readonly land: Terrain,
    private readonly material: THREE.Material,
    public splitFactor = 1,
  ) {
    try {
      this.worker = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' });
      this.worker.postMessage({ type: 'init', seed: land.seed, pads: land.pads, roads: land.roads });
      this.worker.onmessage = (e: MessageEvent) => {
        const { id, ...data } = e.data as ChunkData & { id: string };
        const c = this.chunks.get(id);
        if (c) this.finish(c, data);
      };
      this.worker.onerror = () => {
        console.warn('Land worker failed; building the land on the main thread instead.');
        this.worker = null;
        for (const c of this.chunks.values()) if (c.pending) this.finish(c, buildChunk(this.land, c.x0, c.z0, c.size));
      };
    } catch {
      this.worker = null;
    }
  }

  private finish(c: Chunk, data: ChunkData): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(data.colours, 3));
    g.setAttribute('ground', new THREE.BufferAttribute(data.ground, 2));
    g.setAttribute('laid', new THREE.BufferAttribute(data.laid, 3));
    g.setAttribute('band', new THREE.BufferAttribute(data.band, 4));
    g.setIndex(data.index ? new THREE.BufferAttribute(data.index, 1) : this.index);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    // the land takes the houses' shadows but casts none itself: with the sun
    // this high its slopes and terrace walls would barely shade anything,
    // and it would double the land's draw calls
    mesh.castShadow = false;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    c.mesh = mesh;
    c.pending = false;
  }

  /** The pieces to draw for a camera at p (leaves of the quadtree). */
  private wanted(p: XZ): Chunk[] {
    const out: Chunk[] = [];
    const visit = (x0: number, z0: number, size: number): void => {
      const dx = Math.max(x0 - p.x, 0, p.x - (x0 + size));
      const dz = Math.max(z0 - p.z, 0, p.z - (z0 + size));
      const dy = p.y === undefined ? 0 : Math.max(0, p.y - this.middleHeight(x0, z0, size));
      const d = Math.hypot(dx, dz, dy);
      if (size > LEAF && d < size * this.splitFactor) {
        const h = size / 2;
        visit(x0, z0, h);
        visit(x0 + h, z0, h);
        visit(x0, z0 + h, h);
        visit(x0 + h, z0 + h, h);
        return;
      }
      out.push(this.chunk(x0, z0, size));
    };
    const half = TERRAIN.half;
    visit(-half, -half, 2 * half);
    return out;
  }

  /** Height of the land at the middle of a piece (remembered: asked every frame). */
  private middleHeight(x0: number, z0: number, size: number): number {
    const key = `${x0},${z0},${size}`;
    let h = this.middles.get(key);
    if (h === undefined) {
      h = this.land.height(x0 + size / 2, z0 + size / 2);
      this.middles.set(key, h);
    }
    return h;
  }

  private chunk(x0: number, z0: number, size: number): Chunk {
    const key = `${x0},${z0},${size}`;
    let c = this.chunks.get(key);
    if (!c) {
      c = { key, x0, z0, size, mesh: null, pending: false, lastUsed: 0 };
      this.chunks.set(key, c);
    }
    return c;
  }

  private request(c: Chunk): void {
    if (c.mesh || c.pending) return;
    c.pending = true;
    if (this.worker) this.worker.postMessage({ type: 'build', id: c.key, x0: c.x0, z0: c.z0, size: c.size });
    else this.finish(c, buildChunk(this.land, c.x0, c.z0, c.size));
  }

  /** Call every frame with the camera position. */
  update(p: XZ): void {
    this.frame++;
    const want = this.wanted(p);
    // nearest first, so the ground under you is built before the hills far away
    want.sort((a, b) => dist(a, p) - dist(b, p));
    const next = new Set<Chunk>();
    const missing: Chunk[] = [];
    for (const c of want) {
      c.lastUsed = this.frame;
      if (c.mesh) next.add(c);
      else {
        this.request(c);
        missing.push(c);
      }
    }
    // keep showing what was there until its replacement is ready
    for (const m of missing) for (const old of this.shown) if (!next.has(old) && overlaps(old, m)) next.add(old);
    for (const c of this.shown) if (!next.has(c) && c.mesh) c.mesh.visible = false;
    for (const c of next) if (c.mesh) c.mesh.visible = true;
    this.shown = next;
    if (missing.length === 0) {
      for (const w of this.waiters) w();
      this.waiters = [];
    }
    // forget pieces not used for a while (about 10 s), to save memory
    if (this.frame % 120 === 0) {
      for (const [k, c] of this.chunks) {
        if (this.frame - c.lastUsed > 600 && !c.pending && !this.shown.has(c)) {
          if (c.mesh) {
            c.mesh.geometry.dispose();
            this.group.remove(c.mesh);
          }
          this.chunks.delete(k);
        }
      }
    }
  }

  /** Resolves once every piece wanted around p is built (for the loading screen). */
  ready(p: XZ): Promise<void> {
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      const tick = (): void => {
        this.update(p);
        if (this.waiters.includes(resolve)) setTimeout(tick, 30);
      };
      tick();
    });
  }

  /** How many pieces are drawn now (for the debug readout). */
  get drawn(): number {
    return this.shown.size;
  }
}

function dist(c: Chunk, p: XZ): number {
  return Math.hypot(Math.max(c.x0 - p.x, 0, p.x - (c.x0 + c.size)), Math.max(c.z0 - p.z, 0, p.z - (c.z0 + c.size)));
}

function overlaps(a: Chunk, b: Chunk): boolean {
  return a.x0 < b.x0 + b.size && b.x0 < a.x0 + a.size && a.z0 < b.z0 + b.size && b.z0 < a.z0 + a.size;
}
