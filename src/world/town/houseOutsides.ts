import type { Built } from './built';
import { cellarPassage } from './cellarRooms';
import { EAVES, awningOf } from './houseFronts';
import type { Frame } from './frame';
import type { HousePlan } from './housePlans';
import { type BuildingSpec, ROOF_TERRACOTTA } from './layout';
import { signs } from './houseSigns';
import { flight, railing } from './roomJoinery';
import { Kit } from './roomKit';
import { type P2, type P3, type RoomMesh, finish } from './rooms';

/**
 * What is built onto the outside of the houses with rooms: balconies on
 * stone brackets, a stair up the side, the passage down to a cellar, the
 * rain's way down from the roof, a light at the door, an awning's frame.
 * Drawn with the rooms (same stone, same baked light), but solid as a piece
 * of the town of its own, as it stands outside the house's walls.
 */

const STONE = finish('slab', 0xeadfc8);
/** The same render as on the walls inside: smooth, as rough lime this close to the eye looks like flaking paint. */
const PLASTER = finish('paint', 0xe9dfcb);
const IRON = finish('iron', 0x2c2d2e, 0.5);
const ZINC = finish('smooth', 0x8d9088, 0.6);
const LAMP = finish('smooth', 0xefe3c4, 0.25);
const SOOT = finish('smooth', 0x1f1c1a, 0.9);

export function houseOutside(out: Built, spec: BuildingSpec, f: Frame, house: HousePlan, mesh: RoomMesh): void {
  const k = new Kit(f, out, mesh);
  mesh.front = true;
  const { floorHeight } = spec;
  balcony(k, house.balcony, floorHeight);
  signs(k, house.signs);
  rainPipes(k, house, spec.floors * floorHeight, spec.roof === ROOF_TERRACOTTA);
  doorLight(k, house);
  awningFrame(k, house);
  if (house.chimney) chimney(k, ...house.chimney, spec.floors * floorHeight);
  if (house.outsideStair) stairOutside(k, house.outsideStair, floorHeight);
  if (house.cellar) cellarPassage(k, house.cellar);
  mesh.front = false;
}

/** The bracket's outline: [out from the wall, down from the slab], along the underside. */
function bracket(deep: number, high: number): P2[] {
  const line: P2[] = [[0, -high]];
  // a scroll: a small bulge at the foot, a hollow, a bigger bulge at the front
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    line.push([deep * (0.12 + 0.88 * t * t * (3 - 2 * t)) * (0.55 + 0.45 * t), -high * (1 - 0.72 * t ** 1.6)]);
  }
  line.push([deep, 0]);
  return line;
}

/** A stone balcony on brackets, with an iron railing: from a to a, how deep. */
export function balcony(k: Kit, [a0, a1, d]: HousePlan['balcony'], y: number): void {
  const thick = 0.12;
  const m = k.mesh;
  const [top, under] = [y - 0.02, y - 0.02 - thick];
  // the slab: its top and underside, and a rounded edge round its three open sides
  m.plane([a0, -d, top], [a1 - a0, 0, 0], [0, d, 0], [0, 0, 1], STONE);
  m.plane([a0, -d, under], [a1 - a0, 0, 0], [0, d, 0], [0, 0, -1], PLASTER);
  const edge: P2[] = [[0, -thick], [0.012, -thick], [0.012, -0.07], [0.03, -0.055], [0.036, -0.03], [0.03, -0.008], [0.012, 0], [0, 0]];
  // (walked so that the house is on the right: the edge faces away from it)
  m.moulding(edge, [[a0, 0, top], [a0, -d, top], [a1, -d, top], [a1, 0, top]], -1, STONE, { layer: 'shell', smooth: true });
  k.solid(a0 - 0.03, a1 + 0.03, -d - 0.03, 0, under, top, true);
  // brackets
  const n = Math.max(2, Math.round((a1 - a0) / 1.15) + 1);
  // (low ones, or they hang in front of the doors' stone below)
  const [deep, high, wide] = [d - 0.12, Math.min(0.22, d * 0.5), 0.16];
  const line = bracket(deep, high);
  for (let i = 0; i < n; i++) {
    const a = a0 + 0.22 + ((a1 - a0 - 0.44) * i) / (n - 1);
    const at = ([o, h]: P2, e: number): P3 => [a + (e * wide) / 2, -o, under + h];
    m.sheet(line.map((p) => [at(p, -1), at(p, 1)]), (r) => {
      const [p, q] = [line[Math.max(0, r - 1)], line[Math.min(line.length - 1, r + 1)]];
      return [0, -(q[1] - p[1]), -(q[0] - p[0]) - 1e-3];
    }, STONE);
    for (const e of [-1, 1]) for (let j = 0; j + 1 < line.length; j++) m.face([at([0, 0], e), at(line[j], e), at(line[j + 1], e)], [e, 0, 0], STONE, [[0, 0], [line[j][0], line[j][1]], [line[j + 1][0], line[j + 1][1]]], 'shell');
    k.solid(a - wide / 2, a + wide / 2, -deep * 0.55, 0, under - high, under);
    k.solid(a - wide / 2, a + wide / 2, -deep, -deep * 0.55, under - high * 0.5, under);
  }
  const e = 0.05;
  railing(k, [[a0 + e, 0, top], [a0 + e, -d + e, top], [a1 - e, -d + e, top], [a1 - e, 0, top]], 0.92, IRON, { gap: 0.115 });
}

