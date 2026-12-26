import * as THREE from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import {
  abs,
  attribute,
  builtinAOContext,
  cameraPosition,
  cameraViewMatrix,
  color,
  float,
  fwidth,
  isBackgroundDepth,
  materialColor,
  mix,
  mrt,
  normalMap,
  normalView,
  normalWorld,
  pass,
  positionWorld,
  screenUV,
  select,
  smoothstep,
  texture,
  time,
  uniform,
  uv,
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
  low: { shadow: 1024, shadowHalf: 42, suffix: '-512', normals: false, ao: false },
  high: { shadow: 4096, shadowHalf: 95, suffix: '', normals: true, ao: false },
  ultra: { shadow: 4096, shadowHalf: 95, suffix: '', normals: true, ao: true },
} as const;

/** Ultra's corner shading: how far round each point it looks for walls (metres), and how dark it gets. */
const AO = { radius: 1.5, thickness: 1.5, scale: 1.6, resolution: 0.5 };

/** How strongly each weathered surface gets stains and streaks (others stay clean). */
const WEATHERED: Partial<Record<string, number>> = { plaster: 1, sandstone: 0.8, stone: 0.7, concrete: 1, roof: 0.8 };

/**
 * Surfaces laid in rows (blocks, setts): each repeat of the picture up the
 * wall is shifted sideways by its own amount, along a joint, so the same
 * odd stone does not show up in a neat grid.
 */
const UNEVEN = new Set<string>(['stone', 'sandstone', 'paving']);

