import { type Built, addBox, addWall } from './built';
import type { Frame } from './frame';
import type { InteriorKind } from './layout';

/** Inside doorways: real size (your choice: realistic indoor flying). */
export const INSIDE_DOOR = { w: 0.9, h: 2.1 };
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
};
const C = INTERIOR_COLOURS;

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
}

export function planInterior(f: Frame, kind: InteriorKind, doorA: number, wallT: number, floors: number, floorHeight: number): InteriorPlan {
  const partitionB = kind === 'church' ? null : f.D - wallT - BACK_ROOM - PARTITION;
  return { doorA, partitionB, wallT, floors, floorHeight };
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
    const top = floor < p.floors - 1 ? (floor + 1) * fh - 0.25 : p.floors * fh - 0.3;
    // the wall between the front and back rooms, with a doorway in line with the outside doors
    addWall(out, {
      s: f.aAxis,
      t: 1,
      d: f.bAxis,
      outer: { s0: f.worldA(t), s1: f.worldA(f.W - t), t0: y, t1: top },
      holes: [{ s0: f.worldA(p.doorA - INSIDE_DOOR.w / 2), s1: f.worldA(p.doorA + INSIDE_DOOR.w / 2), t0: y, t1: y + INSIDE_DOOR.h }],
      d0: f.rangeB(pB, pB + PARTITION)[0],
      d1: f.rangeB(pB, pB + PARTITION)[1],
      colour: C.plaster,
    });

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

  /** Try each candidate group in turn; keep the first that fits. */
  first(room: LRect, candidates: LBox[][]): boolean {
    for (const g of candidates) if (this.tryAdd(room, g)) return true;
    return false;
  }

  tryAdd(room: LRect, group: LBox[]): boolean {
    const fp: LRect = {
      a0: Math.min(...group.map((b) => b.a0)),
      a1: Math.max(...group.map((b) => b.a1)),
      b0: Math.min(...group.map((b) => b.b0)),
      b1: Math.max(...group.map((b) => b.b1)),
    };
    const e = 0.02;
    if (fp.a0 < room.a0 + e || fp.a1 > room.a1 - e || fp.b0 < room.b0 + e || fp.b1 > room.b1 - e) return false;
    if (this.clear.some((c) => overlaps(fp, c))) return false;
    if (this.placed.some((c) => overlaps(fp, c, 0.08))) return false;
    this.placed.push(fp);
    for (const b of group) addBox(this.out, this.f.box(b.a0, b.a1, b.b0, b.b1, this.floorY + b.y0, this.floorY + b.y1), b.colour);
    return true;
  }

  // ---- rooms ----

  living(r: LRect): void {
    for (const side of ['L', 'R'] as const) {
      if (this.first(r, spots(r, side, 2.0, 0.9).map((s) => sofa(s, side)))) break;
    }
    this.first(r, grid(r, 1.1, 0.6, 0.6).map((g) => [box(g, 0, 0.45, C.wood)]));
    for (const side of ['R', 'L'] as const) {
      if (this.first(r, spots(r, side, 1.6, 0.45).map((s) => [box(s, 0, 0.6, C.darkWood)]))) break;
    }
    this.first(r, [...spots(r, 'F', 0.9, 0.9, [0.1, 0.9, 0.3, 0.7])].map((s) => armchair(s)));
    this.first(r, spots(r, 'B', 1.2, 0.35, [0.1, 0.9, 0.3, 0.7]).map((s) => [box(s, 0, 2.0, C.wood)]));
  }

  kitchen(r: LRect, big = false): void {
    for (const side of ['B', 'L', 'R'] as const) {
      this.first(r, spots(r, side, big ? 2.8 : 2.2, 0.6, [0, 1, 0.5, 0.25, 0.75]).map((s) => [box(s, 0, 0.9, C.counter)]));
    }
    if (big) this.first(r, grid(r, 1.6, 0.8, 0.5).map((g) => [box(g, 0, 0.9, C.counter)]));
    else this.first(r, grid(r, 1.4, 0.8, 0.4).map((g) => diningSet(g)));
  }

  bedroom(r: LRect): void {
    for (const side of ['L', 'R'] as const) {
      if (this.first(r, spots(r, side, 1.6, 2.0, [0.5, 0.2, 0.8]).map((s) => bed(s, side)))) break;
    }
    this.first(r, spots(r, 'B', 1.2, 0.6, [0.1, 0.9, 0.3, 0.7]).map((s) => [box(s, 0, 2.0, C.darkWood)]));
    for (const side of ['R', 'L'] as const) {
      if (this.first(r, spots(r, side, 1.2, 0.6, [0.2, 0.8, 0.5]).map((s) => desk(s)))) break;
    }
  }

  bathroom(r: LRect): void {
    this.first(r, spots(r, 'B', 1.7, 0.75, [0, 1, 0.5]).map((s) => [box(s, 0, 0.55, C.white)]));
    for (const side of ['L', 'R'] as const) this.first(r, spots(r, side, 0.6, 0.45).map((s) => [box(s, 0, 0.85, C.white)]));
    this.first(r, spots(r, 'B', 0.4, 0.65, [0.3, 0.7, 0.15, 0.85]).map((s) => [box(s, 0, 0.45, C.white)]));
  }

  shop(r: LRect): void {
    this.first(r, spots(r, 'F', 1.8, 0.6, [0.15, 0.85, 0.3, 0.7]).map((s) => [box(s, 0, 1.0, C.counter)]));
    // shelf rows running front to back, 1.2 m aisles between them
    for (let a = r.a0 + 0.9; a + 0.5 <= r.a1 - 0.9; a += 1.7) {
      this.tryAdd(r, [{ a0: a, a1: a + 0.5, b0: r.b0 + 1.6, b1: r.b1 - 1.0, y0: 0, y1: 1.8, colour: C.wood }]);
    }
    for (const side of ['L', 'R'] as const) {
      this.first(r, spots(r, side, Math.max(1, r.b1 - r.b0 - 2.6), 0.4).map((s) => [box(s, 0, 2.0, C.darkWood)]));
    }
  }

  store(r: LRect): void {
    for (const side of ['B', 'L', 'R'] as const) {
      for (const pos of [0, 0.25, 0.5, 0.75, 1]) {
        const s = spots(r, side, 1.0, 1.0, [pos])[0];
        const tall = (pos * 4 + side.charCodeAt(0)) % 2 === 0;
        this.tryAdd(r, tall ? [box(s, 0, 1.0, C.crate), box(shrink(s, 0.05), 1.0, 2.0, C.crate)] : [box(s, 0, 1.0, C.crate)]);
      }
    }
  }

  cafe(r: LRect): void {
    for (const side of ['L', 'R'] as const) {
      if (this.first(r, spots(r, side, 3.0, 0.6, [0.8, 0.6, 0.4]).map((s) => [box(s, 0, 1.1, C.counter)]))) break;
    }
    // small tables with a chair each side, as many as fit
    for (let b = r.b0 + 1.0; b + 0.7 <= r.b1 - 0.5; b += 1.7) {
      for (let a = r.a0 + 0.6; a + 1.7 <= r.a1 - 0.4; a += 2.0) this.tryAdd(r, cafeTable(a, b));
    }
  }
}

