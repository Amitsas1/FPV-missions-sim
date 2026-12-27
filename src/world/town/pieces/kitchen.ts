import { type Finish, type Layer, type P2, type P3, RoomMesh, SMALL, finish } from '../rooms';
import { type Print, print, wrap } from './parts';
import type { Maker, Piece } from './piece';

/** Everything that stands or hangs in kitchens, bathrooms and behind the coffee house's bar. */

// ------------------------------------------------------------------ what they are made of
/** A finish that mirrors the room it stands in: rooms keep no picture of themselves, so it wears a drawn one (see Shining). */
interface Shiny extends Finish {
  wears: 'polished' | 'satin' | 'glassy';
}
function shiny(wears: Shiny['wears'], colour: number, roughness: number): Shiny {
  return { ...finish('kitchen', colour, roughness), wears };
}
/** Something behind or under a glaze: a jar and what is in it, an enamelled pot. */
export const glazed = (colour: number, roughness = 0.1): Shiny => shiny('glassy', colour, roughness);

/** Kitchen enamel, the same white the printed dials have behind them (tools/houses/prints/kitchen.py). */
const ENAMEL = finish('smooth', 0xe2ded2, 0.24);
const GLAZED = glazed(0xefeae0, 0.2);
const CERAMIC = finish('smooth', 0xe6e2d6, 0.1);
export const STEEL = shiny('satin', 0xd6d7d4, 0.34);
const CHROME = shiny('polished', 0xf2f3f2, 0.14);
export const BRASS = shiny('polished', 0xdcae5e, 0.24);
const COPPER = shiny('polished', 0xcf8258, 0.26);
const CAST = finish('iron', 0x2b2a29, 0.62);
const BLACK = finish('smooth', 0x24221f, 0.45);
/** What a gap between two doors shows. */
const DARK = finish('smooth', 0x221f1b, 0.95);
/** The dark behind a row of doors, seen through the gaps between them. */
const behind = (m: RoomMesh, x0: number, x1: number, z: number, y0: number, y1: number): void => m.plane([x0, z, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], [0, 1, 0], DARK, { layer: 'fit', loose: true });
const RUBBER = finish('smooth', 0x3b3936, 0.8);
const GLASS_DARK = finish('smooth', 0x1f2022, 0.06);
const MARBLE = finish('slab', 0xeae5da, 0.28);
export const ALU = shiny('satin', 0xe0dfd9, 0.4);
const BOARD = finish('wood', 0xb98a58, 0.6);

/** Where each print lies on the page, in points: left, top, width, height (printed by tools/houses/prints/kitchen.py). */
const AT = {
  towelRed: [3, 3, 88, 124],
  towelBath: [97, 3, 76, 116],
  soap: [179, 3, 78, 104],
  brushed: [263, 3, 190, 96],
  mirror: [3, 133, 88, 96],
  list: [97, 133, 64, 88],
  plate: [167, 133, 72, 72],
  spun: [245, 133, 72, 72],
  ghee: [323, 133, 88, 66],
  coffee: [417, 133, 88, 66],
  tea: [3, 235, 72, 66],
  tomato: [81, 235, 88, 58],
  chickpea: [175, 235, 88, 58],
  biscuit: [269, 235, 88, 58],
  drawing: [363, 235, 80, 58],
  tile: [449, 235, 56, 56],
  cookerPanel: [3, 307, 240, 52],
  washerPanel: [249, 307, 240, 52],
  polished: [3, 365, 72, 48],
  satin: [81, 365, 72, 48],
  glassy: [159, 365, 72, 48],
  gauge: [237, 365, 48, 48],
  garlic: [291, 365, 64, 44],
  enamelBand: [361, 365, 124, 40],
  gasBand: [3, 419, 112, 40],
  spice0: [121, 419, 46, 30],
  spice1: [173, 419, 46, 30],
  spice2: [225, 419, 46, 30],
  spice3: [277, 419, 46, 30],
  spice4: [329, 419, 46, 30],
  spice5: [381, 419, 46, 30],
  spice6: [433, 419, 46, 30],
  spice7: [3, 465, 46, 30],
  lemon: [55, 465, 30, 30],
  fridgeBadge: [91, 465, 104, 28],
  barBadge: [201, 465, 104, 28],
  cookerBadge: [311, 465, 68, 16],
} as const;
type PrintName = keyof typeof AT;

const DEG = 180 / Math.PI;
/**
 * Lays the drawn reflections on whatever is shiny. Round things take them by
 * the way each corner faces; flat sheets are brushed, the same lines running
 * on over all of one piece; round ends are spun.
 */
class Shining extends RoomMesh {
  /** `span`: how wide and how high (or deep) one copy of the brushed sheet lies, metres. */
  constructor(under: RoomMesh, private readonly span: P2) {
    super(under.frame, under);
  }

  override face(points: P3[], out: readonly number[], f: Finish, uv: [number, number][], layer?: Layer, chart?: number | null, st?: [number, number][], normals?: readonly (readonly number[])[]): void {
    const wears = (f as Partial<Shiny>).wears;
    super.face(points, out, f, wears ? this.lay(points, out, wears, normals) : uv, layer, chart, st, normals);
  }

  private lay(points: readonly P3[], out: readonly number[], wears: Shiny['wears'], normals?: readonly (readonly number[])[]): [number, number][] {
    const on = (name: PrintName, s: number, t: number): [number, number] => {
      const [x, y, w, h] = AT[name];
      return [(x + 0.5 + Math.max(0, Math.min(1, s)) * (w - 1)) / 512, (y + 0.5 + Math.max(0, Math.min(1, t)) * (h - 1)) / 512];
    };
    const n = out as P3;
    const bent = normals?.some((q) => q[0] * n[0] + q[1] * n[1] + q[2] * n[2] < 0.995) ?? false;
    if (!bent && wears !== 'glassy') {
      const mid = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
      const far = points.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]));
      const r = Math.max(...far);
      // which two ways it lies: across and up (or, lying flat, to the back)
      const [i, j] = Math.abs(n[2]) > 0.7 ? [0, 1] : Math.abs(n[1]) > 0.7 ? [0, 2] : [1, 2];
      // (a door with rounded corners is not round: its sides are longer than its corners)
      const side = points.map((p, k) => size(sub(p, points[(k + 1) % points.length])));
      if (points.length > 6 && Math.max(...side) < Math.min(...side) * 1.6) return points.map((p) => on('spun', 0.5 + (p[i] - mid[i]) / (2.06 * r), 0.5 - (p[j] - mid[j]) / (2.06 * r)));
      if (r > 0.03) return points.map((p) => on('brushed', p[i] / this.span[0], 1 - p[j] / this.span[1]));
    }
    const round = (q: readonly number[]): number => Math.atan2(q[0], q[1]) * DEG;
    const mid = round(n);
    return points.map((_, k) => {
      const q = normals?.[k] ?? n;
      // (looking straight up or down there is no "round"; corners either side of the seam at the back stay on one side of it)
      let a = Math.hypot(q[0], q[1]) < 0.15 ? mid : mid + ((((round(q) - mid + 180) % 360) + 360) % 360) - 180;
      let e = Math.asin(Math.max(-1, Math.min(1, q[2]))) * DEG;
      // (on a small flat face the view still shifts a little from end to end)
      if (!bent) {
        a += k === 1 || k === 2 ? 14 : -14;
        e += k > 1 ? 8 : -8;
      }
      return on(wears, (a + 180) / 360, (90 - e) / 180);
    });
  }
}
/** A piece drawn with things that shine. */
export const shining = (make: Maker): Maker => (p) => make({ ...p, m: new Shining(p.m, [Math.max(p.w, p.d, 0.8), Math.max(p.h + 0.3, p.d, 0.9)]) });

const ink = (name: PrintName, roughness?: number): Print => {
  const [x, y, w, h] = AT[name];
  return { page: 'kitchen', at: [x / 512, y / 512, (x + w) / 512, (y + h) / 512], roughness };
};
/** A print standing upright and facing the front, by its middle; `lean` turns it a little (radians). */
function sticker(m: RoomMesh, name: PrintName, x: number, z: number, y: number, w: number, h: number, roughness?: number, lean = 0): void {
  const [c, s] = [Math.cos(lean), Math.sin(lean)];
  const [right, up]: P3[] = [[w * c, 0, w * s], [-h * s, 0, h * c]];
  print(m, [x - (right[0] + up[0]) / 2, z, y - (right[2] + up[2]) / 2], right, up, ink(name, roughness));
}

// ------------------------------------------------------------------ round and rounded shapes
type V3 = [number, number, number];
const sub = (p: P3, q: P3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const plus = (p: P3, q: P3): V3 => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
const dot = (p: P3, q: P3): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p: P3, q: P3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const size = (p: P3): number => Math.hypot(p[0], p[1], p[2]);
const unit = (p: P3): V3 => {
  const l = size(p) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};

interface Skin {
  /** The rings are not closed: nothing is drawn from the last point to the first (a back against a wall). */
  open?: boolean;
  /** Close the first ring or the last one with a flat face, in this finish (true: the same). */
  start?: Finish | true;
  end?: Finish | true;
  /** Where on a printed page a point lies. */
  uv?: (p: P3, ring: number, i: number) => [number, number];
  /** Wood: the grain of the end face runs up instead of across. */
  upright?: boolean;
  loose?: boolean;
}

/** Flat face over a ring of points, facing `out`. */
function lid(m: RoomMesh, ring: readonly P3[], out: P3, f: Finish, o: Skin, row: number): void {
  const [i, j] = Math.abs(out[2]) > 0.7 ? [0, 1] : Math.abs(out[1]) > 0.7 ? [0, 2] : [1, 2];
  const flat = ring.map((p): [number, number] => [p[i], p[j]]);
  const low = [Math.min(...flat.map((q) => q[0])), Math.min(...flat.map((q) => q[1]))];
  const [w, h] = [Math.max(...flat.map((q) => q[0])) - low[0], Math.max(...flat.map((q) => q[1])) - low[1]];
  const uv = o.uv ? ring.map((p, k) => (o.uv as NonNullable<Skin['uv']>)(p, row, k)) : flat.map(([s, t]): [number, number] => (o.upright ? [t, s] : [s, t]));
  const big = !o.loose && Math.min(w, h) >= SMALL;
  m.face([...ring], out, f, uv, 'fit', big ? m.chart(w, h) : null, big ? flat.map(([s, t]): [number, number] => [s - low[0], t - low[1]]) : []);
}

/**
 * A skin over rings of points (all with as many points). Rings that run from
 * x towards the front, one above the other, face outwards; going down again
 * inside, they face inwards. Edges sharper than 60 degrees stay edges; the
 * rest is smooth, and big flat parts stay flat right up to their rounded edges.
 */
function loft(m: RoomMesh, rings: readonly (readonly P3[])[], f: Finish, o: Skin = {}): void {
  const n = rings[0].length;
  const segs = o.open ? n - 1 : n;
  const wide = Array.from({ length: segs }, (_, i) => Math.max(...rings.map((r) => size(sub(r[(i + 1) % n], r[i])))));
  const high = rings.slice(1).map((r, b) => Math.max(...r.map((p, i) => size(sub(p, rings[b][i])))));
  const run = (l: readonly number[]): number[] => l.reduce((s, v) => [...s, s[s.length - 1] + v], [0]);
  const [across, up] = [run(wide), run(high)];
  // (as long as each part is big, so the big ones bend least)
  const lean = high.map((_, b) =>
    wide.map((_w, i) => {
      const j = (i + 1) % n;
      const [p, q] = [rings[b], rings[b + 1]];
      return cross(plus(sub(p[j], p[i]), sub(q[j], q[i])), plus(sub(q[i], p[i]), sub(q[j], p[j])));
    }),
  );
  for (let b = 0; b + 1 < rings.length; b++) {
    for (let i = 0; i < segs; i++) {
      const own = unit(lean[b][i]);
      const normal = (r: number, k: number): V3 => {
        let sum: V3 = [0, 0, 0];
        for (const bb of [r - 1, r]) {
          for (const kk of [k - 1, k]) {
            const s = o.open ? kk : (kk + segs) % segs;
            const l = lean[bb]?.[s];
            // (a hair under: an edge of exactly 60 degrees must not turn on the last digit of a sine, which browsers do not agree on)
            if (l && dot(unit(l), own) > 0.499) sum = plus(sum, l);
          }
        }
        return unit(sum);
      };
      const cells = ([[b, i], [b, i + 1], [b + 1, i + 1], [b + 1, i]] as const).map(([r, k]) => ({
        p: rings[r][k % n],
        n: normal(r, k),
        uv: o.uv ? o.uv(rings[r][k % n], r, k) : ([across[k], up[r]] as [number, number]),
        st: [across[k] - across[i], up[r] - up[b]] as [number, number],
      }));
      // (at a pole two corners are one)
      const c = cells.filter((q, k) => size(sub(q.p, cells[(k + 3) % 4].p)) > 1e-6);
      if (c.length < 3) continue;
      const big = !o.loose && Math.min(wide[i], high[b]) >= SMALL;
      m.face(c.map((q) => q.p), own, f, c.map((q) => q.uv), 'fit', big ? m.chart(wide[i], high[b]) : null, big ? c.map((q) => q.st) : [], c.map((q) => q.n));
    }
  }
  const face = (r: readonly P3[]): V3 => unit(r.reduce((s: V3, p, i) => plus(s, cross(p, r[(i + 1) % n])), [0, 0, 0]));
  const last = rings.length - 1;
  if (o.start) lid(m, rings[0], face(rings[0]).map((v) => -v) as V3, o.start === true ? f : o.start, o, 0);
  if (o.end) lid(m, rings[last], face(rings[last]), o.end === true ? f : o.end, o, last);
}

const pow = (v: number, e: number): number => Math.sign(v) * Math.abs(v) ** e;

/** An oval ring lying flat. `square` under 1 makes it boxier; `egg` narrows it towards the front. */
const oval = (cx: number, cz: number, rx: number, rz: number, y: number, n = 16, square = 1, egg = 0): P3[] =>
  Array.from({ length: n }, (_, i): P3 => {
    const [c, s] = [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)];
    return [cx + rx * pow(c, square) * (1 - egg * s), cz + rz * pow(s, square), y];
  });

/** The outline of a wash basin: nearly square at the wall, round in front. */
const dee = (x0: number, x1: number, z0: number, z1: number, y: number, n = 20, front = 0.86, back = 0.34): P3[] =>
  Array.from({ length: n }, (_, i): P3 => {
    const [c, s] = [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)];
    const e = s < -1e-9 ? back : front;
    const zm = z0 + (z1 - z0) * 0.42;
    return [(x0 + x1) / 2 + ((x1 - x0) / 2) * pow(c, e), zm + (s < 0 ? zm - z0 : z1 - zm) * pow(s, e), y];
  });

/** A rectangle lying flat with rounded corners, `k` steps each (0: sharp). */
function rounded(x0: number, x1: number, z0: number, z1: number, y: number, r = 0, k = 2): P3[] {
  const mid: P2[] = [[x1 - r, z1 - r], [x0 + r, z1 - r], [x0 + r, z0 + r], [x1 - r, z0 + r]];
  return mid.flatMap(([x, z], q) =>
    Array.from({ length: k + 1 }, (_, i): P3 => {
      const a = (Math.PI / 2) * (q + (k ? i / k : 0.5));
      return k ? [x + r * Math.cos(a), z + r * Math.sin(a), y] : [x, z, y];
    }),
  );
}
/** The same with its back left open: from the wall round the front and back to the wall. */
const jacket = (x0: number, x1: number, z0: number, z1: number, y: number, r: number, k = 2): P3[] => [[x1, z0, y], ...rounded(x0, x1, z0, z1, y, r, k).slice(0, 2 * (k + 1)), [x0, z0, y]];
/** A flat ring stood up to face the front: its z becomes how high it is, its y how far out. */
const stood = (ring: readonly P3[]): P3[] => ring.map(([x, z, y]): P3 => [x, y, z]).reverse();

/** Something round about an axis: `profile` is [radius, how far along]. A last step to radius 0 on the same level is a flat end. */
function spin(m: RoomMesh, axis: 'x' | 'y' | 'z', at: P3, profile: readonly P2[], f: Finish, sides = 10, o: Skin = {}): void {
  const ring = ([r, h]: P2): P3[] => {
    const c = oval(0, 0, r, r, 0, sides);
    if (axis === 'y') return c.map((p): P3 => [at[0] + p[0], at[1] + p[1], at[2] + h]);
    if (axis === 'x') return c.map((p): P3 => [at[0] + h, at[1] + p[0], at[2] + p[1]]);
    return stood(c.map((p): P3 => [at[0] + p[0], at[2] + p[1], at[1] + h]));
  };
  const [p, q] = [profile[profile.length - 2], profile[profile.length - 1]];
  const flat = q[0] < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6;
  loft(m, (flat ? profile.slice(0, -1) : profile).map(ring), f, flat ? { end: true, ...o } : o);
}

/** A board or door facing the front with its corners (`rc`) and its front edges (`re`) rounded; its back is not drawn. */
function pad(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, rc: number, re: number, f: Finish, o: Skin & { k?: number; steps?: number } = {}): void {
  const [k, steps] = [o.k ?? 3, o.steps ?? 2];
  const at = (e: number, z: number): P3[] => stood(rounded(x0 + e, x1 - e, y0 + e, y1 - e, z, Math.max(rc - e, 0.002), k));
  const edge = Array.from({ length: steps }, (_, i) => {
    const a = (Math.PI / 2) * ((i + 1) / steps);
    return at(re * (1 - Math.cos(a)), z1 - re + re * Math.sin(a));
  });
  loft(m, [at(0, z0), at(0, z1 - re), ...edge], f, { end: true, ...o });
}

