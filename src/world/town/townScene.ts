import * as THREE from 'three/webgpu';
import { farLandGeometry, roadGeometry } from '../../render/landscape';
import { surfaceIndex, surfaceOf } from '../../render/surfaces';
import { TerrainView } from '../../render/terrainView';
import type { TownLook } from '../../render/townLook';
import { CollisionWorld } from '../collision';
import type { Level } from '../level';
import { faceShade, interiorZones } from '../zones';
import { townParts, townPieces } from './buildingGen';
import { MeshData } from './meshData';
import { createVillage } from './layout';

/**
 * The town: one geometry, drawn with one material per surface (plaster,
 * stone, roof tiles, ...), so about ten draw calls. Collision boxes cover
 * exactly what is drawn. The materials and light come from `look`.
 */
/** Kept off the clearance for slopes and for what stands beside the spot below, metres. */
const CLEARANCE_MARGIN = 10;

export function createTown(look: TownLook, opts: { landDetail: number } = { landDetail: 1 }): Level & { terrain: TerrainView } {
  const { layout, land } = createVillage();
  const zones = interiorZones(layout);
  const scene = look.scene;

  // the hillside, its roads, and the mountain far behind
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
  // each building in its own coordinates, turned and raised onto its plot as it is added
  for (const { built, place } of townPieces(layout)) {
    data.place = place;
    for (const p of built.parts) if (p.drawn) data.box(p.b, p.colour);
    for (const w of built.walls) data.wall(w);
    for (const r of built.ramps) data.ramp(r);
  }
  data.place = null;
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

  const parts = townParts(layout);
  const solids = parts.filter((p) => p.solid).map((p) => p.b);
  // the most anything stands above the land under it (the bell tower)
  let tallest = 0;
  for (const { b } of parts) {
    // a turned box is in its building's coordinates: measure from the building's own spot
    const x = b.turn ? b.turn.x : (b.min.x + b.max.x) / 2;
    const z = b.turn ? b.turn.z : (b.min.z + b.max.z) / 2;
    tallest = Math.max(tallest, b.max.y - land.height(x, z));
  }
  return {
    scene,
    world: new CollisionWorld(solids, 0, 8, land),
    spawn: layout.spawn,
    zones,
    terrain,
    ground: (x, z) => land.height(x, z),
    clearance: (p) => p.y - land.height(p.x, p.z) - tallest - CLEARANCE_MARGIN,
    update: (camera) => terrain.update(camera),
  };
}
