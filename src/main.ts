import { createRenderer } from './render/renderer';
import { createTestScene } from './render/testScene';
import { DebugOverlay } from './core/debugOverlay';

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
  const { scene, camera, update } = createTestScene();

  // The overlay is on by default while the project is young; ?debug=0 hides it.
  const overlay = params.get('debug') === '0' ? null : new DebugOverlay(ui, ctx.backend, ctx.renderer);

  const onResize = (): void => {
    ctx.resize();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', onResize);
  onResize();

  let last = performance.now();
  ctx.renderer.setAnimationLoop((now: number) => {
    const frameMs = now - last;
    last = now;
    update(now / 1000);
    ctx.renderer.render(scene, camera);
    overlay?.frame(frameMs);
  });
}

start().catch((err: unknown) => {
  console.error(err);
  showFatal('Sorry, the 3D view could not start in this browser. Try the latest Chrome or Edge.');
});
