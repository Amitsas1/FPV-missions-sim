import { type AABB, box, toLocal } from '../collision';
import { type Built, type Part, addPoly, addWall, lathe, emptyBuilt } from './built';
import { Frame } from './frame';
import { garageParts } from './garage';
import { archHead, stainedGlass } from './arches';
import { type Face, HOUSE_COLOURS, MINARET, archedWindow, casement, churchDome, hipRoof, houseParts, houseRandom, ledge, minaret, roofClutter, wallFaces } from './houses';
import { CEILING_PAINT, INTERIOR_PAINTS, buildInterior, planInterior, stairZone } from './interiors';
import { CELLAR, type Cellar } from './cellar';
import { houseOutside } from './houseOutsides';
import { type FaceHole, dressHouse, houseTop } from './houseFronts';
import { HOUSE_PLANS } from './housePlans';
import { type ShellOpening, buildRooms, wellFloor } from './houseRooms';
import { archLine } from './roomKit';
import { ROOF_PALE, SPECIAL_COLOURS, type BuildingSpec, type Side, type TownLayout } from './layout';
import { type Place, placeBox, placeTurn } from './place';
import type { Rect } from './rects';

export { cutHoles, type Rect } from './rects';
export type { Built, Part } from './built';

/** Sizes for doors and windows, metres. */
export const OPENINGS = {
  wall: 0.3,
  door: { w: 2.0, h: 2.7 },
  window: { w: 1.3, h: 1.4, sill: 1.0 },
  balcony: { w: 1.5, h: 2.3 },
  slab: 0.25,
  stairwell: { w: 3.2, d: 2.6 },
};

export const SLAB_COLOUR = 0xe2dccf;
export const STONE = 0xc6baa3;
/** Wooden landings in the bell tower, the bell, and the floors laid inside hollow buildings. */
export const LANDING_WOOD = 0x8a6a4a;
export const BELL = 0x8a6a3a;
/** Patterned cement tiles (the colour is in the texture; this near-white only tints it): ground floors, and a cooler one upstairs. */
export const FLOOR_TILES = 0xf2eee6;
export const FLOOR_TILES_UP = 0xe4e8ec;

const opposite: Record<Side, Side> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** Evenly spaced opening centres along a wall of length len, about one per `spacing` metres. */
function centres(s0: number, s1: number, spacing: number, margin = 1.2): number[] {
  const len = s1 - s0 - 2 * margin;
  const count = Math.max(1, Math.floor(len / spacing));
  return Array.from({ length: count }, (_, i) => s0 + margin + (len * (i + 0.5)) / count);
}

/** Everything for one building: collision boxes and what to draw. */
export function buildBuilding(spec: BuildingSpec): Built {
  const out = emptyBuilt();
  switch (spec.kind) {
    case 'garage':
      garageParts(spec, out);
      break;
    case 'shell':
      shellParts(spec, out);
      break;
    case 'tower':
      towerParts(spec, out);
      break;
    case 'arcade': {
      out.parts.push(...arcadeParts(out, spec));
      const h = 4.2 + (spec.floors - 1) * spec.floorHeight;
      roofClutter(out, spec, spec.x0, spec.z0, spec.x1, spec.z1, h, houseRandom(spec.id), spec.colour);
      break;
    }
    default:
      houseParts(spec, out);
  }
  return out;
}

/** Every collision box of one building. */
export function buildingParts(spec: BuildingSpec): Part[] {
  return buildBuilding(spec).parts;
}

function height(spec: BuildingSpec): number {
  return spec.floors * spec.floorHeight;
}

interface WallOpening {
  /** Centre along the wall. */
  s: number;
  w: number;
  y0: number;
  y1: number;
  /** Round-topped, in a house with rooms. */
  rise?: number;
  kind?: ShellOpening['kind'];
}

/** One wall on side `side` of the footprint, with openings; returns its boxes. */
function wall(
  out: Built,
  spec: BuildingSpec,
  side: Side,
  y0: number,
  y1: number,
  t: number,
  openings: WallOpening[],
  colour: number,
  inside = colour,
  /** The inside is drawn by the rooms (houseRooms.ts). */
  roomed = false,
): void {
  const { x0, x1, z0, z1 } = spec;
  // north/south walls run along x and cover the corners; east/west walls fit between them
  const alongX = side === 'n' || side === 's';
  const s0 = alongX ? x0 : z0 + t;
  const s1 = alongX ? x1 : z1 - t;
  const outer = { s0, s1, t0: y0, t1: y1 };
  const holes = openings.map((o) => ({ s0: o.s - o.w / 2, s1: o.s + o.w / 2, t0: o.y0, t1: o.y1 }));
  const [d0, d1] =
    side === 'n' ? [z0, z0 + t] : side === 's' ? [z1 - t, z1] : side === 'w' ? [x0, x0 + t] : [x1 - t, x1];
  // the inside face is +d on the north and west walls, -d on the south and east
  const insidePos = side === 'n' || side === 'w';
  addWall(out, { s: alongX ? 0 : 2, t: 1, d: alongX ? 2 : 0, outer, holes, d0, d1, colour, ...(insidePos ? { colour2: inside } : { colour1: inside }), ...(roomed ? { only: insidePos ? -1 : 1 } : {}) });
}

