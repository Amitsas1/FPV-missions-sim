import { Frame } from './frame';
import type { FurnitureKind } from './furniture';
import { type Item, type Lamp, type RoomLook, type Storey, GLAZED, LIME, MARBLE, RAW, TERRAZZO, TILES, across, arch, oil, open, paint, picture } from './housePlans';
import type { ShellOpening } from './houseRooms';
import { upperFloor } from './houses';
import type { BuildingSpec } from './layout';
import type { Rect } from './rects';
import type { Wall } from './roomKit';
import { type Finish, finish } from './rooms';

/**
 * The ordinary houses of the village with a room or two standing open: each
 * lightly furnished, round a bed or a table, with a way in and (nearly
 * always) another way out. openHouse.ts builds them.
 *
 * Metres, as in housePlans.ts, but on the walls of the room's own floor (a
 * top floor may be stepped back) and with heights from that floor. An
 * outside wall is 0.3 thick, so a room that reaches one starts there. They are
 * written to the centimetre; `openRooms` fits them to the house exactly. What a
 * house had along the walls of its room (houses.ts) makes way for the room's
 * own openings; keep its other walls clear of the windows beside it.
 */
export interface OpenRoom extends Storey {
  floor: number;
  /** Inside its walls: s along a, t along b. */
  area: Rect;
  openings: ShellOpening[];
  joinery?: Finish;
  timber?: Finish;
}

type Name = Item[0];
/** How big things are made: across, front to back, high. */
const SIZE: Partial<Record<Name, readonly [number, number, number]>> = {
  'seats/ironBed': [1.6, 2.05, 1.15], 'seats/walnutBed': [1.6, 2.05, 1.15], 'seats/plainBed': [1.6, 2.05, 1.15], 'seats/guestBed': [1.95, 0.9, 0.8], 'seats/cot': [1.27, 0.7, 0.95],
  'seats/diwan': [3.2, 0.75, 0.78], 'seats/settee': [1.6, 0.68, 0.85], 'seats/teakSeat': [1.75, 0.7, 0.78], 'seats/caneChair': [0.45, 0.45, 0.88], 'seats/stool': [0.35, 0.35, 0.65],
  'wood/diningTable': [1.6, 0.85, 0.76], 'wood/kitchenTable': [1.6, 0.85, 0.76], 'wood/octagonTable': [0.5, 0.5, 0.5], 'wood/lowTable': [1.1, 0.6, 0.45], 'wood/frettedTable': [1.1, 0.6, 0.45], 'wood/desk': [1.1, 0.55, 0.75], 'wood/sewingMachine': [1, 0.5, 0.98],
  'wood/wardrobe': [1.6, 0.6, 2.1], 'wood/chest': [1.2, 0.48, 0.85], 'wood/bridalChest': [1.15, 0.5, 0.6], 'wood/bookcase': [1.2, 0.32, 2.05], 'wood/plateDresser': [1.2, 0.48, 2], 'wood/radiogram': [0.9, 0.5, 0.9],
  'cafe/marbleTable': [0.7, 0.7, 0.74], 'cafe/cardTable': [0.75, 0.75, 0.74], 'cafe/waterPipe': [0.3, 0.3, 0.85],
  'kitchen/cooker': [0.6, 0.6, 0.9], 'kitchen/fridge': [0.6, 0.63, 1.75], 'kitchen/units': [2.05, 0.6, 0.9],
  'works/formicaTable': [0.7, 0.7, 0.75], 'works/workbench': [1.6, 0.65, 0.88], 'works/trestle': [1.4, 0.6, 0.8], 'works/blockStack': [1.2, 0.6, 1], 'works/sandHeap': [1.2, 1, 0.35], 'works/woodStack': [2.2, 0.4, 1.2], 'works/tileBoxes': [0.7, 0.5, 0.6], 'works/aLadder': [0.7, 0.9, 1.9], 'works/demijohns': [1.4, 0.45, 0.6], 'works/oilTins': [0.8, 0.45, 0.7], 'works/sacks': [1, 0.66, 0.6],
  'grocer/cartons': [1, 0.7, 0.9], 'grocer/storeShelves': [1.4, 0.4, 2],
  chair: [0.43, 0.52, 0.96], armchair: [0.85, 0.78, 1.05], plasticChair: [0.63, 0.62, 0.88], nightstand: [0.5, 0.5, 0.62], sideboard: [1.2, 0.6, 1.18], plant: [0.7, 0.66, 0.84], cementBag: [0.7, 0.46, 0.18],
};

