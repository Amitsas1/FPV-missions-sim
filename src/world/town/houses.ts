import { type AABB, box, toLocal } from '../collision';
import { type Built, addBox, addPoly, type Curve } from './built';
import type { BuildingSpec, Side } from './layout';
import { ROOF_PALE, ROOF_TERRACOTTA } from './layout';
import { placeTurn } from './place';

/**
 * The outside of the village's houses, in the style of a Lebanese mountain
 * village (step 9b, the reference photos):
 *
 *  - old stone house: sandstone blocks, a red hip roof with eaves, the
 *    triple-arched window with a small balcony on the front, an arched door,
 *    wooden shutters, lighter corner stones
 *  - tiled house: plastered walls with a red hip roof
 *  - flat-roofed concrete house: plastered walls, balconies along the front,
 *    a parapet round the roof, and the roof clutter: solar panels tilted to
 *    the south, water tanks, a stair hut
 *  - unfinished house: bare concrete, columns sticking out of the roof with
 *    their steel bars, waiting for the next floor
 *
 * All in the building's own coordinates (front = own +z). A set-back floor has its own
 * collision box; windows, doors and shutters are drawn just in front of it.
 * Everything you could hit (roofs, balconies, tanks, panels, huts) is solid.
 */

export type HouseStyle = 'stone' | 'tiled' | 'flat' | 'bare';

export const HOUSE_COLOURS = {
  /** Sandstone walls of the old houses (three slightly different quarries). */
  sandstone: [0xdcc39a, 0xd2b68b, 0xe2cca6] as const,
  /** Lighter dressed stone: corners and arches. */
  dressed: 0xeadbbd,
  /** The same stone from other beds of the quarry. */
  quarry: [0xe0d0b0, 0xf1e4ca] as const,
  /** Bare concrete of an unfinished house. */
  bare: 0xb3aea4,
  worn: 0x988c7a,
  fired: 0x874d3c,
  faded: 0xbb805d,
  riser: 0x70685e,
  glass: 0x46525c,
  /** Window frames: white aluminium on the newer houses, dark wood on the old ones. */
  frame: [0xe8e6e0, 0x5d4636] as const,
  /** The triple-arched window's glass, catching the sky. */
  archGlass: 0x566572,
  door: [0x6b4a32, 0x5a4636, 0x4a5b62] as const,
  shutter: [0x55704f, 0x4f6d6c, 0x6e4b33, 0x7d8a6a] as const,
  /** Iron railings, window grilles and the steel bars. */
  iron: 0x2e2c2a,
  /** The gold finial on the minaret's spire. */
  gold: 0xd4af37,
  rebar: 0x5b3b2b,
  tank: [0x26282a, 0xe6e4de, 0x2f5f8a] as const,
  // (not the same number as any other colour: it is how the drawing knows a panel, see surfaces.ts)
  solar: 0x1b2843,
  solarFrame: 0x9aa0a6,
  ac: 0xe9e7e1,
  awning: [0xa04a38, 0x3a6a8c, 0x426f4a, 0xb8994a] as const,
  awningPale: 0xddd3bc,
  /** Satellite dishes: the white front and the grey back and arm. */
  dish: 0xdedcd5,
  dishBack: 0xa9a7a1,
  /** Washing on the line. */
  laundry: [0xf3f0e9, 0x39598a, 0xb4433b, 0xe0c15b, 0x6d8d59, 0xd68ba1, 0x2a2a2f, 0x8db2cd] as const,
};

/** Small, repeatable random numbers from a building's id: the same house every time. */
export function houseRandom(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which kind of house this is (red roofs are stone or tiled houses, pale roofs flat or unfinished). */
export function houseStyle(spec: BuildingSpec): HouseStyle {
  const r = houseRandom(`${spec.id}/style`)();
  if (spec.roof === ROOF_TERRACOTTA) return r < 0.5 ? 'stone' : 'tiled';
  return r < 0.13 ? 'bare' : 'flat';
}

/** A tint for one house, so no two are quite the same colour (0.93 to 1.05). */
export function houseTint(spec: BuildingSpec): number {
  return 0.93 + houseRandom(`${spec.id}/tint`)() * 0.12;
}

/** The wall colour a house is drawn with (old houses are stone, unfinished ones concrete). */
export function houseWallColour(spec: BuildingSpec): number {
  const style = houseStyle(spec);
  if (style === 'stone') return HOUSE_COLOURS.sandstone[Math.floor(houseRandom(`${spec.id}/stone`)() * 3)];
  if (style === 'bare') return HOUSE_COLOURS.bare;
  return spec.colour;
}

/** Which part of the village an ordinary house is in, where photos of real walls go over it (null: none). */
export function district(b: BuildingSpec): 'market' | 'homes' | 'farm' | null {
  if (!b.place || b.kind !== 'block') return null; // shells have real openings
  const { x, z } = b.place;
  if (Math.abs(x) < 24 && z < -20 && z > -115) return 'market';
  if (Math.abs(x) < 115 && z < 45 && z > -212) return 'homes';
  if (x > -225 && x < 50 && z <= -212 && z > -480) return 'farm';
  return null;
}

// ---------------------------------------------------------------- wall faces

/**
 * One outside wall of a box: `at(s, y, d)` is the point s metres along it,
 * y up, d out from it. `out` points away from the house.
 */
export interface Face {
  side: Side;
  len: number;
  out: [number, number, number];
  at(s: number, y: number, d: number): number[];
}

export function wallFaces(x0: number, z0: number, x1: number, z1: number): Face[] {
  const make = (side: Side, ox: number, oz: number, ax: number, az: number, len: number): Face => {
    const out: [number, number, number] = [-az, 0, ax]; // along × up, pointing outwards
    return { side, len, out, at: (s, y, d) => [ox + ax * s + out[0] * d, y, oz + az * s + out[2] * d] };
  };
  return [
    make('s', x0, z1, 1, 0, x1 - x0),
    make('e', x1, z1, 0, -1, z1 - z0),
    make('n', x1, z0, -1, 0, x1 - x0),
    make('w', x0, z0, 0, 1, z1 - z0),
  ];
}

/** A flat rectangle on a wall, `d` out from it. */
export function wallRect(out: Built, f: Face, s0: number, s1: number, y0: number, y1: number, d: number, colour: number): void {
  addPoly(out, [f.at(s0, y0, d), f.at(s1, y0, d), f.at(s1, y1, d), f.at(s0, y1, d)], f.out, colour, true);
}

/** A ledge on a wall (a sill, a rail): its front and its top, which is all you see of it. */
export function ledge(out: Built, f: Face, s0: number, s1: number, y0: number, y1: number, d: number, colour: number): void {
  wallRect(out, f, s0, s1, y0, y1, d, colour);
  addPoly(out, [f.at(s0, y1, 0), f.at(s1, y1, 0), f.at(s1, y1, d), f.at(s0, y1, d)], [0, 1, 0], colour, true);
}

/** A thin rod standing up (a steel bar): two crossed flat strips. */
function rod(out: Built, x: number, z: number, y0: number, y1: number, lean: number, colour: number): void {
  const w = 0.025;
  addPoly(out, [[x - w, y0, z], [x + w, y0, z], [x + w + lean, y1, z], [x - w + lean, y1, z]], [0, 0, 1], colour, true);
  addPoly(out, [[x, y0, z - w], [x, y0, z + w], [x + lean, y1, z + w], [x + lean, y1, z - w]], [1, 0, 0], colour, true);
}

/** A small box that is only decoration (drawn plain, no shadow), solid if asked. */
function decorBox(out: Built, b: AABB, colour: number, solid = false): void {
  out.parts.push({ b, colour, solid, drawn: true, detail: true });
}

/** The outside half of an air conditioner on two brackets: a fan behind a grille, and slots down one side. */
export function cooler(out: Built, f: Face, s: number, y: number, C: typeof HOUSE_COLOURS): void {
  out.parts.push({ b: wallBox(f, s - 0.4, s + 0.4, y, y + 0.55, 0, 0.32), colour: C.ac, solid: true, drawn: false });
  decorBox(out, wallBox(f, s - 0.4, s + 0.4, y, y + 0.55, 0.06, 0.32), C.ac);
  for (const k of [-0.28, 0.28]) decorBox(out, wallBox(f, s + k - 0.02, s + k + 0.02, y - 0.04, y, 0, 0.31), C.iron);
  const disc = (r: number, d: number, colour: number): void => {
    const pts = Array.from({ length: 12 }, (_, i) => f.at(s - 0.11 + r * Math.cos((i * Math.PI) / 6), y + 0.28 + r * Math.sin((i * Math.PI) / 6), d));
    addPoly(out, pts, f.out, colour, true);
  };
  disc(0.225, 0.322, C.iron);
  disc(0.06, 0.324, C.ac);
  for (let i = 0; i < 5; i++) { // the grille, and the fan's arms behind it
    const a = (i / 5) * Math.PI * 2 + s;
    const [c, n] = [Math.cos(a), Math.sin(a)];
    const at = (r: number, w: number): number[] => f.at(s - 0.11 + c * r - n * w, y + 0.28 + n * r + c * w, 0.323);
    addPoly(out, [at(0.05, -0.022), at(0.205, -0.05), at(0.205, 0.045), at(0.05, 0.022)], f.out, C.riser, true);
  }
  for (let i = -3; i <= 3; i++) wallRect(out, f, s - 0.335, s + 0.115, y + 0.276 + i * 0.062, y + 0.284 + i * 0.062, 0.326, C.ac);
  for (let i = 0; i < 6; i++) wallRect(out, f, s + 0.2, s + 0.35, y + 0.1 + i * 0.062, y + 0.122 + i * 0.062, 0.322, C.riser);
}

/** Striped awning cloth on a frame, from height y0 at d0 down to y1 at d1, sagging a little, with a scalloped flap along the low edge. */
export function awningCloth(out: Built, f: Face, s0: number, s1: number, y0: number, d0: number, y1: number, d1: number, colour: number): void {
  const n = Math.max(4, Math.round((s1 - s0) / 0.42)) | 1;
  const at = (i: number, v: number): number[] => f.at(s0 + ((s1 - s0) * i) / n, y0 + (y1 - y0) * v - 0.09 * Math.sin(Math.PI * v) - 0.012 * (i % 2), d0 + (d1 - d0) * v);
  const flap = (i: number, drop: number): number[] => f.at(s0 + ((s1 - s0) * i) / n, y1 - 0.012 * (i % 2) - drop, d1);
  const back = f.out.map((v) => -v);
  for (let i = 0; i < n; i++) {
    const c = i % 2 ? HOUSE_COLOURS.awningPale : colour;
    for (const [v0, v1] of [[0, 0.5], [0.5, 1]]) {
      const q = [at(i, v0), at(i + 1, v0), at(i + 1, v1), at(i, v1)];
      addPoly(out, q, [f.out[0] * 0.4, 1, f.out[2] * 0.4], c, true);
    }
    // (the stripes show through from below, but nobody sees the sag there)
    addPoly(out, [at(i, 1), at(i + 1, 1), at(i + 1, 0), at(i, 0)], [-f.out[0] * 0.4, -1, -f.out[2] * 0.4], c, true);
    // (the flaps hang side by side, their lower edge round; plainer on the side towards the wall)
    const hung = (along: number[]): number[][] => [...along.map((k) => flap(i + k, 0.1 + 0.07 * Math.sqrt(1 - (k * 2 - 1) ** 2))), at(i + 1, 1), at(i, 1)];
    addPoly(out, hung([0, 0.1, 0.5, 0.9, 1]), f.out, c, true);
    addPoly(out, hung([0, 0.5, 1]).reverse(), back, c, true);
  }
}

/** A window or door with a round top (the arch springs at y1 - half the width). */
function wallArch(out: Built, f: Face, s0: number, s1: number, y0: number, y1: number, d: number, colour: number, steps = 10): void {
  const r = (s1 - s0) / 2;
  const spring = y1 - r;
  const pts = [f.at(s0, y0, d), f.at(s1, y0, d)];
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI * i) / steps;
    pts.push(f.at(s0 + r + r * Math.cos(a), spring + r * Math.sin(a), d));
  }
  addPoly(out, pts, f.out, colour, true);
}

