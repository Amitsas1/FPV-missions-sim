import * as THREE from 'three/webgpu';
import { farLandGeometry, roadGeometry } from '../../render/landscape';
import { surfaceIndex, surfaceOf } from '../../render/surfaces';
import { TerrainView } from '../../render/terrainView';
import type { TownLook } from '../../render/townLook';
import { CollisionWorld } from '../collision';
import type { Level } from '../level';
import { faceShade, interiorZones } from '../zones';
import { buildTown } from './buildingGen';
import { MeshData } from './meshData';
import { createTownLayout } from './layout';
import { createLand } from './roads';

/**
 * The town: one geometry, drawn with one material per surface (plaster,
 * stone, roof tiles, ...), so about ten draw calls. Collision boxes cover
 * exactly what is drawn. The materials and light come from `look`.
 */
export function createTown(look: TownLook, opts: { landDetail: number } = { landDetail: 1 }): Level & { terrain: TerrainView } {
  const layout = createTownLayout();
  const { parts, walls, ramps } = buildTown(layout);
  const zones = interiorZones(layout);
  const scene = look.scene;

  // the hillside, its roads, and the mountain far behind
  const land = createLand();
  const terrain = new TerrainView(land, look.land, opts.landDetail);
  scene.add(terrain.group);
  const roads = new THREE.Mesh(roadGeometry(land.roads), look.road);
  roads.receiveShadow = true;
  scene.add(roads);
  look.farScene.add(new THREE.Mesh(farLandGeometry(land), look.farLand));

  // the whole town as one geometry: plain boxes, plus walls drawn as surfaces with real holes
  const c = new THREE.Color();
  const data = new MeshData(
    (hex) => {
      c.setHex(hex); // converts to the linear colours the renderer works in
      return [c.r, c.g, c.b];
    },
    (hex) => {
      const s = surfaceOf(hex);
      return { surface: surfaceIndex(s.name), tile: s.tile };
    },
    (centre, normal) => faceShade(zones, centre, normal),
  );
  for (const p of parts) if (p.drawn) data.box(p.b, p.colour);
  for (const w of walls) data.wall(w);
  for (const r of ramps) data.ramp(r);
  const g = data.grouped();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(g.colours, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
  for (const group of g.groups) geometry.addGroup(group.start, group.count, group.surface);
  geometry.computeBoundingSphere();
  const town = new THREE.Mesh(geometry, look.materials);
  town.castShadow = true;
  town.receiveShadow = true;
  scene.add(town);

  const solids = parts.filter((p) => p.solid).map((p) => p.b);
  return {
    scene,
    world: new CollisionWorld(solids, 0, 8, land),
    spawn: layout.spawn,
    zones,
    terrain,
    update: (camera) => terrain.update(camera),
  };
}
