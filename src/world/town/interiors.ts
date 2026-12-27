import { type Built, addBox, addPoly } from './built';
import type { Frame } from './frame';
import { FURNITURE, type FurnitureKind } from './furniture';
import type { InteriorKind } from './layout';

/** Inside openings between rooms: round-topped arches (your choice: like the photos, a bit more forgiving than doors). */
export const INSIDE_ARCH = { w: 1.4, h: 2.6 };
/** Partition wall thickness. */
const PARTITION = 0.12;
/** The back room's depth (it holds the stairs). */
const BACK_ROOM = 5.2;
/** Stairs: a straight flight along a side wall, rising towards the front. */
export const STAIR = { length: 4.6, width: 1.1, zoneWidth: 2.6, steps: 16 };

/** Colours used inside buildings (furniture, partitions, stairs). */
export const INTERIOR_COLOURS = {
  plaster: 0xe9e4d8,
  wood: 0x8b6a4a,
  darkWood: 0x5e4632,
  fabric: 0x6f7f95,
  white: 0xe8e6e0,
  metal: 0x9aa0a6,
  crate: 0xa88a5c,
  counter: 0xcdbfa6,
  pew: 0x6b4e35,
  stone: 0xc6baa3,
  bed: 0xd9d3c7,
  red: 0xa0473c,
  stair: 0xb9ad98,
  plant: 0x4f7a3a,
};
const C = INTERIOR_COLOURS;

/** Paint on the inside walls (the pale blue of the photos, cream, green, ochre, rose). */
export const INTERIOR_PAINTS = [0xb7cbd8, 0xeae0c8, 0xc9d4bb, 0xe4cc9e, 0xe3cdc2] as const;

/** The painted ceilings: a coloured band round the room, a thin gold line, a rose in the middle; the moulding under it. */
export const CEILING_PAINT = { band: 0x93a9bd, line: 0xc49a5c, rose: 0xd9c49a, cornice: 0xf0ebe0 };


