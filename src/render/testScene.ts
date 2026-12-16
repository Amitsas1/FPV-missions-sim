import * as THREE from 'three/webgpu';

/**
 * Step 1 placeholder scene: a lit ground and a few hundred box "buildings",
 * roughly as heavy as the grey-box town will be. It exists only so the
 * WebGPU and WebGL 2 backends can be compared on real devices.
 */
export function createTestScene(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; update(t: number): void } {
  const scene = new THREE.Scene();
  const sky = new THREE.Color(0x9ec7e8);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 60, 260);

  scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x8a7a66, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(60, 90, 30);
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.MeshStandardNodeMaterial({ color: 0xa99f8f, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // One instanced mesh = one draw call for every building.
  const count = 320;
  const boxes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }),
    count,
  );
  const m = new THREE.Matrix4();
  const colour = new THREE.Color();
  const palette = [0xe9dcc3, 0xd9b99a, 0xf1e7d6, 0xc98f6b, 0xdcc9a8];
  let seed = 7;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  let i = 0;
  for (let gx = -8; gx < 8 && i < count; gx++) {
    for (let gz = -10; gz < 10 && i < count; gz++) {
      // leave an open square in the middle
      if (Math.abs(gx + 0.5) < 2 && Math.abs(gz + 0.5) < 2) continue;
      const w = 8 + rand() * 4;
      const d = 8 + rand() * 4;
      const h = 6 + Math.floor(rand() * 3) * 3;
      m.makeScale(w, h, d).setPosition(gx * 16 + 8, h / 2, gz * 16 + 8);
      boxes.setMatrixAt(i, m);
      boxes.setColorAt(i, colour.setHex(palette[Math.floor(rand() * palette.length)]));
      i++;
    }
  }
  boxes.count = i;
  scene.add(boxes);

  const tower = new THREE.Mesh(
    new THREE.BoxGeometry(5, 26, 5),
    new THREE.MeshStandardNodeMaterial({ color: 0xcdb48f, roughness: 0.9 }),
  );
  tower.position.set(0, 13, 0);
  scene.add(tower);

  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 600);

  const update = (t: number): void => {
    const a = t * 0.15;
    camera.position.set(Math.cos(a) * 70, 22 + Math.sin(t * 0.4) * 8, Math.sin(a) * 70);
    camera.lookAt(0, 8, 0);
  };
  update(0);

  return { scene, camera, update };
}
