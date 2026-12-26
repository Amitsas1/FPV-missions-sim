import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, max, mix, normalWorld, output, positionGeometry, positionWorld, premultiplyAlpha, smoothstep, step, texture, vec2, vec3, vec4 } from 'three/tsl';

/**
 * The vehicles' and drones' models: made by tools/vehicles (Blender's Python),
 * read here from one squeezed file, and drawn many times each.
 *
 * Each corner of a model says what it is made of, how dirty it gets, how much
 * open sky it sees, and which panel it belongs to; so paint, chrome, rubber,
 * cloth and number plates are one material and one draw call. Glass is a
 * second one, because you can see through it.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/** What a part is made of (parts.py): colours as 0xrrggbb, the rest 0 to 1. */
interface Stuff {
  name: string;
  colour: number;
  rough: number;
  metal: number;
  /** 1: takes the vehicle's own paint. */
  paint: number;
  /** How much road dirt sticks to it. */
  dirt: number;
  /** 1: number plate, 2: printed label. */
  picture?: number;
}

interface Entry {
  name: string;
  count: number;
  triangles: number;
  low: number[];
  size: number;
  wide: number;
  place: number;
  way: number;
  side: number;
  picture: number;
  corners: number;
}

export type Models = Map<string, THREE.BufferGeometry>;

/** Parts with a job (tools/vehicles/cars.py). */
export const PART = { brakeLight: 9 } as const;

/** Geometries from an unsqueezed models file. */
export function readModels(buffer: ArrayBuffer): Models {
  const headSize = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headSize))) as { materials: Stuff[]; shapes: Entry[] };
  const start = 4 + headSize;
  const models: Models = new Map();
  const sRGB = (v: number): number => Math.sqrt(new THREE.Color().setHex(v << 16).r);
  const looks = head.materials.map((m) => ({ ...m, rgb: [m.colour >> 16, (m.colour >> 8) & 255, m.colour & 255].map(sRGB) }));
  for (const s of head.shapes) {
    const n = s.count;
    const place = new Uint16Array(buffer, start + s.place, n * 3);
    const way = new Int8Array(buffer, start + s.way, n * 2);
    const side = new Uint8Array(buffer, start + s.side, n * 4);
    const picture = new Uint16Array(buffer, start + s.picture, n * 2);
    const position = new Float32Array(n * 3);
    const normal = new Float32Array(n * 3);
    const tint = new Uint8Array(n * 4);
    const finish = new Uint8Array(n * 4);
    const mark = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) position[i * 3 + k] = s.low[k] + (place[i * 3 + k] / 65535) * s.size;
      let x = way[i * 2] / 127;
      let y = way[i * 2 + 1] / 127;
      const z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
      const l = Math.hypot(x, y, z);
      normal.set([x / l, y / l, z / l], i * 3);
      const m = looks[side[i * 4]];
      tint.set([...m.rgb, m.paint].map((v) => Math.round(v * 255)), i * 4);
      // dirt: thrown up from the road, caught in corners, settled on top
      const h = position[i * 3 + 1];
      const sky = side[i * 4 + 1] / 255;
      const wheel = s.name.includes('wheel');
      const splash = wheel ? 0.55 : 0.75 * Math.max(0, Math.min(1, (0.85 - h) / 0.6)) ** 1.5;
      const settled = 0.16 * Math.max(0, normal[i * 3 + 1]) + 0.22 * (1 - sky);
      finish.set([m.rough, m.metal, Math.min(1, m.dirt * (splash + settled)), sky].map((v) => Math.round(v * 255)), i * 4);
      // which panel, and where on the picture
      mark.set([side[i * 4 + 2], (m.picture ?? 0) * 85, picture[i * 2] >> 8, picture[i * 2 + 1] >> 8], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true));
    g.setAttribute('finish', new THREE.BufferAttribute(finish, 4, true));
    g.setAttribute('mark', new THREE.BufferAttribute(mark, 4, true));
    const corners = s.wide ? new Uint32Array(buffer, start + s.corners, s.triangles * 3) : new Uint16Array(buffer, start + s.corners, s.triangles * 3);
    g.setIndex(new THREE.BufferAttribute(corners.slice(), 1));
    models.set(s.name, g);
  }
  return models;
}