/** Which way into the building is along the wall's thickness axis (+1 or -1). */
function insideSign(side: Side): 1 | -1 {
  return side === 'n' || side === 'w' ? 1 : -1;
}

/** The wall on `side` as a round-arch wall (axes and thickness). */
function archWall(spec: BuildingSpec, side: Side, t: number) {
  const { x0, x1, z0, z1 } = spec;
  const alongX = side === 'n' || side === 's';
  const [d0, d1] = side === 'n' ? [z0, z0 + t] : side === 's' ? [z1 - t, z1] : side === 'w' ? [x0, x0 + t] : [x1 - t, x1];
  return { s: (alongX ? 0 : 2) as 0 | 2, d: (alongX ? 2 : 0) as 0 | 2, d0, d1 };
}

/** The colour the inside of a hollow building is painted (the church stays bare stone). */
export function interiorPaint(spec: BuildingSpec): number {
  if (spec.interior === 'church') return spec.colour;
  return INTERIOR_PAINTS[Math.floor(houseRandom(`${spec.id}/paint`)() * INTERIOR_PAINTS.length)];
}

/**
 * A frame round an opening of a hollow building, on both faces of the
 * wall: dressed stone outside, white-painted wood inside (drawn only, so
 * it never narrows the hole you fly through).
 */
function openingFrame(out: Built, spec: BuildingSpec, side: Side, o: WallOpening, t: number, sill: boolean, shutter = 0, inside = true): void {
  const face = wallFaces(spec.x0, spec.z0, spec.x1, spec.z1).find((f) => f.side === side) as Face;
  // the face's own s runs from one corner: turn the opening's world position into it
  const s = alongFace(spec, side, o.s);
  const s0 = s - o.w / 2;
  const s1 = s + o.w / 2;
  const fw = 0.11;
  const strips: [number, number, number, number][] = [
    [s0 - fw, s0, o.y0, o.y1 + fw],
    [s1, s1 + fw, o.y0, o.y1 + fw],
    [s0, s1, o.y1, o.y1 + fw],
  ];
  if (sill) strips.push([s0 - fw, s1 + fw, o.y0 - fw, o.y0]);
  if (shutter) {
    // wooden shutters folded back against the wall
    const w = Math.min(o.w / 2, 0.62);
    for (const a of [s0 - fw - w, s1 + fw]) {
      const P = (s: number, y: number, d: number): number[] => face.at(s, y, d);
      const [b, lo, hi, d] = [a + w, o.y0 + 0.02, o.y1 - 0.02, 0.075];
      addPoly(out, [P(a, lo, d), P(b, lo, d), P(b, hi, d), P(a, hi, d)], face.out, shutter, true);
      addPoly(out, [P(a, hi, 0.03), P(b, hi, 0.03), P(b, hi, d), P(a, hi, d)], [0, 1, 0], shutter, true);
      for (const s of [a, b]) addPoly(out, [P(s, lo, 0.03), P(s, lo, d), P(s, hi, d), P(s, hi, 0.03)], (s === a ? face.at(-1, 0, 0) : face.at(1, 0, 0)).map((v, i) => v - face.at(0, 0, 0)[i]), shutter, true);
    }
  }
  const inward = face.out.map((v) => -v);
  for (const [a, b, y0, y1] of strips) {
    addPoly(out, [face.at(a, y0, 0.03), face.at(b, y0, 0.03), face.at(b, y1, 0.03), face.at(a, y1, 0.03)], face.out, HOUSE_COLOURS.dressed, true);
    if (!inside) continue;
    const d = -t - 0.02;
    addPoly(out, [face.at(a, y0, d), face.at(b, y0, d), face.at(b, y1, d), face.at(a, y1, d)], inward, CEILING_PAINT.cornice, true);
  }
}

/** Wall length range along its own axis (for placing openings). */
function wallSpan(spec: BuildingSpec, side: Side, t: number): [number, number] {
  return side === 'n' || side === 's' ? [spec.x0, spec.x1] : [spec.z0 + t, spec.z1 - t];
}

/** A horizontal slab over the footprint's inside, with optional holes (x as s, z as t). */
function slab(out: Built, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, holes: Rect[], colour: number, top = colour): void {
  addWall(out, { s: 0, t: 2, d: 1, outer: { s0: x0, s1: x1, t0: z0, t1: z1 }, holes, d0: y0, d1: y1, colour, colour2: top });
}

/** A world box's footprint as a slab hole (x as s, z as t). */
function footprint(b: AABB): Rect {
  return { s0: b.min.x, s1: b.max.x, t0: b.min.z, t1: b.max.z };
}

