import * as THREE from 'three/webgpu';
import { farLandGeometry, roadGeometry } from '../../render/landscape';
import { surfaceIndex, surfaceOf } from '../../render/surfaces';
import { TerrainView } from '../../render/terrainView';
import { TREE_DETAIL, TreeView } from '../../render/trees';
import type { TownLook } from '../../render/townLook';
import { CollisionWorld, Foliage } from '../collision';
import type { Level } from '../level';
import { faceShade, interiorZones } from '../zones';
import { townPieces } from './buildingGen';
import { houseTint } from './houses';
import { canopyOf, trunkOf } from './trees';
import { MeshData } from './meshData';
import { createVillage } from './layout';
import { placeBox } from './place';

/**
 * The town: one geometry, drawn with one material per surface (plaster,
 * stone, roof tiles, ...), so about ten draw calls. Collision boxes cover
 * exactly what is drawn. The materials and light come from `look`.
 */
/** Kept off the clearance for slopes and for what stands beside the spot below, metres. */
const CLEARANCE_MARGIN = 10;

export function createTown(look: TownLook, opts: { landDetail: number } = { landDetail: 1 }): Level & { terrain: TerrainView } {
  const { layout, land, trees } = createVillage();
  const zones = interiorZones(layout);
  const scene = look.scene;

  // the hillside, its roads, and the mountain far behind
  const terrain = new TerrainView(land, look.land, opts.landDetail);
  scene.add(terrain.group);
  const roads = new THREE.Mesh(roadGeometry(land.roads), look.road);
  roads.receiveShadow = true;
  scene.add(roads);
  look.farScene.add(new THREE.Mesh(farLandGeometry(land), look.farLand));

  // the whole town as one geometry: plain boxes, plus walls drawn as surfaces with real holes;
  // small decorations (windows, shutters, railings, tanks, panels) in a second, plain one that casts no shadows
  const c = new THREE.Color();
  const rgb = (hex: number): [number, number, number] => {
    c.setHex(hex); // converts to the linear colours the renderer works in
    return [c.r, c.g, c.b];
  };
  const shade = (centre: number[], normal: number[]) => faceShade(zones, centre, normal);
  const data = new MeshData(
    rgb,
    (hex) => {
      const s = surfaceOf(hex);
      return { surface: surfaceIndex(s.name), tile: s.tile };
    },
    shade,
  );
  const plain = surfaceIndex('plain');
  const details = new MeshData(rgb, () => ({ surface: plain, tile: [1, 1] }), shade);
  // each building in its own coordinates, turned and raised onto its plot as it is added
  const pieces = townPieces(layout);
  for (const { built, place, spec } of pieces) {
    data.place = details.place = place;
    // no two houses quite the same colour, and every wall a little dirtier near the ground
    data.tint = details.tint = spec && spec.kind === 'block' ? houseTint(spec) : 1;
    data.weather = spec !== null;
    for (const p of built.parts) if (p.drawn) (p.detail ? details : data).box(p.b, p.colour);
    for (const w of built.walls) data.wall(w);
    for (const r of built.ramps) data.ramp(r);
    for (const q of built.polys) (q.detail ? details : data).polygon(q.points, q.outward, q.colour);
  }
  const town = new THREE.Mesh(toGeometry(data), look.materials);
  town.castShadow = true;
  town.receiveShadow = true;
  scene.add(town);
  const small = new THREE.Mesh(toGeometry(details), look.materials);
  small.receiveShadow = true;
  scene.add(small);

  // the trees: detailed near the camera (fewer on phones), simple further away
  const treeView = new TreeView(trees, look.trees, opts.landDetail < 1 ? TREE_DETAIL.low : TREE_DETAIL.high);
  scene.add(treeView.group);

  // solid: the buildings and the tree trunks; soft: the trees' leaves
  const parts = pieces.flatMap(({ built, place }) => built.parts.map((p) => ({ ...p, b: placeBox(p.b, place) })));
  const solids = parts.filter((p) => p.solid).map((p) => p.b);
  // the most anything stands above the land under it (the bell tower; trees are lower)
  let tallest = 0;
  for (const { b } of parts) {
    // a turned box is in its building's coordinates: measure from the building's own spot
    const x = b.turn ? b.turn.x : (b.min.x + b.max.x) / 2;
    const z = b.turn ? b.turn.z : (b.min.z + b.max.z) / 2;
    tallest = Math.max(tallest, b.max.y - land.height(x, z));
  }
  for (const t of trees) {
    const b = trunkOf(t);
    if (b) solids.push(b);
  }
  const world = new CollisionWorld(solids, 0, 8, land);
  world.foliage = new Foliage(trees.map(canopyOf));
  return {
    scene,
    world,
    spawn: layout.spawn,
    zones,
    terrain,
    ground: (x, z) => land.height(x, z),
    clearance: (p) => p.y - land.height(p.x, p.z) - tallest - CLEARANCE_MARGIN,
    update: (camera) => {
      terrain.update(camera);
      treeView.update(camera);
    },
  };
}

/** A Three.js geometry from mesh data, one group (draw call) per surface. */
function toGeometry(data: MeshData): THREE.BufferGeometry {
  const g = data.grouped();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(g.colours, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
  for (const group of g.groups) geometry.addGroup(group.start, group.count, group.surface);
  geometry.computeBoundingSphere();
  return geometry;
}