/**
 * Wooden tracery in an arched window (s0..s1, y0..y1): a mullion up the
 * middle, a transom where the arch springs, and spokes fanning out in the
 * arch, like the photos' old windows.
 */
function tracery(out: Built, f: Face, s0: number, s1: number, y0: number, y1: number, d: number, colour: number): void {
  const r = (s1 - s0) / 2;
  const sc = (s0 + s1) / 2;
  const spring = y1 - r;
  const b = 0.025;
  wallRect(out, f, sc - b, sc + b, y0, y1 - 0.02, d, colour);
  wallRect(out, f, s0, s1, spring - b, spring + b, d, colour);
  for (const t of [Math.PI / 4, (3 * Math.PI) / 4]) {
    const c = Math.cos(t);
    const sn = Math.sin(t);
    const ox = -sn * b;
    const oy = c * b;
    const e = r * 0.97;
    addPoly(out, [f.at(sc + ox, spring + oy, d), f.at(sc - ox, spring - oy, d), f.at(sc + c * e - ox, spring + sn * e - oy, d), f.at(sc + c * e + ox, spring + sn * e + oy, d)], f.out, colour, true);
  }
}

/** A plain window with a frame and a bar down the middle; `s` is its centre along the wall. */
export function casement(out: Built, f: Face, s: number, w: number, y: number, h: number, frame: number): void {
  const fw = 0.07;
  wallRect(out, f, s - w / 2, s + w / 2, y, y + h, 0.02, frame);
  wallRect(out, f, s - w / 2 + fw, s + w / 2 - fw, y + fw, y + h - fw, 0.03, HOUSE_COLOURS.glass);
  wallRect(out, f, s - 0.03, s + 0.03, y + fw, y + h - fw, 0.035, frame);
}

/** A tall arched window in a dressed stone frame, with folded-back shutters and a sill. */
export function archedWindow(out: Built, f: Face, s: number, w: number, y: number, h: number, shutter: number): void {
  const C = HOUSE_COLOURS;
  wallArch(out, f, s - w / 2 - 0.16, s + w / 2 + 0.16, y, y + h + 0.16, 0.02, C.dressed);
  wallArch(out, f, s - w / 2, s + w / 2, y, y + h, 0.03, C.archGlass);
  tracery(out, f, s - w / 2, s + w / 2, y, y + h, 0.045, C.frame[1]);
  for (const k of [-1, 1]) wallRect(out, f, s + k * (w * 0.75 + 0.2) - w / 4, s + k * (w * 0.75 + 0.2) + w / 4, y, y + h - w / 2, 0.05, shutter);
  ledge(out, f, s - w / 2 - 0.25, s + w / 2 + 0.25, y - 0.12, y, 0.14, C.dressed);
}

/** A box sticking out of a wall: s0..s1 along it, y0..y1 up, d0..d1 out. */
export function wallBox(f: Face, s0: number, s1: number, y0: number, y1: number, d0: number, d1: number): AABB {
  const a = f.at(s0, y0, d0);
  const b = f.at(s1, y1, d1);
  return box(a[0], a[1], a[2], b[0], b[1], b[2]);
}

/** Evenly spaced centres along a wall, about one per `spacing` metres, `margin` from the ends. */
function spread(len: number, spacing: number, margin: number): number[] {
  const usable = len - 2 * margin;
  if (usable < 0.8) return [];
  const n = Math.max(1, Math.floor(usable / spacing));
  return Array.from({ length: n }, (_, i) => margin + (usable * (i + 0.5)) / n);
}

// ---------------------------------------------------------------- roofs

/**
 * A hip roof (four slopes meeting at a ridge) over a footprint, with eaves
 * that overhang the walls. Drawn as true slopes; solid as a stack of
 * shrinking boxes that follow the slopes to within half a step.
 * Returns the ridge height.
 */
export function hipRoof(out: Built, x0: number, z0: number, x1: number, z1: number, y: number, overhang: number, pitch: number, colour: number, under: number, profile?: () => number): number {
  const X0 = x0 - overhang;
  const X1 = x1 + overhang;
  const Z0 = z0 - overhang;
  const Z1 = z1 + overhang;
  const t = Math.tan(pitch);
  const run = Math.min(X1 - X0, Z1 - Z0) / 2;
  const rise = run * t;
  const top = y + rise;
  // Let the two end slopes have different runs. The sum of the two
  // long-side runs is unchanged, so the ridge still meets at the same height.
  const alongX = X1 - X0 >= Z1 - Z0;
  const end = () => profile ? 0.34 + 0.65 * profile() : 1;
  const shift = profile ? (profile() - 0.5) * 0.32 : 0;
  const west = alongX ? end() : 1 + shift;
  const east = alongX ? end() : 1 - shift;
  const north = alongX ? 1 + shift : end();
  const south = alongX ? 1 - shift : end();
  const cx = X0 + run * west;
  const cz = Z0 + run * north;
  if (X1 - X0 >= Z1 - Z0) {
    // ridge along x
    const ra = [X0 + run * west, top, cz];
    const rb = [X1 - run * east, top, cz];
    addPoly(out, [[X0, y, Z1], [X1, y, Z1], rb, ra], [0, 1, 1], colour);
    addPoly(out, [[X1, y, Z0], [X0, y, Z0], ra, rb], [0, 1, -1], colour);
    addPoly(out, [[X1, y, Z1], [X1, y, Z0], rb], [1, 1, 0], colour);
    addPoly(out, [[X0, y, Z0], [X0, y, Z1], ra], [-1, 1, 0], colour);
  } else {
    // ridge along z
    const ra = [cx, top, Z0 + run * north];
    const rb = [cx, top, Z1 - run * south];
    addPoly(out, [[X1, y, Z1], [X1, y, Z0], ra, rb], [1, 1, 0], colour);
    addPoly(out, [[X0, y, Z0], [X0, y, Z1], rb, ra], [-1, 1, 0], colour);
    addPoly(out, [[X0, y, Z1], [X1, y, Z1], rb], [0, 1, 1], colour);
    addPoly(out, [[X1, y, Z0], [X0, y, Z0], ra], [0, 1, -1], colour);
  }
  // the edge of the roof (a thin fascia) and its underside, seen from the street
  const e = 0.14;
  addPoly(out, [[X0, y - e, Z0], [X1, y - e, Z0], [X1, y - e, Z1], [X0, y - e, Z1]], [0, -1, 0], under);
  addPoly(out, [[X0, y - e, Z1], [X1, y - e, Z1], [X1, y, Z1], [X0, y, Z1]], [0, 0, 1], colour);
  addPoly(out, [[X1, y - e, Z0], [X0, y - e, Z0], [X0, y, Z0], [X1, y, Z0]], [0, 0, -1], colour);
  addPoly(out, [[X1, y - e, Z1], [X1, y - e, Z0], [X1, y, Z0], [X1, y, Z1]], [1, 0, 0], colour);
  addPoly(out, [[X0, y - e, Z0], [X0, y - e, Z1], [X0, y, Z1], [X0, y, Z0]], [-1, 0, 0], colour);
  // solid: a stack of boxes, each as wide as the roof halfway up its layer
  const layers = Math.max(3, Math.ceil(rise / 0.3));
  for (let i = 0; i < layers; i++) {
    const ya = y + (rise * i) / layers;
    const yb = y + (rise * (i + 1)) / layers;
    // the bottom layer covers the whole eave; above, each is as wide as the roof halfway up it
    const inset = i === 0 ? 0 : (rise * (i + 0.5)) / layers / t;
    if (X1 - X0 - 2 * inset <= 0 || Z1 - Z0 - 2 * inset <= 0) break;
    out.parts.push({ b: box(X0 + west * inset, i === 0 ? y - e : ya, Z0 + north * inset, X1 - east * inset, yb, Z1 - south * inset), colour, solid: true, drawn: false });
  }
  return top;
}

