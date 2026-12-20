import { describe, expect, it } from 'vitest';
import { BalloonHunt, Balloon, betterScore, HUNT, parseSpots, pickSpots, type SpotDef } from './balloons';
import { COUNTDOWN } from './gateRace';
import { loadHuntRecord, saveHuntRecord } from './raceRecords';

/** A repeatable "random" for tests. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// 30 outdoor spots on a 6 x 5 grid 25 m apart, and 6 inside spots close together
const OUT: SpotDef[] = [];
for (let i = 0; i < 6; i++) for (let k = 0; k < 5; k++) OUT.push({ x: i * 25, y: 5, z: k * 25 });
const IN: SpotDef[] = [0, 1, 2, 3, 4, 5].map((i) => ({ x: 200 + i * 3, y: 1.5, z: 0, inside: true, via: [[190, 1.5, 0]] }));
const SPOTS = [...OUT, ...IN];

const at = (x: number, y: number, z: number) => ({ x, y, z });

/** A hunt past the countdown, the quad at p. */
function started(level: 'easy' | 'hard', spots: SpotDef[], p = at(-50, 5, -50)): BalloonHunt {
  const h = new BalloonHunt(level, spots, seeded(1));
  h.step(0.01, p);
  h.arm();
  for (let i = 0; i < COUNTDOWN * 100 + 5; i++) h.step(0.01, p);
  expect(h.phase).toBe('hunting');
  h.takeEvents();
  return h;
}

describe('balloon spots', () => {
  it('reads the spots file and rejects a spot without a position', () => {
    const s = parseSpots({ spots: [{ x: 1, y: 2, z: 3 }, { x: 0, y: 1, z: 0, inside: true, via: [[1, 1, 1]] }] });
    expect(s[0]).toMatchObject({ x: 1, y: 2, z: 3, inside: false });
    expect(s[1].via).toEqual([[1, 1, 1]]);
    expect(() => parseSpots({ spots: [{ x: 1, y: 2 }] })).toThrow();
    expect(() => parseSpots({ spots: [] })).toThrow();
  });

  it('Easy picks 10 outdoor spots, spread out, never the same one twice', () => {
    for (let seed = 1; seed < 20; seed++) {
      const p = pickSpots(SPOTS, 'easy', seeded(seed));
      expect(p).toHaveLength(HUNT.count);
      expect(new Set(p).size).toBe(HUNT.count);
      expect(p.every((s) => !s.inside)).toBe(true);
      for (const a of p) for (const b of p) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(HUNT.apart);
    }
  });

  it('Hard puts some balloons inside', () => {
    const p = pickSpots(SPOTS, 'hard', seeded(3));
    expect(p).toHaveLength(HUNT.count);
    expect(p.filter((s) => s.inside)).toHaveLength(HUNT.hardInside);
    expect(new Set(p).size).toBe(HUNT.count);
  });

  it('a different run picks different spots', () => {
    const a = pickSpots(SPOTS, 'easy', seeded(1));
    const b = pickSpots(SPOTS, 'easy', seeded(2));
    expect(a).not.toEqual(b);
  });
});

describe('balloons move', () => {
  it('Easy balloons only bob; Hard outdoor ones drift, but not far; indoor ones stay', () => {
    const easy = new Balloon(OUT[0], 'easy', seeded(1));
    const hard = new Balloon(OUT[0], 'hard', seeded(1));
    const inside = new Balloon(IN[0], 'hard', seeded(1));
    let moved = 0;
    for (let t = 0; t < 60; t += 0.1) {
      for (const b of [easy, hard, inside]) b.at(t);
      expect(easy.x).toBe(OUT[0].x);
      expect(Math.abs(easy.y - OUT[0].y)).toBeLessThanOrEqual(HUNT.bob + 1e-9);
      expect(Math.hypot(hard.x - OUT[0].x, hard.z - OUT[0].z)).toBeLessThanOrEqual(HUNT.drift * 1.42);
      moved = Math.max(moved, Math.hypot(hard.x - OUT[0].x, hard.z - OUT[0].z));
      expect(inside.x).toBe(IN[0].x);
    }
    expect(moved).toBeGreaterThan(HUNT.drift * 0.5);
    expect(easy.radius).toBe(0.5);
    expect(hard.radius).toBe(0.25);
  });
});

