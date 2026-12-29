import { type ArchWall, archSolids } from './arches';
import { type Built, type Poly, addPoly, emptyBuilt } from './built';
import { UNDER_FLOOR } from './cellar';
import { Frame } from './frame';
import { CORNICE, FOOT, between } from './houseFronts';
import { balcony as stoneBalcony } from './houseOutsides';
import { type ShellOpening, drawStorey, fitOpening } from './houseRooms';
import { ARCHES, BALCONY, type Face, HOUSE_COLOURS as C, type HousePaint, type Planned, balconySlab, cooler, houseParts, houseRandom, houseStyle, houseWallColour, upperFloor, wallFaces } from './houses';
import { type FaceHole, TRIM, colonnette, moulding, quoins, stone, surround } from './houseStones';
import type { BuildingSpec, Side } from './layout';
import type { OpenRoom } from './openRooms';
import { OPENINGS, archWall, wall } from './outerWall';
import { type Rect, cutHoles } from './rects';
import { BRASS, IRON, doorLeaf, fanlight, railing } from './roomJoinery';
import { Kit, type Opening, type Wall, archLine } from './roomKit';
import { type BoxSide, type Finish, type P3, RoomMesh, finish } from './rooms';
import { sideRoom } from './spaces';

/**
 * An ordinary house of the village with a room or two you can fly into
 * (openRooms.ts). It is the same house as before, storey by storey and
 * window by window (houses.ts says what goes where), but made for real: its
 * walls have holes in them, its closed windows and doors sit back in the wall
 * in frames of their own, and the stone round them stands out from it.
 */

/** The outside of the wall, which every opening is cut through; behind it the house is solid, but for its rooms. */
const SKIN = 0.16;
/** How far back in the wall the glass and the doors that stay shut are. */
const BACK = 0.13;
const SIDE = { F: 's', B: 'n', L: 'w', R: 'e' } as const satisfies Record<Wall, Side>;
const WALL = { s: 'F', n: 'B', w: 'L', e: 'R' } as const satisfies Record<Side, Wall>;

const WOOD = finish('wood', 0x6b5140, 0.5);
const WHITE = finish('smooth', 0xe9e5da, 0.42);
const PLASTER = finish('paint', 0xeae2d2, 0.8);
const CONCRETE = finish('lime', 0xb9b3a8);
const CAST = finish('slab', 0xaaa69d, 0.9);
const NIGHT = finish('smooth', 0x17120e, 0.9);
/** The band at each floor: its slope leans so far that its light is not taken for that of the flat edge under it (see spotIds). */
const COURSE = [[0, -0.12], [0.035, -0.12], [0.035, -0.07], [0.075, -0.03], [0.075, 0.03], [0, 0.055]] as const;

/** The concrete frame of an unfinished house: its walls of blocks are filled in between. */
const FRAME = 0x8f8d88;
/** Dressed stone as the rooms' sheet has it: a shade paler than its picture outside. */
const stoneOf = (colour: number): Finish => colour === FRAME ? finish('slab', FRAME, 0.9) : finish('slab', colour === C.dressed ? 0xe2d4b8 : colour === C.quarry[0] ? 0xd8caae : colour === C.quarry[1] ? 0xe9ddc4 : colour);

/** One part of a house with walls straight up: all of it, or what is under a stepped-back top floor and that floor. */
interface Block {
  spec: BuildingSpec;
  frame: Frame;
  y0: number;
  y1: number;
  floors: number[];
  faces: Face[];
  /** Its openings by side, as seen from outside. */
  holes: Record<Side, FaceHole[]>;
}

export function openHouse(spec: BuildingSpec, out: Built, rooms: readonly OpenRoom[]): void {
  const planned: Planned[] = [];
  let paint: HousePaint = { door: C.door[0], shutter: C.shutter[0] };
  houseParts(spec, out, (what, p) => {
    planned.push(what);
    paint = p;
  });
  const fh = spec.floorHeight;
  const top = upperFloor(spec);
  const [h, last] = [spec.floors * fh, spec.floors - 1];
  const step = top.terrace ? last * fh : h;
  const mesh = new RoomMesh(new Frame(spec));
  out.rooms = mesh;
  const all = Array.from({ length: spec.floors }, (_, f) => f);
  const block = (s: BuildingSpec, y0: number, y1: number, floors: number[]): Block => ({ spec: s, frame: new Frame(s), y0, y1, floors, faces: wallFaces(s.x0, s.z0, s.x1, s.z1), holes: { n: [], s: [], e: [], w: [] } });
  const blocks = [block(spec, 0, step, top.terrace ? all.slice(0, -1) : all)];
  if (top.terrace) blocks.push(block({ ...spec, x0: top.x0, x1: top.x1, z0: top.z0, z1: top.z1 }, step, h, [last]));
  for (const b of blocks) {
    const mine = planned.filter((p) => b.floors.includes(p.floor));
    const inside = rooms.filter((r) => b.floors.includes(r.floor));
    new Maker(spec, out, b, mesh, paint, mine, inside).make();
  }
}

