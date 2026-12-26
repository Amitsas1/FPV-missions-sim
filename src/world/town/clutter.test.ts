import { describe, expect, it } from 'vitest';
import { type Toughness, cloneConfig } from '../../flight/config';
import { Drone } from '../../game/drone';
import { CollisionWorld, type Contact, Foliage } from '../collision';
import { buildBuilding, townParts } from './buildingGen';
import { carSize } from './cars';
import { CLUTTER_COLOURS, STALL_COLOURS, WIRE_CLEAR, WIRE_RADIUS, createClutter, placeClutter } from './clutter';
import { Frame } from './frame';
import { SQUARE_HALF, createVillage, footprintOf } from './layout';
import { placeBox } from './place';

const { layout, land, trees } = createVillage();
const clutter = createClutter();
const solids = clutter.pieces.flatMap(({ built, place }) => built.parts.filter((p) => p.solid).map((p) => placeBox(p.b, place)));
const count = (what: string): number => clutter.spots.filter((s) => s.what === what).length;

describe('village clutter', () => {
  it('is the same every time', () => {
    const again = placeClutter(layout, land, trees);
    expect(again.spots).toEqual(clutter.spots);
    expect(again.wires.length).toBe(clutter.wires.length);
  });

  it('has parked cars, power lines, bins, junk, rubble, a café terrace and benches', () => {
    expect(count('car')).toBeGreaterThan(30);
    expect(count('coveredCar')).toBeGreaterThan(0);
    expect(count('pole')).toBeGreaterThan(60);
    expect(clutter.wires.length).toBeGreaterThan(200);
    expect(count('dumpster') + count('bins')).toBeGreaterThan(10);
    expect(count('junk')).toBeGreaterThan(40);
    expect(count('rubble')).toBeGreaterThan(30);
    expect(count('terrace')).toBeGreaterThan(3);
    expect(count('bench')).toBeGreaterThan(2);
  });

  it('has a market up Market street: stalls on its edges, under striped awnings', () => {
    const street = layout.roads.find((r) => r.name === 'Market street')!;
    expect(count('stall')).toBeGreaterThan(10);
    for (const s of clutter.spots.filter((x) => x.what === 'stall')) {
      // beside the street, never in its middle
      const d = Math.min(...street.points.map((p) => Math.hypot(p.x - s.x, p.z - s.z)));
      expect(d, `stall at ${s.x}, ${s.z}`).toBeGreaterThan(street.halfWidth - 0.6);
      expect(d, `stall at ${s.x}, ${s.z}`).toBeLessThan(street.halfWidth + street.shoulder);
    }
    const awnings = clutter.pieces.flatMap((p) => p.built.polys).filter((q) => STALL_COLOURS.stripes.some(([a, b]) => q.colour === a || q.colour === b));
    expect(awnings.length).toBeGreaterThan(10 * 24);
  });

  it('hangs strings of (switched off) bulbs over the café terrace and the square, high enough to fly under', () => {
    expect(count('lightPost')).toBeGreaterThanOrEqual(7);
    const bulbs = clutter.pieces.flatMap((p) => p.built.polys).filter((q) => q.colour === CLUTTER_COLOURS.bulb);
    expect(bulbs.length).toBeGreaterThan(150 * 12);
    // drawn only: nothing solid hangs there
    expect(clutter.pieces.flatMap((p) => p.built.parts).some((q) => q.colour === CLUTTER_COLOURS.bulb)).toBe(false);
    for (const b of bulbs) {
      expect(b.detail).toBe(true);
      for (const [x, y, z] of b.points) {
        expect(y - land.surface(x, z), 'bulb height').toBeGreaterThan(3);
        // on the square or by the café, nowhere near the start
        expect(Math.abs(x) < SQUARE_HALF + 5 && Math.abs(z) < SQUARE_HALF + 5).toBe(true);
      }
    }
  });

  it('puts washing lines and satellite dishes on the flat roofs', () => {
    let lines = 0;
    let dishes = 0;
    for (const b of layout.buildings) {
      const built = buildBuilding(b);
      lines += built.wires.filter((w) => !w.hidden).length;
      dishes += built.polys.filter((p) => p.colour === 0xdedcd5).length;
    }
    expect(lines).toBeGreaterThan(15);
    expect(dishes).toBeGreaterThan(30);
  });

  it('parks the cars at the edge of a road, not on the square', () => {
    for (const s of clutter.spots.filter((x) => x.what === 'car' || x.what === 'coveredCar')) {
      expect(land.roadGap(s.x, s.z), `car at ${s.x}, ${s.z}`).toBeLessThan(0);
      expect(Math.abs(s.x) < SQUARE_HALF && Math.abs(s.z) < SQUARE_HALF).toBe(false);
    }
    // and stands each car on the road (not floating, not sunk)
    for (const { place, built } of clutter.pieces) {
      if (!place || !built.cars?.length) continue;
      expect(Math.abs(place.y - land.surface(place.x, place.z))).toBeLessThan(0.25);
    }
  });

  it('keeps everything solid out of the buildings and the tree trunks', () => {
    const prints = layout.buildings.map((b) => footprintOf(b));
    for (const b of solids) {
      // the box's four corners at the bottom, in the world
      for (const [x, z] of [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.max.x, b.max.z], [b.min.x, b.max.z]]) {
        const w = b.turn ? { x: b.turn.x + x * b.turn.cos + z * b.turn.sin, z: b.turn.z - x * b.turn.sin + z * b.turn.cos } : { x, z };
        for (const f of prints) {
          const dx = w.x - f.x;
          const dz = w.z - f.z;
          if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
          const lx = dx * f.cos - dz * f.sin;
          const lz = dx * f.sin + dz * f.cos;
          expect(Math.abs(lx) < f.hw - 0.01 && Math.abs(lz) < f.hd - 0.01, `clutter at ${w.x}, ${w.z} inside a building`).toBe(false);
        }
      }
    }
  });

  it('hangs every wire clear of the ground: a lorry fits under it over a road', () => {
    for (const w of clutter.wires) {
      expect(w.radius).toBe(WIRE_RADIUS);
      for (let i = 0; i + 1 < w.points.length; i++) {
        for (const t of [0, 0.5, 1]) {
          const p = w.points[i].map((v, k) => v + (w.points[i + 1][k] - v) * t);
          const above = p[1] - land.surface(p[0], p[2]);
          expect(above, `wire at ${p[0]}, ${p[2]}`).toBeGreaterThan((land.roadGap(p[0], p[2]) < 0 ? WIRE_CLEAR.road : WIRE_CLEAR.ground) - 0.05);
        }
      }
    }
  });

  describe('with the clutter in the town', () => {
    const world = new CollisionWorld([...townParts(layout).filter((p) => p.solid).map((p) => p.b), ...solids], 0, 8, land);
    const out: Contact[] = [];
    const clear = (a: [number, number, number], b: [number, number, number], r = 0.3): boolean => {
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.1);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const p = { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t };
        if (world.sphereContacts(p, r, out) > 0) return false;
      }
      return true;
    };

    it('still starts the drone on open ground, with room to take off', () => {
      const s = layout.spawn;
      expect(world.sphereContacts({ x: s.x, y: 1, z: s.z }, 1, out)).toBe(0);
      expect(clear([s.x, 1.5, s.z], [s.x, 1.5, s.z - 8])).toBe(true);
    });

    it('still lets you fly up to every enterable building and through its doors', () => {
      for (const b of layout.buildings.filter((x) => x.kind === 'shell')) {
        const f = new Frame(b);
        // from 6 m out in front of the door, straight through and out the back
        const ok = Array.from({ length: Math.floor(f.W / 0.2) }, (_, i) => i * 0.2).some((a) => clear(f.point(a, -6, 1.3), f.point(a, f.D + 1.5, 1.3), 0.25));
        expect(ok, `${b.name || b.id}: no straight path through the doors`).toBe(true);
      }
    });
  });
});

