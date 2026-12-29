import { afterEach, describe, expect, it, vi } from 'vitest';
import { shellPlan, townPieces } from './buildingGen';
import { CELLAR } from './cellar';
import { Frame } from './frame';
import type { BuildingSpec } from './layout';
import { GUTTER, type P2, type RoomFace, RoomMesh, finish, roomsKey, spotIds, spotsOf } from './rooms';
import FULL from './roomsLight.json';
import OPEN from './openLight.json';
import { townRooms } from './townRooms';
import { townWorld } from './townWorld';

const { pieces, layout, land } = townWorld();
const triangles = (faces: readonly RoomFace[]): number => faces.reduce((s, f) => s + f.points.length - 2, 0);

/** An empty mesh in plain coordinates: a, b, y are x, -z, y. */
const blank = (): RoomMesh => new RoomMesh(new Frame({ x0: 0, x1: 10, z0: -10, z1: 0, front: 's' } as unknown as BuildingSpec));
const PLAIN = finish('paint');

/** The two sets of houses with rooms, each with its light: how fine that is at least, and how many triangles a house may take. */
const SETS = [
  { name: 'the houses open from top to bottom', ...townRooms(pieces, 'full'), light: FULL, set: 'full' as const, fine: 12, small: 80000, always: 25000 },
  { name: 'the ordinary houses with a room open', ...townRooms(pieces, 'open'), light: OPEN, set: 'open' as const, fine: 10, small: 20000, always: 23000 },
];