/** The openings of a room, at their height in the house. */
export function openingsOf(room: OpenRoom, floorHeight: number): ShellOpening[] {
  const y = room.floor * floorHeight;
  return room.openings.map((o) => ({ ...o, y0: o.y0 + y, y1: o.y1 + y }));
}

/** How high a room of an open house is: up to the slab over it. */
export const ceilingOf = (spec: BuildingSpec, floor: number): number => (floor + 1) * spec.floorHeight - OPENINGS.slab;

class Maker {
  private readonly k: Kit;
  private readonly style;
  private readonly old: boolean;
  /** What the mason makes, for the rooms' mesh. */
  private readonly stones = emptyBuilt();
  /** The side of the house each stone is on, 1 to 4. */
  private readonly sides = new Map<Poly, number>();
  private readonly balconies: { face: Face; s0: number; s1: number; y0: number; y1: number }[] = [];
  private readonly joinery: Finish;
  private readonly timber: Finish;
  private readonly jamb: Finish;
  private readonly shuttered: boolean;

  constructor(
    private readonly spec: BuildingSpec,
    private readonly out: Built,
    private readonly b: Block,
    mesh: RoomMesh,
    private readonly paint: HousePaint,
    private readonly planned: readonly Planned[],
    private readonly rooms: readonly OpenRoom[],
  ) {
    this.k = new Kit(b.frame, out, new RoomMesh(b.frame, mesh));
    this.style = houseStyle(spec);
    this.old = this.style === 'stone' || this.style === 'tiled';
    this.joinery = this.style === 'stone' ? WOOD : WHITE;
    this.timber = finish('wood', paint.door, 0.5);
    this.jamb = this.style === 'stone' ? stoneOf(C.quarry[0]) : this.style === 'bare' ? CONCRETE : PLASTER;
    this.shuttered = planned.some((p) => p.kind === 'window' && p.shutters);
  }

  make(): void {
    const { b } = this;
    this.core();
    for (const r of this.rooms) this.room(r);
    for (const p of this.planned) this.shut(p);
    const colour = houseWallColour(this.spec);
    for (const f of b.faces) {
      const holes = b.holes[f.side];
      const world = holes.map((o) => ({ s: this.world(f, (o.s0 + o.s1) / 2), w: o.s1 - o.s0, y0: o.y0, y1: o.y1 }));
      wall(this.out, b.spec, f.side, b.y0, b.y1, SKIN, world, colour, colour, true);
      holes.forEach((o, i) => {
        if (o.round) this.corners(f, o, archWall(b.spec, f.side, SKIN), world[i].s, colour);
      });
    }
    this.dress();
    this.pour();
  }

  /** The wall over the shoulders of an arch: one flat piece in each corner, up to just outside the curve; the ring of stones on it hides that small gap. */
  private corners(f: Face, o: FaceHole, w: ArchWall, mid: number, colour: number): void {
    const r = (o.s1 - o.s0) / 2;
    const cut = r * (2 - Math.SQRT2);
    for (const [s, e] of [[o.s0, 1], [o.s1, -1]]) addPoly(this.out, [f.at(s, o.y1, 0), f.at(s + e * cut, o.y1, 0), f.at(s, o.y1 - cut, 0)], f.out, colour);
    archSolids(this.out, w, mid - r, mid + r, o.y1, colour);
  }

  /** From a place along a wall as you see it from outside to a (or b), and back. */
  private along(w: Wall, s: number): number {
    return w === 'B' ? this.b.frame.W - s : w === 'L' ? this.b.frame.D - s : s;
  }

  /** The same place on the building's own x (or z). */
  private world(f: Face, s: number): number {
    const p = f.at(s, 0, 0);
    return f.side === 'n' || f.side === 's' ? p[0] : p[2];
  }

  private get inner(): Rect {
    const { W, D } = this.b.frame;
    return { s0: SKIN, s1: W - SKIN, t0: SKIN, t1: D - SKIN };
  }

