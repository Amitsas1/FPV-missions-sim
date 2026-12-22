import * as THREE from 'three/webgpu';
import type { Level } from '../world/level';
import type { TownLook } from './townLook';
import type { RenderContext } from './renderer';

// Repeatable viewpoints for review. No drone state or control bindings change.
// x, height above terrain, z, then target coordinates in world space.
const views: Record<string, number[]> = {
  overview: [0, 50, 14, 0, 22, -110],
  market: [3, 6, -39, 11, 6, -55],
  homes: [13, 17, -119, -4, 18, -154],
  fields: [-104, 23, -236, -144, 33, -295],
  shops: [5.1, 2.7, -46, 11.7, 5.4, -50.1],
  roofs: [67, 14, -70, 45, 12, -88],
  pickup: [-14.57, 1.92, -6.25, -9.18, 0.91, -4.85],
  yards: [66.47, 5.37, -63.98, 72.93, 13.14, -66.45],
  parked: [0.19, 1.57, -105.92, 4.04, 11.3, -107.87],
};

export async function review(view: string, level: Level & { terrain: { ready(p: THREE.Vector3): Promise<void> } },
  look: TownLook, ctx: RenderContext, ui: HTMLElement): Promise<boolean> {
  if (!Object.hasOwn(views, view)) return false;
  const [x, height, z, tx, ty, tz] = views[view];
  const camera = new THREE.PerspectiveCamera(view === 'pickup' || view === 'parked' ? 49 : 68, 1, 0.15, 1500);
  camera.position.set(x, level.ground(x, z) + height, z);
  camera.lookAt(tx, ty, tz);
  look.follow(camera.position, level.ground(x, z));
  await level.terrain.ready(camera.position);
  ui.style.display = 'none';
  const resize = () => {
    ctx.resize();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);
  const readout = document.createElement('output');
  readout.style.cssText = 'position:fixed;bottom:10px;left:10px;color:white;background:#111b;font:13px monospace;padding:8px';
  readout.hidden = !new URLSearchParams(location.search).has('stats');
  readout.textContent = 'Measuring…   ·   1 Overview   2 Market   3 Homes   4 Fields  5 Shops  6 Roofs  7 Pickup  8 Yards  9 Parked   ·   Enter to fly';
  document.body.append(readout);
  window.addEventListener('keydown', e => {
    if (e.key === 'Enter') location.assign(location.href.split('?')[0]);
    if (e.key.toLowerCase() === 'h') readout.hidden = !readout.hidden;
    const key = Object.keys(views)[Number(e.key) - 1];
    if (key) {
      const url = new URL(location.href);
      url.searchParams.set('view', key);
      location.assign(url);
    }
  });
  let last = 0, frames = 0;
  const samples: number[] = [];
  ctx.renderer.setAnimationLoop(now => {
    level.update(camera.position);
    look.render(camera);
    if (++frames > 12 && samples.length < 60 && now > last) {
      samples.push(now - last);
      const ms = samples.reduce((a, b) => a + b, 0) / samples.length;
      readout.textContent = [view, ctx.backend, ctx.renderer.domElement.width + '×' + ctx.renderer.domElement.height,
        (1000 / ms).toFixed(1) + ' fps', ms.toFixed(1) + ' ms', samples.length + ' frames',
        ctx.renderer.info.render.drawCalls + ' calls', 'H hide · 1 Overview  2 Market  3 Homes  4 Fields  5 Shops  6 Roofs  7 Pickup  8 Yards  9 Parked · Enter fly'].join('  ');
    }
    last = now;
  });
  return true;
}