/** Steps up the right-hand wall to a door on the floor above, on a landing in front of it. */
function stairOutside(k: Kit, door: number, y: number): void {
  const { W } = k.f;
  const [b0, b1] = [door - 0.8, door + 0.7];
  // (steep enough to land before the back corner of the house)
  const [out, steps, going] = [1.15, 17, 0.24];
  const m = k.mesh;
  m.plane([W, b0, y], [out, 0, 0], [0, b1 - b0, 0], [0, 0, 1], STONE);
  m.plane([W, b0, y - 0.2], [out, 0, 0], [0, b1 - b0, 0], [0, 0, -1], PLASTER);
  m.plane([W, b0, y - 0.2], [out, 0, 0], [0, 0, 0.2], [0, -1, 0], STONE);
  m.plane([W + out, b0, y - 0.2], [0, b1 - b0, 0], [0, 0, 0.2], [1, 0, 0], STONE);
  k.solid(W, W + out, b0, b1, y - 0.2, y, true);
  // the beam under its edge, which the flight leans on
  k.block(W, W + out, b1 - 0.25, b1 + 0.02, y - 0.42, y - 0.2, PLASTER, 0.012, 'shell');
  const foot = b1 + (steps - 1) * going;
  flight(k, { a: W, b: foot, y: 0, base: -0.6, way: [0, -1], over: [1, 0], width: 1.1, steps, rise: y / steps, going, open: 'far' }, STONE, STONE, PLASTER);
  // it rests on a pier at the landing's outer corner
  k.block(W + out - 0.3, W + out - 0.02, b0 + 0.02, b0 + 0.3, -0.6, y - 0.2, PLASTER, 0.012, 'shell');
  const e = W + 1.065;
  railing(k, [[e, foot - 0.03, y / steps], [e, b1 + 0.02, y], [e, b0 + 0.05, y], [W, b0 + 0.05, y]], 0.9, IRON);
}

/** The rain's way down the back corners: from a gutter under the tiles, or through the wall round a flat roof into a small box. */
function rainPipes(k: Kit, house: HousePlan, h: number, tiled: boolean): void {
  const { W, D } = k.f;
  const m = k.mesh;
  const [r, off] = [0.045, 0.13]; // (clear of the mouldings)
  const b = D + off;
  const lip = h - 0.05;
  const gutter = 0.065;
  if (tiled) {
    // half round, outside and in, along the edge of the tiles
    const half = (e: number): P2[] => Array.from({ length: 5 }, (_, i) => [-e * Math.cos((Math.PI * i) / 4), -e * Math.sin((Math.PI * i) / 4)]);
    const [p, q]: P3[] = [[-EAVES, D + EAVES + gutter, lip], [W + EAVES, D + EAVES + gutter, lip]];
    m.moulding(half(gutter), [p, q], 1, ZINC, { layer: 'shell', smooth: true });
    m.moulding(half(gutter - 0.006).reverse(), [p, q], 1, ZINC, { layer: 'shell', smooth: true });
    for (const [a, way] of [[-EAVES, -1], [W + EAVES, 1]] as const) {
      m.face(half(gutter).map(([o, y]): P3 => [a, D + EAVES + gutter + o, lip + y]), [way, 0, 0], ZINC, half(gutter).map(([o, y]) => [o, y]), 'shell');
    }
    k.solid(-EAVES, W + EAVES, D + EAVES, D + EAVES + 2 * gutter, lip - gutter, lip);
  }
  for (const a of [0.18, W - 0.18]) {
    if (house.openings.some((o) => o.wall === 'B' && Math.abs(a - o.s) < o.w / 2 + 0.7)) continue;
    let top = h - 0.42;
    if (tiled) {
      const out = D + EAVES + gutter;
      top = h - 0.62;
      m.tube([[a, out, lip - gutter + 0.01], [a, out, lip - gutter - 0.06], [a, out - 0.05, lip - gutter - 0.12], [a, b + 0.05, top + 0.09], [a, b, top + 0.03], [a, b, top]], r, ZINC, 8, 'shell', false);
      k.solid(a - r, a + r, b - r, (b + out) / 2, top, top + 0.33);
      k.solid(a - r, a + r, (b + out) / 2, out + r, top + 0.2, lip - gutter);
    } else {
      m.box(a - 0.13, a + 0.13, D, D + 0.22, top, h - 0.14, ZINC, { skip: ['b0'], bevel: 0.006, layer: 'shell' });
      m.box(a - 0.145, a + 0.145, D, D + 0.235, h - 0.17, h - 0.14, ZINC, { skip: ['b0'], bevel: 0.004, layer: 'shell' });
      k.solid(a - 0.13, a + 0.13, D, D + 0.22, top, h - 0.14);
    }
    // down to a shoe that throws the water off the wall
    m.tube([[a, b, top], [a, b, 0.2], [a, b + 0.03, 0.12], [a, b + 0.13, 0.05]], r, ZINC, 8, 'shell');
    for (let y = 0.7; y < top - 0.2; y += 1.45) m.box(a - 0.06, a + 0.06, D, b + r + 0.006, y, y + 0.035, ZINC, { skip: ['b0'] });
    k.solid(a - r, a + r, b - r, b + r, 0.05, top);
  }
}