// ---- shapes ----

const box = (r: LRect, y0: number, y1: number, colour: number): LBox => ({ ...r, y0, y1, colour });
const shrink = (r: LRect, m: number): LRect => ({ a0: r.a0 + m, a1: r.a1 - m, b0: r.b0 + m, b1: r.b1 - m });

/**
 * Footprints against one wall of a room ('L' a0, 'R' a1, 'F' front b0, 'B' back b1):
 * `len` along the wall, `depth` out from it, at fractions `pos` along the wall.
 */
function spots(r: LRect, side: 'L' | 'R' | 'F' | 'B', len: number, depth: number, pos = [0.5, 0.25, 0.75, 0.1, 0.9]): LRect[] {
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
  const l = 0.05;
  return [
    box(r, h - 0.04, h, colour),
    box({ a0: r.a0, a1: r.a0 + l, b0: r.b0, b1: r.b0 + l }, 0, h - 0.04, colour),
    box({ a0: r.a1 - l, a1: r.a1, b0: r.b0, b1: r.b0 + l }, 0, h - 0.04, colour),
    box({ a0: r.a0, a1: r.a0 + l, b0: r.b1 - l, b1: r.b1 }, 0, h - 0.04, colour),
    box({ a0: r.a1 - l, a1: r.a1, b0: r.b1 - l, b1: r.b1 }, 0, h - 0.04, colour),
  ];
}

