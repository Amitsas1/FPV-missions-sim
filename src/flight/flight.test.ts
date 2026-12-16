import { describe, expect, it } from 'vitest';
import { FixedStep } from '../core/fixedStep';
import { RATE_PRESETS, cloneConfig, hoverThrottle, maxMotorThrust, type FlightConfig } from './config';
import { FlightController, type FlightMode, type Sticks } from './controller';
import { DEG, quatFromAxisAngle, rotateVec, vec3 } from './math';
import { createQuadState, stepQuad, type QuadState } from './quad';
import { actualRate } from './rates';

const centred = (throttle: number): Sticks => ({ throttle, roll: 0, pitch: 0, yaw: 0 });

/** Fly a quad for `seconds` with fixed sticks and return its state. */
function fly(
  cfg: FlightConfig,
  sticks: Sticks,
  seconds: number,
  opts: { mode?: FlightMode; start?: (s: QuadState) => void; airborne?: boolean } = {},
): { s: QuadState; fc: FlightController } {
  const s = createQuadState();
  s.p.y = 50;
  const hover = Math.sqrt(1 / cfg.quad.thrustToWeight);
  if (opts.airborne !== false) s.motor = [hover, hover, hover, hover];
  opts.start?.(s);
  const fc = new FlightController(cfg);
  fc.mode = opts.mode ?? 'acro';
  const dt = 1 / cfg.physicsHz;
  const steps = Math.round(seconds * cfg.physicsHz);
  for (let i = 0; i < steps; i++) {
    const cmd = fc.update(s, sticks, true, dt);
    stepQuad(s, cmd, cfg.quad, cfg.gravity, dt);
  }
  return { s, fc };
}

const tiltDeg = (s: QuadState): number => {
  const up = rotateVec(vec3(), s.q, { x: 0, y: 1, z: 0 });
  return Math.acos(Math.min(1, up.y)) / DEG;
};

describe('Actual rates', () => {
  const curve = { center: 70, max: 670, expo: 0.54 };
  it('is zero at centre and max at full stick, both directions', () => {
    expect(actualRate(0, curve)).toBe(0);
    expect(actualRate(1, curve)).toBeCloseTo(670, 6);
    expect(actualRate(-1, curve)).toBeCloseTo(-670, 6);
  });
  it('has the centre sensitivity near the middle', () => {
    // slope at centre = center + (max - center) * (1 - expo)
    const slope = actualRate(0.001, curve) / 0.001;
    expect(slope).toBeCloseTo(70 + 600 * 0.46, 0);
  });
  it('grows steadily from centre to full stick', () => {
    let prev = 0;
    for (let x = 0.05; x <= 1.0001; x += 0.05) {
      const r = actualRate(x, curve);
      expect(r).toBeGreaterThan(prev);
      prev = r;
    }
  });
});

