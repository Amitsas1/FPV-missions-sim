import { TERRAIN, WALL_LINE, type Terrain } from '../world/terrain';

/**
 * The dry-stone walls that hold up the terraces near the camera, as strips
 * that follow the terrace lines: a face leaning slightly into the hill, a
 * row of capstones, and a ledge of grass behind them that covers the raw
 * edge of the ground's grid. Plain arrays, built by the land worker.
 */
export interface WallStrips {
  positions: number[];
  normals: number[];
  /** Along the wall and up it, metres, for the stones; the third is 1 on stone, 0 on the grass ledge. */
  laid: number[];
  index: number[];
}

/** The ground's 1 m grid is tucked down this far behind a wall's face, so none of its triangles poke through. */
export const TUCK = 1.5;
/** How far past a wall's end its ledge runs on, over the corners tucked away beside it. */
const SIDE = TUCK + 0.7;
const H = TERRAIN.terraceStep;

/** A steady, made-up number from -1 to 1 for a spot on the map. */
const luck = (x: number, z: number, i: number): number => {
  const s = Math.sin(x * 12.9898 + z * 78.233 + i * 37.719) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

/** The walls within the square from (x0, z0), `size` metres wide. */
export function terraceWalls(land: Terrain, x0: number, z0: number, size: number): WallStrips {
  const out: WallStrips = { positions: [], normals: [], laid: [], index: [] };
  // (a wall that runs on in the next square has no end here)
  const inner = (x: number, z: number): boolean => Math.min(x - x0, x0 + size - x, z - z0, z0 + size - z) > 0.05;
  trace(x0, z0, size, 2, (x, z) => land.eased(x, z) / H - WALL_LINE, (line) => strip(land, line, terraceAt, out, inner));
  // round the plots and along the roads: first where they are cut into the hill, then where they stand above it
  // (only the line where the value is 0 matters, so it is made too small to reach any other whole number)
  for (const fill of [false, true]) {
    const level = fill ? TERRAIN.fill : 0;
    trace(x0, z0, size, 1, (x, z) => Math.min(land.gap(x, z), 40) / 100 - level / 100, (line) => strip(land, line, fill ? fillAt : cutAt, out, inner));
  }
  return out;
}

/** Follows the lines where `value` is a whole number across the square, as rows of points. */
function trace(
  x0: number,
  z0: number,
  size: number,
  cell: number,
  value: (x: number, z: number) => number,
  found: (line: { x: number; z: number }[]) => void,
): void {
  const n = size / cell;
  const v = new Float64Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v[j * (n + 1) + i] = value(x0 + i * cell, z0 + j * cell);
  // the square is split into triangles; each line crossing one gives a piece of wall
  type End = { id: number; x: number; z: number };
  const pieces: [End, End][] = [];
  const corner = (c: number): [number, number] => [x0 + (c % (n + 1)) * cell, z0 + Math.floor(c / (n + 1)) * cell];
  const crossing = (a: number, b: number, level: number): End => {
    if (a > b) [a, b] = [b, a];
    const [ax, az] = corner(a);
    const [bx, bz] = corner(b);
    let lo = 0;
    let hi = 1;
    let t = (level - v[a]) / (v[b] - v[a]);
    // one step closer to the true line than a straight guess
    const at = value(ax + (bx - ax) * t, az + (bz - az) * t);
    if (at < level === v[a] < level) lo = t;
    else hi = t;
    const vLo = lo === 0 ? v[a] : at;
    const vHi = hi === 1 ? v[b] : at;
    t = lo + ((level - vLo) / (vHi - vLo || 1)) * (hi - lo);
    return { id: (a * (n + 1) * (n + 1) + b) * 64 + (((level % 64) + 64) % 64), x: ax + (bx - ax) * t, z: az + (bz - az) * t };
  };
  const triangle = (a: number, b: number, c: number): void => {
    const lo = Math.min(v[a], v[b], v[c]);
    const hi = Math.max(v[a], v[b], v[c]);
    for (let level = Math.ceil(lo); level < hi; level++) {
      const ends: End[] = [];
      for (const [p, q] of [[a, b], [b, c], [c, a]]) if (v[p] < level !== v[q] < level) ends.push(crossing(p, q, level));
      if (ends.length === 2 && ends[0].id !== ends[1].id) pieces.push([ends[0], ends[1]]);
    }
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const c = j * (n + 1) + i;
      triangle(c, c + 1, c + n + 1);
      triangle(c + n + 2, c + n + 1, c + 1);
    }
  }
  // join the pieces end to end into lines
  const at = new Map<number, number[]>();
  pieces.forEach((s, i) => {
    for (const e of s) {
      const list = at.get(e.id);
      if (list) list.push(i);
      else at.set(e.id, [i]);
    }
  });
  const used = new Uint8Array(pieces.length);
  const follow = (start: End, first: number): End[] => {
    const line = [start];
    let end = start;
    let next: number | undefined = first;
    while (next !== undefined) {
      used[next] = 1;
      const [a, b]: [End, End] = pieces[next];
      end = a.id === end.id ? b : a;
      line.push(end);
      next = at.get(end.id)!.find((i) => !used[i]);
    }
    return line;
  };
  // open lines from their loose ends first, then the closed rings
  for (const loose of [true, false]) {
    pieces.forEach((s, i) => {
      if (used[i]) return;
      const start = loose ? s.find((e) => at.get(e.id)!.length === 1) : s[0];
      if (start) found(thin(follow(start, i)));
    });
  }
}

