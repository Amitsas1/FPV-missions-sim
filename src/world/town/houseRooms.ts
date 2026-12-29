import type { Built } from './built';
import { buildCellar } from './cellarRooms';
import type { Frame } from './frame';
import { hang, stand } from './houseFurniture';
import type { HousePlan, RoomLook, Storey } from './housePlans';
import { WELL, type Well, wellOf, wellWalls } from './houseWell';
import { type InteriorPlan, CEILING_PAINT, ceilingOver } from './interiors';
import { type Rect, cutHoles } from './rects';
import { type Finish, type P2, type P3, type Pane, finish } from './rooms';
import { Kit, type Opening, PROFILE, type Room, type Wall, skylight } from './roomKit';
import { HANDRAIL, RISER, TREAD, doorLeaf, fanlight, flight, newel, openWindow, railing } from './roomJoinery';
import { type InnerHole, type InnerWall, type Side, type Space, sideRoom, spacesOf, within } from './spaces';

/**
 * The insides of the five houses you can fly into, built from their plans
 * (housePlans.ts): rooms with their walls, floors and mouldings, doors and
 * windows, a stone stair round an open shaft, the furniture.
 */

/** An opening in an outside wall: along a for front and back walls, along b for side walls. */
export interface ShellOpening extends Opening {
  wall: Wall;
  /** `closed`: a door that stays shut, to rooms that are not there. */
  kind: 'door' | 'window' | 'balcony' | 'stair' | 'hatch' | 'closed';
}

/** What a storey's openings are, and what their woodwork is made of. */
export type Fittings = Pick<HousePlan, 'openings' | 'joinery' | 'timber'>;

/** The plaster on the sides of openings and under the stairs, and the dressed stone round the arches. */
const LIME = finish('paint', 0xf1eadb, 0.85);
const DRESSED = finish('slab', 0xf0e6d2, 0.8);
const SILL = finish('slab', 0xefe6d4);
const CEILING = finish('paint', 0xf3f0e6);
const LINE = finish('paint', 0x5c5348, 0.5);

/** Builds the rooms of one house into `out`. */
export function buildRooms(out: Built, f: Frame, plan: InteriorPlan, house: HousePlan): void {
  const k = new Kit(f, out);
  out.rooms = k.mesh;
  const panes = k.mesh.panes;
  const t = plan.wallT;
  const { W, D } = f;
  const well = wellOf(f);
  const inside: Rect = { s0: t, s1: W - t, t0: t, t1: D - t };
  house.storeys.forEach((storey, floor) => {
    const y = floor * plan.floorHeight;
    const top = ceilingOver(plan, floor);
    drawStorey(k, storey, inside, y, top, house, { floor: floor ? well.up : house.cellar ? [well.down] : [], ceiling: floor ? [] : well.up });
  });
  for (const o of house.openings) fitOpening(k, panes, o, t, house, inside);
  stairUp(k, plan, well, house.storeys[0].rooms, ceilingOver(plan, 0), house);
  // what the ground floor stands on: a slab, open over a cellar's stairs
  for (const r of cutHoles(inside, house.cellar ? [well.down] : [])) k.solid(r.s0, r.s1, r.t0, r.t1, -0.25, 0, true);
  if (house.cellar) {
    buildCellar(k, house.cellar, well);
    furnish(k, { walls: [], rooms: [], items: house.cellar.items, lamps: [] }, house.cellar.floor, 0);
  }
}

/** The rooms of one storey between its outside walls (`area`: s along a, t along b), with what stands and hangs in them; `cut`: holes over stairs. */
export function drawStorey(k: Kit, storey: Storey, area: Rect, y: number, top: number, house: Fittings, cut: { floor: Rect[]; ceiling: Rect[] } = { floor: [], ceiling: [] }): void {
  const walls = storey.walls.map((w): InnerWall => ({ ...w, holes: w.holes.map((h) => ({ ...h, y0: h.y0 + y, y1: h.y1 + y })) }));
  for (const w of walls) {
    k.wallSolid({ s0: w.from, s1: w.to, t0: y, t1: top }, w.along, w.at, w.at + w.thick, w.holes);
    for (const h of w.holes) fitHole(k, w, h, house, y);
  }
  for (const space of spacesOf(area, walls)) {
    const look = storey.rooms.find((r) => within(space, r.in));
    if (!look) throw new Error(`a room with no look: ${JSON.stringify(space.box)}`);
    drawRoom(k, space, look, y, top, cut, walls, house);
  }
  furnish(k, storey, y, top);
}

function furnish(k: Kit, s: Storey, y: number, top: number): void {
  for (const i of s.items) stand(k, i, y);
  for (const l of s.lamps) hang(k, l, top);
}

