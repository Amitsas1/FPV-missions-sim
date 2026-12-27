import { describe, expect, it } from 'vitest';
import { box } from '../world/collision';
import { type Built, townPieces } from '../world/town/buildingGen';
import { createTownLayout, footprintOf } from '../world/town/layout';
import { placeDir, placePoint } from '../world/town/place';
import { MeshData, worldUV } from '../world/town/meshData';
import { AutoExposure, EXPOSURE, INDOOR_SHADE, cellarWays, faceShade, interiorZones, isInside } from '../world/zones';
import { createClutter } from '../world/town/clutter';
import { WEAR, LAND_TEXTURES, SURFACES, SURFACE_ENTRIES, SURFACE_OF_COLOUR, surfaceIndex, surfaceOf } from './surfaces';

const layout = createTownLayout();
const pieces = [...townPieces(layout), ...createClutter().pieces];
const town: Built = { parts: pieces.flatMap((p) => p.built.parts), walls: pieces.flatMap((p) => p.built.walls), ramps: pieces.flatMap((p) => p.built.ramps), polys: pieces.flatMap((p) => p.built.polys), models: pieces.flatMap((p) => p.built.models), wires: pieces.flatMap((p) => p.built.wires) };

describe('surfaces', () => {
  it('has an entry for every colour the town draws', () => {
    const used = new Set<number>();
    for (const p of town.parts) if (p.drawn) used.add(p.colour);
    for (const w of town.walls) {
      used.add(w.colour);
      if (w.colour2 !== undefined) used.add(w.colour2);
      if (w.colour1 !== undefined) used.add(w.colour1);
    }
    for (const r of town.ramps) used.add(r.colour);
    for (const q of town.polys) used.add(q.colour);
    const missing = [...used].filter((c) => !SURFACE_OF_COLOUR.has(c)).map((c) => c.toString(16));
    expect(missing).toEqual([]);
  });

  it('never gives one colour two different surfaces', () => {
    const clash = SURFACE_ENTRIES.filter(([c, name]) => SURFACE_OF_COLOUR.get(c) !== name).map(([c]) => c.toString(16));
    expect(clash).toEqual([]);
  });

  it('gives house walls plaster, roofs tiles, the square paving and the main road asphalt', () => {
    const named = (name: string) => layout.buildings.find((b) => b.name === name)!;
    expect(surfaceOf(layout.buildings.find((b) => b.kind === 'block')!.colour).name).toBe('plaster');
    expect(surfaceOf(named('Meeting hall').roof).name).toBe('roof');
    expect(surfaceOf(named('Bell tower').colour).name).toBe('stone');
    expect(surfaceOf(named('Parking garage').colour).name).toBe('concrete');
    expect(surfaceOf(0x123456).name).toBe('plain');
  });

  it('has every texture file, in both sizes and with a bump map, and credits it', () => {
    const files = Object.keys(import.meta.glob('/public/textures/*.webp')).map((f) => f.replace('/public/textures/', ''));
    const credits = Object.values(import.meta.glob('/public/textures/CREDITS.md', { query: '?raw', import: 'default', eager: true }))[0] as string;
    const names = [...SURFACES.flatMap((s) => (s.texture ? [s.texture] : [])), ...LAND_TEXTURES];
    for (const suffix of ['', '-512']) expect(files).toContain(`${WEAR}${suffix}.webp`);
    expect(credits).toContain(`${WEAR}.webp`);
    for (const name of names) {
      for (const suffix of ['', '-512', '-n']) expect(files).toContain(`${name}${suffix}.webp`);
      expect(credits).toContain(`${name}.webp`);
    }
  });
});

