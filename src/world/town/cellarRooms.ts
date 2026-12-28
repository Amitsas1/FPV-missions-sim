import { CELLAR, type Cellar } from './cellar';
import { WELL, type Well, footOf, wellWalls } from './houseWell';
import type { Rect } from './rects';
import { type Finish, type P2, type P3, finish } from './rooms';
import { Kit, type Opening, type Room, type Wall, archLine, skylight, spandrels } from './roomKit';
import { HANDRAIL, RISER, TREAD, bulb, bulkhead, flight, newel, pendant, railing } from './roomJoinery';

/**
 * The cellars under the houses: the foot of the stairs, arches into one big
 * room, its vaults or beams, a door to the outside, and the open passage
 * between stone walls that leads from there to the lower ground.
 */

const STONE = finish('ashlar', 0xf0e6d2);
const ROUGH = finish('lime', 0xe9dfcb);
const FLAGS = finish('flags', 0xe6dcc8);
/** The cut stones of a cellar's outside door, no two next to each other quite the same colour. */
const DRESSED = [0xf4e8d0, 0xe0d2b6, 0xebdfc6].map((c) => finish('lime', c));
const BEAM = finish('wood', 0x8f6d4c, 0.7);
const BOARDS = finish('wood', 0xb09070, 0.8);
const STEEL = finish('iron', 0x5a3c30, 0.65);
const IRON = finish('iron', 0x2a2a2b, 0.5);
/** Underside of the ground floor's slab, and the top of a vault under it. */
const SLAB = -0.25;
const CROWN = SLAB - 0.06;
/** How many boxes, one over the other, follow a vault's curve down each side. */
const LAYERS = 10;

const sorted = (p: number, q: number): [number, number] => [Math.min(p, q), Math.max(p, q)];