/** A chair at (a, b), its back on the side facing away from `towards` (+1 / -1 along a). */
function chairA(a: number, b: number, towards: 1 | -1): LBox[] {
  const s = 0.42;
  const seat = { a0: a - s / 2, a1: a + s / 2, b0: b - s / 2, b1: b + s / 2 };
  const backA = towards > 0 ? seat.a0 : seat.a1 - 0.06;
  return [box(seat, 0, 0.46, C.darkWood), box({ a0: backA, a1: backA + 0.06, b0: seat.b0, b1: seat.b1 }, 0.46, 0.92, C.darkWood)];
}

function cafeTable(a: number, b: number): LBox[] {
  const top = { a0: a + 0.5, a1: a + 1.2, b0: b, b1: b + 0.7 };
  return [...table(top, 0.75, C.wood), ...chairA(a + 0.24, b + 0.35, 1), ...chairA(a + 1.46, b + 0.35, -1)];
}

function diningSet(r: LRect): LBox[] {
  const third = (r.a1 - r.a0) / 3;
  const set = [...table(r, 0.76, C.wood)];
  for (const a of [r.a0 + third * 0.75, r.a1 - third * 0.75]) {
    set.push(box({ a0: a - 0.21, a1: a + 0.21, b0: r.b0 - 0.5, b1: r.b0 - 0.08 }, 0, 0.46, C.darkWood));
    set.push(box({ a0: a - 0.21, a1: a + 0.21, b0: r.b1 + 0.08, b1: r.b1 + 0.5 }, 0, 0.46, C.darkWood));
  }
  return set;
}

function sofa(s: LRect, side: 'L' | 'R'): LBox[] {
  const backA = side === 'L' ? s.a0 : s.a1 - 0.2;
  return [box(s, 0, 0.45, C.fabric), box({ a0: backA, a1: backA + 0.2, b0: s.b0, b1: s.b1 }, 0.45, 0.85, C.fabric)];
}

function armchair(s: LRect): LBox[] {
  return [box(s, 0, 0.45, C.red), box({ a0: s.a0, a1: s.a1, b0: s.b0, b1: s.b0 + 0.2 }, 0.45, 0.85, C.red)];
}

function bed(s: LRect, side: 'L' | 'R'): LBox[] {
  const headA = side === 'L' ? s.a0 : s.a1 - 0.08;
  return [box(s, 0, 0.55, C.bed), box({ a0: headA, a1: headA + 0.08, b0: s.b0, b1: s.b1 }, 0.55, 1.05, C.darkWood)];
}

function desk(s: LRect): LBox[] {
  return table(s, 0.75, C.wood);
}

/** The church: pews either side of the aisle, columns down both sides, altar on a step at the back. */
function church(out: Built, f: Frame, p: InteriorPlan): void {
  const t = p.wallT;
  const ceiling = p.floors * p.floorHeight - 0.3;
  const d = p.doorA;
  const room: LRect = { a0: t, a1: f.W - t, b0: t, b1: f.D - t };
  const backB = f.D - t;

  // altar step across the back, and the altar on it
  addBox(out, f.box(Math.max(room.a0, d - 4), Math.min(room.a1, d + 4), backB - 3.2, backB, 0, 0.4), C.stone);
  addBox(out, f.box(d - 1.0, d + 1.0, backB - 2.4, backB - 1.6, 0.4, 1.4), C.white);

  // pews: a seat and a backrest, rows from near the door to the altar step
  for (let b = t + 3.0; b + 0.5 <= backB - 4.5; b += 1.1) {
    for (const [a0, a1] of [
      [Math.max(room.a0 + 1.0, d - 7.2), d - 1.2],
      [d + 1.2, Math.min(room.a1 - 1.0, d + 7.2)],
    ]) {
      if (a1 - a0 < 1) continue;
      addBox(out, f.box(a0, a1, b, b + 0.45, 0, 0.45), C.pew);
      addBox(out, f.box(a0, a1, b + 0.45, b + 0.53, 0, 0.95), C.pew);
    }
  }
  // columns down both sides of the pews, floor to ceiling: a slalom
  for (const a of [d - 7.9, d + 7.9, d - 13.5, d + 13.5]) {
    if (a - 0.35 < room.a0 + 0.5 || a + 0.35 > room.a1 - 0.5) continue;
    for (let b = t + 2.2; b + 0.7 <= backB - 1.0; b += 3.4) {
      addBox(out, f.box(a - 0.35, a + 0.35, b, b + 0.7, 0, ceiling), C.stone);
    }
  }
}
