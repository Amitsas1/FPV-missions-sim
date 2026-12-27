import type { Built } from './built';
import { CELLAR, type Cellar } from './cellar';
import type { Frame } from './frame';
import type { InteriorPlan } from './interiors';
import { type Rect, cutHoles } from './rects';
import { type Finish, type P3, finish } from './rooms';
import { Kit, type Opening, PROFILE, type Room, WHITE, type Wall, archLine } from './roomKit';
import { type Pane, doorLeaf, flight, bulkhead, handrail, openWindow, pendant, railing } from './roomJoinery';

/**
 * The insides of the five houses you can fly into: a front room and a stair
 * hall on each floor, a stone stair round an open well from the cellar to
 * the top, and (in some) a vaulted cellar with its own way in from outside.
 */

/** The stair hall's well, measured from the back wall's inside face: it is the same in every house. */
export const WELL = {
  /** The open hole beside the flight, and the gallery behind it. */
  width: 2.6,
  flight: 1.1,
  gallery: 1.1,
  going: 0.28,
};

/** An opening in an outside wall, as the rooms see it: along a for front and back walls, along b for side walls. */
export interface ShellOpening extends Opening {
  wall: Wall;
  floor: number;
  kind: 'door' | 'window' | 'balcony';
}

interface Palette {
  walls: Finish;
  dado: Finish;
  up: Finish;
  floor: Finish;
  hall: Finish;
  upFloor: Finish;
  timber: Finish;
  trim: Finish;
}

const LIME = finish('lime', 0xf1eadb);
const TREAD = finish('slab', 0xe9dfca);
const RISER = finish('slab', 0xf3ecdc, 0.7);
const STONE = finish('ashlar', 0xf0e6d2);
const FLAGS = finish('flags', 0xe6dcc8);
const CEILING = finish('paint', 0xf3f0e6);
const HANDRAIL = finish('wood', 0x7a4a2a, 0.35);

export interface HouseRooms {
  kit: Kit;
  panes: Pane[];
}

/** Builds the rooms of one house into `out`; `openings` are the holes in its outside walls. */
export function buildRooms(out: Built, f: Frame, plan: InteriorPlan, openings: readonly ShellOpening[], cellar: Cellar | null): HouseRooms {
  const k = new Kit(f, out);
  out.rooms = k.mesh;
  const panes: Pane[] = [];
  const p: Palette = {
    walls: finish('paint', plan.paint),
    dado: finish('paint', 0xdfe6e2, 0.4),
    up: finish('paint', 0xe9dfcb),
    floor: finish('cement', 0xffffff),
    hall: finish('marble', 0xffffff),
    upFloor: finish('terrazzo', 0xffffff),
    timber: finish('wood', 0x8a5a34, 0.4),
    trim: WHITE,
  };
  const t = plan.wallT;
  const fh = plan.floorHeight;
  const pB = plan.partitionB as number;
  const PART = 0.12;
  const back0 = pB + PART;
  const { W, D } = f;
  const well = wellOf(f, plan);
  for (let floor = 0; floor < plan.floors; floor++) {
    const y = floor * fh;
    const top = floor < plan.floors - 1 ? y + fh - 0.25 : plan.floors * fh - 0.3;
    const front: Room = { a0: t, a1: W - t, b0: t, b1: pB, y0: y, y1: top };
    const back: Room = { a0: t, a1: W - t, b0: back0, b1: D - t, y0: y, y1: top };
    const arch: Opening = { s: plan.doorA, w: 1.4, y0: y, y1: y + 2.6, rise: 0.7 };
    const here = (w: Wall, r: Room): ShellOpening[] => openings.filter((o) => o.floor === floor && o.wall === w && (w === 'F' || w === 'B' || (o.s > r.b0 && o.s < r.b1)));
    const paint = floor === 0 ? p.walls : p.up;

    // ---- the front room ----
    k.floor(front, floor === 0 ? p.floor : p.upFloor);
    k.ceiling(front, CEILING);
    for (const w of ['F', 'L', 'R'] as const) k.wall(front, w, paint, here(w, front));
    k.wall(front, 'B', paint, [arch]);
    // ---- the stair hall ----
    const hole: Rect[] = [];
    if (floor > 0) hole.push(...well.up);
    if (floor === 0 && cellar) hole.push(well.down);
    k.floor(back, floor === 0 ? p.hall : p.upFloor, hole);
    k.ceiling(back, CEILING, floor < plan.floors - 1 ? well.up : []);
    for (const w of ['B', 'L', 'R'] as const) k.wall(back, w, paint, here(w, back));
    k.wall(back, 'F', paint, [arch]);
    // the wall between them
    k.wallSolid({ s0: t, s1: W - t, t0: y, t1: top }, 'a', pB, back0, [arch]);
    k.reveal(front, 'B', arch, PART, p.trim, floor === 0 ? finish('slab', 0xe9e2d2) : finish('slab', 0xe9e2d2));
    k.casing(front, 'B', arch, p.trim, 0.12, 0.026, y);
    k.casing(back, 'F', arch, p.trim, 0.12, 0.026, y);

    for (const [r, walls] of [[front, ['F', 'L', 'R', 'B']], [back, ['B', 'L', 'R', 'F']]] as const) {
      for (const w of walls) {
        const inner = (r === front && w === 'B') || (r === back && w === 'F');
        const list: Opening[] = inner ? [arch] : here(w, r);
        k.run(r, w, PROFILE.skirting, y, p.trim, list, 'fit', inner ? 0.12 : 0.09);
        k.run(r, w, r === front ? PROFILE.cornice : PROFILE.smallCornice, top, p.trim, [], 'fit');
        if (inner) continue;
        for (const o of here(w, r)) fitOpening(k, panes, r, w, o, t, p);
      }
    }
    pendant(k, w0Lamp(well, W, t), (back0 + D - t) / 2, top, 0.7, 12);
    if (floor < plan.floors - 1) stairUp(k, f, plan, well, y, top, paint);
  }
  // the ground floor bears on the ground, or on the cellar's vault (see buildCellar)
  k.solid(t, W - t, t, cellar ? pB : D - t, -0.25, 0, true);
  if (cellar) buildCellar(k, f, plan, well, cellar, panes);
  return { kit: k, panes };
}

