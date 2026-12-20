import { describe, expect, it } from 'vitest';
import { CHASE, ChaseGame, betterChase } from './chase';
import { COUNTDOWN } from './gateRace';

/** Arm, count down, and fly `seconds` into the round. */
function playing(seconds = 0): ChaseGame {
  const g = new ChaseGame('easy');
  g.arm();
  g.step(COUNTDOWN + 0.01);
  for (let t = 0; t < seconds; t += 0.01) g.step(0.01);
  return g;
}

describe('catch the delivery', () => {
  it('waits for arming, counts down, then sends in the first drone at GO', () => {
    const g = new ChaseGame('hard');
    g.step(10);
    expect(g.phase).toBe('waiting');
    g.arm();
    g.step(1);
    g.disarm();
    expect(g.phase).toBe('waiting');
    g.arm();
    g.step(COUNTDOWN + 0.01);
    expect(g.phase).toBe('playing');
    expect(g.launched).toBe(1);
    expect(g.takeEvents().map((e) => e.kind)).toEqual(['go', 'launch']);
  });

  it('sends in five drones, 10 s apart', () => {
    const g = playing();
    const when: number[] = [0];
    for (let t = 0; t < 60; t += 0.01) {
      const before = g.launched;
      g.step(0.01);
      if (g.launched > before) when.push(g.clock);
    }
    expect(g.launched).toBe(CHASE.drones);
    expect(when.length).toBe(5);
    when.forEach((t, k) => expect(t).toBeCloseTo(k * CHASE.gap, 1));
    expect(g.nextIn).toBeNull();
  });

  it('says how long until the next one comes', () => {
    const g = playing(3);
    expect(g.nextIn).toBeCloseTo(7, 1);
  });

  it('counts a catch once, only for one that is flying', () => {
    const g = playing(1);
    expect(g.catch(1)).toBe(false); // not here yet
    expect(g.catch(0)).toBe(true);
    expect(g.catch(0)).toBe(false);
    expect(g.deliver(0)).toBe(false); // caught: it can't deliver
    expect(g.caught).toBe(1);
    expect(g.lastAt).toBeCloseTo(1, 1);
  });

  it('ends when every drone is caught or delivered', () => {
    const g = playing(45);
    expect(g.launched).toBe(5);
    g.catch(0);
    g.deliver(1);
    g.catch(2);
    g.catch(3);
    expect(g.phase).toBe('playing');
    g.deliver(4);
    expect(g.phase).toBe('finished');
    expect(g.score).toEqual({ caught: 3, time: g.lastAt });
    expect(g.takeEvents().at(-1)).toEqual({ kind: 'finish' });
    // nothing more counts
    expect(g.catch(4)).toBe(false);
  });

  it('a better round: more caught, then sooner', () => {
    expect(betterChase({ caught: 3, time: 50 }, null)).toBe(true);
    expect(betterChase({ caught: 0, time: 0 }, null)).toBe(false);
    expect(betterChase({ caught: 4, time: 80 }, { caught: 3, time: 20 })).toBe(true);
    expect(betterChase({ caught: 4, time: 60 }, { caught: 4, time: 70 })).toBe(true);
    expect(betterChase({ caught: 4, time: 75 }, { caught: 4, time: 70 })).toBe(false);
  });
});