describe('flying into a wire', () => {
  const cfg = cloneConfig();
  cfg.gravity = 0.001; // just the wire, (almost) no falling
  const idle = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  // a wire running north-south, 6 m up
  const wire = { x: 0, y: 6, z: -20, rx: WIRE_RADIUS, ry: WIRE_RADIUS, to: { x: 0, y: 6, z: 20 } };
  const world = new CollisionWorld([]);
  world.foliage = new Foliage([wire]);

  /** Fly east at `speed`, `miss` metres above the wire's height, for a second. */
  const flyAt = (speed: number, toughness: Toughness = 'normal', miss = 0): Drone => {
    const d = new Drone(cfg);
    d.toughness = toughness;
    d.mode = 'acro';
    const at = { x: -3, y: 6 + miss, z: 0 };
    d.reset(at, 0);
    d.step(0.002, idle, false, world);
    d.step(0.002, idle, true, world);
    d.state.p.y = at.y;
    d.state.v.x = speed;
    for (let i = 0; i < 500 && !d.crashed; i++) d.step(0.002, idle, true, world);
    return d;
  };

  it('is soft right round the wire, along its whole length, and nowhere else', () => {
    expect(world.foliageAt({ x: 0, y: 6, z: 7 })).toBeCloseTo(1, 9);
    expect(world.foliageAt({ x: WIRE_RADIUS / 2, y: 6, z: -12 })).toBeCloseTo(0.75, 9);
    expect(world.foliageAt({ x: 0, y: 6 + WIRE_RADIUS + 0.01, z: 0 })).toBe(0);
    expect(world.foliageAt({ x: 0, y: 6, z: 20.3 })).toBe(0); // past its end
  });

  it('slows and shakes the quad, without a crash, at a gentle speed', () => {
    const d = flyAt(5);
    expect(d.crashed).toBe(false);
    expect(d.state.v.x).toBeLessThan(4.2);
    expect(d.state.p.x).toBeGreaterThan(WIRE_RADIUS); // out the other side: a wire is thin
    expect(Math.hypot(d.state.w.x, d.state.w.y, d.state.w.z)).toBeGreaterThan(0.1);
  });

  it('is a crash only when hit fast (like leaves), and never on Easy', () => {
    expect(flyAt(8).crashed).toBe(false);
    expect(flyAt(11).crashed).toBe(true);
    expect(flyAt(30, 'easy').crashed).toBe(false);
  });

  it('does nothing to a quad flying just over it', () => {
    const d = flyAt(5, 'normal', 0.5);
    expect(d.state.v.x).toBeCloseTo(flyAt(5, 'normal', 3).state.v.x, 9);
  });
});

