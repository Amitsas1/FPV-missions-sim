import * as THREE from 'three/webgpu';
import { atan, attribute, cameraPosition, cross, dFdx, dFdy, float, floor, fract, fwidth, max, mix, normalView, normalWorld, output, positionGeometry, positionView, positionWorld, premultiplyAlpha, sin, smoothstep, step, texture, time, varying, vec2, vec3, vec4 } from 'three/tsl';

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
  /** 1: takes the vehicle's own paint, 2 its second colour (a rider's jacket), 3 its third (the helmet). */
  paint: number;
  /** How much road dirt sticks to it. */
  dirt: number;
  /** 1: number plate, 2: printed label, 3: woven carbon. */
  picture?: number;
}

interface Entry {
  name: string;
  count: number;
  triangles: number;
  low: number[];
  size: number;
  /** Where its numbers start. */
  data: number;
}

/** Reads one shape's numbers, one after the other (tools/vehicles/squeeze.py wrote them: each as its step from the one before). */
class Steps {
  private at = 0;
  constructor(private readonly from: Uint8Array) {}

  /** `n` corners of `k` numbers of two bytes: all high bytes first, then all low ones. */
  wide(n: number, k: number): Uint16Array {
    const out = new Uint16Array(n * k);
    for (let j = 0; j < k; j++) {
      let v = 0;
      for (let i = 0; i < n; i++) {
        const z = (this.from[this.at + j * n + i] << 8) | this.from[this.at + (k + j) * n + i];
        v = (v + ((z >>> 1) ^ -(z & 1))) & 65535;
        out[i * k + j] = v;
      }
    }
    this.at += 2 * n * k;
    return out;
  }

  small(n: number, k: number): Uint8Array {
    const out = new Uint8Array(n * k);
    for (let j = 0; j < k; j++) {
      let v = 0;
      for (let i = 0; i < n; i++) out[i * k + j] = v = (v + this.from[this.at++]) & 255;
    }
    return out;
  }

  /** The triangles' corners: each says how far back it is from the next new one. */
  corners(n: number, wide: boolean): Uint32Array | Uint16Array {
    const out = wide ? new Uint32Array(n) : new Uint16Array(n);
    let fresh = 0;
    for (let i = 0; i < n; i++) {
      const back = (this.from[this.at + i] << 8) | this.from[this.at + n + i];
      out[i] = fresh - back;
      if (back === 0) fresh++;
    }
    this.at += 2 * n;
    return out;
  }
}

export type Models = Map<string, THREE.BufferGeometry>;

/** Parts with a job (tools/vehicles/cars.py). */
export const PART = { lamp: 2, brakeLight: 9, glow: 10, port: 11, starboard: 12, strobe: 13 } as const;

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
    const wheel = s.name.includes('wheel');
    const onRoad = !/^(quad|delivery|parcel|driver)/.test(s.name);
    const numbers = new Steps(new Uint8Array(buffer, start + s.data));
    const place = numbers.wide(n, 3);
    const way = new Int8Array(numbers.small(n, 2).buffer);
    const side = numbers.small(n, 4);
    const picture = numbers.wide(n, 2);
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
      tint.set([...m.rgb, m.paint ? (4 - m.paint) / 3 : 0].map((v) => Math.round(v * 255)), i * 4);
      // dirt: thrown up from the road, caught in corners, settled on top
      const h = position[i * 3 + 1];
      const sky = side[i * 4 + 1] / 255;
      const splash = !onRoad ? 0 : wheel ? 0.55 : 0.75 * Math.max(0, Math.min(1, (0.85 - h) / 0.6)) ** 1.5;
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
    g.setIndex(new THREE.BufferAttribute(numbers.corners(s.triangles * 3, n > 65535), 1));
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

let loading: { first: Promise<Models>; close: Promise<Models> } | undefined;

/**
 * The models, fetched once for everyone: those needed first, and the closest
 * looks, which can come later (`low`: never). Without them the game goes on.
 */
