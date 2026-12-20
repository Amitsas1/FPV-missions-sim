import { describe, expect, it } from 'vitest';
import { type AABB, CollisionWorld, type Contact } from '../collision';
import { buildBuilding, shellPlan, townParts } from './buildingGen';
import { FURNITURE, FURNITURE_KINDS } from './furniture';
import { LEAD } from './arches';
import { CEILING_PAINT, ceilingOver } from './interiors';
import { placePoint } from './place';
import { createVillage } from './layout';

const boxesOverlap = (p: AABB, q: AABB): boolean =>
  p.min.x < q.max.x && q.min.x < p.max.x && p.min.y < q.max.y && q.min.y < p.max.y && p.min.z < q.max.z && q.min.z < p.max.z;

describe('furniture models', () => {
  const { layout, land } = createVillage();
  const shells = layout.buildings.filter((b) => b.kind === 'shell');

  it('has every model file, and credits it', () => {
    const files = Object.keys(import.meta.glob('/public/models/*.glb')).map((f) => f.replace('/public/models/', ''));
    const credits = Object.values(import.meta.glob('/public/models/CREDITS.md', { query: '?raw', import: 'default', eager: true }))[0] as string;
    for (const kind of FURNITURE_KINDS) {
      const file = `${FURNITURE[kind].file}.glb`;
      expect(files, kind).toContain(file);
      expect(credits, kind).toContain(file);
    }
    // nothing downloaded that is not used
    expect(files.length).toBe(new Set(FURNITURE_KINDS.map((k) => FURNITURE[k].file)).size);
  });

  it('puts furniture in every building you can fly into, inside it, and makes each piece solid', () => {
    for (const b of shells) {
      const built = buildBuilding(b);
      expect(built.models.length, b.name).toBeGreaterThan(b.interior === 'hall' ? 4 : 6);
      const solids = built.parts.filter((p) => p.solid).map((p) => p.b);
      for (const m of built.models) {
        const e = 1e-6;
        expect(m.box.min.x >= b.x0 - e && m.box.max.x <= b.x1 + e && m.box.min.z >= b.z0 - e && m.box.max.z <= b.z1 + e, `${b.name}: ${m.kind} sticks out`).toBe(true);
        // something solid where the model is drawn, so you crash into what you see
        expect(solids.some((s) => boxesOverlap(s, m.box)), `${b.name}: ${m.kind} is not solid`).toBe(true);
        // turned a whole number of quarter turns, so it fills its box
        expect(Math.abs(Math.sin(2 * m.yaw)), m.kind).toBeLessThan(1e-9);
      }
    }
  });

  it('places each model close to its real size (stretched by less than a third)', () => {
    for (const b of shells) {
      for (const m of buildBuilding(b).models) {
        const [w, h, d] = FURNITURE[m.kind].size;
        const turned = Math.abs(Math.sin(m.yaw)) > 0.5;
        const sx = m.box.max.x - m.box.min.x;
        const sz = m.box.max.z - m.box.min.z;
        const got = [turned ? sz : sx, m.box.max.y - m.box.min.y, turned ? sx : sz];
        // the assembly hall's chandeliers are made bigger on purpose
        const scale = m.kind === 'chandelier' ? got[1] / h : 1;
        [w, h, d].forEach((v, i) => expect(got[i] / (v * scale), `${b.name}: ${m.kind}`).toBeGreaterThan(0.75));
        [w, h, d].forEach((v, i) => expect(got[i] / (v * scale), `${b.name}: ${m.kind}`).toBeLessThan(1.33));
      }
    }
  });

  it('hangs the chandeliers from the ceiling, above a flying drone\'s head', () => {
    for (const b of shells) {
      const { plan } = shellPlan(b);
      const lamps = buildBuilding(b).models.filter((m) => m.kind === 'chandelier');
      expect(lamps.length, b.name).toBeGreaterThan(0);
      for (const m of lamps) {
        const floor = Math.floor((m.box.min.y + 0.01) / plan.floorHeight);
        expect(m.box.max.y).toBeCloseTo(ceilingOver(plan, floor), 5);
        expect(m.box.min.y - floor * plan.floorHeight, b.name).toBeGreaterThan(2.1);
      }
    }
  });

  it('paints the front rooms\' ceilings', () => {
    for (const b of shells.filter((x) => x.interior !== 'hall')) {
      expect(buildBuilding(b).polys.filter((p) => p.colour === CEILING_PAINT.band).length, b.name).toBeGreaterThan(3);
    }
  });

  it('glazes every assembly hall window with coloured glass, and leaves the other buildings\' windows open', () => {
    const world = new CollisionWorld(townParts(layout).filter((p) => p.solid).map((p) => p.b), 0, 8, land);
    const out: Contact[] = [];
    // a line straight through the middle of a hole in a wall (in the building's own coordinates)
    const through = (b: (typeof shells)[number], w: { s: number; d: number; d0: number; d1: number }, h: { s0: number; s1: number; t0: number; t1: number }): boolean => {
      for (let i = 0; i <= 60; i++) {
        const local = [0, (h.t0 + h.t1) / 2, 0];
        local[w.s] = (h.s0 + h.s1) / 2;
        local[w.d] = (w.d0 + w.d1) / 2 - 1.5 + (3 * i) / 60;
        const [x, y, z] = placePoint(b.place, local[0], local[1], local[2]);
        if (world.sphereContacts({ x, y, z }, 0.11, out) > 0) return false;
      }
      return true;
    };
    for (const b of shells) {
      const built = buildBuilding(b);
      // the outside walls' windows (holes not at floor level)
      const windows = built.walls.filter((w) => w.t === 1 && w.d1 - w.d0 > 0.2).flatMap((w) => w.holes.filter((h) => h.t0 % b.floorHeight > 0.01).map((h) => ({ w, h })));
      expect(windows.length, b.name).toBeGreaterThan(3);
      const open = windows.filter(({ w, h }) => through(b, w, h)).length;
      if (b.interior === 'hall') {
        expect(open, 'assembly hall windows are glass').toBe(0);
        expect(built.parts.filter((p) => p.solid && p.colour === LEAD).length).toBe(windows.length);
      } else {
        // a few may have a cupboard in front, like a real room; most you can fly through
        expect(open / windows.length, b.name).toBeGreaterThan(0.6);
      }
    }
  });
});