/** The holes in a face of wall: the house's own openings where it is an outside wall, else those of the wall it belongs to. */
function holesOn(s: Side, walls: readonly InnerWall[], house: Fittings): (Opening & { gap: number })[] {
  const along = s.wall === 'F' || s.wall === 'B' ? 'a' : 'b';
  const mine = (h: Opening): boolean => h.s > s.s0 && h.s < s.s1;
  for (const w of walls) {
    if (w.along !== along) continue;
    const line = s.wall === 'B' || s.wall === 'R' ? w.at : w.at + w.thick;
    if (Math.abs(line - s.at) < 1e-6 && s.s1 > w.from + 1e-6 && s.s0 < w.to - 1e-6) return w.holes.filter(mine).map((h) => ({ ...h, gap: CASING.wide }));
  }
  return house.openings.filter((o) => o.wall === s.wall && mine(o)).map((o) => ({ ...o, gap: CASING.wide }));
}

const CASING = { wide: 0.09, deep: 0.022 };
/** Mouldings that furniture stands against take the light this often along the wall, metres. */
const LIT = 0.45;

function drawRoom(k: Kit, s: Space, look: RoomLook, y: number, top: number, cut: { floor: Rect[]; ceiling: Rect[] }, walls: readonly InnerWall[], house: Fittings): void {
  const box: Room = { a0: s.box.s0, a1: s.box.s1, b0: s.box.t0, b1: s.box.t1, y0: y, y1: top };
  k.floor(box, look.floor, [...s.not, ...cut.floor]);
  k.ceiling(box, look.ceiling ?? CEILING, [...s.not, ...cut.ceiling]);
  const dado = look.dado ? y + look.dado[0] : y;
  const sides = s.sides.map((side) => ({ side, holes: holesOn(side, walls, house) }));
  for (const { side, holes } of sides) {
    const r = sideRoom(side, y, top);
    if (look.dado) k.wall(r, side.wall, look.dado[1], holes, y, dado);
    // (a finger past the ceiling, so no light comes in along the corner)
    k.wall(r, side.wall, look.walls, holes, dado, top + 0.012);
  }
  const run = (profile: readonly P2[], at: number, f: Finish, step?: number, open?: Rect[]): void => {
    const [low, high] = [at + Math.min(...profile.map((p) => p[1])), at + Math.max(...profile.map((p) => p[1]))];
    k.round(s.ring, sides.map(({ side, holes }) => holes.filter((h) => h.y0 < high - 1e-6 && h.y1 + h.gap > low + 1e-6).map((h): [number, number] => [h.s - h.w / 2 - h.gap, h.s + h.w / 2 + h.gap]).concat(overWell(side, open))), at, profile, f, step);
  };
  if (look.skirting === 'wood') run(PROFILE.skirting, y, house.joinery, LIT);
  if (look.skirting === 'stone') run(PROFILE.tileSkirting, y, finish('slab', 0xb9a98f, 0.3), LIT);
  if (look.cornice !== 'none') run(look.cornice === 'deep' ? PROFILE.cornice : PROFILE.smallCornice, top, CEILING, undefined, cut.ceiling);
  if (look.dado) {
    const [, f] = look.dado;
    if (f.stuff === 'wood') run(PROFILE.dado, dado - 0.03, f, LIT);
    else if (f.stuff === 'glaze') run(PROFILE.capTile, dado - 0.02, finish('smooth', 0x5b7480, 0.15), LIT);
    else run(PROFILE.line, dado - 0.012, LINE, LIT);
  }
  if (look.band) paintedBand(k, box, top);
}

/** Where a wall runs along holes in the ceiling: no cornice there. */
function overWell(s: Side, open: readonly Rect[] = []): [number, number][] {
  const back = s.wall === 'F' || s.wall === 'B';
  return open.filter((r) => Math.abs((back ? (s.wall === 'F' ? r.t0 : r.t1) : s.wall === 'L' ? r.s0 : r.s1) - s.at) < 0.01).map((r): [number, number] => (back ? [r.s0, r.s1] : [r.t0, r.t1]));
}