describe('Flight model', () => {
  const cfg = cloneConfig();

  it('falls at 1 g with motors off', () => {
    const s = createQuadState();
    s.p.y = 100;
    for (let i = 0; i < 100; i++) stepQuad(s, [0, 0, 0, 0], cfg.quad, cfg.gravity, 0.002);
    // after 0.2 s, drag is still negligible
    expect(s.v.y).toBeCloseTo(-cfg.gravity * 0.2, 1);
  });

  it('motors reach ~63% of a command after one time constant', () => {
    const s = createQuadState();
    s.p.y = 100;
    const dt = 0.0005;
    const steps = Math.round(cfg.quad.motorTauUp / dt);
    for (let i = 0; i < steps; i++) stepQuad(s, [1, 1, 1, 1], cfg.quad, cfg.gravity, dt);
    expect(s.motor[0]).toBeCloseTo(1 - Math.exp(-1), 2);
  });

  it('hovers at the calculated hover throttle', () => {
    const { s } = fly(cfg, centred(hoverThrottle(cfg)), 5, { mode: 'angle' });
    expect(Math.abs(s.v.y)).toBeLessThan(0.05);
    expect(Math.abs(s.p.y - 50)).toBeLessThan(0.3);
  });

  it('punches out at close to (thrust-to-weight − 1) g', () => {
    const { s } = fly(cfg, centred(1), 0.3, { mode: 'angle' });
    const expected = (cfg.quad.thrustToWeight - 1) * cfg.gravity;
    // after 0.3 s the motors are fully spun up; average climb accel so far
    const avg = s.v.y / 0.3;
    expect(avg).toBeGreaterThan(expected * 0.75);
    expect(avg).toBeLessThan(expected * 1.01);
  });

  it('full roll stick settles at the configured max roll rate (acro)', () => {
    const { s } = fly(cfg, { throttle: hoverThrottle(cfg), roll: 1, pitch: 0, yaw: 0 }, 0.6);
    const rollRate = -s.w.z / DEG; // roll right is negative w.z
    expect(rollRate).toBeGreaterThan(cfg.profile.rates.roll.max * 0.97);
    expect(rollRate).toBeLessThan(cfg.profile.rates.roll.max * 1.03);
  });

  it('snaps to the roll rate quickly without overshooting', () => {
    const cfg2 = cloneConfig();
    const s = createQuadState();
    s.p.y = 50;
    const fc = new FlightController(cfg2);
    const dt = 1 / cfg2.physicsHz;
    let peak = 0;
    let reached90 = -1;
    for (let i = 0; i < 0.5 * cfg2.physicsHz; i++) {
      stepQuad(s, fc.update(s, { throttle: 0.4, roll: 1, pitch: 0, yaw: 0 }, true, dt), cfg2.quad, cfg2.gravity, dt);
      const r = -s.w.z / DEG;
      peak = Math.max(peak, r);
      if (reached90 < 0 && r > 0.9 * cfg2.profile.rates.roll.max) reached90 = i * dt;
    }
    expect(peak).toBeLessThan(cfg2.profile.rates.roll.max * 1.05);
    expect(reached90).toBeGreaterThan(0);
    expect(reached90).toBeLessThan(0.2);
  });

  it('full yaw stick settles at the configured max yaw rate', () => {
    const { s } = fly(cfg, { throttle: hoverThrottle(cfg), roll: 0, pitch: 0, yaw: 1 }, 1.0);
    expect(-s.w.y / DEG).toBeGreaterThan(cfg.profile.rates.yaw.max * 0.95);
  });

  it('keeps full control at zero throttle with air mode', () => {
    const { s } = fly(cfg, { throttle: 0, roll: 1, pitch: 0, yaw: 0 }, 0.4);
    expect(-s.w.z / DEG).toBeGreaterThan(cfg.profile.rates.roll.max * 0.9);
  });

  it('acro holds its angle when the sticks are centred', () => {
    const { s } = fly(cfg, centred(hoverThrottle(cfg)), 1, {
      start: (st) => quatFromAxisAngle(st.q, 0, 0, 1, 30 * DEG),
    });
    expect(tiltDeg(s)).toBeGreaterThan(28);
    expect(tiltDeg(s)).toBeLessThan(32);
  });

  it('angle mode levels itself from a 40° tilt', () => {
    const { s } = fly(cfg, centred(hoverThrottle(cfg)), 1, {
      mode: 'angle',
      start: (st) => quatFromAxisAngle(st.q, 1, 0, 0, 40 * DEG),
    });
    expect(tiltDeg(s)).toBeLessThan(2);
  });

  it('angle mode recovers from upside down', () => {
    const { s } = fly(cfg, centred(hoverThrottle(cfg)), 1.5, {
      mode: 'angle',
      start: (st) => quatFromAxisAngle(st.q, 0, 0, 1, 175 * DEG),
    });
    expect(tiltDeg(s)).toBeLessThan(3);
  });

  it('angle mode holds the commanded tilt', () => {
    const { s } = fly(cfg, { throttle: hoverThrottle(cfg), roll: 0.5, pitch: 0, yaw: 0 }, 1, { mode: 'angle' });
    expect(tiltDeg(s)).toBeCloseTo(cfg.profile.angleMaxTilt * 0.5, 0);
  });

  it('sticks move the quad the right way', () => {
    const hover = hoverThrottle(cfg) * 1.1;
    const fwd = fly(cfg, { throttle: hover, roll: 0, pitch: 1, yaw: 0 }, 1, { mode: 'angle' }).s;
    expect(fwd.v.z).toBeLessThan(-2); // forward is -z
    const right = fly(cfg, { throttle: hover, roll: 1, pitch: 0, yaw: 0 }, 1, { mode: 'angle' }).s;
    expect(right.v.x).toBeGreaterThan(2);
    const yawRight = fly(cfg, { throttle: hoverThrottle(cfg), roll: 0, pitch: 0, yaw: 0.3 }, 0.5, { mode: 'angle' }).s;
    const nose = rotateVec(vec3(), yawRight.q, { x: 0, y: 0, z: -1 });
    expect(nose.x).toBeGreaterThan(0.2); // turned towards +x (right)
  });

  it('reaches a believable top speed for a 5-inch quad', () => {
    // nose down hard with full throttle for 8 s in acro: pitch to ~75°, then hold
    const s = createQuadState();
    s.p.y = 500;
    quatFromAxisAngle(s.q, 1, 0, 0, -75 * DEG);
    const fc = new FlightController(cfg);
    const dt = 1 / cfg.physicsHz;
    for (let i = 0; i < 8 * cfg.physicsHz; i++) {
      stepQuad(s, fc.update(s, centred(1), true, dt), cfg.quad, cfg.gravity, dt);
    }
    const kmh = Math.hypot(s.v.x, s.v.z) * 3.6;
    expect(kmh).toBeGreaterThan(100);
    expect(kmh).toBeLessThan(180);
  });

  it('max motor thrust matches the thrust-to-weight setting', () => {
    expect(maxMotorThrust(cfg.quad, cfg.gravity) * 4).toBeCloseTo(cfg.quad.mass * cfg.gravity * cfg.quad.thrustToWeight, 6);
  });
});

