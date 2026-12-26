import * as THREE from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  dFdx,
  dFdy,
  float,
  floor,
  fract,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  select,
  sin,
  texture,
  time,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { SUN_DIRECTION } from './sky';
import { TREE_KINDS, type Tree, type TreeKind } from '../world/town/trees';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const loose = <T>(f: T): ((...a: ShaderNode[]) => ShaderNode) => f as never;
const [pick, unit, blend] = [loose(select), loose(normalize), loose(mix)];

/**
 * Draws the village's trees. The shapes are grown offline (tools/trees/)
 * to fill exactly the canopies the drone collides with, and come in three
 * versions:
 *  - near: trunk, limbs and a few hundred leafy twigs, casting shadows
 *  - mid: the same tree with fewer, bigger twigs and only its main limbs
 *  - far: one flat picture turned to the camera, photographed from the near
 *    version (8 sides at 3 heights), with each pixel's direction stored too,
 *    so the sun lights it the same way
 * Which tree uses which is worked out again when the camera has moved a few metres.
 */

/** Trees nearer than `near`/`mid` metres use those versions; within `shadow` they cast shadows. */
export const TREE_DETAIL = {
  high: { near: 62, mid: 150, shadow: 70 },
  low: { near: 26, mid: 80, shadow: 45 },
};

interface Version { v: number; i: number; at: number; ix: number }
interface ShapeInfo { kind: TreeKind; near: Version; mid: Version; centre: number; half: number }
interface TreeFile { shapes: ShapeInfo[]; cols: number; rows: number; elevations: number[] }

const AROUND = 8;

function readShape(buffer: ArrayBuffer, base: number, s: Version): THREE.BufferGeometry {
  const at = base + s.at;
  const raw = new DataView(buffer, at, s.v * 17);
  const position = new Float32Array(s.v * 3);
  const normal = new Float32Array(s.v * 3);
  const colour = new Float32Array(s.v * 4);
  const uv = new Float32Array(s.v * 2);
  for (let k = 0; k < s.v; k++) {
    const o = k * 16;
    for (let q = 0; q < 3; q++) {
      position[k * 3 + q] = (raw.getInt16(o + q * 2, true) / 32767) * 12;
      normal[k * 3 + q] = raw.getInt8(o + 6 + q) / 127;
      colour[k * 4 + q] = (raw.getUint8(o + 9 + q) / 255) ** 2;
    }
    colour[k * 4 + 3] = raw.getUint8(s.v * 16 + k) / 255; // how much it moves in the wind
    uv[k * 2] = raw.getUint16(o + 12, true) / 3000;
    uv[k * 2 + 1] = raw.getUint16(o + 14, true) / 3000;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('leaf', new THREE.BufferAttribute(colour, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer.slice(base + s.ix, base + s.ix + s.i * 2)), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, 0), 12);
  return g;
}

/** Leaves let some sun through and scatter it, so their dark side isn't as dark as a wall's: lean the normal to the sun. */
const softened = (n: ShaderNode): ShaderNode => {
  const [x, y, z] = SUN_DIRECTION.toArray();
  return unit(n.add(vec3(x, y, z).mul(0.42)));
};

/**
 * What leaves and grass are made of: dull, almost without a shine (the usual
 * shine at a grazing angle puts a pale blue veil over cut-outs, which are
 * always seen edge-on somewhere), and with shadows that fall into the crown a
 * little, instead of as a hard line across each cut-out.
 */
export function foliage(deep: number, roughness = 0.85): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness, metalness: 0, specularIntensity: 0.3 });
  const [x, y, z] = SUN_DIRECTION.toArray();
  if (deep) m.receivedShadowPositionNode = (positionWorld as ShaderNode).add(vec3(x, y, z).mul(deep)) as never;
  return m;
}

/** Leaves in a dry summer: less of a vivid green. */
const dusty = (c: ShaderNode): ShaderNode => (blend as ShaderNode)(vec3(c.dot(vec3(0.3, 0.6, 0.1))), c, 0.78);

/** Sunlight that comes through the leaves: a little everywhere, much more when you look towards the sun through them. */
const through = (leaf: ShaderNode): ShaderNode => {
  const [x, y, z] = SUN_DIRECTION.toArray();
  const look = (positionWorld as ShaderNode).sub(cameraPosition).normalize();
  const toSun = look.dot(vec3(x, y, z)).max(0).pow(3);
  return leaf.mul(vec3(1.1, 1.05, 0.7)).mul(toSun.mul(0.5).add(0.2));
};

/** Cut-outs get thinner as they shrink with distance; this keeps their area: a lower threshold for smaller copies. */
const cutoff = (uv: ShaderNode, size: number, at: number): ShaderNode => {
  const px = uv.mul(size);
  const dx = dFdx(px) as ShaderNode;
  const dy = dFdy(px) as ShaderNode;
  const lod = dx.dot(dx).max(dy.dot(dy)).max(1).log2().mul(0.5);
  return float(at).div(lod.mul(0.28).add(1));
};

