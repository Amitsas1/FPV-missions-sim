import * as THREE from 'three/webgpu';
import { crown, villageMap } from './village';
import { TREE_KINDS, TREE_SHAPES, type Tree, type TreeKind } from '../world/town/trees';

/**
 * Draws the village's trees. Use crossed cutouts for broad crowns and
 * keep three-dimensional cypresses. Each kind is instanced: every
 * olive tree in one draw call, turned, sized and shaded differently.
 *
 * Trees near the camera use the detailed shape (and cast shadows); the rest
 * use a simple one. Which trees are near is worked out again whenever the
 * camera has moved a few metres.
 */

/** Leaf and bark colours per kind (before each tree's own shade). */
const COLOURS: Record<TreeKind, { leaf: number; bark: number }> = {
  olive: { leaf: 0x7d8a5c, bark: 0x6b6357 },
  cypress: { leaf: 0x34502e, bark: 0x5b4a3a },
  pine: { leaf: 0x4d6a35, bark: 0x6a4e3a },
  oak: { leaf: 0x557a37, bark: 0x5a4838 },
  bush: { leaf: 0x5d7d3c, bark: 0x5a4838 },
};

/** Plain arrays for a geometry with positions, normals and colours. */
class Shape {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly c: number[] = [];

  tri(a: number[], b: number[], c: number[], na: number[], nb: number[], nc: number[], ca: number[], cb: number[], cc: number[]): void {
    this.p.push(...a, ...b, ...c);
    this.n.push(...na, ...nb, ...nc);
    this.c.push(...ca, ...cb, ...cc);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const linear = (hex: number): number[] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** The canopy as a whole, for its rounded shading. */
interface Crown {
  cy: number;
  rx: number;
  ry: number;
}

/**
 * A lumpy blob of leaves: an icosahedron with its corners pushed in and out.
 * Its normals lean towards the whole canopy's, so the tree is shaded as one
 * rounded mass with bumps, and it is darker underneath (leaves shade leaves).
 */
function blob(out: Shape, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, crown: Crown, leaf: number[], rand: () => number, detail: number): void {
  // detail -1: an octahedron (8 triangles), for trees far away
  const ico = detail < 0 ? new THREE.OctahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, detail);
  const pos = ico.getAttribute('position');
  const bump = new Map<string, number>();
  const corner = (i: number): { p: number[]; n: number[]; c: number[] } => {
    const v = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const key = v.map((x) => x.toFixed(3)).join();
    let k = bump.get(key);
    if (k === undefined) bump.set(key, (k = 0.8 + rand() * 0.4));
    const p = [cx + v[0] * sx * k, cy + v[1] * sy * k, cz + v[2] * sz * k];
    // the canopy's own normal (an ellipsoid round its centre), mixed with the blob's
    const e = [p[0] / (crown.rx * crown.rx), (p[1] - crown.cy) / (crown.ry * crown.ry), p[2] / (crown.rx * crown.rx)];
    const el = Math.hypot(e[0], e[1], e[2]) || 1;
    const n = [0.55 * (e[0] / el) + 0.45 * v[0], 0.55 * (e[1] / el) + 0.45 * v[1], 0.55 * (e[2] / el) + 0.45 * v[2]];
    const nl = Math.hypot(n[0], n[1], n[2]);
    const up = Math.min(1, Math.max(0, (p[1] - (crown.cy - crown.ry)) / (2 * crown.ry)));
    const light = (0.62 + 0.5 * up) * (0.54 + rand() * 0.8);
    return { p, n: n.map((x) => x / nl), c: leaf.map((x) => x * light) };
  };
  for (let i = 0; i < pos.count; i += 3) {
    const a = corner(i);
    const b = corner(i + 1);
    const c = corner(i + 2);
    out.tri(a.p, b.p, c.p, a.n, b.n, c.n, a.c, b.c, c.c);
  }
  ico.dispose();
}

/** A tapering trunk with `sides` flat sides, leaning a little. */
function trunk(out: Shape, h: number, r: number, sides: number, lean: number[], bark: number[]): void {
  for (let i = 0; i < sides; i++) {
    const a0 = (2 * Math.PI * i) / sides;
    const a1 = (2 * Math.PI * (i + 1)) / sides;
    const b0 = [r * Math.cos(a0), -0.4, r * Math.sin(a0)];
    const b1 = [r * Math.cos(a1), -0.4, r * Math.sin(a1)];
    const t0 = [0.55 * r * Math.cos(a0) + lean[0], h, 0.55 * r * Math.sin(a0) + lean[1]];
    const t1 = [0.55 * r * Math.cos(a1) + lean[0], h, 0.55 * r * Math.sin(a1) + lean[1]];
    const n0 = [Math.cos(a0), 0.2, Math.sin(a0)];
    const n1 = [Math.cos(a1), 0.2, Math.sin(a1)];
    const dark = bark.map((x) => x * 0.75);
    out.tri(b0, t1, b1, n0, n1, n1, dark, bark, dark);
    out.tri(b0, t0, t1, n0, n0, n1, dark, bark, bark);
  }
}

/** The detailed shape of one kind of tree, at scale 1, standing at the origin. */
export function treeShape(kind: TreeKind): THREE.BufferGeometry {
  const s = TREE_SHAPES[kind];
  const col = COLOURS[kind];
  const leaf = linear(col.leaf);
  const bark = linear(col.bark);
  const rand = random(kind.length * 977 + kind.charCodeAt(0));
  const out = new Shape();
  const crown: Crown = { cy: s.cy, rx: s.rx, ry: s.ry };
  if (kind === 'cypress') {
    // tall and narrow: a pointed column of leaves
    trunk(out, s.trunkH + 0.5, s.trunkR, 5, [0, 0], bark);
    const rings = 17;
    const sides = 9;
    const bottom = s.cy - s.ry;
    const ring = (k: number): number[][] => {
      const t = k / rings;
      const r = k === rings ? 0.02 : s.rx * Math.pow(Math.sin(Math.PI * Math.min(0.92, 0.12 + t * 0.95)), 0.8) * (0.9 + rand() * 0.2);
      return Array.from({ length: sides }, (_, i) => {
        const a = (2 * Math.PI * (i + k * 0.37)) / sides;
        const tuft = r * (0.8 + rand() * 0.4);
        return [tuft * Math.cos(a), bottom + t * 2 * s.ry + rand() * 0.19, tuft * Math.sin(a)];
      });
    };
    const rs = Array.from({ length: rings + 1 }, (_, k) => ring(k));
    const shade = (p: number[]): number[] => {
      const up = (p[1] - bottom) / (2 * s.ry);
      return leaf.map((x) => x * (0.6 + 0.5 * up) * (0.92 + rand() * 0.16));
    };
    const norm = (p: number[]): number[] => {
      const l = Math.hypot(p[0], 0.35, p[2]);
      return [p[0] / l, 0.35 / l, p[2] / l];
    };
    for (let k = 0; k < rings; k++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const a = rs[k][i];
        const b = rs[k][j];
        const c = rs[k + 1][j];
        const d = rs[k + 1][i];
        out.tri(a, c, b, norm(a), norm(c), norm(b), shade(a), shade(c), shade(b));
        out.tri(a, d, c, norm(a), norm(d), norm(c), shade(a), shade(d), shade(c));
      }
    }
    // closed underneath
    const base = rs[0];
    for (let i = 1; i + 1 < sides; i++) out.tri(base[0], base[i], base[i + 1], [0, -1, 0], [0, -1, 0], [0, -1, 0], leaf.map((x) => x * 0.5), leaf.map((x) => x * 0.5), leaf.map((x) => x * 0.5));
    return out.geometry();
  }
  if (s.trunkH > 0) trunk(out, s.cy, s.trunkR, kind === 'olive' ? 5 : 6, kind === 'olive' ? [0.35, -0.2] : [0.1, 0.05], bark);
  // a few overlapping blobs filling the canopy
  const blobs = kind === 'bush' ? 3 : kind === 'olive' ? 5 : 6;
  for (let i = 0; i < blobs; i++) {
    const a = (2 * Math.PI * i) / blobs + rand() * 0.6;
    const out_ = i === 0 ? 0 : 0.45 + rand() * 0.2;
    const r = kind === 'pine' ? 0.5 : 0.6;
    const bx = Math.cos(a) * s.rx * out_ * 0.6;
    const bz = Math.sin(a) * s.rx * out_ * 0.6;
    const by = s.cy + (rand() - 0.4) * s.ry * (kind === 'pine' ? 0.4 : 0.5);
    blob(out, bx, by, bz, s.rx * r * 1.1, s.ry * (kind === 'pine' ? 0.75 : 0.7), s.rx * r * 1.1, crown, leaf, rand, 0);
  }
  return out.geometry();
}