export function buildCellar(k: Kit, c: Cellar, w: Well): void {
  const { D } = k.f;
  const t = CELLAR.wall;
  const y0 = c.floor;
  const b1 = w.back;
  const b0 = b1 - CELLAR.depth;
  const hall: Room = { a0: WELL.wall, a1: WELL.far, b0, b1, y0, y1: SLAB };
  const room: Room = { a0: WELL.far + t, a1: c.a1, b0, b1, y0, y1: SLAB };
  const arches = c.halls.map(([p, q, h]): Opening => ({ s: (p + q) / 2, w: q - p, y0, y1: y0 + h, rise: 0.5 }));
  const door: Opening = { s: c.at, w: c.door, y0, y1: y0 + CELLAR.door.h, rise: CELLAR.door.rise };
  /** The outside door's room, and what its wall has in it. */
  const doorIn = c.side === 'R' || (c.side === 'B' && c.at > WELL.far) ? room : hall;
  const doors = (r: Room, side: Wall): Opening[] => (r === doorIn && side === c.side ? [door] : []);
  const walls = c.ceiling === 'timber' ? ROUGH : STONE;

  // ---- the hall at the foot of the stairs ----
  k.floor(hall, FLAGS);
  k.ceiling(hall, ROUGH, [w.down]);
  // (the walls a finger past floor and ceiling, so no light comes in along the corners)
  const [low, high] = [y0 - 0.012, SLAB + 0.012];
  for (const side of ['F', 'B', 'L'] as const) k.wall(hall, side, walls, doors(hall, side), low, high);
  k.wall(hall, 'R', walls, arches, low, high);
  for (const o of arches) k.reveal(hall, 'R', o, t, STONE, FLAGS);
  k.wallSolid({ s0: b0, s1: b1, t0: y0, t1: SLAB }, 'b', WELL.far, room.a0, arches);
  // the hole in the ground floor: its edges, and rails round it
  const d = w.down;
  const edge = (p: P3, u: P3, n: P3): void => k.mesh.plane(p, u, [0, 0, -SLAB], n, ROUGH);
  edge([d.s0, d.t0, SLAB], [d.s1 - d.s0, 0, 0], [0, 1, 0]);
  // (over the stairs the end of the flight closes it)
  edge([w.side, d.t1, SLAB], [d.s1 - w.side, 0, 0], [0, -1, 0]);
  edge([d.s1, d.t0, SLAB], [0, d.t1 - d.t0, 0], [-1, 0, 0]);
  wellWalls(k, w, SLAB + 0.012, 0, walls);
  const [near, far] = [w.side + 0.05, WELL.far + 0.05];
  railing(k, [[near, w.gallery + 0.05, 0], [far, w.gallery + 0.05, 0], [far, w.start - 0.1, 0], [near, w.start - 0.1, 0]], 0.9, HANDRAIL);
  stairsDown(k, c, w, b0);

  // ---- the big room ----
  k.floor(room, FLAGS);
  const lamps: P2[] = [];
  const long = room.a1 - room.a0;
  const mid = (b0 + b1) / 2;
  if (c.ceiling === 'barrel') {
    const line = archLine(b1 - b0, VAULT.barrel, 24).map(([s, y]): P2 => [mid + s, CROWN - VAULT.barrel + y]);
    barrel(k, room, line, walls);
    for (const [side, o] of [['L', arches], ['R', doors(room, 'R')]] as const) underCurve(k, room, side, walls, o, line);
    lamps.push([room.a0 + long * 0.28, mid], [room.a0 + long * 0.75, mid]);
  } else if (c.ceiling === 'groin') {
    groin(k, room, walls, ROUGH, (side) => (side === 'L' ? arches : doors(room, side)));
    lamps.push([room.a0 + long * 0.25, mid], [room.a0 + long * 0.75, mid]);
  } else {
    for (const side of ['F', 'B', 'R'] as const) k.wall(room, side, walls, doors(room, side));
    k.wall(room, 'L', walls, arches);
    if (c.ceiling === 'timber') timbers(k, room);
    else joists(k, room);
    lamps.push([room.a0 + long * 0.3, mid + 0.1], [room.a0 + long * 0.75, mid + 0.1]);
  }
  for (const [a, b] of lamps) {
    if (c.ceiling === 'timber' || c.ceiling === 'steel') caged(k, a, b, SLAB - 0.2);
    else {
      pendant(k, a, b, CROWN, 0.3, 10);
      // (the rest of its light from lower down and past the shade, as so near the vault that would leave a dark ring on it)
      k.mesh.lamp([a, b, CROWN - 1], 5, undefined, true);
    }
  }
  // the lamp at the foot of the stairs: over the back wall, or beside the door if that is there
  const lamp = 2.4;
  if (doorIn === hall && c.side === 'B' && Math.abs(c.at - lamp) < c.door / 2 + 0.25) bulkhead(k, [WELL.wall, b1 - 0.6, y0 + 1.95], [1, 0], 9);
  else bulkhead(k, [lamp, b1, y0 + 1.95], [0, -1], 9);

  // ---- round it all: the walls in the ground, and the floor ----
  const out = c.a1 + t;
  k.solid(0, out, b0 - t, D, y0 - 0.3, y0);
  k.solid(0, out, b0 - t, b0, y0, SLAB);
  // (beside the cellar, the back wall's foot: a back door's threshold is on it)
  if (out < k.f.W) k.solid(out, k.f.W, b1, D, -0.25, 0);
  k.wallSolid({ s0: 0, s1: out, t0: y0, t1: 0 }, 'a', b1, D, c.side === 'B' ? [door] : []);
  k.wallSolid({ s0: b0, s1: b1, t0: y0, t1: 0 }, 'b', 0, t, c.side === 'L' ? [door] : []);
  k.wallSolid({ s0: b0, s1: b1, t0: y0, t1: 0 }, 'b', c.a1, out, c.side === 'R' ? [door] : []);
  k.reveal(doorIn, c.side, door, t, DRESSED[2], FLAGS);
  skylight(k, doorIn, c.side, door, t);
}

/** How high the vaults rise. */
const VAULT = { barrel: 1.25, groin: 1.05 };

