import { describe, expect, it } from 'vitest';
import { cloneConfig } from '../flight/config';
import { quatFromAxisAngle } from '../flight/math';
import { Drone } from '../game/drone';
import { CollisionWorld, box, sphereVsBox, type Contact } from './collision';

const contact = (): Contact => ({ nx: 0, ny: 0, nz: 0, depth: 0 });

describe('sphere vs box', () => {
  const b = box(0, 0, 0, 2, 2, 2);
  it('misses when apart', () => {
    expect(sphereVsBox({ x: 3, y: 1, z: 1 }, 0.5, b, contact())).toBe(false);
  });
  it('touches a face with the face normal', () => {
    const c = contact();
    expect(sphereVsBox({ x: 2.3, y: 1, z: 1 }, 0.5, b, c)).toBe(true);
    expect(c.nx).toBeCloseTo(1);
    expect(c.depth).toBeCloseTo(0.2);
  });
  it('pushes out of the nearest face when the centre is inside', () => {
    const c = contact();
    expect(sphereVsBox({ x: 1, y: 1.9, z: 1 }, 0.1, b, c)).toBe(true);
    expect(c.ny).toBe(1);
    expect(c.depth).toBeCloseTo(0.2);
  });
});

describe('collision world', () => {
  const world = new CollisionWorld([box(10, 0, -5, 20, 10, 5), box(-30, 0, -30, -20, 6, -20)]);
  const out: Contact[] = [];
  it('finds the ground', () => {
    expect(world.sphereContacts({ x: 0, y: 0.05, z: 0 }, 0.1, out)).toBe(1);
    expect(out[0].ny).toBe(1);
  });
  it('finds a wall and nothing far away', () => {
    expect(world.sphereContacts({ x: 9.95, y: 5, z: 0 }, 0.1, out)).toBe(1);
    expect(out[0].nx).toBe(-1);
    expect(world.sphereContacts({ x: 0, y: 5, z: 0 }, 0.1, out)).toBe(0);
  });
  it('handles boxes at negative coordinates', () => {
    expect(world.sphereContacts({ x: -25, y: 6.05, z: -25 }, 0.1, out)).toBe(1);
    expect(out[0].ny).toBe(1);
  });
});

describe('drone crashes and arming', () => {
  const cfg = cloneConfig();
  const world = new CollisionWorld([box(5, 0, -5, 6, 10, 5)]);
  const idle = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };

  it('refuses to arm with throttle up, arms with throttle down', () => {
    const d = new Drone(cfg);
    d.reset({ x: 0, y: 0, z: 0 }, 0);
    d.step(0.002, { ...idle, throttle: 0.5 }, true, world);
    expect(d.armed).toBe(false);
    expect(d.armBlock).toBe('throttle');
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    expect(d.armed).toBe(true);
  });

  it('crashes into a wall hit hard, not one brushed gently', () => {
    const d = new Drone(cfg);
    d.reset({ x: 4.8, y: 3, z: 0 }, 0);
    d.state.v.x = 1;
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    for (let i = 0; i < 100; i++) d.step(0.002, idle, true, world);
    expect(d.crashed).toBe(false);

    d.reset({ x: 3, y: 3, z: 0 }, 0);
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    d.state.v.x = 15;
    for (let i = 0; i < 200; i++) d.step(0.002, idle, true, world);
    expect(d.crashed).toBe(true);
    expect(d.armed).toBe(false);
    expect(d.state.p.x).toBeLessThan(5); // never passes through the wall
  });

  it('does not fly through a thin wall at top speed', () => {
    const thin = new CollisionWorld([box(5, 0, -5, 5.15, 10, 5)]);
    const d = new Drone(cfg);
    d.reset({ x: 0, y: 3, z: 0 }, 0);
    d.state.v.x = 45; // 160 km/h
    for (let i = 0; i < 200; i++) d.step(0.002, idle, false, thin);
    expect(d.state.p.x).toBeLessThan(5);
  });

  it('landing upside down while armed is a crash', () => {
    const d = new Drone(cfg);
    d.reset({ x: 0, y: 0, z: 0 }, 0);
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    d.state.p.y = 1;
    quatFromAxisAngle(d.state.q, 0, 0, 1, Math.PI);
    for (let i = 0; i < 500 && !d.crashed; i++) d.step(0.002, idle, true, world);
    expect(d.crashed).toBe(true);
  });

  it('needs the arm switch flipped off and on after a crash and reset', () => {
    const d = new Drone(cfg);
    d.reset({ x: 0, y: 0, z: 0 }, 0);
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    d.crash();
    d.reset({ x: 0, y: 0, z: 0 }, 0);
    d.step(0.002, idle, true, world);
    expect(d.armed).toBe(false);
    expect(d.armBlock).toBe('switch');
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    expect(d.armed).toBe(true);
  });
});