/** The simple far-away shape: a rough ball of leaves (and a stick of a trunk). */
export function farTreeShape(kind: TreeKind): THREE.BufferGeometry {
  const s = TREE_SHAPES[kind];
  const col = COLOURS[kind];
  const out = new Shape();
  const crown: Crown = { cy: s.cy, rx: s.rx, ry: s.ry };
  // only trees with a tall bare trunk show it from far away
  if (s.trunkH > 3) trunk(out, s.cy, s.trunkR * 1.3, 3, [0, 0], linear(col.bark));
  blob(out, 0, s.cy, 0, s.rx, s.ry, s.rx, crown, linear(col.leaf), random(5), -1);
  return out.geometry();
}

/**
 * Trees nearer than `detail` get the detailed shape, metres; those within
 * `shadow` of it also cast shadows (the sun's shadows only reach about 60 m).
 */
export const TREE_DETAIL = { high: { detail: 150, shadow: 70 }, low: { detail: 100, shadow: 45 } };

/** The three ways a tree is drawn: detailed with a shadow, detailed, simple. */
const BANDS = 3;

export class TreeView {
  readonly group = new THREE.Group();
  readonly leaves = new THREE.MeshBasicNodeMaterial({
    map: villageMap('grove.png'), alphaTest: 0.42, side: THREE.DoubleSide, color: 0xd4d3c7,
  });
  /** Per kind: [detailed with shadows, detailed, simple]. */
  private readonly meshes: THREE.InstancedMesh[][] = [];
  private readonly byKind: { trees: Tree[]; matrices: THREE.Matrix4[]; colours: THREE.Color[] }[] = [];
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  /** How many trees are drawn detailed right now (for tests). */
  nearCount = 0;