/** A lamp under a tin shade beside the front door, over the house's number. */
function doorLight(k: Kit, house: HousePlan): void {
  const number = house.signs.find(([name]) => /^n\d/.test(name));
  if (!number) return;
  const [a, y] = [number[1], 2.62];
  const m = k.mesh;
  m.box(a - 0.035, a + 0.035, -0.02, 0, y - 0.07, y + 0.07, IRON, { skip: ['b0'], bevel: 0.004 });
  m.tube([[a, -0.02, y - 0.02], [a, -0.07, y + 0.05], [a, -0.13, y + 0.08], [a, -0.17, y + 0.05], [a, -0.17, y]], 0.009, IRON, 6);
  m.lathe(a, -0.17, y - 0.07, [[0.105, -0.002], [0.098, 0.012], [0.05, 0.045], [0.024, 0.062], [0.02, 0.085], [0, 0.087]], IRON, 14);
  m.lathe(a, -0.17, y - 0.07, [[0, 0.055], [0.046, 0.043], [0.102, -0.002]], LAMP, 14);
  m.lathe(a, -0.17, y - 0.1, [[0, -0.018], [0.02, -0.012], [0.03, 0.006], [0.028, 0.028], [0.014, 0.055], [0.014, 0.075]], LAMP, 10);
  k.solid(a - 0.08, a + 0.08, -0.27, 0, y - 0.12, y + 0.08);
}

/** What holds a shop's awning up: the case it rolls into, the bar along its front edge, two arms that fold. (Its cloth: houseFronts.ts.) */
function awningFrame(k: Kit, house: HousePlan): void {
  const awning = awningOf(house);
  if (!awning) return;
  const [a0, a1, y] = awning;
  const m = k.mesh;
  m.box(a0 - 0.03, a1 + 0.03, -0.11, 0, y + 0.4, y + 0.51, ZINC, { skip: ['b0'], bevel: 0.02, layer: 'shell' });
  // (a finger behind the cloth's flap, or the two would flicker)
  m.tube([[a0 - 0.02, -0.96, y], [a1 + 0.02, -0.96, y]], 0.018, ZINC, 8, 'shell');
  for (const [a, way] of [[a0 + 0.12, 1], [a1 - 0.12, -1]] as const) {
    m.box(a - 0.04, a + 0.04, -0.05, 0, y + 0.13, y + 0.25, ZINC, { skip: ['b0'], bevel: 0.004 });
    m.tube([[a, -0.05, y + 0.19], [a + way * 0.3, -0.5, y + 0.1]], 0.016, ZINC, 6);
    m.tube([[a + way * 0.3, -0.5, y + 0.1], [a + way * 0.04, -0.96, y + 0.01]], 0.013, ZINC, 6);
    m.lathe(a + way * 0.3, -0.5, y + 0.075, [[0, 0], [0.026, 0], [0.026, 0.05], [0, 0.05]], ZINC, 8);
  }
}

/** The oven's chimney on a flat roof: a rendered stack with a cap on four feet, black inside. */
function chimney(k: Kit, a: number, b: number, h: number): void {
  const [r, top] = [0.36, h + 1.9];
  const m = k.mesh;
  k.block(a - r, a + r, b - r, b + r, h, top, PLASTER, 0.015, 'shell');
  m.box(a - r - 0.05, a + r + 0.05, b - r - 0.05, b + r + 0.05, top - 0.14, top - 0.04, STONE, { bevel: 0.012, layer: 'shell' });
  m.box(a - r - 0.03, a + r + 0.03, b - r - 0.03, b + r + 0.03, h, h + 0.16, PLASTER, { bevel: 0.03, layer: 'shell', skip: ['y0'] });
  m.plane([a - 0.24, b - 0.24, top + 0.004], [0.48, 0, 0], [0, 0.48, 0], [0, 0, 1], SOOT);
  for (const i of [-1, 1]) for (const j of [-1, 1]) m.box(a + i * 0.27 - 0.06, a + i * 0.27 + 0.06, b + j * 0.27 - 0.06, b + j * 0.27 + 0.06, top, top + 0.22, PLASTER, { bevel: 0.008, layer: 'shell' });
  m.box(a - r - 0.04, a + r + 0.04, b - r - 0.04, b + r + 0.04, top + 0.22, top + 0.3, STONE, { bevel: 0.012, layer: 'shell' });
  k.solid(a - r - 0.05, a + r + 0.05, b - r - 0.05, b + r + 0.05, top - 0.14, top + 0.3);
}
