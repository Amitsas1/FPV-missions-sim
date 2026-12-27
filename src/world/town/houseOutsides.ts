import type { Built } from './built';
import { cellarPassage } from './cellarRooms';
import type { Frame } from './frame';
import type { HousePlan } from './housePlans';
import { signs } from './houseSigns';
import { flight, railing } from './roomJoinery';
import { Kit } from './roomKit';
import { type P2, type P3, type RoomMesh, finish } from './rooms';

/**
 * What is built onto the outside of the houses with rooms: balconies on
 * stone brackets, a stair up the side, the passage down to a cellar. Drawn
 * with the rooms (same stone, same baked light), but solid as a piece of the
 * town of its own, as it stands outside the house's walls.
 */

const STONE = finish('slab', 0xeadfc8);
const PLASTER = finish('lime', 0xe9dfcb);
const IRON = finish('iron', 0x2c2d2e, 0.5);

export function houseOutside(out: Built, f: Frame, house: HousePlan, floorHeight: number, mesh: RoomMesh): void {
  const k = new Kit(f, out, mesh);
  mesh.front = true;
  balcony(k, house, floorHeight);
  signs(k, house.signs);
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

function balcony(k: Kit, house: HousePlan, y: number): void {
  const [a0, a1, d] = house.balcony;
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
  const [deep, high, wide] = [d - 0.12, Math.min(0.42, d * 0.5), 0.16];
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
  const [out, steps, going] = [1.15, 17, 0.27];
  const m = k.mesh;
  m.plane([W, b0, y], [out, 0, 0], [0, b1 - b0, 0], [0, 0, 1], STONE);
  m.plane([W, b0, y - 0.2], [out, 0, 0], [0, b1 - b0, 0], [0, 0, -1], PLASTER);
  m.plane([W, b0, y - 0.2], [out, 0, 0], [0, 0, 0.2], [0, -1, 0], STONE);
  m.plane([W + out, b0, y - 0.2], [0, b1 - b0, 0], [0, 0, 0.2], [1, 0, 0], STONE);
  k.solid(W, W + out, b0, b1, y - 0.2, y, true);
  const foot = b1 + (steps - 1) * going;
  flight(k, { a: W, b: foot, y: 0, base: -0.6, way: [0, -1], over: [1, 0], width: 1.1, steps, rise: y / steps, going, open: 'far' }, STONE, STONE, PLASTER);
  // it rests on a pier at the landing's outer corner
  k.block(W + out - 0.3, W + out - 0.02, b0 + 0.02, b0 + 0.3, -0.6, y - 0.2, PLASTER, 0.012, 'shell');
  const e = W + 1.065;
  railing(k, [[e, foot - 0.03, y / steps], [e, b1 + 0.02, y], [e, b0 + 0.05, y], [W, b0 + 0.05, y]], 0.9, IRON);
}