describe.each(SETS)('$name', ({ houses, atlas, light: LIGHT, set, fine, small, always }) => {
  describe('the light worked out for the houses', () => {
    // if one of these fails, the rooms were changed after the light was made: tools/houses/export.mjs, bake.py, finish.py
    it('belongs to these very rooms', () => {
      expect(roomsKey(houses.map((h) => h.mesh))).toBe(LIGHT.key);
    });

    it('has a place for every spot and every chart', () => {
      expect(houses.reduce((s, h) => s + spotIds(h.mesh).count, 0)).toBe(LIGHT.spots);
      expect(houses.reduce((s, h) => s + h.mesh.charts.length, 0)).toBe(LIGHT.gains.length);
      expect(atlas.density).toBe(LIGHT.density);
    });
  });

  describe('the picture of the light', () => {
    it('holds every chart with room round it, none over another', () => {
      const boxes = houses.flatMap((h, i) =>
        h.mesh.charts.map(([w, d], k) => {
          const [x, y] = atlas.places[i][k];
          return { x0: x - GUTTER, y0: y - GUTTER, x1: x + Math.ceil(w * atlas.density) + 1 + GUTTER, y1: y + Math.ceil(d * atlas.density) + 1 + GUTTER };
        }),
      );
      const taken = new Uint8Array(atlas.width * atlas.height);
      let [out, twice] = [0, 0];
      for (const b of boxes) {
        if (b.x0 < 0 || b.y0 < 0 || b.x1 > atlas.width || b.y1 > atlas.height) out++;
        for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) if (taken[y * atlas.width + x]++) twice++;
      }
      expect(boxes.length).toBeGreaterThan(1000);
      expect([out, twice]).toEqual([0, 0]);
      // (the very first point stays black)
      expect(taken[0]).toBe(0);
    });

    it('is fine enough to show a shadow', () => {
      expect(atlas.density).toBeGreaterThan(fine);
    });

    it('is asked only for places on the charts themselves', () => {
      for (const { mesh, id } of houses) {
        let off = 0;
        for (const f of mesh.faces) {
          if (f.chart === null) continue;
          const [w, h] = mesh.charts[f.chart];
          if (f.st.length !== f.points.length) off++;
          for (const [s, t] of f.st) if (!(s > -1e-6 && t > -1e-6 && s < w + 1e-6 && t < h + 1e-6)) off++;
        }
        expect(off, id).toBe(0);
      }
    });
  });

  describe('the rooms', () => {
    it('are sound: every number a number, every normal one long, a normal and a place on the picture for every corner', () => {
      for (const { mesh, id } of houses) {
        let bad = 0;
        for (const f of mesh.faces) {
          if (![f.points, f.normals, f.uv].every((l) => l.every((p) => p.every(Number.isFinite)))) bad++;
          if (f.normals.some((n) => Math.abs(Math.hypot(...n) - 1) > 1e-6)) bad++;
          if (f.uv.length !== f.points.length || (f.normals.length > 1 && f.normals.length !== f.points.length)) bad++;
        }
        expect(bad, id).toBe(0);
      }
    });

    it('never have two faces of different stuff in the same place: they would flicker', () => {
      // (faces along the axes that are rectangles, which is what walls, floors and steps are made of)
      for (const { mesh, id } of houses) {
        const planes = new Map<string, { f: RoomFace; low: number[]; high: number[] }[]>();
        const clash: string[] = [];
        for (const f of mesh.faces) {
          const n = f.normals[0];
          const k = n.findIndex((v) => Math.abs(v) > 0.9999);
          if (f.layer !== 'shell' || k < 0 || f.normals.length > 1 || f.points.length !== 4) continue;
          const [i, j] = [0, 1, 2].filter((x) => x !== k);
          const span = [i, j].map((x) => [Math.min(...f.points.map((p) => p[x])), Math.max(...f.points.map((p) => p[x]))]);
          if (f.points.some((p) => [i, j].some((x, q) => Math.min(p[x] - span[q][0], span[q][1] - p[x]) > 1e-3))) continue;
          const [low, high] = [span.map((v) => v[0]), span.map((v) => v[1])];
          const key = `${k} ${Math.sign(n[k])} ${Math.round(f.points[0][k] * 1000)}`;
          const there = planes.get(key) ?? [];
          planes.set(key, there);
          for (const o of there) {
            if (o.f.finish.stuff === f.finish.stuff && o.f.finish.colour === f.finish.colour) continue;
            const [w, h] = [0, 1].map((q) => Math.min(high[q], o.high[q]) - Math.max(low[q], o.low[q]));
            if (w > 0.005 && h > 0.005) clash.push(`${o.f.finish.stuff} and ${f.finish.stuff} at ${f.points[0].map((v) => v.toFixed(2))}, ${w.toFixed(2)} x ${h.toFixed(2)} m`);
          }
          there.push({ f, low, high });
        }
        expect(clash, id).toEqual([]);
      }
    });

    it('draw no more small things than a phone can take', () => {
      for (const { mesh, id } of houses) {
        expect(triangles(mesh.faces.filter((f) => f.layer === 'fit')), id).toBeLessThan(small);
        // what is always drawn: the rooms, and the doors, sashes and railings that show outside
        expect(triangles(mesh.faces.filter((f) => f.layer !== 'fit')), id).toBeLessThan(always);
        // the plain walls are all there is to see from afar
        expect(triangles(mesh.faces.filter((f) => f.layer === 'shell')), id).toBeLessThan(6000);
        expect(mesh.faces.some((f) => f.layer === 'front'), id).toBe(true);
      }
    });

    it('has the same spots for the game as for the baker', () => {
      const { mesh } = houses[0];
      const [game, baker] = [spotIds(mesh), spotsOf(mesh)];
      expect(baker.spots.length).toBe(game.count);
      expect(baker.of).toEqual(game.of);
      expect(baker.spots.flat(2).every(Number.isFinite)).toBe(true);
      // the stands come last
      expect(baker.spots.slice(game.count - mesh.stands.length)).toEqual(mesh.stands);
      // every one of them lights something, and every face without a chart is lit
      const used = new Set(game.of.flatMap((ids) => ids ?? []));
      expect([used.size, Math.min(...used), Math.max(...used)]).toEqual([game.count - mesh.stands.length, 0, game.count - mesh.stands.length - 1]);
      expect(mesh.faces.filter((f, k) => (f.chart === null ? game.of[k]?.length !== f.points.length : game.of[k] !== null))).toHaveLength(0);
    });
  });

  describe('the key of its light', () => {
    afterEach(() => vi.restoreAllMocks());

    // browsers do not agree on the last digit of a sine: if that showed, some of them would have no light at all
    it('is the same in every browser', () => {
      let seed = 1;
      const word = new Float64Array(1);
      const bits = new BigInt64Array(word.buffer);
      for (const name of ['sin', 'cos', 'tan', 'atan', 'atan2', 'asin', 'acos', 'hypot', 'pow'] as const) {
        const exact = Math[name] as (...v: number[]) => number;
        vi.spyOn(Math, name).mockImplementation((...v: number[]) => {
          word[0] = exact(...v);
          seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
          if (Number.isFinite(word[0]) && !Number.isInteger(word[0]) && seed & 65536) bits[0] += seed & 131072 ? 1n : -1n;
          return word[0];
        });
      }
      const again = townRooms(townPieces({ ...layout, buildings: layout.buildings.filter((b) => houses.some((h) => h.id === b.id)) }), set).houses;
      vi.restoreAllMocks();
      expect(again.map((h) => spotIds(h.mesh).count)).toEqual(houses.map((h) => spotIds(h.mesh).count));
      expect(roomsKey(again.map((h) => h.mesh))).toBe(roomsKey(houses.map((h) => h.mesh)));
    }, 60000);
  });
});

