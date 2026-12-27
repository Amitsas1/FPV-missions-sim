// The studio for looking at one piece of furniture: a corner of a room, with
// a window's light worked out here (roughly as bake.py does it). See look.mjs.
import * as THREE from 'three/webgpu';
import type { Built } from '../../src/world/town/built';
import { Frame } from '../../src/world/town/frame';
import type { BuildingSpec } from '../../src/world/town/layout';
import { stand } from '../../src/world/town/pieces/piece';
import { RoomMesh, finish, packAtlas, spotsOf } from '../../src/world/town/rooms';
import { LIGHT_TOP, RoomSheet, lightUp, roomGeometry, roomMaterial } from '../../src/render/roomLook';

const canvas = document.createElement('canvas');
document.body.append(canvas);
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.5;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
await renderer.init();
const sheet = new RoomSheet(512);
await sheet.load();

export interface View {
  /** Where the eye is and what it looks at, [x, z, y] in the piece's own coordinates, metres. */
  eye: number[];
  at: number[];
  fov?: number;
}

const files = import.meta.glob('../../src/world/town/pieces/*.ts');

/** Draws `file/name` in a box w, d, h, and returns a picture for each view. */
async function look(file: string, name: string, size: number[], kind: number, views: View[], width: number, height: number, up = 0): Promise<{ pictures: string[]; faces: number; triangles: number; spots: number; charts: number; solids: number[][]; out: string[] }> {
  const all = (await files[`../../src/world/town/pieces/${file}.ts`]()) as Record<string, unknown>;
  const make = (all.PIECES as Record<string, Parameters<typeof stand>[2]>)[name];
  if (!make) throw new Error(`${file} has no ${name}: ${Object.keys(all.PIECES as object).join(', ')}`);
  const [w, d, h] = size;
  // a corner of a room 5 m by 4 m; the piece stands in the middle of its back wall
  const spec = { x0: 0, x1: 5, z0: 0, z1: 4, front: 's' } as unknown as BuildingSpec;
  const f = new Frame(spec);
  const mesh = new RoomMesh(f);
  const built = { parts: [], polys: [], walls: [], ramps: [], models: [] } as unknown as Built;
  // (a runs with x and b away from you: the piece's back is at b = 4)
  stand(mesh, built, make, { a0: 2.5 - w / 2, a1: 2.5 + w / 2, b0: 4 - d, b1: 4, y: up, h, front: [0, -1] }, { kind });
  const own = { faces: mesh.faces.length, triangles: mesh.faces.reduce((s, q) => s + q.points.length - 2, 0), charts: mesh.charts.length, spots: 0 };
  const outside: string[] = [];
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (const q of mesh.faces) for (const p of q.points) p.forEach((v, k) => ((lo[k] = Math.min(lo[k], v)), (hi[k] = Math.max(hi[k], v))));
  const want = [[2.5 - w / 2, up, 0], [2.5 + w / 2, up + h, d]];
  ['left/right', 'up/down', 'back/front'].forEach((n, k) => {
    if (lo[k] < want[0][k] - 0.021 || hi[k] > want[1][k] + 0.021) outside.push(`${n}: ${(lo[k] - want[0][k]).toFixed(3)} to ${(hi[k] - want[1][k]).toFixed(3)}`);
  });
  own.spots = spotsOf(mesh).spots.length;
  // the room
  const [wall, floor] = [finish('paint', 0xdcd6c6), finish('terrazzo', 0xffffff)];
  mesh.plane([0, 0, 0], [5, 0, 0], [0, 4, 0], [0, 0, 1], floor);
  mesh.plane([0, 4, 0], [5, 0, 0], [0, 0, 2.95], [0, -1, 0], wall);
  mesh.plane([0, 0, 0], [0, 4, 0], [0, 0, 2.95], [1, 0, 0], wall);
  mesh.plane([5, 0, 0], [0, 4, 0], [0, 0, 2.95], [-1, 0, 0], wall);
  mesh.plane([0, 0, 2.95], [5, 0, 0], [0, 4, 0], [0, 0, -1], finish('paint', 0xf3f0e6));

  const scene = new THREE.Scene();
  const atlas = packAtlas([mesh], { width: 1024, height: 1024 });
  const cast = caster(mesh);
  // light by what each point can see: a window high on the left, the white room, less from the floor
  const dirs = Array.from({ length: 96 }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 96;
    const a = i * 2.399963;
    const r = Math.sqrt(1 - y * y);
    return [r * Math.cos(a), y, r * Math.sin(a)];
  });
  const win = new THREE.Vector3(-0.7, 0.35, 0.62).normalize();
  const lightAt = (p: number[], n: number[]): number[] => {
    let [e, sum] = [0, 0];
    let warm = 0;
    for (const q of dirs) {
      const c = q[0] * n[0] + q[1] * n[1] + q[2] * n[2];
      if (c <= 0.02) continue;
      sum += c;
      const far = cast([p[0] + n[0] * 0.006, p[1] + n[1] * 0.006, p[2] + n[2] * 0.006], q, 1.3);
      const open = far === Infinity ? 1 : 0.3 + 0.3 * Math.min(1, far / 1.3);
      const w = Math.max(0, q[0] * win.x + q[1] * win.y + q[2] * win.z) ** 6;
      e += c * open * (0.32 + 0.1 * q[1] + 3.4 * w);
      warm += c * open * (1 - w);
    }
    e /= sum || 1;
    warm /= sum || 1;
    return [e * (1 + 0.05 * warm), e, e * (1.02 - 0.08 * warm)].map((v) => v * 1.35);
  };
  const code = (v: number): number => Math.round(Math.sqrt(Math.min(1, v / LIGHT_TOP)) * 255);
  const data = new Uint8Array(1024 * 1024 * 4);
  const done = new Set<number>();
  for (const q of mesh.faces) {
    if (q.chart === null || done.has(q.chart)) continue;
    done.add(q.chart);
    const flat = mesh.faces.filter((o) => o.chart === q.chart);
    const [cw, ch] = mesh.charts[q.chart];
    const [x0, y0] = atlas.places[0][q.chart];
    const step = q.chart > mesh.charts.length - 6 ? 6 : 1;
    const [nx, ny] = [Math.ceil(cw * atlas.density) + 1, Math.ceil(ch * atlas.density) + 1];
    for (let y = -2; y < ny + 2; y += step) {
      for (let x = -2; x < nx + 2; x += step) {
        const s = Math.max(0, Math.min(cw, x / atlas.density));
        const t = Math.max(0, Math.min(ch, y / atlas.density));
        const l = lightAt(...place(flat, s, t)).map(code);
        for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) if (y + j < ny + 2 && x + i < nx + 2) data.set([...l, 255], ((y0 + y + j) * 1024 + x0 + x + i) * 4);
      }
    }
  }
  const light = new THREE.DataTexture(data, 1024, 1024);
  light.minFilter = light.magFilter = THREE.LinearFilter;
  light.needsUpdate = true;
  const { spots, of } = spotsOf(mesh);
  const glims = new Uint8ClampedArray(spots.length * 4);
  spots.forEach(([p, n], i) => glims.set([...lightAt(p, n).map(code), 255], i * 4));
  const shape = roomGeometry(mesh.faces.map((face, k) => ({ face, spots: of[k] })), atlas, 0, { spots: 0, charts: 0 });
  lightUp(shape, glims, mesh.charts.map(() => 255));
  const body = new THREE.Mesh(shape, roomMaterial(sheet.map, light, false));
  body.castShadow = body.receiveShadow = true;
  scene.add(body);
  // a little sun through the window, so shapes and shine show
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
  sun.position.set(2.5 - 3.2, 3.6, 4.2);
  sun.target.position.set(2.5, up + h * 0.4, 0.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.1, far: 12 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.01;
  scene.add(sun, sun.target);

  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  const pictures: string[] = [];
  for (const v of views) {
    const camera = new THREE.PerspectiveCamera(v.fov ?? 38, width / height, 0.02, 30);
    camera.position.set(2.5 - w / 2 + v.eye[0], up + v.eye[2], v.eye[1]);
    camera.lookAt(2.5 - w / 2 + v.at[0], up + v.at[2], v.at[1]);
    renderer.render(scene, camera);
    await new Promise((r) => setTimeout(r, 30));
    renderer.render(scene, camera);
    pictures.push(canvas.toDataURL('image/png'));
  }
  return { pictures, ...own, solids: built.parts.map(({ b }) => [b.min.x - 2.5 + w / 2, b.max.x - 2.5 + w / 2, b.min.z, b.max.z, b.min.y - up, b.max.y - up].map((v) => +v.toFixed(3))), out: outside };
}

