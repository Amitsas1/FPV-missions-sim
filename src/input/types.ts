import type { Sticks } from '../flight/controller';

/**
 * What any input device (keyboard, gamepad, radio, touch) hands to the game
 * each frame. Bots will produce exactly the same thing.
 */
export interface StickInput extends Sticks {
  /** Arm switch position. */
  arm: boolean;
}

/** One-shot buttons (pressed this frame). */
export type InputAction = 'reset' | 'mode' | 'camera' | 'help' | 'settings';