/** Where a hollow building's front (and back) door is, measured across the front. */
export function frontDoorA(spec: BuildingSpec): number {
  const door = HOUSE_PLANS[spec.name]?.openings.find((o) => o.wall === 'F' && o.kind === 'door');
  if (door) return door.s;
  const t = OPENINGS.wall;
  const [s0, s1] = wallSpan(spec, spec.front, t);
  const cs = centres(s0, s1, spec.floorHeight > 6 ? 4.5 : 3.6);
  const mid = (s0 + s1) / 2;
  const doorAt = cs.reduce((p, c) => (Math.abs(c - mid) < Math.abs(p - mid) ? c : p), cs[0]);
  return new Frame(spec).localA(doorAt);
}

/** The openings a house's plan has on one side, along that side's own axis (houses with rooms all face their own +z). */
function planOpenings(spec: BuildingSpec, side: Side): WallOpening[] {
  const wall = ({ s: 'F', n: 'B', w: 'L', e: 'R' } as const)[side];
  return HOUSE_PLANS[spec.name].openings.filter((o) => o.wall === wall).map((o) => ({ ...o, s: wall === 'F' || wall === 'B' ? spec.x0 + o.s : spec.z1 - o.s }));
}

/** The interior plan (doors, dividing wall, stairs) of a hollow building. */
export function shellPlan(spec: BuildingSpec) {
  const frame = new Frame(spec);
  return { frame, plan: planInterior(frame, spec.interior ?? 'house', frontDoorA(spec), OPENINGS.wall, spec.floors, spec.floorHeight, interiorPaint(spec)) };
}

/**
 * A hollow building you can fly into: doors front and back on the ground
 * floor, windows on every floor (balcony doors on the front above the ground
 * floor), floors with a stairwell hole so you can fly between them.
 */
function shellParts(spec: BuildingSpec, out: Built): void {
  const t = OPENINGS.wall;
  const fh = spec.floorHeight;
  const h = height(spec);
  const tall = fh > 6; // church: one tall hall
  const parts = out.parts;
  const sides: Side[] = ['n', 's', 'e', 'w'];
  const frame = new Frame(spec);
  const doorA = frontDoorA(spec);
  const paint = interiorPaint(spec);
  // the houses, shops and the café have rooms of their own; the meeting hall is one tall space
  const house = HOUSE_PLANS[spec.name];
  const roomed = house !== undefined;
  const glassPick = houseRandom(`${spec.id}/glass`);
  const shutter = HOUSE_COLOURS.shutter[Math.floor(houseRandom(`${spec.id}/shutters`)() * HOUSE_COLOURS.shutter.length)];

  const seen: Record<Side, FaceHole[]> = { n: [], s: [], e: [], w: [] };
  for (const side of sides) {
    const [s0, s1] = wallSpan(spec, side, t);
    const openings: WallOpening[] = roomed ? planOpenings(spec, side) : [];
    const isDoorSide = side === spec.front || side === opposite[spec.front];
    for (let f = 0; !roomed && f < spec.floors; f++) {
      const base = f * fh;
      const cs = centres(s0, s1, tall ? 4.5 : 3.6);
      const mid = (s0 + s1) / 2;
      const doorAt = cs.reduce((p, c) => (Math.abs(c - mid) < Math.abs(p - mid) ? c : p), cs[0]);
      for (const c of cs) {
        if (f === 0 && isDoorSide && c === doorAt) {
          const big = tall || side === spec.front;
          const w = tall ? 3.2 : big ? OPENINGS.door.w + 0.4 : OPENINGS.door.w;
          const dh = tall ? 5 : OPENINGS.door.h;
          openings.push({ s: c, w, y0: 0, y1: dh });
        } else if (tall) {
          openings.push({ s: c, w: 1.5, y0: 3.5, y1: 8 });
        } else if (f > 0 && side === spec.front) {
          openings.push({ s: c, w: OPENINGS.balcony.w, y0: base, y1: base + OPENINGS.balcony.h });
        } else {
          const y0 = base + OPENINGS.window.sill;
          openings.push({ s: c, w: OPENINGS.window.w, y0, y1: y0 + OPENINGS.window.h });
        }
      }
    }
    wall(out, spec, side, 0, h - 0.3, t, openings, spec.colour, paint, roomed);
    for (const o of openings) {
      if (tall) {
        // the church: round-topped doors, and round-topped windows of coloured glass
        const aw = archWall(spec, side, t);
        archHead(out, aw, o.s - o.w / 2, o.s + o.w / 2, o.y1, spec.colour);
        archBand(out, spec, side, o, o.y0 > 0 ? 0.24 : 0.42, o.y0 > 0);
        if (o.y0 > 0) stainedGlass(out, aw, o.s - o.w / 2, o.s + o.w / 2, o.y0, o.y1, insideSign(side), glassPick);
      } else if (o.rise) {
        const aw = archWall(spec, side, t);
        archHead(out, aw, o.s - o.w / 2, o.s + o.w / 2, o.y1, spec.colour, 12, insideSign(side) > 0 ? -1 : 1);
        archBand(out, spec, side, o, 0.09, o.kind !== 'balcony');
      } else {
        // open windows and doors you can fly through, with a frame round them
        const sill = o.y0 % fh > 0.01;
        openingFrame(out, spec, side, o, t, sill, sill && o.kind !== 'hatch' ? shutter : 0, !roomed);
      }
      const at = alongFace(spec, side, o.s);
      const folded = !tall && !o.rise && o.y0 % fh > 0.01 && o.kind !== 'hatch';
      seen[side].push({ s0: at - o.w / 2, s1: at + o.w / 2, y0: o.y0, y1: o.y1 + (o.rise ?? 0), shutter: folded ? Math.min(o.w / 2, 0.62) : 0 });
    }
  }

  // rooms, stairs and furniture; each upper floor has a hole over the stairs below it
  const ix0 = spec.x0 + t;
  const ix1 = spec.x1 - t;
  const iz0 = spec.z0 + t;
  const iz1 = spec.z1 - t;
  const plan = planInterior(frame, spec.interior ?? 'house', doorA, t, spec.floors, fh, paint);
  if (spec.interior === 'church') buildInterior(out, frame, plan);
  else if (roomed) buildRooms(out, frame, plan, house);
  for (let f = 1; f < spec.floors; f++) {
    const y = f * fh;
    const z = stairZone(frame, plan, f - 1);
    const hole = footprint(frame.box(z.a0, z.a1, z.b0, z.b1, 0, 0));
    if (!roomed) slab(out, ix0, iz0, ix1, iz1, y - OPENINGS.slab, y, [hole], SLAB_COLOUR, tall ? STONE : FLOOR_TILES_UP);
    else for (const c of wellFloor(frame, t)) parts.push({ b: frame.box(c.s0, c.s1, c.t0, c.t1, y - OPENINGS.slab, y), colour: SLAB_COLOUR, solid: true, drawn: false, shade: true });
  }
  // a floor laid inside (drawn only: the ground is what you land on)
  if (!roomed) parts.push({ b: box(ix0, -0.05, iz0, ix1, 0.02, iz1), colour: tall ? STONE : FLOOR_TILES, solid: false, drawn: true });
  // roof over everything: a thin light ceiling underneath, roof colour on top
  // (the ceiling's hidden top stays well below the roof's, so they never flicker)
  parts.push({ b: box(spec.x0, h - 0.3, spec.z0, spec.x1, h - 0.24, spec.z1), colour: SLAB_COLOUR, solid: true, drawn: !roomed });
  if (roomed) parts.push({ b: box(spec.x0 + 0.02, h - 0.3, spec.z0 + 0.02, spec.x1 - 0.02, h - 0.02, spec.z1 - 0.02), colour: SLAB_COLOUR, solid: false, drawn: false, shade: true });
  parts.push({ b: box(spec.x0, h - 0.24, spec.z0, spec.x1, h, spec.z1), colour: roomed ? spec.colour : spec.roof, solid: true, drawn: true });
  if (!tall && !roomed) flatTop(out, spec, h);
  if (tall) {
    // the church: a dome over the middle of the nave, and a tall minaret on the roof's front corner
    dressings(out, spec, h - 0.8, [h - 0.62]);
    churchDome(out, (spec.x0 + spec.x1) / 2, (spec.z0 + spec.z1) / 2, h, 3.4, spec.colour, CHURCH_DOME);
    const [mx, mz] = minaretSpot(spec);
    minaret(out, mx, mz, h, spec.colour, CHURCH_DOME, HOUSE_COLOURS.dressed);
  } else if (house) {
    dressHouse(out, spec, seen, house);
    houseTop(out, spec);
  } else {
    roofClutter(out, spec, spec.x0, spec.z0, spec.x1, spec.z1, h, houseRandom(spec.id), spec.colour);
  }
}