/** A framed and panelled door or drawer front: rails and stiles round a sunk panel. */
function panelled(m: RoomMesh, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, f: Finish, frame = 0.055): void {
  const at = (e: number, z: number): P3[] => stood(rounded(x0 + e, x1 - e, y0 + e, y1 - e, z, 0, 0));
  loft(m, [at(0, z0), at(0, z1 - 0.003), at(0.003, z1), at(frame, z1), at(frame + 0.008, z1 - 0.008)], f, { end: true, upright: y1 - y0 > x1 - x0 });
}

/** A path with its corners rounded off, `r` from each corner, for bent pipes and handles. */
function bent(path: readonly P3[], r: number, k = 3): P3[] {
  return path.flatMap((p, i): P3[] => {
    if (i === 0 || i === path.length - 1) return [p];
    const [to, on] = [sub(path[i - 1], p), sub(path[i + 1], p)];
    const [a, b] = [unit(to), unit(on)];
    return Array.from({ length: k + 1 }, (_, q): P3 => {
      const t = q / k;
      // (no more than there is of the bar: it would run past its own end and back)
      const [s0, s1] = [(1 - t) ** 2 * Math.min(r, size(to)), t ** 2 * Math.min(r, size(on))];
      return [p[0] + a[0] * s0 + b[0] * s1, p[1] + a[1] * s0 + b[1] * s1, p[2] + a[2] * s0 + b[2] * s1];
    });
  });
}

/** A handle bent from a bar: from its first foot out by `out` along its length to the other. */
const bar = (m: RoomMesh, p: P3, q: P3, out: number, r: number, f: Finish, sides = 6): void => m.tube(bent([p, [p[0], p[1] + out, p[2]], [q[0], q[1] + out, q[2]], q], out * 0.55, 1), r, f, sides, 'fit', false);

const knob = (m: RoomMesh, x: number, z: number, y: number, r: number, f: Finish): void => spin(m, 'z', [x, z, y], [[r * 0.5, 0], [r, r * 1.15], [r * 0.7, r * 1.75], [0, r * 1.75]], f, 7);

// ------------------------------------------------------------------ small things that stand about
/** A cooking pot with its lid and two ears. `band`: flowers round it. */
function pot(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, f: Finish, o: { lid?: Finish; band?: boolean; ears?: Finish; sides?: number } = {}): void {
  const n = o.sides ?? 14;
  const top: P2[] = [[r * 0.92, 0], [r, r * 0.09], [r, h - 0.004], [r + 0.005, h]];
  spin(m, 'y', [x, z, y], o.lid ? top : [...top, [r - 0.004, h - 0.001], [r - 0.006, h * 0.12], [0, h * 0.12]], f, n);
  if (o.band) for (const a of [-Math.PI, 0]) wrap(m, x, z, r + 0.003, y + h * 0.3, y + h * 0.86, ink('enamelBand', 0.25), a, Math.PI, n / 2);
  if (o.lid) {
    spin(m, 'y', [x, z, y + h], [[r + 0.004, 0.001], [r * 0.72, r * 0.13], [0, r * 0.2]], o.lid, n);
    spin(m, 'y', [x, z, y + h + r * 0.18], [[0.011, 0], [0.018, 0.02], [0, 0.023]], o.ears ?? BLACK, 7);
  }
  for (const s of [-1, 1]) {
    const at = (dz: number, out: number): P3 => [x + s * (r + out), z + dz, y + h * 0.8];
    m.tube([at(-r * 0.28, -0.002), at(-r * 0.2, 0.026), at(r * 0.2, 0.026), at(r * 0.28, -0.002)], 0.006, o.ears ?? f, 4, 'fit', false);
  }
}

/** A tin with its label round it, its middle turned `turn` from the front. */
function tin(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, name: PrintName, turn = 0, cap = ALU): void {
  for (const a of [turn - Math.PI / 2, turn + Math.PI / 2]) wrap(m, x, z, r, y, y + h - 0.0065, ink(name, 0.35), a, Math.PI, 5);
  spin(m, 'y', [x, z, y + h], [[r + 0.0015, -0.007], [r + 0.0015, 0], [0, 0]], cap, 10);
}

/** A glass jar with something in it and a lid; `label` faces the front. */
function jar(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, inside: number, top: Finish, label?: PrintName, turn = 0, sides = 8): void {
  const full = h * 0.7;
  spin(m, 'y', [x, z, y], [[r * 0.97, 0], [r, full]], glazed(inside), sides);
  // (above what is in it, only glass: pale, with the light behind)
  spin(m, 'y', [x, z, y], [[r, full], [r * 0.76, h * 0.86]], glazed(0xc3cbc3), sides);
  spin(m, 'y', [x, z, y], [[r * 0.82, h * 0.85], [r * 0.82, h], [0, h]], top, sides);
  if (label) wrap(m, x, z, r + 0.003, y + h * 0.16, y + h * 0.16 + r * 0.98, ink(label, 0.7), turn - 0.75, 1.5, 3);
}

/** A cup or a tumbler, open at the top. */
function cup(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, f: Finish, ear = 0, sides = 8): void {
  spin(m, 'y', [x, z, y], [[r * 0.72, 0], [r, h], [r - 0.004, h], [r * 0.66, h * 0.15], [0, h * 0.15]], f, sides);
  if (ear) m.tube([[x + ear * r * 0.9, z, y + h * 0.8], [x + ear * (r + 0.02), z, y + h * 0.72], [x + ear * (r + 0.016), z, y + h * 0.35], [x + ear * r * 0.8, z, y + h * 0.24]], 0.004, f, 4, 'fit', false);
}

const RIM = finish('smooth', 0xdfe6e1, 0.08);
const FOOT = finish('smooth', 0xc3cec8, 0.08);

/** The side of a glass, from a radius and height up to another (from the lower to the higher: that way round it faces out): the same clear glass as the windows'. */
export function glassWall(m: RoomMesh, x: number, z: number, y: number, low: P2, high: P2, n: number): void {
  for (let i = 0; i < n; i++) {
    const on = (k: number, [r, up]: P2): P3 => m.frame.local(x + Math.sin((2 * Math.PI * k) / n) * r, z + Math.cos((2 * Math.PI * k) / n) * r, y + up);
    const mid = (2 * Math.PI * (i + 0.5)) / n;
    m.panes.push({ points: [on(i, low), on(i + 1, low), on(i + 1, high), on(i, high)].map((p) => [...p]), out: m.frame.dir(Math.sin(mid), Math.cos(mid)) });
  }
}

/**
 * A drinking glass you really see through: what catches the eye of one is
 * drawn (its rim, its thick foot, thin light down its sides), and clear
 * glass between them. `down`: it stands on its rim. `drink`: what is in it,
 * up to `level` of its height.
 */
export function drinkingGlass(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, o: { down?: boolean; drink?: number; level?: number; sides?: number } = {}): void {
  const n = o.sides ?? 12;
  const at = (t: number): number => r * (0.8 + (0.2 * t) / h);
  const ring = (profile: P2[], f: Finish): void => m.lathe(x, z, y, profile, f, n);
  // its foot, and the rim seen from outside and in
  if (o.down) {
    ring([[at(0.007), h - 0.007], [at(0) * 0.97, h], [0, h]], FOOT);
    ring([[r, 0], [r - 0.001, 0.0045], [r - 0.003, 0]], RIM);
  } else {
    ring([[at(0) * 0.97, 0], [at(0.007), 0.007], [0, 0.005]], FOOT);
    ring([[at(h - 0.004), h - 0.004], [r, h], [at(h - 0.004) - 0.002, h - 0.004]], RIM);
  }
  const level = o.drink === undefined ? 0.007 : h * (o.level ?? 0.7);
  const [foot, rim]: P2[] = [[at(level), o.down ? h - level : level], [at(h - 0.004), o.down ? 0.004 : h - 0.004]];
  glassWall(m, x, z, y, ...(o.down ? ([rim, foot] as const) : ([foot, rim] as const)), n);
  if (o.drink !== undefined) ring([[at(0.007) - 0.001, 0.007], [at(level) - 0.001, level], [0, level]], glazed(o.drink));
  gleams(m, x, z, (t) => [at(t), y + (o.down ? h - t : t)], Math.max(0.012, level), h - 0.004, o.down ? 2 : 4);
}

/** Light down the sides of clear glass, pointed at both ends, seen from outside and through it. `at`: how wide it is and how high up, at t. */
export function gleams(m: RoomMesh, x: number, z: number, at: (t: number) => P2, low: number, high: number, n = 4): void {
  for (const [a, wide, k0, k1] of [[-0.7, 0.0032, 0.04, 0.96], [2.3, 0.0026, 0.05, 0.95], [-0.45, 0.0014, 0.4, 0.9], [1, 0.0018, 0.12, 0.88]].slice(0, n)) {
    const [c, s] = [Math.sin(a), Math.cos(a)];
    const p = (k: number, side: number): P3 => {
      const [r, y] = at(low + (high - low) * k);
      return [x + c * r + s * side, z + s * r - c * side, y];
    };
    const mid = (k0 + k1) / 2;
    for (const q of [1, -1]) m.face([p(k0, 0), p(mid, wide), p(k1, 0), p(mid, -wide)], [c * q, s * q, 0], RIM, [[0, 0], [1, 0], [1, 1], [0, 1]], 'fit');
  }
}

/** A plate standing on its edge, facing along +x, leaning back by `lean`. */
function plateOnEdge(m: RoomMesh, x: number, z: number, y: number, r: number, lean: number): void {
  const [u0, v0, u1, v1] = ink('plate').at;
  const rings = ([[r * 0.5, 0], [r, 0.014], [r * 0.66, 0.006]] as const).map(([q, h]) =>
    oval(0, 0, q, q, 0, 12).map(([a, b]): P3 => [x + h - (b + r) * lean, z + a, y + r + b]),
  );
  loft(m, rings.slice(0, 2), CERAMIC, { start: true });
  loft(m, rings.slice(1), finish('kitchen', 0xffffff, 0.12), { end: true, uv: (p) => [u0 + (u1 - u0) * (0.5 - (p[1] - z) / (2 * r)), v0 + (v1 - v0) * (0.5 - (p[2] - y - r) / (2 * r))] });
}

/** A cloth hanging down in soft folds in front of something at `z`, its picture from `name`. */
function hanging(m: RoomMesh, x0: number, x1: number, z: number, y0: number, y1: number, name: PrintName, folds = 2, thick = 0.014, phase = 0): void {
  const [u0, v0, u1, v1] = ink(name).at;
  const cols = folds * 4 + 1;
  const rows = 3;
  const rings = Array.from({ length: rows + 1 }, (_, r): P3[] => {
    const t = 1 - r / rows; // 1 at the bottom
    const front = Array.from({ length: cols }, (_, c): P3 => {
      const s = 1 - c / (cols - 1);
      const wave = Math.sin(s * folds * 2 * Math.PI + phase + t * 0.5);
      return [x0 + (x1 - x0) * (s + 0.012 * t * wave), z + thick * (0.75 + 0.35 * wave * (0.35 + 0.9 * t)), y0 + (y1 - y0) * (1 - t) + 0.006 * t * Math.sin(s * 5 + phase)];
    });
    return [[x1, z, front[0][2]], ...front, [x0, z, front[cols - 1][2]]];
  });
  loft(m, rings, finish('kitchen', 0xffffff, 0.95), { open: true, start: true, end: true, uv: (p) => [u0 + ((u1 - u0) * (p[0] - x0)) / (x1 - x0), v1 + ((v0 - v1) * (p[2] - y0)) / (y1 - y0)] });
}

// ------------------------------------------------------------------ water
/** The cross handle on a tap; its button is red for hot, blue for cold. */
function tapHead(m: RoomMesh, x: number, z: number, y: number, f: Finish, button: number): void {
  spin(m, 'y', [x, z, y], [[0.0125, 0], [0.007, 0.026]], f, 6);
  // (one arm of the cross a little lower than the other)
  for (const [a, b, k] of [[0.027, 0.006, 0], [0.006, 0.027, 0.004]]) m.box(x - a, x + a, z - b, z + b, y + 0.024, y + 0.034 - k, f, { skip: ['y0'] });
  spin(m, 'y', [x, z, y + 0.034], [[0.0085, 0], [0.007, 0.004], [0, 0.004]], finish('smooth', button, 0.3), 6);
}

/** A kitchen tap standing on a worktop: two legs, a bar between them, and a swan's neck. */
function swanTap(m: RoomMesh, x: number, z: number, y: number, reach: number, high: number, f: Finish): void {
  for (const [s, c] of [[-1, 0xa3352c], [1, 0x38597f]] as const) {
    spin(m, 'y', [x + s * 0.065, z, y], [[0.022, 0], [0.012, 0.008], [0.011, 0.045]], f, 7);
    tapHead(m, x + s * 0.065, z, y + 0.045, f, c);
  }
  m.tube([[x - 0.075, z, y + 0.034], [x + 0.075, z, y + 0.034]], 0.012, f, 7);
  const top = y + high;
  const bow = [0, 1, 2, 3, 4, 5].map((i): P3 => {
    const a = Math.PI * (i / 5);
    return [x, z + (reach / 2) * (1 - Math.cos(a)), top - reach / 2 + (reach / 2) * Math.sin(a)];
  });
  m.tube([[x, z, y + 0.03], ...bow, [x, z + reach, top - reach / 2 - 0.03]], 0.009, f, 6);
  spin(m, 'y', [x, z, y + 0.034], [[0.016, 0], [0.009, 0.032]], f, 7);
}

/** A short tap over a wash basin: a body, a beak over the bowl and a cross on top. */
function pillarTap(m: RoomMesh, x: number, z: number, y: number, f: Finish, button: number, reach = 0.075): void {
  spin(m, 'y', [x, z, y], [[0.022, 0], [0.013, 0.009], [0.0125, 0.05]], f, 8);
  m.tube([[x, z, y + 0.032], [x, z + reach * 0.7, y + 0.036], [x, z + reach, y + 0.026], [x, z + reach, y + 0.012]], 0.009, f, 6);
  tapHead(m, x, z, y + 0.05, f, button);
}

/** The bowl of a sink let into a top at height `y`: a flat rim lying on the top, and rounded walls. */
function sinkBowl(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y: number, deep: number, f: Finish): void {
  const at = (e: number, dy: number, r: number): P3[] => rounded(x0 + e, x1 - e, z0 + e, z1 - e, y + dy, r, 2);
  loft(m, [at(-0.018, 0, 0.012), at(-0.018, 0.005, 0.012), at(0, 0.004, 0.045), at(0.018, -deep + 0.035, 0.05), at(0.05, -deep, 0.05)], f, { end: true });
  drain(m, (x0 + x1) / 2, (z0 + z1) / 2, y - deep, 0.034);
}
/** The chromed ring of a plug hole and the dark in it. */
function drain(m: RoomMesh, x: number, z: number, y: number, r: number): void {
  spin(m, 'y', [x, z, y], [[r, 0.001], [r * 0.66, 0.005]], CHROME, 10);
  lid(m, oval(x, z, r * 0.66, r * 0.66, y + 0.004, 10), [0, 0, 1], finish('steel', 0x4a4844, 0.5), {}, 0);
}
/** The hole a sink needs in its top. */
const sinkHole = (x0: number, x1: number, z0: number, z1: number): { s0: number; s1: number; t0: number; t1: number } => ({ s0: x0 - 0.008, s1: x1 + 0.008, t0: z0 - 0.008, t1: z1 + 0.008 });

/** A chromed trap under a basin: down, a cup, and back into the wall. */
function trap(m: RoomMesh, x: number, z: number, top: number, low: number, f: Finish): void {
  m.tube([[x, z, top], [x, z, low + 0.05]], 0.016, f, 8, 'fit', false);
  spin(m, 'y', [x, z, low - 0.04], [[0, 0], [0.027, 0.006], [0.03, 0.09], [0.016, 0.1]], f, 9);
  m.tube([[x, z - 0.02, low + 0.035], [x, 0.001, low + 0.035]], 0.016, f, 8, 'fit', false);
  spin(m, 'z', [x, 0, low + 0.035], [[0.034, 0.001], [0.016, 0.009]], f, 9);
}

/** The two feeds of a basin: small stop taps on the wall and a pipe up from each. */
function feeds(m: RoomMesh, x0: number, x1: number, y: number, z: number, top: number, f: Finish): void {
  for (const x of [x0, x1]) {
    spin(m, 'z', [x, 0, y], [[0.024, 0.001], [0.01, 0.007], [0.01, 0.048], [0.015, 0.052], [0.014, 0.066], [0, 0.066]], f, 6);
    m.tube(bent([[x, 0.035, y], [x, 0.035, y + 0.05], [x + (x < (x0 + x1) / 2 ? 0.03 : -0.03), z, top - 0.04], [x + (x < (x0 + x1) / 2 ? 0.03 : -0.03), z, top]], 0.03, 1), 0.006, f, 5, 'fit', false);
  }
}

