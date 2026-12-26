import * as THREE from 'three/webgpu';
import { createClutter, STALL_COLOURS } from '../world/town/clutter';
import { houseRandom } from '../world/town/houses';
import type { BuildingSpec } from '../world/town/layout';
import { placePoint } from '../world/town/place';
import type { FurniturePiece } from './furniture';
import type { Terrain } from '../world/terrain';

export function inMarket(x: number, z: number): boolean {
  return Math.max(Math.abs(x), Math.abs(z + 80)) <= 100;
}

// Extents of openings in each cell of the facade atlas, from the bottom left.
// Build the masonry proud of the inset panels. All dimensions stay outside
// the original opaque block and no detail is placed over flyable openings.
type Rect = [number, number, number, number];
const cutouts: Rect[][] = [
  [[0.14, 0, 0.89, 0.72]],
  [[0.065, 0, 0.55, 0.89], [0.63, 0, 0.93, 0.89]],
  [[0.18, 0, 0.79, 0.74]],
  [[0.02, 0, 0.37, 0.82], [0.42, 0, 0.77, 0.82], [0.84, 0, 0.97, 0.78]],
  [[0.16, 0.34, 0.34, 0.77], [0.68, 0.34, 0.86, 0.77]],
  [[0.17, 0.34, 0.34, 0.77], [0.65, 0.34, 0.81, 0.77]],
  [[0.165, 0.37, 0.36, 0.81], [0.625, 0.37, 0.84, 0.81]],
  [[0.11, 0.45, 0.3, 0.85], [0.7, 0.45, 0.9, 0.85]],
];

type Point = [number, number, number];
type FacePoint = (x: number, y: number, depth: number) => Point;
type Panel = (points: Point[], shade: number) => void;

export function relief(tile: number, flip: boolean, width: number, add: Panel) {
  const rects = cutouts[tile].map(([x, y, u, v]): Rect => flip ? [1 - u, y, 1 - x, v] : [x, y, u, v]);
  rects.sort((a, b) => a[0] - b[0]);
  const wall = 0.245, recess = 0.108;
  const flat = (l: number, b: number, r: number, t: number, d: number, shade = 1) => {
    if (t > b && r > l) add([[l,b,d],[r,b,d],[r,t,d],[l,t,d]], shade);
  };
  let left = 0;
  for (const [l, b, r, t] of rects) {
    flat(left, 0, l, 1, wall);
    flat(l, 0, r, b, wall);
    flat(l, t, r, 1, wall);
    flat(l, b, r, t, recess, tile === 6 ? 0.32 : 0.77);
    add([[l,b,wall],[l,b,recess],[l,t,recess],[l,t,wall]], 0.65);
    add([[r,b,recess],[r,b,wall],[r,t,wall],[r,t,recess]], 0.65);
    add([[l,t,wall],[l,t,recess],[r,t,recess],[r,t,wall]], 0.49);
    const edge = b ? wall + 0.095 : 0.52;
    add([[l,b,edge],[r,b,edge],[r,b,recess],[l,b,recess]], 0.86);
    if (b > 0) flat(l, b - 0.033, r, b, edge, 0.88);
    left = r;
  }
  flat(left, 0, 1, 1, wall);
  // Edge returns are needed only where adjoining walls have no cladding.
  for (const x of [0, 1]) add([[x,0,0],[x,0,wall],[x,1,wall],[x,1,0]], 0.71);
  add([[0,1,wall],[1,1,wall],[1,1,0],[0,1,0]], 0.73);
  add([[0,0,0],[1,0,0],[1,0,wall],[0,0,wall]], 0.42);
  if (tile === 0 || tile === 2) {
    // Roll-out canvas with a drooping seam and valance. The folded part
    // uses the same pixels as the awning above its own shop window.
    const n = Math.ceil(width * 4);
    const seam = (i: number, h: number): Point =>
      [0.095 + 0.81 * i / n, h - (i % 2) * 0.014, 1.10];
    for (let i = 0; i < n; i++) {
      add([seam(i, 0.83), seam(i+1, 0.83), [seam(i+1, 0)[0],0.99,wall], [seam(i, 0)[0],0.99,wall]], 1);
      add([seam(i, 0.73), seam(i+1, 0.73), seam(i+1, 0.83), seam(i, 0.83)], 0.87);
    }
  }
}