/** Fetches a models file (public/models) and unpacks it. */
export async function loadModels(file: 'models' | 'models-close'): Promise<Models> {
  const answer = await fetch(`${import.meta.env.BASE_URL}models/${file}.bin`);
  if (!answer.ok || !answer.body) throw new Error(`${file}: ${answer.status}`);
  return readModels(await new Response(answer.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}

/** Patches, specks and streaks for dust, stains and rust: r soft blotches, g fine specks, b drips. */
function grain(): THREE.DataTexture {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 6729;
  const random = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const field = (cx: number, cy: number): ((x: number, y: number) => number) => {
    const g = Array.from({ length: cx * cy }, random);
    const s = (t: number): number => t * t * (3 - 2 * t);
    return (x, y) => {
      const [a, b] = [(x / size) * cx, (y / size) * cy];
      const [i, j] = [Math.floor(a), Math.floor(b)];
      const [u, v] = [s(a - i), s(b - j)];
      const at = (p: number, q: number): number => g[(p % cx) + (q % cy) * cx];
      return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
    };
  };
  const blotches = [5, 11, 23, 53].map((c) => field(c, c));
  const drips = [field(41, 3), field(97, 5)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (x + y * size) * 4;
      pixels[o] = 255 * blotches.reduce((n, f, k) => n + f(x, y) * [0.42, 0.28, 0.18, 0.12][k], 0);
      pixels[o + 1] = 255 * random();
      pixels[o + 2] = 255 * (0.6 * drips[0](x, y) + 0.4 * drips[1](x, y));
      pixels[o + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

/** How many different number plates there are. */
export const PLATES = 16;

/** Sixteen number plates on one picture: white, a blue band with a cedar, a letter and numbers. */
function plates(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.DataTexture(new Uint8Array([230, 230, 225, 255]), 1, 1);
  const [w, h] = [512, 116];
  const canvas = document.createElement('canvas');
  canvas.width = w * 2;
  canvas.height = h * 8;
  const c = canvas.getContext('2d')!;
  let seed = 90217;
  const random = (n: number): number => Math.floor((seed = (seed * 16807) % 2147483647) / 2147483647 * n);
  for (let i = 0; i < PLATES; i++) {
    const [x, y] = [(i % 2) * w, Math.floor(i / 2) * h];
    c.fillStyle = '#e9e8e1';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#1c3f8c';
    c.fillRect(x, y, 62, h);
    // the cedar: three boughs on a trunk
    c.fillStyle = '#e9e8e1';
    c.beginPath();
    for (const [top, half] of [[20, 13], [34, 19], [48, 25]]) {
      c.moveTo(x + 31, y + top - 8);
      c.lineTo(x + 31 + half, y + top + 14);
      c.lineTo(x + 31 - half, y + top + 14);
    }
    c.fill();
    c.fillRect(x + 28, y + 60, 6, 12);
    c.font = '600 21px Arial, sans-serif';
    c.textAlign = 'center';
    c.fillText('RL', x + 31, y + 99);
    c.fillStyle = '#15161a';
    c.textBaseline = 'alphabetic';
    c.font = '700 92px "DIN Alternate", "Arial Narrow", Arial, sans-serif';
    c.fillText('BGMNOSTZ'[random(8)], x + 112, y + 90, 60);
    c.fillText(String(100000 + random(899999)), x + 325, y + 90, 320);
    c.strokeStyle = '#2a2b2e';
    c.lineWidth = 4;
    c.strokeRect(x + 5, y + 5, w - 10, h - 10);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** Road dust hereabouts: dry limestone and earth. */
const DUST = [0.36, 0.29, 0.21] as const;

/** Everything that is not see-through. */
export function bodyMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  const tint = attribute('tint', 'vec4') as ShaderNode;
  const finish = attribute('finish', 'vec4') as ShaderNode;
  const mark = attribute('mark', 'vec4') as ShaderNode;
  /** r, g, b, age (0 new, 1 forty years old). */
  const paint = attribute('lacquer', 'vec4') as ShaderNode;
  /** number plate, a panel painted differently, brake lights, spare. */
  const own = attribute('own', 'vec4') as ShaderNode;
  const p = positionGeometry as ShaderNode;
  const speckle = grain();
  const g = (texture(speckle, vec2(p.z.add(p.x.mul(0.8)), p.y.add(p.x.mul(0.35))).mul(0.62).add(own.x.mul(0.37))) as ShaderNode).toVar();
  // which panel; those on the right side count on from 16
  const kind = mark.x.mul(255).round();
  const fine = texture(speckle, vec2(p.z.add(p.x.mul(0.7)), p.y.add(p.x.mul(0.6))).mul(2.9)) as ShaderNode;
  const part = kind.add(step(p.x, 0).mul(16));
  const odd = step(part.sub(own.y).abs(), 0.5);
  const coat = mix(paint.rgb, paint.ggg.mul(0.55).add(0.08), odd);
  // sun-bleached on top, duller and a touch chalky with age
  const plain = tint.rgb.mul(tint.rgb).mul(mix(vec3(1), coat, tint.a));
  const plate = texture(plates(), vec2(own.x.mod(2).floor().add(mark.z.oneMinus()).mul(0.5), float(7).sub(own.x.mul(0.5).floor()).add(mark.w).div(8))) as ShaderNode;
  const isPlate = step(0.2, mark.y).mul(step(mark.y, 0.5));
  const base = mix(plain, plate.rgb.mul(0.92), isPlate);
  const rust = smoothstep(0.86, 0.94, fine.r.mul(0.6).add(finish.z.mul(0.75)).add(paint.a.sub(1).mul(0.5)).add(g.r.mul(0.25))).mul(tint.a).mul(step(0.62, paint.a));
  const dirt = finish.z.mul(paint.a.mul(0.9).add(0.35)).mul(g.r.mul(0.55).add(g.b.mul(0.4)).add(0.18)).clamp(0, 0.92).toVar();
  const metalwork = mix(base, mix(vec3(0.10, 0.045, 0.02), vec3(0.24, 0.10, 0.04), g.g), rust);
  const sky = finish.w;
  m.colorNode = mix(metalwork, vec3(...DUST), dirt).mul(mix(0.45, 1, sky));
  m.aoNode = sky;
  m.roughnessNode = finish.x.add(tint.a.mul(paint.a).mul(g.r).mul(0.10)).add(dirt.mul(0.55)).add(rust.mul(0.6)).clamp(0.05, 1);
  m.metalnessNode = finish.y.mul(dirt.oneMinus());
  const brake = step(kind.sub(PART.brakeLight).abs(), 0.5).mul(own.z);
  m.emissiveNode = vec3(0.75, 0.012, 0.008).mul(brake);
  return m;
}

/** Windows and lamp glasses: the sky on them, and what is behind them. */
export function glassMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true });
  const tint = attribute('tint', 'vec4') as ShaderNode;
  const paint = attribute('lacquer', 'vec4') as ShaderNode;
  const finish = attribute('finish', 'vec4') as ShaderNode;
  const p = positionGeometry as ShaderNode;
  const g = texture(grain(), vec2(p.z.add(p.x), p.y).mul(0.9)) as ShaderNode;
  const look = (cameraPosition as ShaderNode).sub(positionWorld).normalize();
  const bend = max(look.dot(normalWorld), 0).oneMinus().pow(5).mul(0.93).add(0.07);
  // lamp glasses are clear, windows a little green and dark
  const lamp = step(0.5, tint.r);
  const film = finish.z.mul(0.5).add(0.05).mul(paint.a).mul(g.r.mul(1.3)).clamp(0, 0.5);
  const through = mix(float(0.74), float(0.94), lamp).mul(bend.oneMinus()).mul(film.oneMinus());
  m.colorNode = vec3(...DUST).mul(film);
  m.roughnessNode = float(0.045);
  m.metalnessNode = float(0);
  const o = output as ShaderNode;
  m.outputNode = premultiplyAlpha(vec4(o.rgb.div(through.oneMinus()), through.oneMinus())) as ShaderNode;
  return m;
}

/** One model drawn many times: a matrix each, a paint (and age), and four numbers of its own. */
export class Copies {
  readonly mesh: THREE.InstancedMesh;
  private readonly lacquer: THREE.InstancedBufferAttribute;
  private readonly own: THREE.InstancedBufferAttribute;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, room: number, shadows = true) {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(geometry.attributes)) g.setAttribute(name, a);
    g.setIndex(geometry.index);
    this.lacquer = new THREE.InstancedBufferAttribute(new Float32Array(4 * room), 4);
    this.own = new THREE.InstancedBufferAttribute(new Float32Array(4 * room), 4);
    this.lacquer.setUsage(THREE.DynamicDrawUsage);
    this.own.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('lacquer', this.lacquer);
    g.setAttribute('own', this.own);
    this.mesh = new THREE.InstancedMesh(g, material, room);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  start(): void {
    this.mesh.count = 0;
  }

  add(matrix: THREE.Matrix4, look: Look): void {
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, matrix);
    this.lacquer.setXYZW(i, look.paint.r, look.paint.g, look.paint.b, look.age);
    this.own.setXYZW(i, look.plate, look.odd, look.brake, 0);
  }

  done(): void {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.instanceMatrix.needsUpdate = this.lacquer.needsUpdate = this.own.needsUpdate = true;
  }
}

/** What makes one copy different from the next. */
export interface Look {
  paint: THREE.Color;
  /** 0 new and clean, 1 old and dusty. */
  age: number;
  plate: number;
  /** A panel painted a different colour (its part number, +16 on the right side), or -1. */
  odd: number;
  /** Brake lights, 0 or 1. */
  brake: number;
}