/** The long flight, a landing in the front corner, and three steps out into the hall. */
function stairsDown(k: Kit, c: Cellar, w: Well, b0: number): void {
  const y0 = c.floor;
  const rise = -y0 / CELLAR.steps;
  const foot = footOf(w);
  const ly = y0 + WELL.foot * rise;
  const [a0, a1] = [WELL.wall, w.side];
  flight(k, { a: a0, b: foot, y: ly, base: y0, way: [0, 1], over: [1, 0], width: WELL.flight, steps: CELLAR.steps - WELL.foot, rise, going: WELL.going, open: 'far' }, TREAD, RISER, ROUGH);
  k.mesh.plane([a0, b0, ly], [a1 - a0, 0, 0], [0, foot - b0, 0], [0, 0, 1], TREAD);
  k.mesh.plane([a0, foot, y0], [a1 - a0, 0, 0], [0, 0, ly - y0 - 0.04], [0, 1, 0], ROUGH);
  k.solid(a0, a1, b0, foot, y0, ly, true);
  const end = a1 + (WELL.foot - 1) * WELL.going;
  flight(k, { a: end, b: b0, y: y0, way: [-1, 0], over: [0, 1], width: foot - b0, steps: WELL.foot, rise, going: WELL.going, open: 'far' }, TREAD, RISER, ROUGH);
  const e = a1 - 0.035;
  newel(k, e, foot - 0.035, ly - rise, ly + rise + 0.95);
  // (two rails on one post: at the corner the long flight's first step is already a step higher)
  railing(k, [[end - 0.03, foot - 0.035, y0 + rise], [e, foot - 0.035, ly]], 0.9, HANDRAIL);
  railing(k, [[e, foot - 0.035, ly + rise - 0.02], [e, w.gallery - 0.02, 0]], 0.9, HANDRAIL);
}

/** One long vault over a room, along a; `line`: its curve across, [b, y]. */
function barrel(k: Kit, r: Room, line: readonly P2[], f: Finish): void {
  const parts = 6;
  const mid = (r.b0 + r.b1) / 2;
  k.wall(r, 'F', f, [], r.y0, line[0][1]);
  k.wall(r, 'B', f, [], r.y0, line[0][1]);
  k.mesh.sheet(
    line.map(([b, y]): P3[] => Array.from({ length: parts + 1 }, (_, i): P3 => [r.a0 + ((r.a1 - r.a0) * i) / parts, b, y])),
    (i) => [0, mid - line[i][0], -1],
    f,
  );
  layers(line, (from, to, y, top) => {
    k.solid(r.a0, r.a1, r.b0, from, y, top);
    k.solid(r.a0, r.a1, to, r.b1, y, top);
  });
  k.solid(r.a0, r.a1, r.b0, r.b1, CROWN, SLAB);
}

/** Cuts what is outside a curve ([along, up], symmetrical) into boxes: the clear width is `from` to `to` between heights y and top. */
function layers(line: readonly P2[], put: (from: number, to: number, y: number, top: number) => void): void {
  const [spring, crown] = [line[0][1], Math.max(...line.map((p) => p[1]))];
  const mid = (line[0][0] + line[line.length - 1][0]) / 2;
  const at = (y: number): number => {
    for (let i = 0; i + 1 < line.length; i++) {
      const [[s0, h0], [s1, h1]] = [line[i], line[i + 1]];
      if (h1 >= y - 1e-9 && h1 > h0) return s0 + ((s1 - s0) * Math.max(0, y - h0)) / (h1 - h0);
    }
    return mid;
  };
  // (thinner towards the top, where the curve runs flat)
  const ys = Array.from({ length: LAYERS + 1 }, (_, i) => spring + (crown - spring) * Math.sin((Math.PI / 2) * (i / LAYERS)));
  for (let i = 0; i < LAYERS; i++) {
    const s = at((ys[i] + ys[i + 1]) / 2);
    put(s, 2 * mid - s, ys[i], ys[i + 1]);
  }
}

