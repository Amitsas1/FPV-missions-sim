import { describe, expect, it } from 'vitest';
import { CollisionWorld, type Contact } from '../collision';
import { TERRAIN } from '../terrain';
import { PLINTH_DEPTH, buildingParts, cutHoles, townParts, type Rect } from './buildingGen';
import { Frame } from './frame';
import { SQUARE_HALF, type BuildingSpec, buildVillage, createVillage, footprintOf, footprintSamples, tooClose } from './layout';
import { MeshData } from './meshData';

const area = (rs: Rect[]): number => rs.reduce((a, r) => a + (r.s1 - r.s0) * (r.t1 - r.t0), 0);
const overlaps = (a: Rect, b: Rect): boolean => a.s0 < b.s1 && b.s0 < a.s1 && a.t0 < b.t1 && b.t0 < a.t1;

describe('cutting holes', () => {
  const wall: Rect = { s0: 0, s1: 10, t0: 0, t1: 6 };
  const holes: Rect[] = [
    { s0: 1, s1: 3, t0: 0, t1: 2.5 }, // door
    { s0: 5, s1: 6.5, t0: 1, t1: 2.4 }, // window
    { s0: 5, s1: 6.5, t0: 4, t1: 5.4 }, // window above it
  ];
  const parts = cutHoles(wall, holes);

  it('keeps exactly the wall minus the holes', () => {
    expect(area(parts)).toBeCloseTo(60 - 5 - 2.1 - 2.1, 9);
    for (const p of parts) for (const h of holes) expect(overlaps(p, h)).toBe(false);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) expect(overlaps(parts[i], parts[j])).toBe(false);
  });

  it('joins strips so a plain wall stays one box', () => {
    expect(cutHoles(wall, [])).toHaveLength(1);
    expect(parts.length).toBeLessThanOrEqual(8);
  });
});

describe('wall meshes', () => {
  const data = new MeshData(() => [1, 1, 1]);
  // a wall along x, 10 m long, 6 m high, 0.3 m thick at z 0..0.3, with a door and a window
  data.wall({
    s: 0,
    t: 1,
    d: 2,
    outer: { s0: 0, s1: 10, t0: 0, t1: 6 },
    holes: [
      { s0: 1, s1: 3, t0: 0, t1: 2.5 },
      { s0: 5, s1: 6.5, t0: 1, t1: 2.4 },
    ],
    d0: 0,
    d1: 0.3,
    colour: 0,
  });
  const tris = Array.from({ length: data.triangles }, (_, i) => {
    const p = data.positions.slice(i * 9, i * 9 + 9);
    const n = data.normals.slice(i * 9, i * 9 + 3);
    const e1 = [p[3] - p[0], p[4] - p[1], p[5] - p[2]];
    const e2 = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    return { cross, n, area: Math.hypot(cross[0], cross[1], cross[2]) / 2 };
  });

  it('winds every triangle to face the way its normal points', () => {
    for (const t of tris) expect(t.cross[0] * t.n[0] + t.cross[1] * t.n[1] + t.cross[2] * t.n[2]).toBeGreaterThan(0);
  });

  it('covers each side of the wall exactly, with the holes left open', () => {
    const side = (nz: number): number => tris.filter((t) => t.n[2] === nz).reduce((a, t) => a + t.area, 0);
    expect(side(1)).toBeCloseTo(60 - 5 - 2.1, 9);
    expect(side(-1)).toBeCloseTo(60 - 5 - 2.1, 9);
    // the door's sides and top, the window's four sides: (2.5 + 2.5 + 2) + (1.4 + 1.4 + 1.5 + 1.5), all 0.3 deep
    const reveals = tris.filter((t) => t.n[2] === 0).reduce((a, t) => a + t.area, 0);
    const edges = (10 + 10 + 6 + 6) * 0.3;
    expect(reveals).toBeCloseTo((7 + 5.8) * 0.3 + edges, 9);
  });
});