  constructor(
    trees: Tree[],
    material: THREE.Material,
    private readonly range: { detail: number; shadow: number },
  ) {
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const kind of TREE_KINDS) {
      const list = trees.filter((t) => t.kind === kind);
      const matrices = list.map((t) => new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.yaw), new THREE.Vector3(t.scale, t.scale, t.scale)));
      const colours = list.map((t) => new THREE.Color(t.shade, t.shade, t.shade));
      this.byKind.push({ trees: list, matrices, colours });
      const n = Math.max(1, list.length);
      const cypress = kind === 'cypress';
      const detailed = cypress ? treeShape(kind) : crown(kind, true);
      const simple = cypress ? detailed : crown(kind, false);
      const bands = [detailed, detailed, simple].map((g) => new THREE.InstancedMesh(g, cypress ? material : this.leaves, n));
      for (const m of bands) {
        m.count = 0;
        m.frustumCulled = false; // the set of trees changes as you fly
        m.receiveShadow = true;
        m.setColorAt(0, new THREE.Color(1, 1, 1)); // makes its colour buffer
        this.group.add(m);
      }
      bands[0].castShadow = true;
      this.meshes.push(bands);
    }
  }

  /** Re-sort trees by distance when the camera has moved more than a few metres. */
  update(camera: THREE.Vector3): void {
    if (this.last.distanceToSquared(camera) < 25) return;
    this.last.copy(camera);
    const limits = [this.range.shadow ** 2, this.range.detail ** 2];
    this.nearCount = 0;
    this.byKind.forEach((k, i) => {
      const bands = this.meshes[i];
      const counts = new Array<number>(BANDS).fill(0);
      k.trees.forEach((t, j) => {
        const dx = t.x - camera.x;
        const dy = t.y - camera.y;
        const dz = t.z - camera.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const band = d2 < limits[0] ? 0 : d2 < limits[1] ? 1 : 2;
        const m = bands[band];
        m.setMatrixAt(counts[band], k.matrices[j]);
        m.setColorAt(counts[band], k.colours[j]);
        counts[band]++;
      });
      bands.forEach((m, b) => {
        m.count = counts[b];
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      });
      this.nearCount += counts[0] + counts[1];
    });
  }
}