/** A wall of a vaulted room, up to the vault's curve ([along the wall, up]). */
function underCurve(k: Kit, r: Room, w: Wall, f: Finish, openings: readonly Opening[], line: readonly P2[]): void {
  const [s0, s1] = Kit.span(r, w);
  const top = Math.max(...line.map((p) => p[1]));
  const base = Math.max(line[0][1], ...openings.map((o) => o.y1));
  const holes: Rect[] = [{ s0: 0, s1: s1 - s0, t0: base - r.y0, t1: top - r.y0 }];
  const fill: P2[][] = [];
  const own = ([s, y]: P2): P2 => [s - s0, y - r.y0];
  for (const o of openings) {
    holes.push({ s0: o.s - o.w / 2 - s0, s1: o.s + o.w / 2 - s0, t0: Math.max(0, o.y0 - r.y0), t1: o.y1 - r.y0 });
    if (o.rise) for (const c of spandrels(o)) fill.push(c.map(([s, y]) => own([s + o.s, y + o.y1 - (o.rise as number)])));
  }
  for (let i = 0; i + 1 < line.length; i++) {
    const [p, q] = [line[i], line[i + 1]];
    if (Math.max(p[1], q[1]) <= base + 1e-6) continue;
    // (where the curve crosses the base, the slice starts there)
    const cut = (from: P2, to: P2): P2 => (from[1] >= base ? from : [from[0] + ((to[0] - from[0]) * (base - from[1])) / (to[1] - from[1]), base]);
    const [a, b] = [cut(p, q), cut(q, p)];
    const pts: P2[] = [[a[0], base], [b[0], base]];
    if (b[1] > base + 1e-6) pts.push(b);
    if (a[1] > base + 1e-6) pts.push(a);
    fill.push(pts.map(own));
  }
  const u = Kit.along(w);
  k.mesh.plane(k.on(r, w, s0, 0, r.y0), [u[0] * (s1 - s0), u[1] * (s1 - s0), 0], [0, 0, top - r.y0], Kit.into(w), f, { holes, fill, uv0: [s0, r.y0] });
}

/** Two bays of crossing vaults, a stone rib between them. */
function groin(k: Kit, r: Room, f: Finish, vault: Finish, openings: (w: Wall) => Opening[]): void {
  const rise = VAULT.groin;
  const spring = CROWN - rise;
  const n = 16;
  const mid = (r.a0 + r.a1) / 2;
  const [cb, hb] = [(r.b0 + r.b1) / 2, (r.b1 - r.b0) / 2];
  const ha = (r.a1 - r.a0) / 4;
  const angles = Array.from({ length: n + 1 }, (_, i) => -Math.PI / 2 + (Math.PI * i) / n);
  const curve = (c: number, h: number): P2[] => angles.map((g): P2 => [c + h * Math.sin(g), spring + rise * Math.cos(g)]);
  for (const ca of [r.a0 + ha, r.a1 - ha]) {
    // each bay: four webs, straight across from the crossing's ridges to the walls
    for (const e of [-1, 1]) {
      k.mesh.sheet(
        angles.map((g): P3[] => [0, 0.5, 1].map((q): P3 => [ca + ha * Math.sin(g), cb + e * hb * (Math.abs(Math.sin(g)) * (1 - q) + q), spring + rise * Math.cos(g)])),
        (i) => [-Math.sin(angles[i]), 0, -Math.cos(angles[i]) - 0.05],
        vault,
      );
      k.mesh.sheet(
        angles.map((g): P3[] => [0, 0.5, 1].map((q): P3 => [ca + e * ha * (Math.abs(Math.sin(g)) * (1 - q) + q), cb + hb * Math.sin(g), spring + rise * Math.cos(g)])),
        (i) => [0, -Math.sin(angles[i]), -Math.cos(angles[i]) - 0.05],
        vault,
      );
    }
    const bay: Room = { ...r, a0: ca - ha, a1: ca + ha };
    for (const w of ['F', 'B'] as const) underCurve(k, bay, w, f, openings(w).filter((o) => o.s > bay.a0 && o.s < bay.a1), curve(ca, ha));
    layers(curve(cb, hb), (from, to, y, top) => {
      const g = Math.asin((to - cb) / hb);
      const [l, m] = [ca - ha * Math.sin(g), ca + ha * Math.sin(g)];
      for (const [p, q] of [[bay.a0, l], [m, bay.a1]]) for (const [s, z] of [[r.b0, from], [to, r.b1]]) k.solid(p, q, s, z, y, top);
    });
  }
  for (const w of ['L', 'R'] as const) underCurve(k, r, w, f, openings(w), curve(cb, hb));
  k.solid(r.a0, r.a1, r.b0, r.b1, CROWN, SLAB);
  // the rib, on flat piers against the walls
  const [wide, deep] = [0.36, 0.08];
  const [p, q] = [mid - wide / 2, mid + wide / 2];
  const under = angles.map((g): P2 => [cb + (hb - deep) * Math.sin(g), spring + (rise - deep) * Math.cos(g)]);
  const over = curve(cb, hb);
  k.mesh.sheet(under.map(([b, y]): P3[] => [[p, b, y], [q, b, y]]), (i) => [0, -Math.sin(angles[i]), -Math.cos(angles[i])], STONE);
  for (const [a, e] of [[p, -1], [q, 1]] as const) k.mesh.sheet(under.map(([b, y], i): P3[] => [[a, b, y], [a, ...over[i]]]), () => [e, 0, 0], STONE);
  for (const [b, e] of [[r.b0, 1], [r.b1, -1]] as const) {
    const [z0, z1] = sorted(b, b + e * deep);
    k.mesh.box(p, q, z0, z1, r.y0, spring, STONE, { layer: 'shell', skip: ['y0', 'y1', e > 0 ? 'b0' : 'b1'] });
    k.solid(p, q, z0, z1, r.y0, spring);
    // a moulded stone where the rib springs
    k.mesh.box(p - 0.04, q + 0.04, ...sorted(b, b + e * (deep + 0.05)), spring - 0.11, spring, TREAD, { bevel: 0.02, layer: 'shell', skip: [e > 0 ? 'b0' : 'b1'] });
  }
  layers(under, (from, to, y, top) => {
    k.solid(p, q, r.b0, from, y, top);
    k.solid(p, q, to, r.b1, y, top);
  });
}