describe('the key of the light', () => {
  afterEach(() => vi.restoreAllMocks());

  const one = (change: (m: RoomMesh) => void = () => {}): string => {
    const m = blank();
    m.plane([0, 0, 0], [3, 0, 0], [0, 0, 2], [0, -1, 0], PLAIN);
    m.lamp([1, 1, 1], 10);
    m.portal([0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]);
    change(m);
    return roomsKey([m]);
  };

  it('changes with all the light depends on', () => {
    const plain = one();
    expect(one()).toBe(plain);
    const changes: ((m: RoomMesh) => void)[] = [
      (m) => (m.faces[0].points[0][0] += 0.002),
      (m) => (m.lamps[0].power = 11),
      (m) => (m.lamps[0].at[1] += 0.01),
      (m) => (m.lamps[0].colour = 0xffffff),
      (m) => (m.lamps[0].past = true),
      (m) => (m.portals[0].u[0] = 1.1),
      (m) => (m.charts[0][0] += 0.01),
      (m) => (m.faces[0].chart = null),
      (m) => (m.faces[0].st[1][0] += 0.01),
      (m) => (m.faces[0].finish = finish('paint', 0x123456)),
      (m) => (m.faces[0].finish = finish('lime')),
      (m) => m.stands.push([[0, 0, 0], [0, 1, 0]]),
    ];
    expect(new Set([plain, ...changes.map(one)]).size).toBe(changes.length + 1);
  });

  it('does not change with which mesh a face is drawn in', () => {
    expect(one((m) => (m.faces[0].layer = 'front'))).toBe(one());
  });
});

