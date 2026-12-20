import { archHead } from './arches';
import { type Built, addBox, addPoly, addWall } from './built';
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
  stone: 0xd6cbb6,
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

/** Rugs: border, field and medallion colours. */
export const RUG_COLOURS = { red: 0x7d2a26, navy: 0x2c3550, cream: 0xcdbb98, gold: 0xb08a3e };

/** A rectangle in a building's own a/b coordinates. */
export interface LRect {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

interface LBox extends LRect {
  y0: number;
  y1: number;
  colour: number;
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

/** A piece of furniture: its collision boxes (drawn until its models load), and its models. */
interface Group {
  boxes: LBox[];
  models: LModel[];
}

type Side = 'L' | 'R' | 'F' | 'B';
type Facing = readonly [number, number];

/** The way a piece against wall `side` faces: into the room. */
const AWAY: Record<Side, Facing> = { L: [1, 0], R: [-1, 0], F: [0, 1], B: [0, -1] };

const overlaps = (p: LRect, q: LRect, gap = 0): boolean =>
  p.a0 < q.a1 + gap && q.a0 < p.a1 + gap && p.b0 < q.b1 + gap && q.b0 < p.b1 + gap;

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

/** Rooms, stairs and furniture for one hollow building. */
export function buildInterior(out: Built, f: Frame, kind: InteriorKind, p: InteriorPlan): void {
  if (kind === 'church') {
    church(out, f, p);
    return;
  }
  const t = p.wallT;
  const fh = p.floorHeight;
  const pB = p.partitionB as number;
  for (let floor = 0; floor < p.floors; floor++) {
    const y = floor * fh;
    const top = ceilingOver(p, floor);
    // the wall between the front and back rooms, with an arch in line with the outside doors
    const [d0, d1] = f.rangeB(pB, pB + PARTITION);
    const s0 = f.worldA(p.doorA - INSIDE_ARCH.w / 2);
    const s1 = f.worldA(p.doorA + INSIDE_ARCH.w / 2);
    addWall(out, {
      s: f.aAxis,
      t: 1,
      d: f.bAxis,
      outer: { s0: f.worldA(t), s1: f.worldA(f.W - t), t0: y, t1: top },
      holes: [{ s0, s1, t0: y, t1: y + INSIDE_ARCH.h }],
      d0,
      d1,
      colour: p.paint,
    });
    archHead(out, { s: f.aAxis, d: f.bAxis, d0, d1 }, s0, s1, y + INSIDE_ARCH.h, p.paint);

    // stairs up from this floor
    if (floor < p.floors - 1) {
      const z = stairZone(f, p, floor);
      const right = z.a1 > f.W / 2;
      const fa0 = right ? z.a1 - STAIR.width : z.a0;
      const run = STAIR.length / STAIR.steps;
      const rise = fh / STAIR.steps;
      for (let i = 0; i < STAIR.steps; i++) {
        // lowest step against the back wall, top step level with the floor above
        addBox(out, f.box(fa0, fa0 + STAIR.width, z.b1 - (i + 1) * run, z.b1 - i * run, y, y + (i + 1) * rise), C.stair);
      }
    }

    // what furniture must keep away from on this floor
    const clear: LRect[] = [{ a0: p.doorA - 0.75, a1: p.doorA + 0.75, b0: 0, b1: f.D }];
    if (floor === 0) {
      clear.push({ a0: p.doorA - 1.4, a1: p.doorA + 1.4, b0: 0, b1: t + 1.2 });
      clear.push({ a0: p.doorA - 1.2, a1: p.doorA + 1.2, b0: f.D - t - 1.2, b1: f.D });
    }
    for (const fl of [floor, floor - 1]) {
      if (fl < 0 || fl >= p.floors - 1) continue;
      const z = stairZone(f, p, fl);
      clear.push({ a0: z.a0 - 0.3, a1: z.a1 + 0.3, b0: z.b0 - 0.4, b1: z.b1 });
    }
    const front: LRect = { a0: t, a1: f.W - t, b0: t, b1: pB };
    const back: LRect = { a0: t, a1: f.W - t, b0: pB + PARTITION, b1: f.D - t };
    const fr = new Furnisher(out, f, y, clear);
    if (floor === 0) {
      if (kind === 'house') {
        fr.living(front);
        fr.kitchen(back);
      } else if (kind === 'shop') {
        fr.shop(front);
        fr.store(back);
      } else {
        fr.cafe(front);
        fr.kitchen(back, true);
      }
    } else {
      fr.bedroom(front);
      fr.bathroom(back);
    }

    // the front room's ceiling: a moulding round it, painted, and a chandelier (two in the café)
    paintedCeiling(out, f, front, top);
    const midB = (front.b0 + front.b1) / 2;
    const lamps = kind === 'cafe' && floor === 0 ? [front.a0 + (front.a1 - front.a0) * 0.3, front.a0 + (front.a1 - front.a0) * 0.7] : [(front.a0 + front.a1) / 2];
    for (const a of lamps) chandelier(out, f, a, midB, top, 1);
  }
}

/**
 * Places furniture groups. A group goes in only if it fits inside its room,
 * misses every clear zone (doorways, the walk-through line, the stairs) and
 * misses the furniture already placed; otherwise the next spot is tried.
 */
class Furnisher {
  private readonly placed: LRect[] = [];

