import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  fwidth,
  mix,
  normalView,
  normalWorld,
  output,
  positionView,
  positionWorld,
  smoothstep,
  texture,
  uv,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import { type Atlas, LAYERS, PAGES, type RoomFace, type RoomMesh, STUFF, isPage, lightPlace } from '../world/town/rooms';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/** The brightest light the pictures hold (stored as its square root, so the dark is not blocky). */
export const LIGHT_TOP = 6;

/**
 * What the rooms are drawn with: one material for everything, its pictures
 * in one sheet. Of the light, only the sun is worked out live (it moves
 * across the floor through the real windows, with shadows); all the rest,
 * the sky through the windows, light thrown back by floors and walls, the
 * lamps, is ready-made (tools/houses/bake.py), so a room costs no more than
 * a wall outside, and has soft shadows in every corner.
 */
class RoomMaterial extends THREE.MeshStandardNodeMaterial {
  static get type(): string {
    return 'RoomMaterial';
  }

  constructor(private readonly given: ShaderNode) {
    super();
  }

  // (the corners' own shade is in the ready-made light: darkening them again would double it)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setupAmbientOcclusion(): any {}

  // (not the open sky: these are indoors)
  setupEnvironment(): null {
    return null;
  }

  setupLightMap(): THREE.IrradianceNode {
    return new THREE.IrradianceNode(this.given);
  }
}

/** The pictures of what rooms are made of, one layer each; the height of its bumps is the fourth channel. */
export class RoomSheet {
  readonly map: THREE.DataArrayTexture;

  constructor(private readonly size: number) {
    this.map = new THREE.DataArrayTexture(new Uint8Array(size * size * LAYERS * 4).fill(200), size, size, LAYERS);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping;
    this.map.minFilter = THREE.LinearMipmapLinearFilter;
    this.map.magFilter = THREE.LinearFilter;
    this.map.generateMipmaps = true;
    this.map.anisotropy = size > 256 ? 8 : 4;
    this.map.needsUpdate = true;
  }

  async load(): Promise<void> {
    const plain = Math.min(...PAGES.map((p) => STUFF[p].layer));
    const data = this.map.image.data as Uint8Array;
    const page = this.size * this.size * 4;
    await Promise.all([
      // (each layer goes on for a few rows past its top and bottom, a 32nd of its size: see EDGE in tools/houses/stuff.py)
      Promise.all(['rooms', 'rooms-bump'].map((n) => pixels(`textures/${n}.webp`, this.size, (this.size * plain * 17) / 16))).then(([colour, bump]) => {
        for (let k = 0; k < plain; k++) {
          const from = ((k * 17) / 16 + 1 / 32) * page;
          data.set(colour.subarray(from, from + page), k * page);
          for (let i = 3; i < page; i += 4) data[k * page + i] = bump[from + i - 3];
        }
      }),
      // (the printed pages have no bumps of their own: dark ink lies a little lower)
      ...PAGES.map((p) =>
        pixels(`textures/prints/${p}.webp`, this.size, this.size).then((colour) => {
          const at = STUFF[p].layer * page;
          data.set(colour, at);
          for (let i = 3; i < page; i += 4) data[at + i] = (colour[i - 3] + colour[i - 2] + colour[i - 1]) / 3;
        }),
      ),
    ]);
    this.map.needsUpdate = true;
  }
}

/** A picture's points, shrunk to `width` by `height` (0: as it is). */
export async function pixels(file: string, width = 0, height = 0): Promise<Uint8ClampedArray> {
  const image = await new THREE.ImageLoader().loadAsync(`${import.meta.env.BASE_URL}${file}`);
  const canvas = document.createElement('canvas');
  canvas.width = width || image.width;
  canvas.height = height || image.height;
  const g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  return g.getImageData(0, 0, canvas.width, canvas.height).data;
}

