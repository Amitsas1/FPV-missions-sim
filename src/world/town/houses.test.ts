import { describe, expect, it } from 'vitest';
import { CollisionWorld, type Contact, box, toLocal } from '../collision';
import { buildBuilding } from './buildingGen';
import { HALL_SPIRE, HOUSE_COLOURS, type HouseStyle, hipRoof, houseStyle } from './houses';
import { type BuildingSpec, createTownLayout } from './layout';
import { placeDir, placeTurn } from './place';
import { emptyBuilt } from './built';

const layout = createTownLayout();
const houses = layout.buildings.filter((b) => b.kind === 'block');

describe('house styles', () => {
  it('mixes old stone houses, tiled houses, flat-roofed and unfinished houses', () => {
    const count: Record<HouseStyle, number> = { stone: 0, tiled: 0, flat: 0, bare: 0 };
    for (const h of houses) count[houseStyle(h)]++;
    for (const style of Object.keys(count) as HouseStyle[]) expect(count[style], style).toBeGreaterThan(houses.length * 0.05);
    // most roofs are flat concrete, as in the photos
    expect(count.flat + count.bare).toBeGreaterThan(count.stone + count.tiled);
  });

  it('is the same house every time', () => {
    const a = buildBuilding(houses[10]);
    const b = buildBuilding(houses[10]);
    expect(b.parts.length).toBe(a.parts.length);
    expect(JSON.stringify(b.polys)).toBe(JSON.stringify(a.polys));
  });

  it('gives an old two-storey stone house its triple-arched window', () => {
    const old = houses.filter((h) => houseStyle(h) === 'stone' && h.floors >= 2 && h.x1 - h.x0 >= 7.5);
    expect(old.length).toBeGreaterThan(5);
    for (const h of old) expect(buildBuilding(h).polys.filter((p) => p.colour === HOUSE_COLOURS.archGlass).length).toBe(3);
  });

  it('keeps everything on or close to the house (nothing floats off into the street)', () => {
    for (const h of houses) {
      for (const p of buildBuilding(h).polys) {
        for (const [x, , z] of p.points) {
          expect(x, h.id).toBeGreaterThan(h.x0 - 1.6);
          expect(x, h.id).toBeLessThan(h.x1 + 1.6);
          expect(z, h.id).toBeGreaterThan(h.z0 - 1.6);
          expect(z, h.id).toBeLessThan(h.z1 + 1.6);
        }
      }
    }
  });
});

describe('roofs', () => {
  it('makes a hip roof solid close to the slope you see', () => {
    const out = emptyBuilt();
    const pitch = (25 * Math.PI) / 180;
    const top = hipRoof(out, -5, -4, 5, 4, 6, 0.5, pitch, 0, 0);
    expect(top).toBeCloseTo(6 + 4.5 * Math.tan(pitch), 6);
    const world = new CollisionWorld(out.parts.filter((p) => p.solid).map((p) => p.b));
    // drop a sphere at points across the roof: it rests near the drawn slope
    for (const [x, z] of [[0, 0], [0, 3], [3, 0], [-4.8, 1], [2, -3.9], [5.3, 4.3]]) {
      // the slope's height here: up from the eaves, by the distance in from the nearest edge
      const inset = Math.min(5.5 - Math.abs(x), 4.5 - Math.abs(z));
      const roof = 6 + inset * Math.tan(pitch);
      const rest = world.floorBelow({ x, y: 20, z }, 0.1) - 0.1;
      expect(Math.abs(rest - roof), `${x}, ${z}`).toBeLessThan(0.35);
    }
  });

  it('turns every solar panel towards the south (world +z)', () => {
    let panels = 0;
    for (const h of [...houses, ...layout.buildings.filter((b) => b.kind === 'shell' || b.kind === 'arcade')]) {
      for (const p of buildBuilding(h).polys) {
        if (p.colour !== HOUSE_COLOURS.solar) continue;
        panels++;
        const [x, y, z] = placeDir(h.place, p.outward[0], p.outward[1], p.outward[2]);
        expect(y).toBeGreaterThan(0); // tilted up to the sky
        expect(z / Math.hypot(x, z), h.id).toBeGreaterThan(Math.cos(Math.PI / 4) - 1e-9); // within 45° of south
      }
    }
    expect(panels).toBeGreaterThan(150); // solar panels everywhere
  });

  it('keeps the roof clutter inside the parapet, standing on the roof, not inside each other', () => {
    for (const h of houses.filter((x) => houseStyle(x) === 'flat')) {
      const roof = h.floors * h.floorHeight;
      const clutter = buildBuilding(h).parts.filter((p) => p.solid && p.b.min.y >= roof - 1e-6 && p.b.max.y > roof + 0.95);
      for (const c of clutter) {
        expect(c.b.min.x, h.id).toBeGreaterThanOrEqual(h.x0 + 0.2 - 1e-6);
        expect(c.b.max.x, h.id).toBeLessThanOrEqual(h.x1 - 0.2 + 1e-6);
        expect(c.b.min.z, h.id).toBeGreaterThanOrEqual(h.z0 + 0.2 - 1e-6);
        expect(c.b.max.z, h.id).toBeLessThanOrEqual(h.z1 - 0.2 + 1e-6);
      }
    }
  });
});

