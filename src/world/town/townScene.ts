import * as THREE from 'three/webgpu';
import { FURNITURE_RANGE, type FurniturePiece, FurnitureView } from '../../render/furniture';
import { farLandGeometry, roadGeometry } from '../../render/landscape';
import { surfaceIndex, surfaceOf } from '../../render/surfaces';
import { TerrainView } from '../../render/terrainView';
import { TREE_DETAIL, TreeView } from '../../render/trees';
import { TrafficView } from '../../render/trafficView';
import type { TownLook } from '../../render/townLook';
import { CollisionWorld, Foliage, type SoftZone } from '../collision';
import type { Level } from '../level';
import { faceShade, interiorZones } from '../zones';
import { townPieces } from './buildingGen';
import { CLUTTER_COLOURS, createClutter } from './clutter';
import { houseTint } from './houses';
import { canopyOf, trunkOf } from './trees';
import { MeshData } from './meshData';
import { createVillage } from './layout';
import { placeBox, placePoint } from './place';
import { Traffic, villageRoute } from './traffic';

/**
 * The town: one geometry, drawn with one material per surface (plaster,
 * stone, roof tiles, ...), so about ten draw calls. Collision boxes cover
 * exactly what is drawn. The materials and light come from `look`.
 */
/** Kept off the clearance for slopes and for what stands beside the spot below, metres. */
const CLEARANCE_MARGIN = 10;

export function createTown(look: TownLook, opts: { landDetail: number } = { landDetail: 1 }): Level & { terrain: TerrainView; traffic: Traffic } {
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
  // plain boxes standing in for the furniture until its 3D models have loaded
  const standIns = new MeshData(rgb, () => ({ surface: plain, tile: [1, 1] }), shade);
  const furniture: FurniturePiece[] = [];
  // each building in its own coordinates, turned and raised onto its plot as it is added;
  // then the clutter (cars, poles, bins, junk), each piece standing on its own spot
  const pieces = [...townPieces(layout), ...createClutter().pieces];
  // wires and washing lines: drawn as thin lines, and soft like leaves
  const wireLines: number[] = [];
  const soft: SoftZone[] = trees.map(canopyOf);
  for (const { built, place, spec } of pieces) {
    data.place = details.place = standIns.place = place;
    // no two houses quite the same colour, and every wall a little dirtier near the ground
    data.tint = details.tint = spec && spec.kind === 'block' ? houseTint(spec) : 1;
    data.weather = spec !== null;
    for (const p of built.parts) if (p.drawn) (p.furniture ? standIns : p.detail ? details : data).box(p.b, p.colour);
    for (const m of built.models) {
      // the model fills its box: across it is its width, along its yaw its depth
      const turned = Math.abs(Math.sin(m.yaw)) > 0.5;
      const sx = m.box.max.x - m.box.min.x;
      const sz = m.box.max.z - m.box.min.z;
      const [x, y, z] = placePoint(place, (m.box.min.x + m.box.max.x) / 2, m.box.min.y, (m.box.min.z + m.box.max.z) / 2);
      furniture.push({ kind: m.kind, x, y, z, yaw: m.yaw + (place?.yaw ?? 0), size: [turned ? sz : sx, m.box.max.y - m.box.min.y, turned ? sx : sz] });
    }
    for (const w of built.walls) data.wall(w);
    for (const r of built.ramps) data.ramp(r);
    for (const q of built.polys) (q.detail ? details : data).polygon(q.points, q.outward, q.colour);
    for (const w of built.wires) {
      const pts = w.points.map((p) => placePoint(place, p[0], p[1], p[2]));
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i], pts[i + 1]];
        if (!w.hidden) wireLines.push(...a, ...b);
        soft.push({ x: a[0], y: a[1], z: a[2], rx: w.radius, ry: w.radius, to: { x: b[0], y: b[1], z: b[2] } });
      }
    }
  }
  const town = new THREE.Mesh(toGeometry(data), look.materials);
  town.castShadow = true;
  town.receiveShadow = true;
  scene.add(town);
  const small = new THREE.Mesh(toGeometry(details), look.materials);
  small.receiveShadow = true;
  scene.add(small);

  // the furniture: 3D models, with plain boxes in their place until they have loaded
  const boxes = new THREE.Mesh(toGeometry(standIns), look.materials);
  boxes.receiveShadow = true;
  scene.add(boxes);
  const furnitureView = new FurnitureView(furniture, opts.landDetail < 1 ? FURNITURE_RANGE.low : FURNITURE_RANGE.high);
  const wireGeometry = new THREE.BufferGeometry();
  wireGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wireLines, 3));
  const wires = new THREE.LineSegments(wireGeometry, new THREE.LineBasicNodeMaterial({ color: CLUTTER_COLOURS.wire }));
  scene.add(wires);
  scene.add(furnitureView.group);
  void furnitureView.ready.then((ok) => {
    if (ok) {
      scene.remove(boxes);
      boxes.geometry.dispose();
    }
  });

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
  world.foliage = new Foliage(soft);

  // the traffic: solid boxes that move, drawn as one mesh moved every frame
  const traffic = new Traffic(villageRoute());
  world.movers = traffic.movers;
  const trafficView = new TrafficView(traffic, look.materials, rgb, (hex) => {
    const s = surfaceOf(hex);
    return { surface: surfaceIndex(s.name), tile: s.tile };
  });
  scene.add(trafficView.mesh);
  return {
    scene,
    world,
    spawn: layout.spawn,
    zones,
    terrain,
    traffic,
    ground: (x, z) => land.height(x, z),
    clearance: (p) => p.y - land.height(p.x, p.z) - tallest - CLEARANCE_MARGIN,
    update: (camera) => {
      terrain.update(camera);
      treeView.update(camera);
      furnitureView.update(camera);
      trafficView.update();
    },
    step: (dt) => traffic.step(dt),
    droneDown: (p) => traffic.setObstacle(p),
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
