import { describe, expect, it } from 'vitest';
import { hintWay } from './hintWay';

type V = { x: number; y: number; z: number };
const v = (x: number, z: number): V => ({ x, y: 1, z });

describe("the hint's way in", () => {
  // a house from z 0 to -10 with a door at x 0; the balloon hangs in the far corner
  const way = [v(0, 3), v(0, -3), v(6, -8)];
  const clear = (a: V, b: V): boolean => {
    if (a.z > 0 === b.z > 0) return true;
    const k = a.z / (a.z - b.z);
    return Math.abs(a.x + (b.x - a.x) * k) < 0.5;
  };

  it('goes in through the door, never through the wall', () => {
    expect(hintWay(v(6, 4), way, clear)).toEqual({ line: [v(6, 4), ...way], seen: true });
  });

  it('skips the part of the way that is behind you already', () => {
    expect(hintWay(v(0, 1), way, clear).line).toEqual([v(0, 1), way[1], way[2]]);
    expect(hintWay(v(1, -5), way, clear).line).toEqual([v(1, -5), way[2]]);
  });

  it('goes to where the way starts from far off, or when nothing of it can be reached', () => {
    expect(hintWay(v(0, 90), way, clear)).toEqual({ line: [v(0, 90), ...way], seen: false });
    expect(hintWay(v(3, 5), way, () => false)).toEqual({ line: [v(3, 5), ...way], seen: false });
  });
});
