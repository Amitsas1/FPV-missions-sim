import { describe, expect, it } from 'vitest';
import { type Toughness, cloneConfig } from '../flight/config';
import { quatFromAxisAngle, rotateVec, vec3 } from '../flight/math';
import { Drone } from '../game/drone';
import { CollisionWorld, box, sphereVsBox, type Contact } from './collision';

const contact = (): Contact => ({ nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0, depth: 0 });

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

  /** An armed drone at `at`, ready to go. */
  const armedAt = (at: { x: number; y: number; z: number }, toughness: Toughness = 'normal', w = world): Drone => {
    const d = new Drone(cfg);
    d.toughness = toughness;
    d.mode = 'acro'; // no self-levelling, so tests see the raw hit
    d.reset(at, 0);
    d.step(0.002, idle, false, w);
    d.step(0.002, idle, true, w);
    d.state.p.y = at.y;
    return d;
  };
  const run = (d: Drone, seconds: number, w = world): void => {
    for (let i = 0; i < seconds / 0.002 && !d.crashed; i++) d.step(0.002, idle, true, w);
  };

  it('Normal: 4 m/s straight into a wall is fine, 5.5 m/s is a crash; Hard crashes at 5', () => {
    for (const [speed, toughness, crashes] of [
      [4, 'normal', false],
      [5.5, 'normal', true],
      [5, 'hard', true],
      [3, 'hard', false],
    ] as [number, Toughness, boolean][]) {
      const d = armedAt({ x: 4.8, y: 3, z: 0 }, toughness);
      d.state.v.x = speed;
      run(d, 0.2);
      expect(d.crashed, `${speed} m/s, ${toughness}`).toBe(crashes);
      expect(d.state.p.x).toBeLessThan(5);
    }
  });

  it('a fast scrape along a wall is not a crash, and it bounces away from the wall', () => {
    for (const toughness of ['normal', 'hard'] as Toughness[]) {
      const d = armedAt({ x: 4.85, y: 3, z: -4 }, toughness);
      d.state.v.x = 2;
      d.state.v.z = 10;
      run(d, 0.3);
      expect(d.crashed, toughness).toBe(false);
      expect(d.state.v.x).toBeLessThan(0);
      expect(d.state.p.x).toBeLessThan(4.89);
    }
  });

  it('Easy never crashes: a 20 m/s hit just bounces back', () => {
    const d = armedAt({ x: 4.5, y: 3, z: 0 }, 'easy');
    d.state.v.x = 20;
    run(d, 0.1);
    expect(d.crashed).toBe(false);
    expect(d.armed).toBe(true);
    expect(d.state.v.x).toBeLessThan(-3);
    expect(d.state.p.x).toBeLessThan(5);
  });

  it('landing at 4 m/s is fine in Normal (a crash in Hard)', () => {
    for (const [toughness, crashes] of [
      ['normal', false],
      ['hard', true],
    ] as [Toughness, boolean][]) {
      const d = armedAt({ x: 0, y: 0.3, z: 0 }, toughness);
      d.state.v.y = -4;
      run(d, 0.3);
      expect(d.crashed, toughness).toBe(crashes);
    }
  });

  it('lying upside down while armed is a crash only after a moment (Easy just disarms)', () => {
    const flip = (d: Drone): void => {
      d.state.p.y = 0.3;
      quatFromAxisAngle(d.state.q, 0, 0, 1, Math.PI);
    };
    const d = armedAt({ x: 0, y: 0.3, z: 0 });
    flip(d);
    run(d, 1.0);
    expect(d.crashed).toBe(false);
    run(d, 1.0);
    expect(d.crashed).toBe(true);

    const e = armedAt({ x: 0, y: 0.3, z: 0 }, 'easy');
    flip(e);
    run(e, 2.0);
    expect(e.crashed).toBe(false);
    expect(e.upsideDown).toBe(true);
    expect(e.armed).toBe(false);
  });

  /** Fly level at 15 m/s along +x (scripted) until it crashes. */
  const flyIntoWall = (d: Drone, w: CollisionWorld): void => {
    for (let i = 0; i < 2000 && !d.crashed; i++) {
      d.state.v.x = 15;
      d.state.v.y = 0;
      d.step(0.002, idle, true, w);
    }
  };
  const start = { x: 1, y: 0, z: 2 };

  it('continues from just before the crash: on the ground, upright, facing the way it flew', () => {
    const d = armedAt({ x: -15, y: 3, z: 0 });
    flyIntoWall(d, world);
    expect(d.crashed).toBe(true);
    const crashX = d.state.p.x;
    d.continueHere(world, start, 0);
    const s = d.state;
    expect(d.crashed).toBe(false);
    expect(d.armed).toBe(false);
    expect(s.p.x).toBeLessThan(crashX - 15 * 0.5 + 0.01); // at least half a second back
    expect(s.p.x).toBeGreaterThan(crashX - 15 * 1.0); // but not far
    expect(s.p.y).toBeCloseTo(cfg.quad.radius, 2); // dropped to the ground
    expect(s.p.z).toBeCloseTo(0, 5);
    const up = rotateVec(vec3(), s.q, { x: 0, y: 1, z: 0 });
    expect(up.y).toBeCloseTo(1, 5);
    const nose = rotateVec(vec3(), s.q, { x: 0, y: 0, z: -1 });
    expect(nose.x).toBeCloseTo(1, 5); // facing +x, the way it was flying
    expect(s.v.x).toBe(0);
  });

  it('continues on whatever is below the crash spot (a raised floor, not the ground)', () => {
    const w = new CollisionWorld([box(5, 0, -5, 6, 10, 5), box(-20, 0, -5, 3, 2, 5)]);
    const d = armedAt({ x: -15, y: 4, z: 0 }, 'normal', w);
    flyIntoWall(d, w);
    expect(d.crashed).toBe(true);
    d.continueHere(w, start, 0);
    expect(d.state.p.y).toBeCloseTo(2 + cfg.quad.radius, 1);
    // and it can crash again and come back to the same place
    const x = d.state.p.x;
    d.crash();
    d.continueHere(w, start, 0);
    expect(d.state.p.x).toBeCloseTo(x, 5);
  });

  it('with nowhere to continue from, goes to the start', () => {
    const d = armedAt({ x: 0, y: 0, z: 0 });
    d.crash();
    d.continueHere(world, start, 0.5);
    expect(d.state.p.x).toBe(1);
    expect(d.state.p.z).toBe(2);
  });

  it('disarming after a crash asks to continue; arming again then flies', () => {
    const d = armedAt({ x: 0, y: 0, z: 0 });
    d.crash();
    d.step(0.002, idle, true, world);
    expect(d.wantsContinue).toBe(false);
    d.step(0.002, idle, false, world);
    expect(d.wantsContinue).toBe(true);
    d.continueHere(world, start, 0);
    expect(d.wantsContinue).toBe(false);
    d.step(0.002, idle, true, world);
    expect(d.armed).toBe(true);
  });
});

