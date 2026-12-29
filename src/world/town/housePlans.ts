import type { Cellar } from './cellar';
import type { SignSpec } from './houseSigns';
import type { FurnitureKind } from './furniture';
import type { ShellOpening } from './houseRooms';
import type { InnerHole, InnerWall } from './spaces';
import type { Wall } from './roomKit';
import { type Finish, type P2, finish } from './rooms';

/**
 * The five houses you can fly into, as data: where every opening, wall and
 * piece of furniture is. Metres: `a` across the front, `b` in from the
 * front, y up from the ground floor. Everything was placed by hand and tried
 * against the drone's size (houseRoutes.test.ts), so mind the routes there
 * before moving anything.
 *
 * - Lane house: a grandmother's farmhouse, with her larder in the cellar.
 * - Village house: an old stone house, a workshop under it.
 * - Café: the coffee house on the square, a club room above, bottles below.
 * - Market shop: a grocer's, his stock in the cellar, a flat above.
 * - Main road shop: a bakery, and over it a flat still being built.
 */

/**
 * Something that stands or hangs in a room: `family/piece` is drawn in code
 * (pieces/), a plain name is a 3D model (furniture.ts). Then its box
 * [a0, a1, b0, b1, height] and the wall it has its back to.
 */
export type Item = readonly [name: `${string}/${string}` | FurnitureKind, a0: number, a1: number, b0: number, b1: number, h: number, back: Wall, more?: { y?: number; kind?: number; turn?: number }];

/** What one room looks like. */
export interface RoomLook {
  /** Any point in it. */
  in: P2;
  walls: Finish;
  /** The lower part of the walls: how high, and with what (oil paint, tiles). */
  dado?: readonly [number, Finish];
  floor: Finish;
  /** A band of small tiles or marble round the floor. */
  skirting: 'wood' | 'stone' | 'none';
  cornice: 'deep' | 'small' | 'none';
  /** A painted band round the ceiling. */
  band?: true;
  /** Bare concrete overhead instead of paint. */
  ceiling?: Finish;
}

export type Lamp = readonly [kind: 'chandelier' | 'pendant' | 'bare', a: number, b: number];

export interface Storey {
  walls: InnerWall[];
  rooms: RoomLook[];
  items: Item[];
  lamps: Lamp[];
}

export interface HousePlan {
  openings: ShellOpening[];
  storeys: [Storey, Storey];
  cellar?: Cellar & { items: Item[] };
  /** A balcony on the front: from a to a, how deep. */
  balcony: readonly [number, number, number];
  /** Steps up the right-hand side of the house, to a door upstairs at this b. */
  outsideStair?: number;
  /** Where the oven's chimney comes out of the roof. */
  chimney?: readonly [a: number, b: number];
  /** Boards and plates on the front. */
  signs: readonly SignSpec[];
  /** Doors and shutters. */
  timber: Finish;
  joinery: Finish;
}

const FLOOR = 3.2;
/** The wall between front and back rooms, and the thin ones between rooms. */
export const THIN = 0.12;

// ---- openings ----
export const open = (wall: Wall, s: number, w: number, y0: number, y1: number, kind: ShellOpening['kind'], rise?: number): ShellOpening => ({ wall, s, w, y0, y1, kind, ...(rise ? { rise } : {}) });
const doors = (a: number): ShellOpening[] => [open('F', a, 2.4, 0, 2.7, 'door'), open('B', a, 2, 0, 2.7, 'door')];
const win = (wall: Wall, s: number, floor: 0 | 1, w = 1.3, sill = 1, h = 1.4): ShellOpening => open(wall, s, w, floor * FLOOR + sill, floor * FLOOR + sill + h, 'window');
const arched = (wall: Wall, s: number, w: number, sill: number, top: number): ShellOpening => open(wall, s, w, FLOOR + sill, FLOOR + top, 'window', w / 2);
const balconyDoor = (a: number): ShellOpening => open('F', a, 1.5, FLOOR, FLOOR + 2.3, 'balcony');
/** The three arches of an old Lebanese front: a door to the balcony between two windows. */
const triple = (a: number): ShellOpening[] => [arched('F', a - 1.25, 1, 0.75, 2.6), open('F', a, 1.1, FLOOR, FLOOR + 2.6, 'balcony', 0.55), arched('F', a + 1.25, 1, 0.75, 2.6)];
/** The tall window that lights the stairs. */
const stairWindow = (D: number): ShellOpening => open('L', D - 2.75, 1, 2, 4.9, 'stair', 0.5);

// ---- walls inside ----
export const arch = (s: number, w = 1.4, h = 2.6, rise = Math.min(0.7, w / 2)): InnerHole => ({ s, w, y0: 0, y1: h, rise, kind: 'arch' });
/** A door 0.9 m wide from `s0`; `leaf`: see spaces.ts. */
export const door = (s0: number, leaf: InnerHole['leaf']): InnerHole => ({ s: s0 + 0.45, w: 0.9, y0: 0, y1: 2.1, kind: 'door', leaf });
export const across = (b: number, a0: number, a1: number, holes: InnerHole[] = [], thick = THIN): InnerWall => ({ along: 'a', at: b, thick, from: a0, to: a1, holes });
export const inward = (a: number, b0: number, b1: number, holes: InnerHole[] = [], thick = THIN): InnerWall => ({ along: 'b', at: a, thick, from: b0, to: b1, holes });

// ---- finishes ----
export const paint = (c: number): Finish => finish('paint', c);
export const oil = (c: number): Finish => finish('paint', c, 0.34);
export const TILES = finish('cement', 0xffffff);
export const MARBLE = finish('marble', 0xffffff);
export const TERRAZZO = finish('terrazzo', 0xffffff);
export const GLAZED = finish('glaze', 0xf2f1ea);
export const LIME = finish('lime', 0xefe6d6);
export const RAW = finish('lime', 0xbcb8b0);

// ---- the middle of a room, wall to wall ----
export const picture = (back: Wall, at: number, s: number, y: number, w: number, h: number, kind: number, name: Item[0] = 'wood/picture', d = 0.03): Item => {
  const [p, q] = [s - w / 2, s + w / 2];
  return back === 'L' ? [name, at, at + d, p, q, h, back, { y, kind }] : back === 'R' ? [name, at - d, at, p, q, h, back, { y, kind }] : back === 'F' ? [name, p, q, at, at + d, h, back, { y, kind }] : [name, p, q, at - d, at, h, back, { y, kind }];
};
export const rug = (a0: number, a1: number, b0: number, b1: number, kind = 0): Item => ['seats/rug', a0, a1, b0, b1, 0.012, 'L', { kind }];

