import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dFdx,
  dFdy,
  float,
  fwidth,
  max,
  mix,
  normalView,
  normalWorld,
  normalWorldGeometry,
  output,
  positionView,
  positionWorld,
  reflect,
  select,
  smoothstep,
  texture,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { type Place, placeDir, placePoint } from '../world/town/place';
import { shadeAt } from './villageShadow';
import { type Atlas, LAYERS, PAGES, type RoomFace, STUFF, isPage, lightPlace } from '../world/town/rooms';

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
    const blank = new Uint8Array(size * size * LAYERS * 4).fill(200);
    // (how high the surface is: the middle, or old stone would be all dirt)
    for (let i = 3; i < blank.length; i += 4) blank[i] = 140;
    this.map = new THREE.DataArrayTexture(blank, size, size, LAYERS);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping;
    this.map.minFilter = THREE.LinearMipmapLinearFilter;
    this.map.magFilter = THREE.LinearFilter;
    this.map.generateMipmaps = true;
    this.map.anisotropy = size > 256 ? 8 : 4;
    this.map.needsUpdate = true;
  }

  /** Fetches the pictures. One that does not come leaves its things a plain grey: never a hole in a house. */
  async load(): Promise<void> {
    const plain = Math.min(...PAGES.map((p) => STUFF[p].layer));
    const data = this.map.image.data as Uint8Array;
    const page = this.size * this.size * 4;
    const got = (file: string, layers: number): Promise<Uint8ClampedArray | null> =>
      pixels(`textures/${file}.webp`, this.size, this.size * layers).catch((err: unknown) => {
        console.warn(`The picture ${file} did not load: what is made of it stays grey.`, err);
        return null;
      });
    await Promise.all([
      // (each layer goes on for a few rows past its top and bottom, a 32nd of its size: see EDGE in tools/houses/stuff.py)
      Promise.all(['rooms', 'rooms-bump'].map((file) => got(file, (plain * 17) / 16))).then(([colour, bump]) => {
        for (let k = 0; k < plain; k++) {
          const from = ((k * 17) / 16 + 1 / 32) * page;
          if (colour) for (let i = 0; i < page; i += 4) for (let c = 0; c < 3; c++) data[k * page + i + c] = colour[from + i + c];
          if (bump) for (let i = 0; i < page; i += 4) data[k * page + i + 3] = bump[from + i];
        }
      }),
      // (the printed pages have no bumps of their own: dark ink lies a little lower)
      ...PAGES.map((p) =>
        got(`prints/${p}`, 1).then((colour) => {
          if (!colour) return;
          const at = STUFF[p].layer * page;
          data.set(colour, at);
          for (let i = 3; i < page; i += 4) data[at + i] = (colour[i - 3] + colour[i - 2] + colour[i - 1]) / 3;
        }),
      ),
    ]);
    this.map.needsUpdate = true;
  }
}

/** A picture's points, shrunk to `width` by `height` (0: as it is). A lost connection gets a second chance. */
export async function pixels(file: string, width = 0, height = 0): Promise<Uint8ClampedArray> {
  const fetchIt = (): Promise<HTMLImageElement> => new THREE.ImageLoader().loadAsync(`${import.meta.env.BASE_URL}${file}`);
  const image = await fetchIt().catch(async () => {
    await new Promise((r) => setTimeout(r, 1000));
    return fetchIt();
  });
  const canvas = document.createElement('canvas');
  canvas.width = width || image.width;
  canvas.height = height || image.height;
  const g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  return g.getImageData(0, 0, canvas.width, canvas.height).data;
}

const WEATHERS = new Set(['slab', 'paint', 'lime', 'ashlar']);

/** The heights over the ground (metres) that the last byte of a corner's colour stands for, 0 to 254; 255: the weather never gets there. */
const TALL = { from: -0.75, span: 17 };