/** Drops points closer than about a metre to the last one kept, except at the ends. */
function thin(line: { x: number; z: number }[]): { x: number; z: number }[] {
  return line.filter((p, i) => {
    if (i === 0 || i === line.length - 1) return true;
    // (which points stay depends only on where they are, so it does not matter which end we came from)
    const q = line[i - 1];
    return Math.hypot(p.x - q.x, p.z - q.z) > 0.5;
  });
}

/** What a wall holds up at one point: which way is into the hill, where it stands and ends, and how far back its ledge runs. */
interface Hold {
  gx: number;
  gz: number;
  foot: number;
  top: number;
  reach: number;
  /** The ledge never dips further below the top than this. */
  dip: number;
  /** How far the ledge stands above the ground. */
  lift: number;
}

function terraceAt(land: Terrain, x: number, z: number): Hold | null {
  const { gx, gz, slope } = land.uphill(x, z);
  const run = (TERRAIN.wallFrac * H) / slope;
  const back = Math.min(run * (1 - TERRAIN.wallFace) + 0.1, 2.2);
  const front = run * TERRAIN.wallFace + 0.1;
  const foot = land.height(x - gx * front, z - gz * front);
  const top = land.height(x + gx * back, z + gz * back);
  if (top - foot < TERRAIN.leastWall) return null;
  return { gx, gz, foot, top, reach: Math.min(Math.max(back, TUCK) + 1.9, (0.7 * H) / slope), dip: 0.35, lift: 0.045 };
}

const roundPlot =
  (fill: boolean) =>
  (land: Terrain, x: number, z: number): Hold | null => {
    const w = land.cutNear(x, z);
    if (!w || w.fill !== fill) return null;
    return { gx: w.gx, gz: w.gz, foot: w.foot, top: w.top, reach: TUCK + 1.8, dip: fill ? 0 : 0.08, lift: fill ? 0.012 : 0.045 };
  };
const cutAt = roundPlot(false);
const fillAt = roundPlot(true);