describe('Soft rate preset (keyboard and gamepad)', () => {
  const cfg = cloneConfig();
  cfg.profile = RATE_PRESETS.soft;

  it('caps full roll stick at 300°/s', () => {
    const { s } = fly(cfg, { throttle: hoverThrottle(cfg), roll: 1, pitch: 0, yaw: 0 }, 0.6);
    expect(-s.w.z / DEG).toBeCloseTo(300, -1);
  });

  it('caps full yaw stick at 180°/s', () => {
    const { s } = fly(cfg, { throttle: hoverThrottle(cfg), roll: 0, pitch: 0, yaw: 1 }, 1);
    expect(-s.w.y / DEG).toBeGreaterThan(170);
    expect(-s.w.y / DEG).toBeLessThan(190);
  });

  it('tilts only 30° at full stick in Angle mode', () => {
    const { s } = fly(cfg, { throttle: hoverThrottle(cfg), roll: 1, pitch: 0, yaw: 0 }, 1, { mode: 'angle' });
    expect(tiltDeg(s)).toBeCloseTo(30, 0);
  });

  it('can be swapped on a running controller', () => {
    const fc = new FlightController(cloneConfig());
    expect(fc.profile.rates.roll.max).toBe(670);
    fc.profile = RATE_PRESETS.soft;
    expect(fc.profile.rates.roll.max).toBe(300);
  });
});

describe('Fixed physics step', () => {
  function flyAtFrameRate(fps: number): QuadState {
    const cfg = cloneConfig();
    const s = createQuadState();
    s.p.y = 20;
    const fc = new FlightController(cfg);
    const loop = new FixedStep(cfg.physicsHz);
    const sticks = { throttle: 0.6, roll: 0.3, pitch: 0.2, yaw: 0.1 };
    const frames = Math.round(2 * fps);
    for (let f = 0; f < frames; f++) {
      loop.advance(1 / fps, (dt) => stepQuad(s, fc.update(s, sticks, true, dt), cfg.quad, cfg.gravity, dt));
    }
    return s;
  }

  it('gives the same flight at 30 fps and 144 fps', () => {
    const a = flyAtFrameRate(30);
    const b = flyAtFrameRate(144);
    expect(a.p.x).toBeCloseTo(b.p.x, 6);
    expect(a.p.y).toBeCloseTo(b.p.y, 6);
    expect(a.p.z).toBeCloseTo(b.p.z, 6);
  });

  it('runs exactly physicsHz steps per second', () => {
    const loop = new FixedStep(500);
    let n = 0;
    for (let i = 0; i < 60; i++) loop.advance(1 / 60, () => n++);
    expect(n).toBe(500);
  });

  it('never runs more than 0.1 s of physics after a long pause', () => {
    const loop = new FixedStep(500);
    let n = 0;
    loop.advance(5, () => n++);
    expect(n).toBe(50);
  });
});