/** What years of rain leave on the stone and plaster outside: streaks down the walls, blotches on what lies flat or faces down, a dark foot. */
function weather(sheet: THREE.DataArrayTexture, low: boolean, layer: ShaderNode): ShaderNode {
  const [p, n] = [positionWorld, normalWorldGeometry] as ShaderNode[];
  const flat = n.y.abs().greaterThan(0.5);
  const along = p.x.mul(n.z).sub(p.z.mul(n.x)) as ShaderNode;
  const stain = (at: ShaderNode): ShaderNode => (texture(sheet, at) as ShaderNode).depth(STUFF.lime.layer).level(low ? 2 : 3).a;
  const streaks = stain(select(flat, p.xz.div(2.3), vec2(along.div(0.9), p.y.div(7))));
  const blotches = stain(select(flat, p.xz.div(5), vec2(along, p.y).div(4)));
  // (how high it is over the house's own ground: see TALL)
  const up = (attribute('tint', 'vec4') as ShaderNode).w.mul(TALL.span).add(TALL.from) as ShaderNode;
  const foot = smoothstep(0.7, 0, up).mul(smoothstep(-0.2, -0.05, up)) as ShaderNode;
  // (on the dressed stone round openings and along the foot, streaks would look like the grain of wood)
  const trim = layer.equal(STUFF.slab.layer).toFloat() as ShaderNode;
  const grime = mix(streaks.mul(0.6).add(blotches.mul(0.4)), blotches.mul(0.85).add(streaks.mul(0.15)), trim).sub(0.47).mul(4.5).clamp(0, 1).mul(mix(float(0.8), float(0.4), trim)).add(foot.mul(0.45)).min(0.85) as ShaderNode;
  return mix(vec3(0.93, 0.92, 0.9), vec3(0.52, 0.45, 0.37), grime) as ShaderNode;
}

/** Which way the two windows lie that shiny things in the rooms mirror (x and z). */
const WINDOWS = [vec2(0.8, 0.6), vec2(-0.45, -0.893)] as ShaderNode[];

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
  // (the backs of things that nobody sees are not drawn: seen from one side only, the sun would shine through a cupboard)
  m.shadowSide = THREE.DoubleSide;
  m.receivedShadowPositionNode = shadeAt;
  // big walls of stone show the same blocks again and again: slow lighter and darker patches, out of step with them
  // (the waves of the plaster, far too coarse to see as plaster), hide the rows
  const patches = (texture(sheet, at.mul(0.23)) as ShaderNode).depth(STUFF.paint.layer).level(low ? 4 : 5).a as ShaderNode;
  const slow = mix(float(1), patches.sub(0.5).mul(1.3).add(0.98).clamp(0.8, 1.12), layer.equal(STUFF.ashlar.layer).toFloat()) as ShaderNode;
  // (colours are kept as square roots too: a byte each)
  const plain = picture.rgb.mul(paint.rgb.mul(paint.rgb)).mul(slow) as ShaderNode;
  const colour = plain.mul(mix(vec3(1), weather(sheet, low, layer), paint.w.lessThan(0.998).toFloat())).toVar() as ShaderNode;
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

  // shine: what is glazed or polished mirrors the room. No picture of it is kept, so it mirrors a drawn one, as bright as
  // the light where it stands: a dark floor, a paler ceiling, and a tall window to either side, softer the rougher it is.
  // (neither throws back all the light they get: what mirrors them is never paler than they are)
  const look = (cameraPosition as ShaderNode).sub(positionWorld).normalize().toVar() as ShaderNode;
  const ray = reflect(look.negate(), normalWorld).toVar() as ShaderNode;
  const soft = rough.mul(0.9).add(0.04).toVar() as ShaderNode;
  const room = mix(float(0.3), float(0.75), smoothstep(soft.add(0.12).negate(), soft.add(0.12), ray.y)) as ShaderNode;
  const across = ray.xz.div(ray.xz.length().max(0.001)).toVar() as ShaderNode;
  const one = smoothstep(soft.negate(), soft, across.dot(WINDOWS[0]).sub(0.95)) as ShaderNode;
  const two = smoothstep(soft.negate(), soft, across.dot(WINDOWS[1]).sub(0.97)).mul(0.6) as ShaderNode;
  const tall = smoothstep(soft.negate(), soft, ray.y.add(0.12)).mul(smoothstep(soft.negate(), soft, ray.y.sub(0.55)).oneMinus()) as ShaderNode;
  const mirrored = room.add(max(one, two).mul(tall).mul(rough.oneMinus().pow(2)).mul(6)) as ShaderNode;
  // how much of it comes back, by the way you look at it and how rough it is (Karis's fit)
  const facing = look.dot(normalWorld).clamp(0, 1) as ShaderNode;
  const f0 = mix(vec3(0.04), colour, metal) as ShaderNode;
  const edge = rough.oneMinus().pow(2).min(facing.mul(-9.28).exp2()).mul(rough.oneMinus()).add(rough.mul(-0.0275).add(0.0425)) as ShaderNode;
  const back = f0.mul(edge.mul(-1.04).add(rough.mul(-0.572)).add(1.04)).add(edge.mul(1.04).add(rough.mul(0.022)).sub(0.04).max(0)) as ShaderNode;
  const shine = given.div(Math.PI).mul(mirrored).mul(back) as ShaderNode;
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

/**
 * The soft dark where something touches the floor (see roomsView.ts): the
 * picture of the light is too coarse for a chair's leg. `print`: how far from
 * the middle of the mark, and half the size of what stands there, metres.
 */