/** An upright cylinder (a water tank): drawn with `sides` flat sides and a lid, solid as its box. */
export function cylinder(out: Built, cx: number, y0: number, cz: number, r: number, h: number, colour: number, sides = 8, lid = false): void {
  const pt = (i: number, y: number): number[] => {
    const a = (2 * Math.PI * i) / sides;
    return [cx + r * Math.cos(a), y, cz + r * Math.sin(a)];
  };
  const side = (i: number): number[] => [Math.cos((2 * Math.PI * i) / sides), 0, Math.sin((2 * Math.PI * i) / sides)];
  // (a tank's side turns over into its top in a sloping shoulder)
  const rim = y0 + h - (lid ? 0.09 : 0);
  const inner = (i: number): number[] => {
    const [x, , z] = pt(i, 0);
    return [cx + (x - cx) * 0.8, y0 + h, cz + (z - cz) * 0.8];
  };
  for (let i = 0; i < sides; i++) {
    const a = (2 * Math.PI * (i + 0.5)) / sides;
    if (lid) {
      const slant = (k: number): number[] => side(k).map((x, j) => (j === 1 ? 0.8 : x * 0.6));
      addPoly(out, [pt(i, rim), pt(i + 1, rim), inner(i + 1), inner(i)], [Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6], colour, true, {
        normals: [slant(i), slant(i + 1), slant(i + 1), slant(i)],
        uvs: [[i, h], [i + 1, h], [i + 1, h + 0.2], [i, h + 0.2]],
      });
    }
    addPoly(out, [pt(i, y0), pt(i + 1, y0), pt(i + 1, rim), pt(i, rim)], [Math.cos(a), 0, Math.sin(a)], colour, true, {
      normals: [side(i), side(i + 1), side(i + 1), side(i)],
      uvs: [[i, 0], [i + 1, 0], [i + 1, h], [i, h]],
    });
  }
  addPoly(out, Array.from({ length: sides }, (_, i) => (lid ? inner(i) : pt(i, y0 + h))), [0, 1, 0], colour, true);
  if (lid) {
    // a water tank's screw lid, standing on its top
    const [R, up] = [r * 0.42, y0 + h + 0.07];
    const n = 8;
    const way = (i: number): number[] => [Math.cos((2 * Math.PI * i) / n), 0, Math.sin((2 * Math.PI * i) / n)];
    const at = (i: number, y: number): number[] => [cx + R * way(i)[0], y, cz + R * way(i)[2]];
    for (let i = 0; i < n; i++) {
      addPoly(out, [at(i, y0 + h), at(i + 1, y0 + h), at(i + 1, up), at(i, up)], way(i + 0.5), colour, true, { normals: [way(i), way(i + 1), way(i + 1), way(i)], uvs: [[i, 0], [i + 1, 0], [i + 1, 0.07], [i, 0.07]] });
    }
    addPoly(out, Array.from({ length: n }, (_, i) => at(i, up)), [0, 1, 0], colour, true);
  }
  out.parts.push({ b: box(cx - r, y0, cz - r, cx + r, y0 + h, cz + r), colour, solid: true, drawn: false });
}

/**
 * A row of solar panels on a steel frame, tilted 25° to face `facing`
 * (a unit direction along one of the house's own axes). `a` is half the
 * row's width, `b` half its depth. Solid as two steps.
 */
export function solarRow(out: Built, cx: number, cz: number, y: number, a: number, b: number, facing: [number, number]): void {
  const [fx, fz] = facing;
  const rx = -fz;
  const rz = fx;
  const P = (u: number, v: number, h: number): number[] => [cx + rx * u + fx * v, h, cz + rz * u + fz * v];
  const low = y + 0.35;
  const high = low + 2 * b * Math.tan((25 * Math.PI) / 180);
  const C = HOUSE_COLOURS;
  // the panels side by side: dark glass in thin aluminium frames, each cut into two halves of cells
  const tilt = (high - low) / (2 * b);
  const Q = (u: number, v: number, lift: number): number[] => P(u, v, low + (b - v) * tilt + lift);
  const lean = Math.hypot(tilt, 1);
  const level = [(fx * tilt) / lean, 1 / lean, (fz * tilt) / lean];
  const sheet = (u0: number, u1: number, v0: number, v1: number, lift: number, colour: number): void =>
    // (its texture position counts the cells, six to a panel's width, from 100 on: see TownLook)
    addPoly(out, [Q(u0, v1, lift), Q(u1, v1, lift), Q(u1, v0, lift), Q(u0, v0, lift)], [fx, 2, fz], colour, true, {
      normals: Array.from({ length: 4 }, () => level),
      uvs: [[100, 0], [106, 0], [106, Math.round((v1 - v0) / 0.16)], [100, Math.round((v1 - v0) / 0.16)]],
    });
  const n = Math.max(1, Math.round((2 * a) / 1.05));
  const w = (2 * a) / n;
  for (let i = 0; i < n; i++) {
    const u = -a + i * w;
    sheet(u + 0.012, u + w - 0.012, -b, b, 0, C.solarFrame);
    for (const [v0, v1] of [[-b + 0.035, -0.012], [0.012, b - 0.035]]) sheet(u + 0.047, u + w - 0.047, v0, v1, 0.006, C.solar);
  }
  addPoly(out, [Q(a, b, -0.02), Q(-a, b, -0.02), Q(-a, -b, -0.02), Q(a, -b, -0.02)], [-fx * 0.4, -1, -fz * 0.4], C.riser, true);
  for (const v of [b, -b]) addPoly(out, [Q(-a, v, -0.04), Q(a, v, -0.04), Q(a, v, 0), Q(-a, v, 0)], [Math.sign(v) * fx, 0, Math.sign(v) * fz], C.solarFrame, true);
  for (const u of [-a, a]) addPoly(out, [Q(u, b, -0.04), Q(u, -b, -0.04), Q(u, -b, 0), Q(u, b, 0)], [Math.sign(u) * rx, 0, Math.sign(u) * rz], C.solarFrame, true);
  // the rack: two legs at each end and in between
  const legs = Math.max(2, Math.round(a / 1.1) + 1);
  for (let i = 0; i < legs; i++) {
    const u = -a + 0.15 + ((2 * a - 0.3) * i) / (legs - 1);
    for (const v of [b - 0.12, -b + 0.12]) {
      const [x, , z] = P(u, v, 0);
      const r = 0.02;
      for (const [dx, dz, nx, nz] of [[1, 0, 0, 1], [0, 1, 1, 0]])
        addPoly(out, [[x - dx * r, y, z - dz * r], [x + dx * r, y, z + dz * r], [x + dx * r, low + (b - v) * tilt, z + dz * r], [x - dx * r, low + (b - v) * tilt, z - dz * r]], [nx, 0, nz], C.solarFrame, true);
    }
  }
  const half = (p: number[], q: number[], h: number): AABB => box(p[0], y, p[2], q[0], h, q[2]);
  out.parts.push({ b: half(P(-a, b, 0), P(a, 0, 0), (low + high) / 2), colour: C.solar, solid: true, drawn: false });
  out.parts.push({ b: half(P(-a, 0, 0), P(a, -b, 0), high), colour: C.solar, solid: true, drawn: false });
}

// ---------------------------------------------------------------- the roof clutter

interface Spot {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Free places on a flat roof. */
class RoofPlan {
  private readonly used: Spot[] = [];
  constructor(
    readonly area: Spot,
    private readonly rand: () => number,
  ) {}

  /** A free w × d place (x by z), or null. Tries spots in random order. */
  find(w: number, d: number): Spot | null {
    const a = this.area;
    const tries: Spot[] = [];
    for (let x = a.x0; x + w <= a.x1 + 1e-9; x += 0.5) {
      for (let z = a.z0; z + d <= a.z1 + 1e-9; z += 0.5) tries.push({ x0: x, z0: z, x1: x + w, z1: z + d });
    }
    for (let i = tries.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [tries[i], tries[j]] = [tries[j], tries[i]];
    }
    const free = (s: Spot): boolean => this.used.every((u) => s.x1 <= u.x0 || s.x0 >= u.x1 || s.z1 <= u.z0 || s.z0 >= u.z1);
    const pick = tries.find(free) ?? null;
    if (pick) this.used.push({ x0: pick.x0 - 0.3, z0: pick.z0 - 0.3, x1: pick.x1 + 0.3, z1: pick.z1 + 0.3 });
    return pick;
  }

