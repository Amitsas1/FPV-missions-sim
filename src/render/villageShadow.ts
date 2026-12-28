import * as THREE from 'three/webgpu';
import { max, mix, modelWorldMatrix, positionLocal, positionWorld, shadow, smoothstep, uniform, varying } from 'three/tsl';
import { TREE_SHAPES, type Tree } from '../world/town/trees';
import { SUN_DIRECTION } from './sky';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/** Things on this layer are drawn into the village's own shadow map (some, like the tree stand-ins, only there). */
const LAYER = 3;
/** Things on this one are drawn into the sharp shadows near the drone, and nowhere else. */
export const SHADE_LAYER = 4;
/** How much of the land it covers: this far each way from its middle, across the sunbeams (metres). */
const HALF = 560;
/** The middle of what it covers. */
const MIDDLE = new THREE.Vector3(0, 0, -60);

/**
 * Where a face asks whether it is in the sun: always a place on the face
 * itself. (Smoothed edges are worked out from the middle of the pixel, which on
 * a face thinner than a pixel lies past it, in the air: ledges in the shade of
 * a wall got rows of sunlit dots.)
 */
export const shadeAt = (varying as ShaderNode)((modelWorldMatrix as ShaderNode).mul(positionLocal).xyz).setInterpolation('perspective', 'centroid') as ShaderNode;

/**
 * Shadows for the whole village, beyond the sharp ones near the drone. The
 * sun never moves, so this shadow map is drawn once and then only read:
 * distant houses and trees stand on their shadows at no cost per frame.
 */
export class VillageShadow {
  private readonly light = new THREE.DirectionalLight();
  private readonly right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIRECTION).normalize();
  private readonly up = new THREE.Vector3().crossVectors(SUN_DIRECTION, this.right);
  /** The middle and half-width of the sharp shadows, measured across the sunbeams. */
  private readonly near = uniform(new THREE.Vector3(0, 0, 60)) as ShaderNode;

  constructor() {
    const s = this.light.shadow;
    s.autoUpdate = false;
    s.bias = -0.0006;
    s.normalBias = 0.35;
    s.camera.left = s.camera.bottom = -HALF;
    s.camera.right = s.camera.top = HALF;
    s.camera.near = 1;
    s.camera.far = 1500;
    s.camera.layers.set(LAYER);
    s.camera.updateProjectionMatrix();
    this.light.target.position.copy(MIDDLE);
    this.light.position.copy(MIDDLE).addScaledVector(SUN_DIRECTION, 750);
    this.light.updateMatrixWorld();
    this.light.target.updateMatrixWorld();
  }

  /** Sets how many pixels wide the map is (before the first picture). */
  resize(size: number): void {
    this.light.shadow.mapSize.setScalar(size);
  }

  /** The sun's shadow: sharp near the drone, this map beyond, blended where they meet. */
  join(sun: THREE.DirectionalLight): void {
    const p = positionWorld as ShaderNode;
    const across = max(p.dot(uniform(this.right)).sub(this.near.x).abs(), p.dot(uniform(this.up)).sub(this.near.y).abs()) as ShaderNode;
    const away = smoothstep(this.near.z.mul(0.86), this.near.z.mul(0.97), across);
    (sun.shadow as unknown as { shadowNode: ShaderNode }).shadowNode = mix(shadow(sun, sun.shadow) as ShaderNode, shadow(this.light, this.light.shadow) as ShaderNode, away);
  }

  /** Follow the sharp shadows: `centre` is their middle, `half` how far they reach. */
  follow(centre: THREE.Vector3, half: number): void {
    this.near.value.set(centre.dot(this.right), centre.dot(this.up), half);
  }

  /** These throw shadows in the distance too. */
  cast(...things: THREE.Object3D[]): void {
    for (const t of things) t.layers.enable(LAYER);
    this.light.shadow.needsUpdate = true;
  }

  /** Simple stand-ins for the trees, drawn only into this shadow map. */
  trees(trees: Tree[]): THREE.Object3D {
    const tall = trees.filter((t) => TREE_SHAPES[t.kind].cy * t.scale > 1.6);
    const material = new THREE.MeshBasicNodeMaterial();
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), material, tall.length);
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1.3, 1, 5).translate(0, 0.5, 0), material, tall.length);
    const m = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    tall.forEach((t, i) => {
      const s = TREE_SHAPES[t.kind];
      turn.setFromAxisAngle(this.light.up, t.yaw);
      crowns.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y + s.cy * t.scale, t.z), turn, new THREE.Vector3(s.rx * 0.86, s.ry * 0.86, s.rx * 0.8).multiplyScalar(t.scale)));
      trunks.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), turn, new THREE.Vector3(s.trunkR, s.cy, s.trunkR).multiplyScalar(t.scale)));
    });
    const group = new THREE.Group();
    for (const mesh of [crowns, trunks]) {
      mesh.layers.set(LAYER);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    this.light.shadow.needsUpdate = true;
    return group;
  }
}