/** Squared timbers a hand's width apart from the wall's plaster, carrying boards. */
function timbers(k: Kit, r: Room): void {
  k.mesh.plane([r.a0, r.b0, SLAB], [r.a1 - r.a0, 0, 0], [0, r.b1 - r.b0, 0], [0, 0, -1], BOARDS, { turned: true });
  const n = 6;
  for (let i = 0; i < n; i++) {
    const b = r.b0 + ((r.b1 - r.b0) * (i + 0.5)) / n;
    k.mesh.box(r.a0, r.a1, b - 0.08, b + 0.08, SLAB - 0.18, SLAB, BEAM, { bevel: 0.012, layer: 'shell', skip: ['a0', 'a1', 'y1'] });
    k.solid(r.a0, r.a1, b - 0.08, b + 0.08, SLAB - 0.18, SLAB);
  }
}

/** Steel joists with shallow vaults of plastered brick between them, as they built around 1930. */
function joists(k: Kit, r: Room): void {
  const n = 7;
  const step = (r.a1 - r.a0) / n;
  const low = SLAB - 0.17;
  const flange = 0.055;
  for (let i = 0; i < n; i++) {
    const [p, q] = [r.a0 + i * step + (i ? flange : 0), r.a0 + (i + 1) * step - (i < n - 1 ? flange : 0)];
    const line = archLine(q - p, 0.12, 8).map(([s, y]): P2 => [(p + q) / 2 + s, low + 0.012 + y]);
    k.mesh.sheet(line.map(([a, y]): P3[] => [0, 1, 2, 3].map((j): P3 => [a, r.b0 + ((r.b1 - r.b0) * j) / 3, y])), (j) => [(p + q) / 2 - line[j][0], 0, -1], ROUGH);
    if (!i) continue;
    const a = r.a0 + i * step;
    k.mesh.box(a - flange, a + flange, r.b0, r.b1, low, low + 0.012, STEEL, { layer: 'shell', skip: ['b0', 'b1', 'y1'] });
    k.solid(a - flange, a + flange, r.b0, r.b1, low, SLAB);
  }
  k.solid(r.a0, r.a1, r.b0, r.b1, SLAB - 0.08, SLAB);
}

