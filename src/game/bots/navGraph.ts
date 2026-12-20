/**
 * The bots' map of the village: waypoints over the streets and the roofs
 * (a low layer and a high layer on a grid), joined where a quad can fly
 * straight from one to the other without touching a wall, a tree's leaves
 * or a wire. Made once by a generator and kept in public/missions/nav.json;
 * the tests check it against the town.
 */
type V = { x: number; y: number; z: number };

export interface NavData {
  /** Grid spacing, m. */
  cell: number;
  /** Waypoints, [x, y, z] each. */
  nodes: [number, number, number][];
  /** For each waypoint, the waypoints it joins. */
  links: number[][];
}

export class NavGraph {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly links: number[][];
  readonly n: number;
  private readonly cells = new Map<number, number[]>();
  private readonly cellSize: number;

  constructor(data: NavData) {
    this.n = data.nodes.length;
    this.x = Float32Array.from(data.nodes, (p) => p[0]);
    this.y = Float32Array.from(data.nodes, (p) => p[1]);
    this.z = Float32Array.from(data.nodes, (p) => p[2]);
    this.links = data.links;
    this.cellSize = data.cell * 2;
    for (let i = 0; i < this.n; i++) {
      const k = this.key(this.x[i], this.z[i]);
      let list = this.cells.get(k);
      if (!list) this.cells.set(k, (list = []));
      list.push(i);
    }
  }

  private key(x: number, z: number): number {
    return (Math.floor(x / this.cellSize) + 2048) * 4096 + (Math.floor(z / this.cellSize) + 2048);
  }

  point(i: number): V {
    return { x: this.x[i], y: this.y[i], z: this.z[i] };
  }

  dist(i: number, p: V): number {
    return Math.hypot(this.x[i] - p.x, this.y[i] - p.y, this.z[i] - p.z);
  }

  /**
   * The nearest waypoints to p (up to `count`, nearest first), looking in a
   * widening square until something is found. `ok` can reject ones (e.g.
   * not in sight).
   */
  nearest(p: V, count = 1, ok?: (i: number) => boolean): number[] {
    const cx = Math.floor(p.x / this.cellSize);
    const cz = Math.floor(p.z / this.cellSize);
    const found: { i: number; d: number }[] = [];
    for (let r = 0; r < 40; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const list = this.cells.get((cx + dx + 2048) * 4096 + (cz + dz + 2048));
          if (!list) continue;
          for (const i of list) if (!ok || ok(i)) found.push({ i, d: this.dist(i, p) });
        }
      }
      // one more ring after the first finds, so nothing nearer is missed
      if (found.length >= count && r > 0) {
        const ringEdge = (r - 0.5) * this.cellSize;
        found.sort((a, b) => a.d - b.d);
        if (found[count - 1].d <= ringEdge || r > 3) return found.slice(0, count).map((f) => f.i);
      }
    }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, count).map((f) => f.i);
  }

  /** Shortest way from waypoint a to waypoint b (A*), as waypoint indices; [] if there is none. */
  path(a: number, b: number, maxNodes = 4000): number[] {
    if (a === b) return [a];
    const g = new Map<number, number>([[a, 0]]);
    const from = new Map<number, number>();
    const open: { i: number; f: number }[] = [{ i: a, f: this.h(a, b) }];
    const closed = new Set<number>();
    while (open.length && closed.size < maxNodes) {
      // the open list is small: a plain search for the best is fast enough
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (open[k].f < open[bi].f) bi = k;
      const { i } = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      if (i === b) {
        const out = [b];
        let c = b;
        while (from.has(c)) {
          c = from.get(c) as number;
          out.push(c);
        }
        return out.reverse();
      }
      if (closed.has(i)) continue;
      closed.add(i);
      const gi = g.get(i) as number;
      for (const j of this.links[i]) {
        if (closed.has(j)) continue;
        // climbing costs a little more than flying level
        const step = Math.hypot(this.x[j] - this.x[i], (this.y[j] - this.y[i]) * 1.3, this.z[j] - this.z[i]);
        const gj = gi + step;
        if (gj < (g.get(j) ?? Infinity)) {
          g.set(j, gj);
          from.set(j, i);
          open.push({ i: j, f: gj + this.h(j, b) });
        }
      }
    }
    return [];
  }

  private h(i: number, b: number): number {
    return Math.hypot(this.x[i] - this.x[b], this.y[i] - this.y[b], this.z[i] - this.z[b]);
  }
}