function fitOpening(k: Kit, panes: Pane[], r: Room, w: Wall, o: ShellOpening, t: number, p: Palette): void {
  k.reveal(r, w, o, t, p.trim, finish('slab', 0xefe6d4));
  skylight(k, r, w, o, t);
  k.casing(r, w, o, p.trim, 0.085, 0.022, o.kind === 'window' ? o.y0 : o.y0);
  if (o.kind === 'window') {
    // the window board: a stone sill with a rounded front, into the room
    const at = (s: number, d: number, y: number): P3 => k.on(r, w, s, d, y);
    const [q0, q1] = [at(o.s - o.w / 2 - 0.12, 0, o.y0 - 0.035), at(o.s + o.w / 2 + 0.12, 0.055, o.y0 + 0.002)];
    k.mesh.box(q0[0], q1[0], q0[1], q1[1], q0[2], q1[2], finish('slab', 0xefe6d4), { bevel: 0.006 });
    openWindow(k, panes, r, w, o, t, p.trim);
    return;
  }
  // doors: a frame, and two leaves open against the sides of a deep reveal
  const lw = o.w / 2 - 0.05;
  const into = Kit.into(w);
  const h = o.y1 - o.y0 - 0.05;
  for (const side of [-1, 1] as const) {
    const s0 = o.s + (side * o.w) / 2;
    doorLeaf(k, (s, d, y) => k.on(r, w, s0 - side * (0.004 + d), -0.05 + s, y), lw, o.y0, h, o.kind === 'door' ? p.timber : p.trim, o.kind === 'door' ? {} : { panes, face: [-Kit.along(w)[0] * side, -Kit.along(w)[1] * side, 0] });
  }
  void into;
}

/** Tells the baker that daylight comes in here. */
function skylight(k: Kit, r: Room, w: Wall, o: Opening, t: number): void {
  const u = Kit.along(w);
  k.mesh.portal(k.on(r, w, o.s - o.w / 2, -t - 0.01, o.y0), [u[0] * o.w, u[1] * o.w, 0], [0, 0, o.y1 - o.y0], Kit.into(w));
}

/** Middle of the hall beside the well. */
const w0Lamp = (w: Well, W: number, t: number): number => (w.far + (w.sign > 0 ? W - t : t)) / 2;

