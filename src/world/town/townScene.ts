import * as THREE from 'three/webgpu';
import { SURFACES, surfaceIndex, surfaceOf } from '../../render/surfaces';
import type { TownLook } from '../../render/townLook';
import { CollisionWorld } from '../collision';
import type { Level } from '../level';
import { faceShade, interiorZones } from '../zones';
import { buildTown } from './buildingGen';
import { MeshData } from './meshData';
import { createTownLayout } from './layout';

/** Size of the land around the town, metres. */
const GROUND_SIZE = 1200;

/**
 * The town: one geometry, drawn with one material per surface (plaster,
 * stone, roof tiles, ...), so about ten draw calls. Collision boxes cover
 * exactly what is drawn. The materials and light come from `look`.
 */
export function createTown(look: TownLook): Level {
  const layout = createTownLayout();
  const { parts, walls, ramps } = buildTown(layout);
  const zones = interiorZones(layout);
  const scene = look.scene;

  // dry grass all around the town
  const groundGeometry = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE);
  const tile = SURFACES[surfaceIndex('ground')].tile;
  const uv = groundGeometry.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * GROUND_SIZE) / tile[0], (uv.getY(i) * GROUND_SIZE) / tile[1]);
  const ground = new THREE.Mesh(groundGeometry, look.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  scene.add(ground);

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
  return { scene, world: new CollisionWorld(solids), spawn: layout.spawn, zones };
}
