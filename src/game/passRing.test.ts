import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../flight/math';
import { PASS, PassRing } from './passRing';
import { TAG } from './ringTag';

const DT = 1 / 100;
const START = { c: { x: 0, y: 5, z: 0 }, n: { x: 0, y: 0, z: -1 } };

/** A game with `n` quads hovering in a row south of the ring, already at GO. */
function game(n = 3, indoors?: (p: Vec3) => boolean): { g: PassRing; at: Vec3[] } {
  const g = new PassRing(
    Array.from({ length: n }, (_, i) => `q${i}`),
    START,
    indoors,
  );
  const at = Array.from({ length: n }, (_, i) => ({ x: -10 + i * 10, y: 5, z: 20 }));
  at.forEach((p, i) => g.place(i, p, 0));
  g.arm();
  for (let t = 0; t < PASS.countdown + 0.05; t += DT) g.step(DT, at);
  expect(g.phase).toBe('playing');
  return { g, at };
}

/** Fly quad i in a straight line to `to` at `speed`, everyone else still. */
function fly(g: PassRing, at: Vec3[], i: number, to: Vec3, speed = 8): void {
  const p = at[i];
  for (;;) {
    const dx = to.x - p.x;
    const dy = to.y - p.y;
    const dz = to.z - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-6) break;
    const s = Math.min(d, speed * DT);
    p.x += (dx / d) * s;
    p.y += (dy / d) * s;
    p.z += (dz / d) * s;
    g.step(DT, at);
  }
}

function wait(g: PassRing, at: Vec3[], seconds: number): void {
  for (let t = 0; t < seconds; t += DT) g.step(DT, at);
}