interface Well {
  /** The side the flight is on: +1 if a grows away from the wall. */
  sign: 1 | -1;
  /** The wall's inside face, and the well's far edge. */
  wall: number;
  far: number;
  /** b where the flight starts, where the gallery starts, and the back wall. */
  start: number;
  gallery: number;
  back: number;
  /** Holes in the floor above, and in the ground floor over the cellar. */
  up: Rect[];
  down: Rect;
  rise: number;
}

/** Where the second, short flight reaches the floor above, from the wall. */
const UP = { lower: 13, upper: 4 };

export function wellOf(f: Frame, plan: InteriorPlan): Well {
  const t = plan.wallT;
  const right = plan.doorA < f.W / 2;
  const sign = right ? -1 : 1;
  const wall = right ? f.W - t : t;
  const at = (d: number): number => wall + sign * d;
  const back = f.D - t;
  const gallery = back - WELL.gallery;
  const start = gallery - (UP.lower - 1) * WELL.going;
  const span = (p: number, q: number): [number, number] => [Math.min(at(p), at(q)), Math.max(at(p), at(q))];
  const [a0, a1] = span(0, WELL.width);
  const reach = WELL.flight + (UP.upper - 1) * WELL.going;
  const [c0, c1] = span(0, reach);
  return {
    sign,
    wall,
    far: at(WELL.width),
    start,
    gallery,
    back,
    up: [{ s0: a0, s1: a1, t0: start - 0.05, t1: gallery }, { s0: c0, s1: c1, t0: gallery, t1: back }],
    down: { s0: a0, s1: a1, t0: start - 0.05, t1: gallery },
    rise: plan.floorHeight / (UP.lower + UP.upper),
  };
}

/** The floor above the stairs, as rectangles round the open well. */
export function wellFloor(f: Frame, plan: InteriorPlan): Rect[] {
  const t = plan.wallT;
  return cutHoles({ s0: t, s1: f.W - t, t0: t, t1: f.D - t }, wellOf(f, plan).up);
}

/** The house's own walls where the well passes a floor, from the ceiling below to the floor above. */
function wellWalls(k: Kit, w: Well, r: { s0: number; s1: number; t0: number; t1: number }, y0: number, y1: number, f: Finish): void {
  k.mesh.plane([w.wall, r.t0, y0], [0, r.t1 - r.t0, 0], [0, 0, y1 - y0], [w.sign, 0, 0], f, { uv0: [r.t0, y0] });
  if (r.t1 >= w.back - 1e-6) k.mesh.plane([r.s0, w.back, y0], [r.s1 - r.s0, 0, 0], [0, 0, y1 - y0], [0, -1, 0], f, { uv0: [r.s0, y0] });
}

function stairUp(k: Kit, f: Frame, plan: InteriorPlan, w: Well, y: number, ceil: number, paint: Finish): void {
  const at = (d: number): number => w.wall + w.sign * d;
  const { rise } = w;
  const low = { a: w.wall, b: w.start, y, way: [0, 1], over: [w.sign, 0], width: WELL.flight, steps: UP.lower, rise, going: WELL.going, open: 'far' } as const;
  flight(k, low, TREAD, RISER, LIME);
  // the quarter landing
  const ly = y + UP.lower * rise;
  landing(k, at(0), at(WELL.flight), w.gallery, w.back, ly);
  flight(k, { a: at(WELL.flight), b: w.gallery, y: ly, way: [w.sign, 0], over: [0, 1], width: WELL.gallery, steps: UP.upper, rise, going: WELL.going, open: 'near' }, TREAD, RISER, LIME);
  // the edges of the hole above
  const top = y + plan.floorHeight;
  for (const r of w.up) wellWalls(k, w, r, ceil, top, paint);
  for (const r of w.up) {
    const o = (a0: number, b0: number, a1: number, b1: number, n: P3): void => k.mesh.plane([a0, b0, ceil], [a1 - a0, b1 - b0, 0], [0, 0, top - ceil], n, CEILING);
    if (r === w.up[0]) {
      o(r.s0, r.t0, r.s1, r.t0, [0, 1, 0]);
      o(w.far, r.t0, w.far, r.t1, [-w.sign, 0, 0]);
      const from = at(WELL.flight + (UP.upper - 1) * WELL.going);
      o(Math.min(from, w.far), r.t1, Math.max(from, w.far), r.t1, [0, -1, 0]);
    } else {
      const edge = at(WELL.flight + (UP.upper - 1) * WELL.going);
      o(edge, r.t0, edge, r.t1, [-w.sign, 0, 0]);
    }
  }
  // railings: up the flight, round the landing, along the hole above
  const e = at(WELL.flight - 0.035);
  const nose = (i: number): number => y + (i + 1) * rise;
  railing(k, [[e, w.start + 0.05, nose(0) - 0.02], [e, w.gallery - 0.02, ly]], 0.9, HANDRAIL);
  const side = w.gallery + 0.035;
  const reach = at(WELL.flight + (UP.upper - 1) * WELL.going);
  railing(k, [[at(WELL.flight + 0.03), side, ly + rise], [reach, side, top]], 0.9, HANDRAIL);
  const edge = w.far - w.sign * -0.05;
  railing(k, [[reach + w.sign * 0.06, w.gallery - 0.05 + 0.1, top], [edge, w.gallery + 0.05, top], [edge, w.start - 0.1, top], [w.wall + w.sign * 0.03, w.start - 0.1, top]], 0.9, HANDRAIL);
  void handrail;
  void f;
}

