import type { Sticks } from '../flight/controller';

/**
 * What any input device (keyboard, gamepad, radio, touch) hands to the game
 * each frame. Bots will produce exactly the same thing.
 */
export interface StickInput extends Sticks {
  /** Arm switch position. */
  arm: boolean;
}

/**
 * One-shot buttons (pressed this frame).
 * 'continue' puts the quad back just before where it crashed; 'reset' goes back to the start.
 */
/** Seconds to hold the gamepad's B (or the touch RESET button) to go back to the start. */
export const HOLD_FOR_START = 0.8;

/** 'hint': in a balloon hunt, show the way to the nearest balloon (costs time). */
export type InputAction = 'continue' | 'reset' | 'mode' | 'camera' | 'help' | 'settings' | 'hint';