  constructor(
    private readonly out: Built,
    private readonly f: Frame,
    private readonly floorY: number,
    private readonly clear: LRect[],
  ) {}

  /** Try each candidate group in turn; keep the first that fits. Returns where it went. */
  first(room: LRect, candidates: Group[]): LRect | null {
    for (const g of candidates) {
      const at = this.tryAdd(room, g);
      if (at) return at;
    }
    return null;
  }

  tryAdd(room: LRect, group: Group): LRect | null {
    const rects: LRect[] = [...group.boxes, ...group.models.map((m) => m.rect)];
    const fp: LRect = {
      a0: Math.min(...rects.map((b) => b.a0)),
      a1: Math.max(...rects.map((b) => b.a1)),
      b0: Math.min(...rects.map((b) => b.b0)),
      b1: Math.max(...rects.map((b) => b.b1)),
    };
    const e = 0.02;
    if (fp.a0 < room.a0 + e || fp.a1 > room.a1 - e || fp.b0 < room.b0 + e || fp.b1 > room.b1 - e) return null;
    if (this.clear.some((c) => overlaps(fp, c))) return null;
    if (this.placed.some((c) => overlaps(fp, c, 0.08))) return null;
    this.placed.push(fp);
    const stands = group.models.length > 0;
    for (const b of group.boxes) {
      this.out.parts.push({ b: this.f.box(b.a0, b.a1, b.b0, b.b1, this.floorY + b.y0, this.floorY + b.y1), colour: b.colour, solid: true, drawn: true, furniture: stands || undefined });
    }
    for (const m of group.models) placeModel(this.out, this.f, m, this.floorY);
    return fp;
  }

  // ---- rooms ----

  living(r: LRect): void {
    let sofaSide: Side = 'L';
    for (const side of ['L', 'R'] as const) {
      if (this.first(r, spots(r, side, size('sofa')[0], size('sofa')[2]).map((s) => sofa(s, side)))) {
        sofaSide = side;
        break;
      }
    }
    const [tw, , td] = size('coffeeTable');
    const table = this.first(r, grid(r, tw, td, 0.9).map((g) => ({ boxes: [box(shrink(g, 0.1), 0, 0.45, C.wood)], models: [model('coffeeTable', g, 0, [0, 1])] })));
    if (table) rug(this.out, this.f, clampTo(grow(table, 0.75), shrink(r, 0.15)), this.floorY, RUG_COLOURS.red, RUG_COLOURS.cream, RUG_COLOURS.navy);
    for (const side of [sofaSide === 'L' ? 'R' : 'L'] as const) {
      this.first(r, spots(r, side, size('sideboard')[0], size('sideboard')[2]).map((s) => against('sideboard', s, side)));
    }
    this.first(r, spots(r, 'F', size('armchair')[0], size('armchair')[2], [0.1, 0.9, 0.3, 0.7]).map((s) => armchair(s)));
    this.first(r, spots(r, 'B', size('bookshelf')[0], size('bookshelf')[2], [0.1, 0.9, 0.3, 0.7]).map((s) => against('bookshelf', s, 'B')));
    this.plants(r, 2);
  }