/** A stone landing in a corner: its top, its underside and the edges that show. */
function landing(k: Kit, a0: number, a1: number, b0: number, b1: number, y: number): void {
  const [p, q] = [Math.min(a0, a1), Math.max(a0, a1)];
  k.mesh.plane([p, b0, y], [q - p, 0, 0], [0, b1 - b0, 0], [0, 0, 1], TREAD);
  k.mesh.plane([p, b0, y - 0.2], [q - p, 0, 0], [0, b1 - b0, 0], [0, 0, -1], LIME);
  k.mesh.plane([p, b0, y - 0.2], [q - p, 0, 0], [0, 0, 0.16], [0, -1, 0], LIME);
  k.mesh.plane([a1, b0, y - 0.2], [0, b1 - b0, 0], [0, 0, 0.16], [Math.sign(a1 - a0), 0, 0], LIME);
  k.solid(p, q, b0, b1, y - 0.2, y, true);
}

/**
 * The cellar: a barrel vault of squared stone over an earth-cool room,
 * beside the bottom of the stair well, and a door to the outside in the end
 * wall, on the vault's axis.
 */
function buildCellar(k: Kit, f: Frame, plan: InteriorPlan, w: Well, c: Cellar, panes: Pane[]): void {
  const t = plan.wallT;
  const pB = plan.partitionB as number;
  const y0 = c.floor;
  const b0 = pB + 0.12;
  const b1 = f.D - t;
  const slab = -0.25;
  const wall = CELLAR.wall;
  // the hall at the bottom of the stairs, and the vaulted room beside it
  const inner = w.far;
  const outer = w.sign > 0 ? f.W - t : t;
  const hall: Room = { a0: Math.min(w.wall, inner), a1: Math.max(w.wall, inner), b0, b1, y0, y1: slab };
  const vault: Room = { a0: Math.min(inner + w.sign * wall, outer), a1: Math.max(inner + w.sign * wall, outer), b0, b1, y0, y1: slab };
  const toward: Wall = w.sign > 0 ? 'R' : 'L';
  const from: Wall = w.sign > 0 ? 'L' : 'R';
  const mid = (b0 + b1) / 2;
  const arch: Opening = { s: mid, w: 2.0, y0, y1: Math.min(y0 + 2.25, slab - 0.12), rise: 0.7 };
  const outside: Opening = { s: c.at, w: CELLAR.door.w, y0, y1: y0 + CELLAR.door.h, rise: CELLAR.door.rise };

  // ---- the hall ----
  k.floor(hall, FLAGS);
  k.ceiling(hall, LIME, [w.down]);
  k.wall(hall, 'F', STONE);
  k.wall(hall, 'B', STONE);
  k.wall(hall, from, STONE);
  k.wall(hall, toward, STONE, [arch]);
  k.reveal(hall, toward, arch, wall, STONE, FLAGS);
  k.wallSolid({ s0: b0, s1: b1, t0: y0, t1: slab }, 'b', Math.min(inner, inner + w.sign * wall), Math.max(inner, inner + w.sign * wall), [arch]);
  // the hole in the ground floor: its edges, and rails round it
  const d = w.down;
  const edge = (p: P3, u: P3, n: P3): void => k.mesh.plane(p, u, [0, 0, -slab], n, CEILING);
  edge([d.s0, d.t0, slab], [d.s1 - d.s0, 0, 0], [0, 1, 0]);
  edge([d.s0, d.t1, slab], [d.s1 - d.s0, 0, 0], [0, -1, 0]);
  edge([inner, d.t0, slab], [0, d.t1 - d.t0, 0], [-w.sign, 0, 0]);
  wellWalls(k, w, d, slab, 0, STONE);
  // the ground floor over the cellar holds now: a slab, with the well left open
  const slabTop = 0;
  for (const r of cutHoles({ s0: t, s1: f.W - t, t0: b0 - 0.12, t1: b1 }, [d])) k.solid(r.s0, r.s1, r.t0, r.t1, slab, slabTop, true);
  // ---- the stair down: under the stair up, falling the same way it does ----
  const rise = -c.floor / c.steps;
  const e = w.wall + w.sign * (WELL.flight - 0.035);
  const foot = w.gallery - (c.steps - 1) * c.going;
  flight(k, { a: w.wall, b: foot, y: y0, way: [0, 1], over: [w.sign, 0], width: WELL.flight, steps: c.steps, rise, going: c.going, open: 'far' }, TREAD, RISER, STONE);
  railing(k, [[e, foot + 0.05, y0 + rise - 0.02], [e, w.gallery - 0.02, 0]], 0.9, HANDRAIL);
  const far = inner + w.sign * 0.05;
  railing(k, [[w.wall + w.sign * (WELL.flight + 0.05), w.gallery + 0.05, 0], [far, w.gallery + 0.05, 0], [far, w.start - 0.1, 0], [w.wall + w.sign * (WELL.flight + 0.04), w.start - 0.1, 0]], 0.9, HANDRAIL);

  // ---- the vault: springing from the long walls, its crown under the slab ----
  const crown = slab - 0.06;
  const rises = Math.min(CELLAR.vaultRise, crown - y0 - 1.0);
  const spring = crown - rises;
  k.floor(vault, FLAGS);
  k.wall(vault, 'F', STONE, [], y0, spring);
  k.wall(vault, 'B', STONE, [], y0, spring);
  const line = archLine(b1 - b0, rises, 24);
  const parts = 6;
  k.mesh.sheet(
    line.map(([s, y]): P3[] => Array.from({ length: parts + 1 }, (_, i): P3 => [vault.a0 + ((vault.a1 - vault.a0) * i) / parts, mid + s, spring + y])),
    (r) => [0, -line[r][0], -line[r][1] - 0.5],
    STONE,
  );
  // its end walls, up to the curve
  for (const [side, o] of [[from, arch], [toward, outside]] as const) endWall(k, vault, side, STONE, o, spring, line, mid);
  // solid above the curve
  const layers = 7;
  for (let i = 0; i < layers; i++) {
    const [p, q] = [(rises * i) / layers, (rises * (i + 1)) / layers];
    const half = Math.max(0, ...line.filter(([, y]) => y >= (p + q) / 2).map(([s]) => s));
    k.solid(vault.a0, vault.a1, b0, mid - half, spring + p, spring + q);
    k.solid(vault.a0, vault.a1, mid + half, b1, spring + p, spring + q);
  }
  k.solid(vault.a0, vault.a1, b0, b1, crown, slab);
  // ---- lamps ----
  const long = vault.a1 - vault.a0;
  for (const q of [0.28, 0.75]) pendant(k, vault.a0 + long * q, mid, crown, 0.32, 14);
  bulkhead(k, [w.wall + w.sign * 1.95, b1, y0 + 1.95], [0, -1], 9);
  // ---- round it all: the walls in the ground, and the floor ----
  const [w0, w1] = [Math.min(w.wall, outer), Math.max(w.wall, outer)];
  k.solid(w0 - t, w1 + t, b0 - 0.3, b1 + t, y0 - 0.3, y0);
  k.solid(w0 - t, w1 + t, b0 - 0.3, b0, y0, slab);
  k.solid(w0 - t, w1 + t, b1, b1 + t, y0, slabTop, true);
  const [h0, h1] = w.sign > 0 ? [w0 - t, w0] : [w1, w1 + t];
  k.solid(h0, h1, b0, b1, y0, slabTop, true);
  // the outside wall with the door in it
  const [d0, d1] = w.sign > 0 ? [w1, w1 + t] : [w0 - t, w0];
  k.wallSolid({ s0: b0, s1: b1, t0: y0, t1: slabTop }, 'b', d0, d1, [outside]);
  k.reveal(vault, toward, outside, t, STONE, FLAGS);
  skylight(k, vault, toward, outside, t);
  // two old plank doors, open against the wall outside
  void panes;
}

