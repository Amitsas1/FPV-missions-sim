import * as THREE from 'three/webgpu';
import { inMarket, relief, ShopSigns } from './marketFront';
import { houseRandom, houseStyle, floorFaces } from '../world/town/houses';
import type { BuildingSpec } from '../world/town/layout';
import { placePoint } from '../world/town/place';

export function district(b: BuildingSpec): 'market' | 'homes' | 'farm' | null {
  if (!b.place || b.kind !== 'block') return null; // shells have real openings
  const { x, z } = b.place;
  if (Math.abs(x) < 24 && z < -20 && z > -115) return 'market';
  if (Math.abs(x) < 115 && z < 45 && z > -212) return 'homes';
  if (x > -225 && x < 50 && z <= -212 && z > -480) return 'farm';
  return null;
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