/** How brightly the church's coloured glass glows (times its colour). */
const GLASS_GLOW = 1.0;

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
  /** Where the live sun shadows are centred, and how far they reach (the land uses baked ones beyond). */
  private readonly shadowCentre = uniform(new THREE.Vector2()) as ShaderNode;
  private readonly shadowEdge = uniform(60) as ShaderNode;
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
    this.materials = SURFACES.map((s) => {
      const base = { vertexColors: true, roughness: s.roughness, metalness: 0 };
      // panes of glass mirror more than plaster does
      return s.name === 'window' ? new THREE.MeshPhysicalNodeMaterial({ ...base, ior: 1.95 }) : new THREE.MeshStandardNodeMaterial(base);
    });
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
    SURFACES.forEach((s, i) => {
      const k = WEATHERED[s.name];
      if (k) this.materials[i].colorNode = materialColor.mul(this.weathering(k));
      if (s.name === 'canvas') {
        this.materials[i].colorNode = materialColor.mul(this.weathering(1.25)).mul(0.82);
      }
      if (s.name === 'roof') {
        const age = this.landTexture('ground', positionWorld.xz.div(13)).r;
        this.materials[i].colorNode = materialColor.mul(this.weathering(0.7)).mul(age.mul(0.6).add(0.72));
      }
      if (s.name === 'window') this.joinery(this.materials[i] as THREE.MeshPhysicalNodeMaterial);
      if (UNEVEN.has(s.name) && s.texture) this.uneven(this.materials[i], s.texture, k ?? 0.8);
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
   * The terraced land: grass, bare earth by the roads and houses, and
   * limestone drystone walls on the steep terrace edges. The big colours
   * come from the picture of the whole land (so near and far land match);
   * photographed grass, soil and stone give the detail. Where two of them
   * meet, the higher bits of one show through the other: grass grows
   * between the stones instead of fading into them.
   */
  private makeLandMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    const p = positionWorld as ShaderNode;
    const n = normalWorld as ShaderNode;
    // (see tools/landscape/ground.py: stored as sqrt(ratio / 4), average one)
    const ratio = (t: ShaderNode): ShaderNode => t.rgb.mul(t.rgb).mul(4);
    const turned = (q: ShaderNode, c: number, d: number): ShaderNode => vec2(q.x.mul(c).sub(q.y.mul(d)), q.x.mul(d).add(q.y.mul(c)));
    const flatUV = p.xz.div(1.9);
    const wideUV = turned(p.xz, 0.8, 0.6).div(8.3);
    const soilUV = turned(p.xz, 0.6, -0.8).div(2.6);
    // walls: along the wall (to the nearest of eight directions) and up it (a slope is longer than it is high)
    const way = n.z.atan(n.x).div(Math.PI / 4).round().mul(Math.PI / 4).toVar();
    const out = vec2(way.cos(), way.sin()) as ShaderNode;
    const wallUV = vec2(p.x.mul(out.y).sub(p.z.mul(out.x)), p.y.mul(1.18)).div(2.3);
    const far = smoothstep(110, 240, p.sub(cameraPosition).length()) as ShaderNode;

    const macro = this.landTexture('land-colour', this.landMapUV()).rgb as ShaderNode;
    const village = createVillage();
    const mask = texture(groundMask(village.layout.buildings, village.trees), p.xz.div(PLOT_SIZE).add(0.5)) as ShaderNode;
    const worn = attribute('earth', 'float') as ShaderNode;
    const ground = mix(mix(macro, color(0x75553a), mask.b.mul(worn.oneMinus())), color(0x4d6a2a), mask.g.mul(worn.oneMinus())) as ShaderNode;

    const grassN = this.landTexture('ground-grass-n', flatUV) as ShaderNode;
    const soilN = this.landTexture('ground-soil-n', soilUV) as ShaderNode;
    // on the rounded top of a wall the stones are laid flat: seen from above instead of from the side
    const laid = smoothstep(0.66, 0.8, n.y);
    const stones = (name: string): ShaderNode => (mix as ShaderNode)(this.landTexture(name, wallUV), this.landTexture(name, p.xz.div(2.3)), laid);
    const wallN = stones('ground-wall-n');
    const clumps = this.landTexture('ground-grass', wideUV) as ShaderNode;

    // where the stones win over grass, and earth over grass
    const steep = attribute('wall', 'float') as ShaderNode;
    const ragged = clumps.g.sub(0.5);
    // (far away the land is drawn with big triangles: there the big picture has the walls)
    const stone = (smoothstep as ShaderNode)(0.2, 0.44, steep.add(wallN.b.sub(0.5).mul(0.4)).add(ragged.mul(0.55))).mul(far.oneMinus()) as ShaderNode;
    const bare = smoothstep(0.32, 0.66, worn.add(soilN.b.sub(0.5).mul(0.5)).add(ragged.mul(1.1)).add(mask.b.mul(0.3))) as ShaderNode;

    const grass = ground.mul(ratio(this.landTexture('ground-grass', flatUV))).mul(mix(vec3(1), ratio(clumps), 0.75));
    const dirt = mix(ground, color(0xa8926f), 0.62).mul(ratio(this.landTexture('ground-soil', soilUV)));
    const moss = clumps.r.mul(0.7).add(0.62);
    const rock = color(0xa59a86).mul(ratio(stones('ground-wall'))).mul(moss);
    // the joints and the foot of a wall are darker: less sky gets in
    const joints = mix(float(1), wallN.b.mul(1.5).add(0.2).min(1.15), stone);
    // beyond the live shadows, the baked ones take over
    const [sx, sy] = [this.shadowCentre, this.shadowEdge];
    const away = smoothstep(sy.mul(0.82), sy, p.xz.sub(sx).length());
    const shape = this.landTexture('land-shape', this.landMapUV()) as ShaderNode;
    const baked = mix(float(1), shape.b.mul(0.62).add(0.38), away);
    m.colorNode = mix(mix(grass, dirt, bare), rock, stone).mul(mask.r).mul(joints).mul(baked);

    // the bumps: turned from each photo's own directions to the world's
    const lean = (t: ShaderNode, k: number): ShaderNode => t.rg.mul(2).sub(1).mul(k);
    const g = lean(grassN, 0.9);
    const s = lean(soilN, 1.1);
    const w = lean(wallN, 1.5);
    const flat = (mix as ShaderNode)(vec3(g.x, 0, g.y.negate()), vec3(s.x.mul(0.6).sub(s.y.mul(0.8)), 0, s.x.mul(-0.8).sub(s.y.mul(0.6))), bare);
    const upright = mix(vec3(out.y.mul(w.x), w.y, out.x.mul(w.x).negate()), vec3(w.x, 0, w.y.negate()), laid);
    const near = smoothstep(90, 25, p.sub(cameraPosition).length());
    const wide = shape.xy.mul(2).sub(1);
    const farN = vec3(wide.x, wide.dot(wide).oneMinus().max(0.02).sqrt(), wide.y);
    m.normalNode = (mix as ShaderNode)(n.add((mix as ShaderNode)(flat, upright, stone).mul(near)), farN, far).normalize().transformDirection(cameraViewMatrix);
    return m;
  }

  /**
   * Windows, shutters and doors, told apart by their texture position (see
   * `fitted` in meshData.ts). Behind the glass is a room worked out per
   * pixel: the line of sight is followed to the wall, floor or ceiling it
   * would hit, so the rooms move as you fly past. Some have curtains.
   */
  private joinery(m: THREE.MeshPhysicalNodeMaterial): void {
    const part = uv() as ShaderNode;
    const u = part.x.fract();
    const v = part.y;
    const paint = vertexColor().rgb as ShaderNode;
    const glass = part.x.lessThan(1.5);
    const isDoor = part.x.greaterThan(3.5);
    const isWater = part.x.greaterThan(5.5);
    const box01 = (x: ShaderNode, a: number, b: number, soft: number): ShaderNode => smoothstep(a - soft, a, x).mul(smoothstep(b + soft, b, x));

    // ---- glass
    const luck = paint.x;
    const luck2 = luck.mul(7.31).fract();
    const luck3 = luck.mul(23.7).fract();
    const w = paint.y.mul(4).max(0.2);
    const h = paint.z.mul(4).max(0.2);
    const n = normalWorld as ShaderNode;
    const side = vec3(n.z, 0, n.x.negate());
    const ray = positionWorld.sub(cameraPosition).normalize() as ShaderNode;
    const across = ray.dot(side);
    const inward = ray.dot(n).negate().max(0.04);
    const px = u.sub(0.5).mul(w).add(luck2.sub(0.5).mul(1.2));
    const py = v.mul(h);
    const half = 2.1;
    const deep = 3.4;
    const toSide = across.sign().mul(half).sub(px).div(across.abs().max(0.001).mul(across.sign()));
    const toLevel = (select(ray.y.greaterThan(0), h.add(0.45), float(-0.95)) as ShaderNode).sub(py).div(ray.y.abs().max(0.001).mul(ray.y.sign()));
    const toBack = float(deep).div(inward);
    const far = toSide.min(toLevel).min(toBack);
    const hit = vec3(px.add(across.mul(far)), py.add(ray.y.mul(far)), inward.mul(far));
    const wall = mix(vec3(0.62, 0.56, 0.46), vec3(0.44, 0.5, 0.5), luck3);
    const doorway = box01(hit.x.sub(luck3.sub(0.5).mul(2)), -0.42, 0.42, 0.03).mul(smoothstep(1.2, 1.15, hit.y));
    const picture = box01(hit.x.sub(luck2.mul(2).sub(0.4)), -0.4, 0.4, 0.02).mul(box01(hit.y, 0.5, 1.1, 0.02));
    const back = mix(mix(wall, vec3(0.08, 0.06, 0.05), doorway), vec3(0.2, 0.13, 0.09), picture.mul(0.8));
    const level = select(ray.y.greaterThan(0), vec3(0.6, 0.58, 0.54), vec3(0.24, 0.15, 0.1));
    const surface: ShaderNode = select(toBack.lessThanEqual(far), back, select(toLevel.lessThanEqual(far), level, wall.mul(0.8)));
    // daylight fades with the distance from the window
    const room = surface.mul(hit.z.mul(0.55).add(1).pow(-1.6)).mul(luck2.mul(0.13).add(0.1));

    // curtains: drawn shut, pulled to the sides, or none
    const ends = u.sub(0.5).abs().mul(2);
    const pulled = smoothstep(0.03, 0, float(0.62).add(luck3.mul(0.2)).sub(ends));
    const shut = smoothstep(0.02, 0, u.sub(luck3.mul(1.4).add(0.3)));
    const cover: ShaderNode = select(luck.lessThan(0.4), float(0), select(luck.lessThan(0.75), pulled, shut));
    const folds = u.mul(w).mul(46).add(v.mul(1.7).sin()).sin().mul(0.2).add(0.8);
    const cloth = (mix as ShaderNode)(vec3(0.5, 0.47, 0.41), mix(vec3(0.42, 0.3, 0.2), vec3(0.24, 0.32, 0.36), luck2), luck3.mul(luck3)).mul(folds);
    // the wall's thickness shades the top and one side
    const recess = smoothstep(0, 0.16, float(1).sub(v).mul(h)).mul(0.75).add(0.25).mul(smoothstep(0, 0.07, u.oneMinus().mul(w)).mul(0.4).add(0.6));

    // ---- shutters: a frame with slats, and doors: planks and panels
    const slat = v.mul(24);
    const sharp = smoothstep(0.9, 0.3, fwidth(slat));
    const louvre = mix(float(0.8), slat.fract().mul(0.7).add(0.42), sharp);
    const frame = box01(u, 0.13, 0.87, 0.02).mul(box01(v, 0.05, 0.475, 0.008).add(box01(v, 0.525, 0.95, 0.008)));
    const shutter = mix(float(1), louvre, frame);
    const pu = u.mul(2).fract();
    const pv = v.mul(2.5).fract();
    const panel = box01(pu, 0.2, 0.8, 0.02).mul(box01(pv, 0.14, 0.86, 0.02));
    const rim = box01(pu, 0.14, 0.86, 0.01).mul(box01(pv, 0.1, 0.9, 0.01)).sub(panel).max(0);
    const door = float(1).sub(rim.mul(0.55)).sub(panel.mul(0.12)).mul(smoothstep(0.0, 0.012, u.sub(0.5).abs()).mul(0.5).add(0.5));
    const grain = (this.landTexture('wood', vec2((positionWorld as ShaderNode).x.add(positionWorld.z), positionWorld.y).mul(vec2(1.4, 0.35))) as ShaderNode).r.mul(1.1).add(0.45);
    const painted = paint.mul(select(isDoor, door, shutter)).mul(grain);

    m.vertexColors = false;
    m.colorNode = select(glass, cloth.mul(cover).mul(recess), select(isWater, paint.mul(0.55), painted));
    m.emissiveNode = select(glass, room.mul(cover.oneMinus()).mul(recess), vec3(0));
    m.roughnessNode = select(glass, float(0.06), select(isWater, float(0.04), float(0.68)));
    (m as ShaderNode).specularIntensityNode = select(glass.or(isWater), float(1), float(0.25));
    // no two panes hang quite straight, so each mirrors its own bit of sky
    const leaf: ShaderNode = select(u.greaterThan(0.5), luck2, luck3);
    const tilt = side.mul(leaf.sub(0.5).mul(0.09)).add(vec3(0, leaf.mul(5.3).fract().sub(0.5).mul(0.07), 0));
    // small ripples spreading from the middle of the basin, crossed by the breeze
    const pool = (positionWorld as ShaderNode).xz;
    const ring = pool.length();
    const wave = ring.mul(21).sub((time as ShaderNode).mul(5)).sin().mul(0.035).mul(smoothstep(4, 0.6, ring));
    const breeze = vec2(pool.x.mul(9).add(pool.y.mul(5)).add((time as ShaderNode).mul(1.9)).sin(), pool.y.mul(8).sub(pool.x.mul(3.7)).add((time as ShaderNode).mul(1.4)).sin()).mul(0.014);
    const ripple = vec3(pool.x.div(ring.max(0.2)).mul(wave).add(breeze.x), 0, pool.y.div(ring.max(0.2)).mul(wave).add(breeze.y));
    m.normalNode = n.add(select(glass, tilt, select(isWater, ripple, vec3(0)))).normalize().transformDirection(cameraViewMatrix);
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

  /** Draws a surface with its rows shifted (see UNEVEN), its stains, and its bumps on High. */
  private uneven(m: THREE.MeshStandardNodeMaterial, name: string, stains: number): void {
    const at = uv() as ShaderNode;
    const row = at.y.floor();
    const shifted = at.add(vec2(row.mul(12.9898).sin().mul(437.585).fract(), 0));
    // the shift jumps between rows: take the blur from the unshifted position, or the joint would shimmer
    const smooth = (t: ShaderNode): ShaderNode => {
      const s = t.grad(at.dFdx(), at.dFdy());
      return s;
    };
    const detail = smooth(this.landTexture(name, shifted));
    m.colorNode = detail.rgb.mul(2).mul(this.weathering(stains));
    m.userData.bumps = normalMap(smooth(this.landTexture(`${name}-n`, shifted)), vec2(0.8, 0.8));
  }

  /** The land's colour at a world position, blurred (for the grass, in its vertex shader). */
  landColour(xz: ShaderNode): ShaderNode {
    return (this.landTexture('land-colour', this.landMapUV(xz)) as ShaderNode).level(float(0.5)).rgb;
  }

  /** Position on the pictures of the whole land (see LAND_WARP in landscape.ts). */
  private landMapUV(xz: ShaderNode = (positionWorld as ShaderNode).xz): ShaderNode {
    const v = xz.div(LAND_WARP);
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
      if (material.userData.bumps) {
        material.normalNode = q.normals ? material.userData.bumps : null;
        material.needsUpdate = true;
        return;
      }
      material.map = map;
      // the detail map averages one half, so twice the colour keeps the same overall brightness
      material.color.setScalar(map ? 2 : 1);
      material.normalMap = normal;
      material.needsUpdate = true;
    };
    const applyLand = async (name: string): Promise<void> => {
      // pictures made for this village live in village/; bumps are left out on Low
      const big = name.startsWith('land-');
      const ground = name.startsWith('ground-');
      if (name.endsWith('-n') && !q.normals) return;
      const tex = await this.load(big || ground ? `../village/${name}${mode === 'low' ? '-low' : ''}.webp` : name === 'hills' ? '../village/hills.jpg' : `${name}${q.suffix}.webp`);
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
    this.shadowCentre.value.set(p.x, p.z);
    this.shadowEdge.value = this.sun.shadow.camera.right;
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
