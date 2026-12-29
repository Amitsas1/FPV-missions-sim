import { describe, expect, it } from 'vitest';
import type { Contact } from '../collision';
import { interiorZones, isInside } from '../zones';
import type { Frame } from './frame';
import { type Item } from './housePlans';
import type { ShellOpening } from './houseRooms';
import type { BuildingSpec } from './layout';
import { ceilingOf } from './openHouse';
import { OPEN_HOUSES, type OpenRoom, floorFrame, openRooms } from './openRooms';
import { townWorld } from './townWorld';
import { flyWay } from './wayFlight';

type P = readonly [a: number, b: number, y: number];

const { layout, world, pieces } = townWorld();
const out: Contact[] = [];
const spec = (id: string): BuildingSpec => layout.buildings.find((b) => b.id === id) as BuildingSpec;
const rooms = OPEN_HOUSES.flatMap((id) => openRooms(spec(id)).map((room) => ({ id, room, name: `${id}, floor ${room.floor}`, b: spec(id) })));
const frameOf = (b: BuildingSpec, room: OpenRoom): Frame => floorFrame(b, room.floor);
const ways = (room: OpenRoom): ShellOpening[] => room.openings.filter((o) => o.kind !== 'closed');
/** In the middle of an opening, `d` metres out of it (in, if negative), as high as a drone would go through. */
const at = (f: Frame, floor: number, o: ShellOpening, d: number): P => {
  // (under the fixed light of a round-topped one, over the railing of a balcony)
  const y = floor + (o.kind === 'balcony' && floor ? 1.45 : (o.y0 + o.y1 - (o.rise ?? 0)) / 2);
  return o.wall === 'F' ? [o.s, -d, y] : o.wall === 'B' ? [o.s, f.D + d, y] : o.wall === 'L' ? [-d, o.s, y] : [f.W + d, o.s, y];
};