const names = ['خضار وفواكه', 'كراج البلد', 'مخبز الحارة', 'الأدوات المنزلية'];
const paints = ['#34544a', '#355365', '#823d2c', '#585949'];

export class ShopSigns {
  private positions: number[] = [];
  private uv: number[] = [];

  add(at: FacePoint, offset: number, width: number, height: number, tile: number) {
    const corners = [[0,0], [1,0], [1,1], [0,1]];
    for (const i of [0,1,2,0,2,3]) {
      const [u, v] = corners[i];
      this.positions.push(...at(offset + width * (0.12 + u * 0.76), height - 0.20 + v * 0.51, 0.32));
      this.uv.push(u, 1 - (tile + 1 - v) / 4);
    }
  }

  mesh() {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 384;
    const ctx = c.getContext('2d')!;
    const rng = houseRandom('sun-faded lettering');
    names.forEach((word, i) => {
      ctx.fillStyle = paints[i];
      ctx.fillRect(0, i * 96, 768, 96);
      ctx.strokeStyle = '#cbbd98';
      ctx.lineWidth = 2;
      ctx.strokeRect(9, i * 96 + 6, 750, 84);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = 'rtl';
      ctx.font = 'bold 55px Arial, sans-serif';
      ctx.fillStyle = '#fff3cd';
      ctx.fillText(word, 384, i * 96 + 44);
      for (let x = 0; x < 768; x++) {
        ctx.fillStyle = 'rgba(37,33,29,' + (rng()*0.21).toFixed(2) + ')';
        ctx.fillRect(x, i * 96, 1, 8 + 77 * rng() ** 4);
      }
      for (let j = 0; j < 750; j++) {
        ctx.fillStyle = rng() < 0.5 ? '#cfbe9455' : '#231f1944';
        ctx.fillRect(rng() * 768, i * 96 + rng() * 96, rng() * 5, rng() * 2.8);
      }
    });
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ map, roughness: 0.72 }));
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

// The existing range-limited furniture renderer batches these props by model.
export function streetProps(buildings: BuildingSpec[], land: Terrain): FurniturePiece[] {
  const props: FurniturePiece[] = [];
  for (const b of buildings) {
    const p = b.place;
    if (!p || b.kind !== 'block' || !inMarket(p.x, p.z) || b.front !== 's') continue;
    const rng = houseRandom(b.id + '/doorstep');
    const shop = Math.abs(p.x) < 24 && p.z < -20 && p.z > -115;
    const side = rng() < 0.5 ? 1 : -1;
    const prop = (kind: FurniturePiece['kind'], s: number, d: number, size: FurniturePiece['size']) => {
      const [x, y, z] = placePoint(p, s, 0, b.z1 + d);
      const ground = land.surface(x, z);
      if (land.roadGap(x, z) < 0.6 || Math.abs(ground - y) > 0.27) return;
      props.push({ kind, x, y: ground - 0.025, z, size, yaw: p.yaw + (rng() - 0.5) * 0.44 });
    };
    if (b.id === 'h222') {
      const display = (kind: FurniturePiece['kind'], s: number, d: number, size: FurniturePiece['size'], yaw = 0) => {
        const [x, y, z] = placePoint(p, s, 0.018, b.z1 + d);
        props.push({ kind, x, y, z, yaw: p.yaw + yaw, size });
      };
      display('tyre', 0.55, 0.45, [0.67,0.67,0.19], 0.09);
      display('tyre', 1.26, 0.46, [0.62,0.62,0.17], -0.34);
      display('barrel', 5.49, 0.53, [0.49,0.78,0.49]);
      display('jerrycan', 4.93, 0.54, [0.34,0.43,0.18], 0.39);
      display('bins', -5.05, 0.5, [1.36,0.75,0.46]);
      display('compost', -1.07, 0.5, [1.36,0.46,0.49], -0.04);
      continue;
    }
    const end = side > 0 ? b.x1 - 0.68 : b.x0 + 0.68;
    if (shop || rng() < 0.28) {
      prop('trashbag', end, 0.57, [0.52, 0.51, 0.46]);
      prop('trashbag', end - side * 0.46, 0.58, [0.39, 0.37, 0.33]);
      prop('jerrycan', end - side * 0.92, 0.5, [0.36, 0.45, 0.18]);
    }
    if (shop) prop('bins', -end + side * 0.58, 0.65, [1.62, 0.83, 0.55]);
  }
  const rng = houseRandom('eroded shoulder');
  for (const road of land.roads) {
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i];
      if (Math.hypot(a.x, a.z) > 328 || rng() < (inMarket(a.x,a.z) ? 0.48 : 0.77)) continue;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const sign = rng() < 0.5 ? 1 : -1;
      for (let k = 0; k < 3; k++) {
        const off = sign * (road.halfWidth + road.shoulder + 0.22 + rng() * 1.8);
        const along = rng() * 1.8;
        const x = a.x + off * Math.cos(yaw) + along * Math.sin(yaw);
        const z = a.z - off * Math.sin(yaw) + along * Math.cos(yaw);
        const w = 0.12 + rng() ** 2 * 0.49;
          if (Math.hypot(x,z)>328 || land.roadGap(x, z) < w*0.65) continue;
        props.push({ kind: 'rock', x, y: land.surface(x,z) - w * 0.18, z,
          size: [w, w * (0.31 + rng() * 0.21), w * 0.69], yaw: rng() * 6.28 });
      }
    }
  }
  return props;
}

