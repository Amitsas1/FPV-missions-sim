import * as THREE from 'three/webgpu';

export type BackendName = 'WebGPU' | 'WebGL 2';

export interface RenderContext {
  renderer: THREE.WebGPURenderer;
  backend: BackendName;
  /** Largest device pixel ratio we will render at (phones are capped lower). */
  maxPixelRatio: number;
  /** Render resolution as a multiple of CSS pixels (set by the quality manager). */
  setPixelRatio(pr: number): void;
  resize(): void;
}

export const isTouchDevice = (): boolean =>
  navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

/**
 * A canvas cannot change its context type once created, so falling back from
 * WebGPU to WebGL 2 means reloading the page with ?webgl=1.
 * Returns false if we are already on WebGL 2 (nothing left to fall back to).
 */
function reloadWithWebGL(): boolean {
  const url = new URL(location.href);
  if (url.searchParams.get('webgl') === '1') return false;
  url.searchParams.set('webgl', '1');
  location.replace(url);
  return true;
}

/**
 * Creates the renderer and waits for it to be ready.
 * WebGPU starts asynchronously, so nothing may render before init() resolves.
 * forceWebGL makes Three.js use its WebGL 2 backend (the ?webgl=1 debug flag).
 */
export async function createRenderer(
  canvas: HTMLCanvasElement,
  opts: { forceWebGL: boolean },
): Promise<RenderContext> {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: opts.forceWebGL,
    powerPreference: 'high-performance',
    // Reversed-Z with a float depth buffer: depth precision stays fine far
    // from the camera, so roofs and paving a few centimetres above other
    // surfaces do not flicker when seen from high up (the near plane is 3 cm).
    reversedDepthBuffer: true,
  });
  // If the graphics device dies later (driver crash, phone under memory
  // pressure), restart on the more forgiving WebGL 2 backend.
  renderer.onDeviceLost = (info) => {
    console.error('Graphics device lost:', info.message);
    reloadWithWebGL();
  };
  try {
    await renderer.init();
  } catch (err) {
    if (!opts.forceWebGL && reloadWithWebGL()) return new Promise<RenderContext>(() => {});
    throw err;
  }

  const backend: BackendName =
    (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true ? 'WebGPU' : 'WebGL 2';

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;

  const maxPixelRatio = isTouchDevice() ? 1.5 : 2;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, maxPixelRatio);

  const resize = (): void => {
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  };
  const setPixelRatio = (pr: number): void => {
    const next = Math.round(Math.min(pr, maxPixelRatio) * 100) / 100;
    if (next === pixelRatio) return;
    pixelRatio = next;
    resize();
  };
  resize();

  return { renderer, backend, maxPixelRatio, setPixelRatio, resize };
}