/** A bulb in a wire cage, screwed to a beam. */
function caged(k: Kit, a: number, b: number, y: number): void {
  k.mesh.lathe(a, b, y - 0.05, [[0.05, 0], [0.055, 0.02], [0.05, 0.05]], IRON, 12);
  bulb(k, a, b, y - 0.1, 11);
  for (let i = 0; i < 4; i++) {
    const [c, s] = [Math.cos((Math.PI * i) / 4), Math.sin((Math.PI * i) / 4)];
    k.mesh.tube([[a + 0.045 * c, b + 0.045 * s, y - 0.05], [a + 0.06 * c, b + 0.06 * s, y - 0.12], [a, b, y - 0.2], [a - 0.06 * c, b - 0.06 * s, y - 0.12], [a - 0.045 * c, b - 0.045 * s, y - 0.05]], 0.004, IRON, 4, 'fit', false);
  }
  k.solid(a - 0.06, a + 0.06, b - 0.06, b + 0.06, y - 0.2, y);
}

/** How far that ring of stones and the facing round it stand out from the house, metres. */
const RING = { deep: 0.24, out: 0.065, facing: 0.03, stones: 9 };

/** The passage outside a cellar's door: open to the sky, between stone walls that step down with the ground. */
export function cellarPassage(k: Kit, c: Cellar): void {
  const { f, mesh } = k;
  const [half, t] = [CELLAR.passage / 2, CELLAR.wall];
  // in its own coordinates: `d` out from the house, `s` along its wall
  const P = (d: number, s: number): P2 => (c.side === 'R' ? [f.W + d, c.at + s] : c.side === 'L' ? [-d, c.at + s] : [c.at + s, f.D + d]);
  const turn = (d: number, s: number): P2 => [P(d, s)[0] - P(0, 0)[0], P(d, s)[1] - P(0, 0)[1]];
  const span = (d0: number, d1: number, s0: number, s1: number): [number, number, number, number] => {
    const [p, q] = [P(d0, s0), P(d1, s1)];
    return [...sorted(p[0], q[0]), ...sorted(p[1], q[1])];
  };
  const y = c.floor;
  const end = c.passage + CELLAR.apron;
  const [way, side] = [turn(1, 0), turn(0, 1)];
  const across: P3 = [side[0] * 2 * half, side[1] * 2 * half, 0];
  const back: P3 = [-way[0], -way[1], 0];

  // the paving (the cellar's own slabs run on out of the door), steps up from it, and a sill where it ends
  const steps = c.steps ?? [[end - 0.3, y + 0.002] as const];
  // (it runs on a little under the sill, or one could see down between them)
  const [a0, a1, b0, b1] = span(0, steps[0][0] + 0.03, -half, half);
  k.floor({ a0, a1, b0, b1, y0: y, y1: 0 }, FLAGS);
  k.solid(...span(0, end, -half - t, half + t), y - 1, y);
  const thick = 0.05;
  steps.forEach(([d, top], i) => {
    const before = i ? steps[i - 1][1] : y;
    const to = i + 1 < steps.length ? steps[i + 1][0] : end + 0.02;
    const up = top - before > thick;
    if (up) {
      mesh.plane([...P(d, -half), before], across, [0, 0, top - thick - before], back, RISER);
      k.solid(...span(d, end, -half, half), before, top);
    }
    mesh.box(...span(up ? d - 0.02 : d, to, -half, half), top - thick, top, TREAD, { bevel: 0.012, layer: 'shell' });
  });
  // (the ground outside lies lower, by up to a step)
  const last = steps[steps.length - 1][1] - thick;
  mesh.plane([...P(end, -half), last - 1], across, [0, 0, 1], [way[0], way[1], 0], STONE, { uv0: [c.at - half, last - 1] });

  for (const [e, tops] of [[-1, c.tops.low], [1, c.tops.high]] as const) {
    const [s0, s1] = [e * half, e * (half + t)];
    const high = tops[0][1] - COPE;
    const foot = y - 1;
    // both faces: one plane each, cut down to the steps of the top. The courses run on round the corner from the house's wall.
    for (const [s, q] of [[s0, -e], [s1, e]]) {
      const holes = tops.slice(1).map(([d1, top], i): Rect => {
        const [p0, p1] = e < 0 ? [end - d1, end - tops[i][0]] : [tops[i][0], d1];
        return { s0: p0, s1: p1, t0: top - COPE - foot, t1: high - foot };
      });
      const from: P3 = [...P(e < 0 ? end : 0, s), foot];
      mesh.plane(from, [-e * back[0] * end, -e * back[1] * end, 0], [0, 0, high - foot], [side[0] * q, side[1] * q, 0], STONE, { holes, uv0: [c.at + s0 - (e < 0 ? end : 0), foot] });
    }
    let from = 0;
    tops.forEach(([d1, top], i) => {
      const next = i + 1 < tops.length ? tops[i + 1][1] - COPE : foot;
      mesh.plane([...P(d1, s0), next], [side[0] * e * t, side[1] * e * t, 0], [0, 0, top - COPE - next], [way[0], way[1], 0], STONE, { uv0: [c.at + s0 + e * d1, next] });
      mesh.box(...span(from, d1 + 0.035, s0 - e * 0.035, s1 + e * 0.035), top - COPE, top, TREAD, { bevel: 0.012, layer: 'shell' });
      k.solid(...span(from, d1, s0, s1), y - 1.5, top, true);
      // a rail wherever one could fall in
      const r = e * (half + t / 2);
      if (top - y > 1.5) railing(k, [[...P(from + 0.05, r), top], [...P(d1 - 0.05, r), top]], 0.9, IRON);
      from = d1;
    });
  }
  doorway(k, c, P, y);
}