interface More {
  kind?: number;
  turn?: number;
  y?: number;
  /** Off its wall, metres. */
  gap?: number;
  /** Not as wide as usual. */
  w?: number;
}

/** Places things in a room. */
class Placer {
  /** `line`: how high the darker paint goes, if there is any. */
  constructor(private readonly area: Rect, private readonly line = 0) {}

  /** With its back to a wall, its middle at `s` along it. */
  by(back: Wall, s: number, name: `${string}/${string}` | FurnitureKind, more: More = {}): Item {
    const [, d] = this.size(name);
    const { gap = 0.03 } = more;
    const { s0, s1, t0, t1 } = this.area;
    const from = { F: t0 + gap + d / 2, B: t1 - gap - d / 2, L: s0 + gap + d / 2, R: s1 - gap - d / 2 }[back];
    return back === 'F' || back === 'B' ? this.at(s, from, name, back, more) : this.at(from, s, name, back, more);
  }

  /** Its middle at (a, b), with its back towards this wall. */
  at(a: number, b: number, name: `${string}/${string}` | FurnitureKind, back: Wall = 'F', { kind, turn, y, w: wide }: More = {}): Item {
    const [w0, d, h] = this.size(name);
    const w = wide ?? w0;
    const [p, q] = back === 'F' || back === 'B' ? [w / 2, d / 2] : [d / 2, w / 2];
    const more = { ...(kind === undefined ? {} : { kind }), ...(turn === undefined ? {} : { turn }), ...(y === undefined ? {} : { y }) };
    return [name, a - p, a + p, b - q, b + q, h, back, more];
  }

  /** A bed with its head to a wall, and a cabinet with a lamp on it at one side (or both). */
  bed(back: Wall, s: number, name: 'seats/ironBed' | 'seats/walnutBed' | 'seats/plainBed', sides: readonly (-1 | 1)[], kind = 0): Item[] {
    const beside = sides.flatMap((e) => [this.by(back, s + e * 1.1, 'nightstand'), this.lamp(back, s + e * 1.1, kind)]);
    return [this.by(back, s, name, { gap: 0.05, kind: name === 'seats/plainBed' ? kind % 2 : 0 }), ...beside];
  }

  private lamp(back: Wall, s: number, kind: number): Item {
    const { s0, s1, t0, t1 } = this.area;
    const r = 0.22;
    const d = 0.28;
    const [a, b] = { F: [s, t0 + d], B: [s, t1 - d], L: [s0 + d, s], R: [s1 - d, s] }[back];
    return ['wood/bedside', a - r, a + r, b - r, b + r, 0.38, back, { y: 0.62, kind: kind % 3 }];
  }

  /** A table with chairs drawn up to it: how many along each long side, and at the ends. */
  table(a: number, b: number, name: 'wood/diningTable' | 'wood/kitchenTable', long: 'a' | 'b', chairs: readonly [low: number, high: number, start: number, end: number], chair: 'chair' | 'seats/caneChair' = 'chair', kind?: number): Item[] {
    const [w, d] = this.size(name);
    const tuck = chair === 'chair' ? 0.1 : 0.06;
    const deep = this.size(chair)[1];
    const set: Item[] = [this.at(a, b, name, long === 'a' ? 'F' : 'L', { kind })];
    const seat = (along: number, off: number, back: Wall): void => {
      set.push(long === 'a' ? this.at(a + along, b + off, chair, back) : this.at(a + off, b + along, chair, back));
    };
    const row = (n: number, i: number): number => (n === 1 ? 0 : (i - (n - 1) / 2) * (w / n) * 0.92);
    const out = d / 2 + deep / 2 - tuck;
    for (let i = 0; i < chairs[0]; i++) seat(row(chairs[0], i), -out, long === 'a' ? 'F' : 'L');
    for (let i = 0; i < chairs[1]; i++) seat(row(chairs[1], i), out, long === 'a' ? 'B' : 'R');
    const end = w / 2 + deep / 2 - tuck;
    if (chairs[2]) seat(-end, 0, long === 'a' ? 'L' : 'F');
    if (chairs[3]) seat(end, 0, long === 'a' ? 'R' : 'B');
    return set;
  }

  /** On a wall: its middle at `s` and `y` up. A picture hangs clear of the line of the darker paint. */
  pic(back: Wall, s: number, y: number, w: number, h: number, kind: number, name?: Name, d?: number): Item {
    const at = { F: this.area.t0, B: this.area.t1, L: this.area.s0, R: this.area.s1 }[back];
    return picture(back, at, s, name ? y - h / 2 : Math.max(y - h / 2, this.line + 0.12), w, h, kind, name, d);
  }