export function roomMaterial(sheet: THREE.DataArrayTexture, light: THREE.Texture, low: boolean): THREE.MeshStandardNodeMaterial {
  const paint = attribute('tint', 'vec4') as ShaderNode;
  const made = attribute('made', 'vec4') as ShaderNode;
  const own = attribute('glim', 'vec4') as ShaderNode;
  const place = attribute('spot', 'vec2') as ShaderNode;
  const layer = (varying as ShaderNode)(made.x.mul(255)).round().toInt();
  const at = uv() as ShaderNode;
  const sample = (where: ShaderNode): ShaderNode => (texture(sheet, where) as ShaderNode).depth(layer);
  const picture = sample(at).toVar() as ShaderNode;

  // (dark walls are stored brighter, to keep their shades apart: `own.w` turns them down again)
  const coded = (texture(light, place) as ShaderNode).rgb.mul(own.w).add(own.rgb);
  const given = coded.mul(coded).mul(LIGHT_TOP).toVar() as ShaderNode;
  const m = new RoomMaterial(given);
  // (colours are kept as square roots too: a byte each)
  const colour = picture.rgb.mul(paint.rgb.mul(paint.rgb)).toVar() as ShaderNode;
  const metal = made.z as ShaderNode;
  // relief below a half; above it, how strongly the thing shines by itself
  const relief = made.w.mul(2).mul(made.w.lessThan(0.5).toFloat()) as ShaderNode;
  const glow = made.w.sub(0.5).mul(2).max(0) as ShaderNode;
  m.colorNode = vec4(colour, 1);
  m.metalnessNode = metal;
  const rough = made.y.add(picture.a.sub(0.5).mul(-0.12)).clamp(0.05, 1).toVar() as ShaderNode;
  m.roughnessNode = rough;

  let normal = normalView as ShaderNode;
  if (!low) {
    // bumps from the picture's height, until they are too fine to see
    const [dx, dy] = [dFdx(at) as ShaderNode, dFdy(at) as ShaderNode];
    const near = smoothstep(0.012, 0.004, (fwidth(at) as ShaderNode).length()) as ShaderNode;
    const depth = relief.mul(near).mul(0.012).toVar() as ShaderNode;
    const hx = sample(at.add(dx)).a.sub(picture.a).mul(depth) as ShaderNode;
    const hy = sample(at.add(dy)).a.sub(picture.a).mul(depth) as ShaderNode;
    const [px, py] = [dFdx(positionView) as ShaderNode, dFdy(positionView) as ShaderNode];
    const r1 = py.cross(normal) as ShaderNode;
    const r2 = normal.cross(px) as ShaderNode;
    const det = px.dot(r1) as ShaderNode;
    const grad = r1.mul(hx).add(r2.mul(hy)).mul(det.sign()) as ShaderNode;
    normal = normal.mul(det.abs()).sub(grad).normalize().toVar();
    m.normalNode = normal;
  }

  // shine: a room's own light, seen in what is glazed or polished (no picture of the room is kept: the light where it
  // stands is what it mirrors, brighter from the side the windows are on: see tools/houses)
  const look = (cameraPosition as ShaderNode).sub(positionWorld).normalize() as ShaderNode;
  const facing = look.dot(normalWorld).clamp(0, 1) as ShaderNode;
  const f0 = mix(vec3(0.04), colour, metal) as ShaderNode;
  const fresnel = f0.add(rough.oneMinus().max(f0).sub(f0).mul(facing.oneMinus().pow(5))) as ShaderNode;
  const shine = given.div(Math.PI).mul(fresnel).mul(mix(float(1), rough.oneMinus(), metal.oneMinus().mul(0.85))) as ShaderNode;
  m.emissiveNode = shine.add(colour.mul(glow.mul(9)));
  return m;
}

/** Window glass: hardly there seen straight on, the sky and the sun on it from the side. */
export function paneMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true });
  const look = (cameraPosition as ShaderNode).sub(positionWorld).normalize() as ShaderNode;
  const bend = look.dot(normalWorld).abs().oneMinus().pow(5).mul(0.85).add(0.07) as ShaderNode;
  m.colorNode = vec3(0.02, 0.025, 0.022);
  m.roughnessNode = float(0.03);
  m.metalnessNode = float(0);
  // (what is mirrored is added whole; what is behind comes through in the measure that is not mirrored, a little green)
  m.outputNode = vec4((output as ShaderNode).rgb, bend.mul(0.8).add(0.03));
  return m;
}

