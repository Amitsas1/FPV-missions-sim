import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { QualityMode } from '../core/quality';
import { GROUND_COLOUR, SURFACES } from './surfaces';

/** Where the sun is: high in the south-east-ish sky, early afternoon. */
const SUN_DIRECTION = new THREE.Vector3(70, 100, 40).normalize();

/** The sky model is much brighter than the lit town; this brings it into line. */
const SKY_BRIGHTNESS = 0.45;

/** Half the width of the area around the drone that gets sun shadows, metres. */
const SHADOW_HALF = 60;

/** Shadow map size and texture size for each quality. */
const QUALITY = {
  low: { shadow: 1024, suffix: '-512', normals: false },
  high: { shadow: 2048, suffix: '', normals: true },
} as const;

/**
 * The town's materials and light (step 9): photo textures per surface,
 * a sky with the sun in it, and sun shadows around the drone.
 */
export class TownLook {
  /** One material per surface, in SURFACES order. */
  readonly materials: THREE.MeshStandardNodeMaterial[];
  readonly ground: THREE.MeshStandardNodeMaterial;
  readonly sun: THREE.DirectionalLight;
  private readonly loader = new THREE.TextureLoader();
  private readonly cache = new Map<string, Promise<THREE.Texture | null>>();
  private mode: QualityMode | null = null;
  private pending: Promise<void> = Promise.resolve();

  constructor(
    readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGPURenderer,
    private readonly anisotropy: number,
  ) {
    this.materials = SURFACES.map(
      (s) => new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: s.roughness, metalness: 0 }),
    );
    this.ground = new THREE.MeshStandardNodeMaterial({ color: GROUND_COLOUR, roughness: 1, metalness: 0 });

    // light: blue sky from above, warm bounce from the pale stone below, and the sun
    scene.add(new THREE.HemisphereLight(0xcfe4ff, 0xc4c1ba, 1.2));
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.8);
    this.sun.castShadow = true;
    const cam = this.sun.shadow.camera;
    cam.left = -SHADOW_HALF;
    cam.right = SHADOW_HALF;
    cam.top = SHADOW_HALF;
    cam.bottom = -SHADOW_HALF;
    cam.near = 1;
    cam.far = 400;
    cam.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);
    renderer.shadowMap.enabled = true;

    this.makeSky();
  }

  /**
   * A physically based sky (Preetham model, with clouds) drawn once into a
   * cube texture at start-up, so it costs nothing per frame. The fog takes
   * the colour of the sky at the horizon.
   */
  private makeSky(): void {
    const skyScene = new THREE.Scene();
    const sky = new SkyMesh();
    sky.scale.setScalar(100);
    sky.turbidity.value = 3;
    sky.rayleigh.value = 1.2;
    sky.mieCoefficient.value = 0.004;
    sky.mieDirectionalG.value = 0.8;
    sky.cloudCoverage.value = 0.2;
    sky.sunPosition.value.copy(SUN_DIRECTION);
    skyScene.add(sky);
    const target = new THREE.CubeRenderTarget(512, { type: THREE.HalfFloatType });
    const cubeCamera = new THREE.CubeCamera(1, 1000, target);
    cubeCamera.update(this.renderer, skyScene);
    this.scene.background = target.texture;
    this.scene.backgroundIntensity = SKY_BRIGHTNESS;
    this.scene.fog = new THREE.Fog(new THREE.Color(0xb4cde3), 120, 420);
    sky.geometry.dispose();
    (sky.material as THREE.Material).dispose();
  }

  /**
   * Loads the textures for a quality (smaller ones and no bump maps on Low)
   * and puts them on the materials. Resolves when done; a texture that
   * fails to load leaves its surface a plain colour.
   */
  setQuality(mode: QualityMode): Promise<void> {
    // The shadow map's size is fixed at start-up: changing it later blanks the
    // picture (Three.js r187), so a quality change resizes it on the next load.
    if (this.mode === null) this.sun.shadow.mapSize.setScalar(QUALITY[mode].shadow);
    if (mode !== this.mode) {
      this.mode = mode;
      this.pending = this.loadTextures(mode);
    }
    return this.pending;
  }

  private async loadTextures(mode: QualityMode): Promise<void> {
    const q = QUALITY[mode];
    const apply = async (material: THREE.MeshStandardNodeMaterial, name: string, tint: THREE.Color): Promise<void> => {
      const [map, normal] = await Promise.all([
        this.load(`${name}${q.suffix}.webp`),
        q.normals ? this.load(`${name}-n.webp`) : Promise.resolve(null),
      ]);
      if (this.mode !== mode) return; // quality changed again while loading
      material.map = map;
      // the detail map averages one half, so twice the colour keeps the same overall brightness
      material.color.copy(tint).multiplyScalar(map ? 2 : 1);
      material.normalMap = normal;
      material.needsUpdate = true;
    };
    const white = new THREE.Color(1, 1, 1);
    await Promise.all([
      ...SURFACES.map((s, i) => (s.texture ? apply(this.materials[i], s.texture, white) : Promise.resolve())),
      apply(this.ground, 'ground', new THREE.Color(GROUND_COLOUR)),
    ]);
  }

  private load(file: string): Promise<THREE.Texture | null> {
    let p = this.cache.get(file);
    if (!p) {
      p = this.loader
        .loadAsync(`${import.meta.env.BASE_URL}textures/${file}`)
        .then((tex) => {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.colorSpace = THREE.NoColorSpace; // brightness data, not a colour picture
          tex.anisotropy = this.anisotropy;
          return tex;
        })
        .catch((err: unknown) => {
          console.warn(`Texture ${file} did not load; that surface stays a plain colour.`, err);
          return null;
        });
      this.cache.set(file, p);
    }
    return p;
  }

  /**
   * Keeps the shadow area centred on the drone. The centre moves in whole
   * shadow-map pixels so shadow edges stay still instead of shimmering.
   */
  follow(p: THREE.Vector3): void {
    const texel = (2 * SHADOW_HALF) / this.sun.shadow.mapSize.width;
    const right = _right.crossVectors(UP, SUN_DIRECTION).normalize();
    const up = _up.crossVectors(SUN_DIRECTION, right);
    const r = Math.round(p.dot(right) / texel) * texel;
    const u = Math.round(p.dot(up) / texel) * texel;
    const d = p.dot(SUN_DIRECTION);
    const centre = _centre.copy(right).multiplyScalar(r).addScaledVector(up, u).addScaledVector(SUN_DIRECTION, d);
    this.sun.target.position.copy(centre);
    this.sun.position.copy(centre).addScaledVector(SUN_DIRECTION, 200);
    this.sun.target.updateMatrixWorld();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _centre = new THREE.Vector3();