// ------------------------------------------------------------------ kitchen machines
/** A refrigerator of the sixties to the eighties. 0: one tall cream door; 1: pale green, its freezer door on top. */
const fridge: Maker = ({ m, w, d, h, kind, solid }) => {
  const paint = finish('smooth', kind % 2 ? 0xa3bab0 : 0xe0dac8, 0.2);
  const front = d - 0.108;
  const R = 0.06;
  const curve = [0, 1, 2, 3].map((i) => (Math.PI / 2) * (i / 3));
  const shell = (e: number, y: number): P3[] => jacket(e, w - e, 0.012, front - e, y, 0.035);
  loft(m, [shell(0, 0.03), ...curve.map((a) => shell(R * (1 - Math.cos(a)), h - R + R * Math.sin(a)))], paint, { open: true, end: true });
  for (const x of [0.05, w - 0.09]) m.box(x, x + 0.04, front - 0.06, front - 0.02, 0, 0.03, BLACK, { skip: ['y0', 'y1'] });
  // the grille over the motor
  m.box(0.05, w - 0.05, front, front + 0.012, 0.05, 0.12, shiny('satin', 0xb9b9b4, 0.4), { bevel: 0.003, skip: ['b0'] });
  for (const y of [0.066, 0.084, 0.102]) m.box(0.075, w - 0.075, front + 0.012, front + 0.0165, y - 0.005, y + 0.005, DARK, { skip: ['b0', 'a0', 'a1'] });
  const split = h - 0.5;
  const doors = kind % 2 ? [[0.145, split - 0.006], [split + 0.006, h - 0.035]] : [[0.145, h - 0.035]];
  const face = d - 0.04;
  for (const [y0, y1] of doors) {
    // the rubber seal, set back all round
    m.box(0.014, w - 0.014, front, front + 0.013, y0 + 0.012, y1 - 0.012, RUBBER, { skip: ['b0', 'b1'] });
    pad(m, 0, w, y0, y1, front + 0.012, face, 0.05, 0.028, paint, { steps: 3 });
    for (const y of [y0 + 0.02, y1 - 0.045]) m.box(-0.006, 0.02, front + 0.004, face - 0.018, y, y + 0.025, CHROME, { skip: ['b0'] });
    // the chromed handle: a plate, and a lever standing off it
    const mid = y1 - y0 > 0.8 ? 1.02 : (y0 + y1) / 2 - 0.08;
    pad(m, w - 0.092, w - 0.052, mid - 0.11, mid + 0.11, face, face + 0.007, 0.018, 0.004, CHROME, { k: 2, steps: 1 });
    const lever = (e: number, z: number): P3[] => stood(rounded(w - 0.088 + e, w - 0.056 - e, mid - 0.095 + e, mid + 0.075 - e, z, 0.014 - e / 2, 2));
    loft(m, [lever(0.009, face + 0.007), lever(0.009, face + 0.016), lever(0, face + 0.022), lever(0, face + 0.032), lever(0.007, face + 0.038)], CHROME, { end: true });
  }
  const top = doors[doors.length - 1][1];
  m.box(0.03, w - 0.03, face, face + 0.005, top - 0.128, top - 0.116, CHROME, { skip: ['b0'] });
  sticker(m, 'fridgeBadge', 0.15, face + 0.009, top - 0.122, 0.17, 0.046, 0.3);
  // what the family keeps on it
  const at = kind % 2 ? 0.98 : 1.28;
  sticker(m, 'list', 0.2, face + 0.004, at, 0.105, 0.144, 0.9, 0.05);
  spin(m, 'z', [0.197, face, at + 0.058], [[0.017, 0.004], [0.017, 0.012], [0, 0.012]], finish('kitchen', 0xffffff, 0.35), 10, { uv: (p) => disc(p, 'lemon', 0.197, at + 0.058, 0.02) });
  if (kind % 2 === 0) {
    sticker(m, 'drawing', 0.34, face + 0.004, at - 0.17, 0.16, 0.116, 0.9, -0.04);
    spin(m, 'z', [0.343, face, at - 0.125], [[0.013, 0.004], [0.013, 0.011], [0, 0.013]], finish('smooth', 0x9c3327, 0.3), 8);
  }
  solid(0, w, 0, face, 0, h);
};

/** A print laid over the whole of something that faces the front, from its bottom left corner. */
const across = (name: PrintName, x: number, y: number, w: number, h: number): NonNullable<Skin['uv']> => {
  const [u0, v0, u1, v1] = ink(name).at;
  return (p) => [u0 + ((u1 - u0) * (p[0] - x)) / w, v1 + ((v0 - v1) * (p[2] - y)) / h];
};

/** A point's place on a round print about (x, y). */
function disc(p: P3, name: PrintName, x: number, y: number, r: number): [number, number] {
  const [u0, v0, u1, v1] = ink(name).at;
  return [u0 + (u1 - u0) * (0.5 + (p[0] - x) / (2 * r)), v0 + (v1 - v0) * (0.5 - (p[2] - y) / (2 * r))];
}

/** The coffee house's steel refrigerator: two doors one over the other, its motor on top. */
const barFridge: Maker = ({ m, w, d, h, solid }) => {
  const front = d - 0.1;
  const face = d - 0.042;
  const deck = h - 0.24;
  m.box(0, w, 0.01, front, 0.1, h, STEEL, { bevel: 0.004, skip: ['b0', 'y0'] });
  for (const x of [0.03, w - 0.075]) for (const z of [0.05, front - 0.07]) m.tube([[x + 0.022, z, 0], [x + 0.022, z, 0.1]], 0.018, BLACK, 7, 'fit', false);
  for (const [y0, y1] of [[0.115, (deck + 0.115) / 2 - 0.005], [(deck + 0.115) / 2 + 0.005, deck - 0.008]]) {
    m.box(0.016, w - 0.016, front, front + 0.014, y0 + 0.012, y1 - 0.012, RUBBER, { skip: ['b0', 'b1'] });
    pad(m, 0.002, w - 0.002, y0, y1, front + 0.012, face, 0.008, 0.007, STEEL, { k: 1 });
    // hinges on the left, a long black grip on the right
    for (const y of [y0 + 0.03, y1 - 0.07]) m.box(0.004, 0.034, face, face + 0.008, y, y + 0.04, CHROME, { skip: ['b0'], bevel: 0.002 });
    const mid = (y0 + y1) / 2;
    for (const y of [mid - 0.12, mid + 0.1]) m.box(w - 0.072, w - 0.05, face, face + 0.024, y, y + 0.02, CHROME, { skip: ['b0', 'b1'] });
    pad(m, w - 0.076, w - 0.046, mid - 0.15, mid + 0.15, face + 0.022, face + 0.04, 0.012, 0.006, BLACK, { k: 2, steps: 1, start: true });
  }
  // the motor's front: its name, how cold it is, a switch, air slots
  pad(m, 0.002, w - 0.002, deck, h - 0.002, front, face - 0.012, 0.006, 0.005, shiny('satin', 0xbcbebc, 0.4), { k: 1, steps: 1 });
  const z = face - 0.012;
  sticker(m, 'barBadge', 0.13, z + 0.004, h - 0.07, 0.17, 0.046, 0.35);
  spin(m, 'z', [w - 0.09, z, h - 0.08], [[0.034, 0], [0.034, 0.009], [0, 0.009]], finish('kitchen', 0xffffff, 0.2), 12, { uv: (p) => disc(p, 'gauge', w - 0.09, h - 0.08, 0.036) });
  m.box(w - 0.18, w - 0.155, z, z + 0.009, h - 0.095, h - 0.065, finish('smooth', 0x8f2f26, 0.3), { skip: ['b0'], bevel: 0.003 });
  for (let i = 0; i < 5; i++) m.box(0.06, w - 0.06, z, z + 0.0045, deck + 0.022 + i * 0.02, deck + 0.032 + i * 0.02, DARK, { skip: ['b0', 'a0', 'a1'] });
  solid(0, w, 0, face, 0.08, h);
};

/** The fronts of the fitted kitchens: painted sage, sky blue, or walnut. */
const FITTED = [
  { front: finish('smooth', 0xa9ae94, 0.42), side: finish('smooth', 0xa3a88f, 0.5), pull: BRASS, sink: finish('slab', 0xe2ddd1, 0.24), stone: MARBLE },
  { front: finish('smooth', 0x9db3bd, 0.4), side: finish('smooth', 0x97acb6, 0.5), pull: CHROME, sink: STEEL, stone: finish('terrazzo', 0xf2ede2, 0.26) },
  { front: finish('wood', 0x8d5f3c, 0.4), side: finish('wood', 0x855938, 0.5), pull: BRASS, sink: STEEL, stone: MARBLE },
  { front: finish('smooth', 0xddd3b8, 0.4), side: finish('smooth', 0xd3c9ae, 0.5), pull: finish('wood', 0x8a5a38, 0.35), sink: finish('slab', 0xe2ddd1, 0.24), stone: finish('terrazzo', 0xd8d2c6, 0.26) },
];

/** Fitted cupboards under a stone top. kind bit 0: without a sink; the rest: which of FITTED. */
const units: Maker = ({ m, w, d, h, kind, solid }) => {
  const look = FITTED[(kind >> 1) % FITTED.length];
  const thick = 0.032;
  const under = h - thick;
  const inner = d - 0.05;
  const face = d - 0.028;
  const plinth = 0.095;
  // the carcass: its two ends, and the dark its doors' gaps show
  for (const [x, o] of [[0.004, -1], [w - 0.004, 1]]) m.plane([x, 0, plinth], [0, inner, 0], [0, 0, under - plinth], [o, 0, 0], look.side, { layer: 'fit', turned: true });
  behind(m, 0.004, w - 0.004, inner, plinth, under);
  m.box(0.01, w - 0.01, 0, d - 0.1, 0, plinth, finish('slab', 0x6e6459, 0.6), { skip: ['b0', 'y0', 'y1'], loose: true });
  // the top with its rounded edge, and the strip that keeps water off the wall
  const has = (kind & 1) === 0;
  const count = Math.max(3, Math.round(w / 0.46));
  const wide = (w - 0.012) / count;
  // (the sink stands over a pair of doors)
  const pair = count > 4 ? 1 : 0;
  const sx = 0.006 + wide * (pair + 1);
  const bowl: [number, number, number, number] = [sx - 0.24, sx + 0.24, 0.13, 0.49];
  m.plane([0.006, 0, h], [w - 0.012, 0, 0], [0, d - 0.006, 0], [0, 0, 1], look.stone, { layer: 'fit', holes: has ? [sinkHole(bowl[0] - 0.006, bowl[1] - 0.006, bowl[2], bowl[3])] : [] });
  m.moulding([[-0.028, -thick], [-0.005, -thick], [0, -thick + 0.005], [0, -0.006], [-0.006, 0]], [[0, 0, h], [0, d, h], [w, d, h], [w, 0, h]], 1, look.stone);
  m.box(0, w, 0, 0.02, h, h + 0.09, look.stone, { bevel: 0.004, skip: ['b0', 'y0'] });
  // doors in pairs, their knobs where they meet; one stack of drawers at the right end
  const [low, high] = [plinth + 0.004, under - 0.006];
  for (let i = 0; i < count - 1; i++) {
    const x0 = 0.006 + i * wide;
    panelled(m, x0 + 0.002, x0 + wide - 0.002, low, high, inner + 0.004, face, look.front);
    const right = (i - pair) % 2 === 0;
    knob(m, right ? x0 + wide - 0.03 : x0 + 0.03, face, high - 0.12, 0.014, look.pull);
  }
  const dx = 0.006 + (count - 1) * wide;
  const each = (high - low) / 4;
  for (let i = 0; i < 4; i++) {
    // (the top one never quite shuts)
    const out = i === 3 ? 0.024 : 0;
    if (out) m.box(dx + 0.02, dx + wide - 0.02, inner, inner + out + 0.004, low + i * each + 0.02, high - 0.025, finish('wood', 0xa07c55), { skip: ['b0', 'b1'] });
    panelled(m, dx + 0.002, dx + wide - 0.002, low + i * each + 0.002, low + (i + 1) * each - 0.002, inner + 0.004 + out, face + out, look.front, 0.03);
    knob(m, dx + wide / 2, face + out, low + (i + 0.5) * each, 0.014, look.pull);
  }
  // the tea towel over its rail, on the first door
  const [rx0, rx1, ry] = [0.006 + wide * 0.14, 0.006 + wide * 0.86, high - 0.045];
  if (wide > 0.38) {
    m.tube([[rx0, face + 0.034, ry], [rx1, face + 0.034, ry]], 0.005, look.pull === CHROME ? CHROME : BRASS, 8, 'fit');
    for (const x of [rx0 + 0.02, rx1 - 0.02]) spin(m, 'z', [x, face, ry], [[0.011, 0], [0.009, 0.004], [0.004, 0.006], [0.004, 0.034]], look.pull === CHROME ? CHROME : BRASS, 7);
    const [tx0, tx1] = [rx0 + 0.05, rx0 + 0.05 + 0.22];
    hanging(m, tx0, tx1, face + 0.034, ry - 0.34, ry + 0.006, 'towelRed', 2);
    // (its shorter end behind the rail)
    const cloth = finish('kitchen', 0xe8e2d6, 0.95);
    const [u0, v0, u1, v1] = ink('towelRed').at;
    const part = (t: number): number => v0 + (v1 - v0) * t;
    m.face([[tx0, face + 0.026, ry - 0.2], [tx1, face + 0.026, ry - 0.19], [tx1, face + 0.028, ry + 0.005], [tx0, face + 0.028, ry + 0.005]], [0, 1, 0], cloth, [[u0, part(0.6)], [u1, part(0.6)], [u1, part(0)], [u0, part(0)]]);
    m.face([[tx0, face + 0.028, ry + 0.005], [tx1, face + 0.028, ry + 0.005], [tx1, face + 0.046, ry + 0.006], [tx0, face + 0.046, ry + 0.006]], [0, 0, 1], cloth, [[u0, part(0.02)], [u1, part(0.02)], [u1, part(0)], [u0, part(0)]]);
  }
  if (has) {
    sinkBowl(m, ...bowl, h, 0.19, look.sink);
    swanTap(m, sx, 0.075, h, 0.17, 0.27, BRASS);
    // plates drying next to it
    const [rx, len] = [bowl[1] + 0.05, 0.31];
    m.box(rx, rx + len, 0.13, 0.43, h, h + 0.014, finish('smooth', 0xb9c4bf, 0.3), { bevel: 0.004, skip: ['y0'] });
    for (const z of [0.175, 0.385]) {
      m.tube(bent([[rx + 0.015, z, h + 0.012], [rx + 0.015, z, h + 0.1], [rx + len - 0.015, z, h + 0.1], [rx + len - 0.015, z, h + 0.012]], 0.02, 1), 0.0045, CHROME, 5, 'fit', false);
    }
    for (let i = 0; i < 4; i++) plateOnEdge(m, rx + 0.075 + i * 0.044, 0.28, h + 0.016, i === 3 ? 0.092 : 0.118, 0.16 + i * 0.012);
    cup(m, rx + len - 0.05, 0.235, h + 0.014, 0.034, 0.06, CERAMIC, 0, 8);
    jars(m, w - 0.09, 0.09, h, Math.max(1, Math.min(3, Math.floor((w - rx - len) / 0.13))));
    solid(sx - 0.09, sx + 0.09, 0.05, 0.1, h, h + 0.09);
    solid(sx - 0.015, sx + 0.015, 0.06, 0.255, h + 0.09, h + 0.28);
    solid(rx, rx + len, 0.13, 0.43, h, h + 0.25);
    // (into the sink itself nothing keeps you from dipping)
    solid(0, w, 0, d, 0, h - 0.19);
    solid(0, bowl[0], 0, d, h - 0.19, h);
    solid(bowl[1], w, 0, d, h - 0.19, h);
    solid(bowl[0], bowl[1], 0, bowl[2], h - 0.19, h);
    solid(bowl[0], bowl[1], bowl[3], d, h - 0.19, h);
  } else {
    // a board leaning on the wall, the good pot, and three jars
    const lean = rounded(0.12, 0.44, 0, 0.34, 0, 0.03, 2);
    const back = (p: P3, t: number): P3 => [p[0], 0.024 + (0.34 - p[1]) * 0.2 + t, h + 0.004 + p[1]];
    loft(m, [lean.map((p) => back(p, 0)).reverse(), lean.map((p) => back(p, 0.02)).reverse()], BOARD, { end: true, upright: true });
    pot(m, 0.42, 0.29, h, 0.115, 0.13, GLAZED, { lid: GLAZED, band: true, ears: BLACK });
    jars(m, w - 0.09, 0.09, h, 3);
    solid(0.12, 0.44, 0, 0.12, h, h + 0.34);
    solid(0.3, 0.54, 0.17, 0.41, h, h + 0.17);
    solid(0, w, 0, d, 0, h);
  }
  solid(w - 0.35, w - 0.03, 0.03, 0.15, h, h + 0.17);
};

/** Olives, pickled turnips and apricot jam, from the right. */
function jars(m: RoomMesh, x: number, z: number, y: number, n: number): void {
  const list = [[0x767545, 0.17], [0xb35a70, 0.19], [0xb8742f, 0.13]];
  for (let i = 0; i < n; i++) jar(m, x - i * 0.108, z + (i % 2) * 0.018, y, 0.046, list[i][1], list[i][0], i === 1 ? finish('smooth', 0xa23c30, 0.4) : BRASS);
}