const lane: HousePlan = {
  timber: finish('wood', 0xa9764c, 0.45),
  joinery: finish('smooth', 0xe9e4d6, 0.42),
  openings: [
    ...doors(6.9), win('F', 3.1, 0), arched('F', 2.62, 0.8, 0.85, 2.6), arched('F', 3.78, 0.8, 0.85, 2.6), balconyDoor(6.9),
    win('B', 3.1, 0), win('B', 3.1, 1), win('B', 6.9, 1),
    win('L', 3.75, 0), win('L', 3.75, 1), stairWindow(12),
    win('R', 3.75, 0), win('R', 8.25, 0), win('R', 3.75, 1), win('R', 8.25, 1),
  ],
  balcony: [6.15, 7.75, 0.7],
  signs: [['n21', 8.45, 1.95, 0.3], ['lane', 0.95, 2.72, 0.62]],
  storeys: [
    {
      walls: [across(6.38, 0.3, 9.7, [arch(6.9), arch(2.15)]), inward(4.5, 0.3, 6.38, [arch(1.425, 1.55, 2.525), arch(3.34, 1.55, 2.525), arch(5.255, 1.55, 2.525)], 0.22)],
      rooms: [
        { in: [2, 2], walls: paint(0xb9cbd2), floor: TILES, skirting: 'wood', cornice: 'deep', band: true },
        { in: [7, 2], walls: paint(0xb9cbd2), floor: TILES, skirting: 'wood', cornice: 'deep', band: true },
        { in: [7, 9], walls: paint(0xefe6d0), dado: [1.2, oil(0x9db3a0)], floor: MARBLE, skirting: 'stone', cornice: 'small' },
      ],
      items: [
        ['sofa', 9.0, 9.68, 2.95, 4.55, 0.8, 'R'], ['wood/frettedTable', 8.05, 8.65, 3.2, 4.3, 0.45, 'R'], ['armchair', 8.0, 8.85, 1.65, 2.43, 1.05, 'F'], ['armchair', 4.95, 5.73, 3.3, 4.15, 1.05, 'L'],
        ['sideboard', 8.35, 9.55, 5.75, 6.35, 1.18, 'B'], ['wood/sideTop', 8.4, 9.5, 5.88, 6.28, 0.45, 'B', { y: 1.18, kind: 0 }], ['plant', 4.95, 5.61, 0.4, 1.1, 0.84, 'L'], rug(5.9, 8.9, 2.55, 4.85),
        ['wood/diningTable', 1.6, 3.2, 2.9, 3.75, 0.76, 'F'], ['chair', 1.8, 2.23, 2.4, 2.92, 0.96, 'F'], ['chair', 2.55, 2.98, 2.4, 2.92, 0.96, 'F'], ['chair', 1.8, 2.23, 3.73, 4.25, 0.96, 'B'], ['chair', 2.55, 2.98, 3.98, 4.5, 0.96, 'B'],
        ['wood/dresser', 0.33, 0.95, 0.9, 1.9, 2.05, 'L'], ['kitchen/stove', 0.33, 0.78, 5.65, 6.2, 0.85, 'L'],
        ['kitchen/fridge', 9.05, 9.68, 6.55, 7.15, 1.75, 'R'], ['kitchen/units', 9.08, 9.68, 7.2, 9.25, 0.9, 'R'], ['kitchen/cooker', 9.08, 9.68, 9.28, 9.88, 0.9, 'R'], ['kitchen/gasBottle', 9.34, 9.67, 9.9, 10.23, 0.55, 'R'],
        ['kitchen/wallUnits', 9.38, 9.7, 9.3, 10.3, 0.55, 'R', { y: 1.6 }], ['wood/kitchenTable', 3.9, 4.75, 8.7, 10.3, 0.76, 'L'], ['chair', 3.4, 3.92, 8.9, 9.33, 0.96, 'L'], ['chair', 4.73, 5.25, 9.6, 10.03, 0.96, 'R'], ['wood/plateDresser', 4.2, 5.4, 11.2, 11.68, 2.0, 'B'],
        picture('L', 0.3, 5.1, 1.35, 0.35, 0.7, 0, 'wood/wallClock', 0.1), picture('R', 9.7, 5.15, 1.5, 0.6, 0.45, 0), picture('R', 9.7, 1.9, 1.5, 0.45, 0.55, 1), picture('R', 9.7, 1.3, 1.62, 0.32, 0.4, 2),
        picture('F', 0.3, 1.35, 1.45, 0.5, 0.65, 3), picture('B', 6.38, 5.35, 1.35, 0.5, 0.75, 0, 'wood/mirror', 0.04), picture('F', 6.5, 4.6, 1.55, 0.9, 0.25, 0, 'wood/coatHooks', 0.12),
        picture('R', 9.7, 10.95, 1.2, 0.2, 0.6, 0, 'kitchen/garlic', 0.12), picture('B', 11.7, 8.7, 1.35, 0.9, 0.7, 0, 'kitchen/wallPans', 0.15),
      ],
      lamps: [['chandelier', 7.4, 3.4], ['chandelier', 2.4, 3.3], ['pendant', 4.3, 9.5], ['pendant', 7.9, 8.6]],
    },
    {
      walls: [across(6.38, 0.3, 9.7, [arch(6.9), door(3.6, [1, -1])]), inward(4.9, 0.3, 6.38), across(7.42, 5.6, 9.7, [door(6.2, [-1, 1])]), inward(5.6, 7.54, 11.7)],
      rooms: [
        { in: [2, 2], walls: paint(0xe5cfc2), floor: TERRAZZO, skirting: 'wood', cornice: 'small', band: true },
        { in: [7, 2], walls: paint(0xe9dcb8), floor: TERRAZZO, skirting: 'wood', cornice: 'small', band: true },
        { in: [3, 8], walls: paint(0xefe6d0), dado: [1.2, oil(0x9db3a0)], floor: TERRAZZO, skirting: 'stone', cornice: 'small' },
        { in: [8, 9], walls: paint(0xe8ece6), dado: [1.6, GLAZED], floor: TERRAZZO, skirting: 'none', cornice: 'none' },
      ],
      items: [
        ['seats/ironBed', 0.35, 2.4, 1.0, 2.6, 1.15, 'L'], ['nightstand', 0.33, 0.83, 0.45, 0.95, 0.62, 'L'], ['wood/bedside', 0.36, 0.8, 0.48, 0.92, 0.38, 'L', { y: 0.62 }], ['wood/bridalChest', 0.33, 0.83, 4.55, 5.7, 0.6, 'L'], ['wood/wardrobe', 0.9, 2.5, 5.76, 6.36, 2.1, 'B'], ['chair', 3.6, 4.03, 0.95, 1.47, 0.96, 'F'],
        rug(2.55, 4.4, 1.6, 4.2, 1),
        ['seats/guestBed', 8.77, 9.67, 4.4, 6.35, 0.8, 'R'], ['wood/desk', 9.12, 9.67, 1.7, 2.8, 0.75, 'R'], ['chair', 8.6, 9.12, 2.0, 2.43, 0.96, 'L'], ['wood/sewingMachine', 5.05, 5.55, 1.6, 2.6, 0.98, 'L'], rug(5.9, 7.9, 2.6, 5.4, 2),
        ['kitchen/bath', 7.9, 9.5, 10.95, 11.65, 0.56, 'B'], ['kitchen/wc', 9.02, 9.68, 9.7, 10.07, 0.78, 'R', { kind: 1 }], ['kitchen/basin', 8.2, 8.76, 7.54, 8.02, 0.85, 'F'], picture('F', 7.54, 8.48, 1.35, 0.5, 0.65, 0, 'kitchen/bathMirror', 0.12), picture('R', 9.7, 10.35, 0.65, 0.13, 0.19, 0, 'kitchen/paperRoll', 0.12), ['kitchen/washer', 5.75, 6.35, 11.1, 11.65, 0.85, 'B'], ['kitchen/waterHeater', 8.0, 8.9, 11.2, 11.65, 0.45, 'B', { y: 1.95 }],
        ['wood/bookcase', 5.25, 5.57, 8.2, 9.2, 2.05, 'R'], ['wood/chest', 4.2, 5.4, 11.2, 11.68, 0.85, 'B'], rug(3.45, 4.65, 7.6, 10.6, 1), picture('R', 5.6, 10.3, 1.5, 0.45, 0.55, 3),
        picture('L', 0.3, 1.8, 1.7, 0.6, 0.45, 4), picture('R', 4.9, 3.0, 1.5, 0.45, 0.55, 5), picture('L', 5.02, 3.6, 1.45, 0.6, 0.45, 6), picture('R', 9.7, 5.5, 1.5, 0.45, 0.55, 7),
        picture('F', 6.5, 5.3, 1.5, 0.45, 0.35, 2), picture('L', 5.72, 9.4, 1.0, 0.6, 0.5, 0, 'kitchen/towelRail', 0.1), rug(8.05, 8.9, 8.1, 8.65, 3),
      ],
      lamps: [['chandelier', 2.9, 3.4], ['chandelier', 7.3, 3.2], ['pendant', 4.2, 9.3], ['pendant', 7.7, 9.6]],
    },
  ],
  cellar: {
    floor: -2.75, a1: 9.7, halls: [[8.1, 10.1, 2.25]], side: 'R', at: 9.1, door: 1.5, passage: 2.9, ceiling: 'barrel',
    tops: { low: [[2.05, 0.15], [3.1, -1.5]], high: [[2.45, 0.15], [3.1, -1.5]] },
    items: [
      ['works/bigJars', 3.7, 6.5, 10.98, 11.63, 1.0, 'B'], ['works/jarShelves', 6.7, 9.3, 11.31, 11.69, 1.1, 'B'], ['works/smallJars', 3.6, 5.6, 6.55, 7.0, 0.62, 'F'], ['works/oilTins', 5.9, 6.7, 6.55, 7.0, 0.7, 'F'],
      ['works/appleCrates', 7.0, 8.6, 6.55, 7.15, 0.85, 'F'], ['works/sacks', 8.8, 9.6, 6.55, 7.2, 0.6, 'F'],
    ],
  },
};

