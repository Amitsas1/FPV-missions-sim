import * as THREE from 'three/webgpu';
import { attribute, color, mix, positionGeometry, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { FURNITURE, type FurnitureKind, isOutdoor } from '../world/town/furniture';
import { indoors } from './roomLook';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/** One piece of furniture in the world: where its bottom centre is, which way it faces, how big it is. */
export interface FurniturePiece {
  kind: FurnitureKind;
  x: number;
  y: number;
  z: number;
  /** Turn about the up axis (0: its front faces world +z). */
  yaw: number;
  /** [width, height, depth] in its own frame (front to back is depth). */
  size: readonly [number, number, number];
  /** It stands in a house (not on a terrace): lit by the light of its room. */
  indoor?: boolean;
  /** That light, from above and at its front (see roomsView.ts). */
  lit?: readonly [THREE.Color, THREE.Color];
  /** A lamp that is on (those in the assembly hall are off by day). */
  on?: boolean;
}

/**
 * Models are drawn only within this distance of the camera, metres, on High
 * and on Low (phones): the furniture indoors, and the props outdoors (bins,
 * gas bottles, a covered car), which are seen from further away.
 */
export const FURNITURE_RANGE = { high: { indoor: 50, outdoor: 85 }, low: { indoor: 30, outdoor: 55 } };
export type FurnitureRange = (typeof FURNITURE_RANGE)['high'];
/** How far the camera moves before the nearby pieces are worked out again, metres. */
const RESORT = 4;

/** The parts of one model, ready to draw many times. */
interface Kind {
  kind: FurnitureKind;
  indoor: boolean;
  pieces: FurniturePiece[];
  meshes: THREE.InstancedMesh[];
  /** Each mesh's own transform, inside a model squeezed to a 1 m cube (bottom centre at the origin). */
  offsets: THREE.Matrix4[];
  /** The light of the pieces drawn, two colours each (indoors). */
  light: THREE.InstancedBufferAttribute[];
  /** Which of them are lamps that are on: 1 or 0 (chandeliers). */
  on?: THREE.InstancedBufferAttribute;
}

/** A chandelier's cloth shades and glass bowl, lit from within. They share a picture with its brass arms: what is pale in it glows, most at the height of the bulbs. */
function shadesGlow(m: THREE.MeshStandardNodeMaterial, geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox as THREE.Box3;
  const up = (positionGeometry as ShaderNode).y.sub(min.y).div(max.y - min.y) as ShaderNode;
  const near = up.sub(BULBS).div(0.12).pow(2).negate().exp() as ShaderNode;
  const c = (texture(m.map as THREE.Texture, uv()) as ShaderNode).rgb as ShaderNode;
  m.emissiveNode = c.mul(vec3(1, 0.68, 0.38)).mul(smoothstep(0.45, 0.7, c.b.div(c.r.max(0.01)))).mul(near.mul(1.1).add(0.35)).mul(attribute('on', 'float'));
}
/** How high up a chandelier its bulbs are, as a part of its height. */
const BULBS = 0.36;
/** How brightly the bulbs themselves shine: off, and on. */
const BULB = [1.5, 6] as const;

/** The light of a room without its own (the assembly hall). */
const PLAIN = [new THREE.Color(0.85, 0.8, 0.72), new THREE.Color(0.7, 0.66, 0.6)] as const;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * The furniture inside the buildings: free CC0 models from Poly Haven
 * (public/models), each drawn once per kind for all its pieces
 * (instancing). Only pieces near the camera are drawn. `ready` resolves
 * true once every model has loaded, false if any failed: then none are
 * shown and the plain stand-in boxes stay.
 */
export class FurnitureView {
  readonly group = new THREE.Group();
  readonly ready: Promise<boolean>;
  private readonly kinds = new Map<string, Kind>();
  private readonly last = new THREE.Vector3(Infinity, 0, 0);

  constructor(pieces: FurniturePiece[], private readonly range: FurnitureRange = FURNITURE_RANGE.high) {
    for (const p of pieces) {
      const indoor = p.indoor === true;
      const key = `${p.kind}${indoor ? ' indoors' : ''}`;
      let k = this.kinds.get(key);
      if (!k) this.kinds.set(key, (k = { kind: p.kind, indoor, pieces: [], meshes: [], offsets: [], light: [] }));
      k.pieces.push(p);
    }
    this.group.visible = false;
    this.ready = this.load();
  }

  private async load(): Promise<boolean> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const results = await Promise.all(
      [...this.kinds.values()].map(async (k) => {
        const { kind } = k;
        try {
          const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${FURNITURE[kind].file}.glb`);
          this.build(kind, k, gltf.scene);
          return true;
        } catch (err) {
          console.warn(`Furniture model ${kind} did not load; plain boxes are drawn instead.`, err);
          return false;
        }
      }),
    );
    const ok = results.every(Boolean);
    this.group.visible = ok;
    this.last.set(Infinity, 0, 0); // place the nearby pieces on the next update
    return ok;
  }

  private build(kind: FurnitureKind, k: Kind, root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const size = bounds.getSize(new THREE.Vector3());
    const centre = bounds.getCenter(new THREE.Vector3());
    // squeeze the model into a 1 m cube standing on the origin
    const norm = new THREE.Matrix4()
      .makeScale(1 / size.x, 1 / size.y, 1 / size.z)
      .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -bounds.min.y, -centre.z));
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const m = material as THREE.MeshStandardMaterial;
        // the scanned boulder is reddish; the stones here are pale limestone
        if (kind === 'rock') {
          m.map = null;
          m.color = new THREE.Color(0xa08f70);
          m.vertexColors = false;
          m.metalness = 0;
          m.metalnessMap = m.roughnessMap = null;
          m.roughness = 0.95;
        }
      }
      let geometry = mesh.geometry;
      let material = mesh.material;
      if (k.indoor) {
        // (indoors the sky does not reach: each piece is lit by its room)
        geometry = new THREE.BufferGeometry();
        for (const [name, a] of Object.entries(mesh.geometry.attributes)) geometry.setAttribute(name, a);
        geometry.setIndex(mesh.geometry.index);
        if (!k.light.length) k.light = [0, 1].map(() => new THREE.InstancedBufferAttribute(new Float32Array(k.pieces.length * 3), 3));
        geometry.setAttribute('lit', k.light[0]);
        geometry.setAttribute('side', k.light[1]);
        material = Array.isArray(material) ? material.map((m) => indoors(m as THREE.MeshStandardMaterial)) : indoors(material as THREE.MeshStandardMaterial);
        if (kind === 'chandelier') {
          k.on ??= new THREE.InstancedBufferAttribute(new Float32Array(k.pieces.length), 1);
          geometry.setAttribute('on', k.on);
          for (const m of [material].flat() as THREE.MeshStandardNodeMaterial[]) {
            if (/bulb/i.test(m.name)) m.emissiveNode = color(0xffe0b0).mul(mix(BULB[0], BULB[1], attribute('on', 'float') as ShaderNode));
            else shadesGlow(m, geometry);
          }
        }
      }
      const inst = new THREE.InstancedMesh(geometry, material, k.pieces.length);
      inst.count = 0;
      inst.frustumCulled = false; // the nearby pieces are picked on the CPU instead
      inst.receiveShadow = true;
      // the bigger things outdoors cast shadows; furniture is in the rooms' shade already
      inst.castShadow = isOutdoor(kind) && FURNITURE[kind].size[1] > 0.8;
      k.meshes.push(inst);
      k.offsets.push(norm.clone().multiply(mesh.matrixWorld));
      this.group.add(inst);
    });
  }

  /** Works out the nearby pieces again on the next update (their light has loaded). */
  refresh(): void {
    this.last.set(Infinity, 0, 0);
  }

  /** Shows the pieces near the camera (call every frame; it only works when the camera has moved a few metres). */
  update(camera: THREE.Vector3): void {
    if (!this.group.visible) return;
    const c = camera;
    if (c.distanceToSquared(this.last) < RESORT * RESORT) return;
    this.last.copy(c);
    for (const k of this.kinds.values()) {
      const { kind } = k;
      const r = kind === 'rock' ? 46 : isOutdoor(kind) ? this.range.outdoor : this.range.indoor;
      const r2 = r * r;
      let n = 0;
      for (const p of k.pieces) {
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        const dz = p.z - c.z;
        if (dx * dx + dy * dy + dz * dz > r2) continue;
        _m.compose(_p.set(p.x, p.y, p.z), _q.setFromAxisAngle(UP, p.yaw), _s.set(p.size[0], p.size[1], p.size[2]));
        k.meshes.forEach((mesh, i) => {
          mesh.setMatrixAt(n, _m.clone().multiply(k.offsets[i]));
        });
        k.light.forEach((a, i) => (p.lit ?? PLAIN)[i].toArray(a.array, n * 3));
        k.on?.setX(n, p.on ? 1 : 0);
        n++;
      }
      for (const a of k.light) a.needsUpdate = true;
      if (k.on) k.on.needsUpdate = true;
      for (const mesh of k.meshes) {
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