/** The walkable middle of a flat roof: pale concrete inside a rim of tiles. */
function flatTop(out: Built, spec: BuildingSpec, h: number): void {
  const rim = 0.35;
  const [x0, x1, z0, z1] = [spec.x0 + rim, spec.x1 - rim, spec.z0 + rim, spec.z1 - rim];
  addPoly(out, [[x0, h + 0.02, z0], [x1, h + 0.02, z0], [x1, h + 0.02, z1], [x0, h + 0.02, z1]], [0, 1, 0], ROOF_PALE);
}

/**
 * Where the church's minaret stands on its roof, in the building's own
 * coordinates: the front corner on its left (west when it faces the square),
 * in just far enough that its balcony stays over the roof.
 */
export function minaretSpot(spec: BuildingSpec): [number, number] {
  const half = MINARET.balcony + 0.05;
  const front = spec.front === 's' ? spec.z1 - half : spec.front === 'n' ? spec.z0 + half : (spec.z0 + spec.z1) / 2;
  return [spec.x0 + half, front];
}

/** The church dome's pale lead-and-plaster colour. */
export const CHURCH_DOME = 0xd9d4c8;

/** Landings inside the bell tower: height and where the hole's centre is (from the shaft's centre). */
export const TOWER_LANDINGS = [
  { y: 11, dx: -1.6, dz: 1.6 },
  { y: 17, dx: 1.6, dz: -1.6 },
];

/**
 * Bell tower: a hollow shaft. Doors at the bottom on the front and on the
 * side facing the square's centre, wide openings all round the belfry,
 * a bell hanging inside, and a small spire.
 */