const village: HousePlan = {
  timber: finish('wood', 0x8f9c74, 0.5),
  joinery: finish('smooth', 0xe6dfcd, 0.42),
  openings: [
    ...doors(7.65), win('F', 3.35, 0), balconyDoor(3.35), ...triple(7.65),
    win('B', 3.35, 0), win('B', 3.35, 1), win('B', 7.65, 1),
    win('L', 3.5, 0), win('L', 3.5, 1), stairWindow(11),
    win('R', 3.5, 0), win('R', 7.5, 0), win('R', 3.5, 1), win('R', 7.5, 1),
  ],
  balcony: [2.3, 9.5, 1.2],
  signs: [['n7', 9.2, 1.95, 0.3], ['valley', 1.15, 2.6, 0.62]],
  storeys: [
    {
      walls: [across(5.38, 0.3, 10.7, [arch(7.65), arch(2.15)]), inward(4.6, 0.3, 5.38, [arch(2.9, 1.4, 2.6)])],
      rooms: [
        { in: [2, 2], walls: LIME, floor: finish('flags', 0xeadfc9), skirting: 'stone', cornice: 'small' },
        { in: [7, 2], walls: paint(0xcdd4b8), floor: TILES, skirting: 'wood', cornice: 'deep', band: true },
        { in: [7, 8], walls: LIME, dado: [1.2, oil(0xc9b48c)], floor: finish('flags', 0xeadfc9), skirting: 'stone', cornice: 'small' },
      ],
      items: [
        ['seats/diwan', 0.33, 1.08, 1.15, 4.6, 0.78, 'L'], ['seats/diwan', 0.33, 4.2, 0.33, 1.08, 0.78, 'F'], ['wood/octagonTable', 2.38, 2.8, 2.4, 2.82, 0.55, 'L'], ['wood/bookcase', 3.2, 4.2, 5.03, 5.35, 2.05, 'B'], ['cafe/waterPipe', 0.45, 0.75, 4.78, 5.08, 0.85, 'L'],
        rug(1.2, 4.2, 1.25, 4.0),
        ['seats/settee', 10.0, 10.68, 2.7, 4.3, 0.85, 'R', { kind: 1 }], ['seats/settee', 9.15, 9.9, 1.0, 1.68, 0.85, 'F', { kind: 1 }], ['seats/settee', 4.95, 5.63, 0.95, 1.7, 0.85, 'L', { kind: 1 }], ['wood/frettedTable', 9.0, 9.6, 3.0, 4.1, 0.45, 'R'], ['wood/bridalChest', 9.0, 10.2, 4.85, 5.35, 0.6, 'B'], ['wood/sideTop', 9.05, 10.15, 4.9, 5.3, 0.45, 'B', { y: 0.6, kind: 1 }], picture('B', 5.38, 9.6, 1.4, 0.6, 0.45, 0), ['works/tallJar', 4.85, 5.3, 4.75, 5.2, 0.95, 'B'],
        rug(6.5, 9.9, 2.2, 4.6, 1),
        ['kitchen/fridge', 10.05, 10.68, 5.55, 6.15, 1.75, 'R', { kind: 1 }], ['kitchen/units', 10.08, 10.68, 6.2, 8.4, 0.9, 'R', { kind: 4 }], ['kitchen/cooker', 10.08, 10.68, 8.43, 9.03, 0.9, 'R', { kind: 1 }], ['kitchen/gasBottle', 10.34, 10.67, 9.05, 9.38, 0.55, 'R'],
        ['wood/kitchenTable', 4.3, 5.15, 7.2, 8.8, 0.76, 'L'], ['chair', 3.8, 4.32, 7.4, 7.83, 0.96, 'L'], ['chair', 5.13, 5.65, 8.0, 8.43, 0.96, 'R'], ['wood/plateDresser', 4.4, 5.6, 10.2, 10.68, 2.0, 'B'],
        picture('R', 10.7, 1.6, 1.45, 0.6, 0.45, 3), picture('R', 10.7, 4.75, 1.5, 0.45, 0.55, 5), picture('B', 5.38, 5.8, 1.3, 0.35, 0.7, 0, 'wood/wallClock', 0.1), picture('L', 0.3, 1.9, 1.55, 0.5, 0.4, 6), picture('F', 5.5, 5.3, 1.55, 0.9, 0.25, 1, 'wood/coatHooks', 0.12),
        picture('R', 10.7, 10.0, 1.4, 0.9, 0.7, 0, 'kitchen/wallPans', 0.15), picture('B', 10.7, 9.6, 1.2, 0.2, 0.6, 0, 'kitchen/garlic', 0.12),
      ],
      lamps: [['chandelier', 8.0, 3.2], ['pendant', 2.6, 2.7], ['pendant', 4.7, 8.0], ['pendant', 8.6, 7.8]],
    },
    {
      walls: [across(5.38, 0.3, 10.7, [arch(7.65), door(3.6, [1, -1])]), inward(5.2, 0.3, 5.38), across(6.4, 6.48, 10.7, [door(6.8, [-1, 1])]), inward(6.48, 6.52, 10.7)],
      rooms: [
        { in: [2, 2], walls: paint(0xc3d2d6), floor: TERRAZZO, skirting: 'wood', cornice: 'small', band: true },
        { in: [8, 2], walls: paint(0xe6d3a8), floor: TILES, skirting: 'wood', cornice: 'deep', band: true },
        { in: [3, 7], walls: paint(0xede3ce), dado: [1.2, oil(0xc9b48c)], floor: TERRAZZO, skirting: 'stone', cornice: 'small' },
        { in: [8, 8], walls: paint(0xe7ebe8), dado: [1.6, finish('glaze', 0xcfe0dc)], floor: TERRAZZO, skirting: 'none', cornice: 'none' },
      ],
      items: [
        ['seats/walnutBed', 0.35, 2.4, 0.95, 2.55, 1.15, 'L'], ['nightstand', 0.33, 0.83, 0.4, 0.9, 0.62, 'L'], ['wood/bedside', 0.36, 0.8, 0.43, 0.87, 0.38, 'L', { y: 0.62, kind: 2 }], ['wood/wardrobe', 0.9, 2.5, 4.76, 5.36, 2.1, 'B', { kind: 2 }], ['chair', 0.4, 0.92, 4.25, 4.68, 0.96, 'L'], rug(2.6, 4.7, 1.2, 4.0, 3),
        ['seats/diwan', 9.93, 10.68, 1.4, 4.6, 0.78, 'R', { kind: 1 }], ['wood/piano', 5.34, 5.96, 3.6, 5.0, 1.25, 'L'], ['seats/settee', 9.0, 9.75, 4.65, 5.33, 0.85, 'B'], ['wood/octagonTable', 9.2, 9.62, 2.8, 3.22, 0.55, 'R'], ['plant', 9.95, 10.61, 0.4, 1.1, 0.84, 'R'], rug(6.5, 9.7, 1.8, 4.2),
        ['kitchen/bath', 8.6, 10.2, 9.95, 10.65, 0.56, 'B'], ['kitchen/wc', 10.02, 10.68, 8.7, 9.07, 0.78, 'R', { kind: 1 }], ['kitchen/basin', 8.9, 9.46, 6.52, 7.0, 0.85, 'F'], picture('F', 6.52, 9.18, 1.35, 0.5, 0.65, 0, 'kitchen/bathMirror', 0.12), picture('R', 10.7, 9.4, 0.65, 0.13, 0.19, 0, 'kitchen/paperRoll', 0.12), ['kitchen/washer', 6.68, 7.28, 10.1, 10.65, 0.85, 'B'], ['kitchen/waterHeater', 9.0, 9.9, 10.2, 10.65, 0.45, 'B', { y: 1.95 }],
        ['wood/bookcase', 6.13, 6.45, 7.4, 8.6, 2.05, 'R', { kind: 1 }], ['seats/settee', 4.6, 6.2, 9.98, 10.66, 0.8, 'B', { kind: 2 }],
        picture('L', 0.3, 1.75, 1.7, 0.6, 0.45, 7), picture('R', 5.2, 2.6, 1.5, 0.45, 0.55, 4), picture('L', 5.32, 4.3, 1.55, 0.6, 0.45, 0), picture('R', 10.7, 4.75, 1.5, 0.45, 0.55, 2), picture('B', 10.7, 5.4, 1.35, 0.5, 0.75, 0, 'wood/mirror', 0.04),
        picture('L', 6.6, 8.6, 1.0, 0.6, 0.5, 0, 'kitchen/towelRail', 0.1), rug(8.75, 9.6, 7.1, 7.65, 3), rug(4.6, 6.0, 8.5, 9.85, 2),
      ],
      lamps: [['chandelier', 8.0, 3.0], ['pendant', 2.9, 3.0], ['pendant', 4.6, 7.8], ['pendant', 8.5, 8.4]],
    },
  ],
  cellar: {
    floor: -2.65, a1: 10.7, halls: [[6.1, 7.7, 2.1], [8.5, 10.1, 2.1]], side: 'B', at: 2.15, door: 1.4, passage: 3.5, ceiling: 'groin',
    tops: { low: [[2.75, 0.15], [3.7, -1.45]], high: [[2.75, 0.15], [3.7, -1.45]] },
    items: [
      ['works/workbench', 7.3, 8.9, 10.03, 10.68, 0.88, 'B'], ['works/boiler', 9.75, 10.5, 5.52, 6.27, 1.05, 'F'], ['works/fuelTank', 9.65, 10.65, 7.6, 8.6, 1.2, 'R'], ['works/woodStack', 7.2, 9.4, 5.55, 5.95, 1.2, 'F'],
      ['works/copperStill', 5.1, 6.2, 5.6, 6.5, 1.5, 'F'], ['works/coolingBarrel', 4.3, 5.0, 5.6, 6.3, 0.95, 'F'], ['works/demijohns', 9.1, 10.5, 10.2, 10.65, 0.6, 'B'], ['works/sacks', 3.9, 4.9, 9.98, 10.64, 0.6, 'B'], ['works/oilTins', 5.3, 6.1, 10.2, 10.65, 0.7, 'B'], picture('B', 10.7, 8.1, 1.15, 1.4, 0.9, 0, 'works/toolBoard', 0.06),
    ],
  },
};

