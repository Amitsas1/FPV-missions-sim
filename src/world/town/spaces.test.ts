import { describe, expect, it } from 'vitest';
import { type InnerWall, spacesOf, within } from './spaces';

const wall = (along: 'a' | 'b', at: number, from: number, to: number): InnerWall => ({ along, at, thick: 0.1, from, to, holes: [] });
const area = (p: { ring: (readonly [number, number])[] }): number => p.ring.reduce((sum, [a, b], i) => sum + (a * p.ring[(i + 1) % p.ring.length][1] - p.ring[(i + 1) % p.ring.length][0] * b) / 2, 0);

describe('rooms from walls', () => {
  it('is one room without walls, its sides facing in', () => {
    const [r, ...more] = spacesOf({ s0: 0, s1: 4, t0: 1, t1: 4 }, []);
    expect(more).toHaveLength(0);
    expect(area(r)).toBeCloseTo(12);
    expect(r.sides.map((s) => [s.wall, s.at])).toEqual(expect.arrayContaining([['F', 1], ['B', 4], ['L', 0], ['R', 4]]));
  });

  it('makes an L of the hall round a room in its corner', () => {
    const rooms = spacesOf({ s0: 0, s1: 6, t0: 0, t1: 5 }, [wall('a', 2, 3, 6), wall('b', 3, 2.1, 5)]);
    expect(rooms).toHaveLength(2);
    const hall = rooms.find((r) => within(r, [1, 1])) as (typeof rooms)[number];
    expect(hall.ring).toHaveLength(6);
    expect(area(hall)).toBeCloseTo(6 * 5 - 3 * 3);
    expect(within(hall, [5, 4])).toBe(false);
    // the walk starts at an ordinary corner, so mouldings can start there
    const [p, q, z] = [hall.ring[5], hall.ring[0], hall.ring[1]];
    expect((q[0] - p[0]) * (z[1] - q[1]) - (q[1] - p[1]) * (z[0] - q[0])).toBeGreaterThan(0);
  });

  it('goes round the end of a wall that stops short', () => {
    const [r, ...more] = spacesOf({ s0: 0, s1: 6, t0: 0, t1: 5 }, [wall('b', 3, 2, 5)]);
    expect(more).toHaveLength(0);
    expect(r.ring).toHaveLength(8);
    expect(r.sides.filter((s) => s.wall === 'B' && s.at === 2)).toHaveLength(1);
  });
});