function towerParts(spec: BuildingSpec, out: Built): void {
  const t = 0.5;
  const h = height(spec);
  const belfry = { y0: h - 8, y1: h - 2.5, w: 4 };
  const parts = out.parts;
  // the second door faces the middle of the square (world origin)
  const centre = spec.place ? toLocal(placeTurn(spec.place), 0, 0) : { x: 0, z: 0 };
  const sideTowardCentre: Side = centre.x < (spec.x0 + spec.x1) / 2 ? 'w' : 'e';
  for (const side of ['n', 's', 'e', 'w'] as Side[]) {
    const [s0, s1] = wallSpan(spec, side, t);
    const mid = (s0 + s1) / 2;
    const openings: WallOpening[] = [{ s: mid, w: belfry.w, y0: belfry.y0, y1: belfry.y1 }];
    if (side === spec.front || side === sideTowardCentre) openings.push({ s: mid, w: 2.6, y0: 0, y1: 4 });
    // a few slit windows up the shaft
    for (let y = 8; y < belfry.y0 - 3; y += 6) openings.push({ s: mid, w: 0.9, y0: y, y1: y + 1.8 });
    wall(out, spec, side, 0, h - 0.4, t, openings, spec.colour);
    for (const o of openings) openingFrame(out, spec, side, o, t, o.y0 > 0);
  }
  dressings(out, spec, h - 0.5, [6.3, 13.2, 19.2, belfry.y0 - 0.5, belfry.y1 + 0.4]);
  parts.push({ b: box(spec.x0 - 0.3, h - 0.4, spec.z0 - 0.3, spec.x1 + 0.3, h, spec.z1 + 0.3), colour: STONE, solid: true, drawn: true });
  const cx = (spec.x0 + spec.x1) / 2;
  const cz = (spec.z0 + spec.z1) / 2;
  parts.push({ b: box(spec.x0 + t, -0.05, spec.z0 + t, spec.x1 - t, 0.02, spec.z1 - t), colour: STONE, solid: false, drawn: true });
  // two wooden landings in the shaft, holes in opposite corners: zig-zag up to the belfry
  for (const l of TOWER_LANDINGS) {
    const hx = cx + l.dx;
    const hz = cz + l.dz;
    const hole = { s0: hx - 1.5, s1: hx + 1.5, t0: hz - 1.5, t1: hz + 1.5 };
    slab(out, spec.x0 + t, spec.z0 + t, spec.x1 - t, spec.z1 - t, l.y - 0.2, l.y, [hole], LANDING_WOOD);
  }
  // a pointed tile roof with a small stone finial
  const top = hipRoof(out, spec.x0, spec.z0, spec.x1, spec.z1, h, 0.45, 0.8, spec.roof, STONE);
  lathe(out, cx, cz, [[0.3, top - 0.32], [0.3, top - 0.1], [0.16, top], [0.12, top + 0.25], [0.24, top + 0.42], [0.24, top + 0.55], [0, top + 0.8]], STONE, 16);
  // the bell, hanging from a wooden beam; solid as the box it fills
  const lip = belfry.y0 + 1.6;
  parts.push({ b: box(cx - 0.8, lip, cz - 0.8, cx + 0.8, lip + 1.6, cz + 0.8), colour: BELL, solid: true, drawn: false });
  lathe(out, cx, cz, [[0.7, lip + 0.06], [0.8, lip], [0.8, lip + 0.08], [0.66, lip + 0.3], [0.54, lip + 0.6], [0.48, lip + 1], [0.42, lip + 1.25], [0.26, lip + 1.4], [0, lip + 1.44]], BELL, 24);
  lathe(out, cx, cz, [[0, lip - 0.12], [0.11, lip - 0.06], [0.11, lip + 0.06], [0.03, lip + 0.12], [0.03, lip + 1]], HOUSE_COLOURS.iron, 10);
  parts.push({ b: box(cx - 0.12, lip + 1.44, cz - 0.12, cx + 0.12, lip + 1.75, cz + 0.12), colour: LANDING_WOOD, solid: false, drawn: true, detail: true });
  parts.push({ b: box(spec.x0 + t, lip + 1.7, cz - 0.14, spec.x1 - t, lip + 1.98, cz + 0.14), colour: LANDING_WOOD, solid: true, drawn: true });
}

/**
 * Arcade: the ground floor is a covered walkway along the front (columns),
 * with the shop fronts set back; the upper floors are solid.
 */