/** The point and way out at (s, t) of a chart, from the faces that lie on it. */
function place(faces: { points: number[][]; normals: number[][]; st: [number, number][] }[], s: number, t: number): [number[], number[]] {
  let best: [number[], number[]] | null = null;
  let miss = 1e9;
  for (const f of faces) {
    for (let i = 1; i + 1 < f.st.length; i++) {
      const [a, b, c] = [f.st[0], f.st[i], f.st[i + 1]];
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(d) < 1e-12) continue;
      let u = ((s - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (t - a[1])) / d;
      let v = ((b[0] - a[0]) * (t - a[1]) - (s - a[0]) * (b[1] - a[1])) / d;
      const off = Math.max(0, -u, -v, u + v - 1);
      if (off >= miss) continue;
      miss = off;
      u = Math.max(0, Math.min(1, u));
      v = Math.max(0, Math.min(1 - u, v));
      const [p, q, r] = [f.points[0], f.points[i], f.points[i + 1]];
      best = [p.map((x, k) => x + (q[k] - x) * u + (r[k] - x) * v), f.normals[0]];
    }
  }
  return best ?? [faces[0].points[0], faces[0].normals[0]];
}

/** Throws rays at the mesh: how far the first thing is (Infinity: nothing within `max`). */
function caster(mesh: RoomMesh): (o: number[], d: number[], max: number) => number {
  const cell = 0.12;
  const grid = new Map<string, number[]>();
  const tris: number[][] = [];
  for (const f of mesh.faces) {
    for (let i = 1; i + 1 < f.points.length; i++) {
      const t = [...f.points[0], ...f.points[i], ...f.points[i + 1]];
      if (Math.max(...[0, 1, 2].map((k) => Math.max(t[k], t[k + 3], t[k + 6]) - Math.min(t[k], t[k + 3], t[k + 6]))) > 2.6) continue; // the room itself
      const id = tris.push(t) - 1;
      const r = [0, 1, 2].map((k) => [Math.floor(Math.min(t[k], t[k + 3], t[k + 6]) / cell), Math.floor(Math.max(t[k], t[k + 3], t[k + 6]) / cell)]);
      for (let x = r[0][0]; x <= r[0][1]; x++) for (let y = r[1][0]; y <= r[1][1]; y++) for (let z = r[2][0]; z <= r[2][1]; z++) {
        const key = `${x},${y},${z}`;
        const l = grid.get(key);
        if (l) l.push(id);
        else grid.set(key, [id]);
      }
    }
  }
  return (o, d, max) => {
    const seen = new Set<number>();
    let last = '';
    if (d[1] < 0 && o[1] / -d[1] < max) max = o[1] / -d[1]; // the floor
    let hit = Infinity;
    for (let t = 0; t < max; t += cell * 0.5) {
      const key = `${Math.floor((o[0] + d[0] * t) / cell)},${Math.floor((o[1] + d[1] * t) / cell)},${Math.floor((o[2] + d[2] * t) / cell)}`;
      if (key === last) continue;
      last = key;
      for (const id of grid.get(key) ?? []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const v = tris[id];
        const [e1, e2] = [[v[3] - v[0], v[4] - v[1], v[5] - v[2]], [v[6] - v[0], v[7] - v[1], v[8] - v[2]]];
        const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
        const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
        if (Math.abs(det) < 1e-12) continue;
        const s = [o[0] - v[0], o[1] - v[1], o[2] - v[2]];
        const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
        if (u < 0 || u > 1) continue;
        const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
        const w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
        if (w < 0 || u + w > 1) continue;
        const far = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
        if (far > 1e-4 && far < hit) hit = far;
      }
      if (hit < t) return hit;
    }
    return hit < max || max < 1.3 ? Math.min(hit, max) : Infinity;
  };
}

Object.assign(window, { look });
document.title = 'ready';