/** A rectangle in a building's own a/b coordinates. */
export interface LRect {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** A 3D model standing on `rect`, its front facing (da, db). */
interface LModel {
  kind: FurnitureKind;
  rect: LRect;
  y0: number;
  facing: Facing;
  /** Height, if not the model's own. */
  h?: number;
}

type Facing = readonly [number, number];

/** Where an interior's doors and stairs are, worked out once per building. */
export interface InteriorPlan {
  /** Doors' centre across the front (front and back door line up). */
  doorA: number;
  /** Front face of the wall between front and back rooms (no wall in the church). */
  partitionB: number | null;
  wallT: number;
  floors: number;
  floorHeight: number;
  /** Colour the inside walls are painted. */
  paint: number;
}

export function planInterior(f: Frame, kind: InteriorKind, doorA: number, wallT: number, floors: number, floorHeight: number, paint = C.plaster): InteriorPlan {
  const partitionB = kind === 'church' ? null : f.D - wallT - BACK_ROOM - PARTITION;
  return { doorA, partitionB, wallT, floors, floorHeight, paint };
}

/**
 * The stairs from `floor` up to the next one, and the hole above them.
 * They run along the side wall away from the doors, alternating sides on
 * each floor so flights never stack on top of a hole.
 */
export function stairZone(f: Frame, p: InteriorPlan, floor: number): LRect {
  const t = p.wallT;
  const rightFirst = p.doorA < f.W / 2;
  const right = floor % 2 === 0 ? rightFirst : !rightFirst;
  const a0 = right ? f.W - t - STAIR.zoneWidth : t;
  return { a0, a1: a0 + STAIR.zoneWidth, b0: f.D - t - STAIR.length, b1: f.D - t };
}

/** Height of the ceiling over `floor` (under the next floor's slab, or under the roof). */
export function ceilingOver(p: InteriorPlan, floor: number): number {
  return floor < p.floors - 1 ? (floor + 1) * p.floorHeight - 0.25 : p.floors * p.floorHeight - 0.3;
}

/** What stands in the assembly hall (the houses' rooms are built in houseRooms.ts, from housePlans.ts). */
export function buildInterior(out: Built, f: Frame, p: InteriorPlan): void {
  church(out, f, p);
}

const size = (kind: FurnitureKind): readonly number[] => FURNITURE[kind].size;
const shrink = (r: LRect, m: number): LRect => ({ a0: r.a0 + m, a1: r.a1 - m, b0: r.b0 + m, b1: r.b1 - m });
const model = (kind: FurnitureKind, rect: LRect, y0: number, facing: Facing, h?: number): LModel => ({ kind, rect, y0, facing, h });

/** A model in the building: its box in the building's own coordinates, and its turn. */
function placeModel(out: Built, f: Frame, m: LModel, floorY: number): void {
  const h = m.h ?? size(m.kind)[1];
  const { a0, a1, b0, b1 } = m.rect;
  out.models.push({ kind: m.kind, box: f.box(a0, a1, b0, b1, floorY + m.y0, floorY + m.y0 + h), yaw: f.yaw(m.facing[0], m.facing[1]) });
}

/**
 * A chandelier hanging from the ceiling at (a, b), `scale` times its own
 * size, with a painted rose on the ceiling round it. Solid: it hangs well
 * above head height (the bottom is about 2.2 m up in a house).
 */
function chandelier(out: Built, f: Frame, a: number, b: number, ceiling: number, scale: number): void {
  const [w, h, d] = size('chandelier').map((v) => v * scale);
  const r: LRect = { a0: a - w / 2, a1: a + w / 2, b0: b - d / 2, b1: b + d / 2 };
  out.parts.push({ b: f.box(r.a0 + 0.08 * scale, r.a1 - 0.08 * scale, r.b0 + 0.08 * scale, r.b1 - 0.08 * scale, ceiling - h, ceiling), colour: C.metal, solid: true, drawn: true, furniture: true });
  out.models.push({ kind: 'chandelier', box: f.box(r.a0, r.a1, r.b0, r.b1, ceiling - h, ceiling), yaw: f.yaw(0, 1) });
  // the rose: an eight-sided plaster medallion, gold edged
  for (const [radius, colour, dy] of [
    [0.42 * scale, CEILING_PAINT.rose, 0.004],
    [0.3 * scale, CEILING_PAINT.cornice, 0.006],
  ] as const) {
    const pts = Array.from({ length: 8 }, (_, i) => {
      const t = (Math.PI * 2 * (i + 0.5)) / 8;
      return f.local(a + radius * Math.cos(t), b + radius * Math.sin(t), ceiling - dy);
    });
    addPoly(out, pts, [0, -1, 0], colour, true);
  }
}

/** A flat rectangle on the floor at height y (facing up). */
function floorRect(out: Built, f: Frame, r: LRect, y: number, colour: number): void {
  addPoly(out, [f.local(r.a0, r.b0, y), f.local(r.a1, r.b0, y), f.local(r.a1, r.b1, y), f.local(r.a0, r.b1, y)], [0, 1, 0], colour, true);
}

/**
 * Prayer rugs' colours: border, field and the arch at the head, one set per
 * colour (burgundy, brown, green and yellow).
 */
export const PRAYER_RUGS: readonly (readonly [number, number, number])[] = [
  [0xc9a23a, 0x6e1a2a, 0xc9a23a],
  [0x2f5a35, 0x6b4423, 0xc9a23a],
  [0xc9a23a, 0x2f5a35, 0x6e1a2a],
  [0x6e1a2a, 0xc9a23a, 0x2f5a35],
];

/** One prayer rug's size, metres: across and deep (from foot to head). */
const PRAYER_RUG = { w: 0.95, d: 1.3, gap: 0.04 };

/**
 * Rows of prayer rugs filling a floor, each with a border, a field and a
 * pointed arch at its head (towards the back); each row a different colour
 * and the next rug along shifted one colour on (drawn only).
 */
function prayerRugs(out: Built, f: Frame, r: LRect): void {
  const { w, d, gap } = PRAYER_RUG;
  const across = Math.floor((r.a1 - r.a0 + gap) / (w + gap));
  const rows = Math.floor((r.b1 - r.b0 + gap) / (d + gap));
  const a0 = (r.a0 + r.a1) / 2 - (across * (w + gap) - gap) / 2;
  const b0 = r.b1 - (rows * (d + gap) - gap);
  // under the rugs, one big carpet so the gaps between them show colour too
  floorRect(out, f, { a0: a0 - 0.08, a1: a0 + across * (w + gap) - gap + 0.08, b0: b0 - 0.08, b1: r.b1 + 0.08 }, 0.022, PRAYER_RUGS[0][1]);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < across; i++) {
      const [border, field, arch] = PRAYER_RUGS[(i + j) % PRAYER_RUGS.length];
      const rug: LRect = { a0: a0 + i * (w + gap), a1: a0 + i * (w + gap) + w, b0: b0 + j * (d + gap), b1: b0 + j * (d + gap) + d };
      floorRect(out, f, rug, 0.026, border);
      const inner = shrink(rug, 0.08);
      floorRect(out, f, inner, 0.028, field);
      // the arch at the head: a pointed niche shape
      const ca = (inner.a0 + inner.a1) / 2;
      const hw = (inner.a1 - inner.a0) * 0.3;
      const top = inner.b1 - 0.1;
      const shoulder = top - 0.22;
      const foot = top - 0.62;
      const y = 0.03;
      addPoly(out, [f.local(ca - hw, foot, y), f.local(ca + hw, foot, y), f.local(ca + hw, shoulder, y), f.local(ca, top, y), f.local(ca - hw, shoulder, y)], [0, 1, 0], arch, true);
    }
  }
}

