import * as THREE from 'three/webgpu';
import {
  Fn,
  atan,
  cameraPosition,
  clamp,
  exp,
  float,
  interleavedGradientNoise,
  max,
  mix,
  output,
  positionWorld,
  positionWorldDirection,
  screenCoordinate,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/**
 * The sky, the haze and the light that comes from them, all from one
 * photograph: Poly Haven's "Kloofendal 48d Partly Cloudy (Pure Sky)", CC0.
 * Only the half above the horizon is stored. Its brightness goes far past
 * what a picture file can hold, so it is squeezed: stored = sqrt(L / (1 + L)),
 * with L = 1 for the average sky.
 */
const PICTURE = {
  /** Where the sun is in the picture: across (0..1), and its height above the horizon. */
  sunU: 0.5951,
  sunHeight: (47.86 * Math.PI) / 180,
};

/** Compass direction of the sun: south-west, early afternoon (x east, z south). */
const SUN_AZIMUTH = Math.atan2(0.62, -0.78);

export const SUN_DIRECTION = new THREE.Vector3(
  Math.cos(SUN_AZIMUTH) * Math.cos(PICTURE.sunHeight),
  Math.sin(PICTURE.sunHeight),
  Math.sin(SUN_AZIMUTH) * Math.cos(PICTURE.sunHeight),
);

/**
 * How bright everything is. The picture gives the balance: a surface facing
 * the sun gets about three times as much light from the sun as level ground
 * gets from the whole sky.
 */
export const LIGHT = {
  /** The sky as seen and as reflected (times the picture's L). */
  sky: 0.5,
  /** The sun (the photo's own ratio to the sky would be 9.6 times `sky`). */
  sun: 7.6,
  sunColour: 0xfff1dc,
  /** Light coming back up from sunlit ground, as a fraction of `sky`: warm limestone and earth. */
  bounce: [1.02, 0.86, 0.66] as const,
};

/**
 * Haze. Blue light scatters more than red, so distance first turns things
 * blue and then pale. It thins out with height: the mountain's foot is
 * hazier than its top.
 */
const HAZE = { density: 7.5e-5, tint: [0.62, 1.0, 1.7] as const, height: 1500 };

/**
 * The haze's colour all round the compass: the photograph's band just above
 * the horizon, as a smooth curve (see tools/landscape/sky.py). With w the
 * angle from the sun: [0] + [1] cos w + [2] sin w + [3] cos 2w + [4] sin 2w.
 * (Read straight from the picture, each cloud left a vertical band in it.)
 */
const HORIZON = [
  [0.907, 0.96, 1.1],
  [0.409, 0.444, 0.404],
  [0.009, 0.003, -0.013],
  [0.177, 0.157, 0.09],
  [0.009, 0.016, 0.022],
] as const;

/** The whole sky's light on level ground (mean 1): bluer than the sun's. */
export const SKY_GLOW = [0.76, 0.9, 1.34] as const;

const decode = (e: ShaderNode): ShaderNode => {
  const s = e.mul(e);
  return s.div(max(s.oneMinus(), 0.03));
};

export class Sky {
  /** The dome, for the distant scene: always round the camera. */
  readonly dome: THREE.Mesh;
  private readonly pictureNodes: THREE.TextureNode[] = [];
  private readonly light = uniform(LIGHT.sky);

  constructor() {
    // until the picture has loaded: a plain mid-sky
    const blank = new THREE.DataTexture(new Uint8Array([150, 160, 190, 255]), 1, 1);
    blank.needsUpdate = true;
    this.picture = blank;
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 24), this.domeMaterial(false));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
  }
  /** The sky photo now in use: materials are built at any time, before or after it loads. */
  private picture: THREE.Texture;

  /** Radiance of the picture in direction `dir`, from mip level `level` (0 sharp). */
  private look(dir: ShaderNode, level: number, minHeight = 0): ShaderNode {
    const u = atan(dir.z, dir.x).sub(SUN_AZIMUTH).div(2 * Math.PI).add(PICTURE.sunU);
    const v = clamp(dir.y, -1, 1).asin().div(Math.PI / 2);
    const node = texture(this.picture, vec2(u.fract(), max(v, minHeight).mul(0.998).add(0.001))) as unknown as THREE.TextureNode;
    this.pictureNodes.push(node);
    return decode((node as ShaderNode).level(float(level)).rgb).mul(this.light);
  }

  /** The haze's colour in direction `dir` (see HORIZON). */
  hazeColour(dir: ShaderNode): ShaderNode {
    const flat = vec2(dir.x, dir.z).normalize().toVar() as ShaderNode;
    const [sx, sz] = [Math.cos(SUN_AZIMUTH), Math.sin(SUN_AZIMUTH)];
    const c = flat.x.mul(sx).add(flat.y.mul(sz)) as ShaderNode;
    const s = flat.y.mul(sx).sub(flat.x.mul(sz)) as ShaderNode;
    const waves = [null, c, s, c.mul(c).mul(2).sub(1), s.mul(c).mul(2)];
    let sum = vec3(...HORIZON[0]) as ShaderNode;
    for (let i = 1; i < HORIZON.length; i++) sum = sum.add(vec3(...HORIZON[i]).mul(waves[i]));
    return sum.mul(this.light);
  }

  /** The sky as a material; `forLight` adds the sunlit ground below the horizon, to light things from below. */
  private domeMaterial(forLight: boolean): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
    const dir = positionWorldDirection as ShaderNode;
    if (forLight) {
      const [r, g, b] = LIGHT.bounce;
      const ground = vec3(r, g, b).mul(this.light);
      // the sun itself is a separate light: keep only its glow
      m.colorNode = mix(ground, this.look(dir, 3).min(vec3(4).mul(this.light)), smoothstep(-0.02, 0.02, dir.y));
    } else {
      const haze = this.hazeColour(dir);
      const sky = mix(haze, this.look(dir, 0), smoothstep(0.0, 0.09, dir.y));
      // a little noise hides the picture file's 256 steps in smooth blue
      const grain = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).mul(0.006);
      m.colorNode = sky.mul(grain.add(1));
    }
    return m;
  }

  /** The haze as a scene's fogNode: what a surface looks like from here, through the air between. */
  haze(): ShaderNode {
    return Fn(() => {
      const ray = (positionWorld as ShaderNode).sub(cameraPosition);
      const dist = ray.length();
      const dir = ray.div(max(dist, 0.001));
      // average thickness of the air along the way (it halves about every km up)
      const H = HAZE.height;
      const a = exp((cameraPosition as ShaderNode).y.max(-400).div(-H));
      const b = exp((positionWorld as ShaderNode).y.max(-400).div(-H));
      const air = a.add(b).mul(0.5);
      const [r, g, bl] = HAZE.tint;
      const through = exp(vec3(r, g, bl).mul(dist.mul(air).mul(-HAZE.density)));
      const o = output as ShaderNode;
      return vec4(mix(this.hazeColour(dir), o.rgb, through), o.a);
    })();
  }

  /** Puts the loaded picture in place and works out the light it gives. */
  set(picture: THREE.Texture, renderer: THREE.WebGPURenderer): THREE.Texture {
    picture.wrapS = THREE.RepeatWrapping;
    picture.wrapT = THREE.ClampToEdgeWrapping;
    picture.colorSpace = THREE.NoColorSpace;
    this.picture = picture;
    for (const n of this.pictureNodes) n.value = picture;
    const scene = new THREE.Scene();
    const material = this.domeMaterial(true);
    for (const n of this.pictureNodes) n.value = picture;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), material);
    scene.add(ball);
    const target = new THREE.CubeRenderTarget(256, { type: THREE.HalfFloatType });
    const before = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    new THREE.CubeCamera(1, 1000, target).update(renderer, scene);
    renderer.toneMapping = before;
    ball.geometry.dispose();
    material.dispose();
    return target.texture;
  }
}
