import * as THREE from 'three/webgpu';
import { Fn, agxToneMapping, clamp, dot, mix, pow, vec3 } from 'three/tsl';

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
 * How the camera turns light into a picture: AgX (like film, bright colours
 * go pale instead of garish), then stretched so sunlit snow and whitewash
 * are nearly white and deep shade nearly black, with a little more contrast
 * and colour, as an FPV camera adds.
 */
const GRADE = { black: 0.012, white: 0.8, contrast: 1.4, colour: 1.14 };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cameraLook = Fn(([light, exposure]: any[]) => {
  const levels = (agxToneMapping(light, exposure) as any).sub(GRADE.black).div(GRADE.white - GRADE.black).clamp(0, 1);
  const film = pow(levels, vec3(GRADE.contrast)) as any;
  const grey = dot(film, vec3(0.2126, 0.7152, 0.0722)) as any;
  return clamp(mix(vec3(grey), film, GRADE.colour), 0, 1);
});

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

  (renderer.library as unknown as { addToneMapping(f: unknown, id: number): void }).addToneMapping(cameraLook, THREE.CustomToneMapping);
  renderer.toneMapping = THREE.CustomToneMapping;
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
