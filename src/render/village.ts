import * as THREE from 'three/webgpu';
import { inMarket, relief, ShopSigns } from './marketFront';
import { houseRandom, houseStyle, floorFaces } from '../world/town/houses';
import type { Terrain } from '../world/terrain';
import type { BuildingSpec } from '../world/town/layout';
import { placePoint } from '../world/town/place';
import { TREE_SHAPES, type TreeKind } from '../world/town/trees';

export function district(b: BuildingSpec): 'market' | 'homes' | 'farm' | null {
  if (!b.place || b.kind !== 'block') return null; // shells have real openings
  const { x, z } = b.place;
  if (Math.abs(x) < 24 && z < -20 && z > -115) return 'market';
  if (Math.abs(x) < 115 && z < 45 && z > -212) return 'homes';
  if (x > -225 && x < 50 && z <= -212 && z > -480) return 'farm';
  return null;
}

// Short verge weeds and low terrace plants. Stay off road surfaces and
// house pads. Each patch varies in size and hue within a single draw call.
export function verges(land: Terrain, leaves: THREE.Material): THREE.InstancedMesh {
  const rng = houseRandom('roadside-sage');
  const plants = new THREE.InstancedMesh(crown('bush', false), leaves, 2400);
  const o = new THREE.Object3D();
  const tint = new THREE.Color();
  let count = 0;
  for (let i = 0; i < 540; i++) {
    const z = 20 - rng() * 400;
    const x = (rng() - 0.5) * 245 - Math.max(0, -z - 170) * 0.65;
    const radius = 0.55 + rng() * 2.4;
    for (let j = 0; j < 8 && count < plants.instanceMatrix.count; j++) {
      const px = x + radius * (rng() - 0.5) * 2, pz = z + radius * (rng() - 0.5);
      if (land.dust(px, pz) > 0.56 || land.roadGap(px, pz) < 1.4) continue;
      const y = land.surface(px, pz);
      if (Math.abs(y - land.surface(px + 0.35, pz + 0.35)) > 0.18) continue;
      o.position.set(px, y - 0.05, pz);
      const w = 0.14 + rng() * 0.34;
      o.scale.set(w, 0.12 + rng() * 0.16, w);
      o.rotation.y = rng() * Math.PI;
      o.updateMatrix();
      plants.setMatrixAt(count, o.matrix);
      plants.setColorAt(count++, tint.setRGB(0.6 + rng() * 0.45, 0.57 + rng() * 0.3, 0.39));
    }
  }
  plants.count = count;
  return plants;
}