  /** What is behind the walls: solid, but for the rooms. */
  private core(): void {
    const { k, inner } = this;
    const { W, D } = this.b.frame;
    const fh = this.spec.floorHeight;
    const put = (r: Rect, y0: number, y1: number): void => k.solid(r.s0, r.s1, r.t0, r.t1, y0, y1, true);
    for (const floor of this.b.floors) {
      const y = floor * fh;
      const rooms = this.rooms.filter((r) => r.floor === floor);
      if (!rooms.length) {
        put(inner, y, y + fh);
        continue;
      }
      const top = ceilingOf(this.spec, floor);
      const t = OPENINGS.wall;
      const wide = rooms.map(({ area: r }): Rect => ({ s0: r.s0 <= t ? SKIN : r.s0, s1: r.s1 >= W - t - 1e-6 ? W - SKIN : r.s1, t0: r.t0 <= t ? SKIN : r.t0, t1: r.t1 >= D - t - 1e-6 ? D - SKIN : r.t1 }));
      for (const r of cutHoles(inner, wide)) put(r, y, top);
      put(inner, top, y + fh);
      rooms.forEach((room, i) => {
        const e = wide[i];
        const holes = (w: Wall): ShellOpening[] => openingsOf(room, fh).filter((o) => o.wall === w && o.kind !== 'closed');
        const a = { s0: e.s0, s1: e.s1, t0: y, t1: top };
        const c = { s0: e.t0, s1: e.t1, t0: y, t1: top };
        if (e.t0 === SKIN) k.wallSolid(a, 'a', SKIN, t, holes('F'));
        if (e.t1 === D - SKIN) k.wallSolid(a, 'a', D - t, D - SKIN, holes('B'));
        if (e.s0 === SKIN) k.wallSolid(c, 'b', SKIN, t, holes('L'));
        if (e.s1 === W - SKIN) k.wallSolid(c, 'b', W - t, W - SKIN, holes('R'));
        if (!floor) k.solid(Math.min(e.s0, room.area.s0 - 0.15), Math.max(e.s1, room.area.s1 + 0.15), Math.min(e.t0, room.area.t0 - 0.15), Math.max(e.t1, room.area.t1 + 0.15), UNDER_FLOOR, 0, true);
      });
    }
  }

  private room(room: OpenRoom): void {
    const { k, b } = this;
    const fh = this.spec.floorHeight;
    const openings = openingsOf(room, fh);
    const fittings = { openings, joinery: room.joinery ?? this.joinery, timber: room.timber ?? this.timber };
    drawStorey(k, room, room.area, room.floor * fh, ceilingOf(this.spec, room.floor), fittings);
    if (room.rooms.some((r) => r.skirting === 'none')) this.joints(room, room.floor * fh, openings);
    for (const o of openings) {
      fitOpening(k, k.mesh.panes, o, OPENINGS.wall, fittings, room.area);
      if (o.kind === 'closed') {
        this.behind(o, room.area);
        continue;
      }
      const s = this.along(o.wall, o.s);
      // (no shutters where there is no room for them: between the arches over a balcony)
      const tight = openings.some((q) => q !== o && q.wall === o.wall && Math.abs(q.s - o.s) < o.w + q.w / 2 + 0.3);
      const folded = o.kind === 'window' && this.shuttered && !tight ? o.w / 2 : 0;
      const hole: FaceHole = { s0: s - o.w / 2, s1: s + o.w / 2, y0: o.y0, y1: o.y1, kind: o.kind, round: o.rise !== undefined, shutter: folded };
      const face = b.faces.find((f) => f.side === SIDE[o.wall]) as Face;
      b.holes[face.side].push(hole);
      if (folded) this.shutters(face, hole);
    }
  }

  /** The dark behind a door that stays shut: daylight would show between it and its frame in bright dots. */
  private behind(o: ShellOpening, area: Rect): void {
    const { mesh } = this.k;
    const [e, deep] = [0.12, 0.09];
    const [p, q, up] = [o.s - o.w / 2 - e, o.s + o.w / 2 + e, o.y1 - o.y0 + 2 * e];
    const y = o.y0 - e;
    const at = { F: [p, area.t0 - deep], B: [p, area.t1 + deep], L: [area.s0 - deep, p], R: [area.s1 + deep, p] }[o.wall];
    const along: P3 = o.wall === 'F' || o.wall === 'B' ? [q - p, 0, 0] : [0, q - p, 0];
    const into = ({ F: [0, 1, 0], B: [0, -1, 0], L: [1, 0, 0], R: [-1, 0, 0] } satisfies Record<Wall, P3>)[o.wall];
    mesh.plane([at[0], at[1], y], along, [0, 0, up], into, NIGHT, { loose: true, layer: 'fit' });
  }