// The fruit boxes in the town batch are the distant LOD. One instanced
// draw adds individual pieces to nearby stalls, including gaps in each pile.
export class Produce {
  private readonly piles: { p: THREE.Vector3; pieces: { matrix: THREE.Matrix4; color: THREE.Color }[] }[] = [];
  private readonly last = new THREE.Vector3(Infinity,0,0);
  readonly mesh: THREE.InstancedMesh;

  constructor() {
    const rng = houseRandom('morning harvest');
    const obj = new THREE.Object3D();
    let count = 0;
    for (const { built, place } of createClutter().pieces) {
      if (!place) continue;
      const pieces: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
      for (const { b, colour } of built.parts) {
        if (!STALL_COLOURS.fruit.some(c => c === colour)) continue;
        for (let layer = 0; layer < 2; layer++) {
          for (let col = 0; col < 5 - layer; col++) for (let row = 0; row < 6 - layer; row++) {
            if (layer && rng() < 0.32) continue;
            const x = b.min.x + 0.046 * (1 + layer + col*2) + (rng()-0.5)*0.02;
            const z = b.min.z + 0.049 * (1 + layer + row*2) + (rng()-0.5)*0.02;
            obj.position.set(...placePoint(place, x, b.max.y + layer*0.064, z));
            obj.scale.set(0.048, 0.042 + 0.02*rng(), 0.051);
            obj.rotation.set(rng(),rng(),rng());
            obj.updateMatrix();
            pieces.push({ matrix: obj.matrix.clone(), color: new THREE.Color(colour).multiplyScalar(0.68 + rng()*0.52) });
          }
        }
      }
      if (pieces.length) this.piles.push({ p: new THREE.Vector3(place.x,place.y,place.z), pieces });
      count += pieces.length;
    }
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardNodeMaterial({ roughness: 0.59 }), count);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // the colours must exist before the first frame, or the shader is built without them (white fruit)
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.count = 0;
  }

  update(camera: THREE.Vector3) {
    if (this.last.distanceToSquared(camera) < 4) return;
    this.last.copy(camera);
    let n = 0;
    for (const { p, pieces } of this.piles) {
      if (p.distanceToSquared(camera) > 27 ** 2) continue;
      for (const { matrix, color } of pieces) {
        this.mesh.setMatrixAt(n, matrix);
        this.mesh.setColorAt(n++, color);
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