/** Wall cupboards. 0: two doors and an open end with tins and glasses; 1: open all along. */
const wallUnits: Maker = ({ m, w, d, h, kind, solid }) => {
  const look = FITTED[(kind >> 1) % FITTED.length];
  const inner = d - 0.03;
  const t = 0.018;
  const split = kind & 1 ? 0 : (w * 2) / 3;
  const shelf = h * 0.5;
  // (the frame of the open part stands as far out as the doors)
  const flush = d - 0.006;
  if (split) m.box(0, split, 0, inner, 0, h - 0.02, look.side, { skip: ['b0', 'b1', 'y1', 'a1'] });
  m.box(split, w, 0, flush, 0, h - 0.02, look.side, { skip: ['b0', 'b1', 'y1'] });
  m.moulding([[0, 0], [0.012, 0.004], [0.012, 0.012], [0, 0.02]], [[0, 0, h - 0.02], [0, flush, h - 0.02], [w, flush, h - 0.02], [w, 0, h - 0.02]], 1, look.side);
  m.plane([0, 0, h], [w, 0, 0], [0, flush, 0], [0, 0, 1], look.side, { layer: 'fit', loose: true });
  if (split) {
    behind(m, 0, split, inner, 0, h - 0.02);
    for (const i of [0, 1]) {
      const x0 = (split / 2) * i;
      panelled(m, x0 + 0.002, x0 + split / 2 - 0.002, 0.002, h - 0.024, inner + 0.004, d - 0.006, look.front, 0.05);
      knob(m, i ? x0 + 0.028 : x0 + split / 2 - 0.028, d - 0.006, 0.09, 0.013, look.pull);
    }
  }
  // the open part: a box you look into, with one shelf
  const [x0, x1] = [split + t, w - t];
  const pale = finish(look.front.stuff, look.front.stuff === 'wood' ? 0xb08a62 : 0xd6cfba, 0.55);
  const back = 0.012;
  const [w1, z1] = [x1 - x0, flush - back];
  m.plane([x0, back, t], [w1, 0, 0], [0, 0, h - 0.02 - 2 * t], [0, 1, 0], pale, { layer: 'fit', loose: true });
  for (const [x, o] of [[x0, 1], [x1, -1]]) m.plane([x, back, t], [0, z1, 0], [0, 0, h - 0.02 - 2 * t], [o, 0, 0], pale, { layer: 'fit', loose: true, turned: true });
  m.plane([x0, back, t], [w1, 0, 0], [0, z1, 0], [0, 0, 1], pale, { layer: 'fit', loose: true });
  m.plane([x0, back, h - 0.02 - t], [w1, 0, 0], [0, z1, 0], [0, 0, -1], pale, { layer: 'fit', loose: true });
  for (const [a0, a1, y0, y1] of [[split, w, 0, t], [split, w, h - 0.02 - t, h - 0.02], [split, x0, t, h - 0.02 - t], [x1, w, t, h - 0.02 - t]]) m.plane([a0, flush, y0], [a1 - a0, 0, 0], [0, 0, y1 - y0], [0, 1, 0], look.side, { layer: 'fit', turned: a1 - a0 < y1 - y0 });
  m.box(x0, x1, back, flush - 0.02, shelf - 0.008, shelf + 0.008, pale, { skip: ['a0', 'a1', 'b0'], loose: true });
  // tins below, glasses above
  const names: PrintName[] = ['ghee', 'coffee', 'tea', 'chickpea', 'tomato', 'biscuit'];
  const cans = Math.max(3, Math.floor(w1 / 0.115));
  for (let i = 0; i < Math.min(cans, 7); i++) {
    const r = i % 3 === 2 ? 0.038 : 0.046;
    tin(m, x0 + 0.056 + ((w1 - 0.112) * i) / (Math.min(cans, 7) - 1), 0.13 + (i % 2) * 0.05, t, r, i % 3 === 2 ? 0.1 : 0.14 - (i % 2) * 0.02, names[i % 6], (i % 3) * 0.3 - 0.3);
  }
  for (let i = 0; i < Math.min(8, Math.floor(w1 / 0.085)); i++) for (const z of split ? [0.1, 0.2] : [0.18]) if (z > 0.15 || i !== 1) drinkingGlass(m, x0 + 0.05 + i * 0.085, z, shelf + 0.008, 0.032, 0.105, { sides: 8 });
  if (split) solid(0, split, 0, d, 0, h);
  solid(split, w, 0, d, 0, h);
};

/** A gas cooker, four burners and an oven. kind 1: a darker, coffee-coloured one. */
const cooker: Maker = ({ m, w, d, h, kind, solid }) => {
  const paint = kind % 2 ? finish('smooth', 0x5a4335, 0.24) : ENAMEL;
  const front = d - 0.06;
  const face = d - 0.03;
  const deck = h - 0.04;
  m.box(0, w, 0.012, front, 0.05, deck - 0.02, paint, { skip: ['b0', 'b1', 'y0', 'y1'] });
  behind(m, 0, w, front, 0.05, deck - 0.02);
  for (const x of [0.03, w - 0.07]) for (const z of [0.05, front - 0.06]) m.box(x, x + 0.04, z, z + 0.04, 0, 0.05, BLACK, { skip: ['y0', 'y1'] });
  // the drawer for trays, the oven door with its window and rail
  pad(m, 0.003, w - 0.003, 0.055, 0.175, front, face - 0.004, 0.01, 0.007, paint, { k: 2 });
  m.box(w / 2 - 0.09, w / 2 + 0.09, face - 0.004, face + 0.004, 0.142, 0.154, CHROME, { skip: ['b0'], bevel: 0.003 });
  const [o0, o1] = [0.18, 0.7];
  const ring = (ex: number, e0: number, e1: number, z: number, r: number): P3[] => stood(rounded(0.003 + ex, w - 0.003 - ex, o0 + e0, o1 - e1, z, r, 2));
  loft(m, [ring(0, 0, 0, front, 0.01), ring(0, 0, 0, face - 0.007, 0.01), ring(0.002, 0.002, 0.002, face - 0.002, 0.009), ring(0.007, 0.007, 0.007, face, 0.006), ring(0.095, 0.12, 0.15, face, 0.03), ring(0.099, 0.124, 0.154, face - 0.006, 0.028)], paint, { end: GLASS_DARK });
  const rail = o1 - 0.075;
  for (const x of [0.07, w - 0.07]) m.box(x - 0.011, x + 0.011, face, face + 0.026, rail - 0.011, rail + 0.011, CHROME, { skip: ['b0'], bevel: 0.003 });
  m.tube([[0.045, face + 0.024, rail], [w - 0.045, face + 0.024, rail]], 0.0095, CHROME, 8);
  // the panel with its dials
  const [p0, p1] = [0.706, deck - 0.024];
  const width = w - 0.006;
  pad(m, 0.003, w - 0.003, p0, p1, front, face, 0.008, 0.006, finish('kitchen', 0xffffff, 0.24), { k: 1, uv: across('cookerPanel', 0.003, p0, width, p1 - p0) });
  for (let i = 0; i < 5; i++) dial(m, 0.003 + (width * (i === 4 ? 166 : 25 + i * 33.5)) / 240, face, p1 - ((p1 - p0) * 27) / 52, 0.0205, BLACK, [0, 0.7, 0, 0, -0.9][i]);
  // the top: a shallow enamel tray with a raised edge and an upstand at the back
  m.box(0, w, 0.008, d - 0.012, deck - 0.022, deck + 0.006, paint, { bevel: 0.005, skip: ['b0', 'y1', 'y0'] });
  m.moulding([[0, 0.001], [-0.012, 0.001], [-0.018, -0.008]], [[w - 0.005, 0.03, deck + 0.005], [w - 0.005, d - 0.017, deck + 0.005], [0.005, d - 0.017, deck + 0.005], [0.005, 0.03, deck + 0.005]], -1, paint);
  m.plane([0.022, 0.03, deck - 0.003], [w - 0.044, 0, 0], [0, d - 0.064, 0], [0, 0, 1], paint, { layer: 'fit' });
  m.box(0, w, 0.008, 0.032, deck - 0.005, h + 0.03, paint, { bevel: 0.006, skip: ['b0', 'y0'] });
  const [xs, zs] = [[w * 0.27, w * 0.73], [0.17, d - 0.16]];
  for (const [i, x] of xs.entries()) {
    for (const [j, z] of zs.entries()) {
      const r = [[0.036, 0.047], [0.042, 0.03]][i][j];
      spin(m, 'y', [x, z, deck - 0.003], [[r + 0.012, 0], [r, 0.008], [r - 0.002, 0.016]], ALU, 11);
      spin(m, 'y', [x, z, deck + 0.013], [[r + 0.002, 0], [r, 0.009], [0, 0.009]], CAST, 11);
    }
    grate(m, x - 0.118, x + 0.118, zs[0] - 0.115, zs[1] + 0.115, deck - 0.003, h, zs);
  }
  pot(m, xs[0], zs[0] + 0.005, h, 0.105, 0.125, kind % 2 ? GLAZED : glazed(0xd2503a), { lid: kind % 2 ? GLAZED : glazed(0xd2503a), band: kind % 2 === 1, ears: BLACK });
  // a small coffee pot in front, its long handle out to the right
  rakweh(m, xs[1], zs[1], h, 0.036, 0.075, COPPER, 0.6);
  solid(0, w, 0, face, 0, h);
  solid(xs[0] - 0.12, xs[0] + 0.12, zs[0] - 0.1, zs[0] + 0.11, h, h + 0.17);
  solid(xs[1] - 0.04, xs[1] + 0.04, zs[1] - 0.04, zs[1] + 0.04, h, h + 0.08);
};

/** The knob of a tap or a switch: round, with a grip across it turned by `turn`. */
function dial(m: RoomMesh, x: number, z: number, y: number, r: number, f: Finish, turn: number): void {
  spin(m, 'z', [x, z, y], [[r, 0], [r * 0.94, 0.009], [0, 0.009]], f, 11);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (a: number, b: number, o: number): P3 => [x + a * c + b * s, z + o, y - a * s + b * c];
  const ring = (e: number, o: number): P3[] => [at(r * 0.28 - e, r * 0.95 - e, o), at(r * 0.28 - e, -r * 0.95 + e, o), at(-r * 0.28 + e, -r * 0.95 + e, o), at(-r * 0.28 + e, r * 0.95 - e, o)];
  loft(m, [ring(0, 0.009), ring(0.0015, 0.023)], f, { end: true });
}

/** A cast iron grate over a row of burners: a frame on feet, fingers reaching in over each. */
function grate(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, foot: number, top: number, at: readonly number[]): void {
  const t = 0.01;
  const low = top - 0.011;
  const beam = (a0: number, a1: number, b0: number, b1: number): void => m.box(a0, a1, b0, b1, low, top, CAST, { skip: ['y0'] });
  beam(x0, x0 + t, z0, z1);
  beam(x1 - t, x1, z0, z1);
  for (const z of [z0, (z0 + z1) / 2 - t / 2, z1 - t]) beam(x0 + t, x1 - t, z, z + t);
  const x = (x0 + x1) / 2;
  for (const z of at) {
    for (const s of [-1, 1]) {
      m.box(x + s * 0.028, s < 0 ? x0 + t : x1 - t, z - t / 2, z + t / 2, low, top, CAST, { skip: ['y0', s < 0 ? 'a0' : 'a1'] });
      const wall = s < 0 ? (z === at[0] ? z0 + t : (z0 + z1) / 2 + t / 2) : z === at[at.length - 1] ? z1 - t : (z0 + z1) / 2 - t / 2;
      m.box(x - t / 2, x + t / 2, z + s * 0.028, wall, low, top, CAST, { skip: ['y0'] });
    }
  }
  for (const a of [x0, x1 - t]) for (const b of [z0, z1 - t]) m.box(a, a + t, b, b + t, foot, low, CAST, { skip: ['y0', 'y1'] });
}

/** A coffee pot for the flame: wide at the foot, a lip, a long handle turned `turn` from the right. */
function rakweh(m: RoomMesh, x: number, z: number, y: number, r: number, h: number, f: Finish, turn: number): void {
  spin(m, 'y', [x, z, y], [[r * 0.9, 0], [r, h * 0.12], [r * 0.94, h * 0.45], [r * 0.7, h * 0.78], [r * 0.86, h], [r * 0.8, h], [r * 0.64, h * 0.78], [0, h * 0.78]], f, 10);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (q: number, dy: number): P3 => [x + c * q, z + s * q, y + dy];
  m.tube([at(r * 0.75, h * 0.86), at(r * 1.6, h * 0.98), at(r * 1.6 + 0.12, h * 1.35)], 0.0055, f, 6);
}

/** The coffee house's range: an open steel stand with big gas rings, and big pots. */
const range: Maker = ({ m, w, d, h, solid }) => {
  const deck = h - 0.045;
  const f = shiny('satin', 0xc6c7c3, 0.42);
  for (const x of [0.012, w - 0.052]) for (const z of [0.02, d - 0.062]) m.box(x, x + 0.04, z, z + 0.04, 0, deck - 0.03, f, { skip: ['y0', 'y1'] });
  // the top, its edges folded down
  m.box(0, w, 0.006, d - 0.01, deck - 0.05, deck, f, { bevel: 0.004, skip: ['y0'] });
  m.plane([0, 0.006, deck - 0.05], [w, 0, 0], [0, d - 0.016, 0], [0, 0, -1], finish('steel', 0x76756f, 0.6), { layer: 'fit', loose: true });
  m.box(0, w, 0.006, 0.022, deck, h + 0.1, f, { bevel: 0.003, skip: ['b0', 'y0'] });
  // the shelf underneath, with the stockpot nobody needs today and an upturned pan
  m.box(0.02, w - 0.02, 0.03, d - 0.03, 0.17, 0.19, f, { skip: ['y0'], bevel: 0.003 });
  pot(m, 0.27, 0.32, 0.19, 0.165, 0.24, ALU, { lid: ALU, ears: ALU });
  spin(m, 'y', [0.66, 0.32, 0.19], [[0.142, 0], [0.135, 0.012], [0.12, 0.112], [0.11, 0.12], [0, 0.12]], ALU, 14);
  // the gas rail in front with a tap for each ring
  const gy = deck - 0.095;
  m.tube([[0.03, d - 0.035, gy], [w - 0.03, d - 0.035, gy]], 0.013, BRASS, 8);
  const rings = [[w * 0.25, 0.3, 0.155], [w * 0.74, 0.3, 0.155]] as const;
  for (const x of [0.13, w * 0.5, w - 0.13]) {
    spin(m, 'z', [x, d - 0.026, gy], [[0.013, 0], [0.013, 0.012], [0, 0.012]], BRASS, 8);
    dial(m, x, d - 0.014, gy, 0.021, finish('smooth', 0x8e2c24, 0.35), x < w / 2 ? 0.5 : 0);
  }
  for (const [x, z, r] of rings) {
    // a ring of jets on its arms, inside a heavy iron stand
    for (const q of [r * 0.62, r * 0.3]) spin(m, 'y', [x, z, deck], [[q + 0.013, 0.002], [q + 0.004, 0.022], [q - 0.012, 0.016]], CAST, 10);
    m.box(x - r * 0.62, x + r * 0.62, z - 0.009, z + 0.009, deck, deck + 0.014, CAST, { skip: ['y0', 'a0', 'a1'] });
    const s = r + 0.035;
    for (const o of [-1, 1]) {
      m.box(x - s, x + s, z + o * s - 0.008, z + o * s + 0.008, h - 0.018, h, CAST, { skip: ['y0'] });
      m.box(x + o * s - 0.008, x + o * s + 0.008, z - s + 0.008, z + s - 0.008, h - 0.018, h, CAST, { skip: ['y0', 'b0', 'b1'] });
      m.box(x + o * 0.045, x + o * (s - 0.008), z - 0.007, z + 0.007, h - 0.018, h, CAST, { skip: ['y0'] });
      m.box(x - 0.007, x + 0.007, z + o * 0.045, z + o * (s - 0.008), h - 0.018, h, CAST, { skip: ['y0'] });
      for (const q of [-1, 1]) m.box(x + o * s - 0.008, x + o * s + 0.008, z + q * s - 0.008, z + q * s + 0.008, deck, h - 0.018, CAST, { skip: ['y0', 'y1'] });
    }
  }
  pot(m, rings[0][0], rings[0][1], h, 0.165, 0.21, ALU, { lid: ALU, ears: ALU, sides: 16 });
  kettle(m, rings[1][0], rings[1][1], h, 0.125, COPPER);
  solid(0, w, 0, d - 0.01, deck - 0.12, h);
  solid(0.02, w - 0.02, 0.03, d - 0.03, 0.15, 0.2);
  for (const x of [0, w - 0.06]) for (const z of [0.01, d - 0.07]) solid(x, x + 0.06, z, z + 0.06, 0, deck);
  solid(0.09, 0.45, 0.15, 0.49, 0.19, 0.47);
  solid(0.52, 0.8, 0.18, 0.46, 0.19, 0.31);
  solid(rings[0][0] - 0.18, rings[0][0] + 0.18, 0.13, 0.47, h, h + 0.26);
  solid(rings[1][0] - 0.13, rings[1][0] + 0.13, 0.17, 0.43, h, h + 0.27);
};

/** A big kettle: round shoulders, a spout to the left, a hoop over it. */
function kettle(m: RoomMesh, x: number, z: number, y: number, r: number, f: Finish, sides = 14): void {
  spin(m, 'y', [x, z, y], [[r * 0.96, 0], [r, r * 0.3], [r * 0.93, r * 0.8], [r * 0.7, r * 1.16], [r * 0.42, r * 1.3]], f, sides);
  spin(m, 'y', [x, z, y + r * 1.3], [[r * 0.46, 0], [r * 0.1, r * 0.16]], f, sides - 4);
  spin(m, 'y', [x, z, y + r * 1.44], [[r * 0.08, 0], [r * 0.13, r * 0.1], [0, r * 0.17]], f, 6);
  const spout = ([[0.86, 0.4, 0.17], [1.16, 0.62, 0.13], [1.34, 1, 0.09], [1.48, 1.14, 0.08]] as const).map(([q, up, s]) => oval(0, 0, r * s, r * s, 0, 6).map(([a, b]): P3 => [x - r * q + a * 0.75, z + b, y + r * up + a * 0.65]));
  loft(m, spout, f, { end: DARK });
  const hoop = [0, 1, 2, 3, 4, 5].map((i): P3 => {
    const a = Math.PI * (i / 5);
    return [x + r * 0.76 * Math.cos(a), z, y + r * 1.04 + r * 1.02 * Math.sin(a)];
  });
  m.tube(hoop, Math.max(0.0045, r * 0.055), f, 5, 'fit', false);
}