describe('pass the ring', () => {
  it('starts with the ring floating, held by nobody, and nobody scores', () => {
    const { g, at } = game();
    expect(g.holder).toBe(-1);
    wait(g, at, 2);
    expect(g.players.every((p) => p.score === 0)).toBe(true);
  });

  it('flying through the floating ring takes it (either way through)', () => {
    const { g, at } = game();
    at[1] = { x: 0, y: 5, z: 6 };
    g.place(1, at[1], 0);
    fly(g, at, 1, { x: 0, y: 5, z: -6 });
    expect(g.holder).toBe(1);
    expect(g.takeEvents()).toContainEqual({ kind: 'take', by: 1, from: -1 });
    expect(g.players[1].takes).toBe(1);

    const h = game();
    h.at[0] = { x: 0, y: 5, z: -6 };
    h.g.place(0, h.at[0], Math.PI);
    fly(h.g, h.at, 0, { x: 0, y: 5, z: 6 });
    expect(h.g.holder).toBe(0);
  });

  it('missing the ring (beside it, or over it) takes nothing', () => {
    const { g, at } = game();
    at[0] = { x: TAG.radius + 0.3, y: 5, z: 6 };
    fly(g, at, 0, { x: TAG.radius + 0.3, y: 5, z: -6 });
    at[1] = { x: 0, y: 5 + TAG.radius + 0.3, z: 6 };
    fly(g, at, 1, { x: 0, y: 5 + TAG.radius + 0.3, z: -6 });
    expect(g.holder).toBe(-1);
  });

  it('the holder scores a point a second, and the ring trails behind it', () => {
    const { g, at } = game();
    at[1] = { x: 0, y: 5, z: 6 };
    g.place(1, at[1], 0);
    fly(g, at, 1, { x: 0, y: 5, z: -40 });
    const s0 = g.players[1].score;
    wait(g, at, 5);
    expect(g.players[1].score - s0).toBeCloseTo(5 * PASS.perSecond, 1);
    expect(g.players[0].score).toBe(0);
    // trailing 2.5 m behind it (it flew north, so behind is south)
    expect(g.ring.c.z - at[1].z).toBeCloseTo(TAG.behind, 1);
    expect(g.ring.n.z).toBeLessThan(-0.99);
  });

  it('can be taken from the holder, but not in the first 2 s after it was taken', () => {
    const { g, at } = game();
    at[1] = { x: 0, y: 5, z: 6 };
    g.place(1, at[1], 0);
    fly(g, at, 1, { x: 0, y: 5, z: -5 });
    expect(g.holder).toBe(1);
    g.takeEvents();
    // right away, through the ring behind it: protected
    const ring = { ...g.ring.c };
    at[2] = { x: ring.x, y: ring.y, z: ring.z + 3 };
    g.place(2, at[2], 0);
    fly(g, at, 2, { x: ring.x, y: ring.y, z: ring.z - 1.5 }, 10);
    expect(g.holder).toBe(1);
    // after the protection, through it again: taken
    at[2] = { x: ring.x, y: ring.y, z: ring.z + 3 };
    g.place(2, at[2], 0);
    wait(g, at, PASS.protect);
    fly(g, at, 2, { x: ring.x, y: ring.y, z: ring.z - 1.5 }, 10);
    expect(g.holder).toBe(2);
    expect(g.takeEvents()).toContainEqual({ kind: 'take', by: 2, from: 1 });
    expect(g.players[1].lost).toBe(1);
  });

  it('a crashing holder drops the ring where it was; a crashed quad can\'t take it; anyone flying can', () => {
    const { g, at } = game();
    at[1] = { x: 0, y: 5, z: 6 };
    g.place(1, at[1], 0);
    fly(g, at, 1, { x: 0, y: 5, z: -10 });
    wait(g, at, PASS.protect);
    const where = { ...g.ring.c };
    g.setDown(1, true);
    expect(g.holder).toBe(-1);
    expect(g.takeEvents()).toContainEqual({ kind: 'drop', of: 1, back: false });
    const s = g.players[1].score;
    wait(g, at, 3);
    // the dropped ring stays put, and nobody scores
    expect(g.ring.c).toEqual(where);
    expect(g.players[1].score).toBe(s);
    expect(g.ring.n.y).toBe(0);
    // a crashed quad going through: nothing
    g.setDown(0, true);
    at[0] = { x: where.x, y: where.y, z: where.z + 3 };
    g.place(0, at[0], 0);
    fly(g, at, 0, { x: where.x, y: where.y, z: where.z - 3 });
    expect(g.holder).toBe(-1);
    // flying again: takes it
    g.setDown(0, false);
    fly(g, at, 0, { x: where.x, y: where.y, z: where.z + 3 });
    expect(g.holder).toBe(0);
  });

  // a house north of z = -20
  const house = (p: Vec3): boolean => p.z < -20;
  /** Quad 1 takes the ring and stops at `z`. */
  const taken = (z: number): { g: PassRing; at: Vec3[] } => {
    const { g, at } = game(3, house);
    at[1] = { x: 0, y: 5, z: 6 };
    g.place(1, at[1], 0);
    fly(g, at, 1, { x: 0, y: 5, z });
    expect(g.holder).toBe(1);
    g.takeEvents();
    return { g, at };
  };

  it('a holder indoors scores for 3 s more, then not until it is out again', () => {
    const { g, at } = taken(-19);
    const s0 = g.players[1].score;
    fly(g, at, 1, { x: 0, y: 5, z: -25 });
    wait(g, at, PASS.indoors - 1);
    expect(g.hiding).toBe(false);
    wait(g, at, 3);
    expect(g.hiding).toBe(true);
    const s1 = g.players[1].score;
    expect(s1 - s0).toBeGreaterThan(PASS.indoors - 0.1);
    expect(s1 - s0).toBeLessThan(PASS.indoors + 0.2);
    // in the doorway with the ring still in the room behind it: nobody can get at it, so no points
    fly(g, at, 1, { x: 0, y: 5, z: -19.5 });
    wait(g, at, 2);
    expect(g.hiding).toBe(true);
    expect(g.players[1].score).toBe(s1);
    // out for a moment: it scores there, but has not got its 3 s indoors back
    fly(g, at, 1, { x: 0, y: 5, z: -17 });
    const s2 = g.players[1].score;
    wait(g, at, 0.5);
    expect(g.hiding).toBe(false);
    expect(g.players[1].score - s2).toBeCloseTo(0.5, 1);
    fly(g, at, 1, { x: 0, y: 5, z: -25 });
    wait(g, at, 2);
    expect(g.hiding).toBe(true);
    expect(g.players[1].score - s2).toBeLessThan(2);
  });

  it('a holder who hides indoors loses the ring in the end: a lead cannot be sat out in a cellar', () => {
    const { g, at } = taken(-25);
    wait(g, at, PASS.indoors + PASS.hide - 2);
    expect(g.holder).toBe(1);
    wait(g, at, 3);
    expect(g.holder).toBe(-1);
    expect(g.takeEvents()).toContainEqual({ kind: 'drop', of: 1, back: true });
    expect(g.ring).toEqual(START);
    const s = g.players[1].score;
    wait(g, at, 5);
    expect(g.players[1].score).toBe(s);
  });

  it('a ring dropped indoors goes back to where it floats at the start, for anyone to take', () => {
    const { g, at } = taken(-30);
    g.setDown(1, true);
    expect(g.takeEvents()).toContainEqual({ kind: 'drop', of: 1, back: true });
    expect(g.ring).toEqual(START);
    at[0] = { x: 0, y: 5, z: 6 };
    g.place(0, at[0], 0);
    fly(g, at, 0, { x: 0, y: 5, z: -6 });
    expect(g.holder).toBe(0);
    expect(g.hiding).toBe(false);
  });

  it('ends after 5 minutes; most seconds held wins', () => {
    const { g, at } = game();
    at[2] = { x: 0, y: 5, z: 6 };
    g.place(2, at[2], 0);
    fly(g, at, 2, { x: 0, y: 5, z: -10 });
    wait(g, at, PASS.roundTime);
    expect(g.phase).toBe('finished');
    expect(g.takeEvents()).toContainEqual({ kind: 'finish' });
    expect(g.standings()[0]).toBe(2);
    expect(g.players[2].score).toBeGreaterThan(PASS.roundTime - 5);
    const s = g.players[2].score;
    wait(g, at, 2);
    expect(g.players[2].score).toBe(s);
  });

  it('nothing counts before GO', () => {
    const g = new PassRing(['a', 'b'], START);
    const at = [
      { x: 0, y: 5, z: 6 },
      { x: 10, y: 5, z: 6 },
    ];
    g.place(0, at[0], 0);
    g.place(1, at[1], 0);
    fly(g, at, 0, { x: 0, y: 5, z: -6 });
    expect(g.holder).toBe(-1);
    expect(g.phase).toBe('waiting');
  });
});