const cafe: HousePlan = {
  timber: finish('wood', 0x6d9079, 0.4),
  joinery: finish('smooth', 0xe8e0cc, 0.4),
  openings: [
    ...doors(8.4), open('F', 3.6, 2.4, 0, 2.7, 'door'), win('F', 2.05, 1, 1.1), ...triple(6), win('F', 9.95, 1, 1.1),
    win('B', 3.6, 0), win('B', 3.6, 1), win('B', 8.4, 1),
    win('L', 2.4, 0, 1.2), win('L', 2.4, 1), stairWindow(10),
    win('R', 2.4, 0), win('R', 8.4, 0, 0.7, 1.6, 0.9), win('R', 2.4, 1), win('R', 7.2, 1),
  ],
  balcony: [2.5, 9.5, 1.1],
  signs: [['cafe', 6.0, 1.98, 2.1, 0.04], ['n3', 9.95, 1.95, 0.3], ['square', 1.35, 2.72, 0.62]],
  storeys: [
    {
      walls: [across(4.38, 0.3, 11.7, [arch(8.4), arch(3.6)]), across(7.0, 9.5, 11.7), inward(9.5, 7.12, 9.7, [door(7.9, [1, 1])]), inward(7.1, 6.3, 9.7)],
      rooms: [
        { in: [6, 2], walls: paint(0xece0c4), dado: [1.25, oil(0x4f6f5e)], floor: TILES, skirting: 'wood', cornice: 'deep', band: true },
        { in: [5, 5], walls: paint(0xe9e2d0), dado: [1.6, GLAZED], floor: MARBLE, skirting: 'none', cornice: 'small' },
        { in: [10.5, 8.5], walls: paint(0xe8ece8), dado: [1.6, GLAZED], floor: TERRAZZO, skirting: 'none', cornice: 'none' },
      ],
      items: [
        ['cafe/backBar', 0.33, 0.75, 0.6, 4.3, 0.9, 'L'], ['cafe/bottleShelves', 0.31, 0.58, 0.6, 1.7, 0.95, 'L', { y: 1.4 }], ['cafe/bottleShelves', 0.31, 0.58, 3.1, 4.3, 0.95, 'L', { y: 1.4, kind: 1 }],
        ['cafe/bar', 1.65, 2.3, 0.95, 3.95, 1.1, 'L'], ['cafe/espressoMachine', 1.7, 2.25, 2.6, 3.35, 0.5, 'L', { y: 1.1 }], ['cafe/pastryCase', 1.7, 2.2, 1.1, 2.0, 0.4, 'L', { y: 1.1 }],
        ['cafe/marbleTable', 5.75, 6.45, 0.95, 1.65, 0.74, 'F', { kind: 1 }], ['seats/caneChair', 5.25, 5.7, 1.08, 1.53, 0.88, 'L', { turn: 0.12 }], ['seats/caneChair', 6.5, 6.95, 1.08, 1.53, 0.88, 'R', { turn: -0.2 }],
        ['cafe/marbleTable', 5.75, 6.45, 2.75, 3.45, 0.74, 'F', { kind: 2 }], ['seats/caneChair', 5.25, 5.7, 2.88, 3.33, 0.88, 'L', { turn: -0.1 }], ['seats/caneChair', 6.5, 6.95, 2.88, 3.33, 0.88, 'R', { turn: 0.08 }],
        ['seats/diwan', 11.0, 11.67, 0.8, 3.9, 0.78, 'R', { kind: 2 }], ['cafe/backgammonTable', 10.1, 10.6, 1.6, 2.1, 0.5, 'R'], ['wood/octagonTable', 10.1, 10.6, 2.9, 3.4, 0.5, 'R'], ['cafe/waterPipe', 10.95, 11.25, 4.0, 4.3, 0.85, 'R', { kind: 1 }],
        ['kitchen/prepTable', 4.5, 5.8, 6.6, 7.2, 0.9, 'F'], ['kitchen/units', 4.4, 7.05, 9.08, 9.68, 0.9, 'B', { kind: 2 }], ['kitchen/range', 6.45, 7.08, 7.4, 8.3, 0.9, 'R'], ['kitchen/barFridge', 6.4, 7.08, 8.35, 8.95, 1.9, 'R'],
        ['grocer/crateStack', 11.29, 11.67, 4.5, 5.5, 1.1, 'R'], ['kitchen/gasBottles', 11.28, 11.68, 5.7, 6.5, 0.55, 'R'], picture('R', 11.7, 6.1, 0.24, 0.08, 1.2, 0, 'kitchen/gasPipe', 0.04), ['kitchen/handBasin', 10.0, 10.5, 6.52, 6.98, 0.85, 'B'], ['kitchen/wc', 11.02, 11.68, 9.2, 9.57, 0.78, 'R', { kind: 1 }], ['kitchen/basin', 10.0, 10.5, 7.14, 7.54, 0.85, 'F'],
        picture('B', 4.38, 6.0, 1.4, 0.8, 1.1, 0, 'cafe/menuBoard', 0.04), picture('B', 4.38, 10.2, 1.5, 0.45, 0.35, 0, 'cafe/coffeePictures'), picture('B', 4.38, 10.75, 1.45, 0.45, 0.35, 1, 'cafe/coffeePictures'), picture('F', 0.3, 10.7, 1.55, 0.45, 0.35, 2, 'cafe/coffeePictures'),
        picture('F', 0.3, 6.0, 1.9, 0.5, 0.5, 0, 'cafe/cafeClock', 0.08), ['cafe/hatStand', 9.75, 10.2, 0.45, 0.9, 1.75, 'F'], picture('F', 7.12, 10.25, 1.35, 0.5, 0.65, 0, 'kitchen/bathMirror', 0.12), picture('R', 11.7, 8.9, 0.65, 0.13, 0.19, 0, 'kitchen/paperRoll', 0.12), picture('F', 4.5, 5.6, 1.5, 0.9, 0.7, 1, 'kitchen/wallPans', 0.15),
      ],
      lamps: [['chandelier', 4.3, 2.3], ['chandelier', 8.4, 2.3], ['pendant', 4.6, 7.0], ['pendant', 8.4, 6.2], ['pendant', 10.6, 8.4]],
    },
    {
      walls: [across(4.38, 0.3, 11.7, [arch(8.4), arch(3.6)]), inward(6.9, 4.5, 9.7, [door(5.0, [-1, 1])])],
      rooms: [
        { in: [6, 2], walls: paint(0xe3d2ab), dado: [1.0, finish('wood', 0x6a4229, 0.42)], floor: TILES, skirting: 'wood', cornice: 'deep', band: true },
        { in: [3, 5], walls: paint(0xe9e2d0), dado: [1.2, oil(0x7d8f86)], floor: TERRAZZO, skirting: 'stone', cornice: 'small' },
        { in: [9, 7], walls: paint(0xe4ddcb), dado: [1.2, oil(0x7d8f86)], floor: TERRAZZO, skirting: 'stone', cornice: 'small' },
      ],
      items: [
        ['cafe/billiardTable', 1.2, 3.74, 1.55, 2.97, 0.8, 'F'], ['cafe/billiardLamp', 1.72, 3.22, 2.08, 2.44, 0.75, 'F', { y: 2.15 }], ['cafe/cueRack', 0.31, 0.43, 3.3, 4.2, 1.2, 'L', { y: 0.6 }],
        ['cafe/cardTable', 5.2, 5.95, 2.4, 3.15, 0.74, 'F'], ['seats/caneChair', 4.7, 5.15, 2.55, 3.0, 0.88, 'L', { turn: 0.1 }], ['seats/caneChair', 6.0, 6.45, 2.55, 3.0, 0.88, 'R', { turn: 0.15 }], ['wood/radiogram', 6.6, 7.5, 3.86, 4.36, 0.9, 'B'],
        ['seats/clubSeat', 10.92, 11.67, 1.0, 2.75, 0.8, 'R'], ['seats/clubSeat', 9.7, 10.65, 3.2, 3.95, 0.8, 'B'], ['wood/lowTable', 9.9, 10.5, 1.4, 2.5, 0.45, 'R'], ['plant', 10.99, 11.65, 3.6, 4.3, 0.84, 'R'], rug(9.2, 10.9, 0.9, 3.1, 4),
        ['wood/desk', 9.6, 11.2, 8.9, 9.65, 0.75, 'B', { kind: 2 }], ['chair', 10.2, 10.63, 8.3, 8.82, 0.96, 'F'], ['cafe/safe', 11.1, 11.67, 5.0, 6.2, 1.3, 'R'],
        ['plasticChair', 7.1, 7.73, 8.98, 9.6, 0.88, 'B'], ['plasticChair', 7.1, 7.73, 8.98, 9.6, 0.88, 'B', { y: 0.12 }], ['plasticChair', 7.1, 7.73, 8.98, 9.6, 0.88, 'B', { y: 0.24 }],
        ['grocer/storeShelves', 4.6, 6.0, 9.27, 9.67, 2.0, 'B'], ['grocer/bottleCrates', 6.1, 6.85, 8.98, 9.68, 0.9, 'B'], ['grocer/crateStack', 6.48, 6.88, 6.6, 7.6, 1.1, 'R'], ['wood/bookcase', 7.04, 7.36, 6.6, 7.8, 2.05, 'L'], rug(9.4, 11.4, 6.6, 8.1, 3),
        picture('R', 6.9, 7.6, 1.5, 0.45, 0.35, 2, 'cafe/coffeePictures'), picture('F', 4.5, 5.6, 1.4, 0.35, 0.5, 8), picture('B', 4.38, 5.6, 1.45, 0.45, 0.35, 3, 'cafe/coffeePictures'), picture('B', 4.38, 10.3, 1.5, 0.45, 0.35, 4, 'cafe/coffeePictures'), picture('L', 0.3, 1.2, 1.5, 0.45, 0.35, 0, 'cafe/coffeePictures'), picture('R', 11.7, 3.6, 1.5, 0.45, 0.55, 3),
      ],
      lamps: [['chandelier', 5.6, 2.0], ['chandelier', 8.9, 2.3], ['pendant', 4.6, 7.0], ['pendant', 9.4, 7.3]],
    },
  ],
  cellar: {
    floor: -2.65, a1: 7.1, halls: [[5.1, 6.7, 2.1], [7.5, 9.1, 2.1]], side: 'B', at: 5.15, door: 1.4, passage: 3.9, ceiling: 'timber', steps: [[3.0, -2.47], [3.3, -2.29], [3.6, -2.12]],
    tops: { low: [[2.1, 0.15], [3, -0.75], [4.1, -1.35]], high: [[2.4, 0.15], [4.1, -1.35]] },
    items: [
      ['cafe/bottleRack', 3.5, 6.9, 4.52, 4.84, 1.8, 'F'], ['cafe/barrels', 6.4, 7.08, 5.4, 7.6, 0.85, 'R'], ['cafe/tastingBarrel', 5.6, 6.2, 7.6, 8.2, 0.95, 'R'], ['cafe/bottleRack', 6.76, 7.09, 7.9, 9.5, 1.8, 'R', { kind: 1 }],
    ],
  },
};