/** One bottle of cooking gas: grey-blue steel, its valve inside a collar. */
function bottle(m: RoomMesh, x: number, z: number, h: number, r: number, f: Finish, turn = 0): void {
  const n = 12;
  spin(m, 'y', [x, z, 0], [[r * 0.72, 0], [r * 0.72, 0.036]], f, n);
  const top = h - 0.12;
  spin(m, 'y', [x, z, 0], [[r * 0.72, 0.032], [r * 0.94, 0.052], [r, 0.09], [r, top - 0.08], [r * 0.93, top - 0.036], [r * 0.7, top - 0.006], [0, top + 0.008]], f, n);
  // (the label bends where the bottle's own sides do and stops below the shoulder, or its corners would stand off)
  const side = (2 * Math.PI) / n;
  wrap(m, x, z, r + 0.004, top - 0.198, top - 0.086, ink('gasBand', 0.6), (Math.round(turn / side) - 2) * side, 4 * side, 4);
  // the collar: two uprights and a ring to carry it by, open between them
  const ringAt = (y: number, q: number, a0: number, a1: number, n: number): P3[] => {
    const arc = Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n);
    const p = (a: number, k: number): P3 => [x + k * Math.cos(a), z + k * Math.sin(a), y];
    return [...arc.map((a) => p(a, q)), ...arc.reverse().map((a) => p(a, q - 0.007))];
  };
  const c = r * 0.62;
  for (const a of [turn + 0.35, turn + Math.PI + 0.35]) loft(m, [ringAt(top - 0.005, c, a, a + 1.5, 3), ringAt(h - 0.03, c, a, a + 1.5, 3)], f);
  spin(m, 'y', [x, z, 0], [[c + 0.001, h - 0.034], [c + 0.004, h - 0.006], [c - 0.004, h], [c - 0.01, h - 0.034]], f, n);
  spin(m, 'y', [x, z, top + 0.006], [[0.02, 0], [0.013, 0.05]], BRASS, 6);
  m.tube([[x, z, top + 0.038], [x + 0.034 * Math.sin(turn), z + 0.034 * Math.cos(turn), top + 0.038]], 0.009, BRASS, 5);
  spin(m, 'y', [x, z, top + 0.054], [[0.022, 0], [0.024, 0.015], [0, 0.015]], finish('smooth', 0x8f3026, 0.45), 8);
}

const GAS = finish('smooth', 0x71828c, 0.5);
/** The regulator screwed on a gas bottle's valve at (x, z), `y` high. */
const regulator = (m: RoomMesh, x: number, z: number, y: number): void => spin(m, 'y', [x, z, y - 0.012], [[0.018, 0], [0.028, 0.006], [0.028, 0.02], [0.014, 0.028], [0, 0.028]], ALU, 9, { start: true });
const HOSE = finish('smooth', 0xb4602c, 0.6);

/** The bottle beside the cooker, which stands on its right. */
const gasBottle: Maker = ({ m, w, d, h, solid }) => {
  bottle(m, w / 2, d / 2, h, Math.min(w, d) / 2 - 0.008, GAS);
  // the hose goes behind the cooker, close by
  const y = h - 0.076;
  regulator(m, w / 2 - 0.012, d / 2 + 0.055, y);
  m.tube(bent([[w / 2 + 0.01, d / 2 + 0.05, y], [w / 2 + 0.09, d / 2 + 0.03, y + 0.05], [w - 0.02, 0.08, y - 0.01], [w + 0.016, 0.02, y - 0.09]], 0.05, 3), 0.008, HOSE, 6, 'fit', false);
  const e = 0.03;
  solid(e, w - e, 0, d, 0, h - 0.13);
  solid(w / 2 - 0.1, w / 2 + 0.1, d / 2 - 0.1, d / 2 + 0.1, h - 0.13, h);
};

/** Two of them, one in use: its regulator and the hose to the wall. */
const gasBottles: Maker = ({ m, w, d, h, solid }) => {
  const r = Math.min(0.157, d / 2 - 0.01);
  const [xa, xb] = [r + 0.012, w - r - 0.012];
  bottle(m, xa, d / 2, h, r, GAS, -0.2);
  bottle(m, xb, d / 2 + 0.02, h, r, finish('smooth', 0x7c8a8a, 0.55), 0.35);
  // the regulator, and an orange hose from it to the tap on the wall (gasPipe)
  const y = h - 0.076;
  regulator(m, xa - 0.012, d / 2 + 0.055, y);
  const pipe = xa + 0.23;
  m.tube(bent([[xa + 0.01, d / 2 + 0.05, y], [xa + 0.1, d / 2 + 0.02, h + 0.004], [xa + 0.2, d / 2 - 0.05, h - 0.14], [pipe, 0.055, h - 0.25], [pipe, 0.03, h - 0.25]], 0.05, 2), 0.008, HOSE, 6, 'fit', false);
  for (const x of [xa, xb]) {
    solid(x - r + 0.02, x + r - 0.02, d / 2 - r, d / 2 + r, 0, h - 0.13);
    solid(x - 0.1, x + 0.1, d / 2 - 0.1, d / 2 + 0.1, h - 0.13, h);
  }
};

/** The kitchen's gas tap on the wall, and from it the copper pipe up and through the wall. */
const gasPipe: Maker = ({ m, w, d, h, solid }) => {
  const [x, tap, high] = [w / 2, 0.06, h - 0.025];
  m.box(x - 0.03, x + 0.03, 0, 0.012, 0.02, 0.1, ALU, { bevel: 0.003, skip: ['b0'] });
  spin(m, 'z', [x, 0.012, tap], [[0.016, 0], [0.013, 0.02], [0.009, 0.026]], BRASS, 9);
  m.box(x - 0.004, x + 0.004, 0.03, 0.036, tap, tap + 0.04, finish('smooth', 0xa3352a, 0.4), { bevel: 0.002 });
  m.tube(bent([[x, 0.02, tap + 0.04], [x, 0.02, high], [x, 0, high]], 0.016, 3), 0.007, COPPER, 8, 'fit', false);
  spin(m, 'z', [x, 0, high], [[0.022, 0], [0.018, 0.006], [0.008, 0.008]], BRASS, 10);
  for (const k of [0.25, 0.55, 0.85]) m.box(x - 0.013, x + 0.013, 0, 0.029, h * k - 0.01, h * k + 0.01, ALU, { bevel: 0.003, skip: ['b0'] });
  solid(0, w, 0, d, 0, h);
};

/** An electric water heater lying along the wall under the ceiling. */
const waterHeater: Maker = ({ m, w, d, h, solid }) => {
  const r = Math.min(d - 0.05, h) / 2 - 0.006;
  const [z, y] = [d - r - 0.012, h - r - 0.004];
  const end: P2[] = [[r * 0.62, 0.016], [r * 0.92, 0.05], [r, 0.105]];
  spin(m, 'x', [0, z, y], [[0, 0.004], ...end, ...end.map(([q, a]): P2 => [q, w - a]).reverse(), [0, w - 0.004]], ENAMEL, 16);
  for (const x of [w * 0.24, w * 0.76]) {
    // a strap round it, on an iron bracket out of the wall
    spin(m, 'x', [x, z, y], [[r + 0.004, -0.018], [r + 0.004, 0.018]], finish('smooth', 0xc9c4b6, 0.4), 16);
    m.box(x - 0.018, x + 0.018, 0, z - r + 0.03, y - 0.05, y + 0.05, finish('iron', 0x8b8880, 0.6), { skip: ['b0', 'b1'] });
    m.box(x - 0.03, x + 0.03, 0, 0.008, y - 0.1, y + 0.1, finish('iron', 0x8b8880, 0.6), { skip: ['b0'], bevel: 0.002 });
  }
  // cold in, hot out, a safety valve on the cold
  for (const [x, c] of [[w * 0.42, 0xa3352c], [w * 0.58, 0x38597f]] as const) {
    m.tube(bent([[x, z - 0.02, y - r + 0.01], [x, z - 0.02, 0.03], [x, 0.02, 0.03], [x, 0.001, 0.03]], 0.04, 1), 0.01, COPPER, 6, 'fit', false);
    spin(m, 'y', [x, z - 0.02, y - r - 0.012], [[0.017, 0], [0.017, 0.022]], finish('smooth', c, 0.4), 7);
    spin(m, 'z', [x, 0, 0.03], [[0.026, 0.001], [0.01, 0.009]], CHROME, 8);
  }
  // the gauge and the red lamp in front, below its name
  const front = z + r;
  const gx = w * 0.5;
  spin(m, 'z', [gx, front - 0.02, y - 0.05], [[0.045, 0], [0.043, 0.03], [0, 0.03]], finish('kitchen', 0xffffff, 0.2), 14, { uv: (p) => disc(p, 'gauge', gx, y - 0.05, 0.047) });
  spin(m, 'z', [gx + 0.09, front - 0.02, y - 0.05], [[0.013, 0], [0.013, 0.024]], CHROME, 8);
  spin(m, 'z', [gx + 0.09, front, y - 0.05], [[0.01, 0.003], [0.008, 0.009], [0, 0.009]], finish('glow', 0x7a1208), 8);
  sticker(m, 'cookerBadge', gx, front + 0.004, y + 0.035, 0.13, 0.031, 0.3);
  solid(0.02, w - 0.02, d - 2 * r - 0.012, d - 0.012, y - r * 0.86, h);
  solid(w * 0.22, w * 0.78, 0, d - 2 * r, y - 0.05, y + 0.05);
  solid(w * 0.4, w * 0.6, 0, z, 0.02, y - r * 0.86);
};

// ------------------------------------------------------------------ bathrooms
/** A lavatory with its cistern. 0: the lid up; 1: the lid down. */
const wc: Maker = ({ m, w, d, h, kind, solid }) => {
  const cx = w / 2;
  const rim = 0.395;
  const n = 20;
  /** The outline of the pan: flat towards the cistern, an egg in front. */
  const pan = (e: number, y: number, z0 = 0.2): P3[] =>
    oval(0, 0, 1, 1, y, n).map(([c, s]): P3 => {
      const zm = z0 + (d - z0) * 0.42;
      const back = s < -1e-9;
      return [cx + (0.183 - e) * pow(c, back ? 0.62 : 0.95), zm + (back ? zm - z0 - e : d - 0.004 - zm - e) * pow(s, back ? 0.62 : 0.95), y];
    });
  const foot = (rx: number, z0: number, z1: number, y: number): P3[] => oval(cx, (z0 + z1) / 2, rx, (z1 - z0) / 2, y, n, 0.88);
  loft(m, [foot(0.122, 0.1, 0.5, 0), foot(0.118, 0.104, 0.496, 0.02), foot(0.098, 0.116, 0.474, 0.06), foot(0.096, 0.12, 0.476, 0.14), foot(0.112, 0.124, 0.52, 0.22), foot(0.147, 0.128, 0.594, 0.3), foot(0.174, 0.13, 0.642, 0.36), pan(0, rim - 0.01, 0.13), pan(0.008, rim, 0.135)], CERAMIC);
  const open = kind % 2 === 0;
  if (open) loft(m, [pan(0.008, rim, 0.135), pan(0.045, rim), pan(0.056, rim - 0.05), oval(cx, 0.385, 0.098, 0.125, rim - 0.12, n), oval(cx, 0.35, 0.062, 0.078, rim - 0.165, n)], CERAMIC, { end: finish('smooth', 0xa9b5b0, 0.03) });
  else lid(m, pan(0.008, rim, 0.135), [0, 0, 1], CERAMIC, {}, 0);
  const plastic = finish('smooth', 0xdedacd, 0.22);
  const seat = rim + 0.006;
  if (open) {
    loft(m, [pan(0.003, seat), pan(-0.001, seat + 0.008), pan(0.008, seat + 0.017), pan(0.04, seat + 0.018), pan(0.053, seat + 0.01), pan(0.053, seat - 0.002)], plastic);
    // the lid against the cistern: the outline of the seat, turned up on its hinge
    const hinge: P2 = [0.212, seat + 0.026];
    const tip = (e: number, t: number): P3[] =>
      pan(e, 0).map(([x, z]): P3 => {
        const q = z - 0.2;
        return [x, hinge[0] - q * 0.09 + t, hinge[1] + q * 0.8];
      });
    loft(m, [tip(0, 0).reverse(), tip(0, 0.009).reverse(), tip(0.008, 0.015).reverse()], plastic, { end: true });
  } else loft(m, [pan(0.003, seat), pan(-0.001, seat + 0.008), pan(0, seat + 0.017), pan(0.003, seat + 0.019), pan(0, seat + 0.021), pan(0.001, seat + 0.033), pan(0.012, seat + 0.041), pan(0.07, seat + 0.046)], plastic, { end: true });
  for (const s of [-1, 1]) m.box(cx + s * 0.075 - 0.02, cx + s * 0.075 + 0.02, 0.185, 0.215, rim, seat + 0.028, plastic, { bevel: 0.006, skip: ['y0'] });
  // the cistern: a little wider at the top, a lid with a rim, a chromed button
  const tank = (e: number, y: number, z1 = 0.178): P3[] => jacket(e, w - e, 0.004, z1 - e, y, 0.032, 2);
  const lidAt = h - 0.036;
  loft(m, [tank(0.03, rim + 0.004), tank(0.017, rim + 0.02), tank(0.006, lidAt)], CERAMIC, { open: true, start: true });
  loft(m, [tank(0.004, lidAt), tank(-0.004, lidAt + 0.004), tank(-0.004, lidAt + 0.022), tank(0.002, lidAt + 0.03), tank(0.02, lidAt + 0.034)], CERAMIC, { open: true, start: true, end: true });
  spin(m, 'y', [cx, 0.09, h - 0.002], [[0.027, 0], [0.025, 0.004], [0.021, 0.004], [0.02, 0.008], [0, 0.008]], CHROME, 12);
  // the feed from a stop tap in the wall
  const px = 0.035;
  spin(m, 'z', [px, 0, 0.19], [[0.024, 0.001], [0.01, 0.007], [0.01, 0.048], [0.015, 0.052], [0.015, 0.068], [0, 0.068]], CHROME, 6);
  m.tube([[px, 0.034, 0.19], [px, 0.034, 0.27], [px + 0.02, 0.06, 0.34], [px + 0.02, 0.06, rim + 0.01]], 0.006, CHROME, 5, 'fit', false);
  // the brush in its pot, in the corner beside the pan
  const [bx, bz] = [w - 0.045, 0.045];
  spin(m, 'y', [bx, bz, 0], [[0.04, 0], [0.044, 0.02], [0.038, 0.12], [0.03, 0.125], [0.028, 0.1]], CERAMIC, 12);
  m.tube([[bx, bz, 0.09], [bx, bz, 0.36]], 0.006, plastic, 6);
  solid(0, w, 0, 0.18, rim, h);
  solid(0.03, w - 0.03, 0.12, d - 0.02, 0.24, rim + (open ? 0.03 : 0.05));
  solid(cx - 0.11, cx + 0.11, 0.1, 0.5, 0, 0.24);
};

/** The bowl of a wash basin, its top at `y`, with its two taps and a drain. */
function washBowl(m: RoomMesh, w: number, d: number, y: number, deep: number): void {
  const out = (e: number, dy: number, back = 0.002): P3[] => dee(e, w - e, back, d - e, y + dy, 22);
  const z0 = 0.135;
  const bowl = (e: number, dy: number): P3[] => dee(0.05 + e, w - 0.05 - e, z0 + e * 0.8, d - 0.045 - e, y + dy, 22, 0.92, 0.72);
  loft(m, [out(0.16, -deep - 0.04, 0.1), out(0.1, -deep * 0.95, 0.05), out(0.035, -deep * 0.5, 0.012), out(0.004, -0.032), out(0, -0.01), out(0.008, 0), bowl(-0.002, -0.001), bowl(0.01, -0.012), bowl(0.03, -deep * 0.6), bowl(0.075, -deep * 0.92), bowl(0.12, -deep)], CERAMIC, { start: true, end: true });
  const [cx, cz] = [w / 2, (z0 + d - 0.045) / 2 - 0.012];
  drain(m, cx, cz, y - deep, 0.03);
  // the overflow, a slot under the taps
  spin(m, 'z', [cx, z0 + 0.02, y - 0.036], [[0.012, 0], [0.012, 0.004], [0, 0.004]], finish('steel', 0x6d6a64, 0.4), 8);
  for (const [s, c] of [[-1, 0xa3352c], [1, 0x38597f]] as const) pillarTap(m, cx + s * 0.1, 0.072, y - 0.001, BRASS, c, 0.085);
}

/** A cake of olive oil soap, worn round. */
const soapCake = (m: RoomMesh, x: number, z: number, y: number): void => {
  const at = (e: number, dy: number): P3[] => rounded(x - 0.036 + e, x + 0.036 - e, z - 0.022 + e, z + 0.022 - e, y + dy, 0.016 - e / 2, 2);
  loft(m, [at(0.004, 0), at(0, 0.008), at(0.003, 0.018), at(0.014, 0.023)], finish('smooth', 0x9a9a62, 0.55), { end: true });
};