/** A flat stone on top of a wall, metres. */
const COPE = 0.08;

/**
 * The end of the passage, round the cellar's door: the house's foot faced
 * with the passage's own stone, and an arch as a mason builds it, wedges on
 * upright stones, standing out a little. `P`: see cellarPassage.
 */
function doorway(k: Kit, c: Cellar, P: (d: number, s: number) => P2, y: number): void {
  const { mesh } = k;
  const half = CELLAR.passage / 2;
  const { h, rise } = CELLAR.door;
  const jamb = c.door / 2;
  const top = c.tops.low[0][1];
  const at = (d: number, s: number, up: number): P3 => [...P(d, s), up];
  const [o, u, w] = [P(0, 0), P(0, 1), P(1, 0)];
  const side: P3 = [u[0] - o[0], u[1] - o[1], 0];
  const way: P3 = [w[0] - o[0], w[1] - o[1], 0];
  const door: Opening = { s: 0, w: c.door, y0: y, y1: y + h, rise };
  const spring = y + h - rise;

  // the facing, and the walls' flat stones carried across it
  const hole: Rect = { s0: half - jamb, s1: half + jamb, t0: 0, t1: h };
  mesh.plane(at(RING.facing, -half, y), [side[0] * 2 * half, side[1] * 2 * half, 0], [0, 0, top - COPE - y], way, STONE, { holes: [hole], fill: spandrels(door).map((q) => q.map(([s, v]): P2 => [s + half, v + h - rise])), uv0: [c.at - half, y] });
  const [p, q] = [at(0, -half + 0.035, top - COPE), at(RING.facing + 0.035, half - 0.035, top)];
  mesh.box(p[0], q[0], p[1], q[1], p[2], q[2], TREAD, { bevel: 0.012, layer: 'shell' });

  // one stone: its outline [along, up], a rounded edge all round its face; `joints`: its sides that lie against the
  // next stone (not drawn: from inside, in the sun, they would show as bright hairs)
  let n = 0;
  const stone = (line: readonly P2[], joints: readonly number[] = []): void => {
    const f = DRESSED[n++ % DRESSED.length];
    const e = 0.012;
    const size = line.length;
    const mid: P2 = [line.reduce((s, v) => s + v[0], 0) / size, line.reduce((s, v) => s + v[1], 0) / size];
    const out = line.map((a, i): P2 => {
      const b = line[(i + 1) % size];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const m: P2 = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
      return m[0] * (a[0] - mid[0]) + m[1] * (a[1] - mid[1]) > 0 ? m : [-m[0], -m[1]];
    });
    const inner = line.map((a, i): P2 => {
      const [m, v] = [out[(i - 1 + size) % size], out[i]];
      const r = e / (1 + m[0] * v[0] + m[1] * v[1]);
      return [a[0] - (m[0] + v[0]) * r, a[1] - (m[1] + v[1]) * r];
    });
    const uv = ([s, v]: P2): [number, number] => [s + n * 0.37, v + n * 0.61];
    mesh.face(inner.map(([s, v]) => at(RING.out, s, v)), way, f, inner.map(uv));
    // (its back, for the hair's breadth of it that shows from inside)
    mesh.face(line.map(([s, v]) => at(0, s, v)), [-way[0], -way[1], 0], f, line.map(uv));
    line.forEach((a, i) => {
      const b = line[(i + 1) % size];
      const [m, l] = [out[i], Math.hypot(b[0] - a[0], b[1] - a[1])];
      const flat: P3 = [side[0] * m[0], side[1] * m[0], m[1]];
      mesh.face([at(RING.out - e, ...a), at(RING.out - e, ...b), at(RING.out, ...inner[(i + 1) % size]), at(RING.out, ...inner[i])], [flat[0] + way[0], flat[1] + way[1], flat[2]], f, [[0, 0], [l, 0], [l, e], [0, e]]);
      if (!joints.includes(i)) mesh.face([at(0, ...a), at(0, ...b), at(RING.out - e, ...b), at(RING.out - e, ...a)], flat, f, [[0, 0], [l, 0], [l, RING.out], [0, RING.out]]);
    });
  };
  // the wedges: each two short legs of the curve long, the middle one a little higher
  const lip = 0.004; // (they stand this far into the opening: the edge of its lining does not show)
  const curve = archLine(c.door - 2 * lip, rise - lip, 2 * RING.stones);
  const r = ((rise - lip) ** 2 + (jamb - lip) ** 2) / (2 * (rise - lip));
  const over = ([s, v]: P2, far: number): P2 => [s + (s / r) * far, v + ((v + r - rise + lip) / r) * far];
  const up = ([s, v]: P2): P2 => [s, v + spring];
  for (let i = 0; i < RING.stones; i++) {
    const own = curve.slice(2 * i, 2 * i + 3);
    const [from, , to] = own.map((v) => over(v, RING.deep));
    const high = i === (RING.stones - 1) / 2 ? own.map((v) => over(v, RING.deep + 0.05)).reverse() : [over(own[1], RING.deep)];
    const line = [...own, to, ...high, from];
    stone(line.map(up), [...(i ? [line.length - 1] : []), ...(i + 1 < RING.stones ? [2] : [])]);
  }
  // the uprights: long and short by turns; the arch leans on the top ones
  const foot = over(curve[0], RING.deep);
  const n1 = 5;
  const each = (spring - y) / n1;
  for (const e of [-1, 1]) {
    const inside = jamb - lip;
    for (let i = 0; i < n1; i++) {
      const [v0, v1] = [y + i * each, y + (i + 1) * each];
      const far = i === n1 - 1 ? -foot[0] : i % 2 ? inside + 0.15 : half - 0.02;
      stone([[inside, v0], [far, v0], [far, i === n1 - 1 ? spring + foot[1] : v1], [inside, v1]].map(([s, v]): P2 => [e * s, v]));
    }
  }

  // what you hit
  const solid = (d: number) => (s0: number, s1: number, y0: number, y1: number): void => {
    const [g, m] = [at(0, s0, y0), at(d, s1, y1)];
    k.solid(Math.min(g[0], m[0]), Math.max(g[0], m[0]), Math.min(g[1], m[1]), Math.max(g[1], m[1]), y0, y1);
  };
  const face = solid(RING.facing);
  const ring = solid(RING.out);
  const crown = y + h;
  for (const e of [-1, 1]) {
    const [i0, i1] = sorted(e * jamb, e * half);
    face(i0, i1, y, top);
    ring(...sorted(e * jamb, e * -foot[0]), y, crown + 0.05);
  }
  face(-jamb, jamb, crown, top);
  ring(-jamb, jamb, crown, crown + RING.deep);
  k.archSolid(door, ring);
}