/** Everything the leafy materials share: the twig sheet and the bark. */
export class Leaves {
  readonly sheet: THREE.TextureNode;
  readonly bark: THREE.TextureNode;
  readonly material = foliage(0.55, 0.8);
  /** How much the wind moves them, metres at the tips. */
  readonly wind = uniform(0.045);

  constructor() {
    const blank = new THREE.DataTexture(new Uint8Array([90, 100, 70, 255]), 1, 1);
    blank.needsUpdate = true;
    const m = this.material;
    m.side = THREE.DoubleSide;
    const uvs = varying(attribute('uv', 'vec2') as ShaderNode) as ShaderNode;
    const tone = varying(attribute('leaf', 'vec4') as ShaderNode) as ShaderNode;
    const shade = varying(attribute('shade', 'vec3') as ShaderNode) as ShaderNode;
    this.sheet = texture(blank, uvs);
    this.bark = texture(blank, uvs.mul(vec2(1, 0.9)));
    const wood = uvs.x.greaterThan(1.5);
    const leaf = (this.sheet as ShaderNode);
    m.colorNode = Fn(() => {
      const bark = (this.bark as ShaderNode).r.mul(1.7).add(0.15);
      const c = pick(wood, tone.rgb.mul(bark), dusty(leaf.rgb.mul(tone.rgb).mul(shade)));
      return vec4(c, pick(wood, float(1), leaf.a));
    })();
    m.emissiveNode = pick(wood, vec3(0), through(leaf.rgb.mul(tone.rgb).mul(shade)));
    m.alphaTestNode = pick(wood, float(0.1), cutoff(uvs, 2048, 0.46));
    smoothCutout(m);
    // both sides of a leaf are lit by the canopy's shape, not by which side we see
    const n = varying(attribute('normal', 'vec3') as ShaderNode) as ShaderNode;
    const turn = varying(attribute('turn', 'vec2') as ShaderNode) as ShaderNode;
    const world = vec3(n.x.mul(turn.y).add(n.z.mul(turn.x)), n.y, n.z.mul(turn.y).sub(n.x.mul(turn.x)));
    m.normalNode = toView(pick(wood, unit(world), softened(world)));
    const flex = (attribute('leaf', 'vec4') as ShaderNode).w;
    const spot = (attribute('spot', 'vec4') as ShaderNode);
    m.positionNode = Fn(() => {
      const t = attribute('turn', 'vec2') as ShaderNode;
      const p = positionGeometry as ShaderNode;
      const world = vec3(p.x.mul(t.y).add(p.z.mul(t.x)), p.y, p.z.mul(t.y).sub(p.x.mul(t.x))).mul(spot.w).add(spot.xyz);
      // gusts roll over the hillside; leaves tremble a little on top
      const gust = sin((time as ShaderNode).mul(1.1).add(world.x.mul(0.09)).add(world.z.mul(0.06))).mul(0.6).add(0.7);
      const sway = sin((time as ShaderNode).mul(2.3).add(world.x.mul(1.3)).add(world.y.mul(0.8)));
      const flutter = sin((time as ShaderNode).mul(5.1).add(world.z.mul(3.7)).add(world.y.mul(2.9)));
      return world.add(vec3(sway.mul(0.8).add(gust), flutter.mul(0.35), sway.mul(0.5).add(flutter.mul(0.3))).mul(flex.mul(flex)).mul(this.wind));
    })();
  }

  async load(low: boolean, anisotropy: number): Promise<void> {
    const [leaves, bark] = await Promise.all([picture(`tree-leaves${low ? '-low' : ''}`, true, anisotropy), picture('bark', false, anisotropy)]);
    if (leaves) this.sheet.value = leaves;
    if (bark) {
      bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
      this.bark.value = bark;
    }
    this.material.needsUpdate = true;
  }
}

const toView = (n: ShaderNode): ShaderNode => n.transformDirection(cameraViewMatrix);