describe('village layout', () => {
  const { layout, land } = createVillage();
  const parts = townParts(layout);
  const world = new CollisionWorld(parts.filter((p) => p.solid).map((p) => p.b), 0, 8, land);
  const out: Contact[] = [];
  /** Can a drone-sized sphere (plus a margin) move in a straight line between two points? */
  const clear = (a: [number, number, number], b: [number, number, number], r = 0.3): boolean => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t };
      if (world.sphereContacts(p, r, out) > 0) return false;
    }
    return true;
  };

  it('is the same every time', () => {
    expect(JSON.stringify(buildVillage().layout)).toBe(JSON.stringify(layout));
  });

  it('is a real village: lots of houses and the named places', () => {
    expect(layout.buildings.length).toBeGreaterThan(150);
    const names = layout.buildings.map((b) => b.name);
    for (const n of ['Assembly hall', 'Bell tower', 'Café', 'Market shop', 'Main road shop', 'Lane house', 'Village house', 'Parking garage']) {
      expect(names).toContain(n);
    }
  });

  it('is not a grid: buildings face every way, at many different heights', () => {
    const yaws = new Set(layout.buildings.map((b) => Math.round((((b.place?.yaw ?? 0) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) * 20)));
    expect(yaws.size).toBeGreaterThan(20); // angles spread over every 1/20th of a right angle and more
    const heights = layout.buildings.map((b) => b.place?.y ?? 0);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(20);
  });

  it('thins out from a dense centre to a few houses far out', () => {
    const at = (r0: number, r1: number) =>
      layout.buildings.filter((b) => {
        const r = Math.hypot(b.place?.x ?? 0, b.place?.z ?? 0);
        return r >= r0 && r < r1;
      }).length / (Math.PI * (r1 * r1 - r0 * r0));
    expect(at(0, 120)).toBeGreaterThan(3 * at(250, 450));
    expect(at(250, 450)).toBeGreaterThan(0);
  });

  it('keeps roads and the square free of buildings (except the bell tower in its corner)', () => {
    for (const b of layout.buildings) {
      for (const p of footprintSamples(footprintOf(b))) {
        expect(land.roadGap(p.x, p.z), `${b.id} ${b.name} is on a road`).toBeGreaterThan(1);
        if (b.kind !== 'tower') expect(Math.abs(p.x) < SQUARE_HALF && Math.abs(p.z) < SQUARE_HALF, `${b.id} ${b.name} is on the square`).toBe(false);
      }
    }
  });

  it('never puts two buildings in the same place, and leaves a gap to fly between them', () => {
    const fs = layout.buildings.map((b) => footprintOf(b));
    for (let i = 0; i < fs.length; i++) {
      for (let j = i + 1; j < fs.length; j++) {
        expect(tooClose(fs[i], fs[j], 1.5), `${layout.buildings[i].id} is too close to ${layout.buildings[j].id}`).toBe(false);
      }
    }
  });

  it('stands every building on level ground at its own height (its stone base shows where the ground drops)', () => {
    for (const b of layout.buildings) {
      const y = b.place?.y ?? 0;
      const f = footprintOf(b);
      // exactly level under the building, away from the walls (the ground is drawn in 1 m triangles)…
      const inner = { ...f, hw: f.hw - 1.5, hd: f.hd - 1.5 };
      if (inner.hw > 0 && inner.hd > 0) for (const p of footprintSamples(inner)) expect(Math.abs(land.surface(p.x, p.z) - y), `${b.id} ${b.name}`).toBeLessThan(1e-6);
      // …and at the walls never far above the floor, nor below the stone base
      for (const p of footprintSamples(f)) {
        const d = land.surface(p.x, p.z) - y;
        expect(d, `${b.id} ${b.name}`).toBeLessThan(0.8);
        expect(d, `${b.id} ${b.name}`).toBeGreaterThan(-PLINTH_DEPTH + 0.5);
      }
    }
  });

  it('starts the drone on open ground', () => {
    const s = layout.spawn;
    expect(world.sphereContacts({ x: s.x, y: 1, z: s.z }, 1, out)).toBe(0);
    expect(clear([s.x, 1.5, s.z], [s.x, 1.5, s.z - 8])).toBe(true); // room to take off forward
  });

  it('lets you fly in the front door of every enterable building and out the back', () => {
    for (const b of layout.buildings.filter((x) => x.kind === 'shell')) {
      const f = new Frame(b);
      // doors sit on the centre-most window position, which can be off-centre: scan along the front
      const ok = Array.from({ length: Math.floor(f.W / 0.2) }, (_, i) => i * 0.2).some((a) => clear(f.point(a, -1.5, 1.3), f.point(a, f.D + 1.5, 1.3), 0.25));
      expect(ok, `${b.name || b.id}: no straight path through the doors`).toBe(true);
    }
  });

  it('has real floors upstairs that you reach through the stairwell', () => {
    const house = layout.buildings.find((b) => b.name === 'Lane house') as BuildingSpec;
    const parts = buildingParts(house);
    const f = new Frame(house);
    const fh = house.floorHeight;
    // straight up from the middle of the room hits the first floor's slab
    expect(clear(f.point(f.W / 2, f.D / 2, 1.5), f.point(f.W / 2, f.D / 2, fh + 1.5))).toBe(false);
    // somewhere there is a hole to fly up through
    const slabs = parts.filter((p) => Math.abs(p.b.max.y - fh) < 1e-6);
    expect(slabs.length).toBeGreaterThan(1);
  });

  it('keeps the village inside the detailed land', () => {
    for (const b of layout.buildings) {
      for (const p of footprintSamples(footprintOf(b))) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThan(TERRAIN.half - 30);
    }
  });
});

describe('roads on the land', () => {
  it('lie on the ground everywhere, edges and junctions too (never floating, never buried)', () => {
    const { land } = createVillage();
    for (const road of land.roads) {
      const pts = road.points;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const l = Math.hypot(b.x - a.x, b.z - a.z);
        const sx = -(b.z - a.z) / l;
        const sz = (b.x - a.x) / l;
        // the drawn road's edge reaches a little past the gravel's edge
        const edge = road.halfWidth + road.shoulder * 1.1;
        for (const off of [-edge, -road.halfWidth, 0, road.halfWidth, edge]) {
          const x = p.x + sx * off;
          const z = p.z + sz * off;
          expect(Math.abs(p.y - land.surface(x, z)), `road at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(0.35);
        }
      }
    }
  });
});