  /** A carpet, `w` along a and `d` along b. */
  rug(a: number, b: number, w: number, d: number, kind = 0): Item {
    return ['seats/rug', a - w / 2, a + w / 2, b - d / 2, b + d / 2, 0.012, 'L', { kind }];
  }

  private size(name: Name): readonly [number, number, number] {
    const s = SIZE[name];
    if (!s) throw new Error(`how big is ${name}?`);
    return s;
  }
}

type Look = Omit<RoomLook, 'in'>;

/** A room as it is written down here, before it is fitted to its house. */
interface RoomPlan {
  floor: number;
  /** With the inside faces of the house's far walls at W and D on its floor. */
  fit(W: number, D: number): OpenRoom;
}

/** A room between a0, a1, b0 and b1. */
function room(floor: number, at: readonly [number, number, number, number], look: Look, openings: ShellOpening[], put: (p: Placer) => (Item | Item[])[], lamps: Lamp[], more: Partial<OpenRoom> = {}): RoomPlan {
  return {
    floor,
    fit(W, D) {
      const snap = (v: number, to: number): number => (Math.abs(v - to) < 0.02 ? to : v);
      const [s0, s1, t0, t1] = [at[0], snap(at[1], W), at[2], snap(at[3], D)];
      const walls = more.walls?.map((w) => ({ ...w, to: snap(w.to, w.along === 'a' ? s1 : t1) }));
      return fitted(floor, { s0, s1, t0, t1 }, look, openings, put, lamps, { ...more, ...(walls ? { walls } : {}) });
    },
  };
}

function fitted(floor: number, area: Rect, look: Look, openings: ShellOpening[], put: (p: Placer) => (Item | Item[])[], lamps: Lamp[], more: Partial<OpenRoom>): OpenRoom {
  const { s0, s1, t0, t1 } = area;
  const items = put(new Placer(area, Math.max(...[look, ...(more.rooms ?? [])].map((r) => r.dado?.[0] ?? 0)))).flatMap((i) => (typeof i[0] === 'string' ? [i as Item] : (i as Item[])));
  return { floor, area, walls: [], rooms: [{ in: [(s0 + s1) / 2, (t0 + t1) / 2], ...look }], items, lamps, openings, ...more };
}

// ---- openings ----
const door = (s: number, w = 1.6, h = 2.35): ShellOpening => open('F', s, w, 0, h, 'door');
const archDoor = (s: number, w = 1.5, h = 2.65): ShellOpening => open('F', s, w, 0, h, 'door', w / 2);
/** A glazed door, to a balcony or the garden. */
const glassDoor = (s: number, w = 1.7, h = 2.35): ShellOpening => open('F', s, w, 0, h, 'balcony');
const win = (wall: Wall, s: number, w = 1.4, sill = 0.95, h = 1.45): ShellOpening => open(wall, s, w, sill, sill + h, 'window');
const archWin = (wall: Wall, s: number, w = 1.2, sill = 0.8, top = 2.55): ShellOpening => open(wall, s, w, sill, top, 'window', w / 2);
/** The three arches of an old front: the way out to the balcony between two windows. */
const triple = (s: number): ShellOpening[] => [archWin('F', s - 1.3, 1.05, 0.7, 2.65), open('F', s, 1.05, 0, 2.65, 'balcony', 0.525), archWin('F', s + 1.3, 1.05, 0.7, 2.65)];
/** A door to the rest of the house, shut. */
const shut = (wall: Wall, s: number): ShellOpening => open(wall, s, 0.86, 0, 2.08, 'closed');

// ---- looks ----
const FLAGS = finish('flags', 0xefe4d0);
const CEMENT = finish('lime', 0xa39d93);
const look = (walls: number, floor: Finish, more: Partial<Look> = {}): Look => ({ walls: paint(walls), floor, skirting: 'stone', cornice: 'small', ...more });
const OLD: Look = { walls: LIME, floor: FLAGS, skirting: 'none', cornice: 'none' };
const SITE: Look = { walls: RAW, floor: CEMENT, skirting: 'none', cornice: 'none', ceiling: RAW };

