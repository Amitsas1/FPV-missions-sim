import { describe, expect, it } from 'vitest';
import { COUNTDOWN } from './gateRace';
import { PARCELS, ParcelHunt, betterParcels } from './parcels';

/** A round armed and past the countdown. */
function playing(level: 'easy' | 'hard'): ParcelHunt {
  const h = new ParcelHunt(level, 6);
  h.arm();
  h.step(COUNTDOWN + 0.01);
  expect(h.phase).toBe('playing');
  expect(h.takeEvents()).toEqual([{ kind: 'go' }]);
  return h;
}

describe('the parcel game', () => {
  it('nothing counts before GO, and disarming in the countdown waits again', () => {
    const h = new ParcelHunt('easy', 6);
    expect(h.grab(0)).toBe(false);
    h.arm();
    h.step(1);
    expect(h.grab(0)).toBe(false);
    h.disarm();
    expect(h.phase).toBe('waiting');
    expect(h.got).toBe(0);
  });

  it('each drone counts once', () => {
    const h = playing('easy');
    h.step(10);
    expect(h.grab(2)).toBe(true);
    expect(h.grab(2)).toBe(false);
    expect(h.got).toBe(1);
    expect(h.takeEvents()).toEqual([{ kind: 'grab', index: 2, got: 1, time: 10 }]);
  });

  it('Easy ends after 3 minutes with what you got', () => {
    const h = playing('easy');
    h.step(30);
    h.grab(0);
    h.step(20);
    h.grab(1);
    h.takeEvents();
    for (let t = 0; t < PARCELS.timeLimit; t += 0.5) h.step(0.5);
    expect(h.phase).toBe('finished');
    expect(h.takeEvents()).toEqual([{ kind: 'finish', all: false }]);
    expect(h.score).toEqual({ parcels: 2, time: 50 });
    expect(h.timeLeft).toBe(0);
    expect(h.grab(3)).toBe(false);
  });

  it('Hard has no limit and ends when you have them all', () => {
    const h = playing('hard');
    expect(h.timeLimit).toBeNull();
    for (let i = 0; i < 6; i++) {
      h.step(100);
      h.grab(i);
    }
    expect(h.phase).toBe('finished');
    expect(h.score).toEqual({ parcels: 6, time: 600 });
    expect(h.takeEvents().at(-1)).toEqual({ kind: 'finish', all: true });
  });

  it('a better round has more parcels, then got them sooner', () => {
    expect(betterParcels({ parcels: 1, time: 100 }, null)).toBe(true);
    expect(betterParcels({ parcels: 0, time: 0 }, null)).toBe(false);
    expect(betterParcels({ parcels: 3, time: 170 }, { parcels: 2, time: 20 })).toBe(true);
    expect(betterParcels({ parcels: 3, time: 90 }, { parcels: 3, time: 100 })).toBe(true);
    expect(betterParcels({ parcels: 3, time: 100 }, { parcels: 3, time: 100 })).toBe(false);
  });
});
