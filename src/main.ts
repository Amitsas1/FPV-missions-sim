import * as THREE from 'three/webgpu';
import { DebugOverlay } from './core/debugOverlay';
import { FixedStep } from './core/fixedStep';
import { cloneConfig } from './flight/config';
import { Drone } from './game/drone';
import { KeyboardInput } from './input/keyboard';
import { CameraRig } from './render/cameraRig';
import { DroneMesh } from './render/droneMesh';
import { createRenderer } from './render/renderer';
import { Osd } from './ui/osd';
import { createTestArea } from './world/testArea';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLDivElement;

function showFatal(message: string): void {
  const el = document.createElement('div');
  el.className = 'fatal';
  el.textContent = message;
  ui.appendChild(el);
}

async function start(): Promise<void> {
  // ?webgl=1 forces the WebGL 2 backend so both paths can be tested.
  const ctx = await createRenderer(canvas, { forceWebGL: params.get('webgl') === '1' });

  const config = cloneConfig();
  const level = createTestArea();
  const drone = new Drone(config);
  drone.mode = 'angle'; // keyboard flying is far easier self-levelling; M switches to Acro
  const respawn = (): void => drone.reset(level.spawn, level.spawn.yaw);
  respawn();

  const mesh = new DroneMesh();
  level.scene.add(mesh.group);
  const rig = new CameraRig();
  const keyboard = new KeyboardInput();
  const osd = new Osd(ui);
  const physics = new FixedStep(config.physicsHz);

  // The overlay is on by default while the project is young; ?debug=0 hides it.
  const overlay = params.get('debug') === '0' ? null : new DebugOverlay(ui, ctx.backend, ctx.renderer);
  if (params.has('debug')) Object.assign(window, { fpv: { config, drone, rig } });

  const onResize = (): void => {
    ctx.resize();
    rig.setAspect(window.innerWidth / window.innerHeight);
  };
  window.addEventListener('resize', onResize);
  onResize();

  const drawPos = new THREE.Vector3();
  const drawRot = new THREE.Quaternion();
  const prevRot = new THREE.Quaternion();
  let physicsMs = 0;
  let last = performance.now();

  ctx.renderer.setAnimationLoop((now: number) => {
    const frameMs = now - last;
    last = now;
    const dt = Math.min(frameMs / 1000, 0.1);

    for (const action of keyboard.takeActions()) {
      if (action === 'reset') {
        keyboard.resetSticks();
        respawn();
        physics.reset();
      } else if (action === 'mode') drone.mode = drone.mode === 'acro' ? 'angle' : 'acro';
      else if (action === 'camera') rig.toggle();
      else if (action === 'help') osd.toggleHelp();
    }
    const input = keyboard.update(dt);

    const t0 = performance.now();
    const alpha = physics.advance(dt, (step) => drone.step(step, input, input.arm, level.world));
    physicsMs = physicsMs * 0.95 + (performance.now() - t0) * 0.05;

    // draw between the last two physics states so motion is smooth at any frame rate
    const s = drone.state;
    const pp = drone.prevP;
    drawPos.set(pp.x + (s.p.x - pp.x) * alpha, pp.y + (s.p.y - pp.y) * alpha, pp.z + (s.p.z - pp.z) * alpha);
    const pq = drone.prevQ;
    prevRot.set(pq.x, pq.y, pq.z, pq.w);
    drawRot.set(s.q.x, s.q.y, s.q.z, s.q.w);
    drawRot.slerpQuaternions(prevRot, drawRot, alpha);

    mesh.group.position.copy(drawPos);
    mesh.group.quaternion.copy(drawRot);
    mesh.group.visible = rig.view !== 'fpv';
    mesh.setMotorSpeeds(s.motor);
    rig.update(drawPos, drawRot, dt);

    ctx.renderer.render(level.scene, rig.camera);
    osd.update(drone, input, rig.view);
    if (overlay) {
      overlay.extra = `physics ${physicsMs.toFixed(2)} ms (${physics.lastSteps} steps)`;
      overlay.frame(frameMs);
    }
  });
}

start().catch((err: unknown) => {
  console.error(err);
  showFatal('Sorry, the 3D view could not start in this browser. Try the latest Chrome or Edge.');
});