function arcadeParts(out: Built, spec: BuildingSpec): Part[] {
  const depth = 3.5;
  const col = 0.7;
  const fh = 4.2; // a tall ground floor
  const h = fh + (spec.floors - 1) * spec.floorHeight;
  const parts: Part[] = [];
  const { x0, x1, z0, z1 } = spec;
  // ground floor body, set back from the front
  const back =
    spec.front === 'n'
      ? box(x0, 0, z0 + depth, x1, fh, z1)
      : spec.front === 's'
        ? box(x0, 0, z0, x1, fh, z1 - depth)
        : spec.front === 'w'
          ? box(x0 + depth, 0, z0, x1, fh, z1)
          : box(x0, 0, z0, x1 - depth, fh, z1);
  parts.push({ b: back, colour: spec.colour, solid: true, drawn: true });
  // columns along the front edge
  const alongX = spec.front === 'n' || spec.front === 's';
  const [s0, s1] = alongX ? [x0, x1] : [z0, z1];
  const count = Math.max(2, Math.round((s1 - s0) / 3.8) + 1);
  for (let i = 0; i < count; i++) {
    const s = s0 + col / 2 + ((s1 - s0 - col) * i) / (count - 1);
    let b: AABB;
    if (spec.front === 'n') b = box(s - col / 2, 0, z0, s + col / 2, fh, z0 + col);
    else if (spec.front === 's') b = box(s - col / 2, 0, z1 - col, s + col / 2, fh, z1);
    else if (spec.front === 'w') b = box(x0, 0, s - col / 2, x0 + col, fh, s + col / 2);
    else b = box(x1 - col, 0, s - col / 2, x1, fh, s + col / 2);
    parts.push({ b, colour: STONE, solid: true, drawn: true });
  }
  // upper floors over the walkway, then the roof
  parts.push({ b: box(x0, fh, z0, x1, h - 0.3, z1), colour: spec.colour, solid: true, drawn: true });
  parts.push({ b: box(x0, h - 0.3, z0, x1, h, z1), colour: spec.roof, solid: true, drawn: true });
  flatTop(out, spec, h);
  // rows of arched windows with shutters over the walkway, plainer ones round the other sides
  const shutter = HOUSE_COLOURS.shutter[Math.floor(houseRandom(`${spec.id}/shutter`)() * HOUSE_COLOURS.shutter.length)];
  for (const face of wallFaces(x0, z0, x1, z1)) {
    const n = Math.floor((face.len - 1.4) / 2.7);
    for (let f = 1; f < spec.floors; f++) {
      const y = fh + (f - 1) * spec.floorHeight + 0.85;
      for (let i = 0; i < n; i++) {
        const s = face.len / 2 + (i - (n - 1) / 2) * 2.7;
        if (face.side === spec.front) archedWindow(out, face, s, 1.05, y, 1.95, shutter);
        else casement(out, face, s, 1.1, y + 0.2, 1.35, HOUSE_COLOURS.frame[1]);
      }
    }
    // shops at the back of the walkway: a door and a window under each arch
    if (face.side === spec.front) {
      for (let i = 0; i < count - 1; i++) {
        const s = ((i + 0.5) * face.len) / (count - 1);
        const back = { ...face, at: (a: number, y: number, d: number) => face.at(a, y, d - depth) };
        addPoly(out, [back.at(s - 1.45, 0.02, 0.02), back.at(s - 0.55, 0.02, 0.02), back.at(s - 0.55, 2.45, 0.02), back.at(s - 1.45, 2.45, 0.02)], face.out, HOUSE_COLOURS.door[i % 3], true);
        casement(out, back, s + 0.55, 1.7, 0.75, 1.75, HOUSE_COLOURS.frame[1]);
      }
    }
    // a stone band between the floors
    if (face.side === spec.front) addPoly(out, [face.at(0, fh - 0.12, 0.04), face.at(face.len, fh - 0.12, 0.04), face.at(face.len, fh + 0.14, 0.04), face.at(0, fh + 0.14, 0.04)], face.out, HOUSE_COLOURS.dressed, true);
  }
  return parts;
}

/** Still water in the fountain. */
export const WATER = 0x2c4746;

/**
 * The fountain in the middle of the square: a square basin with a wide rim,
 * a turned pillar and a square bowl on it. Solid as three boxes.
 */
