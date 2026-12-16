import { GamepadInput } from './gamepad';
import { KeyboardInput } from './keyboard';
import type { InputAction, StickInput } from './types';

export type InputSource = 'keyboard' | 'gamepad';

/**
 * Picks which device flies the quad: whichever was touched last. Each device
 * keeps its own arm switch, so changing device always disarms (safe).
 */
export class InputManager {
  readonly keyboard = new KeyboardInput();
  readonly gamepad = new GamepadInput();
  source: InputSource = 'keyboard';

  update(dt: number): StickInput {
    const keys = this.keyboard.update(dt);
    const pad = this.gamepad.update(dt);

    if (this.gamepad.active) this.source = 'gamepad';
    if (this.keyboard.used) this.source = 'keyboard';
    this.keyboard.used = false; // "a flying key was pressed since last frame"
    if (!pad) this.source = 'keyboard';

    return this.source === 'gamepad' && pad ? pad : keys;
  }

  takeActions(): InputAction[] {
    return [...this.keyboard.takeActions(), ...this.gamepad.takeActions()];
  }

  /** After a reset: throttle down and arm switch off on every device. */
  resetSticks(): void {
    this.keyboard.resetSticks();
    this.gamepad.resetSticks();
  }
}
