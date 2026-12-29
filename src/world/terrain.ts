import type { Vec3 } from '../flight/math';
import type { Contact } from './collision';
import { Noise2D } from './noise';

/**
 * The land (step 9b): a hillside village under a big mountain.
 *
 *  - `shape` is the natural land: a slope rising to the north towards the
 *    mountain, rolling hills, and the mountain itself kilometres away.
 *  - Near the village the hillside is cut into farm terraces: flat steps
 *    with a steep stone wall between them.
 *  - Flat pads (the village, building plots) and roads are carved in.
 *  - What you fly into is exactly what is drawn: triangles on a 1 m grid
 *    (`surface`), the same ones the nearest terrain pieces are drawn with.
 *
 * Pure maths, no Three.js, so it is unit-tested.
 */

/** How far past a road's gravel the land stays exactly level with it, metres. */
export const ROAD_LEVEL = 1;

export const TERRAIN = {
  /** The detailed land covers -half..half in x and z, metres. */
  half: 1024,
  /** Height of one farm terrace, metres. */
  terraceStep: 2.4,
  /** Part of each terrace (0..1 of the step) that is the steep wall. */
  wallFrac: 0.09,
  /** The drystone wall's face stands this far (0..1) up that steep part; the raw bank in front of it is its foot. */
  wallFace: 0.35,
  /** Steps lower than this have no wall. */
  leastWall: 0.4,
  /** A road or plot raised above the land stands on a wall this far outside the middle of its edge, metres. */
  fill: 0.5,
  /** Terraces fade out between these distances from the village. */
  terraceFade: [800, 1000] as const,
  /** Steepest road, rise per metre. */
  maxGrade: 0.12,
};

/**
 * A hole dug into a plot (a cellar and the steps down to it): inside it there
 * is no ground, only what is built there. In the plot's own coordinates;
 * `y` is the height of its floor in the world.
 */
export interface Pit {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
}

/** A pit and the frame it is turned with. */
export interface PlacedPit extends Pit {
  turn?: Pad['turn'];
}

/** A flat area: the village square, a building plot. */
export interface Pad {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
  /** Distance over which the land around it blends back to the hillside, metres. */
  blend: number;
  /**
   * A plot turned with its building: x0..z1 are then in the plot's own
   * coordinates, origin at (x, z) turned by cos/sin (as a collision box's Turn).
   */
  turn?: { x: number; z: number; cos: number; sin: number };
  /** How far past its edge the land stays exactly level with it, metres (default 1.2). */
  core?: number;
  /** Holes dug into it (cellars). */
  pits?: Pit[];
  /** How much of its street side (z1) slopes to meet the road there, metres. */
  lean?: number;
  /** Steps lower than this round its edge have no wall, metres (default TERRAIN.leastWall and a little). */
  leastWall?: number;
}

/** A wall near a spot: see `Terrain.wallNear`. */
export interface WallSpot {
  /** How far behind the wall's face the spot is (negative: in front), metres. */
  s: number;
  /** Which way is into the wall (a unit vector). */
  gx: number;
  gz: number;
  top: number;
  foot: number;
  back: number;
  /** It holds up a road or plot (rather than the hill beside one). */
  fill?: boolean;
}

/** A point along a road. */
export interface RoadPoint {
  x: number;
  z: number;
  y: number;
}

/** A road carved into the hillside: its centre line, every couple of metres. */
export interface RoadPath {
  points: RoadPoint[];
  /** Half the width of the paved part, metres. */
  halfWidth: number;
  /** Flat gravel either side of the paving, metres. */
  shoulder: number;
  /** Distance over which the land around it blends back to the hillside, metres. */
  blend: number;
  /** Steepest climb allowed (village lanes are steeper than roads); default TERRAIN.maxGrade. */
  maxGrade?: number;
  /** How far past the shoulder the land stays exactly level with the road, metres (default 1.2). */
  core?: number;
}

type Mod = { kind: 'pad'; pad: Pad } | { kind: 'road'; road: RoadPath; seg: number[] };

/** Where on each terrace step (0..1) the drystone wall's face stands. */
export const WALL_LINE = 1 - TERRAIN.wallFrac * (1 - TERRAIN.wallFace);

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const INDEX_CELL = 32;

