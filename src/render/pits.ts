import type { PlacedPit } from '../world/terrain';
import type { ChunkData } from './terrainChunk';

/** How many numbers each corner has in each list. */
const SIZES = { positions: 3, normals: 3, colours: 3, ground: 2, laid: 3, band: 4 } as const;
type List = keyof typeof SIZES;
const LISTS = Object.keys(SIZES) as List[];

/** Two points closer than this along a cut are the same, metres. */
const NEAR = 1e-5;

/**
 * Cuts the holes dug for cellars out of a piece of land, exactly along their
 * edges: every triangle over a hole (ground, skirt or terrace wall) is cut
 * along the hole's four sides and the part inside dropped. Triangles beside a
 * cut one get the new corners along their shared edge too, so no hairline
 * gaps open between them.
 */
export function digPits(data: ChunkData, pits: readonly PlacedPit[], commonIndex: () => Uint32Array): ChunkData {
  const box = bounds(data.positions);
  const here = pits.filter((pit) => {
    const [x0, z0, x1, z1] = pitBounds(pit);
    return x1 > box[0] && z1 > box[1] && x0 < box[2] && z0 < box[3];
  });
  if (!here.length) return data;

  let count = data.positions.length / 3;
  const added: Record<List, number[]> = { positions: [], normals: [], colours: [], ground: [], laid: [], band: [] };
  const read = (list: List, v: number, k: number): number => {
    const at = v * SIZES[list] + k;
    const own = data[list];
    return at < own.length ? own[at] : added[list][at - own.length];
  };
  /** A new corner between two others (t from u to v), everything about it in between. */
  const between = (u: number, v: number, t: number): number => {
    for (const list of LISTS) {
      for (let k = 0; k < SIZES[list]; k++) {
        const a = read(list, u, k);
        added[list].push(a + (read(list, v, k) - a) * t);
      }
    }
    return count++;
  };

  let triangles: number[] = Array.from(data.index ?? commonIndex());
  for (const pit of here) {
    const t = pit.turn;
    const local = (v: number): [number, number] => {
      const dx = read('positions', v, 0) - (t?.x ?? 0);
      const dz = read('positions', v, 2) - (t?.z ?? 0);
      return t ? [dx * t.cos - dz * t.sin, dx * t.sin + dz * t.cos] : [dx, dz];
    };
    const spots = new Map<number, [number, number]>();
    const at = (v: number): [number, number] => {
      let p = spots.get(v);
      if (!p) spots.set(v, (p = local(v)));
      return p;
    };
    /** Each edge that was cut, and the corner made there. */
    const cuts = new Map<string, number>();
    const edge = (u: number, v: number): string => (u < v ? `${u},${v}` : `${v},${u}`);
    const lines: [0 | 1, number][] = [[0, pit.x0], [0, pit.x1], [1, pit.z0], [1, pit.z1]];
    const [x0, z0, x1, z1] = pitBounds(pit);

    const cut = (corners: number[], [axis, c]: [0 | 1, number]): number[][] => {
      const side = corners.map((v) => {
        const d = at(v)[axis] - c;
        return Math.abs(d) < NEAR ? 0 : Math.sign(d);
      });
      if (!side.includes(1) || !side.includes(-1)) return [corners];
      const parts: [number[], number[]] = [[], []];
      corners.forEach((v, i) => {
        const j = (i + 1) % corners.length;
        if (side[i] <= 0) parts[0].push(v);
        if (side[i] >= 0) parts[1].push(v);
        if (side[i] * side[j] >= 0) return;
        const w = corners[j];
        const key = edge(v, w);
        let made = cuts.get(key);
        if (made === undefined) {
          // (always worked out from the same end, so both triangles agree)
          const [a, b] = v < w ? [v, w] : [w, v];
          const [da, db] = [at(a)[axis] - c, at(b)[axis] - c];
          made = between(a, b, da / (da - db));
          cuts.set(key, made);
        }
        parts[0].push(made);
        parts[1].push(made);
      });
      return parts.filter((p) => p.length > 2);
    };

    const kept: number[] = [];
    const whole: [number, number, number][] = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const tri: [number, number, number] = [triangles[i], triangles[i + 1], triangles[i + 2]];
      const xs = tri.map((v) => read('positions', v, 0));
      const zs = tri.map((v) => read('positions', v, 2));
      // (a cut triangle's neighbours are within a square of the hole)
      const wide = Math.max(4, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
      if (Math.max(...xs) < x0 - wide || Math.min(...xs) > x1 + wide || Math.max(...zs) < z0 - wide || Math.min(...zs) > z1 + wide) {
        kept.push(...tri);
        continue;
      }
      if (!touches(tri.map(at), pit)) {
        whole.push(tri);
        continue;
      }
      let parts: number[][] = [tri];
      for (const line of lines) parts = parts.flatMap((p) => cut(p, line));
      for (const p of parts) {
        const mx = p.reduce((s, v) => s + at(v)[0], 0) / p.length;
        const mz = p.reduce((s, v) => s + at(v)[1], 0) / p.length;
        if (mx > pit.x0 && mx < pit.x1 && mz > pit.z0 && mz < pit.z1) continue;
        for (let k = 1; k + 1 < p.length; k++) kept.push(p[0], p[k], p[k + 1]);
      }
    }
    // the ones beside a cut edge take over its new corners
    const along = (u: number, v: number): number[] => {
      const w = cuts.get(edge(u, v));
      return w === undefined ? [u] : [...along(u, w), ...along(w, v)];
    };
    for (const tri of whole) {
      const ring = tri.flatMap((v, k) => along(v, tri[(k + 1) % 3]));
      if (ring.length === 3) {
        kept.push(...tri);
        continue;
      }
      const middle = between(between(tri[0], tri[1], 0.5), tri[2], 1 / 3);
      ring.forEach((v, k) => kept.push(middle, v, ring[(k + 1) % ring.length]));
    }
    triangles = kept;
  }

  const join = (list: List): Float32Array => {
    const out = new Float32Array(count * SIZES[list]);
    out.set(data[list]);
    out.set(added[list], data[list].length);
    return out;
  };
  return {
    positions: join('positions'),
    normals: join('normals'),
    colours: join('colours'),
    ground: join('ground'),
    laid: join('laid'),
    band: join('band'),
    index: new Uint32Array(triangles),
  };
}

