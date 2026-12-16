import { describe, expect, it } from 'vitest';
import { CollisionWorld, type Contact } from '../collision';
import { buildingParts, cutHoles, townParts, type Rect } from './buildingGen';
import { createTownLayout, SQUARE_HALF, type BuildingSpec } from './layout';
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

describe('town layout', () => {
  const layout = createTownLayout();
  const parts = townParts(layout);
  const world = new CollisionWorld(parts.filter((p) => p.solid).map((p) => p.b));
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
    expect(JSON.stringify(createTownLayout())).toBe(JSON.stringify(layout));
  });

  it('has a full town: many houses and the named places', () => {
    expect(layout.buildings.length).toBeGreaterThan(60);
    const names = layout.buildings.map((b) => b.name);
    for (const n of ['Church', 'Bell tower', 'Café', 'Market shop', 'Main road shop', 'Lane house', 'Harbour house']) {
      expect(names).toContain(n);
    }
  });

  it('keeps streets and the square free of buildings (except the bell tower in its corner)', () => {
    for (const b of layout.buildings) {
      if (b.kind === 'tower') continue;
      for (const p of layout.paving) {
        const hit = b.x0 < p.x1 && p.x0 < b.x1 && b.z0 < p.z1 && p.z0 < b.z1;
        expect(hit, `${b.id} ${b.name} is on the ${p.kind}`).toBe(false);
      }
    }
  });

  it('never puts two buildings in the same place', () => {
    const bs = layout.buildings;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i];
        const b = bs[j];
        const hit = a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6;
        expect(hit, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('starts the drone on open ground', () => {
    const s = layout.spawn;
    expect(world.sphereContacts({ x: s.x, y: 1, z: s.z }, 1, out)).toBe(0);
    expect(clear([s.x, 1.5, s.z], [s.x, 1.5, s.z - 8])).toBe(true); // room to take off forward
  });

  /** A point just outside the middle of a building side, and its outward direction. */
  const outside = (b: BuildingSpec, side: string, d: number, y: number): [number, number, number] => {
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    if (side === 'n') return [cx, y, b.z0 - d];
    if (side === 's') return [cx, y, b.z1 + d];
    if (side === 'w') return [b.x0 - d, y, cz];
    return [b.x1 + d, y, cz];
  };
  const back = { n: 's', s: 'n', e: 'w', w: 'e' } as const;

  it('lets you fly in the front door of every enterable building and out the back', () => {
    for (const b of layout.buildings.filter((x) => x.kind === 'shell')) {
      // doors sit on the centre-most window position, which can be off-centre: scan along the front
      const doorY = 1.3;
      const width = b.front === 'n' || b.front === 's' ? b.x1 - b.x0 : b.z1 - b.z0;
      const offsets = Array.from({ length: Math.floor(width / 0.2) }, (_, i) => -width / 2 + i * 0.2);
      const ok = offsets.some((off) => {
        const along = b.front === 'n' || b.front === 's' ? [off, 0, 0] : [0, 0, off];
        const a = outside(b, b.front, 2, doorY);
        const z = outside(b, back[b.front], 2, doorY);
        return clear([a[0] + along[0], a[1], a[2] + along[2]], [z[0] + along[0], z[1], z[2] + along[2]], 0.25);
      });
      expect(ok, `${b.name || b.id}: no straight path through the doors`).toBe(true);
    }
  });

  it('lets you fly up inside the bell tower and out of the belfry', () => {
    const t = layout.buildings.find((b) => b.kind === 'tower') as BuildingSpec;
    const h = t.floors * t.floorHeight;
    const cx = (t.x0 + t.x1) / 2;
    const cz = (t.z0 + t.z1) / 2;
    // in through the south door, up the shaft beside the bell, out through the belfry's north side
    expect(clear([cx, 1.5, t.z1 + 3], [cx, 1.5, cz])).toBe(true);
    expect(clear([cx, 1.5, cz], [cx + 2.2, 1.5, cz])).toBe(true);
    expect(clear([cx + 2.2, 1.5, cz], [cx + 2.2, h - 5, cz])).toBe(true);
    expect(clear([cx + 1.5, h - 5, cz], [cx + 1.5, h - 5, t.z0 - 3])).toBe(true);
    // but the walls are solid
    expect(clear([cx, 12, t.z1 + 3], [cx, 12, cz])).toBe(false);
  });

  it('has real floors upstairs that you reach through the stairwell', () => {
    const house = layout.buildings.find((b) => b.name === 'Lane house') as BuildingSpec;
    const parts = buildingParts(house);
    const cx = (house.x0 + house.x1) / 2;
    const cz = (house.z0 + house.z1) / 2;
    const fh = house.floorHeight;
    // straight up from the middle of the room hits the first floor's slab
    expect(clear([cx, 1.5, cz], [cx, fh + 1.5, cz])).toBe(false);
    // somewhere there is a hole to fly up through
    const slabs = parts.filter((p) => Math.abs(p.b.max.y - fh) < 1e-6);
    expect(slabs.length).toBeGreaterThan(1);
  });

  it('keeps the town inside sensible bounds', () => {
    for (const b of layout.buildings) {
      expect(Math.abs(b.x0) < 120 && Math.abs(b.x1) < 120 && Math.abs(b.z0) < 120 && Math.abs(b.z1) < 120).toBe(true);
    }
    expect(SQUARE_HALF).toBe(25);
  });
});
