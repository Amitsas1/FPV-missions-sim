import type * as THREE from 'three/webgpu';
import type { BackendName } from '../render/renderer';

/**
 * Small on-screen readout: which graphics backend is running and how fast.
 * Numbers are averaged over half a second so they are readable.
 */
export class DebugOverlay {
  private readonly el: HTMLDivElement;
  private frames = 0;
  private sumMs = 0;
  private worstMs = 0;
  private windowStart = performance.now();

  constructor(
    parent: HTMLElement,
    private readonly backend: BackendName,
    private readonly renderer: THREE.WebGPURenderer,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'debug';
    parent.appendChild(this.el);
    this.el.textContent = `${backend} · starting…`;
  }

  /** Call once per rendered frame with the time since the previous frame. */
  /** Extra lines shown under the numbers (e.g. physics cost). */
  extra = '';

  frame(frameMs: number): void {
    this.frames++;
    this.sumMs += frameMs;
    if (frameMs > this.worstMs) this.worstMs = frameMs;

    const now = performance.now();
    const elapsed = now - this.windowStart;
    if (elapsed < 500) return;

    const fps = (this.frames * 1000) / elapsed;
    const avg = this.sumMs / this.frames;
    const info = this.renderer.info.render;
    const size = this.renderer.domElement;
    this.el.innerHTML =
      `<b>${this.backend}</b>\n` +
      `${fps.toFixed(0)} fps\n` +
      `frame ${avg.toFixed(1)} ms (worst ${this.worstMs.toFixed(1)})\n` +
      `draw calls ${info.drawCalls}\n` +
      `triangles ${info.triangles}\n` +
      `${size.width}×${size.height} @ ${this.renderer.getPixelRatio().toFixed(2)}x` +
      (this.extra ? `\n${this.extra}` : '');

    this.frames = 0;
    this.sumMs = 0;
    this.worstMs = 0;
    this.windowStart = now;
  }
}