/** The houses with rooms standing open, by the building's id (layout.ts). */
const PLANS: Readonly<Record<string, readonly RoomPlan[]>> = {
  // ---- round the square ----
  h6: [
    room(0, [4.5, 10.7, 0.3, 5.0], look(0xe6d3a8, TILES, { dado: [1.2, oil(0xb98f62)], cornice: 'deep' }), [door(5.5), win('F', 8.5), win('R', 2.9, 1.5), shut('B', 5.6)],
      (p) => [p.table(8.0, 3.35, 'wood/diningTable', 'a', [2, 2, 0, 0]), p.by('B', 7.9, 'sideboard'), p.by('R', 4.35, 'plant'), p.rug(8.0, 3.3, 2.9, 2.0), p.pic('B', 9.6, 1.5, 0.75, 0.55, 2), p.pic('L', 2.6, 1.55, 0.6, 0.8, 5), p.pic('B', 7.9, 1.75, 0.35, 0.7, 0, 'wood/wallClock', 0.1)],
      [['pendant', 8.0, 3.35]]),
  ],
  h8: [
    room(0, [0.3, 7.1, 0.3, 5.0], look(0xc9d2bd, TERRAZZO, { dado: [1.25, oil(0x7f9276)] }), [door(6.0), win('F', 2.67), win('L', 2.9, 1.5), shut('B', 6.2)],
      (p) => [p.by('B', 3.4, 'seats/diwan', { kind: 1 }), p.at(3.4, 3.35, 'wood/frettedTable', 'B'), p.by('F', 4.4, 'seats/settee', { kind: 1, w: 0.75 }), p.by('L', 4.55, 'plant'), p.rug(3.4, 3.2, 3.0, 1.9, 1), p.pic('B', 2.6, 1.5, 0.6, 0.45, 1), p.pic('B', 3.6, 1.45, 0.45, 0.55, 4), p.pic('R', 2.8, 1.5, 0.75, 0.55, 6)],
      [['pendant', 3.4, 2.7]]),
    room(1, [0.3, 7.3, 0.3, 5.1], look(0xc3d2d6, MARBLE, { cornice: 'deep', skirting: 'wood' }), [glassDoor(6.0, 1.8), win('F', 2.67), win('L', 2.9, 1.5), shut('B', 6.4)],
      (p) => [p.bed('B', 2.7, 'seats/ironBed', [-1, 1]), p.by('B', 4.9, 'wood/chest'), p.pic('B', 4.9, 1.55, 0.6, 0.45, 7), p.rug(2.7, 2.2, 2.6, 1.4, 3), p.pic('B', 2.7, 1.65, 0.75, 0.55, 3)],
      [['pendant', 3.9, 2.4]]),
  ],
  h7: [
    room(0, [0.3, 4.7, 0.3, 4.8], { ...OLD, floor: TERRAZZO }, [archDoor(2.5), archWin('L', 2.33), shut('B', 3.25)],
      (p) => [p.by('R', 2.0, 'wood/sewingMachine'), p.at(3.62, 2.0, 'chair', 'L'), p.by('B', 1.88, 'works/workbench'), p.by('R', 3.7, 'grocer/storeShelves'), p.by('L', 4.1, 'grocer/cartons', { kind: 1 }), p.pic('B', 1.88, 1.6, 0.6, 0.45, 0)],
      [['pendant', 2.3, 2.6]]),
  ],
  h5: [
    room(1, [0.3, 4.7, 5.7, 9.7], look(0xe9dcc6, TILES, { skirting: 'wood', cornice: 'deep' }), [archWin('L', 7.67), archWin('B', 2.5), shut('F', 3.7)],
      (p) => [p.bed('R', 7.75, 'seats/walnutBed', [1], 2), p.by('F', 1.5, 'wood/wardrobe', { kind: 1, w: 1.3 }), p.by('B', 1.1, 'seats/caneChair', { turn: 0.25, gap: 0.12 }), p.rug(1.6, 7.9, 1.4, 2.0), p.pic('R', 7.75, 1.7, 0.6, 0.45, 7)],
      [['pendant', 2.2, 7.7]]),
  ],
  // ---- the west side ----
  h116: [
    room(1, [0.3, 5.75, 0.3, 4.9], look(0xe3c9b8, TILES, { skirting: 'wood' }), [glassDoor(4.62), win('F', 2.7, 1.2), win('L', 2.55), shut('R', 3.55)],
      (p) => [p.bed('B', 1.75, 'seats/plainBed', [1], 1), p.by('B', 4.2, 'wood/wardrobe', { kind: 2 }), p.rug(1.9, 1.95, 2.4, 1.5, 3), p.pic('B', 1.75, 1.7, 0.75, 0.55, 6), p.pic('R', 2.3, 1.5, 0.5, 0.65, 1)],
      [['pendant', 2.9, 2.3]]),
  ],
  h148: [
    room(1, [0.3, 7.9, 0.3, 4.9], look(0xdfe3d6, MARBLE, { cornice: 'deep', band: true, skirting: 'wood' }), [archWin('F', 2.38, 1.1), ...triple(5.61), archWin('L', 2.59), shut('B', 6.8)],
      (p) => [p.table(2.6, 2.75, 'wood/diningTable', 'a', [2, 2, 0, 0]), p.by('B', 2.4, 'wood/plateDresser'), p.by('B', 4.6, 'seats/settee', { kind: 1 }), p.by('R', 2.9, 'armchair'), p.at(6.0, 3.1, 'wood/octagonTable'), p.rug(5.7, 2.9, 2.6, 1.9), p.pic('B', 4.6, 1.5, 0.9, 0.6, 2), p.pic('R', 3.9, 1.5, 0.5, 0.65, 5)],
      [['chandelier', 5.61, 2.7], ['pendant', 2.6, 2.75]]),
  ],
  h767: [
    room(0, [0.3, 8.34, 4.4, 8.86], { ...OLD, floor: TERRAZZO }, [archWin('L', 6.37, 1.3), archWin('R', 6.37, 1.3), archWin('B', 2.66), archWin('B', 5.98), shut('F', 6.6)],
      (p) => [p.table(4.3, 6.45, 'wood/kitchenTable', 'a', [2, 1, 1, 0], 'seats/caneChair'), p.by('F', 3.6, 'wood/bridalChest'), p.by('F', 1.6, 'works/demijohns'), p.by('B', 4.3, 'seats/guestBed', { kind: 1 }), p.by('R', 8.2, 'works/sacks'), p.pic('F', 4.9, 1.45, 0.6, 0.45, 3)],
      [['pendant', 4.3, 6.45]]),
  ],
  h650: [
    room(0, [0.3, 5.5, 0.3, 4.5], SITE, [door(4.56, 1.5), win('F', 2.7, 1.2), win('L', 2.46)],
      (p) => [p.at(2.6, 2.6, 'works/trestle'), p.by('B', 1.2, 'works/blockStack'), p.by('B', 3.0, 'cementBag'), p.by('B', 3.0, 'cementBag', { y: 0.18 }), p.by('B', 3.8, 'cementBag'), p.by('R', 3.2, 'works/aLadder', { gap: 0.2 }), p.at(2.6, 3.4, 'plasticChair', 'B')],
      [['bare', 2.8, 2.4]]),
  ],
  h119: [
    room(1, [3.6, 11.05, 0.3, 4.3], look(0xe4d6b4, TILES, { dado: [1.2, oil(0x8c9a86)], cornice: 'deep' }), [...triple(5.67), archWin('F', 8.92, 1.1), archWin('R', 2.33), shut('L', 3.2)],
      (p) => [p.by('B', 5.9, 'seats/diwan', { kind: 3 }), p.at(5.8, 2.75, 'wood/lowTable', 'B'), p.by('B', 8.6, 'wood/bookcase'), p.by('B', 9.9, 'wood/radiogram'), p.at(8.6, 2.5, 'armchair', 'R'), p.rug(6.0, 2.6, 3.1, 1.7, 2), p.pic('B', 5.3, 1.5, 0.6, 0.45, 0), p.pic('B', 6.4, 1.5, 0.6, 0.45, 7)],
      [['chandelier', 6.4, 2.2]]),
  ],
  h567: [
    room(0, [3.2, 8.22, 0.3, 4.9], look(0xb9d2ce, TERRAZZO), [door(4.26), win('R', 2.72), shut('B', 4.0)],
      (p) => [p.bed('B', 6.6, 'seats/ironBed', [-1], 1), p.by('F', 6.6, 'wood/chest'), p.by('L', 2.9, 'chair'), p.rug(5.6, 2.1, 1.6, 2.2, 1), p.pic('F', 6.6, 1.5, 0.75, 0.55, 6), p.pic('L', 2.9, 1.5, 0.6, 0.45, 4), p.pic('B', 6.6, 1.7, 0.6, 0.45, 2)],
      [['pendant', 5.7, 2.5]]),
  ],
  h710: [
    room(1, [3.6, 9.03, 0.3, 5.3], look(0xd3d6bf, TERRAZZO, { skirting: 'wood' }), [glassDoor(4.66), win('F', 6.5, 1.2), win('R', 2.8), win('B', 6.5, 1.2)],
      (p) => [p.bed('L', 4.2, 'seats/walnutBed', [-1], 0), p.by('B', 8.2, 'wood/wardrobe', { kind: 3 }), p.by('F', 8.1, 'wood/desk'), p.at(8.1, 1.3, 'chair', 'B'), p.rug(6.9, 3.1, 1.5, 2.2, 3), p.pic('L', 4.2, 1.7, 0.6, 0.45, 6)],
      [['pendant', 6.3, 2.7]]),
  ],
  // ---- the east side ----
  h51: [
    room(0, [3.3, 8.0, 0.3, 8.45], look(0xecdcc4, TILES, { dado: [1.2, oil(0xa3b09a)] }), [door(4.2, 1.5), win('R', 2.69, 1.2), win('R', 6.06), win('B', 5.73), shut('L', 6.3)],
      (p) => [p.by('L', 2.9, 'seats/settee', { kind: 2 }), p.at(6.3, 2.6, 'wood/octagonTable'), p.by('F', 6.9, 'armchair'), p.rug(5.7, 2.6, 2.2, 1.8), p.table(6.0, 6.35, 'wood/kitchenTable', 'b', [1, 1, 0, 0]), p.by('L', 7.7, 'sideboard'), p.pic('L', 2.9, 1.5, 0.75, 0.55, 1), p.pic('L', 5.2, 1.5, 0.45, 0.55, 3)],
      [['pendant', 5.6, 2.4], ['pendant', 6.0, 6.35]],
      {
        walls: [across(4.3, 3.3, 8.0, [arch(5.5, 2.2, 2.55, 0.7)], 0.16)],
        rooms: [{ in: [5, 2], ...look(0xecdcc4, TILES, { dado: [1.2, oil(0xa3b09a)] }) }, { in: [5, 7], ...look(0xe7ebe4, TILES, { dado: [1.2, oil(0xa3b09a)] }) }],
      }),
  ],
  h385: [
    room(1, [0.3, 5.65, 0.3, 5.3], look(0xe8dcc0, TILES, { skirting: 'wood' }), [glassDoor(4.55), win('L', 2.8), win('B', 2.6, 1.3)],
      (p) => [p.bed('R', 4.25, 'seats/plainBed', [-1], 0), p.by('F', 1.6, 'wood/wardrobe', { kind: 2 }), p.by('L', 4.6, 'seats/caneChair', { turn: 0.3, gap: 0.1 }), p.rug(2.4, 3.0, 1.6, 2.3, 1), p.pic('R', 4.25, 1.7, 0.75, 0.55, 5)],
      [['pendant', 2.9, 2.8]]),
  ],
  h88: [
    room(0, [8.6, 14.14, 0.3, 5.2], look(0xd9cfe0, MARBLE, { skirting: 'wood', cornice: 'deep' }), [glassDoor(11.6, 1.9), win('R', 2.81, 1.5), shut('L', 2.2)],
      (p) => [p.bed('B', 11.4, 'seats/plainBed', [-1, 1], 1), p.by('R', 4.6, 'plant'), p.by('L', 3.7, 'wood/chest'), p.rug(11.4, 2.2, 2.6, 1.6, 0), p.pic('B', 11.4, 1.7, 0.9, 0.6, 4), p.pic('L', 3.7, 1.55, 0.6, 0.45, 1)],
      [['pendant', 11.4, 2.3]]),
  ],
  h386: [
    room(1, [3.75, 9.26, 0.3, 4.9], look(0xcfd8de, TERRAZZO, { skirting: 'wood' }), [glassDoor(4.78), win('F', 6.67, 1.2), win('R', 2.65), shut('L', 3.3)],
      (p) => [p.bed('B', 7.6, 'seats/ironBed', [-1], 2), p.by('B', 5.2, 'wood/desk', { kind: 1 }), p.at(5.2, 3.95, 'chair', 'F'), p.by('F', 8.4, 'wood/bridalChest'), p.rug(6.3, 2.3, 2.2, 1.5, 1), p.pic('B', 7.6, 1.7, 0.6, 0.45, 0), p.pic('B', 5.2, 1.4, 0.75, 0.55, 2)],
      [['pendant', 6.4, 2.5]]),
  ],
  h384: [
    room(0, [0.3, 7.27, 0.3, 4.7], look(0xbfd3c4, TILES, { dado: [1.2, oil(0x6f8f80)] }), [door(3.78), win('L', 2.6), win('R', 2.6), shut('B', 5.4)],
      (p) => [p.at(1.9, 3.1, 'cafe/cardTable'), p.at(1.35, 3.1, 'seats/caneChair', 'L', { turn: 0.12 }), p.at(2.45, 3.1, 'seats/caneChair', 'R', { turn: -0.1 }), p.at(1.9, 3.66, 'seats/caneChair', 'B', { turn: 0.08 }), p.by('B', 3.6, 'seats/settee', { kind: 2 }), p.by('R', 4.1, 'wood/radiogram'), p.rug(3.9, 2.4, 2.4, 1.6, 1), p.pic('B', 3.6, 1.5, 0.75, 0.55, 6), p.pic('B', 1.9, 1.5, 0.45, 0.55, 3)],
      [['pendant', 1.9, 3.1], ['pendant', 5.2, 2.4]]),
  ],
  h279: [
    room(0, [4.0, 9.67, 0.3, 4.6], look(0xf0ead8, TERRAZZO, { dado: [1.5, GLAZED], skirting: 'none' }), [door(4.99), win('F', 7.45, 1.3), win('R', 2.46), shut('L', 3.2)],
      (p) => [p.table(7.3, 2.45, 'wood/kitchenTable', 'a', [1, 2, 0, 0], 'seats/caneChair'), p.by('B', 6.4, 'kitchen/units'), p.by('B', 7.8, 'kitchen/cooker'), p.by('B', 8.6, 'kitchen/fridge'), p.pic('B', 6.4, 1.62, 1.1, 0.75, 0, 'kitchen/wallPans', 0.15)],
      [['pendant', 7.3, 2.45]]),
  ],
  h282: [
    room(0, [2.1, 5.95, 0.3, 8.41], SITE, [door(4.97, 1.6), win('F', 2.95, 1.1), win('B', 3.4, 1.5)],
      (p) => [p.by('L', 3.0, 'works/workbench'), p.by('L', 5.4, 'works/blockStack'), p.by('R', 5.0, 'works/woodStack'), p.by('R', 7.4, 'works/sandHeap', { gap: 0.1 }), p.at(3.3, 3.2, 'plasticChair', 'R'), p.by('L', 7.2, 'works/tileBoxes'), p.by('R', 2.6, 'cementBag'), p.by('R', 2.6, 'cementBag', { y: 0.18 })],
      [['bare', 4.0, 2.6], ['bare', 4.0, 6.2]]),
  ],
  // ---- the south side ----
  h198: [
    room(1, [0.3, 7.2, 0.3, 4.3], look(0xc7d6d8, TILES, { cornice: 'deep', band: true }), [...triple(3.75), archWin('L', 2.32), archWin('R', 2.32), shut('B', 6.3)],
      (p) => [p.by('B', 3.4, 'seats/diwan'), p.at(3.4, 2.7, 'wood/frettedTable', 'B'), p.by('B', 1.2, 'cafe/waterPipe', { gap: 0.15 }), p.at(6.4, 1.05, 'armchair', 'R'), p.rug(3.6, 2.4, 3.2, 1.8, 0), p.pic('B', 2.6, 1.5, 0.6, 0.45, 2), p.pic('B', 4.0, 1.5, 0.6, 0.45, 5)],
      [['chandelier', 3.75, 2.2]]),
  ],
  h178: [
    room(0, [4.7, 9.4, 0.3, 9.19], OLD, [archDoor(6.88, 1.6), archWin('B', 5.41), archWin('B', 8.35), shut('L', 2.6)],
      (p) => [p.by('R', 2.6, 'wood/bridalChest'), p.by('L', 4.0, 'works/oilTins'), p.pic('R', 2.6, 1.4, 0.6, 0.45, 7), p.table(7.05, 7.1, 'wood/kitchenTable', 'b', [2, 2, 0, 0], 'seats/caneChair'), p.by('L', 6.4, 'wood/plateDresser'), p.by('R', 6.6, 'seats/teakSeat'), p.by('R', 8.5, 'works/sacks')],
      [['pendant', 7.0, 2.4], ['pendant', 7.05, 7.1]],
      { walls: [across(4.6, 4.7, 9.4, [arch(7.05, 2.4, 2.6, 1.0)], 0.3)], rooms: [{ in: [7, 2], ...OLD }, { in: [7, 7], ...OLD }] }),
  ],
  h381: [
    room(0, [0.3, 5.0, 0.3, 5.0], { ...OLD, floor: TILES }, [archDoor(4.0), archWin('L', 2.91), shut('B', 4.2)],
      (p) => [p.bed('B', 1.6, 'seats/ironBed', [1], 1), p.by('R', 2.35, 'works/formicaTable'), p.at(4.62, 3.02, 'chair', 'B'), p.by('F', 1.9, 'wood/bridalChest'), p.rug(2.5, 2.2, 1.5, 1.6, 4), p.pic('B', 1.6, 1.7, 0.6, 0.45, 3), p.pic('F', 1.9, 1.45, 0.6, 0.45, 6)],
      [['pendant', 2.6, 2.6]]),
  ],
  // ---- up the hill, along the market street ----
  h341: [
    room(1, [0.3, 7.72, 0.3, 4.6], look(0xe9d7c4, TILES, { cornice: 'deep', skirting: 'wood' }), [...triple(4.01), archWin('L', 2.64, 1.1), archWin('R', 2.64, 1.1), shut('B', 6.6)],
      (p) => [p.bed('B', 2.0, 'seats/walnutBed', [1], 2), p.by('B', 4.9, 'wood/wardrobe', { kind: 1, w: 1.3 }), p.at(6.6, 3.3, 'armchair', 'R'), p.rug(3.6, 1.9, 2.6, 1.6, 0), p.pic('B', 2.0, 1.7, 0.75, 0.55, 1)],
      [['chandelier', 4.0, 2.2]]),
  ],
  h225: [
    room(0, [3.9, 9.54, 0.3, 4.9], look(0xe8dcc4, MARBLE, { dado: [1.3, oil(0x6d8f8a)], cornice: 'deep' }), [door(4.92, 1.7), win('F', 7.3, 1.7, 0.8, 1.6), win('R', 2.65), shut('B', 4.8)],
      (p) => [p.at(7.4, 2.7, 'cafe/marbleTable', 'F', { kind: 1 }), p.at(6.85, 2.7, 'seats/caneChair', 'L', { turn: 0.12 }), p.at(7.95, 2.7, 'seats/caneChair', 'R', { turn: -0.2 }), p.at(8.6, 4.2, 'cafe/marbleTable', 'F', { kind: 2 }), p.at(8.05, 4.2, 'seats/caneChair', 'L', { turn: -0.1 }), p.at(9.15, 4.2, 'seats/caneChair', 'R', { turn: 0.1 }), p.by('B', 6.5, 'sideboard'), p.pic('B', 6.5, 1.6, 0.9, 0.6, 5), p.pic('L', 2.6, 1.5, 0.6, 0.8, 2)],
      [['pendant', 7.4, 2.7]]),
  ],
  h302: [
    room(1, [0.3, 7.48, 0.3, 5.0], look(0xdcd9c6, TERRAZZO, { skirting: 'wood', cornice: 'deep' }), [glassDoor(3.89, 1.8), win('F', 1.75, 1.2), win('F', 6.03, 1.2), win('L', 2.82), win('R', 2.82), shut('B', 6.4)],
      (p) => [p.table(3.9, 3.35, 'wood/diningTable', 'a', [2, 2, 1, 1]), p.by('B', 2.2, 'wood/plateDresser'), p.by('B', 4.4, 'wood/chest'), p.by('B', 0.75, 'plant'), p.rug(3.9, 3.3, 3.4, 2.1, 0), p.pic('B', 4.4, 1.5, 0.9, 0.6, 7)],
      [['chandelier', 3.9, 3.35]]),
  ],
};

export const OPEN_HOUSES: readonly string[] = Object.keys(PLANS);

const made = new Map<string, readonly OpenRoom[]>();

/** The walls round the rooms on a floor of an ordinary house: the top floor of some is stepped back. */
export const floorFrame = (b: BuildingSpec, floor: number): Frame => new Frame(floor === b.floors - 1 ? { ...b, ...upperFloor(b) } : b);

/** The rooms of an ordinary house that stand open, fitted to its walls. */
export function openRooms(b: BuildingSpec): readonly OpenRoom[] {
  if (b.kind !== 'block' || !PLANS[b.id]) return [];
  const known = made.get(b.id);
  if (known) return known;
  const rooms = PLANS[b.id].map((r) => {
    const f = floorFrame(b, r.floor);
    return r.fit(f.W - 0.3, f.D - 0.3);
  });
  made.set(b.id, rooms);
  return rooms;
}