export class Terrain {
  private readonly noise: Noise2D;
  private readonly detail: Noise2D;
  /** Pads and road segments near each 32 m cell. */
  private readonly index = new Map<number, Mod[]>();
  /** Every hole dug into the plots. */
  readonly pits: readonly PlacedPit[];

  constructor(
    readonly seed: number,
    readonly pads: readonly Pad[] = [],
    readonly roads: readonly RoadPath[] = [],
  ) {
    this.noise = new Noise2D(seed);
    this.detail = new Noise2D(seed + 1);
    this.pits = pads.flatMap((pad) => (pad.pits ?? []).map((pit) => ({ ...pit, turn: pad.turn })));
    for (const pad of pads) {
      const b = padBounds(pad);
      this.addToIndex(b.x0 - pad.blend, b.z0 - pad.blend, b.x1 + pad.blend, b.z1 + pad.blend, { kind: 'pad', pad });
    }
    for (const road of roads) {
      const reach = road.halfWidth + road.shoulder + road.blend;
      // each cell gets one entry per road, listing that road's segments near it
      const perCell = new Map<number, number[]>();
      for (let i = 0; i + 1 < road.points.length; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const cx0 = Math.floor((Math.min(a.x, b.x) - reach) / INDEX_CELL);
        const cx1 = Math.floor((Math.max(a.x, b.x) + reach) / INDEX_CELL);
        const cz0 = Math.floor((Math.min(a.z, b.z) - reach) / INDEX_CELL);
        const cz1 = Math.floor((Math.max(a.z, b.z) + reach) / INDEX_CELL);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cz = cz0; cz <= cz1; cz++) {
            const k = key(cx, cz);
            let segs = perCell.get(k);
            if (!segs) perCell.set(k, (segs = []));
            segs.push(i);
          }
        }
      }
      for (const [k, seg] of perCell) {
        let list = this.index.get(k);
        if (!list) this.index.set(k, (list = []));
        list.push({ kind: 'road', road, seg });
      }
    }
  }

  private addToIndex(x0: number, z0: number, x1: number, z1: number, m: Mod): void {
    for (let cx = Math.floor(x0 / INDEX_CELL); cx <= Math.floor(x1 / INDEX_CELL); cx++) {
      for (let cz = Math.floor(z0 / INDEX_CELL); cz <= Math.floor(z1 / INDEX_CELL); cz++) {
        const k = key(cx, cz);
        let list = this.index.get(k);
        if (!list) this.index.set(k, (list = []));
        list.push(m);
      }
    }
  }

  /**
   * The natural land, before terraces, pads and roads: the hillside rising
   * north, rolling hills, and the big mountain about 5 km north.
   */
  shape(x: number, z: number): number {
    const r = Math.hypot(x, z);
    // the valley side: rises about 11 m per 100 m northwards, levelling out far away
    let h = 165 * Math.tanh(-z / 1500);
    // rolling hills, bigger further from the village
    const far = smoothstep(700, 4000, r);
    h += (14 + 260 * far) * this.noise.fbm(x / 420, z / 420, 3);
    h += 3 * this.noise.fbm(x / 95 + 40, z / 95, 2);
    // the mountain: a long ridge to the north with a rocky crest
    const ridgeZ = -5200 + 700 * this.noise.get(x / 3500, 7.3);
    const across = (z - ridgeZ) / 1700;
    const along = 0.72 + 0.28 * this.noise.fbm(x / 2600, 3.1, 2);
    const mountain = 2300 * Math.exp(-across * across) * along * smoothstep(9000, 3000, Math.abs(x));
    const crest = 1 - Math.abs(this.noise.fbm(x / 700, z / 700, 4));
    h += mountain * (0.86 + 0.14 * crest * crest);
    return h;
  }

  /**
   * How much (0..1) the ground at (x, z) is bare, trodden earth: on and right
   * next to the village's flat area and the roads, fading out over a few metres.
   */
  dust(x: number, z: number): number {
    let best = 0;
    const list = this.index.get(key(Math.floor(x / INDEX_CELL), Math.floor(z / INDEX_CELL)));
    if (!list) return 0;
    for (const m of list) {
      let d: number;
      if (m.kind === 'pad') {
        d = padDistance(m.pad, x, z);
      } else {
        d = Math.max(0, nearestOnRoad(m.road, m.seg, x, z).d - m.road.halfWidth - m.road.shoulder);
      }
      best = Math.max(best, 1 - smoothstep(0, 5, d));
    }
    return best;
  }

  /** Cut into farm terraces: flat steps with a steep wall between them. */
  private terrace(v: number, x: number, z: number): number {
    const r = Math.hypot(x, z);
    const fade = 1 - smoothstep(TERRAIN.terraceFade[0], TERRAIN.terraceFade[1], r);
    if (fade <= 0) return v;
    const H = TERRAIN.terraceStep;
    const k = v / H;
    const f = k - Math.floor(k);
    const stepped = H * (Math.floor(k) + smoothstep(1 - TERRAIN.wallFrac, 1, f));
    // terrace tops are not perfectly flat
    const bumps = 0.18 * this.detail.get(x / 6, z / 6) + 0.12 * this.detail.get(x / 2.3, z / 2.3);
    return v + (stepped + bumps - v) * fade;
  }

  /**
   * The finished land at (x, z): terraced hillside with the pads and roads
   * carved in. (Use `surface` for the drawn, flown-into ground.)
   */
  height(x: number, z: number): number {
    const v = this.eased(x, z);
    const { core, y } = this.level;
    const t = this.terrace(v, x, z);
    return t + (y - t) * core;
  }

  /**
   * How far (x, z) is outside the edge of the nearest road or plot (negative: on it), metres; Infinity if none is near.
   * The edge is the middle of the strip where the land changes from level to hillside.
   * `rim` keeps that road's or plot's own height, how wide the strip is, and the lowest step that gets a wall.
   */
  gap(x: number, z: number): number {
    let best = Infinity;
    const list = this.index.get(key(Math.floor(x / INDEX_CELL), Math.floor(z / INDEX_CELL)));
    if (!list) return best;
    for (const m of list) {
      let d: number;
      let flat: number;
      let y: number;
      let least = TERRAIN.leastWall + 0.1;
      if (m.kind === 'pad') {
        flat = m.pad.core ?? 1.2;
        d = padEdge(m.pad, x, z) - flat / 2;
        y = padHeight(m.pad, list, x, z);
        least = m.pad.leastWall ?? least;
      } else {
        const near = nearestOnRoad(m.road, m.seg, x, z);
        flat = m.road.core ?? 1.2;
        d = near.d - m.road.halfWidth - m.road.shoulder - ROAD_LEVEL - flat / 2;
        y = near.y;
      }
      if (d >= best) continue;
      best = d;
      this.rim.y = y;
      this.rim.flat = flat;
      this.rim.least = least;
    }
    return best;
  }

  private readonly rim = { y: 0, flat: 0, least: 0 };

  /**
   * The wall that holds up the edge of a road or a plot near (x, z), where
   * that is cut into the hillside or stands above it. As `wallNear`.
   */
  cutNear(x: number, z: number, least = 0, front = 1.2): WallSpot | null {
    const back = 1.5;
    const gap = this.gap(x, z);
    if (gap < -Math.max(front, back, least) || gap > Math.max(front + TERRAIN.fill, back, least)) return null;
    const { y, flat, least: lowest } = this.rim;
    const e = 0.25;
    let ox = this.gap(x + e, z) - this.gap(x - e, z);
    let oz = this.gap(x, z + e) - this.gap(x, z - e);
    const l = Math.hypot(ox, oz);
    if (!(l > 0.1)) return null;
    ox /= l;
    oz /= l;
    // the hillside just outside, clear of the levelled strip
    const far = Math.max(flat / 2 + 0.08, TERRAIN.fill + 0.1);
    const land = this.height(x + ox * (far - gap), z + oz * (far - gap));
    if (Math.abs(land - y) < lowest) return null;
    const cut = land > y;
    const s = cut ? gap : TERRAIN.fill - gap;
    if (s < -front || s > Math.max(back, least)) return null;
    if (cut) return { s, gx: ox, gz: oz, top: gap > far ? this.height(x, z) : land, foot: y, back, fill: false };
    return { s, gx: -ox, gz: -oz, top: y, foot: land, back, fill: true };
  }

  /** At the last spot asked about in `eased`: how much (0..1) it is levelled by a road or a house, and to what height. */
  readonly level = { core: 0, y: 0 };

  /**
   * The hillside before it is cut into terraces, already eased towards the
   * roads and houses. The terrace walls run where it passes each whole step.
   */
  eased(x: number, z: number): number {
    let v = this.shape(x, z);
    let core = 0;
    let coreY = 0;
    const list = this.index.get(key(Math.floor(x / INDEX_CELL), Math.floor(z / INDEX_CELL)));
    if (list) {
      for (const m of list) {
        let d: number;
        let y: number;
        let blend: number;
        let flat: number;
        if (m.kind === 'pad') {
          d = padDistance(m.pad, x, z);
          y = padHeight(m.pad, list, x, z);
          blend = m.pad.blend;
          flat = m.pad.core ?? 1.2;
        } else {
          const near = nearestOnRoad(m.road, m.seg, x, z);
          // level for a metre past the gravel, so the 1 m ground grid never dips under the road's edge
          d = Math.max(0, near.d - m.road.halfWidth - m.road.shoulder - ROAD_LEVEL);
          y = near.y;
          blend = m.road.blend;
          flat = m.road.core ?? 1.2;
        }
        // the hillside eases towards it...
        v += (y - v) * (1 - smoothstep(0, blend, d));
        // ...and right next to it the land is exactly flat
        const c = 1 - smoothstep(0, flat, d);
        if (c > core) {
          core = c;
          coreY = y;
        }
      }
    }
    this.level.core = core;
    this.level.y = coreY;
    return v;
  }

  /** Which way is uphill at (x, z) (a unit vector), and how steep the eased hillside is there. */
  uphill(x: number, z: number): { gx: number; gz: number; slope: number } {
    const e = 0.6;
    const dx = (this.eased(x + e, z) - this.eased(x - e, z)) / (2 * e);
    const dz = (this.eased(x, z + e) - this.eased(x, z - e)) / (2 * e);
    const slope = Math.max(1e-4, Math.hypot(dx, dz));
    return { gx: dx / slope, gz: dz / slope, slope };
  }

  /**
   * The terrace wall near (x, z), if there is one within about a metre:
   * `s` is how far behind its face the spot is (negative: in front), `back`
   * how far the wall and its ledge stand clear of the bank behind.
   * Spots further behind than that count only up to `least` metres.
   */
  wallNear(x: number, z: number, least = 0): WallSpot | null {
    const H = TERRAIN.terraceStep;
    const k = this.eased(x, z) / H - WALL_LINE;
    const up = (k - Math.round(k)) * H; // height of the eased hillside above the wall's line
    if (up < -0.2 || up > Math.max(H * TERRAIN.wallFrac, least * 0.6)) return null;
    const { gx, gz, slope } = this.uphill(x, z);
    const s = up / slope;
    if (s < -1.2) return null;
    const run = (H * TERRAIN.wallFrac) / slope;
    const back = Math.min(run * (1 - TERRAIN.wallFace) + 0.1, 2.2);
    if (s > Math.max(back, least)) return null;
    const top = this.height(x + gx * (back - s), z + gz * (back - s));
    const foot = this.height(x - gx * (s + run * TERRAIN.wallFace + 0.1), z - gz * (s + run * TERRAIN.wallFace + 0.1));
    return top - foot < TERRAIN.leastWall ? null : { s, gx, gz, top, foot, back };
  }

  /**
   * How far (x, z) is from the edge of the nearest road's gravel shoulder,
   * metres (negative on the road). Only roads within about 15 m are seen:
   * further away this is Infinity.
   */
  roadGap(x: number, z: number): number {
    let best = Infinity;
    const list = this.index.get(key(Math.floor(x / INDEX_CELL), Math.floor(z / INDEX_CELL)));
    if (!list) return best;
    for (const m of list) {
      if (m.kind !== 'road') continue;
      best = Math.min(best, nearestOnRoad(m.road, m.seg, x, z).d - m.road.halfWidth - m.road.shoulder);
    }
    return best;
  }

  /**
   * Height of the drawn ground: triangles on the 1 m grid, corners from
   * `height`. Each square is split along the diagonal from (x, z+1) to (x+1, z).
   */
  surface(x: number, z: number): number {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const fx = x - i;
    const fz = z - j;
    const h10 = this.height(i + 1, j);
    const h01 = this.height(i, j + 1);
    if (fx + fz <= 1) {
      const h00 = this.height(i, j);
      return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    }
    const h11 = this.height(i + 1, j + 1);
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  /** The hole dug at (x, z), counting `margin` metres round it, if there is one. */
  pitAt(x: number, z: number, margin = 0): PlacedPit | null {
    for (const pit of this.pits) {
      const t = pit.turn;
      const dx = t ? x - t.x : x;
      const dz = t ? z - t.z : z;
      const lx = t ? dx * t.cos - dz * t.sin : dx;
      const lz = t ? dx * t.sin + dz * t.cos : dz;
      if (lx > pit.x0 - margin && lx < pit.x1 + margin && lz > pit.z0 - margin && lz < pit.z1 + margin) return pit;
    }
    return null;
  }

  /** The lowest you can get at (x, z): the ground, or the floor of a hole dug into it. */
  floor(x: number, z: number): number {
    const pit = this.pitAt(x, z);
    return pit ? Math.min(pit.y, this.surface(x, z)) : this.surface(x, z);
  }

  /**
   * The drone's sphere against the drawn ground. Writes at most one contact
   * (the closest point of the ground) and returns how many it wrote.
   */
  contact(p: Vec3, r: number, out: Contact): number {
    // no ground in a hole: its walls and floor are built
    if (this.pitAt(p.x, p.z)) return 0;
    const ground = this.groundContact(p, r, out);
    // the drystone wall in front of a terrace's bank or round a plot, and the ledge on top of it
    let depth = ground ? out.depth : 0;
    let n = ground;
    for (let k = 0; k < 2; k++) {
      const wall = k ? this.cutNear(p.x, p.z) : this.wallNear(p.x, p.z);
      if (!wall || p.y - r > wall.top || p.y < wall.foot - 0.5) continue;
      const out1 = wall.s + r;
      const up1 = wall.top - (p.y - r);
      if (out1 <= 0 || Math.min(out1, up1) <= depth) continue;
      depth = out.depth = Math.min(out1, up1);
      out.nx = up1 < out1 ? 0 : -wall.gx;
      out.ny = up1 < out1 ? 1 : 0;
      out.nz = up1 < out1 ? 0 : -wall.gz;
      n = 1;
    }
    return n;
  }

  /** The sphere against the triangles of the ground alone. */
  private groundContact(p: Vec3, r: number, out: Contact): number {
    const i0 = Math.floor(p.x - r);
    const i1 = Math.floor(p.x + r);
    const j0 = Math.floor(p.z - r);
    const j1 = Math.floor(p.z + r);
    // corner heights of the squares the sphere overlaps
    const w = i1 - i0 + 2;
    const hs: number[] = [];
    let top = -Infinity;
    for (let j = j0; j <= j1 + 1; j++) {
      for (let i = i0; i <= i1 + 1; i++) {
        const h = this.height(i, j);
        hs.push(h);
        if (h > top) top = h;
      }
    }
    if (p.y - r > top) return 0;
    const hAt = (i: number, j: number): number => hs[(j - j0) * w + (i - i0)];

    // centre below the ground (pushed in hard): straight back out through the surface
    const fx = p.x - Math.floor(p.x);
    const fz = p.z - Math.floor(p.z);
    const ci = Math.floor(p.x);
    const cj = Math.floor(p.z);
    const lower = fx + fz <= 1;
    const a = lower ? [ci, hAt(ci, cj), cj] : [ci + 1, hAt(ci + 1, cj + 1), cj + 1];
    const b = [ci + 1, hAt(ci + 1, cj), cj];
    const c = [ci, hAt(ci, cj + 1), cj + 1];
    const n = triNormal(a, b, c);
    const under = a[1] + ((n[0] * (a[0] - p.x) + n[2] * (a[2] - p.z)) / n[1]);
    if (p.y < under) {
      out.nx = n[0];
      out.ny = n[1];
      out.nz = n[2];
      out.depth = (under - p.y) * n[1] + r;
      return 1;
    }

    // otherwise: the closest point on any nearby triangle
    let best = r * r;
    let found = false;
    const q = [0, 0, 0];
    const pp = [p.x, p.y, p.z];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const v00 = [i, hAt(i, j), j];
        const v10 = [i + 1, hAt(i + 1, j), j];
        const v01 = [i, hAt(i, j + 1), j + 1];
        const v11 = [i + 1, hAt(i + 1, j + 1), j + 1];
        for (const tri of [
          [v00, v10, v01],
          [v11, v01, v10],
        ]) {
          closestOnTriangle(pp, tri[0], tri[1], tri[2], q);
          const dx = p.x - q[0];
          const dy = p.y - q[1];
          const dz = p.z - q[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < best) {
            best = d2;
            found = true;
            const d = Math.sqrt(d2);
            if (d > 1e-9) {
              out.nx = dx / d;
              out.ny = dy / d;
              out.nz = dz / d;
            } else {
              const tn = triNormal(tri[0], tri[1], tri[2]);
              [out.nx, out.ny, out.nz] = tn;
            }
            out.depth = r - d;
          }
        }
      }
    }
    return found ? 1 : 0;
  }
}

