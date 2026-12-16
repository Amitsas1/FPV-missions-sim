import * as THREE from 'three/webgpu';
import { type AABB, CollisionWorld, box } from './collision';

export interface Level {
  scene: THREE.Scene;
  world: CollisionWorld;
  spawn: { x: number; y: number; z: number; yaw: number };
}

/**
 * Temporary flying area until the town is built (step 7): an open square
 * with a tower in the middle, surrounded by blocks with streets between.
 * Every block is solid (collision boxes match the drawn boxes exactly).
 */
export function createTestArea(): Level {
  const scene = new THREE.Scene();
  const sky = new THREE.Color(0x9ec7e8);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 80, 320);

  scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x8a7a66, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(60, 90, 30);
  scene.add(sun);

  // ground, with a faint 4 m grid so speed and height are readable
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(700, 700),
    new THREE.MeshStandardNodeMaterial({ color: 0xa99f8f, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const grid = new THREE.GridHelper(400, 100, 0x8a8172, 0x8a8172);
  grid.position.y = 0.01;
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.35;
  scene.add(grid);

  const boxes: AABB[] = [];
  const instances: { b: AABB; colour: number }[] = [];
  const palette = [0xe9dcc3, 0xd9b99a, 0xf1e7d6, 0xc98f6b, 0xdcc9a8];
  let seed = 7;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  for (let gx = -8; gx < 8; gx++) {
    for (let gz = -10; gz < 10; gz++) {
      if (Math.abs(gx + 0.5) < 2 && Math.abs(gz + 0.5) < 2) continue; // open square
      const w = 8 + rand() * 4;
      const d = 8 + rand() * 4;
      const h = 6 + Math.floor(rand() * 3) * 3;
      const cx = gx * 16 + 8;
      const cz = gz * 16 + 8;
      const b = box(cx - w / 2, 0, cz - d / 2, cx + w / 2, h, cz + d / 2);
      boxes.push(b);
      instances.push({ b, colour: palette[Math.floor(rand() * palette.length)] });
    }
  }
  // the tower in the middle of the square, with a gap through it to fly through
  const towerColour = 0xcdb48f;
  for (const b of [
    box(-2.5, 0, -2.5, 2.5, 4, 2.5), // base
    box(-2.5, 6, -2.5, 2.5, 26, 2.5), // above the gap
    box(-2.5, 4, -2.5, -1, 6, 2.5), // gap sides
    box(1, 4, -2.5, 2.5, 6, 2.5),
  ]) {
    boxes.push(b);
    instances.push({ b, colour: towerColour });
  }

  // one instanced mesh = one draw call for every block
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }),
    instances.length,
  );
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  instances.forEach(({ b, colour }, i) => {
    m.makeScale(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z).setPosition(
      (b.min.x + b.max.x) / 2,
      (b.min.y + b.max.y) / 2,
      (b.min.z + b.max.z) / 2,
    );
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(colour));
  });
  scene.add(mesh);

  return { scene, world: new CollisionWorld(boxes), spawn: { x: 0, y: 0, z: 22, yaw: 0 } };
}
