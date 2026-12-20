import type { InputAction, StickInput } from './types';

/**
 * Keyboard flying, for debugging and for trying the game without a controller.
 *   W / S        throttle up / down (stays where you leave it)
 *   A / D        yaw left / right
 *   arrow keys   pitch and roll (spring back to centre)
 *   Enter/Space  arm / disarm
 *   R continue from the crash spot · Shift+R back to the start · M Acro/Angle · C camera · H help · Esc/P settings
 */
export class KeyboardInput {
  readonly sticks: StickInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false };
  /** Set when a flying key is pressed; the input manager clears it every frame. */
  used = false;

  private readonly down = new Set<string>();
  private readonly actions: InputAction[] = [];

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => this.onKey(e, true));
    target.addEventListener('keyup', (e) => this.onKey(e, false));
    // releasing keys while the tab is in the background must not leave them stuck
    target.addEventListener('blur', () => this.down.clear());
  }

  private onKey(e: KeyboardEvent, isDown: boolean): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const k = e.code;
    const flying = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'];
    if (flying.includes(k)) {
      e.preventDefault();
      this.used = true;
    }
    if (isDown) {
      if (e.repeat) return;
      this.down.add(k);
      if (k === 'Enter' || k === 'Space') this.sticks.arm = !this.sticks.arm;
      if (k === 'KeyR') this.actions.push(e.shiftKey ? 'reset' : 'continue');
      if (k === 'KeyM') this.actions.push('mode');
      if (k === 'KeyC') this.actions.push('camera');
      if (k === 'KeyH') this.actions.push('help');
      if (k === 'KeyG') this.actions.push('hint');
      if (k === 'Escape' || k === 'KeyP') this.actions.push('settings');
    } else {
      this.down.delete(k);
    }
  }

  /** Buttons pressed since the last call. */
  takeActions(): InputAction[] {
    return this.actions.splice(0);
  }

  /** Called after a reset: throttle down, switch off. */
  resetSticks(): void {
    this.sticks.throttle = 0;
    this.sticks.arm = false;
  }

  update(dt: number): StickInput {
    const s = this.sticks;
    const key = (c: string): number => (this.down.has(c) ? 1 : 0);
    s.throttle = Math.min(1, Math.max(0, s.throttle + (key('KeyW') - key('KeyS')) * 0.4 * dt));
    s.yaw = approach(s.yaw, key('KeyD') - key('KeyA'), dt * 2.5);
    s.roll = approach(s.roll, key('ArrowRight') - key('ArrowLeft'), dt * 2.5);
    s.pitch = approach(s.pitch, key('ArrowUp') - key('ArrowDown'), dt * 2.5);
    return s;
  }
}

/** Move `value` towards `target` by at most `step` (keys feel like a stick, not a switch). */
function approach(value: number, target: number, step: number): number {
  if (value < target) return Math.min(target, value + step);
  return Math.max(target, value - step);
}