/** A wash basin on a pedestal. */
const basin: Maker = ({ m, w, d, h, solid }) => {
  washBowl(m, w, d, h, 0.135);
  const [cx, z] = [w / 2, d * 0.4];
  const leg = (rx: number, rz: number, y: number): P3[] => oval(cx, z, rx, rz, y, 14, 0.78);
  const neck = h - 0.17;
  loft(m, [leg(0.115, 0.11, 0), leg(0.114, 0.109, 0.022), leg(0.1, 0.097, 0.036), leg(0.083, 0.081, 0.085), leg(0.072, 0.071, 0.2), leg(0.069, 0.069, 0.34), leg(0.074, 0.076, 0.48), leg(0.088, 0.092, 0.59), leg(0.112, 0.116, neck)], CERAMIC);
  soapCake(m, w - 0.065, 0.075, h);
  drinkingGlass(m, 0.07, 0.07, h, 0.033, 0.095);
  solid(0, w, 0, d, h - 0.13, h);
  solid(cx - 0.13, cx + 0.13, 0.05, z + 0.13, h - 0.2, h - 0.13);
  solid(cx - 0.1, cx + 0.1, z - 0.1, z + 0.1, 0, h - 0.2);
};

/** A smaller basin hung on the wall, its pipes and its trap for all to see. */
const handBasin: Maker = ({ m, w, d, h, solid }) => {
  washBowl(m, w, d, h, 0.12);
  const cx = w / 2;
  trap(m, cx, 0.2, h - 0.16, h - 0.37, CHROME);
  feeds(m, cx - 0.13, cx + 0.13, h - 0.36, 0.072, h - 0.05, CHROME);
  soapCake(m, w - 0.055, 0.08, h);
  solid(0, w, 0, d, h - 0.11, h);
  solid(cx - 0.1, cx + 0.1, 0.05, 0.32, h - 0.17, h - 0.11);
  solid(cx - 0.04, cx + 0.04, 0, 0.24, h - 0.42, h - 0.17);
};

/** An enamelled bath. 0: boxed in with tiles, a row of painted ones on top; 1: a panelled front. */
const bath: Maker = ({ m, w, d, h, kind, solid }) => {
  const lip = 0.032;
  const at = (e: number, y: number, r: number): P3[] => rounded(e, w - e, e, d - e, y, r, 4);
  const well = (e: number, y: number, r: number): P3[] => rounded(0.085 + e * 1.1, w - 0.075 - e * 2.2, 0.075 + e, d - 0.075 - e, y, r, 4);
  loft(m, [at(0.02, h - lip, 0.03), at(0, h - lip, 0.04), at(0, h - 0.012, 0.04), at(0.004, h - 0.003, 0.038), at(0.014, h, 0.034), well(-0.012, h, 0.13), well(-0.002, h - 0.006, 0.13), well(0.006, h - 0.022, 0.13), well(0.05, h - 0.31, 0.14), well(0.068, h - 0.37, 0.14), well(0.115, h - 0.4, 0.12)], finish('smooth', 0xe4e0d4, 0.12), { end: true });
  const [front, side] = [d - 0.03, 0.022];
  const y1 = h - lip;
  if (kind % 2 === 0) {
    const glaze = finish('glaze', 0xe9e4d6);
    // whole tiles from the top down and from one end to the other; what is cut is cut at the wall
    const count = Math.floor(w / 0.1 + 0.01);
    const x0 = Math.max(0.003, (w - count * 0.1) / 2);
    const [low, deep] = [0.1 - (y1 % 0.1), front - 0.002];
    m.plane([x0, front, 0], [w - 2 * x0, 0, 0], [0, 0, y1], [0, 1, 0], glaze, { layer: 'fit', uv0: [x0 < 0.004 ? x0 : 0, low] });
    for (const [x, o] of [[x0, -1], [w - x0, 1]]) m.plane([x, 0.002, 0], [0, deep, 0], [0, 0, y1], [o, 0, 0], glaze, { layer: 'fit', uv0: [0.1 - (deep % 0.1), low] });
    // the painted row, the second from the top, round the front and both ends
    const [u0, v0, u1, v1] = ink('tile').at;
    const row = y1 - 0.2;
    for (let i = 0; i < count; i++) sticker(m, 'tile', (w - count * 0.1) / 2 + 0.05 + i * 0.1, front + 0.004, row + 0.05, 0.1, 0.1, 0.14);
    for (const o of [-1, 1]) {
      for (let q = 0; q < deep - 0.01; q += 0.1) {
        const part = Math.min(0.1, deep - q);
        const [z, x] = [front - q, o < 0 ? x0 - 0.004 : w - x0 + 0.004];
        print(m, [x, o < 0 ? z - part : z, row], [0, -o * part, 0], [0, 0, 0.1], { page: 'kitchen', at: o < 0 ? [u1 - (u1 - u0) * part * 10, v0, u1, v1] : [u0, v0, u0 + (u1 - u0) * part * 10, v1], roughness: 0.14 });
      }
    }
  } else {
    const paint = finish('smooth', 0xb9c2b6, 0.4);
    m.box(side, w - side, 0.002, front - 0.02, 0, y1, paint, { skip: ['b0', 'b1', 'y0', 'y1'] });
    behind(m, side, w - side, front - 0.02, 0, y1);
    m.box(side, w - side, front - 0.018, front - 0.012, 0, 0.07, finish('wood', 0x6f5642), { skip: ['b0', 'y0'] });
    for (const i of [0, 1, 2]) panelled(m, side + ((w - 2 * side) * i) / 3 + 0.0015, side + ((w - 2 * side) * (i + 1)) / 3 - 0.0015, 0.075, y1 - 0.002, front - 0.018, front, paint, 0.06);
  }
  // the mixer on the end, its hose hung over a cradle
  const [tx, tz] = [0.05, d / 2];
  for (const [s, c] of [[-1, 0xa3352c], [1, 0x38597f]] as const) {
    spin(m, 'y', [tx, tz + s * 0.075, h], [[0.024, 0], [0.024, 0.006], [0.013, 0.01], [0.013, 0.06]], BRASS, 8);
    tapHead(m, tx, tz + s * 0.075, h + 0.06, BRASS, c);
  }
  m.tube([[tx, tz - 0.085, h + 0.05], [tx, tz + 0.085, h + 0.05]], 0.015, BRASS, 8);
  m.tube([[tx, tz, h + 0.05], [tx + 0.09, tz, h + 0.056], [tx + 0.13, tz, h + 0.045], [tx + 0.13, tz, h + 0.022]], 0.013, BRASS, 8);
  m.tube([[tx, tz, h + 0.05], [tx, tz, h + 0.115]], 0.009, BRASS, 6);
  m.tube([[tx - 0.004, tz - 0.075, h + 0.128], [tx, tz + 0.05, h + 0.122], [tx + 0.02, tz + 0.085, h + 0.118]], 0.0095, BRASS, 7);
  spin(m, 'x', [tx + 0.014, tz + 0.1, h + 0.112], [[0.012, 0], [0.03, 0.026], [0.03, 0.034], [0, 0.034]], BRASS, 10);
  m.tube(bent([[tx - 0.004, tz - 0.075, h + 0.128], [tx - 0.012, tz - 0.14, h + 0.08], [tx + 0.03, tz - 0.13, h + 0.012], [tx + 0.015, tz - 0.03, h + 0.022]], 0.05, 1), 0.006, CHROME, 5, 'fit', false);
  // plug hole and overflow at the same end
  drain(m, 0.3, d / 2, h - 0.4, 0.034);
  soapCake(m, w - 0.045, d - 0.13, h);
  solid(0, w, 0, d, 0, h - 0.4);
  solid(0, 0.11, 0, d, h - 0.4, h);
  solid(w - 0.13, w, 0, d, h - 0.4, h);
  solid(0.11, w - 0.13, 0, 0.09, h - 0.4, h);
  solid(0.11, w - 0.13, d - 0.09, d, h - 0.4, h);
  solid(tx - 0.03, tx + 0.13, tz - 0.12, tz + 0.12, h, h + 0.13);
};

/** A washing machine, the powder on top of it. */
const washer: Maker = ({ m, w, d, h, solid }) => {
  const front = d - 0.03;
  const lidY = h - 0.03;
  m.box(0, w, 0.01, front, 0.02, lidY - 0.004, ENAMEL, { bevel: 0.007, skip: ['b0', 'y0', 'y1'] });
  m.box(0.012, w - 0.012, 0.02, front - 0.01, lidY - 0.006, lidY, DARK, { skip: ['y0', 'y1', 'b0'] });
  m.box(-0.002, w + 0.002, 0.006, front + 0.008, lidY, h, finish('smooth', 0xdcd7c8, 0.35), { bevel: 0.006, skip: ['b0', 'y0'] });
  for (const x of [0.04, w - 0.08]) m.tube([[x + 0.02, front - 0.05, 0], [x + 0.02, front - 0.05, 0.02]], 0.02, BLACK, 7, 'fit', false);
  // the programmes, the powder drawer, a dial
  const [p0, p1] = [lidY - 0.135, lidY - 0.01];
  const [pw, ph] = [w - 0.008, p1 - p0];
  pad(m, 0.004, w - 0.004, p0, p1, front, front + 0.012, 0.008, 0.005, finish('kitchen', 0xffffff, 0.35), { k: 1, steps: 1, uv: across('washerPanel', 0.004, p0, pw, ph) });
  dial(m, 0.004 + (pw * 216) / 240, front + 0.012, p1 - (ph * 22) / 52, 0.026, finish('smooth', 0x48515a, 0.35), 0.8);
  pad(m, 0.022, 0.155, p0 + 0.026, p1 - 0.012, front + 0.012, front + 0.02, 0.008, 0.004, ENAMEL, { k: 1, steps: 1 });
  m.box(0.04, 0.137, front + 0.02, front + 0.0245, p0 + 0.036, p0 + 0.05, DARK, { skip: ['b0'] });
  // the round door: a chromed ring, dark glass bulging out of it, a catch on the right
  const [cx, cy, r] = [w / 2, (p0 + 0.02) / 2 + 0.045, 0.165];
  spin(m, 'z', [cx, front, cy], [[r + 0.014, 0], [r + 0.006, 0.02], [r - 0.012, 0.031], [r - 0.036, 0.027], [r - 0.048, 0.012]], CHROME, 24);
  // (the glass is a bowl: dark, a paler ring where it bends)
  spin(m, 'z', [cx, front, cy], [[r - 0.048, 0.012], [r - 0.058, 0.009]], finish('smooth', 0x6b7070, 0.06), 24);
  spin(m, 'z', [cx, front, cy], [[r - 0.058, 0.009], [r * 0.4, 0.004], [0, 0.004]], GLASS_DARK, 24);
  pad(m, cx + r - 0.03, cx + r + 0.012, cy - 0.032, cy + 0.032, front + 0.02, front + 0.036, 0.01, 0.006, finish('smooth', 0x48515a, 0.35), { k: 2, steps: 1 });
  for (const y of [cy - 0.045, cy + 0.02]) m.box(cx - r - 0.022, cx - r + 0.012, front + 0.004, front + 0.024, y, y + 0.025, CHROME, { skip: ['b0'], bevel: 0.003 });
  // the flap over the filter
  pad(m, w - 0.155, w - 0.035, 0.045, 0.115, front, front + 0.006, 0.006, 0.003, ENAMEL, { k: 1, steps: 1 });
  // on top: the powder, and a folded towel
  packet(m, 0.09, 0.23, 0.14, 0.2, h, h + 0.185);
  folded(m, w - 0.32, w - 0.06, 0.12, 0.36, h, 0xc3cdc0, 0xd6c9ad);
  solid(0, w, 0, front + 0.01, 0, h);
  solid(0.09, 0.23, 0.14, 0.2, h, h + 0.185);
  solid(w - 0.32, w - 0.06, 0.12, 0.36, h, h + 0.09);
};