const market: HousePlan = {
  timber: finish('wood', 0x6593aa, 0.45),
  joinery: finish('smooth', 0xe6e3d8, 0.42),
  openings: [
    ...doors(6.9), open('F', 3.1, 2.6, 0.7, 2.6, 'hatch'), win('F', 3.1, 1), balconyDoor(6.9),
    win('B', 3.1, 0), win('B', 3.1, 1), win('B', 6.9, 1),
    win('L', 3.75, 1), stairWindow(12),
    win('R', 8.25, 0), win('R', 3.75, 1), win('R', 8.25, 1),
  ],
  balcony: [5.8, 8.0, 1.0],
  signs: [['grocer', 3.1, 3.34, 2.7, 0.04], ['n12', 8.45, 2.05, 0.3], ['soda', 8.65, 0.85, 0.68]],
  storeys: [
    {
      walls: [across(6.38, 0.3, 9.7, [arch(6.9), arch(2.15)])],
      rooms: [
        { in: [5, 2], walls: paint(0xdfe5d8), dado: [1.2, oil(0x6f97a0)], floor: TERRAZZO, skirting: 'stone', cornice: 'small' },
        { in: [5, 9], walls: paint(0xe6e2d4), dado: [1.2, oil(0x6f97a0)], floor: TERRAZZO, skirting: 'stone', cornice: 'none' },
      ],
      items: [
        ['grocer/wallShelves', 0.32, 0.72, 1.4, 6.2, 2.1, 'L'], ['grocer/fruitSteps', 1.75, 4.4, 0.33, 1.05, 0.65, 'F'], ['grocer/lowRow', 1.75, 2.55, 2.1, 5.2, 1.4, 'L'], ['grocer/lowRow', 3.5, 4.3, 2.1, 5.2, 1.4, 'L', { kind: 1 }],
        ['grocer/counter', 5.25, 5.85, 1.6, 3.2, 0.92, 'L'], ['grocer/till', 5.35, 5.75, 2.6, 3.02, 0.3, 'R', { y: 0.92 }], ['grocer/scales', 5.38, 5.73, 1.75, 2.2, 0.5, 'R', { y: 0.92 }], ['seats/stool', 4.65, 5.0, 2.2, 2.55, 0.65, 'L'],
        ['grocer/iceChest', 9.02, 9.67, 0.6, 1.8, 0.88, 'R'], ['grocer/drinksFridge', 9.02, 9.67, 2.0, 2.62, 1.95, 'R'], ['grocer/drinksFridge', 9.02, 9.67, 2.68, 3.3, 1.95, 'R', { kind: 1 }], ['grocer/breadRack', 9.27, 9.67, 3.4, 4.0, 1.6, 'R'], ['grocer/wallShelves', 9.28, 9.68, 4.1, 6.2, 2.1, 'R', { kind: 1 }],
        ['grocer/vegCrates', 7.8, 8.4, 3.4, 5.6, 0.8, 'R'],
        ['grocer/storeShelves', 9.28, 9.68, 9.2, 11.6, 2.1, 'R'], ['grocer/bottleCrates', 9.0, 9.65, 6.6, 7.4, 1.4, 'R'], ['grocer/cartons', 3.9, 4.9, 10.9, 11.6, 0.9, 'B'], ['grocer/cartons', 4.0, 5.0, 8.9, 9.6, 1.5, 'B', { kind: 1 }], ['wood/desk', 4.3, 5.4, 6.52, 7.07, 0.75, 'F', { kind: 1 }], ['grocer/handTruck', 5.2, 5.6, 8.2, 8.65, 1.15, 'B'],
        ['grocer/stripLight', 4.2, 5.45, 3.4, 3.52, 0.12, 'F', { y: 2.8 }], ['grocer/stripLight', 7.4, 8.65, 3.4, 3.52, 0.12, 'F', { y: 2.8 }],
        picture('B', 6.38, 4.9, 1.5, 0.35, 0.7, 1, 'wood/wallClock', 0.1),
      ],
      lamps: [['chandelier', 6.9, 1.9], ['pendant', 4.4, 9.5], ['pendant', 7.4, 9.0]],
    },
    {
      walls: [across(6.38, 0.3, 9.7, [arch(6.9), door(3.6, [1, -1])]), inward(5.1, 0.3, 6.38), across(7.42, 5.6, 9.7, [door(6.2, [-1, 1])]), inward(5.6, 7.54, 11.7)],
      rooms: [
        { in: [2, 2], walls: paint(0xcfd8c6), floor: TERRAZZO, skirting: 'wood', cornice: 'small' },
        { in: [7, 2], walls: paint(0xe7d9bd), floor: TERRAZZO, skirting: 'wood', cornice: 'small', band: true },
        { in: [3, 8], walls: paint(0xe9e4d4), dado: [1.2, oil(0xa9bcc0)], floor: TERRAZZO, skirting: 'stone', cornice: 'small' },
        { in: [8, 9], walls: paint(0xe8ece8), dado: [1.6, finish('glaze', 0xe7d3cc)], floor: TERRAZZO, skirting: 'none', cornice: 'none' },
      ],
      items: [
        ['seats/plainBed', 0.35, 2.4, 1.0, 2.6, 1.15, 'L'], ['nightstand', 0.33, 0.83, 0.45, 0.95, 0.62, 'L'], ['wood/bedside', 0.36, 0.8, 0.48, 0.92, 0.38, 'L', { y: 0.62 }], ['wood/wardrobe', 0.9, 2.5, 5.76, 6.36, 2.1, 'B', { kind: 3 }], ['wood/chest', 4.59, 5.07, 1.6, 2.8, 0.85, 'R'], ['chair', 4.55, 5.07, 3.1, 3.53, 0.96, 'R'], rug(2.5, 3.9, 2.8, 5.0, 2),
        ['seats/teakSeat', 8.97, 9.67, 1.2, 2.95, 0.78, 'R'], ['wood/lowTable', 8.0, 8.6, 1.5, 2.6, 0.42, 'R'], ['wood/tvUnit', 5.25, 5.67, 1.6, 3.0, 0.5, 'L'], ['seats/teakSeat', 8.25, 8.97, 4.75, 5.5, 0.8, 'R'], ['plant', 9.02, 9.68, 5.65, 6.35, 0.84, 'R'], rug(6.2, 8.8, 1.2, 4.2, 1),
        ['kitchen/units', 4.0, 5.57, 11.08, 11.68, 0.9, 'B', { kind: 6 }], ['kitchen/cooker', 4.98, 5.58, 9.65, 10.25, 0.9, 'R'], ['kitchen/gasBottle', 5.24, 5.57, 10.27, 10.6, 0.55, 'R'], ['kitchen/fridge', 4.95, 5.58, 7.58, 8.2, 1.75, 'R'], ['wood/kitchenTable', 4.7, 5.5, 8.3, 9.5, 0.76, 'R'], ['chair', 4.18, 4.7, 8.4, 8.83, 0.96, 'L'], ['chair', 4.18, 4.7, 8.97, 9.4, 0.96, 'L'],
        ['kitchen/bath', 7.9, 9.5, 10.95, 11.65, 0.56, 'B', { kind: 1 }], ['kitchen/waterHeater', 8.0, 8.9, 11.2, 11.65, 0.45, 'B', { y: 1.95 }], ['kitchen/wc', 9.02, 9.68, 9.7, 10.07, 0.78, 'R', { kind: 1 }], ['kitchen/basin', 8.2, 8.76, 7.54, 8.02, 0.85, 'F'], picture('F', 7.54, 8.48, 1.35, 0.5, 0.65, 0, 'kitchen/bathMirror', 0.12), picture('R', 9.7, 10.35, 0.65, 0.13, 0.19, 0, 'kitchen/paperRoll', 0.12), ['kitchen/washer', 5.75, 6.35, 11.1, 11.65, 0.85, 'B'],
        picture('L', 0.3, 1.8, 1.7, 0.6, 0.45, 6), picture('L', 5.22, 4.4, 1.5, 0.6, 0.45, 1), picture('R', 9.7, 2.05, 1.45, 0.6, 0.45, 0), picture('R', 5.1, 2.2, 1.45, 0.45, 0.55, 5), picture('F', 6.5, 4.8, 1.4, 0.35, 0.5, 8), picture('R', 9.7, 5.15, 1.5, 0.45, 0.55, 3), picture('B', 11.7, 4.75, 1.5, 1.0, 0.35, 0, 'kitchen/shelfJars', 0.22), picture('L', 5.72, 9.4, 1.0, 0.6, 0.5, 1, 'kitchen/towelRail', 0.1), rug(8.05, 8.9, 8.1, 8.65, 3),
      ],
      lamps: [['chandelier', 7.2, 3.3], ['pendant', 2.8, 3.4], ['pendant', 4.2, 9.3], ['pendant', 7.7, 9.6]],
    },
  ],
  cellar: {
    floor: -2.75, a1: 9.7, halls: [[6.9, 8.5, 2.2], [9.1, 10.7, 2.2]], side: 'B', at: 4.2, door: 1.5, passage: 4.7, ceiling: 'steel',
    tops: { low: [[2.95, 0.15], [4.9, -1.5]], high: [[3.95, 0.15], [4.9, -1.5]] },
    items: [
      ['grocer/stockRacks', 5.6, 9.4, 6.52, 6.97, 1.8, 'F'], ['grocer/freezerChests', 9.03, 9.68, 7.3, 9.9, 0.9, 'R'], ['grocer/crateStack', 9.3, 9.68, 9.96, 10.9, 1.1, 'R'], ['grocer/bottleCrates', 5.6, 7.6, 11.13, 11.68, 1.4, 'B', { kind: 1 }], ['grocer/grainSacks', 8.2, 9.4, 10.95, 11.65, 0.6, 'B'],
    ],
  },
};