function fountain(out: Built, x: number, z: number): void {
  const [stone, trim] = [SPECIAL_COLOURS.fountain, HOUSE_COLOURS.dressed];
  const half = 3.5;
  const rim = 0.42;
  const solid = (hx: number, hz: number, y0: number, y1: number): void => {
    out.parts.push({ b: box(x - hx, y0, z - hz, x + hx, y1, z + hz), colour: stone, solid: true, drawn: false });
  };
  solid(half, half, 0, 0.7);
  for (const f of wallFaces(x - half, z - half, x + half, z + half)) {
    const quad = (s0: number, s1: number, a: [number, number], b: [number, number], n: number[], c: number): void =>
      addPoly(out, [f.at(s0, a[0], a[1]), f.at(s1, a[0], a[1]), f.at(s1 - Math.max(0, a[1] - b[1]), b[0], b[1]), f.at(s0 + Math.max(0, a[1] - b[1]), b[0], b[1])], n, c);
    const inward = f.out.map((v) => -v);
    quad(0, half * 2, [0, 0], [0.52, 0], f.out, stone);
    // the coping: a little proud of the wall, then down inside to the water
    quad(-0.06, half * 2 + 0.06, [0.52, 0.06], [0.7, 0.06], f.out, trim);
    quad(-0.06, half * 2 + 0.06, [0.52, 0.06], [0.52, 0], [0, -1, 0], trim);
    quad(-0.06, half * 2 + 0.06, [0.7, 0.06], [0.7, -rim], [0, 1, 0], trim);
    addPoly(out, [f.at(rim, 0.5, -rim), f.at(half * 2 - rim, 0.5, -rim), f.at(half * 2 - rim, 0.7, -rim), f.at(rim, 0.7, -rim)], inward, stone);
  }
  const w = half - rim;
  addPoly(out, [[x - w, 0.6, z - w], [x + w, 0.6, z - w], [x + w, 0.6, z + w], [x - w, 0.6, z + w]], [0, 1, 0], WATER);
  // the pillar and the bowl
  solid(0.6, 0.6, 0.7, 2.6);
  solid(1.4, 1.4, 2.6, 2.9);
  lathe(out, x, z, [[0.75, 0.5], [0.75, 0.78], [0.62, 0.86], [0.5, 0.9], [0.4, 1.06], [0.34, 1.4], [0.33, 1.9], [0.4, 2.12], [0.52, 2.2], [0.52, 2.28], [0.44, 2.34], [0.6, 2.5]], trim, 32, false);
  // [half width, height] of the bowl's outline: flaring out, over the rim and down to the water
  const bowl: [number, number][] = [[0.5, 2.46], [0.85, 2.54], [1.22, 2.66], [1.34, 2.74], [1.34, 2.79], [1.4, 2.79], [1.4, 2.9], [1.22, 2.9], [1.18, 2.8]];
  for (const f of wallFaces(x, z, x, z)) {
    for (let i = 0; i + 1 < bowl.length; i++) {
      const [[r0, y0], [r1, y1]] = [bowl[i], bowl[i + 1]];
      const n = [f.out[0] * (y1 - y0), r0 - r1, f.out[2] * (y1 - y0)];
      addPoly(out, [f.at(-r0, y0, r0), f.at(r0, y0, r0), f.at(r1, y1, r1), f.at(-r1, y1, r1)], n, trim);
    }
  }
  addPoly(out, [[x - 1.2, 2.84, z - 1.2], [x + 1.2, 2.84, z - 1.2], [x + 1.2, 2.84, z + 1.2], [x - 1.2, 2.84, z + 1.2]], [0, 1, 0], WATER);
  lathe(out, x, z, [[0.16, 2.84], [0.13, 2.94], [0.09, 3.0], [0.14, 3.08], [0.12, 3.17], [0, 3.22]], trim, 12, false);
}

/** Where along an outside face (see `wallFaces`) a point `s` of the wall's own axis is. */
function alongFace(spec: BuildingSpec, side: Side, s: number): number {
  return side === 's' ? s - spec.x0 : side === 'n' ? spec.x1 - s : side === 'e' ? spec.z1 - s : s - spec.z0;
}

/** Dressed corner stones, long and short in turn, and stone bands round a building (drawn only). */
function dressings(out: Built, spec: BuildingSpec, top: number, bands: number[]): void {
  const C = HOUSE_COLOURS.dressed;
  for (const f of wallFaces(spec.x0, spec.z0, spec.x1, spec.z1)) {
    for (const y of bands) ledge(out, f, -0.09, f.len + 0.09, y, y + 0.26, 0.09, C);
    const h = 0.52;
    for (let k = 0; (k + 1) * h <= top; k++) {
      const w = (k % 2 === 0) === (f.side === 'n' || f.side === 's') ? 0.78 : 0.46;
      for (const [a, b] of [[-0.03, w], [f.len - w, f.len + 0.03]]) {
        addPoly(out, [f.at(a, k * h + 0.015, 0.03), f.at(b, k * h + 0.015, 0.03), f.at(b, (k + 1) * h - 0.015, 0.03), f.at(a, (k + 1) * h - 0.015, 0.03)], f.out, C, true);
      }
    }
  }
}

/** A band of dressed stone round an arched opening, on the outside. */
function archBand(out: Built, spec: BuildingSpec, side: Side, o: WallOpening, width: number, sill: boolean): void {
  const f = wallFaces(spec.x0, spec.z0, spec.x1, spec.z1).find((g) => g.side === side) as Face;
  const mid = alongFace(spec, side, o.s);
  const r = o.w / 2;
  const spring = o.y1 - r;
  const d = 0.07;
  const line = (rad: number): [number, number][] => [[mid + rad, o.y0], ...Array.from({ length: 13 }, (_, i): [number, number] => [mid + rad * Math.cos((Math.PI * i) / 12), spring + rad * Math.sin((Math.PI * i) / 12)]), [mid - rad, o.y0]];
  const [a, b] = [line(r), line(r + width)];
  for (let i = 0; i + 1 < a.length; i++) {
    addPoly(out, [f.at(a[i][0], a[i][1], d), f.at(b[i][0], b[i][1], d), f.at(b[i + 1][0], b[i + 1][1], d), f.at(a[i + 1][0], a[i + 1][1], d)], f.out, HOUSE_COLOURS.dressed, true);
    // its outer edge, back to the wall
    const away = [f.at(b[i][0] - mid, b[i][1] - spring, 0), f.at(0, 0, 0)];
    addPoly(out, [f.at(b[i][0], b[i][1], 0), f.at(b[i + 1][0], b[i + 1][1], 0), f.at(b[i + 1][0], b[i + 1][1], d), f.at(b[i][0], b[i][1], d)], away[0].map((v, k) => v - away[1][k]), HOUSE_COLOURS.dressed, true);
  }
  if (sill) ledge(out, f, mid - r - width - 0.1, mid + r + width + 0.1, o.y0 - 0.2, o.y0, 0.16, HOUSE_COLOURS.dressed);
}

