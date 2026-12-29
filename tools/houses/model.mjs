// The bare shape of a packed 3D model (public/models): corners and triangles,
// for bake.py, which cannot unpack them itself.
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const KIND = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const FULL = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

export async function shapeOf(file) {
  await MeshoptDecoder.ready;
  const b = readFileSync(file);
  const length = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + length).toString());
  const bin = b.subarray(28 + length);
  const view = (i) => {
    const v = g.bufferViews[i];
    const x = v.extensions?.EXT_meshopt_compression;
    if (!x) return { data: bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), stride: v.byteStride };
    const out = new Uint8Array(x.count * x.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, x.count, x.byteStride, bin.subarray(x.byteOffset ?? 0, (x.byteOffset ?? 0) + x.byteLength), x.mode, x.filter);
    return { data: out, stride: x.byteStride };
  };
  const read = (i) => {
    const a = g.accessors[i];
    const { data, stride } = view(a.bufferView);
    const T = KIND[a.componentType];
    const n = SIZE[a.type];
    const step = stride ?? n * T.BYTES_PER_ELEMENT;
    const out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++) {
      const at = (a.byteOffset ?? 0) + k * step;
      const row = new T(data.slice(at, at + n * T.BYTES_PER_ELEMENT).buffer);
      for (let c = 0; c < n; c++) out[k * n + c] = a.normalized ? row[c] / FULL[a.componentType] : row[c];
    }
    return out;
  };
  const points = [];
  const index = [];
  const turn = ([x, y, z, w], [a, b2, c]) => {
    const t = [2 * (y * c - z * b2), 2 * (z * a - x * c), 2 * (x * b2 - y * a)];
    return [a + w * t[0] + y * t[2] - z * t[1], b2 + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]];
  };
  const walk = (i, up) => {
    const n = g.nodes[i];
    const own = (p) => {
      const q = turn(n.rotation ?? [0, 0, 0, 1], p.map((v, k) => v * (n.scale?.[k] ?? 1)));
      return up(q.map((v, k) => v + (n.translation?.[k] ?? 0)));
    };
    if (n.mesh !== undefined) {
      for (const p of g.meshes[n.mesh].primitives) {
        const at = read(p.attributes.POSITION);
        const base = points.length / 3;
        for (let k = 0; k < at.length; k += 3) points.push(...own([at[k], at[k + 1], at[k + 2]]));
        for (const q of p.indices === undefined ? Array.from({ length: at.length / 3 }, (_, k) => k) : read(p.indices)) index.push(base + q);
      }
    }
    for (const c of n.children ?? []) walk(c, own);
  };
  for (const i of g.scenes[g.scene ?? 0].nodes) walk(i, (p) => p);
  return { points: new Float32Array(points), index: new Uint32Array(index) };
}
