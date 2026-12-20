import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../flight/math';
import { RingTag, TAG, Trail, throughRing } from './ringTag';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

describe('a ring trailing behind its quad', () => {
  it('starts straight behind, facing the way the quad faces', () => {
    const t = new Trail();
    t.reset(v(0, 2, 0), 0); // facing −z
    expect(t.ring.c.x).toBeCloseTo(0);
    expect(t.ring.c.z).toBeCloseTo(TAG.behind);
    expect(t.ring.n.z).toBeCloseTo(-1);
  });

  it('follows the path flown, not a straight line', () => {
    const t = new Trail();
    t.reset(v(0, 2, 0), 0);
    // fly 10 m north, then turn east for 1 m
    for (let z = 0; z >= -10; z -= 0.05) t.update(v(0, 2, z));
    for (let x = 0; x <= 1; x += 0.05) t.update(v(x, 2, -10));
    // 2.5 m back along the path: 1 m east, then 1.5 m back down the north leg
    // (the path is remembered every 20 cm, so the corner is cut a little)
    expect(t.ring.c.x).toBeCloseTo(0, 0);
    expect(t.ring.c.z).toBeCloseTo(-8.5, 0);
    expect(t.ring.n.z).toBeCloseTo(-1, 1);
  });

  it('keeps up with a fast quad (many metres in one step)', () => {
    const t = new Trail();
    t.reset(v(0, 2, 0), Math.PI / 2); // facing −x
    t.update(v(-30, 2, 0));
    expect(t.ring.c.x).toBeCloseTo(-30 + TAG.behind, 1);
    expect(t.ring.n.x).toBeCloseTo(-1, 2);
  });

  it('stays put while its quad hovers', () => {
    const t = new Trail();
    t.reset(v(0, 2, 0), 0);
    for (let k = 0; k < 100; k++) t.update(v(0, 2, -0.01 * (k % 2)));
    expect(t.ring.c.z).toBeCloseTo(TAG.behind, 1);
  });
});

describe('flying through a ring', () => {
  const ring = { c: v(0, 2, 0), n: v(0, 0, -1) };
  it('counts through the middle, either way', () => {
    expect(throughRing(v(0.3, 2.2, 1), v(0.3, 2.2, -1), ring, ring)).toBe(true);
    expect(throughRing(v(0, 2, -1), v(0, 2, 1), ring, ring)).toBe(true);
  });
  it('not past the edge, nor without crossing it', () => {
    expect(throughRing(v(0.9, 2, 1), v(0.9, 2, -1), ring, ring)).toBe(false);
    expect(throughRing(v(0, 2, 1), v(0, 2, 0.1), ring, ring)).toBe(false);
  });
  it('a ring moving away is still caught by a faster quad', () => {
    const r0 = { c: v(0, 2, 0), n: v(0, 0, -1) };
    const r1 = { c: v(0, 2, -0.2), n: v(0, 0, -1) };
    expect(throughRing(v(0, 2, 0.1), v(0, 2, -0.4), r0, r1)).toBe(true);
    // the ring outran it
    expect(throughRing(v(0, 2, 0.1), v(0, 2, -0.1), r0, r1)).toBe(false);
  });
});

/** Two quads: A at the back chases B, both flying north (−z). */
function race() {
  const g = new RingTag(['you', 'bot']);
  let a = v(0, 2, 10);
  let b = v(0, 2, 0);
  g.place(0, a, 0);
  g.place(1, b, 0);
  g.arm();
  const dt = 0.01;
  const step = (va: number, vb: number, seconds: number) => {
    for (let t = 0; t < seconds; t += dt) {
      a = v(a.x, a.y, a.z - va * dt);
      b = v(b.x, b.y, b.z - vb * dt);
      g.step(dt, [a, b]);
    }
  };
  return { g, step };
}

