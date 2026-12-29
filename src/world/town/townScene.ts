import * as THREE from 'three/webgpu';
import { FURNITURE_RANGE, type FurniturePiece, FurnitureView } from '../../render/furniture';
import { roadGeometry } from '../../render/landscape';
import { AGED, joineryOf, surfaceIndex, surfaceOf } from '../../render/surfaces';
import { TerrainView } from '../../render/terrainView';
import { TREE_DETAIL, TreeView } from '../../render/trees';
import { shrubs } from '../../render/shrubs';
import { GrassView } from '../../render/grass';
import { DeliveryView } from '../../render/deliveryView';
import { Fleet } from '../../render/fleet';
import { RoomsView } from '../../render/roomsView';
import { courtyards } from '../../render/courtyards';
import { vehicleMaterials } from '../../render/models';
import { Scooters } from '../../render/trafficView';
import { Produce, streetProps } from '../../render/marketFront';
import { frontages } from '../../render/village';
import type { TownLook } from '../../render/townLook';
import type { Level } from '../level';
import { cellarWays, faceShade, interiorZones, isInside } from '../zones';
import type { Built } from './built';
import { CLUTTER_COLOURS } from './clutter';
import { Deliveries, type DeliveryEntryData, type DeliveryRouteData, deliveryGround } from './deliveries';
import DELIVERY_ROUTES from './deliveries.json';
import DELIVERY_ENTRIES from './deliveryEntries.json';
import { houseTint } from './houses';
import { MeshData } from './meshData';
import { placePoint } from './place';
import { townWorld } from './townWorld';
import { Traffic, villageRoute } from './traffic';

/**
 * The town: one geometry, drawn with one material per surface (plaster,
 * stone, roof tiles, ...), so about ten draw calls. Collision boxes cover
 * exactly what is drawn. The materials and light come from `look`.
 */
/** Kept off the clearance for slopes and for what stands beside the spot below, metres. */
const CLEARANCE_MARGIN = 10;

