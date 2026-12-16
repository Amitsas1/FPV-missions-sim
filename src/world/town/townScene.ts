import * as THREE from 'three/webgpu';
import { CollisionWorld } from '../collision';
import type { Level } from '../level';
import { buildTown } from './buildingGen';
import { MeshData } from './meshData';
import { createTownLayout } from './layout';

/**
 * The grey-box town (step 7): plain coloured surfaces, no textures yet.
 * The whole town is one mesh, so one draw call. Collision boxes cover
 * exactly what is drawn.
 */
export function createTown(): Level {
  const layout = createTownLayout();
  const { parts, walls, ramps } = buildTown(layout);

  const scene = new THREE.Scene();
  const sky = new THREE.Color(0xa9cdea);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 90, 380);

  scene.add(new THREE.HemisphereLight(0xd6eaff, 0xc9c2b4, 1.25));
  const sun = new THREE.DirectionalLight(0xfff0d2, 2.5);
  sun.position.set(70, 100, 40);
  scene.add(sun);

  // dry grass all around the town
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1200, 1200),
    new THREE.MeshStandardNodeMaterial({ color: 0xa8a07a, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  scene.add(ground);

  // the whole town as one mesh: plain boxes, plus walls drawn as surfaces with real holes
  const c = new THREE.Color();
  const data = new MeshData((hex) => {
    c.setHex(hex); // converts to the linear colours the renderer works in
    return [c.r, c.g, c.b];
  });
  for (const p of parts) if (p.drawn) data.box(p.b, p.colour);
  for (const w of walls) data.wall(w);
  for (const r of ramps) data.ramp(r);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(data.colours, 3));
  geometry.computeBoundingSphere();
  scene.add(new THREE.Mesh(geometry, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92 })));

  const solids = parts.filter((p) => p.solid).map((p) => p.b);
  return { scene, world: new CollisionWorld(solids), spawn: layout.spawn };
}