export async function picture(name: string, colour: boolean, anisotropy = 4): Promise<THREE.Texture | null> {
  try {
    const t = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}village/${name}.webp`);
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    t.flipY = false;
    return t;
  } catch (err) {
    console.warn(`Picture ${name} did not load.`, err);
    return null;
  }
}

/**
 * Leaf edges are drawn partly covered, for smooth outlines (alpha to
 * coverage). The picture on the page must stay solid there, or the page
 * shows through as a pale fringe: so write the colour, never the coverage.
 */
export function smoothCutout(m: THREE.Material): void {
  m.alphaToCoverage = true;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.ZeroFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
}

/** Many copies of one shape, each with its own place, turn and tint. */
class Copies {
  readonly mesh: THREE.Mesh;
  private readonly spot: THREE.InstancedBufferAttribute;
  private readonly turn: THREE.InstancedBufferAttribute;
  private readonly shade: THREE.InstancedBufferAttribute;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  count = 0;

  constructor(shape: THREE.BufferGeometry, material: THREE.Material, max: number) {
    const g = this.geometry;
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
    g.setIndex(shape.index);
    this.spot = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.turn = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    this.shade = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    for (const a of [this.spot, this.turn, this.shade]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('spot', this.spot);
    g.setAttribute('turn', this.turn);
    g.setAttribute('shade', this.shade);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  start(): void {
    this.count = 0;
  }

  add(t: Placed): void {
    const k = this.count++;
    this.spot.setXYZW(k, t.x, t.y, t.z, t.scale);
    this.turn.setXY(k, t.sin, t.cos);
    this.shade.setXYZ(k, t.tint[0], t.tint[1], t.tint[2]);
  }

  done(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const a of [this.spot, this.turn, this.shade]) a.needsUpdate = true;
  }
}

interface Placed { x: number; y: number; z: number; scale: number; sin: number; cos: number; tint: [number, number, number] }

/** The far trees: pictures that turn to the camera. */
class FarTrees {
  readonly mesh: THREE.Mesh;
  private readonly spot: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private count = 0;

  constructor(max: number, file: TreeFile, colour: THREE.Texture, facing: THREE.Texture) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.spot = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    g.setAttribute('spot', this.spot);
    g.setAttribute('look', this.look);
    g.setAttribute('shade', this.tint);
    const m = foliage(0);
    const spot = attribute('spot', 'vec4') as ShaderNode;
    const look = attribute('look', 'vec3') as ShaderNode; // sin yaw, cos yaw, shape
    const corner = (positionGeometry as ShaderNode).xy;
    const eye = unit((cameraPosition as ShaderNode).sub(spot.xyz));
    const right = unit(vec3(eye.z, 0, eye.x.negate()));
    const up = eye.cross(right);
    m.positionNode = spot.xyz.add(right.mul(corner.x).add(up.mul(corner.y)).mul(spot.w));
    // which of the photographs: the way we see it, in the tree's own directions
    const side = vec2(eye.x.mul(look.y).sub(eye.z.mul(look.x)), eye.z.mul(look.y).add(eye.x.mul(look.x)));
    const turn = varying(side.x.atan(side.y).div(2 * Math.PI).add(1).fract().mul(AROUND)) as ShaderNode;
    const [e0, e1, e2] = file.elevations;
    const height = eye.y.asin().mul(180 / Math.PI);
    const row = varying(pick(height.lessThan(e1), height.sub(e0).div(e1 - e0).max(0), height.sub(e1).div(e2 - e1).min(1).add(1))) as ShaderNode;
    const inCell = varying(corner.mul(vec2(0.5, -0.5)).add(0.5)) as ShaderNode;
    const shape = varying(look.z) as ShaderNode;
    const cell = (a: ShaderNode, e: ShaderNode): ShaderNode => {
      const n = floor(shape.add(0.5)).mul(3).add(e).mul(AROUND).add(a.mod(AROUND));
      const col = n.mod(file.cols);
      return vec2(col, floor(n.div(file.cols).add(0.001))).add(inCell.mul(0.984).add(0.008)).div(vec2(file.cols, file.rows));
    };
    const grads = [dFdx(inCell).div(vec2(file.cols, file.rows)), dFdy(inCell).div(vec2(file.cols, file.rows))];
    // the two nearest sides, and the two nearest heights, blended
    const read = (map: THREE.Texture): ShaderNode => {
      const at = (a: ShaderNode, e: ShaderNode): ShaderNode => (texture(map, cell(a, e)) as ShaderNode).grad(grads[0], grads[1]);
      const a = floor(turn);
      const e = floor(row).min(1);
      const sharp = (k: ShaderNode): ShaderNode => k.sub(0.5).mul(1.7).add(0.5).clamp(0, 1);
      const fa = sharp(fract(turn));
      const fe = sharp(row.sub(e));
      return blend(blend(at(a, e), at(a.add(1), e), fa), blend(at(a, e.add(1)), at(a.add(1), e.add(1)), fa), fe);
    };
    const c = read(colour).toVar();
    const tint = varying(attribute('shade', 'vec3') as ShaderNode) as ShaderNode;
    m.colorNode = vec4(dusty(c.rgb.mul(tint)), c.a);
    m.emissiveNode = through(c.rgb.mul(tint));
    m.alphaTestNode = cutoff(inCell, 128, 0.42);
    smoothCutout(m);
    const yaw = varying(look.xy) as ShaderNode;
    const n = read(facing).xyz.mul(2).sub(1);
    m.normalNode = toView(softened(unit(vec3(n.x.mul(yaw.y).add(n.z.mul(yaw.x)), n.y, n.z.mul(yaw.y).sub(n.x.mul(yaw.x))))));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
  }

  start(): void {
    this.count = 0;
  }

  add(t: Placed, shape: number, info: ShapeInfo): void {
    const k = this.count++;
    this.spot.setXYZW(k, t.x, t.y + info.centre * t.scale, t.z, info.half * 1.03 * t.scale);
    this.look.setXYZ(k, t.sin, t.cos, shape);
    this.tint.setXYZ(k, t.tint[0], t.tint[1], t.tint[2]);
  }

  done(): void {
    this.geometry.instanceCount = this.count;
    for (const a of [this.spot, this.look, this.tint]) a.needsUpdate = true;
  }
}

/** The colour of one tree: its shade, a touch greener or drier than its neighbours. */
function tintOf(t: Tree): [number, number, number] {
  const k = Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453;
  const dry = (k - Math.floor(k)) * 2 - 1;
  return [t.shade * (1 + 0.10 * dry), t.shade, t.shade * (1 - 0.10 * dry)];
}

export class TreeView {
  readonly group = new THREE.Group();
  readonly leaves = new Leaves();
  /** Resolves when the trees can be drawn. */
  readonly ready: Promise<void>;
  private file: TreeFile | null = null;
  /** Per shape: near with shadows, mid. */
  private readonly copies: Copies[][] = [];
  private far: FarTrees | null = null;
  private readonly placed: { t: Placed; shape: number }[] = [];
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  /** How many trees are drawn detailed right now (for tests). */
  nearCount = 0;

  constructor(trees: Tree[], private readonly range: { near: number; mid: number; shadow: number }, private readonly low: boolean) {
    this.ready = this.load(trees).catch((err: unknown) => console.warn('The trees did not load.', err));
  }

  private async load(trees: Tree[]): Promise<void> {
    const end = this.low ? '-low' : '';
    const [buffer, colour, facing] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}village/trees.bin`).then((r) => r.arrayBuffer()),
      picture(`tree-far${end}`, true),
      picture(`tree-far-n${end}`, false),
      this.leaves.load(this.low, 8),
    ]);
    const headSize = new DataView(buffer).getUint32(0, true);
    const file = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headSize))) as TreeFile;
    const byKind = new Map(TREE_KINDS.map((k) => [k, file.shapes.flatMap((s, i) => (s.kind === k ? [i] : []))]));
    const counts = file.shapes.map(() => 0);
    trees.forEach((t, i) => {
      const shapes = byKind.get(t.kind)!;
      const shape = shapes[Math.floor(Math.abs(Math.sin(i * 91.7) * 1000)) % shapes.length];
      counts[shape]++;
      this.placed.push({ shape, t: { x: t.x, y: t.y, z: t.z, scale: t.scale, sin: Math.sin(t.yaw), cos: Math.cos(t.yaw), tint: tintOf(t) } });
    });
    file.shapes.forEach((s, i) => {
      const versions = [s.near, s.mid].map((v) => new Copies(readShape(buffer, 4 + headSize, v), this.leaves.material, Math.max(1, counts[i])));
      for (const v of versions) {
        v.mesh.receiveShadow = true;
        this.group.add(v.mesh);
      }
      versions[0].mesh.castShadow = true;
      versions[1].mesh.castShadow = this.low;
      this.copies.push(versions);
    });
    if (colour && facing) {
      this.far = new FarTrees(trees.length, file, colour, facing);
      this.group.add(this.far.mesh);
    }
    this.file = file;
    this.last.set(Infinity, 0, 0);
  }

  /** Re-sort trees by distance when the camera has moved more than a few metres. */
  update(camera: THREE.Vector3): void {
    if (!this.file || this.last.distanceToSquared(camera) < 16) return;
    this.last.copy(camera);
    const near = this.range.near ** 2;
    const mid = this.range.mid ** 2;
    this.nearCount = 0;
    for (const v of this.copies) for (const c of v) c.start();
    this.far?.start();
    for (const { t, shape } of this.placed) {
      // bigger trees keep their detail for longer
      const size = Math.max(0.5, this.file.shapes[shape].half * t.scale / 4.2);
      const d2 = ((t.x - camera.x) ** 2 + (t.y - camera.y) ** 2 + (t.z - camera.z) ** 2) / (size * size);
      if (d2 < near) this.copies[shape][0].add(t);
      else if (d2 < mid) this.copies[shape][1].add(t);
      else this.far?.add(t, shape, this.file.shapes[shape]);
      if (d2 < mid) this.nearCount++;
    }
    for (const v of this.copies) for (const c of v) c.done();
    this.far?.done();
  }
}