  /** Where a wall stands straight on the floor, with no skirting over the joint: a finger's breadth of floor that runs in under it. */
  private joints(room: OpenRoom, y: number, openings: readonly ShellOpening[]): void {
    const { s0, s1, t0, t1 } = room.area;
    const [out, lap] = [0.03, 0.004];
    for (const w of ['F', 'B', 'L', 'R'] as const) {
      const long = w === 'F' || w === 'B';
      const doors = openings.filter((o) => o.wall === w && o.y0 <= y + 0.05).map((o) => ({ s0: o.s - o.w / 2, s1: o.s + o.w / 2, t0: -1, t1: 1 }));
      const [lo, hi] = long ? [s0, s1] : [t0, t1];
      const [a, b] = { F: [t0 - out, t0 + lap], B: [t1 - lap, t1 + out], L: [s0 - out, s0 + lap], R: [s1 - lap, s1 + out] }[w];
      for (const r of cutHoles({ s0: lo, s1: hi, t0: a, t1: b }, doors)) {
        const look = room.rooms[0].floor;
        this.k.mesh.plane([long ? r.s0 : a, long ? a : r.s0, y + 0.0004], long ? [r.s1 - r.s0, 0, 0] : [b - a, 0, 0], long ? [0, b - a, 0] : [0, r.s1 - r.s0, 0], [0, 0, 1], look, { loose: true, layer: 'fit' });
      }
    }
  }

  /** Is this where a room has its own openings? (Its inside walls show no windows that are not there.) */
  private taken(p: Planned): boolean {
    const w = WALL[p.face.side];
    const s = this.along(w, p.s);
    const { W, D } = this.b.frame;
    return this.rooms.some(({ floor, area: r, openings }) => {
      if (floor !== p.floor) return false;
      const [lo, hi, at] = w === 'F' || w === 'B' ? [r.s0, r.s1, w === 'F' ? r.t0 <= OPENINGS.wall : r.t1 >= D - OPENINGS.wall - 1e-6] : [r.t0, r.t1, w === 'L' ? r.s0 <= OPENINGS.wall : r.s1 >= W - OPENINGS.wall - 1e-6];
      if (!at) return false;
      if (p.kind === 'cooler') return openings.some((o) => o.wall === w && Math.abs(o.s - s) < (o.w + p.w) / 2 + 0.1 && o.y0 < 0.85);
      return s + p.w / 2 > lo && s - p.w / 2 < hi;
    });
  }

  /** Makes what the house has here, shut. */
  private shut(p: Planned): void {
    const { k, b } = this;
    const { face } = p;
    const w = WALL[face.side];
    if (p.kind === 'arches' || p.kind === 'glass') this.balcony(p);
    if (this.taken(p)) return;
    if (p.kind === 'cooler') {
      cooler(this.out, face, p.s, p.y, C);
      return;
    }
    const put = (s: number, wide: number, y0: number, y1: number, kind: FaceHole['kind'], round: boolean, shutter = 0): void => {
      const o: Opening = { s: this.along(w, s), w: wide, y0, y1, ...(round ? { rise: wide / 2 } : {}) };
      const hole: FaceHole = { s0: s - wide / 2, s1: s + wide / 2, y0, y1, kind, round, shutter };
      b.holes[face.side].push(hole);
      if (shutter) this.shutters(face, hole);
      this.pane(face, hole, kind === 'door');
      k.mesh.front = true;
      const r = sideRoom({ wall: w, at: { F: SKIN, B: b.frame.D - SKIN, L: SKIN, R: b.frame.W - SKIN }[w], s0: 0, s1: w === 'F' || w === 'B' ? b.frame.W : b.frame.D }, y0, y1);
      k.reveal(r, w, o, SKIN, this.jamb, null);
      if (kind === 'door') this.door(r, w, o);
      else this.sashes(r, w, o, kind === 'balcony');
      k.mesh.front = false;
    };
    if (p.kind === 'window') put(p.s, p.w, p.y, p.y + p.h, 'window', p.round, p.shutters ? p.w / 2 : 0);
    else if (p.kind === 'door') put(p.s, p.w, p.y, p.y + p.h, 'door', p.round);
    else if (p.kind === 'glass') put(p.s, p.w, p.y + (p.balcony ? 0.02 : 0.012), p.y + p.h, 'balcony', false);
    else for (const i of [-1, 0, 1]) put(p.s + i * (ARCHES.w + ARCHES.gap), ARCHES.w, p.y + (i ? 0.75 : 0), p.y + 2.65, i ? 'window' : 'balcony', true);
  }

