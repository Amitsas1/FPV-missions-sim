import * as THREE from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import {
  abs,
  attribute,
  builtinAOContext,
  cameraPosition,
  color,
  float,
  isBackgroundDepth,
  materialColor,
  mix,
  mrt,
  normalView,
  normalWorld,
  pass,
  positionWorld,
  screenUV,
  select,
  texture,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';

import { FAR_HALF, LAND_WARP, SEA_LEVEL, farLandGeometry, loadFarHeights } from './landscape';
import { LIGHT, SKY_GLOW, SUN_DIRECTION, Sky } from './sky';
import { roadWear } from './marketRoad';
import { groundMask, PLOT_SIZE } from './plots';
import { createVillage } from '../world/town/layout';
import type { QualityMode } from '../core/quality';
import { LAND_TEXTURES, SURFACES } from './surfaces';

/**
 * A shader node. The three/tsl typings are too strict for chains of maths on
 * texture samples, so the land shaders use this loose type.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/** Half the width of the area around the drone that gets sun shadows, metres (until the quality is set). */
const SHADOW_HALF = 60;

/**
 * The shadow area is centred at most this far above the land under the
 * drone: higher up it stays on the ground below, where the shadows are seen.
 */
const SHADOW_MAX_LIFT = 40;

/** The near scene is drawn out to here; the distant land in its own pass behind it. */
export const NEAR_FAR = 1500;

/** Shadow map size, texture size and corner shading (ambient occlusion) for each quality. */
const QUALITY = {
  low: { shadow: 1024, shadowHalf: 40, suffix: '-512', normals: false, ao: false },
  high: { shadow: 2048, shadowHalf: 60, suffix: '', normals: true, ao: false },
  ultra: { shadow: 2048, shadowHalf: 60, suffix: '', normals: true, ao: true },
} as const;

/** Ultra's corner shading: how far round each point it looks for walls (metres), and how dark it gets. */
const AO = { radius: 1.5, thickness: 1.5, scale: 1.6, resolution: 0.5 };

/** How strongly each weathered surface gets stains and streaks (others stay clean). */
const WEATHERED: Partial<Record<string, number>> = { plaster: 1, sandstone: 0.8, stone: 0.7, concrete: 1, roof: 0.8 };

/** How brightly the church's coloured glass glows (times its colour). */
const GLASS_GLOW = 1.0;

/** Colour of the stone in the terrace walls (light limestone). */
const DRYSTONE_TINT = 0x998c76;

/**
 * The town's materials and light: photo textures per surface, a sky with the
 * sun in it, sun shadows around the drone, the land's materials and the
 * mountain haze. The picture is drawn in two passes (see `render`).
 */
export class TownLook {
  /** One material per surface, in SURFACES order. */
  readonly materials: THREE.MeshStandardNodeMaterial[];
  /** The terraced land near the village. */
  readonly land: THREE.MeshStandardNodeMaterial;
  /** The roads out of the village (drawn a hair in front of the land). */
  readonly road: THREE.MeshStandardNodeMaterial;
  /** The mountain and the far hills. */
  readonly farLand: THREE.MeshBasicNodeMaterial;
  /** Trees: leaves and bark (colours come from the tree shapes). */
  readonly trees: THREE.MeshStandardNodeMaterial;
  readonly sun: THREE.DirectionalLight;
  private readonly sky = new Sky();
  private skyLoaded = false;
  private farLoaded = false;
  /** The distant land and the sky, drawn first. */
  readonly farScene = new THREE.Scene();
  readonly farCamera = new THREE.PerspectiveCamera(90, 1, 40, 40000);
  private readonly loader = new THREE.TextureLoader();
  private readonly cache = new Map<string, Promise<THREE.Texture | null>>();
  /** Texture nodes of the land materials, by texture name (their texture is swapped when loaded). */
  private readonly landNodes = new Map<string, THREE.TextureNode[]>();
  private readonly blank: THREE.DataTexture;
  private mode: QualityMode | null = null;
  /** Ultra: draw with corner shading (see aoPipeline). */
  private useAO = false;
  private pipeline: THREE.RenderPipeline | null = null;
  private pipelineCamera: THREE.Camera | null = null;
  private pending: Promise<void> = Promise.resolve();

  constructor(
    readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGPURenderer,
    private readonly anisotropy: number,
  ) {
    this.materials = SURFACES.map(
      (s) => new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: s.roughness, metalness: 0 }),
    );
    this.road = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    this.road.polygonOffset = true;
    this.road.polygonOffsetFactor = -2;
    this.road.polygonOffsetUnits = -4;

    // until a texture has loaded, land materials use a plain mid-grey (no detail)
    this.blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    this.blank.needsUpdate = true;
    // Road UVs run across and along the lane. The mask stays in world space.
    const wear = texture(roadWear(createVillage().land.roads), positionWorld.xz.add(vec2(100, 180)).div(200));
    const dirt = this.landTexture('ground', positionWorld.xz.div(3.25)).r;
    const dust = this.landTexture('concrete', positionWorld.xz.div(17)).r;
    this.road.colorNode = materialColor.mul(wear.rgb)
      .mul(dirt.mul(0.96).add(0.52)).mul(dust.mul(1.16).add(0.45));
    this.land = this.makeLandMaterial();
    this.farLand = this.makeFarMaterial();
    this.trees = this.makeTreeMaterial();
    SURFACES.forEach((s, i) => {
      const k = WEATHERED[s.name];
      if (k) this.materials[i].colorNode = materialColor.mul(this.weathering(k));
      if (s.name === 'canvas') {
        this.materials[i].colorNode = materialColor.mul(this.weathering(1.25)).mul(0.82);
      }
      if (s.name === 'roof') {
        const age = this.landTexture('ground', positionWorld.xz.div(13)).r;
        this.materials[i].colorNode = materialColor.mul(color(0xd7e7ed)).mul(this.weathering(1)).mul(age.mul(0.87).add(0.29));
      }
      // coloured glass shines with the daylight behind it
      if (s.name === 'glass') this.materials[i].emissiveNode = vertexColor().rgb.mul(GLASS_GLOW);
    });

    // light: the sun, and the sky photo all round (see sky.ts)
    this.sun = new THREE.DirectionalLight(LIGHT.sunColour, LIGHT.sun);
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

    // the far pass has the same light, without shadows
    const farSun = new THREE.DirectionalLight(LIGHT.sunColour, LIGHT.sun);
    farSun.position.copy(SUN_DIRECTION);
    this.farScene.add(farSun, this.sky.dome);

    // the same haze in both passes, so they meet without a seam
    scene.fogNode = this.farScene.fogNode = this.sky.haze();
  }

  /** A texture node for a land texture (swapped for the real texture once it has loaded). */
  private landTexture(name: string, uv: ShaderNode): THREE.TextureNode {
    const node = texture(this.blank, uv);
    let list = this.landNodes.get(name);
    if (!list) this.landNodes.set(name, (list = []));
    list.push(node);
    return node;
  }

  /**
   * The terraced land: grass (and bare earth by the roads and houses) on the
   * flat parts, light dry-stone walls on the steep terrace edges. Textures
   * are laid on from above (grass) or from the side (walls), so there are no
   * texture coordinates to store.
   */
  private makeLandMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    const p = positionWorld;
    const n = normalWorld;
    // detail maps average one half: (2d - 1) * strength + 1 averages one
    const detail = (d: ShaderNode, strength: number): ShaderNode => d.mul(2).sub(1).mul(strength).add(1);
    const grass: ShaderNode = detail(this.landTexture('grass', p.xz.div(3)).r, 0.6).mul(detail(this.landTexture('grass', p.xz.div(41)).r, 0.35));
    const earth: ShaderNode = detail(this.landTexture('ground', p.xz.div(4)).r, 0.8);
    const soil = attribute('earth', 'float');
    const macro = this.landTexture('land-colour', this.landMapUV()).rgb as ShaderNode;
    const village = createVillage();
    const mask = texture(groundMask(village.layout.buildings, village.trees), p.xz.div(PLOT_SIZE).add(0.5));
    const irrigated = mix(macro, color(0x795236), mask.b.mul(soil.oneMinus()));
    const flat = mix(irrigated, color(0x4e662a), mask.g.mul(soil.oneMinus())).mul(mix(grass, earth, soil));
    const side: ShaderNode = select(abs(n.x).greaterThan(abs(n.z)), vec2(p.z, p.y), vec2(p.x, p.y)).div(vec2(2.4, 1.2));
    const stone = color(DRYSTONE_TINT).mul(detail(this.landTexture('drystone', side).r, 0.82))
      .mul(detail(this.landTexture('rock', side.div(4)).r, 0.38));
    m.colorNode = mix(flat, stone, attribute('wall', 'float').mul(0.8)).mul(mask.r);
    return m;
  }

  /**
   * Large stains and rain streaks for walls and roofs, so no two stretches of
   * wall look the same and the photo textures don't visibly repeat: big damp
   * blotches (the concrete texture, stretched over about 7 m) and streaks
   * running down from the roofs (the same, stretched tall and thin). Laid on
   * from the world position, so it needs no texture coordinates.
   */
  private weathering(strength: number): ShaderNode {
    const p = positionWorld;
    const n = normalWorld;
    const flat = abs(n.y).greaterThan(0.5);
    const along: ShaderNode = select(abs(n.x).greaterThan(abs(n.z)), p.z, p.x);
    const blotchUV = select(flat, p.xz, vec2(along, p.y)).div(7);
    const streakUV = select(flat, p.xz.div(9), vec2(along.div(1.6), p.y.div(14)));
    const blotch: ShaderNode = this.landTexture('concrete', blotchUV).r.mul(2).sub(1).mul(0.57 * strength).add(1);
    const streak: ShaderNode = this.landTexture('concrete', streakUV).r.mul(2).sub(1).mul(0.51 * strength).add(1);
    return blotch.mul(streak);
  }

  /**
   * Trees: the leaf and bark colours of their shapes, broken up by the grass
   * photo laid on small, so a canopy reads as many leaves rather than a
   * smooth ball.
   */
  private makeTreeMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    const p = positionWorld;
    const side: ShaderNode = vec2(p.x.add(p.z), p.y).div(1.1);
    const leaves: ShaderNode = this.landTexture('grass', side).r.mul(2).sub(1).mul(0.55).add(1);
    const clumps: ShaderNode = this.landTexture('grass', p.xz.div(2.7)).r.mul(2).sub(1).mul(0.3).add(1);
    m.colorNode = color(0xffffff).mul(leaves).mul(clumps);
    return m;
  }

  /** Position on the pictures of the whole land (see LAND_WARP in landscape.ts). */
  private landMapUV(): ShaderNode {
    const v = (positionWorld as ShaderNode).xz.div(LAND_WARP);
    const arcsinh = v.abs().add(v.mul(v).add(1).sqrt()).log().mul(v.sign());
    return arcsinh.div(2 * Math.asinh(FAR_HALF / LAND_WARP)).add(0.5);
  }

  /**
   * The distant land, lit from its pictures: colour, which way each spot
   * leans, and how much sun and sky reach it (mountain shadows and gullies
   * are worked out once, in tools/landscape/bake.py).
   */
  private makeFarMaterial(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial();
    const p = positionWorld as ShaderNode;
    const uv = this.landMapUV();
    const albedo = this.landTexture('land-colour', uv).rgb as ShaderNode;
    const shape = this.landTexture('land-shape', uv).rgb as ShaderNode;
    const lean = shape.xy.mul(2).sub(1);
    const n = vec3(lean.x, lean.dot(lean).oneMinus().max(0.02).sqrt(), lean.y);
    const open = shape.z;
    const [sx, sy, sz] = SUN_DIRECTION.toArray();
    const sun = color(LIGHT.sunColour).mul(LIGHT.sun).mul(n.dot(vec3(sx, sy, sz)).max(0)).mul(open);
    const sky = vec3(...SKY_GLOW).mul(LIGHT.sky * Math.PI).mul(open.mul(0.6).add(0.4)).mul(n.y.mul(0.35).add(0.65));
    // finer grain than the pictures hold, on the nearer hills
    const grain = this.landTexture('rock', p.xz.div(170)).r.mul(this.landTexture('rock', p.xz.div(47)).r).mul(4);
    m.colorNode = albedo.mul(sun.add(sky)).div(Math.PI).mul(mix(float(1), grain, 0.35));
    return m;
  }

  /** The sea on the horizon: the sky mirrored in small waves, brighter under the sun. */
  private makeSea(): THREE.Mesh {
    const m = new THREE.MeshBasicNodeMaterial();
    const p = positionWorld as ShaderNode;
    const eye = (cameraPosition as ShaderNode).sub(p).normalize();
    const [sx, sy, sz] = SUN_DIRECTION.toArray();
    const facing = eye.y.max(0.02);
    const mirror = facing.oneMinus().pow(5).mul(0.98).add(0.02).mul(0.62);
    const deep = vec3(0.02, 0.085, 0.115).mul(LIGHT.sky * 2.2);
    const wind = this.landTexture('rock', p.xz.div(vec2(5200, 2100))).r.mul(0.5).add(0.75);
    const sky = this.sky.hazeColour(vec3(eye.x.negate(), 0.2, eye.z.negate()).normalize());
    // sun glitter: how many wave faces lean just right to send the sun this way
    const half = eye.add(vec3(sx, sy, sz)).normalize();
    const tilt2 = half.y.mul(half.y).reciprocal().sub(1);
    const glitter = tilt2.div(-0.075).exp().mul(LIGHT.sun * 0.10);
    m.colorNode = mix(deep, sky, mirror.mul(wind)).add(vec3(1, 0.93, 0.82).mul(glitter).mul(wind));
    const sea = new THREE.Mesh(new THREE.RingGeometry(3000, 39000, 64, 6).rotateX(-Math.PI / 2), m);
    sea.position.y = SEA_LEVEL;
    return sea;
  }

  /** Builds the distant land's mesh once its heights have loaded. */
  private async loadFarLand(low: boolean): Promise<void> {
    if (this.farLoaded) return;
    this.farLoaded = true;
    try {
      const heights = await loadFarHeights(`${import.meta.env.BASE_URL}village/land-height.png`);
      this.farScene.add(new THREE.Mesh(farLandGeometry(heights, low ? 0.0021 : 0.0011), this.farLand), this.makeSea());
    } catch (err) {
      console.warn('The distant land did not load.', err);
    }
  }

  /** Loads the sky photo and lights both scenes with it. */
  private async loadSky(low: boolean): Promise<void> {
    if (this.skyLoaded) return;
    this.skyLoaded = true;
    const picture = await this.load(`../village/sky${low ? '-low' : ''}.webp`);
    if (!picture) return;
    const light = this.sky.set(picture, this.renderer);
    for (const scene of [this.scene, this.farScene]) scene.environment = light;
  }

  /**
   * Loads the textures for a quality (smaller ones and no bump maps on Low)
   * and puts them on the materials. Resolves when done; a texture that
   * fails to load leaves its surface a plain colour.
   */
  setQuality(mode: QualityMode): Promise<void> {
    // The shadow map's size is fixed at start-up: changing it later blanks the
    // picture (Three.js r187), so a quality change resizes it on the next load.
    if (this.mode === null) {
      this.sun.shadow.mapSize.setScalar(QUALITY[mode].shadow);
      // a smaller shadow area on Low: as sharp with half the shadow map
      const half = QUALITY[mode].shadowHalf;
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.updateProjectionMatrix();
    }
    if (mode !== this.mode) {
      this.mode = mode;
      this.pending = this.loadTextures(mode);
    }
    this.useAO = QUALITY[mode].ao;
    return this.pending;
  }

  private async loadTextures(mode: QualityMode): Promise<void> {
    const q = QUALITY[mode];
    const apply = async (material: THREE.MeshStandardNodeMaterial, name: string): Promise<void> => {
      const [map, normal] = await Promise.all([
        this.load(`${name}${q.suffix}.webp`),
        q.normals ? this.load(`${name}-n.webp`) : Promise.resolve(null),
      ]);
      if (this.mode !== mode) return; // quality changed again while loading
      material.map = map;
      // the detail map averages one half, so twice the colour keeps the same overall brightness
      material.color.setScalar(map ? 2 : 1);
      material.normalMap = normal;
      material.needsUpdate = true;
    };
    const applyLand = async (name: string): Promise<void> => {
      const big = name.startsWith('land-');
      const tex = await this.load(big ? `../village/${name}${mode === 'low' ? '-low' : ''}.webp` : name === 'hills' ? '../village/hills.jpg' : `${name}${q.suffix}.webp`);
      if (this.mode !== mode) return;
      if (tex && big) {
        tex.flipY = false;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        if (name === 'land-colour') tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
      }
      for (const node of this.landNodes.get(name) ?? []) node.value = tex ?? this.blank;
    };
    const road = async () => {
      if (!q.normals) {
        this.road.roughnessMap = null;
        this.road.normalScale.setScalar(1);
        return apply(this.road, 'asphalt');
      }
      const [map, normal, rough] = await Promise.all(['asphalt', 'asphalt-normal', 'asphalt-rough']
        .map(file => this.load('../village/' + file + '.jpg')));
      if (this.mode !== mode) return;
      if (!map || !normal || !rough) return apply(this.road, 'asphalt');
      // Source albedo is a brightness multiplier on the lane's own tint.
      for (const t of [map, normal, rough]) t.repeat.setScalar(0.69);
      this.road.color.setScalar(2.55);
      this.road.map = map;
      this.road.normalMap = normal;
      this.road.normalScale.setScalar(0.57);
      this.road.roughnessMap = rough;
      this.road.needsUpdate = true;
    };
    await Promise.all([
      this.loadSky(mode === 'low'),
      this.loadFarLand(mode === 'low'),
      ...SURFACES.map((s, i) => (s.texture ? apply(this.materials[i], s.texture) : Promise.resolve())),
      road(),
      ...[...new Set([...LAND_TEXTURES, ...this.landNodes.keys()])].map(applyLand),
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
   * Draws a frame in two passes: first the sky and the distant land
   * (kilometres away, with its own depth range), then, over it, everything
   * near (out to NEAR_FAR). Two depth ranges keep near walls from
   * flickering while the mountain is still drawn 5 km away.
   */
  render(camera: THREE.PerspectiveCamera): void {
    const far = this.farCamera;
    const r = this.renderer;
    const info = r.info;
    info.autoReset = false;
    info.reset();
    far.position.copy(camera.position);
    far.quaternion.copy(camera.quaternion);
    this.sky.dome.position.copy(camera.position);
    if (far.fov !== camera.fov || far.aspect !== camera.aspect) {
      far.fov = camera.fov;
      far.aspect = camera.aspect;
      far.updateProjectionMatrix();
    }
    if (this.useAO) {
      this.aoPipeline(camera).render();
      return;
    }
    r.autoClearColor = true;
    r.render(this.farScene, far);
    r.autoClearColor = false; // keep the far picture, start a fresh depth range
    r.render(this.scene, camera);
    r.autoClearColor = true;
  }

  /**
   * Ultra: the same two passes, plus soft shading in corners and creases.
   * A first pass of the near scene records each pixel's depth and which way
   * its surface faces; GTAO (ground-truth ambient occlusion) works out from
   * those how hidden each point is from the sky, and the near scene is then
   * drawn with its sky light (not the sun) dimmed by that. Where nothing
   * near was drawn, the far picture shows through.
   */
  private aoPipeline(camera: THREE.PerspectiveCamera): THREE.RenderPipeline {
    if (this.pipeline && this.pipelineCamera === camera) return this.pipeline;
    this.pipeline?.dispose();
    const farPass = pass(this.farScene, this.farCamera);
    const prePass = pass(this.scene, camera);
    prePass.setMRT(mrt({ output: normalView }));
    const aoPass = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera);
    aoPass.resolutionScale = AO.resolution;
    aoPass.radius.value = AO.radius;
    aoPass.thickness.value = AO.thickness;
    aoPass.scale.value = AO.scale;
    const nearPass = pass(this.scene, camera);
    nearPass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r);
    const pipeline = new THREE.RenderPipeline(this.renderer);
    // Apply mild lens falloff and reduce saturation before the filmic curve.
    // Fold it into Ultra's existing composite so no extra pass is needed.
    const frame = select(isBackgroundDepth(nearPass.getTextureNode('depth').r), farPass, nearPass);
    const radius = screenUV.sub(0.5);
    const falloff = radius.dot(radius).mul(0.31).oneMinus();
    const luma = frame.r.mul(0.2126).add(frame.g.mul(0.7152)).add(frame.b.mul(0.0722));
    pipeline.outputNode = mix(frame.rgb, luma, 0.075).mul(falloff);
    this.pipeline = pipeline;
    this.pipelineCamera = camera;
    return pipeline;
  }

  /**
   * Keeps the shadow area centred on the drone, or, when the drone is high
   * up, on the ground under it (otherwise the land falls out of the shadow
   * camera's depth range and a square of it goes dark). `ground` is the
   * land's height under the drone. The centre moves in whole shadow-map
   * pixels so shadow edges stay still instead of shimmering.
   */
  follow(drone: THREE.Vector3, ground: number): void {
    const p = _p.set(drone.x, Math.min(drone.y, ground + SHADOW_MAX_LIFT), drone.z);
    const texel = (this.sun.shadow.camera.right - this.sun.shadow.camera.left) / this.sun.shadow.mapSize.width;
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
const _p = new THREE.Vector3();