function key(cx: number, cz: number): number {
  return ((cx + 32768) << 16) | ((cz + 32768) & 0xffff);
}

/** A plot's world bounds (turned plots: the box round its corners). */
function padBounds(p: Pad): { x0: number; z0: number; x1: number; z1: number } {
  const t = p.turn;
  if (!t) return p;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const lx of [p.x0, p.x1]) {
    for (const lz of [p.z0, p.z1]) {
      const wx = t.x + lx * t.cos + lz * t.sin;
      const wz = t.z - lx * t.sin + lz * t.cos;
      x0 = Math.min(x0, wx);
      x1 = Math.max(x1, wx);
      z0 = Math.min(z0, wz);
      z1 = Math.max(z1, wz);
    }
  }
  return { x0, z0, x1, z1 };
}

/** Distance from (x, z) to a plot's edge (negative on the plot). */
function padEdge(p: Pad, x: number, z: number): number {
  const t = p.turn;
  const dx = t ? x - t.x : x;
  const dz = t ? z - t.z : z;
  const lx = t ? dx * t.cos - dz * t.sin : dx;
  const lz = t ? dx * t.sin + dz * t.cos : dz;
  const ex = Math.max(p.x0 - lx, lx - p.x1);
  const ez = Math.max(p.z0 - lz, lz - p.z1);
  return ex > 0 && ez > 0 ? Math.hypot(ex, ez) : Math.max(ex, ez);
}

