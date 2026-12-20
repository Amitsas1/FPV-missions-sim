import { describe, expect, it } from 'vitest';
import { RATE_PRESETS, cloneConfig } from '../../flight/config';
import type { Vec3 } from '../../flight/math';
import type { StickInput } from '../../input/types';
import { CollisionWorld } from '../../world/collision';
import { Drone } from '../drone';
import { Autopilot, botProfile, headingOf, wrapAngle } from './autopilot';

function setup(tilt = 35) {
  const cfg = cloneConfig();
  const drone = new Drone(cfg);
  drone.mode = 'angle';
  drone.controller.profile = botProfile(RATE_PRESETS.soft, tilt);
  drone.reset({ x: 0, y: 0, z: 0 }, 0);
  const world = new CollisionWorld([], 0);
  const sticks: StickInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, arm: false };
  const dt = 1 / cfg.physicsHz;
  drone.step(dt, sticks, false, world);
  drone.step(dt, sticks, true, world);
  expect(drone.armed).toBe(true);
  const ap = new Autopilot(cfg);
  const run = (seconds: number, want: (t: number) => { v: Vec3; yaw: number }) => {
    for (let t = 0; t < seconds; t += dt) {
      const w = want(t);
      ap.fly(drone.state, w.v, w.yaw, tilt, dt, sticks);
      drone.step(dt, sticks, true, world);
      expect(drone.crashed).toBe(false);
    }
  };
  return { drone, run };
}

describe('bot autopilot', () => {
  it('climbs and then holds a hover', () => {
    const { drone, run } = setup();
    run(1.5, () => ({ v: { x: 0, y: 2, z: 0 }, yaw: 0 }));
    expect(drone.state.p.y).toBeGreaterThan(1.5);
    run(2, () => ({ v: { x: 0, y: 0, z: 0 }, yaw: 0 }));
    const y = drone.state.p.y;
    run(2, () => ({ v: { x: 0, y: 0, z: 0 }, yaw: 0 }));
    expect(Math.abs(drone.state.p.y - y)).toBeLessThan(0.15);
    expect(Math.hypot(drone.state.v.x, drone.state.v.y, drone.state.v.z)).toBeLessThan(0.1);
  });

  it('reaches a wanted speed in any direction and keeps its height', () => {
    for (const dir of [{ x: 1, z: 0 }, { x: 0, z: -1 }, { x: -0.6, z: 0.8 }]) {
      const { drone, run } = setup();
      run(1.5, () => ({ v: { x: 0, y: 2, z: 0 }, yaw: 0 }));
      const y0 = drone.state.p.y;
      const v = { x: dir.x * 10, y: 0, z: dir.z * 10 };
      run(4, () => ({ v, yaw: Math.atan2(-v.x, -v.z) }));
      const s = drone.state;
      expect(Math.hypot(s.v.x - v.x, s.v.z - v.z)).toBeLessThan(0.6);
      expect(Math.abs(s.p.y - y0)).toBeLessThan(1.2);
      // and it faces the way it flies
      expect(Math.abs(wrapAngle(headingOf(s) - Math.atan2(-v.x, -v.z)))).toBeLessThan(0.1);
    }
  });

  it('flies fast with a big tilt (Ace) and stops again', () => {
    const { drone, run } = setup(50);
    run(1.5, () => ({ v: { x: 0, y: 2, z: 0 }, yaw: 0 }));
    run(5, () => ({ v: { x: 0, y: 0, z: -16 }, yaw: 0 }));
    expect(-drone.state.v.z).toBeGreaterThan(15);
    run(3, () => ({ v: { x: 0, y: 0, z: 0 }, yaw: 0 }));
    expect(Math.hypot(drone.state.v.x, drone.state.v.z)).toBeLessThan(0.5);
    expect(drone.state.p.y).toBeGreaterThan(1);
  });

  it('turns its nose either way', () => {
    const { drone, run } = setup();
    run(1.5, () => ({ v: { x: 0, y: 1, z: 0 }, yaw: 0 }));
    run(2.5, () => ({ v: { x: 0, y: 0, z: 0 }, yaw: 2 }));
    expect(headingOf(drone.state)).toBeCloseTo(2, 1);
    run(3, () => ({ v: { x: 0, y: 0, z: 0 }, yaw: -2.5 }));
    expect(headingOf(drone.state)).toBeCloseTo(-2.5, 1);
  });
});