  take(s: Spot): void {
    this.used.push(s);
  }
}

/** The house's own axis that points most nearly south (world +z), as a unit direction. */
function southInHouse(spec: BuildingSpec): [number, number] {
  if (!spec.place) return [0, 1];
  const s = toLocal({ ...placeTurn(spec.place), x: 0, z: 0 }, 0, 1);
  return Math.abs(s.z) >= Math.abs(s.x) ? [0, Math.sign(s.z) || 1] : [Math.sign(s.x), 0];
}

/**
 * What stands on a flat roof at height y over x0..x1, z0..z1: a stair hut,
 * water tanks and rows of solar panels facing south. `taken`: what already
 * stands there (a chimney).
 */
export function roofClutter(out: Built, spec: BuildingSpec, x0: number, z0: number, x1: number, z1: number, y: number, rand: () => number, wall: number, taken: readonly Spot[] = []): void {
  const C = HOUSE_COLOURS;
  const plan = new RoofPlan({ x0: x0 + 0.5, z0: z0 + 0.5, x1: x1 - 0.5, z1: z1 - 0.5 }, rand);
  for (const s of taken) plan.take(s);
  const area = (x1 - x0) * (z1 - z0);
  // a stair hut over the stairs, in a corner
  if (area > 60 && rand() < 0.6) {
    const w = 2.6;
    const cx = rand() < 0.5 ? x0 + 0.2 : x1 - 0.2 - w;
    const cz = rand() < 0.5 ? z0 + 0.2 : z1 - 0.2 - w;
    plan.take({ x0: cx - 0.6, z0: cz - 0.6, x1: cx + w + 0.6, z1: cz + w + 0.6 });
    addBox(out, box(cx, y, cz, cx + w, y + 2.5, cz + w), wall);
    addBox(out, box(cx - 0.1, y + 2.5, cz - 0.1, cx + w + 0.1, y + 2.62, cz + w + 0.1), ROOF_PALE);
    // its door faces the middle of the roof
    const f = wallFaces(cx, cz, cx + w, cz + w).find((face) => face.side === ((cz + w / 2 < (z0 + z1) / 2) ? 's' : 'n')) as Face;
    wallRect(out, f, 0.8, 1.8, y + 0.02, y + 2.12, 0.02, C.door[0]);
  }
  // water tanks, black, white or blue
  const tanks = rand() < 0.85 ? 1 + Math.floor(rand() * 3) : 0;
  const tankColour = C.tank[Math.floor(rand() * 3)];
  for (let i = 0; i < tanks; i++) {
    const r = 0.55 + rand() * 0.15;
    const s = plan.find(2 * r + 0.2, 2 * r + 0.2);
    if (!s) break;
    decorBox(out, box(s.x0 + 0.1, y, s.z0 + 0.1, s.x1 - 0.1, y + 0.25, s.z1 - 0.1), C.solarFrame, true);
    cylinder(out, (s.x0 + s.x1) / 2, y + 0.25, (s.z0 + s.z1) / 2, r, 1.1 + rand() * 0.4, tankColour, 14, true);
  }
  // solar panels, as many rows as fit (most roofs have some)
  if (rand() < 0.9) {
    const facing = southInHouse(spec);
    const across = facing[0] === 0; // the row runs along x when the panels face along z
    const depth = 1.5;
    const rows = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < rows; i++) {
      const count = 2 + Math.floor(rand() * 4);
      let s: Spot | null = null;
      for (let k = count; k >= 2 && !s; k--) s = across ? plan.find(k * 1.02, depth) : plan.find(depth, k * 1.02);
      if (!s) break;
      const a = (across ? s.x1 - s.x0 : s.z1 - s.z0) / 2;
      solarRow(out, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, y, a, depth / 2, facing);
    }
  }
  // a satellite dish or two, facing south and up
  const dishes = rand() < 0.65 ? 1 + (rand() < 0.3 ? 1 : 0) : 0;
  for (let i = 0; i < dishes; i++) {
    const s = plan.find(1, 1);
    if (!s) break;
    satelliteDish(out, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, y, 0.32 + rand() * 0.12, southInHouse(spec));
  }
  // washing hung out to dry between two posts
  if (rand() < 0.45) {
    const len = 2.6 + rand() * 1.4;
    const along = rand() < 0.5;
    const s = along ? plan.find(len, 0.9) : plan.find(0.9, len);
    if (s) {
      const cx = (s.x0 + s.x1) / 2;
      const cz = (s.z0 + s.z1) / 2;
      const [dx, dz] = along ? [len / 2 - 0.05, 0] : [0, len / 2 - 0.05];
      washingLine(out, [cx - dx, y, cz - dz], [cx + dx, y, cz + dz], 1.75, rand);
    }
  }
}

/**
 * A satellite dish on a short post: a dish of radius r, tilted 35° up, facing
 * `facing` (a unit direction along one of the house's own axes).
 */
export function satelliteDish(out: Built, cx: number, cz: number, y: number, r: number, facing: [number, number]): void {
  const C = HOUSE_COLOURS;
  const [fx, fz] = facing;
  const tilt = (35 * Math.PI) / 180;
  // the dish's normal, and two directions across it
  const n = [fx * Math.cos(tilt), Math.sin(tilt), fz * Math.cos(tilt)];
  const u = [-fz, 0, fx];
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const c = [cx, y + 0.95, cz];
  const ring = (k: number, d: number): number[] => {
    const a = (k / 8) * Math.PI * 2;
    return [0, 1, 2].map((i) => c[i] + (u[i] * Math.cos(a) + v[i] * Math.sin(a)) * r + n[i] * d);
  };
  const front = Array.from({ length: 8 }, (_, k) => ring(k, 0.01));
  const back = Array.from({ length: 8 }, (_, k) => ring(k, -0.01));
  addPoly(out, front, n, C.dish, true);
  addPoly(out, back, n.map((x) => -x), C.dishBack, true);
  // the post and the arm holding the receiver in front of the dish
  addBox(out, box(cx - 0.03, y, cz - 0.03, cx + 0.03, y + 0.95, cz + 0.03), C.dishBack, false);
  const tip = [0, 1, 2].map((i) => c[i] + n[i] * r * 0.9);
  addBox(out, box(tip[0] - 0.04, tip[1] - 0.04, tip[2] - 0.04, tip[0] + 0.04, tip[1] + 0.04, tip[2] + 0.04), C.dishBack, false);
  // solid: the space it takes
  out.parts.push({ b: box(cx - r, y, cz - r, cx + r, y + 0.95 + r, cz + r), colour: C.dish, solid: true, drawn: false });
}

/**
 * One piece of washing between two pegs p and q: a shirt, trousers, or a
 * plain cloth (towel, sheet), in folds that deepen towards the hem. Its
 * shape comes from where it hangs, so no dice are used up.
 */
function garment(out: Built, p: number[], q: number[], drop: number, side: number[], colour: number): void {
  const w = Math.hypot(q[0] - p[0], q[2] - p[2]);
  const along = [(q[0] - p[0]) / w, 0, (q[2] - p[2]) / w];
  const luck = Math.abs(Math.sin(p[0] * 12.9 + p[2] * 78.2) * 43758.5) % 1;
  const [deep, waves, phase] = [0.018 + 0.03 * luck, 5 + 5 * luck, luck * 40];
  // a point u across (0..1) and v down (0..1), and how it is lit
  const at = (u: number, v: number): number[] => {
    const fold = deep * (0.25 + v) * Math.sin(u * waves + phase);
    const y = p[1] + (q[1] - p[1]) * u - drop * v - 0.02 * Math.sin(Math.PI * u) * (1 - v);
    return [p[0] + along[0] * w * u + side[0] * fold, y, p[2] + along[2] * w * u + side[2] * fold];
  };
  const lit = (u: number, v: number, way: number): number[] => {
    const slope = (deep * (0.25 + v) * waves * Math.cos(u * waves + phase)) / w;
    const n = side.map((x, k) => (x - along[k] * slope) * way);
    const len = Math.hypot(n[0], n[1], n[2]);
    return n.map((x) => x / len);
  };
  // a piece of it, wide from l to r (each at the top and at the bottom), in `n` strips
  const piece = (l0: number, r0: number, v0: number, l1: number, r1: number, v1: number, n: number): void => {
    const uv = (i: number, end: number): [number, number] => {
      const k = i / n;
      return end ? [l1 + (r1 - l1) * k, v1] : [l0 + (r0 - l0) * k, v0];
    };
    for (let i = 0; i < n; i++) {
      const c = [uv(i, 0), uv(i + 1, 0), uv(i + 1, 1), uv(i, 1)];
      for (const way of [1, -1]) {
        addPoly(out, c.map(([u, v]) => at(u, v)), side.map((x) => x * way), colour, true, { normals: c.map(([u, v]) => lit(u, v, way)), uvs: c.map(([u, v]) => [u * w, v * drop]) });
      }
    }
  };
  if (w < 0.62 && drop < 0.68 && luck < 0.55) {
    // a shirt, hung by its hem or its shoulders: a body and two short sleeves
    piece(0.17, 0.83, 0, 0.2, 0.8, 1, 3);
    piece(0, 0.17, 0.02, 0.05, 0.19, 0.42, 1);
    piece(0.83, 1, 0.02, 0.81, 0.95, 0.42, 1);
  } else if (w < 0.6 && drop > 0.55) {
    // trousers: a waist and two legs
    piece(0.12, 0.5, 0, 0.1, 0.5, 0.3, 1);
    piece(0.5, 0.88, 0, 0.5, 0.9, 0.3, 1);
    piece(0.1, 0.5, 0.3, 0.06, 0.4, 1, 1);
    piece(0.5, 0.9, 0.3, 0.6, 0.94, 1, 1);
  } else piece(0, 1, 0, 0.015, 0.985, 1, 4);
}