  /** What is seen in a closed opening from any distance: a pane with a room behind it, or a painted door. */
  private pane(f: Face, h: FaceHole, door: boolean): void {
    const r = (h.s1 - h.s0) / 2;
    const spring = h.round ? h.y1 - r : h.y1;
    const at = (s: number, y: number): number[] => f.at(s, y, -BACK);
    const round = h.round ? archLine(2 * r, r, 12).map(([s, y]) => at(h.s0 + r + s, spring + y)) : [];
    if (door) {
      addPoly(this.out, [at(h.s0, h.y0), at(h.s1, h.y0), at(h.s1, spring), at(h.s0, spring)], f.out, this.paint.door, true);
      if (h.round) addPoly(this.out, round, f.out, C.glass, true);
    } else addPoly(this.out, h.round ? [at(h.s0, h.y0), at(h.s1, h.y0), ...round.reverse()] : [at(h.s0, h.y0), at(h.s1, h.y0), at(h.s1, h.y1), at(h.s0, h.y1)], f.out, C.glass, true);
  }

  /** The woodwork of a closed window: a frame, two leaves that meet in the middle, bars; over them the fixed light of a round one. */
  private sashes(r: ReturnType<typeof sideRoom>, w: Wall, o: Opening, tall: boolean): void {
    const { k, joinery: f } = this;
    const u = Kit.along(w)[0] ? 'a' : 'b';
    // (nobody sees their backs)
    const hidden: BoxSide = ({ F: 'b1', B: 'b0', L: 'a1', R: 'a0' } as const)[w];
    const glass = SKIN - BACK;
    const bar = (s0: number, s1: number, y0: number, y1: number, out: number, skip: readonly BoxSide[]): void => {
      const [p, q] = [k.on(r, w, s0, -glass, y0), k.on(r, w, s1, -glass - out, y1)];
      k.mesh.box(p[0], q[0], p[1], q[1], y0, y1, f, { skip: [hidden, ...skip], loose: true });
    };
    const ends: readonly BoxSide[] = [`${u}0`, `${u}1`];
    const [s0, s1] = [o.s - o.w / 2, o.s + o.w / 2];
    const spring = o.y1 - (o.rise ?? 0);
    const t = 0.045;
    bar(s0, s0 + t, o.y0, spring, 0.055, [`${u}0`, 'y0', 'y1']);
    bar(s1 - t, s1, o.y0, spring, 0.055, [`${u}1`, 'y0', 'y1']);
    bar(s0 + t, s1 - t, spring - t, spring, 0.055, o.rise ? ends : [...ends, 'y1']);
    bar(s0 + t, s1 - t, o.y0, o.y0 + 0.03, 0.055, [...ends, 'y0']);
    const [lo, hi, stile] = [o.y0 + 0.03, spring - t, 0.05];
    for (const e of [-1, 1] as const) {
      const [a, z] = e < 0 ? [s0 + t, o.s] : [o.s, s1 - t];
      bar(a, a + stile, lo, hi, 0.034, ['y0', 'y1']);
      bar(z - stile, z, lo, hi, 0.034, ['y0', 'y1']);
      const foot = tall ? 0.42 : 0.085;
      bar(a + stile, z - stile, lo, lo + foot, 0.034, [...ends, 'y0']);
      bar(a + stile, z - stile, hi - stile, hi, 0.034, [...ends, 'y1']);
      const n = Math.max(1, Math.round((hi - lo - foot) / 0.5) - 1);
      for (let i = 1; i <= n; i++) {
        const y = lo + foot + ((hi - stile - lo - foot) * i) / (n + 1);
        bar(a + stile, z - stile, y - 0.011, y + 0.011, 0.024, ends);
      }
    }
    // the strip that covers where the leaves meet
    bar(o.s - 0.018, o.s + 0.018, lo, hi, 0.046, ['y0', 'y1']);
    if (o.rise) fanlight(k, [], r, w, o, -glass - 0.026, f, true);
  }