/** One wall along a line of points. */
function strip(land: Terrain, line: { x: number; z: number }[], hold: (land: Terrain, x: number, z: number) => Hold | null, out: WallStrips, inner: (x: number, z: number) => boolean): void {
  let along = 0;
  let before: number | null = null;
  // the end of a wall: its outline once more, folded down to below the foot, so you never see inside it
  const close = (at: number, sx: number, sz: number, foot: number): void => {
    const base = out.positions.length / 3;
    const [ax, az] = [out.positions[at * 3], out.positions[at * 3 + 2]];
    const crown = out.positions[(at + 2) * 3 + 1];
    for (const low of [0, 1]) for (let k = 0; k < 9; k++) {
      const [x, high, z] = [0, 1, 2].map((c) => out.positions[(at + k) * 3 + c]);
      const y = Math.min(high, crown);
      const bottom = Math.min(y, foot - 0.4);
      // stone as deep as the wall is; behind it the end is a bank of earth, running down to the ground around it,
      // or lies level over the tucked-away ground beside it where that is as high as the wall
      const beside = land.height(x + sx * SIDE, z + sz * SIDE) - 0.03;
      const [stone, level] = [k < 5, k > 4 && beside > y - 0.6];
      const run = !low || stone ? 0 : level ? SIDE : (y - bottom) * 1.5;
      out.positions.push(x + sx * run, low ? (level ? beside : bottom) : y, z + sz * run);
      if (stone) out.normals.push(sx, 0, sz);
      else if (level) out.normals.push(0, 1, 0);
      else out.normals.push(sx * 0.55, 0.835, sz * 0.55);
      out.laid.push(Math.hypot(x - ax, z - az), low ? bottom : y, stone ? 1 : 0);
    }
    for (let k = 0; k < 8; k++) {
      if (k === 4) {
        // the ledge starts where the capstones end: only the front of the bank, beside the wall, to close
        out.index.push(base + 5, base + 13, base + 14, base + 5, base + 14, base + 13);
        continue;
      }
      const [a, b, c, d] = [base + k, base + k + 1, base + 9 + k, base + 10 + k];
      // (both ways round: the outline bends over, so no one side is always the outside)
      out.index.push(a, b, c, b, d, c, a, c, b, b, c, d);
    }
  };
  // walk with the hill on the left, so every wall's stones run the same way
  const holds = line.map((p) => hold(land, p.x, p.z));
  let turn = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const h = holds[i];
    if (h) turn += (line[i + 1].x - line[i].x) * h.gz - (line[i + 1].z - line[i].z) * h.gx;
  }
  if (turn < 0) {
    line = [...line].reverse();
    holds.reverse();
  }
  // a wall that starts and stops within a step or two is only a stray stone: leave it out
  for (let i = 0; i < line.length; ) {
    let j = i;
    let long = 0;
    while (j < line.length && holds[j]) {
      if (j > i) long += Math.hypot(line[j].x - line[j - 1].x, line[j].z - line[j - 1].z);
      j++;
    }
    if (long < 1.5 && j > i && inner(line[i].x, line[i].z) && inner(line[j - 1].x, line[j - 1].z)) holds.fill(null, i, j);
    i = j + 1;
  }
  const uneven = line.map((p) => [luck(p.x, p.z, 1) * 0.05, luck(p.x, p.z, 2) * 0.05]);
  // go round a sharp corner in small turns, with a ledge that reaches its square corner: straight from one side to
  // the other it would cut the corner behind the wall, and leave the ground that is tucked away there open
  for (let i = line.length - 1; i > 0; i--) {
    const [a, b] = [holds[i - 1], holds[i]];
    if (!a || !b) continue;
    const turned = Math.atan2(a.gx * b.gz - a.gz * b.gx, a.gx * b.gx + a.gz * b.gz);
    const n = Math.ceil(Math.abs(turned) / 0.55);
    const [p, q, u, v] = [line[i - 1], line[i], uneven[i - 1], uneven[i]];
    for (let k = n - 1; k > 0; k--) {
      const mix = (from: number, to: number): number => from + ((to - from) * k) / n;
      const [c, d] = [Math.cos((turned * k) / n), Math.sin((turned * k) / n)];
      const square = 1 / Math.max(0.7, Math.cos((turned * Math.min(k, n - k)) / n));
      line.splice(i, 0, { x: mix(p.x, q.x), z: mix(p.z, q.z) });
      uneven.splice(i, 0, [mix(u[0], v[0]), mix(u[1], v[1])]);
      holds.splice(i, 0, { ...b, gx: a.gx * c - a.gz * d, gz: a.gx * d + a.gz * c, foot: mix(a.foot, b.foot), top: mix(a.top, b.top), reach: mix(a.reach, b.reach) * square });
    }
  }
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    if (i > 0) along += Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z);
    const h = holds[i];
    if (!h) {
      if (before !== null) {
        const [a, b] = [line[i - 1], line[i]];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        close(before, (b.x - a.x) / l, (b.z - a.z) / l, holds[i - 1]!.foot);
      }
      before = null;
      continue;
    }
    const { gx, gz, foot, top, reach, dip } = h;
    const s = (d: number): [number, number] => [p.x + gx * d, p.z + gz * d];
    const base = out.positions.length / 3;
    const put = (d: number, y: number, up: number, stone: number, v: number): void => {
      const [x, z] = s(d);
      out.positions.push(x, y, z);
      const side = Math.sqrt(1 - up * up);
      out.normals.push(-gx * side, up, -gz * side);
      out.laid.push(along, v, stone);
    };
    const [rough, bump] = uneven[i];
    const crest = top + 0.1 + bump;
    // the face, leaning in as it rises (the stones lie in level courses, whatever the foot does)
    put(-0.2 + rough, foot - 0.4, 0.1, 1, foot - 0.4);
    put(-0.04 + rough * 0.6, crest - 0.12, 0.12, 1, crest - 0.12);
    // the capstones, rounded at the front
    put(0.02 + rough * 0.6, crest, 0.75, 1, crest + 0.02);
    put(0.44 + rough, crest + 0.01, 0.97, 1, crest + 0.44);
    put(0.52 + rough, top - 0.03, 0.8, 1, crest + 0.58);
    // the ledge of grass, meeting the ground behind
    const ledge = (d: number, lift: number): void => {
      const [x, z] = s(d);
      const y = land.height(x, z);
      put(d, Math.max(y, top - dip) + lift, 1, 0, 0);
    };
    ledge(0.46 + rough, 0.015);
    ledge(0.46 + (reach - 0.46) * 0.33, h.lift);
    ledge(0.46 + (reach - 0.46) * 0.66, h.lift * 0.8);
    {
      const [x, z] = s(reach);
      put(reach, Math.min(land.height(x, z), top + 0.5) - 0.12, 1, 0, 0);
    }
    if (before !== null) {
      for (const k of [0, 1, 2, 3, 5, 6, 7]) out.index.push(before + k, base + k + 1, base + k, before + k, before + k + 1, base + k + 1);
    } else if (i + 1 < line.length && inner(p.x, p.z)) {
      const [a, b] = [line[i], line[i + 1]];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      close(base, (a.x - b.x) / l, (a.z - b.z) / l, foot);
    }
    before = base;
    if (i === line.length - 1 && i > 0 && inner(p.x, p.z)) {
      const q = line[i - 1];
      const l = Math.hypot(p.x - q.x, p.z - q.z) || 1;
      close(base, (p.x - q.x) / l, (p.z - q.z) / l, foot);
    }
  }
}