/**
 * A washing line between two posts at a and b (on the roof, y up to `h`
 * above them), with clothes hanging on it. The line and the washing are
 * soft, like leaves; the thin posts are solid.
 */
export function washingLine(out: Built, a: number[], b: number[], h: number, rand: () => number): void {
  const C = HOUSE_COLOURS;
  for (const p of [a, b]) addBox(out, box(p[0] - 0.03, p[1], p[2] - 0.03, p[0] + 0.03, p[1] + h, p[2] + 0.03), C.dishBack);
  const sag = 0.1;
  const at = (t: number): number[] => [a[0] + (b[0] - a[0]) * t, a[1] + h - 0.05 - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  const line = Array.from({ length: 7 }, (_, k) => at(k / 6));
  out.wires.push({ points: line, radius: 0.22 });
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const side = [-(b[2] - a[2]) / len, 0, (b[0] - a[0]) / len];
  // the clothes: shirts, towels, sheets, side by side
  let t = 0.06 + rand() * 0.06;
  let lowest = 0;
  while (t < 0.92) {
    const w = (0.3 + rand() * 0.45) / len;
    if (t + w > 0.95) break;
    const drop = 0.35 + rand() * 0.45;
    lowest = Math.max(lowest, drop);
    const p = at(t);
    const q = at(t + w);
    const colour = C.laundry[Math.floor(rand() * C.laundry.length)];
    garment(out, p, q, drop, side, colour);
    t += w + 0.03 + rand() * 0.08;
  }
  // the washing is soft too: an unseen line along its middle
  if (lowest > 0) out.wires.push({ points: line.map((p) => [p[0], p[1] - lowest / 2, p[2]]), radius: Math.max(0.3, lowest / 2 + 0.12), hidden: true });
}

// These roofs sit under low links of the existing waypoint map or a
// balloon. Retain their original eaves, slopes and rooftop prop placement.
const routeRoofs = new Set([
  'h60', 'h123', 'h151', 'h185', 'h198', 'h286', 'h376', 'h416', 'h446', 'h481', 'h484',
  'h489', 'h504', 'h666', 'h734', 'h763', 'h843', 'h921', 'h960',
]);

type Footprint = Pick<BuildingSpec, 'x0' | 'x1' | 'z0' | 'z1'>;

export interface UpperFloor extends Footprint {
  terrace?: { side: Side; depth: number };
}

// Separate seed so a change to a shutter or to a roof prop cannot move a wall.
// Only solid houses can step in. A street-level route or doorway never moves.
export function upperFloor(b: BuildingSpec): UpperFloor {
  const { x0, x1, z0, z1 } = b;
  const top: UpperFloor = { x0, x1, z0, z1 };
  if (b.kind !== 'block' || routeRoofs.has(b.id) || b.floors < 2 || houseStyle(b) === 'bare') return top;
  const rng = houseRandom(b.id + '/terrace');
  if (rng() < 0.54) return top;
  // Keep the old triple-arched front wide enough for its balcony.
  const w = x1 - x0, d = z1 - z0;
  const minWidth = houseStyle(b) === 'stone' ? 7.5 : 5.6;
  const across = w >= minWidth + 1.75 && (rng() < 0.62 || d < 7.35);
  const depth = Math.min(1.75 + rng() * 1.66, across ? w - minWidth : d - 5.6);
  if (depth < 1.75) return top;
  const side = across ? (rng() < 0.5 ? 'w' : 'e') : (rng() < 0.65 ? 's' : 'n');
  if (side === 'w') top.x0 += depth;
  if (side === 'e') top.x1 -= depth;
  if (side === 's') top.z1 -= depth;
  if (side === 'n') top.z0 += depth;
  top.terrace = { side, depth };
  return top;
}

export function floorFaces(b: BuildingSpec, floor: number): Face[] {
  const p = floor === b.floors - 1 ? upperFloor(b) : b;
  return wallFaces(p.x0, p.z0, p.x1, p.z1);
}

// Draw only exposed faces of a parapet. The collision volume is the full wall.
// s runs along the outside face, and negative d points into the terrace.
export function parapet(out: Built, f: Face, s0: number, s1: number, y: number, h: number,
  width: number, wall: number, ends = false, reach: [number, number] = ends ? [0.015, 0.015] : [width + 0.015, width + 0.015]): void {
  const p = (s: number, v: number, d: number) => f.at(s, y + v, -d);
  const a = p(s0,0,0), b = p(s1,0,0), c = p(s1,h,0), d = p(s0,h,0);
  const e = p(s0,0,width), g = p(s1,0,width), k = p(s1,h,width), l = p(s0,h,width);
  // (the outside runs a little down over the wall: a bare joint there glints white)
  // (and as far as the corners, which would be open slits)
  const [o0, o1] = [s0 - reach[0], s1 + reach[1]];
  addPoly(out, [p(o0,-0.06,-0.015),p(o1,-0.06,-0.015),p(o1,h,-0.015),p(o0,h,-0.015)], f.out, wall);
  addPoly(out, [e,g,k,l], f.out.map(v => -v), wall);
  addPoly(out, [d,c,k,l], [0,1,0], HOUSE_COLOURS.worn);
  if (ends) {
    const along = [f.out[2],0,-f.out[0]];
    addPoly(out, [a,d,l,e], along.map(v => -v), wall);
    addPoly(out, [b,c,k,g], along, wall);
  }
  out.parts.push({ b: wallBox(f,s0,s1,y,y+h,-width,0), colour: wall, solid: true, drawn: false });
}

function addTerrace(out: Built, b: BuildingSpec, top: UpperFloor, wall: number): void {
  if (!top.terrace) return;
  const { side, depth } = top.terrace;
  const faces = wallFaces(b.x0,b.z0,b.x1,b.z1);
  const i = faces.findIndex(f => f.side === side);
  const f = faces[i], left = faces[(i+3)%4], right = faces[(i+1)%4];
  const y = (b.floors-1)*b.floorHeight;
  const h = 0.68 + houseRandom(b.id + '/coping')()*0.25;
  const w = 0.15;
  const p = (s: number, d: number) => f.at(s, y + 0.012, -d);
  // (kept inside the parapet, as on the roof)
  addPoly(out, [p(w/2,w/2),p(f.len-w/2,w/2),p(f.len-w/2,depth),p(w/2,depth)], [0,1,0], ROOF_PALE);
  parapet(out, f, 0,f.len,y,h,w,wall,true);
  parapet(out, left,left.len-depth,left.len-w,y,h,w,wall,false,[0.03,w+0.015]);
  parapet(out, right,w,depth,y,h,w,wall,false,[w+0.015,0.03]);

  // A few families have shaded just one end of their terrace.
  const rand = houseRandom(b.id + '/shade');
  if (rand() > 0.41 || houseStyle(b) === 'stone') return;
  const length = Math.min(f.len * 0.58, 2.85 + rand() * 1.7);
  const start = rand() < 0.5 ? 0.28 : f.len - length - 0.28;
  const end = start + length;
  const outer = -0.24;
  const high = y + 2.6, low = y + 2.22;
  const cloth = HOUSE_COLOURS.awning[Math.floor(rand()*HOUSE_COLOURS.awning.length)];
  awningCloth(out, f, start, end, high, -depth, low, outer, cloth);
  for (const s of [start,end-0.05]) {
    decorBox(out,wallBox(f,s,s+0.05,y,low,outer-0.05,outer),HOUSE_COLOURS.iron,true);
  }
  // Match the narrow slope with two thin boxes.
  for (let i=0; i<2; i++) {
    const d = (depth+outer)/2;
    const mid = high-i*0.19;
    out.parts.push({ b: wallBox(f,start,end,mid-0.2,mid,-depth+i*d,-depth+(i+1)*d), colour: cloth, solid:true, drawn:false });
  }
}


// ---------------------------------------------------------------- the houses

/**
 * Something in or on an outside wall of an ordinary house, for whoever makes
 * it for real (openHouse.ts): `s` is its middle along the wall, `y` its foot.
 */
export type Planned = { face: Face; floor: number; s: number; w: number; y: number; h: number } & (
  | { kind: 'window'; round: boolean; shutters: boolean; frame: number }
  | { kind: 'door'; round: boolean }
  /** The three arches of an old house, and the balcony before them. */
  | { kind: 'arches'; balcony: number }
  /** A glass door, on a balcony (`balcony` wide, walled or railed) or a terrace. */
  | { kind: 'glass'; balcony: number; iron: boolean }
  | { kind: 'cooler' }
);

/** The colours an ordinary house's doors and shutters are painted. */
export interface HousePaint {
  door: number;
  shutter: number;
}

/**
 * An ordinary house of the village, in its style. `plan`: its walls, windows
 * and doors are not drawn but told, to be made for real: the rest of it, and
 * every chance taken over it, stays as it was.
 */
export function houseParts(spec: BuildingSpec, out: Built, plan?: (what: Planned, paint: HousePaint) => void): void {
  const style = houseStyle(spec);
  const rand = houseRandom(spec.id);
  const C = HOUSE_COLOURS;
  const { x0, z0, x1, z1 } = spec;
  const fh = spec.floorHeight;
  const h = spec.floors * fh;
  const wall = houseWallColour(spec);
  const faces = wallFaces(x0, z0, x1, z1);
  const front = faces[0];
  const stone = style === 'stone';
  const shutter = C.shutter[Math.floor(rand() * C.shutter.length)];
  const door = C.door[Math.floor(rand() * C.door.length)];
  const hasShutters = stone || (style === 'tiled' && rand() < 0.6);
  const frame = rand() < 0.75 ? C.frame[0] : C.frame[1];

  // The two shop thresholds stand above the sloping shoulder. The slab
  // and three steps are collision geometry as well as visible concrete.
  if (spec.id === 'h222') {
    addBox(out, box(x0, -1.02, z1, x1, 0.018, z1 + 0.81), C.bare);
    for (let i = 0; i < 3; i++) {
      const d = z1 + 0.81 + i * 0.255;
      const top = -0.17 - i * 0.19;
      const left = x0 + 0.08, right = x1 - 0.07;
      addBox(out, box(left, -1.02, d, right, top, d + 0.255), C.worn);
      wallRect(out, front, 0.08, front.len - 0.07, top - 0.19, top - 0.025, d + 0.257 - z1, C.riser);
      // Saw cuts in the concrete treads.
      for (let x = left + 1.5; x < right; x += 1.5) {
        const y = top + 0.003;
        addPoly(out, [[x,y,d],[x+0.013,y,d],[x+0.013,y,d+0.255],[x,y,d+0.255]], [0,1,0], C.riser, true);
      }
    }
    // Retaining lip where the lane falls away, and the conduit down
    // the middle pier. Neither crosses the walkway.
    wallRect(out, front, 0, front.len, -0.17, -0.009, 0.812, C.riser);
    const centre = front.len / 2;
    wallRect(out, front, centre - 0.048, centre + 0.015, 0.02, fh, 0.356, C.iron);
    for (const x of [x0,0,x1]) {
      addBox(out, box(x-0.145,0.018,z1+0.12,x+0.145,fh,z1+0.35), C.bare, false);
    }
  }

  // On the unfinished storey a pair of temporary cross rails spans
  // each opening. These stay on the facade of the solid shop block.
  if (spec.id === 'h222') {
    for (const face of faces) {
      const bays = Math.round(face.len / 7);
      const bay = face.len / bays;
      for (let i = 0; i < bays; i++) for (const u of [0.26, 0.735]) {
        const x = bay * (i + u);
        for (const y of [fh + 1.39, fh + 1.83]) {
          wallRect(out, face, x - bay*0.129, x + bay*0.129, y, y+0.065, 0.259, C.rebar);
        }
      }
    }
  }
  const top = upperFloor(spec);
  const step = top.terrace ? h - fh : h;
  // (a roof or a terrace lies on each)
  if (!plan) out.parts.push({ b: box(x0,0,z0,x1,step,z1), colour: wall, solid: true, drawn: true, covered: true });
  if (top.terrace) {
    if (!plan) out.parts.push({ b: box(top.x0,step,top.z0,top.x1,h,top.z1), colour: wall, solid: true, drawn: true, covered: true });
    addTerrace(out,spec,top,wall);
  }
  // a band of render round the foot (no top edge drawn: it would glint as a dotted line)
  if (!plan && !stone && style !== 'bare') for (const f of faces) addPoly(out, [f.at(-0.02, -0.2, 0.02), f.at(f.len + 0.02, -0.2, 0.02), f.at(f.len + 0.02, 0.55, 0.02), f.at(-0.02, 0.55, 0.02)], f.out, C.dressed);
  if (stone && !plan) {
    // lighter dressed stone up the corners
    const trim = (walls: Face[], lo: number, hi: number) => {
      for (const face of walls) {
        wallRect(out, face, 0, 0.45, lo, hi, 0.02, C.dressed);
        wallRect(out, face, face.len - 0.45, face.len, lo, hi, 0.02, C.dressed);
      }
    };
    trim(faces,0,step);
    if (top.terrace) trim(floorFaces(spec,spec.floors-1),step,h);
  }

  // the front: a door in the middle of the ground floor, and on the floor above,
  // the triple-arched window (old houses) or a balcony (flat-roofed houses)
  const mid = front.len / 2;
  const doorW = stone ? 1.3 : 1.1;
  const paint: HousePaint = { door, shutter };
  if (plan) plan({ kind: 'door', face: front, floor: 0, s: mid, w: doorW, y: 0, h: stone ? 2.6 : 2.2, round: stone }, paint);
  else if (stone) {
    wallArch(out, front, mid - doorW / 2, mid + doorW / 2, 0, 2.6, 0.05, door);
    wallArch(out, front, mid - doorW / 2 - 0.18, mid + doorW / 2 + 0.18, 0, 2.78, 0.035, C.dressed);
  } else {
    wallRect(out, front, mid - doorW / 2, mid + doorW / 2, 0, 2.2, 0.05, door);
    wallRect(out, front, mid - doorW / 2 - 0.12, mid + doorW / 2 + 0.12, 0, 2.32, 0.035, C.dressed);
  }
  // an awning over the door of some houses
  if (!stone && rand() < 0.22) {
    const aw = C.awning[Math.floor(rand() * C.awning.length)];
    const a0 = mid - 1.3;
    const a1 = mid + 1.3;
    const top = 2.75;
    awningCloth(out, front, a0, a1, top, 0.03, top - 0.45, 1.1, aw);
    out.parts.push({ b: wallBox(front, a0, a1, top - 0.5, top, 0, 1.1), colour: aw, solid: true, drawn: false });
  }

  const arches = stone && spec.floors >= 2 && front.len >= 7.5;
  const balconies = style === 'flat' && rand() < 0.85;
  const balconyW = Math.min(front.len - 1, front.len * (0.55 + rand() * 0.4));
  const ironRailing = rand() < 0.35;

  for (let f = 0; f < spec.floors; f++) {
    const base = f * fh;
    for (const face of floorFaces(spec,f)) {
      const isFront = face.side === 's';
      const mid = face.len / 2;
      // what this floor of this wall has in the middle (a door, the arches or a balcony door)
      let midW = 0;
      if (isFront && f === 0) midW = doorW + 0.6;
      if (isFront && f === 1 && arches) midW = 3.9;
      if (isFront && f > 0 && balconies) midW = 1.6;
      if (midW > 0 && f > 0) {
        if (arches) {
          const posts = rand() < 0.5 ? 6 : 8;
          if (plan) plan({ kind: 'arches', face, floor: f, s: mid, w: ARCHES.w * 3 + ARCHES.gap * 2, y: base, h: ARCHES.h, balcony: ARCHES.balcony }, paint);
          else tripleArch(out, face, mid, base, C, posts);
        }
        else if (f === spec.floors - 1 && top.terrace?.side === 's') {
          // A sliding door onto the terrace instead of a second balcony.
          if (plan) plan({ kind: 'glass', face, floor: f, s: mid, w: 1.64, y: base, h: 2.25, balcony: 0, iron: false }, paint);
          else wallRect(out, face, mid-0.82,mid+0.82,base,base+2.25,0.04,C.glass);
          if (!plan) wallRect(out, face, mid-0.035,mid+0.035,base,base+2.25,0.05,C.frame[0]);
        } else if (plan) plan({ kind: 'glass', face, floor: f, s: mid, w: 1.7, y: base, h: 2.35, balcony: Math.min(balconyW,face.len-0.82), iron: ironRailing }, paint);
        else balcony(out, face, mid, base, Math.min(balconyW,face.len-0.82), wall, ironRailing, C);
      }
      // ordinary windows, skipping the middle where something else is
      const winW = stone ? 0.95 : 1.15;
      const winH = stone ? 1.55 : 1.3;
      const sill = base + (stone ? 0.85 : 1.0);
      for (const s of spread(face.len, stone ? 2.6 : 2.9, 1.0)) {
        if (midW > 0 && Math.abs(s - mid) < midW / 2 + winW / 2 + 0.3) continue;
        // (the shutters are folded back either side)
        const drawShutters = hasShutters && rand() < 0.85;
        if (plan) plan({ kind: 'window', face, floor: f, s, w: winW, y: sill, h: winH, round: stone, shutters: drawShutters, frame }, paint);
        else flatWindow(out, face, s, winW, sill, winH, stone, frame, drawShutters ? shutter : null);
        // an air conditioner under some windows of the newer houses
        // (not where a photo of a whole wall goes over it, with its own)
        if (!stone && f > 0 && rand() < 0.12 && ((isFront && style === 'flat') || !district(spec))) {
          if (plan) plan({ kind: 'cooler', face, floor: f, s, w: 0.8, y: sill - 0.75, h: 0.55 }, paint);
          else cooler(out, face, s, sill - 0.75, C);
        }
      }
    }
  }

  houseRoof(out, spec, top, rand, style, wall);
}

/** An ordinary window, drawn flat on the wall: its frame and glass, a sill under it, shutters folded back either side. */
function flatWindow(out: Built, face: Face, s: number, w: number, sill: number, h: number, stone: boolean, frame: number, shutter: number | null): void {
  const C = HOUSE_COLOURS;
  const fw = 0.07;
  if (stone) {
    wallArch(out, face, s - w / 2, s + w / 2, sill, sill + h, 0.02, C.frame[1]);
    wallArch(out, face, s - w / 2 + fw, s + w / 2 - fw, sill + fw, sill + h - fw, 0.03, C.glass, 8);
  } else casement(out, face, s, w, sill, h, frame);
  ledge(out, face, s - w / 2 - 0.1, s + w / 2 + 0.1, sill - 0.08, sill, 0.1, C.dressed);
  if (shutter === null) return;
  wallRect(out, face, s - w, s - w / 2 - 0.04, sill, sill + h - (stone ? 0.3 : 0), 0.05, shutter);
  wallRect(out, face, s + w / 2 + 0.04, s + w, sill, sill + h - (stone ? 0.3 : 0), 0.05, shutter);
}

function houseRoof(out: Built, spec: BuildingSpec, p: UpperFloor, rand: () => number, style: HouseStyle, wall: number) {
  const { x0,z0,x1,z1 } = p;
  const h = spec.floorHeight * spec.floors;
  const C = HOUSE_COLOURS;
  const profile = houseRandom(spec.id + '/ridge');
  if (style === 'stone' || style === 'tiled') {
    if (routeRoofs.has(spec.id)) {
      const pitch = ((20 + rand() * 9) * Math.PI) / 180;
      hipRoof(out, x0,z0,x1,z1,h,0.45 + rand()*0.2,pitch,spec.roof,C.dressed);
      return;
    }
    const pitch = ((16 + profile() * 13) * Math.PI) / 180;
    const roof = houseRandom(spec.id + '/tiles')();
    const tile = roof < 0.24 ? C.fired : roof < 0.46 ? C.faded : spec.roof;
    hipRoof(out, x0, z0, x1, z1, h, 0.32 + profile() * 0.33, pitch, tile, C.dressed, profile);
    return;
  }
  // flat roof: a thin skin of roof concrete
  const y = h + 0.02;
  // (kept inside the parapet's outer face: its bright rim would glint through)
  const rim = style === 'bare' ? 0 : 0.1;
  addPoly(out, [[x0+rim,y,z0+rim],[x1-rim,y,z0+rim],[x1-rim,y,z1-rim],[x0+rim,y,z1-rim]], [0,1,0], ROOF_PALE);
  if (style === 'bare') {
    // columns sticking out of the roof with their steel bars, waiting for the next floor
    const cols: number[][] = [];
    for (const x of [x0 + 0.2, (x0 + x1) / 2, x1 - 0.2]) for (const z of [z0 + 0.2, z1 - 0.2]) cols.push([x, z]);
    for (const [cx, cz] of cols) {
      addBox(out, box(cx - 0.17, h, cz - 0.17, cx + 0.17, h + 0.5, cz + 0.17), C.bare);
      for (const [dx, dz] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) {
        rod(out, cx + dx, cz + dz, h + 0.5, h + 1.2 + rand() * 0.3, (rand() - 0.5) * 0.12, C.rebar);
      }
    }
    if (rand() < 0.6) cylinder(out, (x0 + x1) / 2, h, (z0 + z1) / 2 + 0.6, 0.6, 1.2, C.tank[0], 14, true);
    return;
  }
  // a parapet round the roof
  const ph = routeRoofs.has(spec.id) ? 0.9 : 0.52 + profile() * 0.4;
  const t = 0.2;
  for (const face of wallFaces(x0,z0,x1,z1)) {
    const full = face.side === 'n' || face.side === 's';
    const inset = full ? 0 : t;
    parapet(out,face,inset,face.len-inset,h,ph,t,wall,full);
  }
  roofClutter(out, spec, x0 + t, z0 + t, x1 - t, z1 - t, h, rand, wall);
}

/** The three arches of an old house's front, metres: each one's width, what is between them, how high they rise, how wide the balcony is. */
export const ARCHES = { w: 0.95, gap: 0.22, h: 2.75, balcony: 3 * 0.95 + 2 * 0.22 + 0.6 };

/** The old houses' triple-arched window on the floor above the door, with its small balcony. */
function tripleArch(out: Built, face: Face, mid: number, base: number, C: typeof HOUSE_COLOURS, posts: number): void {
  const { w, gap: col } = ARCHES;
  const total = 3 * w + 2 * col;
  const s0 = mid - total / 2;
  // a frame of dressed stone round the three arches
  wallArch(out, face, s0 - 0.2, s0 + total + 0.2, base + 0.05, base + 2.95, 0.025, C.dressed);
  for (let i = 0; i < 3; i++) {
    const a = s0 + i * (w + col);
    wallArch(out, face, a, a + w, base + 0.15, base + 2.75, 0.04, C.archGlass);
    tracery(out, face, a, a + w, base + 0.15, base + 2.75, 0.05, C.frame[1]);
  }
  // the balcony: a stone slab on brackets, with an iron railing
  const bw = total + 0.6;
  const depth = 0.85;
  addBox(out, wallBox(face, mid - bw / 2, mid + bw / 2, base - 0.15, base + 0.02, 0, depth), C.dressed);
  for (const s of [mid - bw / 2 + 0.3, mid + bw / 2 - 0.3]) wallRect(out, face, s - 0.12, s + 0.12, base - 0.55, base - 0.15, depth - 0.15, C.dressed);
  railing(out, face, mid - bw / 2, mid + bw / 2, base + 0.02, depth, C.iron, posts);
}

/** A balcony on the front of a newer house: a concrete slab, and a solid wall or an iron railing. */
function balcony(out: Built, face: Face, mid: number, base: number, width: number, wall: number, iron: boolean, C: typeof HOUSE_COLOURS): void {
  const depth = BALCONY;
  const s0 = mid - width / 2;
  const s1 = mid + width / 2;
  balconySlab(out, face, s0, s1, base, wall, !iron);
  // the balcony door
  wallRect(out, face, mid - 0.85, mid + 0.85, base + 0.02, base + 2.35, 0.02, C.frame[0]);
  wallRect(out, face, mid - 0.78, mid + 0.78, base + 0.02, base + 2.28, 0.03, C.glass);
  wallRect(out, face, mid - 0.03, mid + 0.03, base + 0.02, base + 2.28, 0.035, C.frame[0]);
  if (iron) railing(out, face, s0, s1, base + 0.02, depth, C.iron, Math.max(3, Math.round(width / 0.9)));
}

/** How far a concrete balcony stands out, metres. */
export const BALCONY = 1.25;

/** The concrete of a balcony: its slab, and the wall round its edge if it has one instead of a railing. */
export function balconySlab(out: Built, face: Face, s0: number, s1: number, base: number, wall: number, walled: boolean): void {
  addBox(out, wallBox(face, s0, s1, base - 0.2, base + 0.02, 0, BALCONY), wall);
  if (!walled) return;
  addBox(out, wallBox(face, s0, s1, base + 0.02, base + 1.0, BALCONY - 0.12, BALCONY), wall);
  addBox(out, wallBox(face, s0, s0 + 0.12, base + 0.02, base + 1.0, 0, BALCONY - 0.12), wall);
  addBox(out, wallBox(face, s1 - 0.12, s1, base + 0.02, base + 1.0, 0, BALCONY - 0.12), wall);
}

/** An iron railing along the edge of a balcony: a top rail and posts, solid as a thin panel. */
function railing(out: Built, face: Face, s0: number, s1: number, y: number, depth: number, colour: number, posts: number): void {
  const h = 1.0;
  const r = 0.035;
  // the handrail: a thin bar at the outside edge
  wallRect(out, face, s0, s1, y + h - r, y + h, depth, colour);
  addPoly(out, [face.at(s0, y + h, depth - 0.045), face.at(s1, y + h, depth - 0.045), face.at(s1, y + h, depth), face.at(s0, y + h, depth)], [0, 1, 0], colour, true);
  wallRect(out, face, s0, s1, y + 0.1, y + 0.1 + r, depth, colour);
  for (let i = 0; i <= posts; i++) {
    const s = s0 + ((s1 - s0 - r) * i) / posts;
    wallRect(out, face, s, s + r, y, y + h, depth, colour);
  }
  // the rail's two short sides, back to the wall: the same bars and posts, seen from either side
  for (const [s, o] of [[s0, -1], [s1, 1]]) {
    const n = [face.out[2] * o, 0, -face.out[0] * o];
    const side = (d0: number, d1: number, y0: number, y1: number): void => {
      const q = [face.at(s, y0, d0), face.at(s, y0, d1), face.at(s, y1, d1), face.at(s, y1, d0)];
      addPoly(out, q, n, colour, true);
      addPoly(out, q, n.map((v) => -v), colour, true);
    };
    side(0, depth, y + h - r, y + h);
    side(0, depth, y + 0.1, y + 0.1 + r);
    side(depth / 2, depth / 2 + r, y, y + h);
    addPoly(out, [face.at(s - 0.022, y + h, 0), face.at(s + 0.022, y + h, 0), face.at(s + 0.022, y + h, depth), face.at(s - 0.022, y + h, depth)], [0, 1, 0], colour, true);
  }
  // you bounce off the railing as if it were a thin panel
  out.parts.push({ b: wallBox(face, s0, s1, y, y + h, depth - 0.05, depth), colour, solid: true, drawn: false });
  for (const s of [s0, s1 - 0.05]) out.parts.push({ b: wallBox(face, s, s + 0.05, y, y + h, 0, depth), colour, solid: true, drawn: false });
}

/**
 * The church's dome: a round drum on the roof with a dome on top. Drawn as
 * many small flat faces (so it looks round), solid as a stack of boxes.
 */
export function churchDome(out: Built, cx: number, cz: number, y: number, r: number, colour: number, roof: number): void {
  const sides = 40;
  const ring = (rad: number, h: number): number[][] =>
    Array.from({ length: sides }, (_, i) => {
      const a = (2 * Math.PI * i) / sides;
      return [cx + rad * Math.cos(a), h, cz + rad * Math.sin(a)];
    });
  const drum = 2.4;
  const rings = [ring(r, y), ring(r, y + drum)];
  const bands = 12;
  for (let k = 1; k <= bands; k++) {
    const a = (Math.PI / 2) * (k / bands);
    rings.push(ring(r * Math.cos(a) + (k === bands ? 0.0001 : 0), y + drum + r * 0.85 * Math.sin(a)));
  }
  // lit as one smooth surface; the stone runs round it in metres
  const curve = (k: number, i: number): Curve => {
    const normal = (ring: number, side: number): number[] => {
      const a = (2 * Math.PI * side) / sides;
      const lift = k === 0 ? 0 : (Math.PI / 2) * ((ring - 1) / bands);
      return [Math.cos(a) * Math.cos(lift), Math.sin(lift), Math.sin(a) * Math.cos(lift)];
    };
    const at = (ring: number, side: number): [number, number] => [(-2 * Math.PI * r * side) / sides, ring === 0 ? y : y + drum + (r * (ring - 1) * 1.45) / bands];
    return { normals: [normal(k, i), normal(k, i + 1), normal(k + 1, i + 1), normal(k + 1, i)], uvs: [at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k + 1, i)] };
  };
  for (let k = 0; k + 1 < rings.length; k++) {
    const lo = rings[k];
    const hi = rings[k + 1];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = (2 * Math.PI * (i + 0.5)) / sides;
      const up = k === 0 ? 0 : 0.1 + k * 0.12;
      addPoly(out, [lo[i], lo[j], hi[j], hi[i]], [Math.cos(a), up, Math.sin(a)], k === 0 ? colour : roof, false, curve(k, i));
    }
  }
  // solid: the drum, then shrinking boxes up the dome
  const steps = 4;
  const inner = r * 0.92;
  out.parts.push({ b: box(cx - inner, y, cz - inner, cx + inner, y + drum, cz + inner), colour, solid: true, drawn: false });
  for (let k = 0; k < steps; k++) {
    const a = (Math.PI / 2) * ((k + 0.5) / steps);
    const rr = inner * Math.cos(a);
    const y0 = y + drum + r * 0.85 * Math.sin((Math.PI / 2) * (k / steps));
    const y1 = y + drum + r * 0.85 * Math.sin((Math.PI / 2) * ((k + 1) / steps));
    out.parts.push({ b: box(cx - rr, y0, cz - rr, cx + rr, y1, cz + rr), colour, solid: true, drawn: false });
  }
}