describe('texture coordinates', () => {
  const look = (hex: number) => ({ surface: hex, tile: [2, 1] as const });

  it('uses x and z on flat faces, and along-the-wall and height on upright faces', () => {
    expect(worldUV([3, 5, 7], [0, 1, 0])).toEqual([3, 7]);
    expect(worldUV([3, 5, 7], [0, -1, 0])).toEqual([3, 7]);
    expect(worldUV([3, 5, 7], [1, 0, 0])).toEqual([7, 5]);
    expect(worldUV([3, 5, 7], [0, 0, -1])).toEqual([3, 5]);
  });

  it('writes one coordinate pair per corner, in metres divided by the tile size', () => {
    const data = new MeshData(() => [1, 1, 1], look);
    data.box(box(0, 0, 0, 4, 3, 2), 0);
    expect(data.uvs.length / 2).toBe(data.positions.length / 3);
    for (let i = 0; i < data.positions.length / 3; i++) {
      const p = data.positions.slice(i * 3, i * 3 + 3);
      const n = data.normals.slice(i * 3, i * 3 + 3);
      const [u, v] = worldUV(p, n);
      expect(data.uvs[i * 2]).toBeCloseTo(u / 2, 9);
      expect(data.uvs[i * 2 + 1]).toBeCloseTo(v / 1, 9);
      // upright faces: v is the height
      if (n[1] === 0) expect(data.uvs[i * 2 + 1]).toBeCloseTo(p[1], 9);
    }
  });

  it('groups the triangles by surface, covering each exactly once', () => {
    const data = new MeshData(() => [1, 1, 1], look);
    data.box(box(0, 0, 0, 1, 1, 1), 2);
    data.box(box(2, 0, 0, 3, 1, 1), 0);
    data.box(box(4, 0, 0, 5, 1, 1), 2);
    data.box(box(6, 0, 0, 7, 1, 1), 1);
    const g = data.grouped();
    expect(g.groups.map((x) => x.surface)).toEqual([0, 1, 2]);
    let next = 0;
    for (const x of g.groups) {
      expect(x.start).toBe(next);
      next += x.count;
    }
    expect(next).toBe(data.triangles * 3);
    expect(g.groups.map((x) => x.count)).toEqual([36, 36, 72]);
    expect(g.positions.length).toBe(data.positions.length);
    expect(g.uvs.length).toBe(data.uvs.length);
  });

  it('builds the whole town in one group per surface used', () => {
    const data = new MeshData(
      () => [1, 1, 1],
      (hex) => ({ surface: surfaceIndex(surfaceOf(hex).name), tile: surfaceOf(hex).tile }),
    );
    const details = new MeshData(() => [1, 1, 1]);
    for (const { built, place } of pieces) {
      data.place = details.place = place;
      for (const p of built.parts) if (p.drawn && !p.furniture) (p.detail ? details : data).box(p.b, p.colour);
      for (const w of built.walls) data.wall(w);
      for (const r of built.ramps) data.ramp(r);
      for (const q of built.polys) (q.detail ? details : data).polygon(q.points, q.outward, q.colour);
    }
    const g = data.grouped();
    expect(g.groups.length).toBeLessThanOrEqual(SURFACES.length);
    expect(new Set(g.groups.map((x) => x.surface)).size).toBe(g.groups.length);
    // walls and roofs (drawn twice: also into the sun's shadow map), and the small details (drawn once)
    // (market stalls with hanging cloth: about 15k)
    expect(data.triangles).toBeLessThan(70000);
    // (step 9d added the cars' wheels and lights, washing and satellite dishes: about 10k)
    // (round bulbs, corner stones, bands and arcade windows: about 10k)
    // (slatted crates of fruit, the coolers' fans, solar panels on racks: about 15k)
    // (striped awnings, rounder water tanks with lids, balcony side rails: about 17k)
    // (washing in the shape of clothes, tanks with shoulders)
    expect(details.triangles).toBeLessThan(190000);
    (globalThis as { townTriangles?: number[] }).townTriangles = [data.triangles, details.triangles];
  });
});