/** An end wall under a vault: flat, its top following the curve. */
function endWall(k: Kit, r: Room, w: Wall, f: Finish, o: Opening, spring: number, line: readonly (readonly [number, number])[], mid: number): void {
  k.wall(r, w, f, [o], r.y0, Math.max(spring, o.y1));
  const into = Kit.into(w);
  const base = Math.max(spring, o.y1);
  // above the door's head: slices up to the curve
  for (let i = 0; i + 1 < line.length; i++) {
    const [[s0, h0], [s1, h1]] = [line[i], line[i + 1]];
    const [t0, t1] = [spring + h0, spring + h1];
    if (t0 <= base && t1 <= base) continue;
    const at = (s: number, y: number): P3 => k.on(r, w, mid + s, 0, y);
    const pts = [at(s0, base), at(s1, base), at(s1, Math.max(base, t1)), at(s0, Math.max(base, t0))].filter((p, j, l) => j === 0 || Math.hypot(p[0] - l[j - 1][0], p[1] - l[j - 1][1], p[2] - l[j - 1][2]) > 1e-6);
    if (pts.length >= 3) k.mesh.face(pts, into, f, pts.map((p): [number, number] => [w === 'L' || w === 'R' ? p[1] : p[0], p[2]]));
  }
}

/** The passage outside a cellar's door: open to the sky, between stone walls that hold the ground back. */
export function cellarPassage(out: Built, f: Frame, c: Cellar): void {
  const k = new Kit(f, out);
  out.rooms = k.mesh;
  const [half, t] = [CELLAR.passage / 2, CELLAR.wall];
  // in its own coordinates: `d` out from the house, `s` along its wall
  const P = (d: number, s: number): [number, number] => (c.side === 'R' ? [f.W + d, c.at + s] : c.side === 'L' ? [-d, c.at + s] : [c.at + s, f.D + d]);
  const span = (d0: number, d1: number, s0: number, s1: number): [number, number, number, number] => {
    const [p, q] = [P(d0, s0), P(d1, s1)];
    return [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1])];
  };
  const y = c.floor;
  const L = c.passage;
  const top = 0.32;
  const way = P(1, 0).map((v, i) => v - P(0, 0)[i]) as [number, number];
  const side = P(0, 1).map((v, i) => v - P(0, 0)[i]) as [number, number];
  k.mesh.plane([...P(0, -half), y], [way[0] * L, way[1] * L, 0], [side[0] * 2 * half, side[1] * 2 * half, 0], [0, 0, 1], FLAGS);
  k.solid(...span(0, L, -half - t, half + t), y - 0.3, y);
  for (const e of [-1, 1] as const) {
    const [s0, s1] = [e * half, e * (half + t)];
    // both faces, the top's coping, and the end towards the lower ground
    k.mesh.plane([...P(0, s0), y], [way[0] * L, way[1] * L, 0], [0, 0, top - y], [-side[0] * e, -side[1] * e, 0], STONE);
    k.mesh.plane([...P(0, s1), -0.6], [way[0] * L, way[1] * L, 0], [0, 0, top + 0.6], [side[0] * e, side[1] * e, 0], STONE);
    k.mesh.plane([...P(L, s0), y - 0.4], [side[0] * e * t, side[1] * e * t, 0], [0, 0, top - y + 0.4], [way[0], way[1], 0], STONE);
    k.mesh.box(...span(0, L + 0.04, s0 - e * 0.04, s1 + e * 0.04), top, top + 0.08, TREAD, { bevel: 0.012, layer: 'shell' });
    k.solid(...span(0, L, s0, s1), y - 0.4, top + 0.08, true);
  }
}