  kitchen(r: LRect, big = false): void {
    for (const side of ['B', 'L', 'R'] as const) {
      this.first(r, spots(r, side, big ? 2.8 : 2.2, 0.6, [0, 1, 0.5, 0.25, 0.75]).map((s) => ({ boxes: [box(s, 0, 0.9, C.counter)], models: [] })));
    }
    if (big) this.first(r, grid(r, 1.6, 0.8, 0.5).map((g) => ({ boxes: [box(g, 0, 0.9, C.counter)], models: [] })));
    else this.first(r, grid(r, size('table')[0], size('table')[2], 0.6).map((g) => diningSet(g)));
    for (const side of ['L', 'R'] as const) {
      if (this.first(r, spots(r, side, size('dresser')[0], size('dresser')[2]).map((s) => against('dresser', s, side)))) break;
    }
    this.plants(r, 1);
  }

  bedroom(r: LRect): void {
    let bedSide: Side | null = null;
    for (const side of ['L', 'R'] as const) {
      const at = this.first(r, spots(r, side, size('bed')[0], size('bed')[2], [0.5, 0.2, 0.8]).map((s) => bed(s, side)));
      if (at) {
        bedSide = side;
        // a bedside table at the head of the bed
        const [nw, , nd] = size('nightstand');
        const b0 = at.b1 + 0.12;
        const a0 = side === 'L' ? at.a0 : at.a1 - nd;
        const ns: LRect = { a0, a1: a0 + nd, b0, b1: b0 + nw };
        this.tryAdd(r, { boxes: [box(ns, 0, 0.62, C.wood)], models: [model('nightstand', ns, 0, AWAY[side])] });
        rug(this.out, this.f, clampTo(grow(at, 0.5), shrink(r, 0.15)), this.floorY, RUG_COLOURS.navy, RUG_COLOURS.gold, RUG_COLOURS.red);
        break;
      }
    }
    this.first(r, spots(r, 'B', size('dresser')[0], size('dresser')[2], [0.1, 0.9, 0.3, 0.7]).map((s) => against('dresser', s, 'B')));
    for (const side of [bedSide === 'L' ? 'R' : 'L', bedSide === 'L' ? 'L' : 'R'] as const) {
      if (this.first(r, spots(r, side, size('desk')[0], size('desk')[2] + 0.55, [0.2, 0.8, 0.5]).map((s) => desk(s, side)))) break;
    }
    this.plants(r, 1);
  }

  bathroom(r: LRect): void {
    const plain = (b: LBox): Group => ({ boxes: [b], models: [] });
    this.first(r, spots(r, 'B', 1.7, 0.75, [0, 1, 0.5]).map((s) => plain(box(s, 0, 0.55, C.white))));
    for (const side of ['L', 'R'] as const) this.first(r, spots(r, side, 0.6, 0.45).map((s) => plain(box(s, 0, 0.85, C.white))));
    this.first(r, spots(r, 'B', 0.4, 0.65, [0.3, 0.7, 0.15, 0.85]).map((s) => plain(box(s, 0, 0.45, C.white))));
  }

  shop(r: LRect): void {
    this.first(r, spots(r, 'F', 1.8, 0.6, [0.15, 0.85, 0.3, 0.7]).map((s) => ({ boxes: [box(s, 0, 1.0, C.counter)], models: [] })));
    // shelf rows running front to back, 1.2 m aisles between them
    const [sw, sh, sd] = size('shopShelf');
    for (let a = r.a0 + 0.9; a + sd <= r.a1 - 0.9; a += 1.7) {
      const b0 = r.b0 + 1.6;
      const n = Math.floor((r.b1 - 1.0 - b0) / sw);
      if (n < 1) continue;
      const row: LRect = { a0: a, a1: a + sd, b0, b1: b0 + n * sw };
      const models = Array.from({ length: n }, (_, i) => model('shopShelf', { a0: a, a1: a + sd, b0: b0 + i * sw, b1: b0 + (i + 1) * sw }, 0, [1, 0]));
      this.tryAdd(r, { boxes: [box(row, 0, sh, C.metal)], models });
    }
    for (const side of ['L', 'R'] as const) {
      const n = Math.max(1, Math.floor((r.b1 - r.b0 - 2.6) / sw));
      this.first(
        r,
        spots(r, side, n * sw, sd).map((s) => ({
          boxes: [box(s, 0, sh, C.metal)],
          models: Array.from({ length: n }, (_, i) => model('shopShelf', { ...s, b0: s.b0 + i * sw, b1: s.b0 + (i + 1) * sw }, 0, AWAY[side])),
        })),
      );
    }
  }

