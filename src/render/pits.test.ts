import { describe, expect, it } from 'vitest';
import { CollisionWorld, type Contact } from '../world/collision';
import { type Pad, Terrain } from '../world/terrain';
import { buildChunk, chunkIndex, cellsOf } from './terrainChunk';

const yaw = 0.4;
const T = { x: 60, z: -2, cos: Math.cos(yaw), sin: Math.sin(yaw) };
const PIT = { x0: -4.2, z0: -3.1, x1: 5.3, z1: 2.4, y: -2 };
const pad = (pits?: Pad['pits']): Pad => ({ x0: -8, z0: -8, x1: 8, z1: 8, y: 1, blend: 6, turn: T, pits });
const flat = new Terrain(7, [pad()]);
const dug = new Terrain(7, [pad([PIT])]);
const place = (x: number, z: number): [number, number] => [T.x + x * T.cos + z * T.sin, T.z - x * T.sin + z * T.cos];
const local = (x: number, z: number): [number, number] => [(x - T.x) * T.cos - (z - T.z) * T.sin, (x - T.x) * T.sin + (z - T.z) * T.cos];

/** Area seen from above, and every triangle's middle. */
function measure(land: Terrain, x0: number, z0: number, size: number) {
  const d = buildChunk(land, x0, z0, size);
  const index = d.index ?? chunkIndex(cellsOf(size));
  let area = 0;
  const inside: number[] = [];
  const edges = new Map<string, number>();
  for (let i = 0; i < index.length; i += 3) {
    const p = [0, 1, 2].map((k) => local(d.positions[index[i + k] * 3], d.positions[index[i + k] * 3 + 2]));
    area += Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2;
    const [mx, mz] = [0, 1].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3);
    if (mx > PIT.x0 && mx < PIT.x1 && mz > PIT.z0 && mz < PIT.z1) inside.push(i);
    for (let k = 0; k < 3; k++) {
      const [u, v] = [index[i + k], index[i + ((k + 1) % 3)]];
      const key = u < v ? `${u},${v}` : `${v},${u}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  return { d, index, area, inside, edges };
}

describe('holes dug for cellars', () => {
  // (the hole lies across x = 64, where two pieces of land meet with their skirts)
  for (const [x0, z0, size] of [[0, -64, 64], [64, -64, 64], [0, 0, 64], [64, 0, 64], [0, -128, 128], [0, -1024, 1024]]) {
    it(`is cut exactly out of the piece of land at ${x0}, ${z0}, ${size} m wide`, () => {
      const before = measure(flat, x0, z0, size);
      const after = measure(dug, x0, z0, size);
      expect(after.inside).toHaveLength(0);
      for (const v of after.index) expect(v).toBeLessThan(after.d.positions.length / 3);
      for (const a of [after.d.positions, after.d.normals, after.d.colours, after.d.band]) expect(a.every(Number.isFinite)).toBe(true);
      // what is gone is no more than the hole
      const gone = before.area - after.area;
      expect(gone).toBeGreaterThanOrEqual(-1e-3);
    });
  }

  it('takes away the hole and nothing else', () => {
    const pieces: [number, number][] = [[0, -64], [64, -64], [0, 0], [64, 0]];
    const grid = (land: Terrain): number => {
      let sum = 0;
      for (const [x0, z0] of pieces) {
        const m = measure(land, x0, z0, 64);
        // only the level ground of the plot: stones and their ledges elsewhere lie over it twice
        for (let i = 0; i < m.index.length; i += 3) {
          const q = [0, 1, 2].map((k) => local(m.d.positions[m.index[i + k] * 3], m.d.positions[m.index[i + k] * 3 + 2]));
          if (q.some(([x, z]) => Math.abs(x) > 7.9 || Math.abs(z) > 7.9)) continue;
          sum += Math.abs((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2;
        }
      }
      return sum;
    };
    expect(grid(flat) - grid(dug)).toBeCloseTo((PIT.x1 - PIT.x0) * (PIT.z1 - PIT.z0), 1);
  });

  it('leaves no open edges but the hole and the ones that were there', () => {
    for (const [x0, size] of [[0, 64], [0, 128]]) {
      const open = (m: ReturnType<typeof measure>): string[] => [...m.edges].filter(([, n]) => n === 1).map(([k]) => k);
      const before = new Set(open(measure(flat, x0, -size, size)));
      const m = measure(dug, x0, -size, size);
      for (const key of open(m)) {
        if (before.has(key)) continue;
        const [u, v] = key.split(',').map(Number);
        const mid = local((m.d.positions[u * 3] + m.d.positions[v * 3]) / 2, (m.d.positions[u * 3 + 2] + m.d.positions[v * 3 + 2]) / 2);
        const off = Math.min(Math.abs(mid[0] - PIT.x0), Math.abs(mid[0] - PIT.x1), Math.abs(mid[1] - PIT.z0), Math.abs(mid[1] - PIT.z1));
        const [wx] = [(m.d.positions[u * 3] + m.d.positions[v * 3]) / 2];
        const border = Math.min(Math.abs(wx - x0), Math.abs(wx - x0 - size), Math.abs((m.d.positions[u * 3 + 2] + m.d.positions[v * 3 + 2]) / 2));
        expect(Math.min(off, border), `open edge ${key} at ${mid}`).toBeLessThan(2e-3);
      }
    }
  });

  it('has no ground in it: only what is built there stops you', () => {
    const w = new CollisionWorld([], 0, 8, dug);
    const out: Contact[] = [];
    const at = (x: number, y: number, z: number) => {
      const [wx, wz] = place(x, z);
      return { x: wx, y, z: wz };
    };
    expect(w.sphereContacts(at(0, -1, 0), 0.11, out)).toBe(0);
    expect(w.sphereContacts(at(7, -1, 0), 0.11, out)).toBe(1); // solid ground beside it
    expect(w.sphereContacts(at(7, 1.05, 0), 0.11, out)).toBe(1);
    const p = at(0, 0, 0);
    expect(w.groundAt(p.x, p.z)).toBe(PIT.y);
    expect(w.floorBelow({ ...p, y: 3 }, 0.11)).toBeCloseTo(PIT.y + 0.11, 2);
    // the land's own height is the same as before, so nothing else in the village moves
    expect(dug.height(p.x, p.z)).toBe(flat.height(p.x, p.z));
    expect(dug.surface(p.x, p.z)).toBe(flat.surface(p.x, p.z));
  });
});