/** Distance from (x, z) to a plot (0 on it). */
function padDistance(p: Pad, x: number, z: number): number {
  let lx = x;
  let lz = z;
  const t = p.turn;
  if (t) {
    const dx = x - t.x;
    const dz = z - t.z;
    lx = dx * t.cos - dz * t.sin;
    lz = dx * t.sin + dz * t.cos;
  }
  return Math.hypot(Math.max(p.x0 - lx, 0, lx - p.x1), Math.max(p.z0 - lz, 0, lz - p.z1));
}

/** How high a plot is at (x, z): level, but for a street side that slopes to the nearest road in `near`. */
function padHeight(p: Pad, near: readonly Mod[], x: number, z: number): number {
  if (!p.lean) return p.y;
  const t = p.turn;
  const lz = t ? (x - t.x) * t.sin + (z - t.z) * t.cos : z;
  const down = Math.min(lz, p.z1) - (p.z1 - p.lean);
  if (down <= 0) return p.y;
  let left = Infinity;
  let y = p.y;
  for (const m of near) {
    if (m.kind !== 'road') continue;
    const at = nearestOnRoad(m.road, m.seg, x, z);
    const d = Math.max(0, at.d - m.road.halfWidth - m.road.shoulder - ROAD_LEVEL);
    if (d >= left) continue;
    left = d;
    y = at.y;
  }
  return p.y + ((y - p.y) * down) / (down + left);
}