/** The painted ceiling: a coloured band round the room and a thin gold line inside it. */
function paintedBand(k: Kit, r: Room, top: number): void {
  const ring = (inset: number, wide: number, colour: number): void => {
    const [a0, a1, b0, b1] = [r.a0 + inset, r.a1 - inset, r.b0 + inset, r.b1 - inset];
    if (a1 - a0 < 1 || b1 - b0 < 1) return;
    const f = finish('paint', colour);
    for (const [p0, p1, q0, q1] of [[a0, a1, b0, b0 + wide], [a0, a1, b1 - wide, b1], [a0, a0 + wide, b0 + wide, b1 - wide], [a1 - wide, a1, b0 + wide, b1 - wide]]) k.mesh.plane([p0, q0, top - 0.008], [p1 - p0, 0, 0], [0, q1 - q0, 0], [0, 0, -1], f, { layer: 'fit', uv0: [p0, q0] });
  };
  ring(0.4, 0.13, CEILING_PAINT.band);
  ring(0.62, 0.03, CEILING_PAINT.line);
}

/** An arch or a door between two rooms: lined, framed on both sides, a leaf standing open. */
function fitHole(k: Kit, w: InnerWall, h: InnerHole, house: Fittings, y: number): void {
  const [low, high]: [Side, Side] = w.along === 'a' ? [{ wall: 'B', at: w.at, s0: w.from, s1: w.to }, { wall: 'F', at: w.at + w.thick, s0: w.from, s1: w.to }] : [{ wall: 'R', at: w.at, s0: w.from, s1: w.to }, { wall: 'L', at: w.at + w.thick, s0: w.from, s1: w.to }];
  const paint = h.kind === 'arch' ? DRESSED : house.joinery;
  const near = sideRoom(low, y, h.y1);
  k.reveal(near, low.wall, h, w.thick, paint, SILL);
  for (const s of [low, high]) k.casing(sideRoom(s, y, h.y1), s.wall, h, paint, CASING.wide, CASING.deep, y);
  if (!h.leaf) return;
  const [end, into] = h.leaf;
  const s = into < 0 ? low : high;
  const r = sideRoom(s, y, h.y1);
  const hinge = h.s + (end * h.w) / 2;
  doorLeaf(k, (q, d, up) => k.on(r, s.wall, hinge + end * (0.012 + d), 0.03 + q, up), h.w - 0.03, y + 0.008, h.y1 - y - 0.02, house.timber);
}

/** How deep a door that stays shut sits in its wall. */
const SHUT = 0.07;

/** What is in an opening of a wall round the rooms (`inside`: where those walls are): its lining and frame, and its leaves standing open. */
export function fitOpening(k: Kit, panes: Pane[], o: ShellOpening, t: number, house: Fittings, inside: Rect): void {
  const side: Side = { wall: o.wall, at: { F: inside.t0, B: inside.t1, L: inside.s0, R: inside.s1 }[o.wall], s0: 0, s1: o.wall === 'F' || o.wall === 'B' ? k.f.W : k.f.D };
  const r = sideRoom(side, o.y0, o.y1);
  const w = o.wall;
  if (o.kind === 'closed') {
    k.reveal(r, w, o, SHUT, house.joinery, house.joinery);
    k.casing(r, w, o, house.joinery, CASING.wide, CASING.deep);
    // (it fills its frame: a gap too thin to see would only sparkle)
    doorLeaf(k, (s, d, y) => k.on(r, w, o.s - o.w / 2 - 0.004 + s, d - SHUT, y), o.w + 0.008, o.y0 + 0.002, o.y1 - o.y0 + 0.002, house.timber);
    return;
  }
  k.reveal(r, w, o, t, LIME, SILL);
  skylight(k, r, w, o, t);
  k.casing(r, w, o, house.joinery, CASING.wide, CASING.deep);
  const at = (s: number, d: number, y: number): P3 => k.on(r, w, s, d, y);
  if (o.kind === 'window' || o.kind === 'stair' || o.kind === 'hatch') {
    // the window board: a stone sill with a rounded front, into the room
    const deep = o.kind === 'hatch' ? 0.16 : 0.055;
    const [q0, q1] = [at(o.s - o.w / 2 - 0.12, 0, o.y0 - 0.035), at(o.s + o.w / 2 + 0.12, deep, o.y0 + 0.002)];
    k.mesh.box(q0[0], q1[0], q0[1], q1[1], q0[2], q1[2], SILL, { bevel: 0.006 });
    if (deep > 0.1) k.solid(Math.min(q0[0], q1[0]), Math.max(q0[0], q1[0]), Math.min(q0[1], q1[1]), Math.max(q0[1], q1[1]), q0[2], q1[2]);
    k.mesh.front = true;
    if (o.kind !== 'hatch') openWindow(k, panes, r, w, o, t, house.joinery, { folded: o.kind === 'stair' });
    k.mesh.front = false;
    return;
  }
  // doors: two leaves open against the sides of a deep reveal
  const lw = o.w / 2 - 0.05;
  // (over an arched one's leaves is a bar, and a fixed light above that)
  const h = o.y1 - (o.rise ?? 0) - o.y0 - (o.rise ? 0.09 : 0.05);
  k.mesh.front = true;
  if (o.rise) {
    const y = o.y1 - o.rise;
    const [p, q] = [at(o.s - o.w / 2, -0.12, y - 0.045), at(o.s + o.w / 2, -0.06, y)];
    k.mesh.box(p[0], q[0], p[1], q[1], p[2], q[2], house.joinery, { bevel: 0.004, skip: Kit.along(w)[0] ? ['a0', 'a1'] : ['b0', 'b1'] });
    fanlight(k, panes, r, w, o, -0.09, house.joinery);
  }
  for (const e of [-1, 1] as const) {
    const s0 = o.s + (e * o.w) / 2;
    doorLeaf(k, (s, d, y) => at(s0 - e * (0.004 + d), -0.05 + s, y), lw, o.y0, h, o.kind === 'door' ? house.timber : house.joinery, o.kind === 'door' ? {} : { panes, face: [-Kit.along(w)[0] * e, -Kit.along(w)[1] * e, 0] });
  }
  k.mesh.front = false;
}