/** The minaret's size, metres: from the roof it stands on to the tip of its spire. */
export const MINARET = { base: 2.8, baseHeight: 3, shaft: 1.1, shaftTop: 16, balcony: 1.7, upper: 0.9, upperTop: 20.5, spire: 4.2, finial: 1.0 };

/**
 * A minaret on a flat roof: a square base, a tall eight-sided shaft, a
 * balcony with a parapet round it, a slimmer upper shaft and a pointed
 * spire with a small gold finial. (cx, cz) is its centre and y the roof
 * it stands on. Drawn as rings of flat faces, solid as a stack of boxes.
 */
export function minaret(out: Built, cx: number, cz: number, y: number, colour: number, spire: number, trim: number): void {
  const m = MINARET;
  const sides = 8;
  const corner = (rad: number, h: number, i: number): number[] => {
    const a = (2 * Math.PI * (i + 0.5)) / sides;
    return [cx + rad * Math.cos(a), h, cz + rad * Math.sin(a)];
  };
  /** The sides between two rings (radius, height), sloping in or out. */
  const band = (r0: number, y0: number, r1: number, y1: number, c: number): void => {
    for (let i = 0; i < sides; i++) {
      const a = (2 * Math.PI * (i + 1)) / sides;
      const up = (r0 - r1) / Math.max(0.01, y1 - y0);
      addPoly(out, [corner(r0, y0, i), corner(r0, y0, i + 1), corner(r1, y1, i + 1), corner(r1, y1, i)], [Math.cos(a), up, Math.sin(a)], c);
    }
  };
  /** A flat eight-sided lid, facing up or down. */
  const lid = (rad: number, h: number, up: boolean, c: number): void => {
    const pts = Array.from({ length: sides }, (_, i) => corner(rad, h, i));
    addPoly(out, up ? pts : pts.reverse(), [0, up ? 1 : -1, 0], c);
  };
  // edge of the inside square of an eight-sided ring (what you bounce off)
  const inner = (rad: number): number => rad * Math.cos(Math.PI / sides);

  // the square base on the roof
  const hb = m.base / 2;
  const b0 = y;
  const b1 = y + m.baseHeight;
  // (a cornice round its top, the base a little in from it so nothing overhangs the walls below)
  addBox(out, box(cx - hb + 0.1, b0, cz - hb + 0.1, cx + hb - 0.1, b1 - 0.2, cz + hb - 0.1), colour);
  addBox(out, box(cx - hb, b1 - 0.2, cz - hb, cx + hb, b1, cz + hb), trim);
  // the tall shaft
  const s1 = y + m.shaftTop;
  band(m.shaft, b1, m.shaft, s1 - 0.6, colour);
  out.parts.push({ b: box(cx - inner(m.shaft), b1, cz - inner(m.shaft), cx + inner(m.shaft), s1, cz + inner(m.shaft)), colour, solid: true, drawn: false });
  // the balcony: corbels widening out under it, the floor, and a parapet round it
  band(m.shaft, s1 - 0.6, m.balcony, s1, trim);
  lid(m.balcony, s1, true, trim);
  const wall = 0.12;
  band(m.balcony, s1, m.balcony, s1 + 1.0, colour);
  band(m.balcony - wall, s1 + 1.0, m.balcony - wall, s1, colour);
  for (let i = 0; i < sides; i++) {
    addPoly(out, [corner(m.balcony - wall, s1 + 1.0, i), corner(m.balcony - wall, s1 + 1.0, i + 1), corner(m.balcony, s1 + 1.0, i + 1), corner(m.balcony, s1 + 1.0, i)], [0, 1, 0], trim);
  }
  const rb = inner(m.balcony);
  out.parts.push({ b: box(cx - rb, s1 - 0.6, cz - rb, cx + rb, s1, cz + rb), colour, solid: true, drawn: false });
  for (const [x0, z0, x1, z1] of [
    [cx - rb, cz - rb, cx + rb, cz - rb + wall],
    [cx - rb, cz + rb - wall, cx + rb, cz + rb],
    [cx - rb, cz - rb, cx - rb + wall, cz + rb],
    [cx + rb - wall, cz - rb, cx + rb, cz + rb],
  ]) {
    out.parts.push({ b: box(x0, s1, z0, x1, s1 + 1.0, z1), colour, solid: true, drawn: false });
  }
  // the slimmer upper shaft, with a ledge where the spire starts
  const u1 = y + m.upperTop;
  band(m.upper, s1, m.upper, u1, colour);
  out.parts.push({ b: box(cx - inner(m.upper), s1, cz - inner(m.upper), cx + inner(m.upper), u1, cz + inner(m.upper)), colour, solid: true, drawn: false });
  const ledge = m.upper + 0.15;
  band(ledge, u1, ledge, u1 + 0.2, trim);
  lid(ledge, u1, false, trim);
  // the pointed spire, then a gold finial on its tip
  const tip = u1 + 0.2 + m.spire;
  band(ledge, u1 + 0.2, 0.0001, tip, spire);
  const steps = 4;
  for (let k = 0; k < steps; k++) {
    const rr = inner(ledge) * (1 - (k + 0.5) / steps);
    out.parts.push({ b: box(cx - rr, u1 + 0.2 + (m.spire * k) / steps, cz - rr, cx + rr, u1 + 0.2 + (m.spire * (k + 1)) / steps, cz + rr), colour, solid: true, drawn: false });
  }
  addBox(out, box(cx - 0.04, tip - 0.1, cz - 0.04, cx + 0.04, tip + m.finial, cz + 0.04), HOUSE_COLOURS.gold);
  addBox(out, box(cx - 0.12, tip + 0.35, cz - 0.12, cx + 0.12, tip + 0.59, cz + 0.12), HOUSE_COLOURS.gold);
}