/**
 * The meeting hall (it was the church): its floor covered wall to wall in
 * rows of coloured prayer rugs, columns down both sides, chandeliers
 * down the hall and a potted plant in each corner.
 */
function church(out: Built, f: Frame, p: InteriorPlan): void {
  const t = p.wallT;
  const ceiling = p.floors * p.floorHeight - 0.3;
  const d = p.doorA;
  const room: LRect = { a0: t, a1: f.W - t, b0: t, b1: f.D - t };
  const backB = f.D - t;

  // the floor covered in rows of prayer rugs, from near the front door to the back wall
  const hall: LRect = { a0: room.a0 + 0.3, a1: room.a1 - 0.3, b0: t + 0.6, b1: backB - 0.3 };
  prayerRugs(out, f, hall);
  const lastRow = backB - 5.35;
  // potted plants in the four corners, standing on the rugs
  const [pw, , pd] = size('plant');
  for (const a of [room.a0 + 0.35, room.a1 - 0.35 - pw]) {
    for (const [b, facing] of [
      [room.b0 + 0.9, 1],
      [backB - 0.35 - pd, -1],
    ] as const) {
      const s: LRect = { a0: a, a1: a + pw, b0: b, b1: b + pd };
      out.parts.push({ b: f.box(s.a0 + 0.12, s.a1 - 0.12, s.b0 + 0.12, s.b1 - 0.12, 0.03, 0.87), colour: C.plant, solid: true, drawn: true, furniture: true });
      placeModel(out, f, model('plant', s, 0, [0, facing]), 0.03);
    }
  }
  // columns down both sides of the hall, floor to ceiling: a slalom
  for (const a of [d - 7.9, d + 7.9, d - 13.5, d + 13.5]) {
    if (a - 0.35 < room.a0 + 0.5 || a + 0.35 > room.a1 - 0.5) continue;
    for (let b = t + 2.2; b + 0.7 <= backB - 1.0; b += 3.4) {
      addBox(out, f.box(a - 0.35, a + 0.35, b, b + 0.7, 0, ceiling), C.stone);
    }
  }
  // big chandeliers down the nave, high over the aisle
  for (const b of [t + 4.0, (t + 4.0 + lastRow) / 2, lastRow]) chandelier(out, f, d, b, ceiling, 1.8);
}