const bakery: HousePlan = {
  timber: finish('wood', 0xb8694e, 0.45),
  joinery: finish('smooth', 0xe9e4d8, 0.42),
  openings: [
    ...doors(8.4), open('F', 3.6, 2.2, 0.9, 2.6, 'hatch'), balconyDoor(3.6), balconyDoor(8.4),
    win('B', 3.6, 0), win('B', 3.6, 1), win('B', 8.4, 1),
    win('L', 1.6, 0), win('L', 3.5, 1), stairWindow(11),
    win('R', 3.5, 0), win('R', 6.4, 0), win('R', 2.2, 1), open('R', 6.4, 1.3, FLOOR, FLOOR + 2.3, 'balcony'), win('R', 8.9, 1),
  ],
  balcony: [2.6, 9.4, 1.0],
  signs: [['bakery', 5.95, 1.98, 2.15, 0.04], ['n9', 9.95, 1.95, 0.3], ['main', 1.2, 2.72, 0.62]],
  outsideStair: 6.4,
  chimney: [0.95, 4.8],
  storeys: [
    {
      walls: [across(5.38, 0.3, 11.7, [arch(8.4), arch(3.8)])],
      rooms: [
        { in: [6, 2], walls: paint(0xeee6d6), dado: [1.6, GLAZED], floor: TERRAZZO, skirting: 'none', cornice: 'small' },
        { in: [6, 7], walls: LIME, dado: [1.2, oil(0xb9a58a)], floor: TERRAZZO, skirting: 'stone', cornice: 'none' },
      ],
      items: [
        ['works/breadOven', 0.31, 2.91, 2.76, 5.36, 1.55, 'L'], ['works/ovenHood', 0.31, 1.58, 4.31, 5.36, 1.4, 'L', { y: 1.55 }], ['works/doughBench', 4.75, 6.7, 4.6, 5.35, 0.9, 'B'], ['works/bakeryCounter', 4.4, 5.0, 1.4, 3.6, 1.05, 'L'],
        ['works/trayRack', 6.2, 6.8, 0.42, 1.12, 1.7, 'L'], ['grocer/drinksFridge', 11.02, 11.67, 0.5, 1.12, 1.95, 'R', { kind: 2 }],
        ['works/formicaTable', 10.2, 10.9, 1.8, 2.5, 0.75, 'R'], ['plasticChair', 9.5, 10.13, 1.83, 2.47, 0.88, 'L'], ['works/formicaTable', 10.2, 10.9, 3.7, 4.4, 0.75, 'R', { kind: 1 }], ['plasticChair', 9.5, 10.13, 3.73, 4.37, 0.88, 'L'], ['plasticChair', 10.97, 11.6, 3.73, 4.37, 0.88, 'R'],
        ['works/sacks', 5.2, 6.4, 5.52, 6.17, 0.6, 'F'], picture('F', 5.5, 5.8, 1.6, 0.6, 0.45, 6), ['works/doughMixer', 4.6, 5.3, 8.4, 9.3, 1.25, 'L'], ['works/flourSacks', 4.4, 5.6, 9.92, 10.67, 0.9, 'B'], ['works/trayRack', 5.9, 6.5, 9.95, 10.65, 1.7, 'L', { kind: 1 }], ['kitchen/sinkUnit', 9.9, 11.0, 10.1, 10.68, 0.9, 'B'], ['works/firewood', 11.0, 11.67, 7.4, 9.0, 1.3, 'R'], ['works/oilTins', 11.2, 11.65, 9.2, 9.9, 0.7, 'R'],
        picture('B', 5.38, 7.35, 0.0, 0.5, 2.2, 0, 'works/peels', 0.12), picture('F', 0.3, 10.4, 1.7, 0.5, 0.5, 1, 'cafe/cafeClock', 0.08), picture('B', 5.38, 10.2, 1.7, 0.6, 0.45, 5), picture('F', 5.5, 10.3, 1.55, 0.9, 0.25, 0, 'wood/coatHooks', 0.12), picture('B', 10.7, 10.45, 1.55, 1.0, 0.35, 0, 'kitchen/shelfJars', 0.22),
      ],
      lamps: [['chandelier', 8.4, 2.6], ['pendant', 3.9, 2.4], ['pendant', 4.8, 7.6], ['pendant', 8.6, 7.8]],
    },
    {
      walls: [across(5.38, 0.3, 11.7, [arch(8.4), arch(3.8)]), inward(6.0, 0.3, 5.38, [arch(3.0, 1.2, 2.4, 0.6)])],
      rooms: [
        { in: [3, 2], walls: paint(0xe8d6c0), floor: TERRAZZO, skirting: 'wood', cornice: 'small', band: true },
        { in: [8, 2], walls: paint(0xcbd6da), floor: TERRAZZO, skirting: 'wood', cornice: 'small' },
        { in: [6, 7], walls: RAW, floor: finish('slab', 0xb5b1a9, 0.9), skirting: 'none', cornice: 'none', ceiling: RAW },
      ],
      items: [
        ['house/flueBreast', 0.3, 1.2, 4.5, 5.38, 2.9, 'L'], ['seats/diwan', 0.33, 1.03, 1.2, 4.0, 0.78, 'L', { kind: 3 }], ['seats/teakSeat', 1.55, 2.3, 4.45, 5.17, 0.8, 'B', { kind: 1 }], ['wood/lowTable', 1.5, 2.1, 1.6, 2.7, 0.45, 'L'], ['sideboard', 4.7, 5.9, 4.75, 5.35, 1.18, 'B'], ['wood/sideTop', 4.75, 5.85, 4.88, 5.28, 0.45, 'B', { y: 1.18, kind: 2 }], ['wood/tvUnit', 5.55, 5.97, 0.6, 1.7, 0.5, 'R'], ['plant', 0.35, 1.01, 0.35, 1.05, 0.84, 'L'], rug(1.3, 4.0, 1.2, 3.9, 4),
        ['seats/plainBed', 9.62, 11.67, 3.5, 5.1, 1.15, 'R', { kind: 1 }], ['nightstand', 11.17, 11.67, 2.95, 3.45, 0.62, 'R'], ['wood/bedside', 11.2, 11.64, 2.98, 3.42, 0.38, 'R', { y: 0.62, kind: 1 }], ['wood/wardrobe', 6.15, 6.75, 4.0, 5.3, 2.1, 'L', { kind: 1 }], ['seats/cot', 10.4, 11.67, 0.4, 1.1, 0.95, 'F'], rug(8.2, 9.5, 3.0, 5.1, 3),
        ['cementBag', 9.85, 10.31, 9.3, 10.0, 0.18, 'F'], ['cementBag', 10.34, 10.8, 9.32, 10.02, 0.18, 'F'], ['cementBag', 9.85, 10.55, 9.42, 9.88, 0.18, 'L', { y: 0.18 }], ['cementBag', 10.33, 10.79, 9.3, 10.0, 0.18, 'B', { y: 0.18 }], ['cementBag', 9.88, 10.34, 9.31, 10.01, 0.18, 'F', { y: 0.36 }],
        ['works/blockStack', 4.4, 5.6, 10.08, 10.68, 1.0, 'B'], ['works/trestle', 6.0, 7.4, 7.6, 8.2, 0.8, 'F'], ['works/aLadder', 8.9, 9.6, 7.3, 8.2, 1.9, 'F'], ['works/tileBoxes', 11.1, 11.6, 7.4, 8.1, 0.6, 'R'], ['works/sandHeap', 6.0, 7.2, 9.4, 10.4, 0.35, 'B'],
        picture('B', 5.38, 1.95, 1.45, 0.45, 0.55, 5), picture('B', 5.38, 5.3, 1.75, 0.6, 0.45, 0), picture('L', 0.3, 1.9, 1.5, 0.6, 0.45, 2), picture('R', 11.7, 4.3, 1.7, 0.6, 0.45, 7),
      ],
      lamps: [['chandelier', 3.3, 2.8], ['pendant', 8.4, 2.8], ['bare', 4.8, 7.8], ['bare', 8.6, 8.2]],
    },
  ],
};

export const HOUSE_PLANS: Readonly<Record<string, HousePlan>> = { 'Lane house': lane, 'Village house': village, Café: cafe, 'Market shop': market, 'Main road shop': bakery };