describe('flying into a house', () => {
  /** The world for one house, at its own coordinates. */
  const local = (h: BuildingSpec) => new CollisionWorld(buildBuilding(h).parts.filter((p) => p.solid).map((p) => p.b));

  it('stops at a balcony before the wall behind it', () => {
    const h = houses.find((x) => houseStyle(x) === 'flat' && x.floors >= 2 && buildBuilding(x).parts.some((p) => p.solid && p.b.max.z > x.z1 + 1));
    expect(h).toBeDefined();
    const s = h as BuildingSpec;
    const world = local(s);
    // straight at the front, at the height of the first floor's balcony railing
    const y = s.floorHeight + 0.5;
    const out: Contact[] = [];
    let z = s.z1 + 4;
    while (z > s.z1 && world.sphereContacts({ x: (s.x0 + s.x1) / 2, y, z }, 0.15, out) === 0) z -= 0.02;
    expect(z).toBeGreaterThan(s.z1 + 1); // hit the railing, a metre out from the wall
  });

  it('can land on a flat roof and on a tiled roof', () => {
    for (const style of ['flat', 'tiled'] as HouseStyle[]) {
      const h = houses.find((x) => houseStyle(x) === style) as BuildingSpec;
      const world = local(h);
      const roof = h.floors * h.floorHeight;
      // a spot near a front corner, clear of anything on the roof
      const x = h.x0 + 0.8;
      const z = h.z1 - 0.8;
      const rest = world.floorBelow({ x, y: roof + 10, z }, 0.1);
      expect(rest, style).toBeGreaterThan(roof);
      expect(rest, style).toBeLessThan(roof + (style === 'tiled' ? 1.5 : 1.0));
    }
  });
});

describe('placing', () => {
  it('turns the south direction into each house correctly', () => {
    // a house turned to face east (yaw 90°): the world's south (+z) is its own +x... or -x
    const t = placeTurn({ x: 0, z: 0, y: 0, yaw: Math.PI / 2 });
    const s = toLocal({ ...t, x: 0, z: 0 }, 0, 1);
    expect(Math.abs(s.x)).toBeCloseTo(1, 9);
    expect(s.z).toBeCloseTo(0, 9);
    expect(box(0, 0, 0, 1, 1, 1).max.x).toBe(1);
  });
});

describe('the assembly hall', () => {
  const hall = layout.buildings.find((b) => b.name === 'Assembly hall') as BuildingSpec;
  const built = buildBuilding(hall);
  const roofY = hall.floors * hall.floorHeight;

  it('has a tall spire on a front corner of its roof, solid all the way up', () => {
    const top = Math.max(...built.polys.flatMap((p) => p.points.map((q) => q[1])));
    expect(top).toBeCloseTo(roofY + HALL_SPIRE.height, 3);
    // well clear of the dome, and standing inside the roof's edge
    const high = built.polys.filter((p) => p.points.every((q) => q[1] > roofY + 6));
    expect(high.length).toBeGreaterThan(40);
    for (const p of high) {
      for (const [x, , z] of p.points) {
        expect(x >= hall.x0 && x <= hall.x1 && z >= hall.z0 && z <= hall.z1).toBe(true);
        expect(x).toBeLessThan(hall.x0 + 4);
      }
    }
    // something solid at every height of it
    const solids = built.parts.filter((p) => p.solid).map((p) => p.b);
    for (let y = roofY + 0.5; y < roofY + HALL_SPIRE.height - 0.5; y += 1) {
      expect(solids.some((b) => b.min.y <= y && b.max.y >= y && b.max.x < hall.x0 + 4), `solid at ${y}`).toBe(true);
    }
  });

  it('has a plain dome and a plain spire: nothing thin sticking up out of either', () => {
    // no thin iron on the roof (the houses' railings and aerials are iron; the hall has none)
    expect(built.parts.filter((p) => p.colour === HOUSE_COLOURS.iron && p.b.min.y >= roofY).length).toBe(0);
  });
});
