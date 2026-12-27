import { describe, expect, it } from 'vitest';
import { cloneConfig } from '../../flight/config';
import type { Vec3 } from '../../flight/math';
import { Drone, levelSpot } from '../../game/drone';
import { townWorld } from './townWorld';

const { world } = townWorld();
const cfg = cloneConfig();
const idle = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
const R = cfg.quad.radius;

describe('continuing after a crash in the village', () => {
  it('a reset keeps the height it is given (the lower village is below 0)', () => {
    const d = new Drone(cfg);
    d.reset({ x: 0, y: -8, z: 90 }, 0);
    expect(d.state.p.y).toBe(-8);
  });

  it('puts the quad down on level ground, beside the crash spot when that is on a slope', () => {
    // find a steep bit of hillside, where the quad would really stand askew (a wall's top is level)
    const askew = (x: number, z: number, y: number): boolean => Math.abs(world.floorBelow({ x: x + 0.3, y, z }, R) - world.floorBelow({ x: x - 0.3, y, z }, R)) > 0.2;
    let slope: { x: number; z: number } | null = null;
    for (let x = -120; x < 120 && !slope; x += 3) {
      for (let z = -120; z < 120 && !slope; z += 3) {
        const g = world.groundAt(x, z);
        if (Math.abs(world.groundAt(x + 0.5, z) - g) > 0.2 && world.sphereContacts({ x, y: g + 2, z }, 1.5, [], false) === 0 && askew(x, z, g + 2)) slope = { x, z };
      }
    }
    expect(slope).not.toBeNull();
    const p = { x: slope!.x, y: world.groundAt(slope!.x, slope!.z) + 2, z: slope!.z };
    const at = levelSpot(world, p, R) as Vec3;
    expect(Math.hypot(at.x - p.x, at.z - p.z)).toBeGreaterThan(0);
    expect(Math.hypot(at.x - p.x, at.z - p.z)).toBeLessThanOrEqual(5);
    // it stays where it was put
    const d = new Drone(cfg);
    d.reset(at, 0);
    for (let i = 0; i < 1000; i++) d.step(0.002, idle, false, world);
    expect(Math.abs(d.state.p.y - at.y)).toBeLessThan(0.03);
    expect(Math.hypot(d.state.p.x - at.x, d.state.p.z - at.z)).toBeLessThan(0.05);
  });

  it('after crashes all over the village, continuing never drops or slides the quad', () => {
    let seed = 9;
    const rand = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    let crashes = 0;
    for (let n = 0; n < 250; n++) {
      const x = (rand() - 0.5) * 200;
      const z = (rand() - 0.5) * 200;
      const p = { x, y: world.groundAt(x, z) + 1 + rand() * 14, z };
      if (world.sphereContacts(p, 0.8, [], false) > 0) continue;
      const yaw = rand() * Math.PI * 2;
      const d = new Drone(cfg);
      d.mode = 'acro';
      d.reset(p, yaw);
      d.step(0.002, idle, false, world);
      d.step(0.002, idle, true, world);
      // fly level at 12 m/s until it hits something
      for (let i = 0; i < 2500 && !d.crashed; i++) {
        d.state.v.x = -Math.sin(yaw) * 12;
        d.state.v.y = 0;
        d.state.v.z = -Math.cos(yaw) * 12;
        d.step(0.002, idle, true, world);
      }
      if (!d.crashed) continue;
      crashes++;
      for (let i = 0; i < 500; i++) d.step(0.002, idle, false, world);
      d.continueHere(world, { x: 0, y: 0.11, z: 14 }, 0);
      const at = { ...d.state.p };
      // on something: the ground or a floor or roof below the crash
      expect(at.y).toBeGreaterThanOrEqual(world.groundAt(at.x, at.z) + R - 0.02);
      expect(world.sphereContacts({ x: at.x, y: at.y - 0.02, z: at.z }, R, [], false)).toBeGreaterThan(0);
      for (let i = 0; i < 1000; i++) d.step(0.002, idle, false, world);
      expect(at.y - d.state.p.y).toBeLessThan(0.05);
      expect(Math.hypot(d.state.p.x - at.x, d.state.p.z - at.z)).toBeLessThan(0.1);
    }
    expect(crashes).toBeGreaterThan(80);
  }, 120_000);
});