  /** A front door that stays shut: one leaf or two in the wall, and a fixed light over a round-topped one. */
  private door(r: ReturnType<typeof sideRoom>, w: Wall, o: Opening): void {
    const { k } = this;
    const spring = o.y1 - (o.rise ?? 0);
    const head = o.rise ? 0.08 : 0.05;
    const face = SKIN - BACK;
    const u = Kit.along(w)[0] ? 'a' : 'b';
    const [p, q] = [k.on(r, w, o.s - o.w / 2, -face, spring - head), k.on(r, w, o.s + o.w / 2, -face - 0.07, spring)];
    k.mesh.box(p[0], q[0], p[1], q[1], p[2], q[2], this.joinery, { skip: [`${u}0`, `${u}1`], bevel: 0.004 });
    if (o.rise) fanlight(k, [], r, w, o, -face - 0.03, this.joinery, true);
    const n = o.w > 1.2 ? 2 : 1;
    const lw = o.w / n - 0.006;
    for (let i = 0; i < n; i++) {
      const [hinge, e] = i ? [o.s + o.w / 2 - 0.003, -1] : [o.s - o.w / 2 + 0.003, 1];
      doorLeaf(k, (s, d, y) => k.on(r, w, hinge + e * s, -face - 0.052 + d, y), lw, o.y0 + 0.024, spring - head - o.y0 - 0.026, this.timber);
    }
  }

  /** Wooden shutters folded back against the wall either side of a window; a round one's have a quarter of its curve each. */
  private shutters(f: Face, h: FaceHole): void {
    const w = h.shutter;
    const r = (h.s1 - h.s0) / 2;
    const gap = h.round ? TRIM.ring : TRIM.wide;
    const [lo, hi] = [h.y0 + 0.02, (h.round ? h.y1 - r : h.y1) - 0.02];
    const wood = finish('wood', this.paint.shutter, 0.6);
    const flat = new RoomMesh(OWN, this.k.mesh);
    flat.front = true;
    for (const e of [-1, 1]) {
      const hinge = e < 0 ? h.s0 - gap - 0.01 : h.s1 + gap + 0.01;
      const at = (s: number, y: number, d: number): number[] => f.at(hinge + e * s, y, d);
      const line: [number, number][] = [[0, lo], [w, lo], ...(h.round ? Array.from({ length: 7 }, (_, i): [number, number] => [w - w * Math.sin((Math.PI * i) / 12), hi + w * Math.cos((Math.PI * i) / 12)]) : [[w, hi] as [number, number], [0, hi] as [number, number]])];
      addPoly(this.out, line.map(([s, y]) => at(s, y, 0.075)), f.out, this.paint.shutter, true);
      const mid = [w / 2, (lo + hi) / 2];
      line.forEach((p, i) => {
        const q = line[(i + 1) % line.length];
        let n = [q[1] - p[1], p[0] - q[0]];
        if (n[0] * (p[0] - mid[0]) + n[1] * (p[1] - mid[1]) < 0) n = n.map((v) => -v);
        const [o, z] = [at(0, 0, 0), at(n[0], n[1], 0)];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        flat.face([at(...p, 0.03), at(...q, 0.03), at(...q, 0.075), at(...p, 0.075)].map(own), own(z.map((v, j) => v - o[j])), wood, [[0, 0], [l, 0], [l, 0.045], [0, 0.045]], 'fit');
      });
      // two hinges, and the catch that holds it against the wall
      for (const y of [lo + 0.2, hi - 0.2]) this.lump(f, hinge + e * 0.02, y, 0.03, 0.07, IRON, 0.085);
      this.lump(f, hinge + e * (w - 0.08), lo - 0.012, 0.018, 0.05, BRASS, 0.095);
    }
  }

  /** A small fitting on a wall. */
  private lump(f: Face, s: number, y: number, w: number, h: number, stuff: Finish, d: number): void {
    const m = new RoomMesh(OWN, this.k.mesh);
    m.front = true;
    const [p, q] = [own(f.at(s - w / 2, y - h / 2, 0.02)), own(f.at(s + w / 2, y + h / 2, d))];
    m.box(p[0], q[0], p[1], q[1], p[2], q[2], stuff);
  }