function bounds(p: Float32Array): [number, number, number, number] {
  const out: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    out[0] = Math.min(out[0], p[i]);
    out[1] = Math.min(out[1], p[i + 2]);
    out[2] = Math.max(out[2], p[i]);
    out[3] = Math.max(out[3], p[i + 2]);
  }
  return out;
}

/** The upright world box round a hole: x0, z0, x1, z1. */
function pitBounds(pit: PlacedPit): [number, number, number, number] {
  const t = pit.turn;
  const xs: number[] = [];
  const zs: number[] = [];
  for (const lx of [pit.x0, pit.x1]) {
    for (const lz of [pit.z0, pit.z1]) {
      xs.push(t ? t.x + lx * t.cos + lz * t.sin : lx);
      zs.push(t ? t.z - lx * t.sin + lz * t.cos : lz);
    }
  }
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

/** Does a triangle (or, seen from above, the line of an upright one) reach into the hole? */
function touches(p: [number, number][], pit: PlacedPit): boolean {
  const xs = p.map((q) => q[0]);
  const zs = p.map((q) => q[1]);
  if (Math.max(...xs) <= pit.x0 + NEAR || Math.min(...xs) >= pit.x1 - NEAR || Math.max(...zs) <= pit.z0 + NEAR || Math.min(...zs) >= pit.z1 - NEAR) return false;
  const corners = [[pit.x0, pit.z0], [pit.x1, pit.z0], [pit.x1, pit.z1], [pit.x0, pit.z1]];
  for (let k = 0; k < 3; k++) {
    const [a, b] = [p[k], p[(k + 1) % 3]];
    const [nx, nz] = [b[1] - a[1], a[0] - b[0]];
    const l = Math.hypot(nx, nz);
    if (l < NEAR) continue;
    const side = (q: readonly number[]): number => ((q[0] - a[0]) * nx + (q[1] - a[1]) * nz) / l;
    const own = p.map(side);
    const his = corners.map(side);
    if (Math.max(...his) <= Math.min(...own) + NEAR || Math.min(...his) >= Math.max(...own) - NEAR) return false;
  }
  return true;
}