describe('the hunt', () => {
  const two: SpotDef[] = [{ x: 0, y: 5, z: 0 }, { x: 30, y: 5, z: 0 }];

  it('arming starts the countdown, disarming stops it; GO starts the clock', () => {
    const h = new BalloonHunt('easy', two, seeded(1));
    h.step(1, at(0, 0, 20));
    expect(h.phase).toBe('waiting');
    h.arm();
    h.step(1, at(0, 0, 20));
    h.disarm();
    expect(h.phase).toBe('waiting');
    h.arm();
    for (let i = 0; i < 31; i++) h.step(0.1, at(0, 0, 20));
    expect(h.phase).toBe('hunting');
    expect(h.takeEvents()).toEqual([{ kind: 'go' }]);
  });

  it('flying into a balloon pops it; popping all of them finishes (Easy)', () => {
    const h = started('easy', two, at(-10, 5, 0));
    let x = -10;
    for (let i = 0; i < 500 && h.phase === 'hunting'; i++) {
      x += 0.1;
      h.step(0.01, at(x, 5, 0));
    }
    expect(h.phase).toBe('finished');
    expect(h.popped).toBe(2);
    const ev = h.takeEvents();
    expect(ev.map((e) => e.kind)).toEqual(['pop', 'pop', 'finish']);
    expect(ev[2]).toEqual({ kind: 'finish', all: true });
    expect(h.score.popped).toBe(2);
    expect(h.score.time).toBeCloseTo(h.clock, 6);
  });

  it('a fast quad that passes through a balloon between two steps still pops it', () => {
    const h = started('easy', two, at(-3, 5, 0));
    h.step(0.01, at(3, 5, 0)); // 600 m/s, straight through
    expect(h.popped).toBe(1);
  });

  it('a near miss does not pop it, and nothing pops on a jump (continue after a crash)', () => {
    const h = started('easy', two, at(-3, 5, 0.8));
    h.step(0.01, at(3, 5, 0.8)); // 0.8 m off: more than 0.5 + 0.15
    expect(h.popped).toBe(0);
    const h2 = started('easy', two, at(0, 5, 5));
    h2.teleported(at(0, 5, -5));
    h2.step(0.01, at(0, 5, -5));
    expect(h2.popped).toBe(0);
  });

  it('a hint shows the nearest balloon for 5 s and costs 10 s; no second one while it shows', () => {
    const h = started('easy', two, at(28, 5, 10));
    expect(h.askHint(at(28, 5, 10))).toBe(true);
    expect(h.hint).toBe(1);
    expect(h.hinting).toBe(true);
    expect(h.penalty).toBe(HUNT.hintCost);
    expect(h.askHint(at(28, 5, 10))).toBe(false);
    for (let i = 0; i < 510; i++) h.step(0.01, at(28, 5, 10));
    expect(h.hinting).toBe(false);
    expect(h.askHint(at(28, 5, 10))).toBe(true);
    expect(h.penalty).toBe(2 * HUNT.hintCost);
    expect(h.time).toBeCloseTo(h.clock + 20, 6);
  });

  it('Hard ends when the time runs out, with the balloons popped so far', () => {
    const h = started('hard', two, at(-10, 5, 0));
    for (let x = -10; x < -5; x += 0.1) h.step(0.01, at(x, 5, 0));
    // fly away from them and wait
    for (let i = 0; i < HUNT.timeLimit * 10 + 10 && h.phase === 'hunting'; i++) h.step(0.1, at(-50, 5, -50));
    expect(h.phase).toBe('finished');
    expect(h.timeLeft).toBe(0);
    expect(h.takeEvents().pop()).toEqual({ kind: 'finish', all: false });
  });

  it('hints take time off Hard\'s clock', () => {
    const h = started('hard', two);
    h.askHint(at(0, 0, 0));
    expect(h.timeLeft).toBeCloseTo(HUNT.timeLimit - h.clock - HUNT.hintCost, 6);
  });

  it('scores: more balloons first, then the time', () => {
    expect(betterScore('easy', { popped: 10, time: 90 }, null)).toBe(true);
    expect(betterScore('easy', { popped: 10, time: 90 }, { popped: 10, time: 95 })).toBe(true);
    expect(betterScore('easy', { popped: 10, time: 99 }, { popped: 10, time: 95 })).toBe(false);
    expect(betterScore('hard', { popped: 7, time: 0 }, { popped: 6, time: 100 })).toBe(true);
    expect(betterScore('hard', { popped: 7, time: 30 }, { popped: 7, time: 20 })).toBe(true);
    expect(betterScore('hard', { popped: 0, time: 30 }, null)).toBe(false);
  });

  it('the best hunt is saved and read back', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(loadHuntRecord('easy', s)).toBeNull();
    expect(saveHuntRecord('easy', { popped: 10, time: 92.5 }, s)).toBe(true);
    expect(loadHuntRecord('easy', s)).toEqual({ popped: 10, time: 92.5 });
    m.set('fpvmissions.hunt.v1.hard', '{"popped":"x"}');
    expect(loadHuntRecord('hard', s)).toBeNull();
  });
});