export function vehicleModels(low: boolean): { first: Promise<Models>; close: Promise<Models> } {
  if (!loading) {
    const get = (file: 'models' | 'models-close'): Promise<Models> =>
      loadModels(file).catch((err: unknown) => {
        console.warn(`${file} did not load.`, err);
        return new Map();
      });
    const first = get('models');
    loading = { first, close: low ? Promise.resolve(new Map()) : first.then(() => get('models-close')) };
  }
  return loading;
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

/** The picture sheet: sixteen number plates on its left half, printed labels on its right. */
function pictures(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.DataTexture(new Uint8Array([230, 230, 225, 255]), 1, 1);
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  plates(c);
  c.translate(1024, 0);
  labels(c);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** White plates with a blue band and a cedar, a letter and numbers: two across, eight down. */
function plates(c: CanvasRenderingContext2D): void {
  const [w, h] = [512, 116];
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
    c.font = '700 92px "DIN Alternate", "Arial Narrow", Arial, sans-serif';
    c.fillText('BGMNOSTZ'[random(8)], x + 112, y + 90, 60);
    c.fillText(String(100000 + random(899999)), x + 325, y + 90, 320);
    c.strokeStyle = '#2a2b2e';
    c.lineWidth = 4;
    c.strokeRect(x + 5, y + 5, w - 10, h - 10);
  }
}

/** The labels, on a square of 1024: battery, address, fragile, badge, drone number (drones.py says where each goes). */
function labels(c: CanvasRenderingContext2D): void {
  const font = (weight: number, size: number): void => void (c.font = `${weight} ${size}px "Arial Narrow", Arial, sans-serif`);
  const bars = (x: number, y: number, w: number, h: number, seed: number): void => {
    for (let at = x; at < x + w; ) {
      seed = (seed * 16807) % 2147483647;
      c.fillRect(at, y, 2 + (seed % 3) * 2, h);
      at += 5 + (seed % 5) * 2;
    }
  };
  // the battery's wrapper, twice as wide as high in place
  c.fillStyle = '#17191d';
  c.fillRect(0, 0, 512, 512);
  c.fillStyle = '#e8b21c';
  c.beginPath();
  c.moveTo(0, 340);
  c.lineTo(512, 250);
  c.lineTo(512, 330);
  c.lineTo(0, 430);
  c.fill();
  c.textAlign = 'left';
  c.save();
  c.scale(1, 2);
  c.fillStyle = '#f2f2ee';
  font(700, 74);
  c.fillText('CEDAR', 26, 72, 260);
  c.fillStyle = '#e8b21c';
  font(700, 60);
  c.fillText('6S', 420, 66, 80);
  c.fillStyle = '#f2f2ee';
  font(700, 48);
  c.fillText('1300 mAh', 26, 118, 220);
  c.fillStyle = '#c9cacc';
  font(400, 24);
  c.fillText('22.2 V   28.9 Wh   120C   LiPo', 26, 242, 330);
  c.restore();
  // the address label
  c.fillStyle = '#f4f3ee';
  c.fillRect(512, 0, 512, 512);
  c.fillStyle = '#17181a';
  c.fillRect(530, 18, 476, 62);
  c.fillStyle = '#f4f3ee';
  font(700, 44);
  c.fillText('VILLAGE AIR POST', 546, 65, 440);
  c.fillStyle = '#17181a';
  font(400, 24);
  c.fillText('TO', 534, 118);
  font(700, 40);
  c.fillText('Church Square 12', 534, 160, 330);
  c.fillText('Upper Village', 534, 206, 330);
  font(700, 96);
  c.fillText('B7', 890, 196, 110);
  c.fillRect(530, 236, 476, 5);
  font(400, 26);
  c.fillText('1.4 kg      keep dry      1 of 1', 534, 278, 460);
  c.fillRect(530, 296, 476, 5);
  bars(540, 322, 440, 120, 4711);
  font(400, 28);
  c.fillText('VA 5077 2281 0946 LB', 590, 484, 360);
  // fragile, this way up
  c.fillStyle = '#c4261d';
  c.fillRect(0, 512, 512, 256);
  c.fillStyle = '#f7f5f0';
  c.fillRect(12, 524, 488, 232);
  c.fillStyle = '#c4261d';
  for (const x of [70, 170]) {
    c.beginPath();
    c.moveTo(x, 545);
    c.lineTo(x + 40, 605);
    c.lineTo(x + 14, 605);
    c.lineTo(x + 14, 672);
    c.lineTo(x - 14, 672);
    c.lineTo(x - 14, 605);
    c.lineTo(x - 40, 605);
    c.fill();
  }
  c.fillRect(28, 688, 186, 10);
  c.fillRect(302, 552, 120, 70);
  c.beginPath();
  c.arc(362, 622, 60, 0, Math.PI);
  c.fill();
  c.fillRect(356, 670, 12, 30);
  c.fillRect(322, 696, 80, 10);
  font(700, 34);
  c.fillText('FRAGILE', 300, 744, 130);
  // the badge on the drone's lid: a cedar over a parcel, in a ring
  c.fillStyle = '#eceae5';
  c.fillRect(512, 512, 512, 512);
  c.strokeStyle = '#f07818';
  c.lineWidth = 26;
  c.beginPath();
  c.arc(768, 768, 206, 0, 2 * Math.PI);
  c.stroke();
  c.fillStyle = '#2a2d33';
  c.beginPath();
  for (const [top, half] of [[620, 46], [664, 74], [712, 102]]) {
    c.moveTo(768, top - 26);
    c.lineTo(768 + half, top + 48);
    c.lineTo(768 - half, top + 48);
  }
  c.fill();
  c.fillRect(756, 750, 24, 40);
  c.fillStyle = '#f07818';
  c.fillRect(706, 794, 124, 86);
  c.fillStyle = '#eceae5';
  c.fillRect(761, 794, 14, 86);
  // the drone's number
  c.fillRect(0, 768, 512, 256);
  c.fillStyle = '#2a2d33';
  font(700, 120);
  c.fillText('VA-07', 36, 910, 300);
  font(400, 40);
  c.fillText('VILLAGE AIR POST', 36, 972, 300);
  bars(360, 830, 110, 130, 977);
}

/** The surface's direction with small ridges on it, given how steeply they climb along the model's x and y. */
function ridged(p: ShaderNode, alongX: ShaderNode, alongY: ShaderNode): ShaderNode {
  const n = normalView as ShaderNode;
  const [sx, sy] = [dFdx(positionView as ShaderNode) as ShaderNode, dFdy(positionView as ShaderNode) as ShaderNode];
  const [a, b] = [cross(sy, n) as ShaderNode, cross(n, sx) as ShaderNode];
  const det = sx.dot(a);
  const climb = (d: (v: ShaderNode) => ShaderNode): ShaderNode => alongX.mul(d(p.x)).add(alongY.mul(d(p.y)));
  const slope = a.mul(climb((v) => dFdx(v))).add(b.mul(climb((v) => dFdy(v)))).mul(det.sign());
  return n.mul(det.abs()).sub(slope).normalize();
}

/** Road dust hereabouts: dry limestone and earth. */
const DUST = [0.36, 0.29, 0.21] as const;

/** Everything that is not see-through. Paint has a clear lacquer on top (not on `low`). */
export function bodyMaterial(low = false): THREE.MeshStandardNodeMaterial {
  const m = low ? new THREE.MeshStandardNodeMaterial() : new THREE.MeshPhysicalNodeMaterial();
  const tint = attribute('tint', 'vec4') as ShaderNode;
  const finish = attribute('finish', 'vec4') as ShaderNode;
  const mark = attribute('mark', 'vec4') as ShaderNode;
  /** r, g, b, age (0 new, 1 forty years old). */
  const paint = attribute('lacquer', 'vec4') as ShaderNode;
  /** number plate, a panel painted differently, brake lights, spare. */
  const own = attribute('own', 'vec4') as ShaderNode;
  const p = positionGeometry as ShaderNode;
  const speckle = grain();
  const sheet = pictures();
  const g = (texture(speckle, vec2(p.z.add(p.x.mul(0.8)), p.y.add(p.x.mul(0.35))).mul(0.62).add(own.x.mul(0.37))) as ShaderNode).toVar();
  // which panel; those on the right side count on from 16
  const kind = mark.x.mul(255).round();
  const fine = texture(speckle, vec2(p.z.add(p.x.mul(0.7)), p.y.add(p.x.mul(0.6))).mul(2.9)) as ShaderNode;
  const part = kind.add(step(p.x, 0).mul(16));
  const odd = step(part.sub(own.y).abs(), 0.5);
  // whose colour: 1 the paint, 2/3 the second colour, 1/3 the third (each packed into one number)
  const packed = (v: ShaderNode): ShaderNode => {
    const c = vec3(floor(v.div(65536)), floor(v.div(256)).mod(256), v.mod(256)).div(255);
    return (varying as ShaderNode)(c.mul(c));
  };
  const first = step(0.9, tint.a);
  const coat = mix(mix(packed(own.y.max(0)), packed(own.w), step(0.5, tint.a)), mix(paint.rgb, paint.ggg.mul(0.55).add(0.08), odd), first);
  const plain = tint.rgb.mul(tint.rgb).mul(mix(vec3(1), coat, step(0.1, tint.a)));
  const isPicture = step(0.2, mark.y).mul(step(mark.y, 0.8));
  const isPlate = isPicture.mul(step(mark.y, 0.5));
  const number = own.x.add(0.1); // (what comes from a corner is never exactly whole)
  const onPlate = vec2(number.mod(2).floor().add(mark.z.oneMinus()).mul(0.25), number.mul(0.5).floor().add(mark.w.oneMinus()).mul(116 / 1024).oneMinus());
  const picture = texture(sheet, mix(vec2(mark.z.mul(0.5).add(0.5), mark.w), onPlate, isPlate)) as ShaderNode;
  // carbon: a twill, two threads over and two under, until it is too fine to see
  const thread = p.xz.add(p.y).mul(480);
  const twill = step(0.5, fract(floor(thread.x).add(floor(thread.y)).mul(0.25)));
  const weave = mix(1, twill.mul(0.9).add(0.6), smoothstep(0.15, 0.5, fwidth(thread.x).max(fwidth(thread.y))).oneMinus().mul(step(0.8, mark.y)));
  const base = mix(plain.mul(weave), picture.rgb.mul(0.92), isPicture);
  const rust = smoothstep(0.86, 0.94, fine.r.mul(0.6).add(finish.z.mul(0.75)).add(paint.a.sub(1).mul(0.5)).add(g.r.mul(0.25))).mul(first).mul(step(0.62, paint.a));
  // dust lies in soft patches on the flat parts and runs down the upright ones
  const runs = mix(g.b, g.r, smoothstep(0.5, 0.9, normalWorld.y));
  const dirt = finish.z.mul(paint.a.mul(0.9).add(0.35)).mul(g.r.mul(0.55).add(runs.mul(0.4)).add(0.18)).mul(isPicture.mul(0.7).oneMinus()).clamp(0, 0.92).toVar();
  const metalwork = mix(base, mix(vec3(0.10, 0.045, 0.02), vec3(0.24, 0.10, 0.04), g.g), rust);
  const sky = finish.w;
  m.colorNode = mix(metalwork, vec3(...DUST), dirt).mul(mix(0.45, 1, sky));
  m.aoNode = sky;
  m.roughnessNode = finish.x.add(first.mul(paint.a).mul(g.r).mul(0.06)).add(dirt.mul(0.5)).add(rust.mul(0.6)).clamp(0.05, 1);
  m.metalnessNode = finish.y.mul(dirt.oneMinus());
  if (m instanceof THREE.MeshPhysicalNodeMaterial) {
    // old lacquer is thinner and duller, and dust hides it
    const shiny = first.mul(step(finish.x, 0.4));
    m.clearcoatNode = shiny.mul(dirt.mul(1.6).oneMinus().max(0)).mul(rust.oneMinus()).mul(sky).mul(paint.a.mul(0.35).oneMinus());
    m.clearcoatRoughnessNode = paint.a.mul(g.r).mul(0.12).add(0.04);
  }
  if (!low) {
    // tail lamps and indicators: ribs in the plastic
    const lampPart = step(kind.sub(PART.lamp).abs(), 0.5).add(step(kind.sub(PART.brakeLight).abs(), 0.5)).mul(step(finish.x, 0.2)).mul(step(finish.y, 0.5));
    const rib = p.y.mul(95);
    m.normalNode = ridged(p, float(0), fract(rib).sub(0.5).mul(1.3).mul(lampPart).mul(smoothstep(0.12, 0.45, fwidth(rib)).oneMinus()));
  }
  // lamps that are lit: brakes, a drone's tail light and its navigation lights (a white flash every second or so)
  const is = (k: number): ShaderNode => step(kind.sub(k).abs(), 0.5);
  const flash = step(0.93, fract(time.mul(0.85).add(own.x.mul(0.37))));
  m.emissiveNode = (varying as ShaderNode)(
    vec3(0.42, 0.007, 0.005).mul(is(PART.brakeLight).mul(own.z))
      .add(paint.rgb.mul(is(PART.glow).mul(1.6)))
      .add(vec3(1.5, 0.02, 0.015).mul(is(PART.port)))
      .add(vec3(0.02, 1.2, 0.12).mul(is(PART.starboard)))
      .add(vec3(5).mul(is(PART.strobe).mul(flash))),
  );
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
  const bend = max(look.dot(normalWorld), 0).oneMinus().pow(5).mul(0.9).add(0.1);
  // lamp glasses are clear, windows a little green and dark
  const lamp = step(0.5, tint.r);
  const film = finish.z.mul(0.5).add(0.05).mul(paint.a).mul(g.r.mul(1.3)).clamp(0, 0.5);
  const through = mix(float(0.66), float(0.62), lamp).mul(bend.oneMinus()).mul(film.oneMinus());
  // lamp glasses are pressed in upright flutes with bands across, until these are too fine to see
  const flute = fract(p.x.mul(70)).sub(0.5);
  const band = fract(p.y.mul(22)).sub(0.5);
  const near = smoothstep(0.12, 0.45, fwidth(p.x.mul(70)).max(fwidth(p.y.mul(22)))).oneMinus().mul(lamp);
  m.normalNode = ridged(p, flute.mul(1.5).mul(near), step(0.42, band.abs()).mul(band.sign()).mul(0.9).mul(near));
  m.colorNode = mix(vec3(...DUST).mul(film), vec3(0.62, 0.64, 0.64).mul(mix(float(0.65), flute.abs().mul(1.2).add(0.35), near)), lamp.mul(0.55));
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
    this.own.setXYZW(i, look.plate, look.third ?? look.odd ?? -1, look.brake ?? 0, look.second ?? 0);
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
  /** A panel painted a different colour (its part number, +16 on the right side). */
  odd?: number;
  /** Brake lights, 0 or 1. */
  brake?: number;
  /** A second and third colour (0xrrggbb): jacket or shirt, and helmet. */
  second?: number;
  third?: number;
}

let shared: { solid: THREE.Material; clear: THREE.Material } | undefined;
/** The two materials everything here is made of: made once, by the first to ask (the town, which knows if they must be cheap). */
export const vehicleMaterials = (low = false): { solid: THREE.Material; clear: THREE.Material } => (shared ??= { solid: bodyMaterial(low), clear: glassMaterial() });

/** Levels of detail, from close up to far away. */
const LEVELS = ['close', 'near', 'mid', 'far'] as const;

/** All copies of one model, each drawn with as much detail as its distance needs. */
export class Herd {
  readonly group = new THREE.Group();
  private readonly levels: Copies[][] = LEVELS.map(() => []);

  /** `range`: how far away each level is used, metres; past the last one, the level after it (if there is one). */
  constructor(private readonly name: string, private readonly room: number, private readonly range: readonly number[]) {}

  /** Adds the levels found among `models`; a later call can add closer ones. */
  build(models: Models): this {
    LEVELS.forEach((level, i) => {
      for (const part of ['', ' glass']) {
        const g = models.get(`${this.name} ${level}${part}`);
        if (!g) continue;
        const c = new Copies(g, part ? vehicleMaterials().clear : vehicleMaterials().solid, this.room, !part);
        this.levels[i].push(c);
        this.group.add(c.mesh);
      }
    });
    return this;
  }

  start(): void {
    for (const l of this.levels) for (const c of l) c.start();
  }

  add(matrix: THREE.Matrix4, look: Look, distance: number): void {
    let i = 0;
    while (i < this.range.length && distance > this.range[i]) i++;
    while (i < LEVELS.length - 1 && !this.levels[i].length) i++;
    for (const c of this.levels[i]) c.add(matrix, look);
  }

  done(): void {
    for (const l of this.levels) for (const c of l) c.done();
  }

  /** Frees the copies, not the shared models. */
  dispose(): void {
    for (const l of this.levels) for (const c of l) c.mesh.dispose();
  }
}

/** A box in place of a model that did not load, standing in its middle at (0, y, 0). */
export function plainBox(w: number, h: number, l: number, y: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l).translate(0, y, 0);
  const n = g.getAttribute('position').count;
  const fill = (v: number[]): THREE.BufferAttribute => new THREE.BufferAttribute(new Uint8Array(Array.from({ length: n }, () => v).flat()), 4, true);
  g.setAttribute('tint', fill([255, 255, 255, 255]));
  g.setAttribute('finish', fill([120, 0, 60, 255]));
  g.setAttribute('mark', fill([0, 0, 0, 0]));
  return g;
}