  private balcony(p: Planned & { kind: 'arches' | 'glass' }): void {
    const { k } = this;
    if (!p.balcony) return;
    let [s0, s1] = [p.s - p.balcony / 2, p.s + p.balcony / 2];
    // (it never ends halfway along a window)
    for (const o of this.rooms.filter((r) => r.floor === p.floor).flatMap((r) => r.openings)) {
      if (SIDE[o.wall] !== p.face.side) continue;
      const [a, b] = [this.along(o.wall, o.s) - o.w / 2, this.along(o.wall, o.s) + o.w / 2];
      if (a < s0 && b > s0 - 0.1) s0 = Math.max(0.1, a - 0.25);
      if (b > s1 && a < s1 + 0.1) s1 = Math.min(p.face.len - 0.1, b + 0.25);
    }
    k.mesh.front = true;
    if (p.kind === 'arches') {
      stoneBalcony(k, [s0, s1, 0.85], p.y);
      this.balconies.push({ face: p.face, s0, s1, y0: p.y - 0.18, y1: p.y + 0.06 });
    } else {
      balconySlab(this.out, p.face, s0, s1, p.y, houseWallColour(this.spec), !p.iron);
      const [y, d] = [p.y + 0.02, BALCONY];
      // its underside, plastered, with a groove along the edge that the rain drips from
      const under = this.style === 'bare' ? CONCRETE : PLASTER;
      const foot = p.y - 0.204;
      k.mesh.plane([s0, 0, foot], [s1 - s0, 0, 0], [0, 0.1 - d, 0], [0, 0, -1], under, { layer: 'shell' });
      k.mesh.box(s0, s1, -d, 0.1 - d, foot - 0.016, foot + 0.004, under, { skip: ['y1'], layer: 'shell', loose: true });
      if (p.iron) railing(k, [[s0 + 0.05, 0, y], [s0 + 0.05, 0.05 - d, y], [s1 - 0.05, 0.05 - d, y], [s1 - 0.05, 0, y]], 0.98, IRON);
      else {
        // a stone cap on the wall, a little wider than it
        const [e, t, up] = [0.025, 0.12, p.y + 1.0];
        const cap = stoneOf(C.dressed);
        k.mesh.box(s0 - e, s1 + e, -d - e, -d + t + e, up - 0.002, up + 0.045, cap, { bevel: 0.008, layer: 'shell', loose: true });
        for (const [a0, a1] of [[s0 - e, s0 + t + e], [s1 - t - e, s1 + e]]) k.mesh.box(a0, a1, -d + t + e, 0, up - 0.002, up + 0.045, cap, { bevel: 0.008, layer: 'shell', loose: true, skip: ['b0', 'b1'] });
      }
      this.balconies.push({ face: p.face, s0, s1, y0: p.y - 0.2, y1: p.y + 0.02 });
    }
    k.mesh.front = false;
  }

