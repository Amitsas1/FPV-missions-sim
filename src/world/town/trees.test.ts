import { describe, expect, it } from 'vitest';
import { type Toughness, cloneConfig } from '../../flight/config';
import { Drone } from '../../game/drone';
import { CollisionWorld, Foliage } from '../collision';
import { SQUARE_HALF, buildVillage, createVillage, footprintOf } from './layout';
import { TREE_KINDS, TREE_SHAPES, type Tree, canopyOf, plantTrees, trunkOf } from './trees';

const { layout, land, trees } = createVillage();

describe('trees', () => {
  it('plants thousands of trees of every kind, the same every time', () => {
    expect(trees.length).toBeGreaterThan(2500);
    for (const kind of TREE_KINDS) expect(trees.filter((t) => t.kind === kind).length, kind).toBeGreaterThan(20);
    // mostly olive groves on the terraces, as in the photos
    expect(trees.filter((t) => t.kind === 'olive').length).toBeGreaterThan(trees.length * 0.4);
    const again = plantTrees(layout, land);
    expect(again.length).toBe(trees.length);
    expect(again[123]).toEqual(trees[123]);
  });

  it('stands every tree on the ground', () => {
    for (const t of trees) expect(Math.abs(t.y - land.surface(t.x, t.z))).toBeLessThan(1e-9);
  });

  it('keeps canopies clear of the buildings and the roads', () => {
    const prints = layout.buildings.map((b) => footprintOf(b));
    for (const t of trees) {
      const reach = TREE_SHAPES[t.kind].rx * t.scale;
      expect(land.roadGap(t.x, t.z), `${t.kind} at ${t.x}, ${t.z}`).toBeGreaterThan(reach);
      for (const f of prints) {
        const dx = t.x - f.x;
        const dz = t.z - f.z;
        if (Math.abs(dx) > 40 || Math.abs(dz) > 40) continue;
        const lx = dx * f.cos - dz * f.sin;
        const lz = dx * f.sin + dz * f.cos;
        const gap = Math.hypot(Math.max(0, Math.abs(lx) - f.hw), Math.max(0, Math.abs(lz) - f.hd));
        expect(gap, `${t.kind} at ${t.x}, ${t.z}`).toBeGreaterThan(reach);
      }
    }
  });

  it('leaves the square open (but for three cypresses) and the start clear', () => {
    const onSquare = trees.filter((t) => Math.abs(t.x) < SQUARE_HALF && Math.abs(t.z) < SQUARE_HALF);
    expect(onSquare.length).toBeLessThanOrEqual(3);
    for (const t of onSquare) expect(t.kind).toBe('cypress');
    const s = layout.spawn;
    for (const t of trees) expect(Math.hypot(t.x - s.x, t.z - s.z) - TREE_SHAPES[t.kind].rx * t.scale).toBeGreaterThan(4);
  });

  it('makes the trunk solid, into the leaves, and the bush soft all through', () => {
    const olive = trees.find((t) => t.kind === 'olive') as Tree;
    const trunk = trunkOf(olive);
    expect(trunk).not.toBeNull();
    const c = canopyOf(olive);
    expect(trunk!.max.y).toBeGreaterThan(c.y - c.ry);
    expect(trunk!.min.y).toBeLessThan(olive.y);
    expect(trunkOf({ ...olive, kind: 'bush' })).toBeNull();
  });
});

describe('flying through leaves', () => {
  const cfg = cloneConfig();
  cfg.gravity = 0.001; // just the leaves, (almost) no falling
  const idle = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  // one olive tree at the origin, standing on flat ground
  const tree: Tree = { kind: 'olive', x: 0, y: 0, z: 0, scale: 1, yaw: 0, shade: 1 };
  const world = new CollisionWorld([trunkOf(tree)!]);
  world.foliage = new Foliage([canopyOf(tree)]);
  const c = canopyOf(tree);

  /** Fly level, east, at `speed` from just west of the canopy, at canopy height but beside the trunk. */
  const flyIn = (speed: number, toughness: Toughness = 'normal', seconds = 1.5): Drone => {
    const d = new Drone(cfg);
    d.toughness = toughness;
    d.mode = 'acro';
    const at = { x: -c.rx - 0.4, y: c.y + 0.6, z: 0.9 };
    d.reset(at, 0);
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    d.state.p.y = at.y;
    d.state.v.x = speed;
    for (let i = 0; i < seconds / 0.002 && !d.crashed; i++) d.step(0.002, idle, true, world);
    return d;
  };

  it('has leaves thickest in the middle of the canopy and none outside it', () => {
    expect(world.foliageAt({ x: 0, y: c.y, z: 0 })).toBeCloseTo(1, 9);
    expect(world.foliageAt({ x: c.rx * 0.5, y: c.y, z: 0 })).toBeCloseTo(0.75, 9);
    expect(world.foliageAt({ x: c.rx + 0.1, y: c.y, z: 0 })).toBe(0);
    expect(world.foliageAt({ x: 0, y: c.y + c.ry + 0.1, z: 0 })).toBe(0);
  });

  it('slows the quad hard and shakes it, without a crash, at a gentle speed', () => {
    const d = flyIn(5);
    expect(d.crashed).toBe(false);
    const v = Math.hypot(d.state.v.x, d.state.v.y, d.state.v.z);
    expect(v).toBeLessThan(1.5); // from 5 m/s
    expect(d.state.p.x).toBeLessThan(c.rx); // stuck in the leaves, not out the other side
    expect(Math.hypot(d.state.w.x, d.state.w.y, d.state.w.z)).toBeGreaterThan(0.5); // knocked about
  });

  it('is a crash when it enters the leaves too fast (twice the wall speed), except on Easy', () => {
    expect(flyIn(8).crashed).toBe(false); // 29 km/h: through the leaves
    expect(flyIn(11).crashed).toBe(true); // 40 km/h
    expect(flyIn(8, 'hard').crashed).toBe(true); // Hard: above 25 km/h
    expect(flyIn(30, 'easy').crashed).toBe(false);
  });

  it('stops at the trunk like at a wall', () => {
    const d = new Drone(cfg);
    d.toughness = 'easy';
    d.reset({ x: -3, y: 0.8, z: 0 }, 0);
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    d.state.p.y = 0.8;
    d.state.v.x = 3;
    for (let i = 0; i < 1000; i++) d.step(0.002, idle, true, world);
    expect(d.state.p.x).toBeLessThan(-0.2);
  });

  it('never continues from a crash inside a tree', () => {
    const d = flyIn(11);
    expect(d.crashed).toBe(true);
    d.continueHere(world, { x: -20, y: 0, z: 0 }, 0);
    expect(world.foliageAt(d.state.p)).toBe(0);
  });

  it('does not slow a quad that flies past', () => {
    const past = (w: CollisionWorld): number => {
      const d = new Drone(cfg);
      d.reset({ x: -10, y: c.y, z: c.rx + 1 }, 0);
      d.step(0.002, idle, false, w);
      d.step(0.002, idle, true, w);
      d.state.p.y = c.y;
      d.state.v.x = 5;
      for (let i = 0; i < 1000; i++) d.step(0.002, idle, true, w);
      return d.state.v.x;
    };
    // the same as with no tree at all (only the air slows it)
    expect(past(world)).toBeCloseTo(past(new CollisionWorld([trunkOf(tree)!])), 9);
  });
});

describe('village and trees together', () => {
  it('builds the village and its trees quickly enough for start-up', () => {
    const t0 = performance.now();
    const v = buildVillage();
    plantTrees(v.layout, v.land);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