/** A box of washing powder. */
function packet(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void {
  const blue = finish('smooth', 0x33608f, 0.55);
  m.box(x0, x1, z0, z1, y0, y1, blue, { skip: ['y0', 'b0', 'b1'] });
  m.box(x0, x1, z0, z0 + 0.004, y0, y1, blue, { skip: ['y0', 'y1', 'a0', 'a1', 'b1'] });
  print(m, [x0, z1, y0], [x1 - x0, 0, 0], [0, 0, y1 - y0], ink('soap', 0.5));
}

/** Two towels folded in a pile, their folds to the front. */
function folded(m: RoomMesh, x0: number, x1: number, z0: number, z1: number, y: number, ...colours: number[]): void {
  const t = 0.027;
  colours.forEach((c, i) => {
    for (const k of [0, 1]) {
      // each fold a flat loop, round in front; the upper one lies a little back and hangs over the lower
      const [n, a, b] = [2 * i + k, x0 + i * 0.008 + k * 0.003, x1 - i * 0.012 - k * 0.002];
      const [y0, front] = [y + n * t, z1 - i * 0.012 - k * 0.004];
      const loop: P2[] = [[z0, y0], [front - 0.013, y0], [front - 0.002, y0 + t * 0.28], [front - 0.002, y0 + t * 0.72], [front - 0.013, y0 + t], [z0, y0 + t]];
      const at = (x: number, s: number, sag: number): P3[] => loop.map(([z, q]): P3 => [x, z - (1 - s) * 0.004, y0 + t / 2 + (q - y0 - t / 2) * s - sag]);
      loft(m, [at(a, 0.55, 0.002), at(a + 0.012, 1, 0), at(b - 0.012, 1, 0), at(b, 0.55, 0.002)], finish('cloth', c), { start: true, end: true, loose: true });
    }
  });
}

// ------------------------------------------------------------------ heat
const FLUE_TOP = 2.75;
/** A room heater, "sobia". 0: diesel, its tank on the side; 1: wood, with a door to feed it. The pipe rises to 2.75 m. */
const stove: Maker = ({ m, w, d, h, kind, solid }) => {
  const wood = kind % 2 === 1;
  const tank = wood ? 0 : 0.115;
  const [x0, x1, z0, z1] = [0.02, w - 0.02 - tank, 0.05, d - 0.02];
  const cx = (x0 + x1) / 2;
  const enamel = finish('smooth', wood ? 0x4a5a48 : 0x6a4330, 0.2);
  const top = h - 0.06;
  const plan = (e: number, y: number, r = 0.07): P3[] => rounded(x0 + e, x1 - e, z0 + e, z1 - e, y, r, 3);
  // four cast feet, the base, the body between two bright bands, and the cast iron top
  for (const x of [x0 + 0.05, x1 - 0.05]) for (const z of [z0 + 0.05, z1 - 0.05]) spin(m, 'y', [x, z, 0], [[0.018, 0], [0.011, 0.03], [0.022, 0.11]], CAST, 5);
  loft(m, [plan(-0.006, 0.1), plan(-0.012, 0.13), plan(0.01, 0.138)], CAST, { start: true });
  loft(m, [plan(0.008, 0.136), plan(0.004, 0.158)], CHROME);
  loft(m, [plan(0, 0.158), plan(0, top - 0.042)], enamel);
  loft(m, [plan(0.004, top - 0.042), plan(0.008, top - 0.012)], CHROME);
  loft(m, [plan(0.012, top - 0.012), plan(-0.016, top - 0.01), plan(-0.018, top + 0.006), plan(-0.01, top + 0.014)], CAST, { end: true });
  // the plates over the fire: rings one inside the other
  const [px, pz] = [cx, z0 + 0.24];
  spin(m, 'y', [px, pz, top + 0.014], [[0.118, 0], [0.115, 0.005], [0, 0.005]], CAST, 18);
  // the front: a door with a small window of mica, the fire behind it
  const face = z1;
  const [d0, d1] = wood ? [0.25, 0.6] : [0.3, 0.56];
  const [a0, a1] = [cx - 0.105, cx + 0.105];
  const ring = (e: number, eb: number, z: number, r: number): P3[] => stood(rounded(a0 + e, a1 - e, d0 + e + eb, d1 - e, z, r, 2));
  loft(m, [ring(0, 0, face - 0.002, 0.02), ring(0, 0, face + 0.01, 0.02), ring(0.005, 0, face + 0.015, 0.018), ring(0.045, wood ? 0.13 : 0, face + 0.015, 0.015), ring(0.049, wood ? 0.13 : 0, face + 0.004, 0.012)], CAST);
  // the glow: brightest low down, where it burns
  const [g0, g1] = [d0 + 0.045 + (wood ? 0.13 : 0), d1 - 0.045];
  const [gx, tall] = [a0 + 0.045, g1 - g0];
  const wide = a1 - a0 - 0.09;
  const strips = 10;
  for (let i = 0; i < strips; i++) {
    const cool = (1 - i / strips) ** 1.9;
    const colour = (Math.round(8 + 74 * cool) << 16) | (Math.round(2 + 26 * cool ** 1.5) << 8) | Math.round(2 + 4 * cool);
    m.plane([gx, face + 0.004, g0 + (tall * i) / strips], [wide, 0, 0], [0, 0, tall / strips], [0, 1, 0], finish('glow', colour), { layer: 'fit' });
  }
  // flames: low and wide, hardly brighter than the glow behind them, leaning as they lick up
  const tongue = (x: number, half: number, high: number, sway: number, z: number, colour: number): void => {
    const p: P2[] = [[-half * 0.8, 0], [half * 0.8, 0], [half, high * 0.3], [half * 0.72 + sway * 0.4, high * 0.6], [half * 0.22 + sway, high * 0.95], [sway - half * 0.1, high], [-half * 0.55 + sway * 0.6, high * 0.7], [-half, high * 0.34]];
    m.face(p.map(([a, b]): P3 => [gx + wide * x + a, z, g0 + 0.001 + b]), [0, 1, 0], finish('glow', colour), p.map(([a, b]) => [a, b]), 'fit');
  };
  for (const [x, half, high, sway] of [[0.17, 0.016, 0.34, 0.006], [0.5, 0.024, 0.46, -0.007], [0.84, 0.016, 0.3, 0.005]]) tongue(x, half, tall * high, sway, face + 0.007, 0x4c1706);
  for (const x of [cx - 0.022, cx + 0.022]) m.box(x - 0.004, x + 0.004, face + 0.012, face + 0.02, d0 + (wood ? 0.175 : 0.045), d1 - 0.045, CAST, { skip: ['b0', 'y0', 'y1'] });
  for (const y of [d0 + 0.05, d1 - 0.08]) m.tube([[a0 - 0.006, face + 0.007, y], [a0 - 0.006, face + 0.007, y + 0.035]], 0.0085, CAST, 5);
  bar(m, [a1 - 0.022, face + 0.013, (d0 + d1) / 2 - 0.035], [a1 - 0.022, face + 0.013, (d0 + d1) / 2 + 0.035], 0.02, 0.006, CHROME);
  // air slots low down
  for (const i of [-2, -1, 0, 1, 2]) m.plane([cx + i * 0.03 - 0.009, face + 0.004, 0.19], [0.018, 0, 0], [0, 0, 0.035], [0, 1, 0], DARK, { layer: 'fit' });
  if (!wood) {
    // the tank of diesel on the side, its filler cap, and the copper pipe down to the drip valve
    const [t0, t1] = [x1 + 0.014, w - 0.004];
    m.box(t0, t1, z0 + 0.04, z0 + 0.3, 0.4, top - 0.06, finish('smooth', 0x8a8d86, 0.45), { bevel: 0.012, skip: [] });
    spin(m, 'y', [(t0 + t1) / 2, z0 + 0.2, top - 0.06], [[0.024, 0], [0.022, 0.018], [0, 0.018]], CHROME, 9);
    spin(m, 'y', [(t0 + t1) / 2, z0 + 0.25, 0.335], [[0.022, 0], [0.024, 0.05], [0.01, 0.066]], BRASS, 7, { start: true });
    m.tube(bent([[(t0 + t1) / 2, z0 + 0.25, 0.34], [(t0 + t1) / 2, z0 + 0.25, 0.24], [x1 - 0.01, z0 + 0.25, 0.24]], 0.03, 2), 0.006, COPPER, 6, 'fit', false);
    m.box(x1 - 0.002, t0, z0 + 0.08, z0 + 0.26, top - 0.16, top - 0.13, CAST, { skip: ['a0', 'a1'] });
    solid(t0 - 0.01, w, z0 + 0.04, z0 + 0.3, 0.33, top - 0.04);
  }
  kettle(m, px + 0.018, pz + 0.005, top + 0.019, 0.078, glazed(0x7fa3ad, 0.16), 12);
  // chestnuts roasting on the edge
  for (const [x, z] of [[x0 + 0.04, z1 - 0.05], [x0 + 0.075, z1 - 0.03], [x1 - 0.03, z1 - 0.045]]) {
    spin(m, 'y', [x, z, top + 0.014], [[0.015, 0], [0.013, 0.012], [0, 0.018]], finish('smooth', 0x5e3422, 0.3), 6);
  }
  // the pipe: lengths of sheet iron pushed one into the next, a damper, an elbow into the wall
  const r = 0.056;
  const fz = z0 + 0.085;
  const sheet = finish('iron', 0x8c9196, 0.42);
  const bend = FLUE_TOP - r;
  const turn = [0, 1, 2, 3].map((i): P3 => {
    const a = (Math.PI / 2) * (i / 3);
    return [cx, fz - 0.1 * (1 - Math.cos(a)), bend - 0.1 + 0.1 * Math.sin(a)];
  });
  m.tube([[cx, fz, top + 0.01], [cx, fz, bend - 0.1]], r, sheet, 12, 'fit', false);
  m.tube([...turn, [cx, 0.002, bend]], r, sheet, 12, 'fit', false);
  const collar = (y: number, tall: number): void => spin(m, 'y', [cx, fz, y], [[r + 0.006, 0], [r + 0.005, tall]], sheet, 12);
  collar(top + 0.014, 0.03);
  for (const y of [1.35, 2.05]) collar(y, 0.022);
  collar(bend - 0.13, 0.022);
  spin(m, 'z', [cx, 0, bend], [[r + 0.045, 0.001], [r + 0.002, 0.009]], sheet, 14);
  m.tube([[cx + r - 0.01, fz, 1.05], [cx + r + 0.05, fz, 1.05]], 0.0045, CAST, 5);
  spin(m, 'x', [cx + r + 0.04, fz, 1.05], [[0.013, 0], [0.013, 0.01], [0, 0.014]], CHROME, 6, { start: true });
  solid(x0 - 0.01, x1 + 0.01, z0, z1 + 0.02, 0.08, top + 0.015);
  solid(x0 + 0.03, x1 - 0.03, z0 + 0.03, z1 - 0.03, 0, 0.08);
  solid(px - 0.07, px + 0.1, pz - 0.07, pz + 0.08, top, top + 0.15);
  solid(cx - r, cx + r, fz - r, fz + r, top, bend + r);
  solid(cx - r, cx + r, 0, fz - r, bend - r, bend + r);
};

// ------------------------------------------------------------------ the coffee house's kitchen
/** The frame of a steel table: a top with folded edges, square legs on feet, a shelf below. */
function steelTable(m: RoomMesh, w: number, d: number, h: number, shelf: number, f: Finish, holes: Parameters<typeof sinkHole>[] = []): void {
  const e = 0.004;
  m.plane([e, e, h], [w - 2 * e, 0, 0], [0, d - 2 * e, 0], [0, 0, 1], f, { layer: 'fit', holes: holes.map((q) => sinkHole(q[0] - e, q[1] - e, q[2] - e, q[3] - e)) });
  m.moulding([[-0.02, -0.042], [0, -0.042], [0, -e], [-e, 0]], [[0, 0, h], [0, d, h], [w, d, h], [w, 0, h]], 1, f);
  m.plane([0.02, 0, h - 0.04], [w - 0.04, 0, 0], [0, d - 0.02, 0], [0, 0, -1], finish('steel', 0x7d7d78, 0.6), { layer: 'fit', loose: true, holes: holes.map((q) => ({ s0: q[0] - 0.02, s1: q[1] - 0.02, t0: q[2], t1: q[3] })) });
  for (const x of [0.03, w - 0.065]) {
    for (const z of [0.03, d - 0.065]) {
      m.box(x, x + 0.035, z, z + 0.035, 0.03, h - 0.04, f, { skip: ['y0', 'y1'] });
      spin(m, 'y', [x + 0.0175, z + 0.0175, 0], [[0.021, 0], [0.014, 0.03]], BLACK, 7);
    }
  }
  m.box(0.036, w - 0.036, 0.036, d - 0.036, shelf - 0.022, shelf, f);
}

const RED = finish('smooth', 0xa93423, 0.22);
/** A steel table where the salads are made: board, tomatoes, parsley, knife. */
const prepTable: Maker = ({ m, w, d, h, rnd, solid }) => {
  steelTable(m, w, d, h, 0.22, STEEL);
  // the board, with half a tomato and the knife on it
  const [bx, bz] = [w * 0.4, d * 0.5];
  const board = (e: number, y: number): P3[] => rounded(bx - 0.21 + e, bx + 0.21 - e, bz - 0.14 + e, bz + 0.14 - e, h + y, 0.02, 2);
  loft(m, [board(0.001, 0.001), board(0, 0.022), board(0.004, 0.026)], BOARD, { end: true });
  const top = h + 0.026;
  const tomato = (x: number, z: number, y: number, r: number): void => {
    spin(m, 'y', [x, z, y], [[r * 0.55, 0], [r, r * 0.6], [r * 0.78, r * 1.26], [0, r * 1.5]], RED, 9);
    for (let i = 0; i < 4; i++) {
      const at = (q: number, a: number, up: number): P3 => [x + q * Math.cos(a), z + q * Math.sin(a), y + up];
      const a = i * 1.57 + x * 9;
      m.face([at(0.001, a, r * 1.66), at(r * 0.6, a - 0.2, r * 1.48), at(r * 0.6, a + 0.2, r * 1.48)], [0, 0, 1], finish('smooth', 0x4f6b34, 0.7), [[0, 0], [0.01, 0], [0, 0.01]], 'fit');
    }
  };
  for (const [x, z, r] of [[-0.33, 0.06, 0.036], [-0.4, 0.015, 0.034], [-0.305, -0.03, 0.033]]) tomato(bx + x, bz + z, h, r);
  // half of one, cut side up, and two slices
  const flesh = finish('smooth', 0xbf5b45, 0.15);
  spin(m, 'y', [bx - 0.12, bz + 0.05, top], [[0.018, 0], [0.032, 0.012], [0.034, 0.024], [0, 0.024]], RED, 10, { end: flesh });
  for (const i of [0, 1]) spin(m, 'y', [bx - 0.055 + i * 0.034, bz + 0.065 - i * 0.006, top + i * 0.003], [[0.029, 0], [0.029, 0.006], [0, 0.006]], RED, 9, { end: flesh });
  // the knife: a blade with a point, a black handle with two rivets
  const [kx, kz] = [bx - 0.12, bz - 0.055];
  const blade: P2[] = [[0, 0], [0.17, 0], [0.13, 0.026], [0, 0.034]];
  loft(m, [0, 0.003].map((y) => blade.map(([a, b]): P3 => [kx + a, kz + b, top + 0.004 + y])), CHROME, { end: true });
  const grip = (e: number, y: number): P3[] => rounded(kx - 0.112 + e, kx + 0.002, kz + 0.006 + e, kz + 0.03 - e, top + y, 0.007, 1);
  loft(m, [grip(0, 0), grip(0, 0.008), grip(0.004, 0.014)], BLACK, { end: true });
  parsley(m, bx + 0.33, bz + 0.02, h, rnd);
  // a bowl of steel at the back, big trays on the shelf
  spin(m, 'y', [bx + 0.6, bz - 0.05, h], [[0.055, 0], [0.102, 0.045], [0.13, 0.102], [0.121, 0.1], [0.09, 0.04], [0, 0.012]], CHROME, 14);
  pot(m, w * 0.68, d * 0.5, 0.22, 0.15, 0.2, ALU, { lid: ALU, ears: ALU, sides: 12 });
  // (a baking tray)
  const tray = (e: number, y: number): P3[] => rounded(0.12 + e, 0.56 - e, 0.12 + e, 0.46 - e, 0.221 + y, 0.03, 1);
  loft(m, [tray(0.02, 0), tray(0, 0.034), tray(0.007, 0.034), tray(0.026, 0.006)], ALU, { end: true });
  solid(0, w, 0, d, h - 0.045, h);
  solid(0.03, w - 0.03, 0.03, d - 0.03, 0.19, 0.225);
  for (const x of [0.02, w - 0.075]) for (const z of [0.02, d - 0.075]) solid(x, x + 0.055, z, z + 0.055, 0, h - 0.045);
  solid(w * 0.68 - 0.16, w * 0.68 + 0.16, d * 0.5 - 0.15, d * 0.5 + 0.15, 0.22, 0.46);
  solid(0.12, 0.56, 0.12, 0.46, 0.22, 0.255);
  solid(bx - 0.44, bx + 0.44, bz - 0.1, bz + 0.12, h, h + 0.07);
  solid(bx + 0.49, bx + 0.71, bz - 0.16, bz + 0.06, h, h + 0.1);
};

/** A bunch of parsley lying down: stalks in a rubber band, leaves every way. */
function parsley(m: RoomMesh, x: number, z: number, y: number, rnd: Piece['rnd']): void {
  const stalk = finish('smooth', 0x86975a, 0.6);
  for (let i = 0; i < 4; i++) {
    const a = (i - 1.5) * 0.2;
    m.tube([[x + (i - 1.5) * 0.013, z + 0.135, y + 0.01 + (i % 2) * 0.009], [x + (i - 1.5) * 0.006, z + 0.055, y + 0.012 + (i % 2) * 0.011], [x + Math.sin(a) * 0.07, z - 0.02, y + 0.03]], 0.005, stalk, 3);
  }
  spin(m, 'z', [x, z + 0.066, y + 0.017], [[0.0205, 0], [0.0205, 0.01]], finish('smooth', 0x5f7f96, 0.6), 7);
  const greens = [0x3f5a2b, 0x4d6c33, 0x5c7c3c].map((c) => finish('smooth', c, 0.75));
  // a dark heart, so nobody looks through it
  spin(m, 'y', [x, z - 0.045, y], [[0.05, 0.002], [0.062, 0.022], [0.04, 0.046], [0, 0.052]], greens[0], 8);
  for (let i = 0; i < 28; i++) {
    const [a, b] = [rnd() * 2 * Math.PI, rnd() ** 0.7];
    const up = 0.012 + (1 - b * b) * 0.052 + rnd() * 0.012;
    const [px, pz] = [x + Math.cos(a) * b * 0.082, z - 0.045 + Math.sin(a) * b * 0.074];
    const [s, t] = [0.018 + rnd() * 0.01, rnd() * 6.28];
    const out = unit([Math.cos(a) * b, Math.sin(a) * b, 0.75]);
    const e1 = unit(cross(out, [Math.cos(t), Math.sin(t), 0.2]));
    const e2 = cross(out, e1);
    const at = (p: number, q: number, k: number): P3 => [px + e1[0] * p * s + e2[0] * q * s + out[0] * k, pz + e1[1] * p * s + e2[1] * q * s + out[1] * k, y + up + e1[2] * p * s + e2[2] * q * s + out[2] * k];
    // (each leaf is folded along its middle)
    m.face([at(-1, 0, 0), at(-0.1, -0.8, -0.003), at(1, 0, 0.001)], plus(out, e2.map((v) => -v * 0.4) as V3), greens[i % 3], [[0, 0], [0.01, 0], [0, 0.01]], 'fit');
    m.face([at(-1, 0, 0), at(1, 0, 0.001), at(-0.1, 0.8, -0.003)], plus(out, e2.map((v) => v * 0.4) as V3), greens[(i + 1) % 3], [[0, 0], [0.01, 0], [0, 0.01]], 'fit');
  }
}

/** A steel double sink on legs. */
const sinkUnit: Maker = ({ m, w, d, h, solid }) => {
  const half = w / 2;
  const bowls: [number, number, number, number][] = [[0.06, half - 0.035, 0.13, d - 0.07], [half + 0.035, w - 0.06, 0.13, d - 0.07]];
  steelTable(m, w, d, h, 0.2, STEEL, bowls);
  m.box(0, w, 0, 0.018, h, h + 0.11, STEEL, { bevel: 0.004, skip: ['b0', 'y0'] });
  const deep = 0.24;
  for (const q of bowls) {
    sinkBowl(m, ...q, h, deep, shiny('satin', 0xcfd0cd, 0.36));
    // its outside, from below
    m.box(q[0] - 0.004, q[1] + 0.004, q[2] - 0.004, q[3] + 0.004, h - deep - 0.012, h - 0.04, STEEL, { skip: ['y1'] });
  }
  swanTap(m, half, 0.07, h, 0.2, 0.33, CHROME);
  // the two drains meet in one trap
  const [xa, xb] = bowls.map((q) => (q[0] + q[1]) / 2);
  const grey = finish('smooth', 0xa9a79e, 0.5);
  const low = h - deep - 0.13;
  const z = (bowls[0][2] + bowls[0][3]) / 2;
  m.tube(bent([[xa, z, h - deep - 0.01], [xa, z, low], [xb, z, low]], 0.05, 1), 0.02, grey, 6, 'fit', false);
  m.tube([[xb, z, h - deep - 0.01], [xb, z, low - 0.12]], 0.02, grey, 6, 'fit', false);
  spin(m, 'y', [xb, z, low - 0.16], [[0, 0], [0.031, 0.006], [0.034, 0.08], [0.02, 0.095]], grey, 8);
  m.tube([[xb, z - 0.02, low - 0.095], [xb, 0.002, low - 0.095]], 0.02, grey, 7, 'fit', false);
  // a bucket below, a cloth over the edge
  spin(m, 'y', [0.28, 0.3, 0.2], [[0.095, 0], [0.128, 0.205], [0.121, 0.203], [0.094, 0.02], [0, 0.02]], finish('smooth', 0x4f6f88, 0.4), 12);
  hanging(m, w - 0.32, w - 0.1, d + 0.001, h - 0.26, h + 0.006, 'towelRed', 2, 0.012, 1);
  solid(0, w, 0, d, h - 0.045, h);
  for (const q of bowls) solid(q[0], q[1], q[2], q[3], h - deep, h - 0.045);
  for (const x of [0.02, w - 0.075]) for (const q of [0.02, d - 0.075]) solid(x, x + 0.055, q, q + 0.055, 0, h - 0.045);
  solid(0.03, w - 0.03, 0.03, d - 0.03, 0.17, 0.2);
  solid(0.155, 0.405, 0.175, 0.425, 0.2, 0.41);
  solid(half - 0.09, half + 0.09, 0.045, 0.095, h, h + 0.09);
  solid(half - 0.015, half + 0.015, 0.06, 0.28, h + 0.09, h + 0.34);
  solid(xb - 0.04, xb + 0.04, 0, z + 0.04, low - 0.16, h - deep);
};

// ------------------------------------------------------------------ on the walls
/** A hook on a rail, open to the front. */
function hook(m: RoomMesh, x: number, z: number, y: number, f: Finish): void {
  m.tube([[x, z - 0.004, y + 0.013], [x, z + 0.012, y + 0.002], [x, z + 0.004, y - 0.03]], 0.0045, f, 4, 'fit', false);
}

/** Copper pans and ladles hanging from a rail. */
const wallPans: Maker = ({ m, w, h, solid }) => {
  const [rail, rz] = [h - 0.05, 0.05];
  m.tube([[0.005, rz, rail], [w - 0.005, rz, rail]], 0.008, CAST, 8);
  for (const x of [0.06, w - 0.06]) {
    m.box(x - 0.007, x + 0.007, 0, rz, rail - 0.006, rail + 0.006, CAST, { skip: ['b0', 'b1'] });
    m.box(x - 0.016, x + 0.016, 0, 0.007, rail - 0.04, rail + 0.04, CAST, { skip: ['b0'] });
  }
  const iron = finish('iron', 0x4a4643, 0.5);
  let x = 0.012;
  for (const r of [0.122, 0.1, 0.08]) {
    x += r;
    const top = rail - 0.03;
    const grip = 0.13 + r * 0.45;
    const cy = top - grip - r;
    // seen from below: the wide rim to the wall, the bottom to the front
    spin(m, 'z', [x, 0.012, cy], [[r, 0], [r * 0.95, 0.042], [r * 0.85, 0.056], [0, 0.056]], COPPER, 16);
    // a flat iron handle, riveted on, with an eye at its end
    const strip = (e: number, z: number): P3[] => [[x + 0.011 - e, z, top - grip + 0.002], [x + 0.008 - e, z, top - 0.016], [x + 0.013 - e, z, top], [x + 0.006, z, top + 0.013 - e], [x - 0.006, z, top + 0.013 - e], [x - 0.013 + e, z, top], [x - 0.008 + e, z, top - 0.016], [x - 0.011 + e, z, top - grip + 0.002]];
    loft(m, [strip(0, 0.03).reverse(), strip(0.002, 0.039).reverse()], iron, { end: true });
    for (const s of [-1, 1]) spin(m, 'z', [x + s * 0.02, 0.03, cy + r * 0.955], [[0.007, 0], [0.0045, 0.012], [0, 0.012]], BRASS, 4);
    hook(m, x, rz, rail, CAST);
    x += r + 0.012;
  }
  // two ladles and a skimmer
  for (const [i, r] of [0.036, 0.042, 0.03].entries()) {
    const [lx, top] = [x + 0.036 + i * 0.083, rail - 0.03];
    const low = top - 0.29 + (i % 2) * 0.03;
    const f = i === 1 ? COPPER : ALU;
    m.tube([[lx, 0.05, top + 0.006], [lx, 0.034, top - 0.03], [lx, 0.034, low], [lx, 0.045, low - 0.02]], 0.0048, f, 4, 'fit', false);
    if (i === 1) spin(m, 'z', [lx, 0.03, low - 0.02 - r], [[r, 0], [r * 0.9, 0.008], [0, 0.012]], f, 11, { start: true });
    else spin(m, 'y', [lx, 0.05 + r * 0.3, low - 0.02 - r], [[0, 0], [r * 0.7, r * 0.22], [r, r], [r * 0.6, r * 0.28], [0, r * 0.12]], f, 8);
    hook(m, lx, rz, rail, CAST);
  }
  solid(0, w * 0.68, 0, 0.07, h - 0.5, h - 0.17);
  solid(w * 0.7, w - 0.01, 0.02, 0.09, h - 0.44, h - 0.09);
  solid(0, w, 0.03, 0.07, h - 0.09, h - 0.03);
};

/** Garlic plaited on its own stalks. */
const garlic: Maker = ({ m, w, d, h, rnd, solid }) => {
  const cx = w / 2;
  const straw = finish('smooth', 0xb7a274, 0.9);
  // a loop of string on a nail, the plait getting thicker as it takes in more stalks
  spin(m, 'z', [cx, 0, h - 0.03], [[0.005, 0], [0.01, 0.024], [0, 0.026]], CAST, 6);
  m.tube([[cx - 0.004, 0.018, h - 0.1], [cx - 0.016, 0.016, h - 0.055], [cx, 0.014, h - 0.025], [cx + 0.016, 0.016, h - 0.055], [cx + 0.004, 0.018, h - 0.1]], 0.004, straw, 4, 'fit', false);
  // (two strands crossing, so it reads as plaited; the bulbs hide where it ends)
  for (const o of [0, 1]) {
    const strand = Array.from({ length: 6 }, (_, i): P3 => [cx + ((i + o) % 2 ? 0.008 : -0.008), 0.02 + ((i >> 1) + o) % 2 * 0.007, h - 0.09 - (i * (h * 0.27)) / 5]);
    m.tube(strand, 0.009, straw, 3, 'fit', false);
  }
  // the rest of the plait, mostly behind the bulbs
  m.tube([[cx, 0.018, h * 0.61], [cx, 0.016, 0.06]], 0.009, straw, 4, 'fit', false);
  const skins = [0xf6efe2, 0xecdcd2, 0xf8f2e6].map((c) => finish('kitchen', c, 0.6));
  const [u0, v0, u1, v1] = ink('garlic').at;
  // the bulbs hang by their necks, left, right and in front, close enough to touch
  const count = 6;
  for (let i = 0; i < count; i++) {
    const r = 0.036 + rnd() * 0.004 - i * 0.0006;
    const y = h - 0.225 - (i * (h - 0.29)) / (count - 1);
    const side = [-1, 1, 0][i % 3];
    const n = 7;
    const [x, z] = [cx + side * (0.031 + rnd() * 0.005), side ? 0.042 : 0.066];
    // (the way the bottom of the bulb looks: down, and out from the plait)
    const way = unit([side * 0.5, side ? 0.3 : 0.45, -0.85 + rnd() * 0.15]);
    const e1 = unit(cross(way, [0.1, 1, 0.2]));
    const e2 = cross(way, e1);
    const ring = (q: number, a: number): P3[] => Array.from({ length: n }, (_, k): P3 => {
      const t = (2 * Math.PI * k) / n;
      const [c, s] = [Math.cos(t) * q, Math.sin(t) * q];
      return [x + way[0] * a + e1[0] * c + e2[0] * s, z + way[1] * a + e1[1] * c + e2[1] * s, y + way[2] * a + e1[2] * c + e2[2] * s];
    });
    // a neck, broad shoulders, a flat bottom with the root cut off
    const down = [0, 0.32, 0.55, 0.85, 1];
    loft(m, [ring(r * 0.17, -r * 1.45), ring(r * 0.4, -r * 0.8), ring(r * 0.94, -r * 0.26), ring(r * 0.9, r * 0.32), ring(r * 0.4, r * 0.66)], skins[i % 3], { end: true, uv: (_p, row, k) => [u0 + ((u1 - u0) * k) / n, v0 + (v1 - v0) * down[row]] });
  }
  solid(cx - 0.06, cx + 0.06, 0, Math.min(d, 0.085), 0.02, h - 0.1);
};

/** A roll of paper on its holder, a sheet hanging from it. */
const paperRoll: Maker = ({ m, w, d, h, solid }) => {
  const [z, y, r] = [d * 0.55, h - 0.07, 0.052];
  const paper = finish('cloth', 0xe9e5dc, 0.95);
  spin(m, 'x', [0.018, z, y], [[0.018, 0], [r, 0], [r + 0.001, 0.003], [r + 0.001, w - 0.039], [r, w - 0.036], [0.018, w - 0.036]], paper, 14);
  m.face([[0.02, z + r + 0.001, y], [w - 0.02, z + r + 0.001, y], [w - 0.02, z + r - 0.004, y - 0.1], [0.02, z + r - 0.004, y - 0.1]], [0, 1, 0], paper, [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]]);
  m.face([[0.02, z + r - 0.005, y - 0.1], [w - 0.02, z + r - 0.005, y - 0.1], [w - 0.02, z + r, y], [0.02, z + r, y]], [0, -1, 0], paper, [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]]);
  for (const x of [0.006, w - 0.006]) m.tube(bent([[x, 0, y + 0.03], [x, z, y + 0.03], [x, z, y - 0.006]], 0.02, 2), 0.004, CHROME, 6, 'fit', false);
  m.tube([[0.004, z, y], [w - 0.004, z, y]], 0.008, CHROME, 8, 'fit');
  m.box(-0.004, w + 0.004, 0, 0.005, y + 0.012, y + 0.05, CHROME, { bevel: 0.002, skip: ['b0'] });
  solid(0, w, 0, z + r, y - r, y + r);
};

