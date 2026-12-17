import { describe, expect, it } from 'vitest';
import { cloneConfig, hoverThrottle } from '../flight/config';
import { CollisionWorld } from '../world/collision';
import { Drone } from './drone';

const world = new CollisionWorld([]);

/** Arm on the ground, then fly with fixed sticks for `seconds`. */
function flyFor(d: Drone, throttle: number, seconds: number): void {
  const dt = 1 / 500;
  for (let i = 0; i < seconds / dt; i++) d.step(dt, { throttle, roll: 0, pitch: 0, yaw: 0 }, true, world);
}

describe('drone and its battery', () => {
  const cfg = cloneConfig();
  cfg.crashSpeeds.normal = Infinity; // only the battery can end these flights

  it('needs more throttle to climb on a tired pack', () => {
    const climb = (d: Drone): number => {
      d.step(1 / 500, { throttle: 0, roll: 0, pitch: 0, yaw: 0 }, true, world);
      flyFor(d, hoverThrottle(cfg) + 0.06, 3);
      return d.state.p.y;
    };
    const fresh = new Drone(cfg);
    fresh.reset({ x: 0, y: 0, z: 0 }, 0);
    const tired = new Drone(cfg);
    tired.reset({ x: 0, y: 0, z: 0 }, 0);
    (tired.battery as unknown as { spent: number }).spent = 1150;
    expect(climb(tired)).toBeLessThan(climb(fresh) - 1);
  });

  it('loses power when the pack dies, falls and crashes, and a continue puts in a fresh pack', () => {
    const d = new Drone(cfg);
    d.reset({ x: 0, y: 0, z: 0 }, 0);
    d.step(1 / 500, { throttle: 0, roll: 0, pitch: 0, yaw: 0 }, true, world);
    flyFor(d, hoverThrottle(cfg) + 0.1, 2); // climb
    expect(d.state.p.y).toBeGreaterThan(2);
    (d.battery as unknown as { spent: number }).spent = 1299.9;
    flyFor(d, hoverThrottle(cfg), 0.1);
    expect(d.battery.dead).toBe(true);
    expect(d.powerLost).toBe(true);
    expect(d.armed).toBe(false);
    expect(d.crashed).toBe(false);
    flyFor(d, 0.5, 5); // sticks do nothing now: it falls
    expect(d.crashed).toBe(true);
    d.continueHere(world, { x: 0, y: 0, z: 0 }, 0);
    expect(d.battery.dead).toBe(false);
    expect(d.powerLost).toBe(false);
  });
});
