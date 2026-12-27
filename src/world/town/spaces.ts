import type { Opening, Room, Wall } from './roomKit';
import type { Rect } from './rects';
import type { P2 } from './rooms';

/**
 * From the walls inside a storey to its rooms: each room as the ring of its
 * corners and the faces of wall round it, whatever its shape (an L round a
 * bathroom, a stub of wall by the stairs).
 */

/** A way through an inner wall: an arch, a door with a leaf, or nothing but an edge. */
export interface InnerHole extends Opening {
  kind: 'arch' | 'door';
  /** A door's leaf: the end it hangs on (-1 low, 1 high along the wall), and the side it opens to (-1 low, 1 high across it). */
  leaf?: readonly [-1 | 1, -1 | 1];
}

/** A wall inside a house: along a at one b, or along b at one a. `at` is its low face. */
export interface InnerWall {
  along: 'a' | 'b';
  at: number;
  thick: number;
  from: number;
  to: number;
  holes: InnerHole[];
}

/** One straight face of wall round a room: which way it looks (as a room's own F, B, L, R), and from where to where. */
export interface Side {
  wall: Wall;
  /** Its line: b for F and B, a for L and R. */
  at: number;
  s0: number;
  s1: number;
}

export interface Space {
  /** Corners in order, the room on the left as you walk; the first is an ordinary inside corner. */
  ring: P2[];
  /** Side i runs from corner i to corner i + 1. */
  sides: Side[];
  box: Rect;
  /** Parts of the box that are not this room (s along a, t along b). */
  not: Rect[];
}

const same = (p: number, q: number): boolean => Math.abs(p - q) < 1e-6;

/** The rooms left inside `area` (s along a, t along b) by the walls standing in it. */
export function spacesOf(area: Rect, walls: readonly InnerWall[]): Space[] {
  const solid = walls.map((w): Rect => (w.along === 'a' ? { s0: w.from, s1: w.to, t0: w.at, t1: w.at + w.thick } : { s0: w.at, s1: w.at + w.thick, t0: w.from, t1: w.to }));
  const lines = (vals: number[], lo: number, hi: number): number[] => [...vals.filter((v) => v > lo + 1e-6 && v < hi - 1e-6), lo, hi].sort((p, q) => p - q).filter((v, i, l) => !i || !same(v, l[i - 1]));
  const as = lines(solid.flatMap((r) => [r.s0, r.s1]), area.s0, area.s1);
  const bs = lines(solid.flatMap((r) => [r.t0, r.t1]), area.t0, area.t1);
  const [n, m] = [as.length - 1, bs.length - 1];
  const id: number[] = Array.from({ length: n * m }, (_, k) => {
    const [a, b] = [(as[k % n] + as[(k % n) + 1]) / 2, (bs[Math.floor(k / n)] + bs[Math.floor(k / n) + 1]) / 2];
    return solid.some((r) => a > r.s0 && a < r.s1 && b > r.t0 && b < r.t1) ? -1 : 0;
  });
  const spaces: Space[] = [];
  const at = (i: number, j: number): number => (i < 0 || j < 0 || i >= n || j >= m ? -1 : id[j * n + i]);
  for (let k = 0; k < id.length; k++) {
    if (id[k]) continue;
    const me = spaces.length + 1;
    const cells: P2[] = [];
    const todo: P2[] = [[k % n, Math.floor(k / n)]];
    while (todo.length) {
      const [i, j] = todo.pop() as P2;
      if (at(i, j)) continue;
      id[j * n + i] = me;
      cells.push([i, j]);
      todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    spaces.push(outline(cells, as, bs, (i, j) => at(i, j) === me));
  }
  return spaces;
}

function outline(cells: readonly P2[], as: number[], bs: number[], mine: (i: number, j: number) => boolean): Space {
  // every edge of a cell with nothing of the room beyond it, the room on its left
  const next = new Map<string, P2>();
  const key = (i: number, j: number): string => `${i},${j}`;
  for (const [i, j] of cells) {
    if (!mine(i, j - 1)) next.set(key(i, j), [i + 1, j]);
    if (!mine(i + 1, j)) next.set(key(i + 1, j), [i + 1, j + 1]);
    if (!mine(i, j + 1)) next.set(key(i + 1, j + 1), [i, j + 1]);
    if (!mine(i - 1, j)) next.set(key(i, j + 1), [i, j]);
  }
  const start = [...next.keys()][0];
  let ring: P2[] = [];
  let at = start;
  do {
    const [i, j] = at.split(',').map(Number);
    ring.push([as[i], bs[j]]);
    at = key(...(next.get(at) as P2));
  } while (at !== start);
  if (ring.length !== next.size) throw new Error('a room goes round a wall that stands free');
  const turn = (l: readonly P2[], i: number): number => {
    const [p, q, r] = [l[(i - 1 + l.length) % l.length], l[i], l[(i + 1) % l.length]];
    return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
  };
  ring = ring.filter((_, i) => Math.abs(turn(ring, i)) > 1e-9);
  const first = ring.findIndex((_, i) => turn(ring, i) > 0);
  ring = [...ring.slice(first), ...ring.slice(0, first)];
  const sides = ring.map((p, i): Side => {
    const q = ring[(i + 1) % ring.length];
    return same(p[1], q[1]) ? { wall: q[0] > p[0] ? 'F' : 'B', at: p[1], s0: Math.min(p[0], q[0]), s1: Math.max(p[0], q[0]) } : { wall: q[1] > p[1] ? 'R' : 'L', at: p[0], s0: Math.min(p[1], q[1]), s1: Math.max(p[1], q[1]) };
  });
  const box = { s0: Math.min(...ring.map((p) => p[0])), s1: Math.max(...ring.map((p) => p[0])), t0: Math.min(...ring.map((p) => p[1])), t1: Math.max(...ring.map((p) => p[1])) };
  const not: Rect[] = [];
  for (let j = 0; j + 1 < bs.length; j++) for (let i = 0; i + 1 < as.length; i++) if (!mine(i, j) && as[i] >= box.s0 - 1e-6 && as[i + 1] <= box.s1 + 1e-6 && bs[j] >= box.t0 - 1e-6 && bs[j + 1] <= box.t1 + 1e-6) not.push({ s0: as[i], s1: as[i + 1], t0: bs[j], t1: bs[j + 1] });
  return { ring, sides, box, not };
}

/** Is (a, b) in this room? */
export function within(s: Space, [a, b]: P2): boolean {
  const on = (r: Rect): boolean => a > r.s0 && a < r.s1 && b > r.t0 && b < r.t1;
  return on(s.box) && !s.not.some(on);
}

/** A side as a room of its own, for drawing on (roomKit.ts asks a room for the plane and the ends of its wall). */
export function sideRoom(s: Side, y0: number, y1: number): Room {
  switch (s.wall) {
    case 'F':
      return { a0: s.s0, a1: s.s1, b0: s.at, b1: s.at + 1, y0, y1 };
    case 'B':
      return { a0: s.s0, a1: s.s1, b0: s.at - 1, b1: s.at, y0, y1 };
    case 'L':
      return { a0: s.at, a1: s.at + 1, b0: s.s0, b1: s.s1, y0, y1 };
    default:
      return { a0: s.at - 1, a1: s.at, b0: s.s0, b1: s.s1, y0, y1 };
  }
}