/** A chromed rail with a towel over it. */
const towelRail: Maker = ({ m, w, d, h, solid }) => {
  const [y, z, r] = [h - 0.03, d * 0.62, 0.0085];
  m.tube([[0.012, z, y], [w - 0.012, z, y]], r, CHROME, 7);
  for (const x of [0.022, w - 0.022]) {
    m.box(x - 0.008, x + 0.008, 0, z + 0.012, y - 0.011, y + 0.011, CHROME, { skip: ['b0'] });
    m.box(x - 0.017, x + 0.017, 0, 0.006, y - 0.03, y + 0.03, CHROME, { skip: ['b0'] });
  }
  // the towel's section, over the rail and down both sides, pushed along it with soft folds
  const [x0, x1] = [w * 0.24, w * 0.8];
  const [front, back] = [0.012, y - 0.24];
  const [u0, v0, u1, v1] = ink('towelBath').at;
  const cols = 6;
  const rings = Array.from({ length: cols + 1 }, (_, c): P3[] => {
    const s = c / cols;
    const x = x0 + (x1 - x0) * s;
    const f = 0.008 * Math.sin(s * 11);
    const o = r + 0.009;
    return [[x, z + o + f + 0.004, front + 0.004 * Math.sin(s * 6)], [x, z + o + f * 0.4, y - 0.05], [x, z + o * 0.7, y + o * 0.7], [x, z - o * 0.7, y + o * 0.7], [x, z - o + f * 0.3, back], [x, z - r + f * 0.3, back], [x, z + r + f - 0.002, front + 0.006]];
  });
  const far = y - front;
  loft(m, rings, finish('kitchen', 0xffffff, 0.98), { start: true, end: true, loose: true, uv: (p, _r, i) => [u0 + ((u1 - u0) * (p[0] - x0)) / (x1 - x0), v1 + ((v0 - v1) * (i > 3 && i < 6 ? far - (p[2] - back) * 0.9 : p[2] - front)) / (far + 0.02)] });
  solid(0, w, z - 0.025, z + 0.025, y - 0.02, h);
  solid(x0, x1, z - 0.02, z + 0.025, front, y);
};

/** A mirror over a glass shelf with the tooth mugs. */
const bathMirror: Maker = ({ m, w, d, h, solid }) => {
  const low = 0.13;
  // the glass: a grey silver that takes the light of the room, its edge ground
  const at = (e: number, z: number): P3[] => stood(rounded(0.012 + e, w - 0.012 - e, low + e, h - e, z, 0.03, 2));
  loft(m, [at(0, 0.004), at(0, 0.008), at(0.012, 0.012)], finish('kitchen', 0xffffff, 0.05), { end: finish('kitchen', 0xffffff, 0.05), uv: across('mirror', 0.012, low, w - 0.024, h - low) });
  for (const [x, y] of [[0.07, h - 0.012], [w - 0.07, h - 0.012], [0.07, low + 0.012], [w - 0.07, low + 0.012]]) spin(m, 'z', [x, 0.008, y], [[0.012, 0], [0.009, 0.009], [0, 0.009]], CHROME, 6);
  const y = 0.072;
  m.box(0.01, w - 0.01, 0.004, d - 0.004, y - 0.005, y + 0.003, finish('smooth', 0x9fb8ae, 0.05), { bevel: 0.002, skip: ['b0'] });
  for (const x of [0.06, w - 0.06]) {
    m.box(x - 0.01, x + 0.01, 0, 0.035, y - 0.03, y - 0.005, CHROME, { skip: ['b0', 'y1'] });
  }
  m.tube(bent([[0.014, 0.01, y + 0.03], [0.014, d - 0.01, y + 0.03], [w - 0.014, d - 0.01, y + 0.03], [w - 0.014, 0.01, y + 0.03]], 0.02, 1), 0.0045, CHROME, 4, 'fit', false);
  // a mug with two brushes, a shaving brush, a tin of cream
  const [cx, cz, top] = [0.12, d * 0.5, y + 0.003];
  cup(m, cx, cz, top, 0.032, 0.085, finish('smooth', 0xc9b98f, 0.2), 0, 8);
  for (const [s, c] of [[-1, 0xa8483a], [1, 0x3f6f8c]] as const) {
    const [b, t]: P3[] = [[cx - s * 0.008, cz, top + 0.02], [cx + s * 0.03, cz + s * 0.006, top + 0.165]];
    m.tube([b, t], 0.0045, finish('smooth', c, 0.3), 4, 'fit', false);
    m.box(t[0] - 0.005, t[0] + 0.005, t[1] - 0.002, t[1] + 0.011, t[2] - 0.022, t[2] + 0.004, finish('smooth', 0xdad5c8, 0.8), {});
  }
  spin(m, 'y', [w - 0.13, cz, top], [[0.015, 0], [0.008, 0.03], [0.012, 0.042]], finish('wood', 0x5c3a26, 0.3), 7);
  spin(m, 'y', [w - 0.13, cz, top + 0.042], [[0.01, 0], [0.018, 0.04], [0, 0.05]], finish('cloth', 0xb9a88c), 7);
  spin(m, 'y', [w - 0.2, cz + 0.004, top], [[0.03, 0], [0.029, 0.024], [0, 0.024]], finish('smooth', 0x3f5f86, 0.35), 10);
  solid(0, w, 0, 0.012, low, h);
  solid(0, w, 0, d, y - 0.01, y + 0.035);
  solid(cx - 0.04, w - 0.1, cz - 0.03, cz + 0.03, y, y + 0.09);
};

/** A wooden shelf on two brackets with a row of spice jars. */
const shelfJars: Maker = ({ m, w, d, h, rnd, solid }) => {
  const f = finish('wood', 0xa3744a, 0.5);
  const y = h - 0.2;
  m.box(0, w, 0, d - 0.012, y - 0.022, y, f, { bevel: 0.004, skip: ['b0'] });
  // the lip that keeps them on, and the rail under the shelf
  m.box(0.006, w - 0.006, d - 0.022, d - 0.012, y, y + 0.022, f, { bevel: 0.003, skip: ['y0'] });
  m.box(0.05, w - 0.05, 0, 0.018, y - 0.075, y - 0.022, f, { bevel: 0.003, skip: ['b0', 'y1'] });
  for (const x of [0.09, w - 0.112]) {
    // a sawn bracket: a quarter curve between the wall and the shelf
    const curve = [0, 1, 2, 3, 4].map((i): P2 => {
      const a = (Math.PI / 2) * (i / 4);
      return [d - 0.04 - (d - 0.075) * Math.sin(a), y - 0.03 - (y - 0.045) * (1 - Math.cos(a))];
    });
    // (cut in strips, since a hollow curve is not one convex face)
    const side = [...curve, [0.018, 0.0] as P2];
    for (let i = 0; i + 1 < side.length; i++) {
      const [p, q] = [side[i], side[i + 1]];
      for (const [bx, o] of [[x, -1], [x + 0.022, 1]]) m.face([[bx, p[0], p[1]], [bx, q[0], q[1]], [bx, 0.001, q[1]], [bx, 0.001, p[1]]], [o, 0, 0], f, [[p[1], p[0]], [q[1], q[0]], [q[1], 0], [p[1], 0]], 'fit');
      m.face([[x, p[0], p[1]], [x + 0.022, p[0], p[1]], [x + 0.022, q[0], q[1]], [x, q[0], q[1]]], [0, p[1] - q[1], -(p[0] - q[0])], f, [[0, 0], [0, 0.022], [0.05, 0.022], [0.05, 0]], 'fit');
    }
    m.plane([x, 0, y - 0.03], [0.022, 0, 0], [0, d - 0.04, 0], [0, 0, -1], f, { layer: 'fit' });
    m.box(x, x + 0.022, 0, d - 0.04, y - 0.03, y - 0.022, f, { skip: ['b0', 'y0', 'y1'] });
  }
  const what = [0x788050, 0x8f3a38, 0x9a7a4a, 0xc89238, 0x8f5a38, 0x64774a, 0x9ba277, 0x5e4434];
  const n = Math.min(8, Math.floor((w - 0.04) / 0.105));
  for (let i = 0; i < n; i++) {
    const x = 0.075 + ((w - 0.15) * i) / (n - 1);
    jar(m, x + (rnd() - 0.5) * 0.008, d * 0.46 + (rnd() - 0.5) * 0.02, y, 0.041, 0.135 + (i % 3 === 1 ? 0.018 : 0), what[i], i % 2 ? BOARD : BRASS, `spice${i}` as PrintName, (rnd() - 0.5) * 0.5);
  }
  solid(0, w, 0, d - 0.01, y - 0.025, y);
  solid(0.03, w - 0.03, 0.05, d - 0.06, y, y + 0.15);
  for (const x of [0.09, w - 0.112]) solid(x, x + 0.022, 0, d * 0.5, 0.03, y - 0.022);
};

export const PIECES: Record<string, Maker> = Object.fromEntries(
  Object.entries({ fridge, barFridge, units, wallUnits, cooker, range, gasBottle, gasBottles, gasPipe, waterHeater, wc, basin, handBasin, bath, washer, stove, prepTable, sinkUnit, wallPans, garlic, towelRail, paperRoll, bathMirror, shelfJars }).map(([name, make]) => [name, shining(make)]),
);