/** The floor above the stairs, as rectangles round the open well. */
export function wellFloor(f: Frame, t: number): Rect[] {
  return cutHoles({ s0: t, s1: f.W - t, t0: t, t1: f.D - t }, wellOf(f).up);
}

function stairUp(k: Kit, plan: InteriorPlan, w: Well, rooms: readonly RoomLook[], ceil: number, house: HousePlan): void {
  const top = plan.floorHeight;
  const rise = top / (WELL.lower + WELL.upper);
  flight(k, { a: WELL.wall, b: w.start, y: 0, way: [0, 1], over: [1, 0], width: WELL.flight, steps: WELL.lower, rise, going: WELL.going, open: 'far' }, TREAD, RISER, LIME);
  const ly = WELL.lower * rise;
  landing(k, WELL.wall, w.side, w.gallery, w.back, ly);
  flight(k, { a: w.side, b: w.gallery, y: ly, way: [1, 0], over: [0, 1], width: WELL.gallery, steps: WELL.upper, rise, going: WELL.going, open: 'near', base: ly - 0.2 }, TREAD, RISER, LIME);
  // the edges of the hole above (at the head of the stairs the flight itself closes it)
  const hall = rooms[rooms.length - 1];
  wellWalls(k, w, ceil + 0.01, top, (rooms.find((r) => r.in[1] > k.f.D / 2) ?? hall).walls, house.openings.filter((o) => o.kind === 'stair'));
  const edge = (a0: number, b0: number, a1: number, b1: number, n: P3): void => k.mesh.plane([a0, b0, ceil], [a1 - a0, b1 - b0, 0], [0, 0, top - ceil], n, CEILING);
  const [hole] = w.up;
  edge(hole.s0, hole.t0, hole.s1, hole.t0, [0, 1, 0]);
  edge(hole.s1, hole.t0, hole.s1, hole.t1, [-1, 0, 0]);
  edge(w.top, hole.t1, hole.s1, hole.t1, [0, -1, 0]);
  // railings: up the flight, round the landing, along the hole above
  const e = w.side - 0.035;
  railing(k, [[e, w.start + 0.05, rise - 0.02], [e, w.gallery - 0.02, ly]], 0.9, HANDRAIL);
  const side = w.gallery + 0.035;
  newel(k, w.side - 0.005, w.gallery + 0.01, ly - rise, ly + rise + 0.95);
  railing(k, [[w.side + 0.03, side, ly + rise], [w.top, side, top]], 0.9, HANDRAIL);
  railing(k, [[w.top + 0.06, w.gallery + 0.05, top], [WELL.far + 0.05, w.gallery + 0.05, top], [WELL.far + 0.05, w.start - 0.1, top], [WELL.wall + 0.03, w.start - 0.1, top]], 0.9, HANDRAIL);
}

/** A stone landing in a corner: its top, its underside and the edges that show. */
function landing(k: Kit, a0: number, a1: number, b0: number, b1: number, y: number): void {
  k.mesh.plane([a0, b0, y], [a1 - a0, 0, 0], [0, b1 - b0, 0], [0, 0, 1], TREAD);
  k.mesh.plane([a0, b0, y - 0.2], [a1 - a0, 0, 0], [0, b1 - b0, 0], [0, 0, -1], LIME);
  k.mesh.plane([a1, b0, y - 0.2], [0, b1 - b0, 0], [0, 0, 0.16], [1, 0, 0], LIME);
  k.solid(a0, a1, b0, b1, y - 0.2, y, true);
}