  /** The stone and plaster round the openings and along the walls. */
  private dress(): void {
    const { b, stones, style, old } = this;
    const fh = this.spec.floorHeight;
    const chips = houseRandom(`${this.spec.id}/stones`);
    const roof = this.b.y1 === this.spec.floors * fh;
    for (const f of b.faces) {
      const first = stones.polys.length;
      const cut = b.holes[f.side];
      const slabs = this.balconies.filter((q) => q.face.side === f.side).map((q) => ({ ...q, shutter: -TRIM.wide }));
      for (const o of cut) {
        if (style === 'bare') {
          // a bare concrete sill, no more
          if (o.kind !== 'door' && o.kind !== 'balcony') this.lump(f, (o.s0 + o.s1) / 2, o.y0 - 0.035, o.s1 - o.s0 + 0.14, 0.07, CAST, 0.06);
          continue;
        }
        const near = Math.min(1, ...cut.filter((q) => q !== o && q.round && q.y1 === o.y1).map((q) => Math.max(q.s0 - o.s1, o.s0 - q.s1)));
        surround(stones, f, o, near, style === 'stone' ? chips : () => 0);
        const next = o.round && cut.find((q) => q.round && q.y1 === o.y1 && q.s0 > o.s1 && q.s0 - o.s1 < 0.3);
        if (next) colonnette(stones, f, (o.s1 + next.s0) / 2, Math.max(o.y0, next.y0), o.y1 - Math.max(o.s1 - o.s0, next.s1 - next.s0) / 2 + 0.02);
      }
      const run = (y0: number, y1: number, profile: Parameters<typeof moulding>[4], openings: Parameters<typeof between>[4], colour: number = C.dressed): void => {
        for (const [p, q] of between(0, f.len, y0, y1, openings, TRIM.wide)) moulding(stones, f, p, q, profile, colour, [p === 0, q === f.len]);
      };
      if (!b.y0 && style !== 'bare') {
        // (well into the ground, which falls away in places)
        run(-0.7, 0, [[0.03, -0.7], [0.03, 0]], cut);
        // (in stones of all lengths, no two beside each other quite alike)
        const [foot, tone] = [[[0.03, 0], ...FOOT] as const, houseRandom(`${this.spec.id}/plinth`)];
        for (const [p, q] of between(0, f.len, 0, 0.54, cut, TRIM.wide)) {
          for (let a = p, i = 0; a < q - 1e-6; i++) {
            const left = q - a;
            const e = left < 1.3 ? q : a + 0.62 + tone() * 0.5;
            moulding(stones, f, a, e, foot, style === 'stone' ? [C.quarry[0], C.dressed, C.quarry[1]][Math.floor(tone() * 3)] : C.dressed, [a === 0, e === f.len]);
            a = e;
          }
        }
      }
      const at = (profile: readonly (readonly [number, number])[], y: number): (readonly [number, number])[] => profile.map(([d, q]) => [d, q + y] as const);
      if (style === 'stone') for (const y of b.floors.slice(1).map((n) => n * fh)) run(y - 0.12, y + 0.05, at(COURSE, y), [...cut, ...slabs]);
      if (roof && old) moulding(stones, f, 0, f.len, at(CORNICE, b.y1), C.dressed, [true, true]);
      else if (style !== 'bare') moulding(stones, f, 0, f.len, at(COURSE, b.y1), C.dressed, [true, true]);
      if (style === 'bare') {
        // a beam along the ground, the slab's edge at every floor, and a column at each corner
        const [deep, beam, wide] = [0.018, 0.28, 0.32];
        if (!b.y0) run(-0.7, 0, [[deep, -0.7], [deep, 0], [0, 0]], [], FRAME);
        for (const n of b.floors) {
          const [y0, y1] = [n * fh, (n + 1) * fh];
          run(y1 - beam, y1, [[0, y1 - beam], [deep, y1 - beam], [deep, y1], [0, y1]], cut, FRAME);
          for (const [p, q, inner] of [[-deep, wide, 1], [f.len - wide, f.len + deep, 3]] as const) {
            if (between(p, q, y0, y1, cut, 0.05).some(([m, o]) => m === p && o === q)) stone(stones, f, [[p, n ? y0 : -0.2], [q, n ? y0 : -0.2], [q, y1 - beam], [p, y1 - beam]], deep, FRAME, [inner]);
          }
        }
      }
      if (style === 'stone') {
        const clear = (p: number, q: number, y0: number, y1: number): boolean => between(p, q, y0, y1, [...cut, ...slabs], 0.14).some(([m, n]) => m === p && n === q);
        for (const n of b.floors) {
          const [y0, y1] = [n * fh, (n + 1) * fh];
          quoins(stones, f, n ? y0 + 0.055 : 0.54, y1 - (y1 === b.y1 && roof ? 0.4 : 0.12), clear, chips);
        }
      }
      for (const p of stones.polys.slice(first)) this.sides.set(p, 1 + b.faces.indexOf(f));
    }
  }

  /** Puts the mason's work in the rooms' mesh: it takes the same ready-made light. Its small sides are not drawn from afar. */
  private pour(): void {
    const m = new RoomMesh(OWN, this.k.mesh);
    m.front = true;
    for (const p of this.stones.polys) {
      const n = p.outward;
      const pts = p.points.map(own);
      const flat = Math.abs(n[1]) > 0.7 * Math.hypot(n[0], n[1], n[2]);
      const across = Math.abs(n[0]) > Math.abs(n[2]) ? 1 : 0;
      const uv = p.curve?.uvs ?? pts.map((q): [number, number] => (flat ? [q[0], q[1]] : [q[across], q[2]]));
      m.side = this.sides.get(p) ?? 0;
      m.face(pts, own(n), stoneOf(p.colour), uv, p.detail ? 'fit' : 'shell', null, [], p.curve?.normals.map(own));
    }
    m.side = 0;
    for (const p of this.stones.parts) {
      if (p.drawn) m.box(p.b.min.x, p.b.max.x, p.b.min.z, p.b.max.z, p.b.min.y, p.b.max.y, stoneOf(p.colour), { bevel: 0.006, layer: 'shell', loose: true });
      this.out.parts.push({ ...p, drawn: false });
    }
  }
}

/** The building's own x, y, z, taken as a, b and y. */
const OWN: ConstructorParameters<typeof RoomMesh>[0] = { local: (a, b, y) => [a, y, b], dir: (a, b) => [a, b] };
const own = (p: readonly number[]): P3 => [p[0], p[2], p[1]];