/** Nearest point of a road's centre line (among the listed segments): distance and road height there. */
function nearestOnRoad(road: RoadPath, segs: number[], x: number, z: number): { d: number; y: number } {
  let best = Infinity;
  let y = 0;
  for (const i of segs) {
    const a = road.points[i];
    const b = road.points[i + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len2 = ex * ex + ez * ez;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / len2)) : 0;
    const px = a.x + ex * t - x;
    const pz = a.z + ez * t - z;
    const d2 = px * px + pz * pz;
    if (d2 < best) {
      best = d2;
      y = a.y + (b.y - a.y) * t;
    }
  }
  return { d: Math.sqrt(best), y };
}

/** Upward-facing unit normal of a triangle. */
function triNormal(a: number[], b: number[], c: number[]): [number, number, number] {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n: [number, number, number] = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
  const l = Math.hypot(n[0], n[1], n[2]);
  return [n[0] / l, n[1] / l, n[2] / l];
}

/** Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTriangle(p: number[], a: number[], b: number[], c: number[], out: number[]): void {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const dot = (u: number[], v: number[]): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const set = (o: number[], s: number, u: number[], t: number, v: number[]): void => {
    out[0] = o[0] + s * u[0] + t * v[0];
    out[1] = o[1] + s * u[1] + t * v[1];
    out[2] = o[2] + s * u[2] + t * v[2];
  };
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return set(a, 0, ab, 0, ac);
  const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return set(b, 0, ab, 0, ac);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return set(a, d1 / (d1 - d3), ab, 0, ac);
  const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return set(c, 0, ab, 0, ac);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return set(a, 0, ab, d2 / (d2 - d6), ac);
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const bc = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    return set(b, w, bc, 0, ac);
  }
  const denom = 1 / (va + vb + vc);
  set(a, vb * denom, ab, vc * denom, ac);
}

/**
 * A road's centre line from a few control points: a smooth curve through
 * them, one point every `spacing` metres, with heights that follow the
 * hillside but never climb steeper than TERRAIN.maxGrade.
 * `startY` (and `endY`) pin the ends, e.g. to the village's level.
 */
