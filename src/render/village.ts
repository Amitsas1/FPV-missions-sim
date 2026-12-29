import * as THREE from 'three/webgpu';
import { FACING, inMarket, relief, ShopSigns } from './marketFront';
import { district, houseRandom, houseStyle, houseWallColour, floorFaces } from '../world/town/houses';
import type { BuildingSpec } from '../world/town/layout';
import { openRooms } from '../world/town/openRooms';
import { placePoint } from '../world/town/place';

/** A patch of clean plaster in `facades.jpg` (left, bottom, size) and how bright it is: what the photo's own edges end in. */
const CLEAN = { u: 0.209, v: 0.4425, w: 0.025, h: 0.007, light: 0.545 };

/** Rows of photos in `facades.jpg` (two to a row). */
const ROWS = 5;

export function villageMap(file: string): THREE.Texture {
  const map = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}village/${file}`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Is there a shop in the photos on the street side of this market house? (Not where you can fly in there.) */
export function shopFront(b: BuildingSpec): boolean {
  return district(b) === 'market' && !openRooms(b).some((r) => !r.floor && r.openings.some((o) => o.wall === 'F'));
}

// Use only the opaque walls of non-enterable buildings. Keep all existing
// 3D balconies, roof parapets, AC units, awnings and collision volumes.
export function frontages(buildings: BuildingSpec[], detailed = true): THREE.Group {
  const signs = new ShopSigns();
  const xyz: number[] = [], uv: number[] = [], index: number[] = [], colours: number[] = [];
  for (const b of buildings) {
    const zone = district(b);
    if (!zone) continue;
    // (a house with a room standing open has walls of its own, but for a shop under that room)
    const rooms = openRooms(b);
    if (rooms.length && !shopFront(b)) continue;
    // (the awning of a shop goes under the balcony over it)
    const under = rooms.some((r) => r.floor === 1 && r.openings.some((o) => o.kind === 'balcony')) ? 1 - 0.23 / b.floorHeight : 0.99;
    const near = detailed && b.place && inMarket(b.place.x, b.place.z);
    const rng = houseRandom(b.id + '/facade');
    const style = houseStyle(b);
    const tint = 0.74 + rng() * 0.43;
    const wall = style === 'stone' ? 5 : style === 'bare' ? 6 : rng() < 0.25 ? 7 : 4;
    // painted like the rest of the house (stone and bare brick keep their own colour)
    const paint = new THREE.Color(houseWallColour(b));
    const light = (paint.r + paint.g + paint.b) / 3;
    const strength = style === 'stone' || style === 'bare' ? 0 : wall === 7 ? 0.5 : 1.4;
    const [pr, pg, pb] = [paint.r, paint.g, paint.b].map((c) => (c / light) ** strength);
    const look = houseRandom(b.id + '/shutters');
    const green = look() < 0.3;
    const mix = Math.floor(look() * 5);
    const levels = Array.from({ length: b.floors }, (_, floor) => floorFaces(b,floor));
    for (const base of levels[0]) {
      const street = base.side === b.front;
      const shops = zone === 'market' && street;
      if (style === 'stone' && street && !shops) continue;
      for (let floor = 0; floor < b.floors; floor++) {
        const face = levels[floor].find(f => f.side === base.side)!;
        const bays = Math.max(1, Math.round(face.len / 7));
        if (street && floor === 0 && !shops) continue;
        if (rooms.length && (!shops || floor > 0)) continue;
        if (street && floor > 0 && (style === 'flat' || style === 'stone')) continue;
        const y = b.floorHeight * floor;
        for (let i = 0; i < bays; i++) {
          // One washing line per elevation at most, never on the ground.
          let tile = wall;
          if (shops && floor === 0) tile = Math.floor(rng() * 4);
          else if (wall === 7 && (floor !== 1 || i !== 0)) tile = 4;
          if (near && shops && !floor && b.id === 'h222') tile = i ? 1 : 0;
          // the plain wall comes in three versions, so storeys do not repeat: some houses have green shutters throughout
          if (tile === 4) tile = green ? 9 : (floor * 3 + i * 2 + base.side.length + mix) % 5 < 2 ? 4 : 8;
          const u = (tile % 2) / 2, v = 1 - Math.floor(tile / 2) / ROWS;
          const flip = rng() > 0.5;
          const width = face.len / bays;
          const wrap = near ? FACING + 0.011 : 0; // (a centimetre past the corner, so no gap shows there)
          const at = (s: number, h: number, d: number) => {
            const [x, y, z] = face.at(s, h, d);
            return placePoint(b.place, x, y, z);
          };
          const panel: Parameters<typeof relief>[3] = (points, shade, turn = [0, 0], plain = false) => {
            const k = xyz.length / 3;
            for (const [a, h, d] of points) {
              const s = i + a;
              const edge = s === 0 ? -wrap : s === bays ? wrap : 0;
              xyz.push(...at(width * s + edge, y + h * b.floorHeight, d));
              if (plain && strength > 0) {
                // the sliver of wall round the corner is painted like the bare wall it stands on
                uv.push(CLEAN.u + CLEAN.w * (d / FACING), CLEAN.v + CLEAN.h * h);
                colours.push(...[paint.r, paint.g, paint.b].map((c) => (c * shade) / CLEAN.light));
                continue;
              }
              const across = a + (turn[0] * (FACING - d)) / width;
              const up = h + (turn[1] * (FACING - d)) / b.floorHeight;
              uv.push(u + ((flip ? 1 - across : across) * 0.484 + 0.008), v + (0.952 * up - 0.976) / ROWS);
              const t = tint * shade * (floor ? 1.01 - h * 0.13 : 0.62 + h * 0.28);
              colours.push(t * pr, t * pg, t * pb);
            }
            index.push(k, k + 1, k + 2, k, k + 2, k + 3);
          };
          if (near) {
            relief(tile, flip, width, panel, [i === 0, i === bays - 1], under);
            // (no board over the shop where a balcony hangs in front of it)
            if (shops && !floor && !rooms.length) signs.add(at, width * i, width, b.floorHeight, tile);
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