describe('the ordinary houses with a room standing open', () => {
  it('are many, and spread over the village', () => {
    expect(OPEN_HOUSES.length).toBeGreaterThanOrEqual(20);
    expect(rooms.filter((r) => r.room.floor > 0).length).toBeGreaterThanOrEqual(8);
    for (const { id, b } of rooms) expect(b?.kind, id).toBe('block');
  });

  it('each have a bed or a table, and at least two ways in', () => {
    for (const { room, name } of rooms) {
      expect(room.items.some(([n]) => /Bed$|[tT]able$|diwan|workbench|trestle/.test(n)), name).toBe(true);
      expect(ways(room).length, name).toBeGreaterThanOrEqual(2);
      expect(ways(room).some((o) => o.kind !== 'window' || o.w >= 1.2), name).toBe(true);
    }
  });

  it('keep their openings inside the walls of the room', () => {
    for (const { room, name, b } of rooms) {
      const f = frameOf(b, room);
      const { s0, s1, t0, t1 } = room.area;
      expect(s0 >= 0.3 && t0 >= 0.3 && s1 <= f.W - 0.3 + 1e-6 && t1 <= f.D - 0.3 + 1e-6, name).toBe(true);
      for (const o of room.openings) {
        const [lo, hi] = o.wall === 'F' || o.wall === 'B' ? [s0, s1] : [t0, t1];
        expect(o.s - o.w / 2 > lo + 0.05 && o.s + o.w / 2 < hi - 0.05 && o.y1 < ceilingOf(b, 0) - 0.1, `${name}: ${o.kind} at ${o.wall} ${o.s}`).toBe(true);
        // a way out is through an outside wall; a shut door is not
        const edge = { F: t0 - 0.3, B: f.D - 0.3 - t1, L: s0 - 0.3, R: f.W - 0.3 - s1 }[o.wall];
        expect(Math.abs(edge) < 1e-6, `${name}: ${o.kind} at ${o.wall} ${o.s}`).toBe(o.kind !== 'closed');
      }
    }
  });

  for (const { room, name, b } of rooms) {
    it(`${name}: you can fly in through every door and window, and out through any other`, () => {
      const f = frameOf(b, room);
      const floor = room.floor * b.floorHeight;
      const free = ([p, q, y]: P, r: number): boolean => {
        const [x, h, z] = f.point(p, q, y);
        return !world.sphereContacts({ x, y: h, z }, r, out) && !(world.foliageAt({ x, y: h, z }) > 0);
      };
      // straight through each (the drone's own radius is 0.11)
      for (const o of ways(room)) {
        const r = o.kind === 'window' ? 0.25 : 0.3;
        for (let d = o.kind === 'balcony' ? 1.7 : 0.8; d >= -0.95; d -= 0.05) if (!free(at(f, floor, o, d), r)) expect.fail(`${o.kind} at ${o.wall} ${o.s}: blocked ${d.toFixed(2)} m out, by ${JSON.stringify(out[0])}`);
      }
      // and there is room to fly from any one to any other: fill the room with balls
      const step = 0.15;
      const [r, { s0, t0 }] = [0.22, room.area];
      const [na, nb, ny] = [room.area.s1 - s0, room.area.t1 - t0, ceilingOf(b, 0)].map((v) => Math.floor(v / step));
      const key = (i: number, j: number, k: number): number => (i * (nb + 1) + j) * (ny + 1) + k;
      const cell = (p: P): [number, number, number] => [Math.round((p[0] - s0) / step), Math.round((p[1] - t0) / step), Math.round((p[2] - floor) / step)];
      const seen = new Set<number>();
      const doors = ways(room).map((o) => cell(at(f, floor, o, -0.95)));
      const todo = [doors[0]];
      while (todo.length) {
        const [i, j, k] = todo.pop() as [number, number, number];
        if (i < 0 || j < 0 || k < 0 || i > na || j > nb || k > ny || seen.has(key(i, j, k)) || !free([s0 + i * step, t0 + j * step, floor + k * step], r)) continue;
        seen.add(key(i, j, k));
        for (const [p, q, s] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) todo.push([i + p, j + q, k + s]);
      }
      for (const [n, d] of doors.entries()) expect(seen.has(key(...d)), `cannot get from the first way in to number ${n + 1}`).toBe(true);
      // most of the room is free to fly in
      expect(seen.size * step ** 3, 'room to fly, cubic metres').toBeGreaterThan(20);
    });

    it(`${name}: its furniture stands in the room, clear of the doors and of each other`, () => {
      const { s0, s1, t0, t1 } = room.area;
      const floorItems = room.items.filter((i): i is Item => !/rug$/.test(i[0]));
      for (const [n, a0, a1, b0, b1, , , more] of room.items) {
        expect(a0 >= s0 - 0.01 && a1 <= s1 + 0.01 && b0 >= t0 - 0.01 && b1 <= t1 + 0.01, `${n} at ${[a0, a1, b0, b1]} is in the wall`).toBe(true);
        if (more?.y) continue;
        for (const o of room.openings) {
          if (o.kind === 'window') continue;
          // (a metre in front of a door you can fly through; room to open one that is shut)
          const deep = o.kind === 'closed' ? 0.6 : 1.1;
          const w = o.w / 2;
          const [p0, p1, q0, q1] = o.wall === 'F' ? [o.s - w, o.s + w, t0, t0 + deep] : o.wall === 'B' ? [o.s - w, o.s + w, t1 - deep, t1] : o.wall === 'L' ? [s0, s0 + deep, o.s - w, o.s + w] : [s1 - deep, s1, o.s - w, o.s + w];
          if (!/rug$/.test(n)) expect(a0 < p1 && a1 > p0 && b0 < q1 && b1 > q0, `${n} is in the way of the ${o.kind} at ${o.wall} ${o.s}`).toBe(false);
        }
      }
      floorItems.forEach(([n, a0, a1, b0, b1, h, , more], i) => {
        for (const [m, c0, c1, d0, d1, g, , also] of floorItems.slice(i + 1)) {
          const [y, z] = [more?.y ?? 0, also?.y ?? 0];
          const over = Math.min(a1 - c0, c1 - a0, b1 - d0, d1 - b0, y + h - z, z + g - y);
          // (chairs are drawn up to their tables)
          expect(over, `${n} and ${m} are in each other`).toBeLessThan(/[cC]hair/.test(n + m) ? 0.13 : 0.011);
        }
      });
      for (const [, a, q] of room.lamps) expect(a > s0 + 0.6 && a < s1 - 0.6 && q > t0 + 0.6 && q < t1 - 0.6, `lamp at ${a}, ${q}`).toBe(true);
    });
  }

  it('have nothing left in them of what was painted on the solid house', () => {
    for (const { id, room, name, b } of rooms) {
      const f = frameOf(b, room);
      const [y0, y1] = [room.floor * b.floorHeight, room.floor * b.floorHeight + ceilingOf(b, 0)];
      const { s0, s1, t0, t1 } = room.area;
      const [p, q] = [f.local(s0 + 0.05, t0 + 0.05, y0 + 0.05), f.local(s1 - 0.05, t1 - 0.05, y1 - 0.05)];
      const inside = pieces.find((x) => x.spec?.id === id)?.built.polys.filter(({ points }) =>
        [0, 1, 2].every((k) => {
          const mid = points.reduce((sum, c) => sum + c[k], 0) / points.length;
          return mid > Math.min(p[k], q[k]) && mid < Math.max(p[k], q[k]);
        }),
      );
      expect(inside?.map((x) => x.points), name).toEqual([]);
    }
  });

  it('can be flown through by a pilot who is not quite straight', () => {
    for (const { room, name, b } of rooms) {
      const f = frameOf(b, room);
      const floor = room.floor * b.floorHeight;
      const main = ways(room).find((o) => o.kind !== 'window') ?? ways(room)[0];
      const line = [1.6, 0.6, -0.6, -1.3].map((d) => f.point(...at(f, floor, main, d))).map(([x, y, z]) => ({ x, y, z }));
      for (const seed of [11, 12]) expect(flyWay(world, line, 3, seed), `${name}, pilot ${seed}`).toBeNull();
    }
  });

  it('have a floor under every free place, right through the doors, and count as indoors', () => {
    const zones = interiorZones(layout);
    const r = 0.11;
    for (const { room, name, b } of rooms) {
      const f = frameOf(b, room);
      const { s0, s1, t0, t1 } = room.area;
      const floor = room.floor * b.floorHeight;
      for (let i = 1; i < (s1 - s0) * 5 - 0.5; i++) {
        for (let j = 1; j < (t1 - t0) * 5 - 0.5; j++) {
          const [a, c] = [s0 + i / 5, t0 + j / 5];
          const [x, y, z] = f.point(a, c, floor + 1);
          expect(isInside(zones, { x, y, z }), `${name} at ${a}, ${c}`).toBe(true);
          if (world.sphereContacts({ x, y, z }, r, out) > 0) continue;
          expect(world.floorBelow({ x, y, z }, r) - y + 1, `${name} at ${a}, ${c}`).toBeGreaterThan(r - 0.03);
        }
      }
      for (const o of ways(room)) {
        const [x, y, z] = f.point(...at(f, floor, o, 0.5));
        expect(isInside(zones, { x, y, z }), `${name}: outside its ${o.kind}`).toBe(false);
      }
    }
  });
});