export function roadThrough(
  control: { x: number; z: number }[],
  natural: (x: number, z: number) => number,
  opts: { startY?: number; endY?: number; spacing?: number; smooth?: number; maxGrade?: number; pin?: (x: number, z: number) => number | undefined } = {},
): RoadPoint[] {
  const spacing = opts.spacing ?? 2;
  // Catmull-Rom curve through the control points, finely sampled
  const fine: { x: number; z: number }[] = [];
  for (let i = 0; i + 1 < control.length; i++) {
    const p0 = control[Math.max(0, i - 1)];
    const p1 = control[i];
    const p2 = control[i + 1];
    const p3 = control[Math.min(control.length - 1, i + 2)];
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      fine.push({ x: cr(p0.x, p1.x, p2.x, p3.x), z: cr(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  fine.push(control[control.length - 1]);
  // even spacing along the curve
  const pts: { x: number; z: number }[] = [fine[0]];
  let carry = 0;
  for (let i = 1; i < fine.length; i++) {
    const a = fine[i - 1];
    const b = fine[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let s = spacing - carry;
    while (s <= len) {
      pts.push({ x: a.x + ((b.x - a.x) * s) / len, z: a.z + ((b.z - a.z) * s) / len });
      s += spacing;
    }
    carry = len - (s - spacing);
  }
  const last = fine[fine.length - 1];
  if (Math.hypot(last.x - pts[pts.length - 1].x, last.z - pts[pts.length - 1].z) > spacing * 0.3) pts.push(last);

  // heights: the hillside, smoothed, then no steeper than the limit
  const raw = pts.map((p) => natural(p.x, p.z));
  const win = Math.round((opts.smooth ?? 30) / spacing);
  let y = raw.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let k = Math.max(0, i - win); k <= Math.min(raw.length - 1, i + win); k++) {
      s += raw[k];
      n++;
    }
    return s / n;
  });
  // pinned heights: the ends, and (with `pin`) every point lying on another road it joins
  const pinned: (number | undefined)[] = pts.map((p) => opts.pin?.(p.x, p.z));
  if (opts.startY !== undefined) pinned[0] = opts.startY;
  if (opts.endY !== undefined) pinned[pinned.length - 1] = opts.endY;
  pinned.forEach((v, i) => {
    if (v !== undefined) y[i] = v;
  });
  const grade = (opts.maxGrade ?? TERRAIN.maxGrade) * 0.98;
  // most climb allowed from point i - 1 to point i
  const g = pts.map((p, i) => (i === 0 ? 0 : grade * Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z)));
  // limit the climb walking forwards from the start, and backwards towards pinned points further on
  for (let i = 1; i < y.length; i++) if (pinned[i] === undefined) y[i] = Math.min(y[i - 1] + g[i], Math.max(y[i - 1] - g[i], y[i]));
  if (pinned.slice(1).some((v) => v !== undefined)) {
    for (let i = y.length - 2; i >= 0; i--) if (pinned[i] === undefined) y[i] = Math.min(y[i + 1] + g[i + 1], Math.max(y[i + 1] - g[i + 1], y[i]));
  }
  return pts.map((p, i) => ({ x: p.x, z: p.z, y: y[i] }));
}