/** The part of a model closer than `radius` to its upright axis. */
function within(g: THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const at = g.getAttribute('position');
  const index = g.getIndex()!;
  const near = (i: number): boolean => Math.hypot(at.getX(i), at.getZ(i)) < radius;
  const kept: number[] = [];
  for (let k = 0; k < index.count; k += 3) {
    const t = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
    if (t.every(near)) kept.push(...t);
  }
  const part = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) part.setAttribute(name, a);
  part.setIndex(kept);
  return part;
}

/** Turning propellers: the blades while they are slow, a streaky see-through disc once they are a blur. */
export class Rotors {
  readonly group = new THREE.Group();
  private blades?: Copies;
  /** The nuts in the middle, which never blur. */
  private hubs?: Copies;
  private readonly discs: Copies;
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();

  /** `radius`: metres; `blades`: how many each has; `solid`: how much of the disc they fill, 0 to 1. */
  constructor(private readonly name: string, private readonly room: number, private readonly radius: number, blades: number, solid: number) {
    const disc = new THREE.RingGeometry(0.07, 1, 40, 1).rotateX(-Math.PI / 2);
    disc.deleteAttribute('uv');
    const m = new THREE.MeshLambertNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); // (dull: a shiny disc mirrors the sky and vanishes against pale stone)
    const colour = attribute('lacquer', 'vec4') as ShaderNode;
    const own = attribute('own', 'vec4') as ShaderNode;
    const p = positionGeometry as ShaderNode;
    const r = p.xz.length();
    // thin near the tips, denser towards the hub, a dark ring where the blades end
    const wide = smoothstep(0.05, 0.3, r).mul(mix(1.15, 0.6, r)).mul(smoothstep(1, 0.96, r)).add(smoothstep(0.93, 0.98, r).mul(smoothstep(1, 0.98, r)).mul(0.35));
    const turn = (atan as ShaderNode)(p.z, p.x).mul(blades).add(own.x);
    const streak = sin(turn).mul(0.5).add(0.5).pow(5).mul(1.5).add(0.5);
    m.colorNode = colour.rgb.mul(0.6);
    m.opacityNode = wide.mul(streak).mul(solid).mul(colour.a);
    this.discs = new Copies(disc, m, room, false);
    this.discs.mesh.renderOrder = 3;
    this.group.add(this.discs.mesh);
  }

  build(models: Models): this {
    const g = models.get(`${this.name} near`);
    if (g && !this.blades) {
      this.blades = new Copies(g, vehicleMaterials().solid, this.room);
      this.hubs = new Copies(within(g, this.radius * 0.1), vehicleMaterials().solid, this.room, false);
      this.group.add(this.blades.mesh, this.hubs.mesh);
    }
    return this;
  }

  start(): void {
    this.blades?.start();
    this.hubs?.start();
    this.discs.start();
  }

  /** One propeller at `matrix`, turned by `angle`; `blur` 0 (standing still) to 1 (full speed). */
  add(matrix: THREE.Matrix4, look: Look, angle: number, blur: number): void {
    this.t.makeRotationY(angle);
    this.m.multiplyMatrices(matrix, this.t);
    if (blur < 0.7) this.blades?.add(this.m, look);
    else this.hubs?.add(this.m, look);
    if (blur < 0.02) return;
    this.t.makeScale(this.radius, 1, this.radius);
    this.discs.add(this.m.multiplyMatrices(matrix, this.t), { ...look, age: Math.min(1, blur), plate: angle * 0.21 });
  }

  done(): void {
    this.blades?.done();
    this.hubs?.done();
    this.discs.done();
  }

  dispose(): void {
    this.blades?.mesh.dispose();
    this.hubs?.mesh.dispose();
    this.discs.mesh.dispose();
    this.discs.mesh.geometry.dispose();
    (this.discs.mesh.material as THREE.Material).dispose();
  }
}
