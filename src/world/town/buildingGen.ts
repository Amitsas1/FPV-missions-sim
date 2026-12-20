import { type AABB, box, toLocal } from '../collision';
import { type Built, type Part, addPoly, addWall, emptyBuilt } from './built';
import { Frame } from './frame';
import { garageParts } from './garage';
import { archHead, stainedGlass } from './arches';
import { type Face, HOUSE_COLOURS, MINARET, churchDome, houseParts, houseRandom, minaret, roofClutter, wallFaces } from './houses';
import { CEILING_PAINT, INTERIOR_PAINTS, buildInterior, planInterior, stairZone } from './interiors';
import type { BuildingSpec, Side, TownLayout } from './layout';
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
export const STONE = 0xd6cbb6;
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
      out.parts.push(...arcadeParts(spec));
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
  addWall(out, { s: alongX ? 0 : 2, t: 1, d: alongX ? 2 : 0, outer, holes, d0, d1, colour, ...(insidePos ? { colour2: inside } : { colour1: inside }) });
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
function openingFrame(out: Built, spec: BuildingSpec, side: Side, o: WallOpening, t: number, sill: boolean): void {
  const face = wallFaces(spec.x0, spec.z0, spec.x1, spec.z1).find((f) => f.side === side) as Face;
  // the face's own s runs from one corner: turn the opening's world position into it
  const s = side === 's' ? o.s - spec.x0 : side === 'n' ? spec.x1 - o.s : side === 'e' ? spec.z1 - o.s : o.s - spec.z0;
  const s0 = s - o.w / 2;
  const s1 = s + o.w / 2;
  const fw = 0.11;
  const strips: [number, number, number, number][] = [
    [s0 - fw, s0, o.y0, o.y1 + fw],
    [s1, s1 + fw, o.y0, o.y1 + fw],
    [s0, s1, o.y1, o.y1 + fw],
  ];
  if (sill) strips.push([s0 - fw, s1 + fw, o.y0 - fw, o.y0]);
  const inward = face.out.map((v) => -v);
  for (const [a, b, y0, y1] of strips) {
    addPoly(out, [face.at(a, y0, 0.03), face.at(b, y0, 0.03), face.at(b, y1, 0.03), face.at(a, y1, 0.03)], face.out, HOUSE_COLOURS.dressed, true);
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
  const t = OPENINGS.wall;
  const [s0, s1] = wallSpan(spec, spec.front, t);
  const cs = centres(s0, s1, spec.floorHeight > 6 ? 4.5 : 3.6);
  const mid = (s0 + s1) / 2;
  const doorAt = cs.reduce((p, c) => (Math.abs(c - mid) < Math.abs(p - mid) ? c : p), cs[0]);
  return new Frame(spec).localA(doorAt);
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
  const glassPick = houseRandom(`${spec.id}/glass`);

  for (const side of sides) {
    const [s0, s1] = wallSpan(spec, side, t);
    const openings: WallOpening[] = [];
    const isDoorSide = side === spec.front || side === opposite[spec.front];
    for (let f = 0; f < spec.floors; f++) {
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
    wall(out, spec, side, 0, h - 0.3, t, openings, spec.colour, paint);
    for (const o of openings) {
      if (tall) {
        // the church: round-topped doors, and round-topped windows of coloured glass
        const aw = archWall(spec, side, t);
        archHead(out, aw, o.s - o.w / 2, o.s + o.w / 2, o.y1, spec.colour);
        if (o.y0 > 0) stainedGlass(out, aw, o.s - o.w / 2, o.s + o.w / 2, o.y0, o.y1, insideSign(side), glassPick);
      } else {
        // open windows and doors you can fly through, with a frame round them
        openingFrame(out, spec, side, o, t, o.y0 % fh > 0.01);
      }
    }
  }

  // rooms, stairs and furniture; each upper floor has a hole over the stairs below it
  const ix0 = spec.x0 + t;
  const ix1 = spec.x1 - t;
  const iz0 = spec.z0 + t;
  const iz1 = spec.z1 - t;
  const plan = planInterior(frame, spec.interior ?? 'house', doorA, t, spec.floors, fh, paint);
  if (spec.interior) buildInterior(out, frame, spec.interior, plan);
  for (let f = 1; f < spec.floors; f++) {
    const y = f * fh;
    const z = stairZone(frame, plan, f - 1);
    const hole = footprint(frame.box(z.a0, z.a1, z.b0, z.b1, 0, 0));
    slab(out, ix0, iz0, ix1, iz1, y - OPENINGS.slab, y, [hole], SLAB_COLOUR, tall ? STONE : FLOOR_TILES_UP);
  }
  // a floor laid inside (drawn only: the ground is what you land on)
  parts.push({ b: box(ix0, -0.05, iz0, ix1, 0.02, iz1), colour: tall ? STONE : FLOOR_TILES, solid: false, drawn: true });
  // roof over everything: a thin light ceiling underneath, roof colour on top
  // (the ceiling's hidden top stays well below the roof's, so they never flicker)
  parts.push({ b: box(spec.x0, h - 0.3, spec.z0, spec.x1, h - 0.24, spec.z1), colour: SLAB_COLOUR, solid: true, drawn: true });
  parts.push({ b: box(spec.x0, h - 0.24, spec.z0, spec.x1, h, spec.z1), colour: spec.roof, solid: true, drawn: true });
  if (tall) {
    // the church: a dome over the middle of the nave, and a tall minaret on the roof's front corner
    churchDome(out, (spec.x0 + spec.x1) / 2, (spec.z0 + spec.z1) / 2, h, 3.4, spec.colour, CHURCH_DOME);
    const [mx, mz] = minaretSpot(spec);
    minaret(out, mx, mz, h, spec.colour, CHURCH_DOME, HOUSE_COLOURS.dressed);
  } else {
    roofClutter(out, spec, spec.x0, spec.z0, spec.x1, spec.z1, h, houseRandom(spec.id), spec.colour);
  }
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
  }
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
  // spire and bell
  parts.push({ b: box(cx - 2, h, cz - 2, cx + 2, h + 2, cz + 2), colour: spec.roof, solid: true, drawn: true });
  parts.push({ b: box(cx - 1, h + 2, cz - 1, cx + 1, h + 4.5, cz + 1), colour: spec.roof, solid: true, drawn: true });
  parts.push({ b: box(cx - 0.8, belfry.y0 + 1.6, cz - 0.8, cx + 0.8, belfry.y0 + 3.2, cz + 0.8), colour: BELL, solid: true, drawn: true });
}

/**
 * Arcade: the ground floor is a covered walkway along the front (columns),
 * with the shop fronts set back; the upper floors are solid.
 */
function arcadeParts(spec: BuildingSpec): Part[] {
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
  return parts;
}

export const PAVING_COLOURS = { square: 0xd3c7b0, road: 0x7d7a76, street: 0xb3a892, lane: 0xc2b59c, alley: 0xb9ae99 };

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
  for (const p of layout.props) square.parts.push({ b: box(p.x0, p.y0, p.z0, p.x1, p.y1, p.z1), colour: p.colour, solid: true, drawn: true });
  pieces.push({ built: square, place: null, spec: null });
  for (const b of layout.buildings) {
    const built = buildBuilding(b);
    // a stone base under it, hidden in the ground except where the hillside falls away
    built.parts.push({ b: box(b.x0, -PLINTH_DEPTH, b.z0, b.x1, -0.01, b.z1), colour: STONE, solid: true, drawn: true });
    pieces.push({ built, place: b.place ?? null, spec: b });
  }
  return pieces;
}

/** Every box in the town, placed in the world (collision and drawn). */
export function townParts(layout: TownLayout): Part[] {
  return townPieces(layout).flatMap((piece) => piece.built.parts.map((p) => ({ ...p, b: placeBox(p.b, piece.place) })));
}