export function createTown(look: TownLook, opts: { landDetail: number } = { landDetail: 1 }): Level & { terrain: TerrainView; traffic: Traffic; deliveries: Deliveries; roomsReady: Promise<unknown> } {
  const { layout, land, trees, pieces, courts, world, tallest } = townWorld();
  const zones = interiorZones(layout);
  const scene = look.scene;

  // the hillside, its roads, and the mountain far behind
  const terrain = new TerrainView(land, look.land, opts.landDetail);
  // (drawn after the houses, and the trees after both: what is hidden behind them then costs nothing)
  terrain.group.renderOrder = 1;
  scene.add(terrain.group);
  const roads = new THREE.Mesh(roadGeometry(land.roads), look.road);
  roads.receiveShadow = true;
  scene.add(roads);

  // the whole town as one geometry: plain boxes, plus walls drawn as surfaces with real holes;
  // small decorations (windows, shutters, railings, tanks, panels) in a second, mostly plain one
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
      return { surface: surfaceIndex(s.name), tile: s.tile, fit: joineryOf(hex) };
    },
    shade,
  );
  const plain = surfaceIndex('plain');
  // (of the surfaces only cloth, and the shine of solar panels, are worth a draw call of their own there)
  const details = new MeshData(
    rgb,
    (hex) => {
      const s = surfaceOf(hex);
      return s.name === 'canvas' || s.name === 'carpaint' ? { surface: surfaceIndex(s.name), tile: s.tile } : { surface: plain, tile: [1, 1] };
    },
    shade,
  );
  // plain boxes standing in for the furniture until its 3D models have loaded
  const lit: { piece: FurniturePiece; built: Built; stand: number }[] = [];
  const standIns = new MeshData(rgb, () => ({ surface: plain, tile: [1, 1] }), shade);
  const furniture: FurniturePiece[] = opts.landDetail >= 1 ? streetProps(layout.buildings, land) : [];
  if (opts.landDetail >= 1) scene.add(courtyards(courts, land, furniture, look.materials[surfaceIndex('concrete')]));
  // each building in its own coordinates, turned and raised onto its plot as it is added;
  // then the clutter (cars, poles, bins, junk), each piece standing on its own spot
  // wires and washing lines: drawn as thin lines (soft like leaves: see townWorld)
  const wireLines: number[] = [];
  for (const { built, place, spec } of pieces) {
    data.place = details.place = standIns.place = place;
    // no two houses quite the same colour, and every wall a little dirtier near the ground
    data.tint = details.tint = spec && spec.kind === 'block' ? houseTint(spec) : 1;
    data.weather = spec !== null;
    data.aged = spec?.kind === 'block' || built.rooms ? AGED : 0;
    for (const p of built.parts) if (p.drawn) (p.furniture ? standIns : p.detail ? details : data).box(p.b, p.colour, p.covered);
    for (const m of built.models) {
      // the model fills its box: across it is its width, along its yaw its depth
      const turned = Math.abs(Math.sin(m.yaw)) > 0.5;
      const sx = m.box.max.x - m.box.min.x;
      const sz = m.box.max.z - m.box.min.z;
      const [x, y, z] = placePoint(place, (m.box.min.x + m.box.max.x) / 2, m.box.min.y, (m.box.min.z + m.box.max.z) / 2);
      const piece: FurniturePiece = { kind: m.kind, x, y, z, yaw: m.yaw + (place?.yaw ?? 0), size: [turned ? sz : sx, m.box.max.y - m.box.min.y, turned ? sx : sz], indoor: isInside(zones, { x, y: y + 0.3, z }), on: m.stand !== undefined };
      furniture.push(piece);
      if (m.stand !== undefined) lit.push({ piece, built, stand: m.stand / 2 });
    }
    for (const w of built.walls) data.wall(w);
    for (const r of built.ramps) data.ramp(r);
    for (const q of built.polys) (q.detail && !joineryOf(q.colour) ? details : data).polygon(q.points, q.outward, q.colour, q.curve);
    for (const w of built.wires) {
      const pts = w.points.map((p) => placePoint(place, p[0], p[1], p[2]));
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i], pts[i + 1]];
        if (!w.hidden) wireLines.push(...a, ...b);
      }
    }
  }
  const town = new THREE.Mesh(toGeometry(data), look.materials);
  town.castShadow = true;
  town.receiveShadow = true;
  scene.add(town, frontages(layout.buildings, opts.landDetail >= 1));
  const small = new THREE.Mesh(toGeometry(details), look.materials);
  small.receiveShadow = true;
  small.castShadow = opts.landDetail >= 1; // (too many tiny triangles to draw twice on a phone)
  scene.add(small);

  // the insides of the houses you can fly into
  const rooms = new RoomsView(pieces, opts.landDetail < 1);
  scene.add(rooms.group);

  // the furniture: 3D models, with plain boxes in their place until they have loaded
  const boxes = new THREE.Mesh(toGeometry(standIns), look.materials);
  boxes.receiveShadow = true;
  scene.add(boxes);
  const furnitureView = new FurnitureView(furniture, opts.landDetail < 1 ? FURNITURE_RANGE.low : FURNITURE_RANGE.high);
  void rooms.lit.then((light) => {
    for (const { piece, built, stand } of lit) piece.lit = light.get(built)?.[stand];
    furnitureView.refresh();
  });
  const produce = new Produce(opts.landDetail < 1 ? 12 : 27);
  scene.add(produce.mesh);
  const wireGeometry = new THREE.BufferGeometry();
  wireGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wireLines, 3));
  const wires = new THREE.LineSegments(wireGeometry, new THREE.LineBasicNodeMaterial({ color: CLUTTER_COLOURS.wire, transparent: true, opacity: 0.52 }));
  scene.add(wires);
  scene.add(furnitureView.group);
  void furnitureView.ready.then((ok) => {
    if (ok) {
      scene.remove(boxes);
      boxes.geometry.dispose();
    }
  });

  // the trees: detailed near the camera (fewer on phones), simple further away
  const treeView = new TreeView([...trees, ...shrubs(land, layout, opts.landDetail < 1 ? 1200 : 4000)], opts.landDetail < 1 ? TREE_DETAIL.low : TREE_DETAIL.high, opts.landDetail < 1);
  treeView.group.renderOrder = 2;
  scene.add(treeView.group);
  // the whole village's shadows, seen from far off
  look.village.cast(town, rooms.shades);
  scene.add(look.village.trees(trees));
  // blades of grass round the camera (not on phones)
  const grass = opts.landDetail >= 1 ? new GrassView(land, layout, (xz) => look.landColour(xz)) : null;
  if (grass) {
    grass.mesh.renderOrder = 2;
    scene.add(grass.mesh);
  }

  // solid: the buildings and the tree trunks; soft: the trees' leaves and the wires (townWorld)

  // the traffic: solid boxes that move, drawn as one mesh moved every frame
  const traffic = new Traffic(villageRoute());
  // and the delivery drones: slow, heavy, solid, on their loops through the streets
  const deliveries = new Deliveries(DELIVERY_ROUTES as DeliveryRouteData[], DELIVERY_ENTRIES as DeliveryEntryData[]);
  deliveries.setGround(deliveryGround(world, traffic.route, layout.spawn));
  world.movers = [...traffic.movers, ...deliveries.movers];
  const low = opts.landDetail < 1;
  vehicleMaterials(low);
  const deliveryView = new DeliveryView(deliveries, low);
  scene.add(deliveryView.group);
  const fleet = new Fleet(pieces, traffic, land, low);
  const scooters = new Scooters(traffic, land, low);
  scene.add(fleet.group, scooters.group);
  return {
    scene,
    world,
    spawn: layout.spawn,
    zones,
    cellarWays: cellarWays(layout),
    terrain,
    traffic,
    deliveries,
    roomsReady: rooms.ready,
    ground: (x, z) => land.height(x, z),
    clearance: (p) => p.y - land.height(p.x, p.z) - tallest - CLEARANCE_MARGIN,
    update: (camera) => {
      terrain.update(camera);
      treeView.update(camera);
      grass?.update(camera, land.height(camera.x, camera.z));
      furnitureView.update(camera);
      rooms.update(camera);
      produce.update(camera);
      fleet.update(camera);
      scooters.update(camera);
      deliveryView.update(camera);
    },
    step: (dt) => {
      traffic.step(dt);
      deliveries.step(dt);
    },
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