describe('cars', () => {
  it('are village-car sized', () => {
    for (const k of ['hatchback', 'sedan', 'pickup', 'van'] as const) {
      const [L, W, H] = carSize(k);
      expect(L).toBeGreaterThan(3.6);
      expect(L).toBeLessThan(5);
      expect(W).toBeGreaterThan(1.6);
      expect(W).toBeLessThan(1.9);
      expect(H).toBeGreaterThan(1.4);
      expect(H).toBeLessThan(2.0);
    }
  });

  it('are solid, from the ground to the roof', () => {
    const car = clutter.pieces.find((p) => p.place && p.built.cars?.length)!;
    const world = new CollisionWorld(car.built.parts.filter((p) => p.solid).map((p) => placeBox(p.b, car.place)));
    const out: Contact[] = [];
    expect(world.sphereContacts({ x: car.place!.x, y: car.place!.y + 0.1, z: car.place!.z }, 0.1, out)).toBeGreaterThan(0);
    expect(world.sphereContacts({ x: car.place!.x, y: car.place!.y + 1.3, z: car.place!.z }, 0.1, out)).toBeGreaterThan(0);
    expect(world.sphereContacts({ x: car.place!.x, y: car.place!.y + 2.3, z: car.place!.z }, 0.1, out)).toBe(0);
  });
});
