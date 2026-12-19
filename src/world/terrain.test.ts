import { describe, expect, it } from 'vitest';
import { cloneConfig } from '../flight/config';
import { Drone } from '../game/drone';
import { CollisionWorld, box, sphereVsBox, toLocal, toWorld, turn, worldBounds, type AABB, type Contact } from './collision';
import { TERRAIN, Terrain, roadThrough } from './terrain';
import { createLand } from './town/layout';
import { ROADS, SQUARE_HALF, SQUARE_PAD } from './town/roads';

const contact = (): Contact => ({ nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0, depth: 0 });
const land = createLand();

describe('terrain', () => {
  it('draws the same ground it collides with: the surface meets the heights at every grid corner', () => {
    for (let k = 0; k < 200; k++) {
      const x = Math.round(Math.sin(k * 12.9898) * 900);
      const z = Math.round(Math.cos(k * 78.233) * 900);
      expect(land.surface(x, z)).toBeCloseTo(land.height(x, z), 6);
    }
  });

  it('is flat across the church square', () => {
    for (let x = -SQUARE_HALF; x <= SQUARE_HALF; x += 4) {
      for (let z = -SQUARE_HALF; z <= SQUARE_HALF; z += 4) expect(land.height(x, z)).toBeCloseTo(SQUARE_PAD.y, 6);
    }
  });

  it('climbs in terraces north of the village: flat steps with short steep walls', () => {
    const natural = new Terrain(1907);
    let flat = 0;
    let steep = 0;
    let total = 0;
    for (let z = -300; z > -700; z -= 0.5) {
      const a = natural.height(40, z);
      const b = natural.height(40, z - 0.5);
      const grade = Math.abs(b - a) / 0.5;
      total++;
      if (grade < 0.25) flat++; // gently bumpy tops
      if (grade > 1) steep++;
    }
    expect(natural.height(40, -700)).toBeGreaterThan(natural.height(40, -300) + 10); // it does climb
    expect(flat / total).toBeGreaterThan(0.6); // mostly level steps…
    expect(steep).toBeGreaterThan(5); // …with steep walls between them
  });

  it('has its mountain outside the flying area, high enough for snow', () => {
    let inside = -Infinity;
    for (let x = -TERRAIN.half; x <= TERRAIN.half; x += 64) {
      for (let z = -TERRAIN.half; z <= TERRAIN.half; z += 64) inside = Math.max(inside, land.height(x, z));
    }
    expect(inside).toBeLessThan(400);
    let peak = 0;
    for (let x = -3000; x <= 3000; x += 100) for (let z = -7000; z <= -3500; z += 100) peak = Math.max(peak, land.height(x, z));
    expect(peak).toBeGreaterThan(1500); // well above the snow line (about 1150-1350 m)
  });

  it('keeps roads within their grade limit and the ground level across them', () => {
    for (const road of land.roads) {
      const pts = road.points;
      for (let i = 1; i < pts.length; i++) {
        const run = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        expect(Math.abs(pts[i].y - pts[i - 1].y) / run).toBeLessThanOrEqual((road.maxGrade ?? TERRAIN.maxGrade) + 1e-6);
      }
      // the land along the middle of the road matches the road (away from junctions)
      for (let i = 10; i < pts.length - 10; i += 7) {
        const p = pts[i];
        if (Math.abs(p.x) > TERRAIN.half - 2 || Math.abs(p.z) > TERRAIN.half - 2) continue;
        const others = land.roads.filter((r) => r !== road).some((r) => r.points.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 14));
        if (others) continue;
        expect(Math.abs(land.surface(p.x, p.z) - p.y), `${(road as { name?: string }).name} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeLessThan(0.35);
      }
    }
    expect(land.roads.length).toBe(ROADS.length);
  });

  it('starts the four roads level with the square, and every lane level with the road it leaves', () => {
    for (const road of land.roads.slice(0, 4)) {
      const p = road.points[0];
      expect(p.y).toBeCloseTo(SQUARE_PAD.y, 6);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeCloseTo(SQUARE_HALF, 3);
    }
    for (const road of land.roads.slice(4)) {
      const p = road.points[0];
      const joins = land.roads.slice(0, land.roads.indexOf(road)).some((r) => r.points.some((q) => q.x === p.x && q.z === p.z && q.y === p.y));
      expect(joins).toBe(true);
    }
  });

  it('makes roads that never climb steeper than allowed, even up a cliff', () => {
    const pts = roadThrough(
      [
        { x: 0, z: 0 },
        { x: 0, z: -200 },
      ],
      (_x, z) => -z, // a 100% slope
      { startY: 0 },
    );
    for (let i = 1; i < pts.length; i++) expect(pts[i].y - pts[i - 1].y).toBeLessThanOrEqual(TERRAIN.maxGrade * 2 + 1e-9);
  });

  it('is fast enough to build and query', () => {
    const t0 = performance.now();
    let s = 0;
    for (let i = 0; i < 20000; i++) s += land.height((i % 200) * 3.1 - 300, Math.floor(i / 200) * 3.1 - 300);
    expect(Number.isFinite(s)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('sphere against the terrain', () => {
  // a sloped spot outside the village: find one with a real slope
  const findSlope = (): { x: number; z: number } => {
    for (let z = -200; z > -900; z -= 7) {
      for (let x = -600; x < 600; x += 13) {
        const g = Math.abs(land.surface(x + 1, z) - land.surface(x - 1, z)) / 2;
        if (g > 0.15 && g < 0.5) return { x, z };
      }
    }
    throw new Error('no slope found');
  };

  it('touches the ground under a sphere resting on it, pushing up and out', () => {
    const c = contact();
    const y = land.surface(5.3, 7.7);
    expect(land.contact({ x: 5.3, y: y + 0.05, z: 7.7 }, 0.1, c)).toBe(1);
    expect(c.ny).toBeCloseTo(1, 3);
    expect(c.depth).toBeCloseTo(0.05, 3);
    expect(land.contact({ x: 5.3, y: y + 0.2, z: 7.7 }, 0.1, c)).toBe(0);
  });

  it('on a slope, pushes out along the slope (tilted, mostly up)', () => {
    const s = findSlope();
    const c = contact();
    const y = land.surface(s.x, s.z);
    expect(land.contact({ x: s.x, y: y + 0.05, z: s.z }, 0.1, c)).toBe(1);
    expect(c.ny).toBeGreaterThan(0.85);
    expect(c.ny).toBeLessThan(0.999);
    expect(Math.hypot(c.nx, c.ny, c.nz)).toBeCloseTo(1, 6);
  });

  it('pushes a sphere that is deep under the ground back up through it', () => {
    const c = contact();
    const y = land.surface(12.5, -3.5);
    expect(land.contact({ x: 12.5, y: y - 2, z: -3.5 }, 0.1, c)).toBe(1);
    expect(c.ny).toBeGreaterThan(0.9);
    expect(c.depth).toBeGreaterThan(2);
  });

  it('a falling drone lands on the land and stays above it', () => {
    const cfg = cloneConfig();
    const world = new CollisionWorld([], 0, 8, land);
    const s = findSlope();
    const d = new Drone(cfg);
    const top = land.surface(s.x, s.z);
    d.reset({ x: s.x, y: top + 5, z: s.z }, 0);
    for (let i = 0; i < 2000; i++) d.step(0.002, { throttle: 0, roll: 0, pitch: 0, yaw: 0 }, false, world);
    const g = land.surface(d.state.p.x, d.state.p.z);
    expect(d.state.p.y).toBeGreaterThan(g);
    expect(d.state.p.y).toBeLessThan(g + 0.5);
  });

  it('finds the land below for continue-from-crash', () => {
    const world = new CollisionWorld([], 0, 8, land);
    const s = findSlope();
    const y = world.floorBelow({ x: s.x, y: land.surface(s.x, s.z) + 30, z: s.z }, 0.1);
    expect(y).toBeGreaterThan(land.surface(s.x, s.z));
    expect(y).toBeLessThan(land.surface(s.x, s.z) + 0.35);
  });
});

describe('turned boxes', () => {
  const yaw = 0.6;
  const t = turn(30, -12, yaw);
  const local = box(-2, 0, -3, 2, 5, 3);
  const turned: AABB = { ...local, turn: t };

  it('turn and turn back give the same point', () => {
    const w = toWorld(t, 1.5, -2.5);
    const l = toLocal(t, w.x, w.z);
    expect(l.x).toBeCloseTo(1.5, 9);
    expect(l.z).toBeCloseTo(-2.5, 9);
  });

  it('behaves exactly like a straight box in its own frame', () => {
    const a = contact();
    const b = contact();
    for (let k = 0; k < 300; k++) {
      const lx = Math.sin(k * 1.7) * 4;
      const ly = 2.5 + Math.cos(k * 2.3) * 3.5;
      const lz = Math.sin(k * 0.9) * 5;
      const hitLocal = sphereVsBox({ x: lx, y: ly, z: lz }, 0.4, local, a);
      const w = toWorld(t, lx, lz);
      const hitTurned = sphereVsBox({ x: w.x, y: ly, z: w.z }, 0.4, turned, b);
      expect(hitTurned).toBe(hitLocal);
      if (!hitLocal) continue;
      expect(b.depth).toBeCloseTo(a.depth, 9);
      expect(b.ny).toBeCloseTo(a.ny, 9);
      // the normal turns with the box
      const n = toWorld({ x: 0, z: 0, cos: t.cos, sin: t.sin }, a.nx, a.nz);
      expect(b.nx).toBeCloseTo(n.x, 9);
      expect(b.nz).toBeCloseTo(n.z, 9);
    }
  });

  it('is found by the world, which files it under its turned corners', () => {
    const wb = worldBounds(turned);
    for (const [lx, lz] of [
      [-2, -3],
      [2, -3],
      [-2, 3],
      [2, 3],
    ]) {
      const w = toWorld(t, lx, lz);
      expect(w.x).toBeGreaterThanOrEqual(wb.x0 - 1e-9);
      expect(w.x).toBeLessThanOrEqual(wb.x1 + 1e-9);
      expect(w.z).toBeGreaterThanOrEqual(wb.z0 - 1e-9);
      expect(w.z).toBeLessThanOrEqual(wb.z1 + 1e-9);
    }
    const world = new CollisionWorld([turned]);
    const out: Contact[] = [];
    const corner = toWorld(t, 2.05, 3.05);
    expect(world.sphereContacts({ x: corner.x, y: 2, z: corner.z }, 0.1, out)).toBe(1);
    const centre = toWorld(t, 0, 0);
    expect(world.sphereContacts({ x: centre.x, y: 5.05, z: centre.z }, 0.1, out)).toBe(1);
    expect(out[0].ny).toBe(1);
  });

  it('stops a fast drone at a thin turned wall', () => {
    const cfg = cloneConfig();
    const wallTurn = turn(5, 0, 0.5);
    const thin = new CollisionWorld([{ ...box(0, 0, -6, 0.15, 10, 6), turn: wallTurn }]);
    const d = new Drone(cfg);
    // fly along the wall's own +x (out of the wall's local frame) from 5 m in front of it
    const start = toWorld(wallTurn, -5, 0);
    d.reset({ x: start.x, y: 3, z: start.z }, 0);
    const dir = toWorld({ x: 0, z: 0, cos: wallTurn.cos, sin: wallTurn.sin }, 1, 0);
    d.state.v.x = dir.x * 45;
    d.state.v.z = dir.z * 45;
    for (let i = 0; i < 200; i++) d.step(0.002, { throttle: 0, roll: 0, pitch: 0, yaw: 0 }, false, thin);
    expect(toLocal(wallTurn, d.state.p.x, d.state.p.z).x).toBeLessThan(0);
  });

  it('lands on a turned roof', () => {
    const world = new CollisionWorld([turned]);
    const c = toWorld(t, 1.9, 2.9);
    expect(world.floorBelow({ x: c.x, y: 20, z: c.z }, 0.1)).toBeCloseTo(5.1, 1);
  });
});
