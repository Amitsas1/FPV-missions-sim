import { describe, expect, it } from 'vitest';
import { makeGates, parseTrack, type TrackDef } from '../../game/track';
import { checkTrack, gateSolids, trackLegs } from './trackCheck';
import { townWorld } from './townWorld';
import { villageRoute } from './traffic';

const FILES = import.meta.glob('/public/missions/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = (id: string): TrackDef => parseTrack(JSON.parse(FILES[`/public/missions/${id}.json`]));

/** The three gate race tracks: easy out on the square and roofs, harder in the streets, hardest through the buildings. */
const TRACKS = [
  { id: 'easy', gates: [8, 12], biggest: 6 },
  { id: 'medium', gates: [18, 23], biggest: 8 },
  { id: 'hard', gates: [23, 27], biggest: 2 },
];

describe('gate race tracks', () => {
  const { world } = townWorld();

  for (const t of TRACKS) {
    it(`${t.id}: every gate is clear, the line between them is flyable, and the traffic gets by`, () => {
      const track = load(t.id);
      expect(track.id).toBe(t.id);
      expect(track.laps).toBe(3);
      expect(track.gates.length).toBeGreaterThanOrEqual(t.gates[0]);
      expect(track.gates.length).toBeLessThanOrEqual(t.gates[1]);
      expect(checkTrack(track, world, villageRoute())).toEqual([]);
    }, 30_000);
  }

  it('easy has big gates, hard has small ones', () => {
    const size = (id: string) => load(id).gates.map((g) => Math.min(g.w, g.style === 'hoop' ? g.w : g.h));
    expect(Math.min(...size('easy'))).toBeGreaterThanOrEqual(3);
    expect(Math.max(...size('hard'))).toBeLessThanOrEqual(2);
    for (const t of TRACKS) expect(Math.max(...load(t.id).gates.map((g) => g.w))).toBeLessThanOrEqual(t.biggest);
  });

  it('the hard track goes through the café, the garage, the bell tower and the assembly hall', () => {
    const { layout } = townWorld();
    const legs = trackLegs(load('hard'));
    const inside = (name: string) => {
      const b = layout.buildings.find((x) => (name === 'tower' ? x.kind === 'tower' : x.name === name));
      if (!b?.place) throw new Error(name);
      const p = b.place;
      return legs.some((l) =>
        l.points.some((q) => {
          const dx = q.x - p.x;
          const dz = q.z - p.z;
          const lx = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
          const lz = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
          return lx > b.x0 + 0.5 && lx < b.x1 - 0.5 && lz > b.z0 + 0.5 && lz < b.z1 - 0.5;
        }),
      );
    };
    for (const name of ['Café', 'Parking garage', 'tower', 'Assembly hall']) expect(inside(name), name).toBe(true);
  });

  it('the start is on the ground, facing the first gate', () => {
    for (const t of TRACKS) {
      const track = load(t.id);
      const s = track.start;
      const floor = world.floorBelow({ x: s.x, y: s.y + 1, z: s.z }, 0.11);
      expect(Math.abs(floor - 0.11 - s.y), t.id).toBeLessThan(0.3);
      const g = makeGates(track)[0];
      const r = (s.dir * Math.PI) / 180;
      const toGate = Math.atan2(g.x - s.x, -(g.z - s.z));
      expect(Math.abs(Math.atan2(Math.sin(toGate - r), Math.cos(toGate - r))), t.id).toBeLessThan(0.5);
    }
  });

  it('gates stand on what is under them', () => {
    const track = load('easy');
    const gates = makeGates(track);
    const solids = gateSolids(world, gates);
    // the start gate on the square stands on the paving
    const foot = Math.min(...solids[0].map((b) => b.min.y));
    expect(foot).toBeCloseTo(world.groundAt(gates[0].x, gates[0].z), 0);
  });
});