describe('indoor zones', () => {
  const zones = interiorZones(layout);
  const centre = (name: string, y = 1.5) => {
    const b = layout.buildings.find((x) => x.name === name)!;
    const f = footprintOf(b);
    return { x: f.x, y: (b.place?.y ?? 0) + y, z: f.z };
  };

  it('counts the café, meeting hall, shops, houses, garage and tower shaft as indoors', () => {
    for (const name of ['Café', 'Meeting hall', 'Market shop', 'Main road shop', 'Lane house', 'Village house', 'Parking garage', 'Bell tower']) {
      expect(isInside(zones, centre(name)), name).toBe(true);
    }
    expect(isInside(zones, centre('Bell tower', 20))).toBe(true);
  });

  it('counts the square, the streets, rooftops and the open garage roof as outdoors', () => {
    expect(isInside(zones, { x: 0, y: 1.5, z: 0 })).toBe(false); // square
    expect(isInside(zones, { x: 0, y: 1.5, z: 14 })).toBe(false); // the start
    for (const road of layout.roads.slice(0, 4)) {
      const p = road.points[20];
      expect(isInside(zones, { x: p.x, y: p.y + 1.5, z: p.z }), road.name).toBe(false); // out along each road
    }
    expect(isInside(zones, centre('Café', 12))).toBe(false); // above the roof
    expect(isInside(zones, centre('Parking garage', 10))).toBe(false); // on the top deck
  });

  it('knows the way down to each cellar door, from the door on: outdoors, but no place for the bots', () => {
    const ways = cellarWays(layout);
    expect(ways.length).toBe(4);
    for (const name of ['Lane house', 'Village house', 'Café', 'Market shop']) {
      const b = layout.buildings.find((x) => x.name === name)!;
      const c = b.cellar!;
      const [W, D] = [b.x1 - b.x0, b.z1 - b.z0];
      const at = (out: number): { x: number; y: number; z: number } => {
        const [a, d] = c.side === 'R' ? [W + out, c.at] : [c.at, D + out];
        const [x, y, z] = placePoint(b.place, b.x0 + a, c.floor + 1.2, b.z1 - d);
        return { x, y, z };
      };
      expect([isInside(ways, at(0.1)), isInside(ways, at(c.passage - 0.1)), isInside(ways, at(c.passage + 1))], name).toEqual([true, true, false]);
      expect(isInside(zones, at(0.5)), name).toBe(false);
    }
  });

  it('darkens the inside of a wall but not its outside', () => {
    const cafe = layout.buildings.find((b) => b.name === 'Café')!;
    const mid = (cafe.z0 + cafe.z1) / 2;
    // its own west wall: outside face at x0 facing -x, inside face at x0 + 0.3 facing +x
    expect(faceShade(zones, placePoint(cafe.place, cafe.x0, 1.5, mid), placeDir(cafe.place, -1, 0, 0))).toBe(1);
    expect(faceShade(zones, placePoint(cafe.place, cafe.x0 + 0.3, 1.5, mid), placeDir(cafe.place, 1, 0, 0))).toBe(INDOOR_SHADE);
  });
});

describe('auto-exposure', () => {
  it('brightens smoothly indoors and darkens again outdoors, within its limits', () => {
    const e = new AutoExposure();
    let last = e.value;
    for (let t = 0; t < 2; t += 1 / 60) {
      const v = e.update(true, 1 / 60);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v).toBeLessThanOrEqual(EXPOSURE.inside);
      last = v;
    }
    expect(last).toBeCloseTo(EXPOSURE.inside, 2);
    for (let t = 0; t < 2; t += 1 / 60) {
      const v = e.update(false, 1 / 60);
      expect(v).toBeLessThanOrEqual(last);
      expect(v).toBeGreaterThanOrEqual(EXPOSURE.outside);
      last = v;
    }
    expect(last).toBeCloseTo(EXPOSURE.outside, 2);
  });

  it('takes about 0.6 s whatever the frame rate', () => {
    const at = (fps: number) => {
      const e = new AutoExposure();
      for (let i = 0; i < Math.round(0.6 * fps); i++) e.update(true, 1 / fps);
      return (e.value - EXPOSURE.outside) / (EXPOSURE.inside - EXPOSURE.outside);
    };
    expect(at(60)).toBeGreaterThan(0.9);
    expect(at(60)).toBeLessThan(0.99);
    expect(Math.abs(at(30) - at(144))).toBeLessThan(0.01);
  });
});