export function footMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false, fog: false });
  const print = attribute('print', 'vec4') as ShaderNode;
  const size = print.zw.abs() as ShaderNode;
  const box = print.xy.abs().sub(size).max(0).length() as ShaderNode;
  // (a round one's width is given below nothing)
  const oval = print.xy.div(size).length().sub(1).max(0).mul(size.x.min(size.y)) as ShaderNode;
  const off = print.z.lessThan(0).select(oval, box).div(FOOT_BLUR) as ShaderNode;
  m.opacityNode = off.oneMinus().clamp(0, 1).pow(2).mul(0.62);
  return m;
}

/** How far that dark reaches, metres. */
export const FOOT_BLUR = 0.11;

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

/** Added to a corner's number where it is lit by a chart, not a spot. */
const CHART = 2 ** 31;

/**
 * One house's faces (of one layer) as a geometry, in plain light the same all
 * over: a house never waits for its light, which `lightUp` puts in when it
 * comes. `first`: how many spots and charts the houses before it have.
 * `place`: where the house stands, if its corners are to be put there.
 */
export function roomGeometry(faces: { face: RoomFace; spots: number[] | null }[], atlas: Atlas, house: number, first: { spots: number; charts: number }, place: Place | null = null): THREE.BufferGeometry {
  const corners = faces.reduce((s, f) => s + f.face.points.length, 0);
  const tris = faces.reduce((s, f) => s + f.face.points.length - 2, 0);
  const position = new Float32Array(corners * 3);
  const normal = new Int8Array(corners * 4);
  const at = new Float32Array(corners * 2);
  const spot = new Uint16Array(corners * 2);
  const tint = new Uint8Array(corners * 4);
  const made = new Uint8Array(corners * 4);
  const glim = new Uint8Array(corners * 4);
  const lamp = new Uint32Array(corners);
  const index = new Uint32Array(tris * 3);
  let [v, t] = [0, 0];
  for (const { face: f, spots } of faces) {
    const s = STUFF[f.finish.stuff];
    _c.setHex(f.finish.colour);
    const rgb = [_c.r, _c.g, _c.b].map((x) => Math.round(Math.sqrt(x) * 255));
    const glow = f.finish.stuff === 'glow';
    const weathers = f.outside && WEATHERS.has(f.finish.stuff);
    const printed = isPage(f.finish.stuff);
    const how = [s.layer, Math.round((f.finish.roughness ?? s.roughness) * 255), Math.round(('metal' in s ? s.metal : 0) * 255), glow ? 255 : Math.round(s.relief * 126)];
    f.points.forEach((p, i) => {
      const k = v + i;
      position.set(placePoint(place, p[0], p[1], p[2]), k * 3);
      const m = f.normals[f.normals.length > 1 ? i : 0];
      const n = placeDir(place, m[0], m[1], m[2]);
      for (let j = 0; j < 3; j++) normal[k * 4 + j] = Math.round(n[j] * 127);
      at[k * 2] = printed ? f.uv[i][0] : f.uv[i][0] / s.tile[0];
      at[k * 2 + 1] = printed ? f.uv[i][1] : f.uv[i][1] / s.tile[1];
      tint.set([...rgb, weathers ? Math.min(254, Math.max(0, Math.round(((p[1] - TALL.from) / TALL.span) * 255))) : 255], k * 4);
      made.set(how, k * 4);
      glim.set([90, 88, 84, 255], k * 4);
      if (f.chart !== null) {
        const [x, y] = lightPlace(atlas, house, f.chart, f.st[i]);
        spot[k * 2] = Math.round(x * 65535);
        spot[k * 2 + 1] = Math.round(y * 65535);
        lamp[k] = CHART + first.charts + f.chart;
      } else if (spots) lamp[k] = first.spots + spots[i];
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
  g.userData.lamp = lamp;
  return g;
}

/** Puts the ready-made light in. `glims`: the light of every spot, square-rooted, 0 to 255; `gains`: how far each chart is turned down. */
export function lightUp(g: THREE.BufferGeometry, glims: ArrayLike<number>, gains: ArrayLike<number>): void {
  const glim = g.getAttribute('glim') as THREE.BufferAttribute;
  const lamp = g.userData.lamp as Uint32Array;
  lamp.forEach((n, k) => {
    if (n >= CHART) glim.array.set([0, 0, 0, gains[n - CHART]], k * 4);
    else glim.array.set([glims[n * 4], glims[n * 4 + 1], glims[n * 4 + 2], 255], k * 4);
  });
  glim.needsUpdate = true;
  delete g.userData.lamp; // (done with: half a megabyte a house)
}