  store(r: LRect): void {
    const [cw, ch, cd] = size('crate');
    let k = 0;
    for (const side of ['B', 'L', 'R'] as const) {
      for (const pos of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
        const s = spots(r, side, cw, cd, [pos])[0];
        const n = 2 + ((k++ * 7) % 4); // stacks of two to five crates
        this.tryAdd(r, { boxes: [box(s, 0, n * ch, C.crate)], models: Array.from({ length: n }, (_, i) => model('crate', s, i * ch, AWAY[side])) });
      }
    }
  }

  cafe(r: LRect): void {
    for (const side of ['L', 'R'] as const) {
      if (this.first(r, spots(r, side, 3.0, 0.6, [0.8, 0.6, 0.4]).map((s) => ({ boxes: [box(s, 0, 1.1, C.counter)], models: [] })))) break;
    }
    // small round tables with a plastic chair each side, as many as fit
    for (let b = r.b0 + 0.5; b + 0.8 <= r.b1 - 0.3; b += 1.75) {
      for (let a = r.a0 + 0.3; a + 2.06 <= r.a1 - 0.3; a += 2.3) this.tryAdd(r, cafeTable(a, b));
    }
    this.plants(r, 2);
  }

  /** Up to `n` potted plants in the room's corners. */
  plants(r: LRect, n: number): void {
    const [pw, , pd] = size('plant');
    let placed = 0;
    for (const side of ['F', 'B'] as const) {
      for (const pos of [0, 1]) {
        if (placed >= n) return;
        const s = spots(r, side, pw, pd, [pos])[0];
        if (this.tryAdd(r, { boxes: [box(shrink(s, 0.12), 0, 0.84, C.plant)], models: [model('plant', s, 0, AWAY[side])] })) placed++;
      }
    }
  }
}

// ---- shapes ----

const size = (kind: FurnitureKind): readonly number[] => FURNITURE[kind].size;
const box = (r: LRect, y0: number, y1: number, colour: number): LBox => ({ ...r, y0, y1, colour });
const shrink = (r: LRect, m: number): LRect => ({ a0: r.a0 + m, a1: r.a1 - m, b0: r.b0 + m, b1: r.b1 - m });
const grow = (r: LRect, m: number): LRect => shrink(r, -m);
const clampTo = (r: LRect, room: LRect): LRect => ({ a0: Math.max(r.a0, room.a0), a1: Math.min(r.a1, room.a1), b0: Math.max(r.b0, room.b0), b1: Math.min(r.b1, room.b1) });
const model = (kind: FurnitureKind, rect: LRect, y0: number, facing: Facing, h?: number): LModel => ({ kind, rect, y0, facing, h });

/** A model in the building: its box in the building's own coordinates, and its turn. */
function placeModel(out: Built, f: Frame, m: LModel, floorY: number): void {
  const h = m.h ?? size(m.kind)[1];
  const { a0, a1, b0, b1 } = m.rect;
  out.models.push({ kind: m.kind, box: f.box(a0, a1, b0, b1, floorY + m.y0, floorY + m.y0 + h), yaw: f.yaw(m.facing[0], m.facing[1]) });
}

/**
 * Footprints against one wall of a room ('L' a0, 'R' a1, 'F' front b0, 'B' back b1):
 * `len` along the wall, `depth` out from it, at fractions `pos` along the wall.
 */
function spots(r: LRect, side: Side, len: number, depth: number, pos = [0.5, 0.25, 0.75, 0.1, 0.9]): LRect[] {
  const along = side === 'L' || side === 'R' ? [r.b0, r.b1] : [r.a0, r.a1];
  return pos.map((p) => {
    const c0 = along[0] + 0.05 + (along[1] - along[0] - 0.1 - len) * p;
    const c1 = c0 + len;
    switch (side) {
      case 'L':
        return { a0: r.a0 + 0.03, a1: r.a0 + 0.03 + depth, b0: c0, b1: c1 };
      case 'R':
        return { a0: r.a1 - 0.03 - depth, a1: r.a1 - 0.03, b0: c0, b1: c1 };
      case 'F':
        return { a0: c0, a1: c1, b0: r.b0 + 0.03, b1: r.b0 + 0.03 + depth };
      default:
        return { a0: c0, a1: c1, b0: r.b1 - 0.03 - depth, b1: r.b1 - 0.03 };
    }
  });
}

/** Free-standing footprints w × d spread over a room, middle first. */
function grid(r: LRect, w: number, d: number, margin: number): LRect[] {
  const out: LRect[] = [];
  for (const fa of [0.5, 0.3, 0.7, 0.15, 0.85]) {
    for (const fb of [0.5, 0.3, 0.7]) {
      const a0 = r.a0 + margin + (r.a1 - r.a0 - 2 * margin - w) * fa;
      const b0 = r.b0 + margin + (r.b1 - r.b0 - 2 * margin - d) * fb;
      out.push({ a0, a1: a0 + w, b0, b1: b0 + d });
    }
  }
  return out;
}

/** A table: top plus four legs, so you can fly underneath. */
function table(r: LRect, h: number, colour: number): LBox[] {
  const l = 0.06;
  return [
    box(r, h - 0.05, h, colour),
    box({ a0: r.a0, a1: r.a0 + l, b0: r.b0, b1: r.b0 + l }, 0, h - 0.05, colour),
    box({ a0: r.a1 - l, a1: r.a1, b0: r.b0, b1: r.b0 + l }, 0, h - 0.05, colour),
    box({ a0: r.a0, a1: r.a0 + l, b0: r.b1 - l, b1: r.b1 }, 0, h - 0.05, colour),
    box({ a0: r.a1 - l, a1: r.a1, b0: r.b1 - l, b1: r.b1 }, 0, h - 0.05, colour),
  ];
}

/** A chair on `seat`, facing (da, db): a seat and a back on the side it faces away from. */
function chair(seat: LRect, facing: Facing, kind: FurnitureKind, colour: number): Group {
  const [, h] = size(kind);
  const t = 0.07;
  const back: LRect =
    facing[0] > 0 ? { ...seat, a1: seat.a0 + t } : facing[0] < 0 ? { ...seat, a0: seat.a1 - t } : facing[1] > 0 ? { ...seat, b1: seat.b0 + t } : { ...seat, b0: seat.b1 - t };
  return { boxes: [box(seat, 0, 0.46, colour), box(back, 0.46, h, colour)], models: [model(kind, seat, 0, facing)] };
}

/** A small round café table with a plastic chair on each side (along a). */
function cafeTable(a: number, b: number): Group {
  const [cw, , cd] = size('plasticChair');
  const [tw, th, td] = size('cafeTable');
  const top: LRect = { a0: a + cw, a1: a + cw + tw, b0: b, b1: b + td };
  const cb0 = b + (td - cd) / 2;
  const left = chair({ a0: a, a1: a + cw, b0: cb0, b1: cb0 + cd }, [1, 0], 'plasticChair', C.white);
  const right = chair({ a0: a + cw + tw, a1: a + 2 * cw + tw, b0: cb0, b1: cb0 + cd }, [-1, 0], 'plasticChair', C.white);
  const pillar: LRect = shrink(top, tw / 2 - 0.14);
  return {
    boxes: [box(top, th - 0.05, th, C.wood), box(pillar, 0, th - 0.05, C.wood), ...left.boxes, ...right.boxes],
    models: [model('cafeTable', top, 0, [0, 1]), ...left.models, ...right.models],
  };
}

/** A table with two chairs along each long side, facing it. */
function diningSet(r: LRect): Group {
  const [cw, , cd] = size('chair');
  const third = (r.a1 - r.a0) / 3;
  const set: Group = { boxes: table(r, size('table')[1], C.wood), models: [model('table', r, 0, [0, 1])] };
  for (const a of [r.a0 + third * 0.75, r.a1 - third * 0.75]) {
    for (const [b0, facing] of [
      [r.b0 - cd + 0.06, [0, 1]],
      [r.b1 - 0.06, [0, -1]],
    ] as const) {
      const c = chair({ a0: a - cw / 2, a1: a + cw / 2, b0, b1: b0 + cd }, facing, 'chair', C.white);
      set.boxes.push(...c.boxes);
      set.models.push(...c.models);
    }
  }
  return set;
}

/** A piece standing against wall `side` (a cupboard, a shelf): one box, one model. */
function against(kind: FurnitureKind, s: LRect, side: Side): Group {
  return { boxes: [box(s, 0, size(kind)[1], C.wood)], models: [model(kind, s, 0, AWAY[side])] };
}

function sofa(s: LRect, side: Side): Group {
  const backA = side === 'L' ? s.a0 : s.a1 - 0.2;
  return {
    boxes: [box(s, 0, 0.45, C.fabric), box({ a0: backA, a1: backA + 0.2, b0: s.b0, b1: s.b1 }, 0.45, 0.8, C.fabric)],
    models: [model('sofa', s, 0, AWAY[side])],
  };
}

function armchair(s: LRect): Group {
  return {
    boxes: [box(s, 0, 0.45, C.red), box({ a0: s.a0, a1: s.a1, b0: s.b0, b1: s.b0 + 0.2 }, 0.45, 1.0, C.red)],
    models: [model('armchair', s, 0, [0, 1])],
  };
}

function bed(s: LRect, side: Side): Group {
  const headA = side === 'L' ? s.a0 : s.a1 - 0.1;
  const footA = side === 'L' ? s.a1 - 0.1 : s.a0;
  return {
    boxes: [
      box(s, 0, 0.6, C.bed),
      box({ a0: headA, a1: headA + 0.1, b0: s.b0, b1: s.b1 }, 0.6, 1.5, C.darkWood),
      box({ a0: footA, a1: footA + 0.1, b0: s.b0, b1: s.b1 }, 0.6, 1.05, C.darkWood),
    ],
    models: [model('bed', s, 0, AWAY[side])],
  };
}

/** A desk against wall `side`, and a chair in front of it facing the wall. */
function desk(s: LRect, side: Side): Group {
  const [dw, dh, dd] = size('desk');
  const [cw, , cd] = size('chair');
  const top: LRect = side === 'L' ? { ...s, a1: s.a0 + dd } : { ...s, a0: s.a1 - dd };
  const mid = (s.b0 + s.b1) / 2;
  const ca0 = side === 'L' ? top.a1 - 0.12 : top.a0 + 0.12 - cd;
  const c = chair({ a0: ca0, a1: ca0 + cd, b0: mid - cw / 2, b1: mid + cw / 2 }, side === 'L' ? [-1, 0] : [1, 0], 'chair', C.white);
  void dw;
  return { boxes: [...table(top, dh, C.wood), ...c.boxes], models: [model('desk', top, 0, AWAY[side]), ...c.models] };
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

/** A flat rectangle on the ceiling at height y (facing down), from a/b corners. */
function ceilingRect(out: Built, f: Frame, r: LRect, y: number, colour: number): void {
  addPoly(out, [f.local(r.a0, r.b0, y), f.local(r.a1, r.b0, y), f.local(r.a1, r.b1, y), f.local(r.a0, r.b1, y)], [0, -1, 0], colour, true);
}

/** A flat rectangle on the floor at height y (facing up). */
function floorRect(out: Built, f: Frame, r: LRect, y: number, colour: number): void {
  addPoly(out, [f.local(r.a0, r.b0, y), f.local(r.a1, r.b0, y), f.local(r.a1, r.b1, y), f.local(r.a0, r.b1, y)], [0, 1, 0], colour, true);
}

/** A ring (the outline of rectangle r, `w` wide) as four strips. */
function ring(r: LRect, w: number): LRect[] {
  return [
    { a0: r.a0, a1: r.a1, b0: r.b0, b1: r.b0 + w },
    { a0: r.a0, a1: r.a1, b0: r.b1 - w, b1: r.b1 },
    { a0: r.a0, a1: r.a0 + w, b0: r.b0 + w, b1: r.b1 - w },
    { a0: r.a1 - w, a1: r.a1, b0: r.b0 + w, b1: r.b1 - w },
  ];
}

/**
 * The room's ceiling decoration: a plaster moulding where the walls meet
 * the ceiling, a painted band a little in from the walls and a thin gold
 * line inside it (drawn only).
 */
function paintedCeiling(out: Built, f: Frame, room: LRect, ceiling: number): void {
  // the moulding: two steps, so it catches the light
  for (const [w, h] of [
    [0.07, 0.16],
    [0.14, 0.07],
  ] as const) {
    for (const s of ring(room, w)) out.parts.push({ b: f.box(s.a0, s.a1, s.b0, s.b1, ceiling - h, ceiling), colour: CEILING_PAINT.cornice, solid: false, drawn: true, detail: true });
  }
  const band = shrink(room, 0.45);
  if (band.a1 - band.a0 < 1.5 || band.b1 - band.b0 < 1.5) return;
  for (const s of ring(band, 0.14)) ceilingRect(out, f, s, ceiling - 0.003, CEILING_PAINT.band);
  for (const s of ring(shrink(band, 0.24), 0.035)) ceilingRect(out, f, s, ceiling - 0.003, CEILING_PAINT.line);
}

/** A rug on the floor: a border, a field and a diamond medallion (drawn only). */
function rug(out: Built, f: Frame, r: LRect, floorY: number, border: number, field: number, medallion: number): void {
  if (r.a1 - r.a0 < 0.8 || r.b1 - r.b0 < 0.8) return;
  floorRect(out, f, r, floorY + 0.026, border);
  const inner = shrink(r, 0.16);
  floorRect(out, f, inner, floorY + 0.028, field);
  const ca = (inner.a0 + inner.a1) / 2;
  const cb = (inner.b0 + inner.b1) / 2;
  const ra = (inner.a1 - inner.a0) * 0.32;
  const rb = (inner.b1 - inner.b0) * 0.32;
  const y = floorY + 0.03;
  addPoly(out, [f.local(ca - ra, cb, y), f.local(ca, cb - rb, y), f.local(ca + ra, cb, y), f.local(ca, cb + rb, y)], [0, 1, 0], medallion, true);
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
 * The church: its floor covered in rows of coloured prayer rugs, columns
 * down both sides, the altar on a step at the back with plants beside it, and
 * chandeliers down the hall.
 */
function church(out: Built, f: Frame, p: InteriorPlan): void {
  const t = p.wallT;
  const ceiling = p.floors * p.floorHeight - 0.3;
  const d = p.doorA;
  const room: LRect = { a0: t, a1: f.W - t, b0: t, b1: f.D - t };
  const backB = f.D - t;

  // altar step across the back, and the altar on it
  const step: LRect = { a0: Math.max(room.a0, d - 4), a1: Math.min(room.a1, d + 4), b0: backB - 3.2, b1: backB };
  addBox(out, f.box(step.a0, step.a1, step.b0, step.b1, 0, 0.4), C.stone);
  addBox(out, f.box(d - 1.0, d + 1.0, backB - 2.4, backB - 1.6, 0.4, 1.4), C.white);
  // plants either side of the altar, on the step
  const [pw, , pd] = size('plant');
  for (const a of [d - 3.0, d + 3.0]) {
    const s: LRect = { a0: a - pw / 2, a1: a + pw / 2, b0: backB - 1.0 - pd, b1: backB - 1.0 };
    if (s.a0 < step.a0 + 0.1 || s.a1 > step.a1 - 0.1) continue;
    out.parts.push({ b: f.box(s.a0 + 0.12, s.a1 - 0.12, s.b0 + 0.12, s.b1 - 0.12, 0.4, 1.24), colour: C.plant, solid: true, drawn: true, furniture: true });
    placeModel(out, f, model('plant', s, 0, [0, -1]), 0.4);
  }

  // the floor covered in rows of prayer rugs, from near the door to the step
  const hall: LRect = { a0: room.a0 + 0.3, a1: room.a1 - 0.3, b0: t + 0.6, b1: step.b0 - 0.15 };
  prayerRugs(out, f, hall);
  const lastRow = hall.b1 - 2;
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