describe('a wall with openings', () => {
  it('is made of pieces that meet corner to corner, with no hole between them', () => {
    const m = blank();
    // a window, a door reaching the floor, and an arch whose corners are filled
    const arch: P2[] = [[6, 1.5], [6.2, 1.9], [6.5, 2], [6.8, 1.9], [7, 1.5]];
    m.plane([0, 0, 0], [8, 0, 0], [0, 0, 3], [0, -1, 0], PLAIN, {
      holes: [{ s0: 1, s1: 2, t0: 1, t1: 2.2 }, { s0: 3, s1: 4, t0: 0, t1: 2.1 }, { s0: 6, s1: 7, t0: 0, t1: 2 }],
      fill: [[[6, 2], arch[0], arch[1]], [[6, 2], arch[1], arch[2]], [[7, 2], arch[2], arch[3]], [[7, 2], arch[3], arch[4]]],
    });
    let area = 0;
    let gaps = 0;
    const corners = m.faces.flatMap((f) => f.points);
    for (const { points } of m.faces) {
      points.forEach((p, i) => {
        const q = points[(i + 1) % points.length];
        area += (p[0] * q[1] - q[0] * p[1]) / 2;
        const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
        const l = Math.hypot(dx, dy);
        for (const c of corners) {
          const along = ((c[0] - p[0]) * dx + (c[1] - p[1]) * dy) / l;
          if (along > 1e-4 && along < l - 1e-4 && Math.abs((c[0] - p[0]) * dy - (c[1] - p[1]) * dx) / l < 1e-4) gaps++;
        }
      });
    }
    expect(gaps).toBe(0);
    // the whole wall, less a window, a door and what is open under the arch
    const open = arch.reduce((s, [a, h], i) => (i ? s + ((a - arch[i - 1][0]) * (h + arch[i - 1][1])) / 2 : 0), 0);
    expect(area).toBeCloseTo(8 * 3 - 1.2 - 2.1 - open, 3);
  });

  it('takes a nought for a nought, whatever its sign', () => {
    const m = blank();
    for (const d of [1e-17, -1e-17]) m.face([[0, 0, 0], [1, 0, 0], [0, 1, 1]], [0, -1, 1], PLAIN, [[0, 0], [1, 0], [0, 1]], 'fit', null, [], [[d, -1, 1], [d, -1, 1], [d, -1, 1]]);
    expect(spotIds(m).count).toBe(3);
  });

  it('leaves out slivers too thin to see', () => {
    const m = blank();
    m.face([[0, 0, 0], [1, 0, 0], [0.5, 0, 0.0002]], [0, -1, 0], PLAIN, [[0, 0], [1, 0], [0.5, 0]]);
    expect(m.faces).toHaveLength(0);
    m.face([[0, 0, 0], [1, 0, 0], [0.5, 0, 0.002]], [0, -1, 0], PLAIN, [[0, 0], [1, 0], [0.5, 0]]);
    expect(m.faces).toHaveLength(1);
  });

  it('runs the grain of a box where it is told to', () => {
    const grain = (g?: 2): [number, number][] => {
      const m = blank();
      m.box(0, 2, 0, 0.1, 0, 1, PLAIN, { skip: ['a0', 'a1', 'b1', 'y0', 'y1'], grain: g });
      return m.faces[0].uv;
    };
    const wide = (uv: [number, number][]): number => Math.max(...uv.map((q) => q[0])) - Math.min(...uv.map((q) => q[0]));
    expect(wide(grain())).toBeCloseTo(2);
    expect(wide(grain(2))).toBeCloseTo(1);
  });
});

describe('the ways into the cellars', () => {
  const cellars = layout.buildings.filter((b) => b.cellar);

  it('end on the ground outside, with nothing open below their sill', () => {
    expect(cellars).toHaveLength(4);
    for (const b of cellars) {
      const c = b.cellar as NonNullable<BuildingSpec['cellar']>;
      const { frame: f } = shellPlan(b);
      const soil = (d: number, s: number): number => {
        const [x, y, z] = c.side === 'R' ? f.point(f.W + d, c.at + s, 0) : c.side === 'L' ? f.point(-d, c.at + s, 0) : f.point(c.at + s, f.D + d, 0);
        return land.height(x, z) - y;
      };
      const end = c.passage + CELLAR.apron;
      const sill = c.steps?.length ? c.steps[c.steps.length - 1][1] : c.floor;
      for (let s = -1; s <= 1; s += 0.25) {
        expect(soil(end + 0.01, s), `${b.name}, ${s}`).toBeLessThan(sill + 0.02);
        expect(soil(end + 0.01, s), `${b.name}, ${s}`).toBeGreaterThan(sill - 1);
      }
      // the walls beside them reach the end, and are higher than the soil they hold
      for (const [e, tops] of [[-1, c.tops.low], [1, c.tops.high]] as const) {
        expect(tops[tops.length - 1][0], b.name).toBeCloseTo(end);
        let from = 0;
        for (const [to, top] of tops) {
          for (let d = from + 0.05; d < to; d += 0.05) expect(soil(d, e * (CELLAR.passage / 2 + CELLAR.wall + 0.05)), `${b.name}, ${d.toFixed(2)} out`).toBeLessThan(top);
          from = to;
        }
      }
    }
  });
});