/** The look of a 3D model standing in a room: its own pictures, lit like the room (`lit`: from above, `side`: from the front) and by the sun. */
class IndoorMaterial extends THREE.MeshStandardNodeMaterial {
  static get type(): string {
    return 'IndoorMaterial';
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setupAmbientOcclusion(): any {}

  setupEnvironment(): null {
    return null;
  }

  setupLightMap(): THREE.IrradianceNode {
    const up = (normalWorld as ShaderNode).y as ShaderNode;
    const [above, front] = [attribute('lit', 'vec3') as ShaderNode, attribute('side', 'vec3') as ShaderNode];
    return new THREE.IrradianceNode(mix(front, above, up.max(0)).mul(up.min(0).mul(0.45).add(1)));
  }
}

export function indoors(from: THREE.MeshStandardMaterial): THREE.MeshStandardNodeMaterial {
  const m = new IndoorMaterial();
  for (const k of ['name', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'roughness', 'metalness', 'transparent', 'opacity', 'alphaTest', 'side', 'depthWrite', 'emissiveIntensity'] as const) (m as ShaderNode)[k] = from[k];
  // (nothing is kept of what a metal would mirror here: half as metallic, it takes the room's light like the rest)
  m.metalness = from.metalness * 0.4;
  m.color.copy(from.color);
  m.emissive.copy(from.emissive);
  m.normalScale.copy(from.normalScale);
  return m;
}

const _c = new THREE.Color();

/** One house's faces (of one layer) as a geometry. `glims`: the ready-made light of its spots, square-rooted, 0 to 255; `gains`: how far each of its charts is turned down (none: the light does not fit these rooms, so everything gets the same). */
export function roomGeometry(mesh: RoomMesh, faces: { face: RoomFace; spots: number[] | null }[], atlas: Atlas, house: number, glims: Uint8ClampedArray | null, first: number, gains: readonly number[] | null): THREE.BufferGeometry {
  const corners = faces.reduce((s, f) => s + f.face.points.length, 0);
  const tris = faces.reduce((s, f) => s + f.face.points.length - 2, 0);
  const position = new Float32Array(corners * 3);
  const normal = new Int8Array(corners * 4);
  const at = new Float32Array(corners * 2);
  const spot = new Uint16Array(corners * 2);
  const tint = new Uint8Array(corners * 4);
  const made = new Uint8Array(corners * 4);
  const glim = new Uint8Array(corners * 4);
  const index = new Uint32Array(tris * 3);
  let [v, t] = [0, 0];
  for (const { face: f, spots } of faces) {
    const s = STUFF[f.finish.stuff];
    _c.setHex(f.finish.colour);
    const rgb = [_c.r, _c.g, _c.b].map((x) => Math.round(Math.sqrt(x) * 255));
    const glow = f.finish.stuff === 'glow';
    const printed = isPage(f.finish.stuff);
    const how = [s.layer, Math.round((f.finish.roughness ?? s.roughness) * 255), Math.round(('metal' in s ? s.metal : 0) * 255), glow ? 255 : Math.round(s.relief * 126)];
    f.points.forEach((p, i) => {
      const k = v + i;
      position.set(p, k * 3);
      const n = f.normals[f.normals.length > 1 ? i : 0];
      for (let j = 0; j < 3; j++) normal[k * 4 + j] = Math.round(n[j] * 127);
      at[k * 2] = printed ? f.uv[i][0] : f.uv[i][0] / s.tile[0];
      at[k * 2 + 1] = printed ? f.uv[i][1] : f.uv[i][1] / s.tile[1];
      tint.set([...rgb, 255], k * 4);
      made.set(how, k * 4);
      if (f.chart !== null && gains) {
        glim[k * 4 + 3] = gains[f.chart];
        const [x, y] = lightPlace(atlas, house, f.chart, f.st[i]);
        spot[k * 2] = Math.round(x * 65535);
        spot[k * 2 + 1] = Math.round(y * 65535);
      } else if (spots && glims) {
        const g = (first + spots[i]) * 4;
        glim.set([glims[g], glims[g + 1], glims[g + 2], 255], k * 4);
      } else glim.set([90, 88, 84, 255], k * 4);
    });
    for (let i = 1; i + 1 < f.points.length; i++) index.set([v, v + i, v + i + 1], (t++) * 3);
    v += f.points.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(at, 2));
  g.setAttribute('spot', new THREE.BufferAttribute(spot, 2, true));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true));
  g.setAttribute('made', new THREE.BufferAttribute(made, 4, true));
  g.setAttribute('glim', new THREE.BufferAttribute(glim, 4, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  void mesh;
  return g;
}