describe('ring tag scoring', () => {
  it('waits for the countdown, then +1 for the one through, −1 for the ring owner', () => {
    const { g, step } = race();
    step(0, 0, TAG.countdown + 0.05);
    expect(g.takeEvents()).toEqual([{ kind: 'go' }]);
    // A at 12 m/s catches B at 5 m/s
    step(12, 5, 1.2);
    expect(g.players[0].score).toBe(1);
    expect(g.players[1].score).toBe(-1);
    expect(g.takeEvents()).toEqual([{ kind: 'score', by: 0, of: 1 }]);
  });

  it('a ring overtaking a slower quad is not a pass: you have to fly through it yourself', () => {
    const { g, step } = race();
    step(0, 0, TAG.countdown + 0.05);
    step(12, 5, 3);
    // A went through B's ring; then A's ring swept past B from behind: no point for B
    expect(g.takeEvents().slice(1)).toEqual([{ kind: 'score', by: 0, of: 1 }]);
  });

  it('a ring swinging round as its quad turns back is not a pass', () => {
    const g = new RingTag(['you', 'bot']);
    let a = v(0, 2, 0);
    const b = v(0, 2, 1);
    g.place(0, a, 0);
    g.place(1, b, Math.PI);
    g.arm();
    const dt = 0.01;
    for (let t = 0; t < TAG.countdown + 0.05; t += dt) g.step(dt, [a, b]);
    g.takeEvents();
    // A flies north 5 m, turns and comes back past its own start: its ring swings across b's spot
    for (let t = 0; t < 1; t += dt) g.step(dt, [(a = v(0, 2, a.z - 5 * dt)), b]);
    for (let t = 0; t < 1.5; t += dt) g.step(dt, [(a = v(0.05, 2, a.z + 5 * dt)), b]);
    expect(g.takeEvents().filter((e) => e.kind === 'score' && e.by === 1)).toEqual([]);
  });

  it('nothing counts before the start', () => {
    const { g, step } = race();
    step(12, 5, 1.5);
    expect(g.players[0].score).toBe(0);
  });

  it('a scored ring goes dark for the cooldown', () => {
    const g = new RingTag(['you', 'bot']);
    g.place(0, v(0, 2, 10), 0);
    g.place(1, v(0, 2, 0), 0);
    g.arm();
    let a = v(0, 2, 10);
    let b = v(0, 2, 0);
    const dt = 0.01;
    for (let t = 0; t < TAG.countdown + 0.05; t += dt) g.step(dt, [a, b]);
    // B hovers; A flies back and forth through its ring (at z = 2.5)
    let dir = -1;
    let passes = 0;
    for (let t = 0; t < 2.5; t += dt) {
      a = v(0, 2, a.z + dir * 10 * dt);
      if (a.z < 0.5) dir = 1;
      if (a.z > 4.5) dir = -1;
      g.step(dt, [a, b]);
      passes += g.takeEvents().filter((e) => e.kind === 'score').length;
    }
    expect(passes).toBe(1);
    expect(g.live(1)).toBe(false);
    for (let t = 0; t < 2; t += dt) g.step(dt, [v(5, 2, 10), b]);
    expect(g.live(1)).toBe(true);
  });

  it('hovering in a ring\u2019s way scores nothing', () => {
    const g = new RingTag(['you', 'bot']);
    const a = v(0, 2, -1);
    let b = v(0, 2, -2);
    g.place(0, a, 0);
    g.place(1, b, 0);
    g.arm();
    const dt = 0.01;
    for (let t = 0; t < TAG.countdown + 0.05; t += dt) g.step(dt, [a, b]);
    // B flies north just over A, so B's ring then sweeps over A, who isn't moving
    for (let t = 0; t < 2; t += dt) g.step(dt, [a, (b = v(0, 2.6, b.z - 5 * dt))]);
    expect(g.takeEvents().filter((e) => e.kind === 'score' && e.by === 0)).toEqual([]);
  });

  it('a crashed quad, and one just continued, cannot be scored on', () => {
    const { g, step } = race();
    step(0, 0, TAG.countdown + 0.05);
    g.setDown(1, true);
    expect(g.live(1)).toBe(false);
    g.setDown(1, false);
    expect(g.live(1)).toBe(false);
    step(0, 0, TAG.protect + 0.05);
    expect(g.live(1)).toBe(true);
  });

  it('the round ends after 5 minutes, best score first', () => {
    const { g, step } = race();
    step(0, 0, TAG.countdown + 0.05);
    step(12, 5, 1.2);
    step(0, 0, TAG.roundTime);
    expect(g.phase).toBe('finished');
    expect(g.takeEvents().at(-1)).toEqual({ kind: 'finish' });
    expect(g.standings()).toEqual([0, 1]);
  });
});
