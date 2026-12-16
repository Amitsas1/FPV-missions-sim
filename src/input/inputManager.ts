import { GamepadInput } from './gamepad';
import { KeyboardInput } from './keyboard';
import { TouchInput } from './touchSticks';
import type { InputAction, StickInput } from './types';

export type InputSource = 'keyboard' | 'gamepad' | 'radio' | 'touch';

/**
 * Picks which device flies the quad: whichever was touched last. Each device
 * keeps its own arm switch, so changing device always disarms (safe).
 */
export class InputManager {
  readonly keyboard = new KeyboardInput();
  readonly gamepad = new GamepadInput();
  readonly touch: TouchInput;
  source: InputSource = 'keyboard';

  constructor(uiRoot: HTMLElement, onFullscreen: () => void) {
    this.touch = new TouchInput(uiRoot, onFullscreen);
  }

  update(dt: number): StickInput {
    const keys = this.keyboard.update(dt);
    const pad = this.gamepad.update(dt);
    const touch = this.touch.update();
    const padSource: InputSource = this.gamepad.status === 'radio' ? 'radio' : 'gamepad';

    if (this.gamepad.active) this.source = padSource;
    if (this.keyboard.used) this.source = 'keyboard';
    if (this.touch.active) this.source = 'touch';
    this.keyboard.used = false; // "a flying key was pressed since last frame"
    if (this.source === 'gamepad' || this.source === 'radio') {
      if (!pad) this.source = 'keyboard';
      else this.source = padSource;
    }

    if (this.source === 'touch') return touch;
    if (this.source === 'keyboard') return keys;
    return pad ?? keys;
  }

  takeActions(): InputAction[] {
    return [...this.keyboard.takeActions(), ...this.gamepad.takeActions(), ...this.touch.takeActions()];
  }

  /** After a reset: throttle down and arm switch off on every device. */
  resetSticks(): void {
    this.keyboard.resetSticks();
    this.gamepad.resetSticks();
    this.touch.resetSticks();
  }
}