export const PAVING_COLOURS = { square: 0xb0a288, road: 0x7d7a76, street: 0xb3a892, lane: 0xc2b59c, alley: 0xb9ae99 };

/** How far a building's stone base reaches down into the ground (it shows where the ground falls away). */
export const PLINTH_DEPTH = 3;

/**
 * One piece of the town in its own coordinates, and where it stands:
 * a building (turned and raised onto its plot), or the square's paving and
 * props (place null: already in the world).
 */
export interface TownPiece {
  built: Built;
  place: Place | null;
  /** The building it is (none for the square). */
  spec: BuildingSpec | null;
}

/** The whole town as pieces: buildings, props and (not solid) paving. */
export function townPieces(layout: TownLayout): TownPiece[] {
  const pieces: TownPiece[] = [];
  const square = emptyBuilt();
  for (const p of layout.paving) {
    // paving sits just on the ground (drawn only: the ground is what you hit)
    square.parts.push({ b: box(p.x0, -0.05, p.z0, p.x1, p.kind === 'square' ? 0.03 : 0.02, p.z1), colour: PAVING_COLOURS[p.kind], solid: false, drawn: true });
  }
  fountain(square, layout.fountain.x, layout.fountain.z);
  for (const p of layout.props) square.parts.push({ b: box(p.x0, p.y0, p.z0, p.x1, p.y1, p.z1), colour: p.colour, solid: true, drawn: true });
  pieces.push({ built: square, place: null, spec: null });
  for (const b of layout.buildings) {
    const built = buildBuilding(b);
    // a stone base under it, hidden in the ground except where the hillside falls away
    // (over a cellar only its front half: the cellar has walls of its own)
    const back = b.cellar ? b.z0 + CELLAR.depth + 1.5 * CELLAR.wall : b.z0;
    built.parts.push({ b: box(b.x0, -PLINTH_DEPTH, back, b.x1, -0.01, b.z1), colour: STONE, solid: true, drawn: true, covered: true });
    pieces.push({ built, place: b.place ?? null, spec: b });
    if (b.cellar) cellarBase(built, b, b.cellar);
    if (built.rooms) {
      // balconies, the way down to a cellar: they stand outside its walls
      const outside = emptyBuilt();
      houseOutside(outside, new Frame(b), HOUSE_PLANS[b.name], b.floorHeight, built.rooms);
      pieces.push({ built: outside, place: b.place ?? null, spec: null });
    }
  }
  return pieces;
}

/** The stone base round a cellar, as seen from outside (its inside, and what is solid, are in cellarRooms.ts). */
function cellarBase(out: Built, b: BuildingSpec, c: Cellar): void {
  const { x0, x1, z0, z1 } = b;
  const back = z0 + CELLAR.depth + 1.5 * CELLAR.wall;
  const t = CELLAR.wall;
  const { h, rise } = CELLAR.door;
  const w = c.door;
  for (const side of ['L', 'R', 'B'] as const) {
    const s = side === 'B' ? x0 + c.at : z1 - c.at;
    const holes: Rect[] = side === c.side ? [{ s0: s - w / 2, s1: s + w / 2, t0: c.floor, t1: c.floor + h }] : [];
    const outer = side === 'B' ? { s0: x0, s1: x1, t0: -PLINTH_DEPTH, t1: -0.01 } : { s0: z0, s1: back, t0: -PLINTH_DEPTH, t1: -0.01 };
    const [d0, d1] = side === 'B' ? [z0, z0 + t] : side === 'L' ? [x0, x0 + t] : [x1 - t, x1];
    const outward = side === 'R' ? 1 : -1;
    out.walls.push({ s: side === 'B' ? 0 : 2, t: 1, d: side === 'B' ? 2 : 0, outer, holes, d0, d1, colour: STONE, only: outward });
    if (side !== c.side) continue;
    // over the door's curve
    const line = archLine(w, rise, 12);
    const top = c.floor + h;
    const at = (q: number, y: number): number[] => (side === 'B' ? [s + q, y, d0] : [side === 'L' ? d0 : d1, y, s + q]);
    for (let i = 0; i + 1 < line.length; i++) {
      const corner = i < 6 ? -w / 2 : w / 2;
      addPoly(out, [at(corner, top), at(line[i][0], top - rise + line[i][1]), at(line[i + 1][0], top - rise + line[i + 1][1])], side === 'B' ? [0, 0, -1] : [outward, 0, 0], STONE);
    }
  }
}

/** Every box in the town, placed in the world (collision and drawn). */
export function townParts(layout: TownLayout): Part[] {
  return townPieces(layout).flatMap((piece) => piece.built.parts.map((p) => ({ ...p, b: placeBox(p.b, piece.place) })));
}