export function villageMap(file: string): THREE.Texture {
  const map = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}village/${file}`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// Use only the opaque walls of non-enterable buildings. Keep all existing
// 3D balconies, roof parapets, AC units, awnings and collision volumes.
export function frontages(buildings: BuildingSpec[], detailed = true): THREE.Group {
  const signs = new ShopSigns();
  const xyz: number[] = [], uv: number[] = [], index: number[] = [], colours: number[] = [];
  for (const b of buildings) {
    const zone = district(b);
    if (!zone) continue;
    const near = detailed && b.place && inMarket(b.place.x, b.place.z);
    const rng = houseRandom(b.id + '/facade');
    const style = houseStyle(b);
    const tint = 0.74 + rng() * 0.43;
    const wall = style === 'stone' ? 5 : style === 'bare' ? 6 : rng() < 0.25 ? 7 : 4;
    const levels = Array.from({ length: b.floors }, (_, floor) => floorFaces(b,floor));
    for (const base of levels[0]) {
      const street = base.side === b.front;
      const shops = zone === 'market' && street;
      if (style === 'stone' && street && !shops) continue;
      for (let floor = 0; floor < b.floors; floor++) {
        const face = levels[floor].find(f => f.side === base.side)!;
        const bays = Math.max(1, Math.round(face.len / 7));
        if (street && floor === 0 && !shops) continue;
        if (street && floor > 0 && (style === 'flat' || style === 'stone')) continue;
        const y = b.floorHeight * floor;
        for (let i = 0; i < bays; i++) {
          // One washing line per elevation at most, never on the ground.
          let tile = wall;
          if (shops && floor === 0) tile = Math.floor(rng() * 4);
          else if (wall === 7 && (floor !== 1 || i !== 0)) tile = 4;
          if (near && shops && !floor && b.id === 'h222') tile = i ? 1 : 0;
          const u = (tile % 2) / 2, v = 1 - Math.floor(tile / 2) / 4;
          const flip = rng() > 0.5;
          const width = face.len / bays;
          const wrap = near ? 0.245 : 0;
          const at = (s: number, h: number, d: number) => {
            const [x, y, z] = face.at(s, h, d);
            return placePoint(b.place, x, y, z);
          };
          const panel: Parameters<typeof relief>[3] = (points, shade) => {
            const k = xyz.length / 3;
            for (const [a, h, d] of points) {
              const s = i + a;
              const edge = s === 0 ? -wrap : s === bays ? wrap : 0;
              xyz.push(...at(width * s + edge, y + h * b.floorHeight, d));
              uv.push(u + ((flip ? 1 - a : a) * 0.484 + 0.008), v - 0.244 + 0.238 * h);
              const t = tint * shade * (floor ? 1.01 - h * 0.13 : 0.62 + h * 0.28);
              colours.push(t, t, t);
            }
            index.push(k, k + 1, k + 2, k, k + 2, k + 3);
          };
          if (near) {
            relief(tile, flip, width, panel);
            if (shops && !floor) signs.add(at, width * i, width, b.floorHeight, tile);
          } else {
            panel([[0,0,0.105],[1,0,0.105],[1,1,0.105],[0,1,0.105]], 1);
          }
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({
    map: villageMap('facades.jpg'), vertexColors: true, roughness: 0.94, side: THREE.DoubleSide,
  }));
  mesh.receiveShadow = true;
  mesh.castShadow = detailed;
  const group = new THREE.Group();
  group.add(mesh);
  if (detailed) group.add(signs.mesh());
  return group;
}

// Several cutout planes share a trunk. A slanted crown fills the silhouette
// from above. The far band uses just two planes and the same atlas coordinates.
export function crown(kind: TreeKind, near: boolean): THREE.BufferGeometry {
  const s = TREE_SHAPES[kind];
  const cell = { olive: 0, cypress: 3, oak: 1, pine: 2, bush: 3 }[kind];
  const u = (cell % 2) * 0.5, v = cell < 2 ? 0.5 : 0;
  const xyz: number[] = [], uv: number[] = [], normals: number[] = [], indices: number[] = [];
  const planes = near ? 3 : 2;
  for (let i = 0; i <= planes; i++) {
    const a = i * Math.PI / planes;
    const top = i === planes;
    const k = xyz.length / 3;
    for (const [side, h] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      // The oak trunk in the sheet starts left of centre.
      const shift = kind === 'oak' && !h && !top ? 0.39 : 0;
      const taper = kind === 'cypress' && h ? 0.39 : 1;
      const x = (side + shift) * s.rx * taper, y = h * (s.cy + s.ry + 0.12) - 0.12;
      if (top && kind === 'cypress') {
        xyz.push(x * 0.23, s.cy + s.ry * (0.43 + 0.15*h), (2*h-1) * s.rx * 0.2);
      } else if (top) xyz.push(x * 0.68, s.cy + s.ry * (0.08 + 0.68 * h), (2 * h - 1) * s.rx * 0.64);
      else xyz.push(x * Math.cos(a), y, x * Math.sin(a));
      normals.push(0, 1, 0);
      uv.push(u + 0.25 + side * 0.246, v + (top ? 0.2 + h * 0.28 : 0.006 + 0.489 * h));
    }
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  return g;
}
