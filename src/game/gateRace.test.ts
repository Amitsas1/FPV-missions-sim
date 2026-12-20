import { describe, expect, it } from 'vitest';
import { box, CollisionWorld, type Contact, sphereVsBox } from '../world/collision';
import { COUNTDOWN, GateRace, type RaceEvent } from './gateRace';
import { Ghost, GHOST_HZ, GhostRecorder } from './ghost';
import { emptyRecord, formatDelta, formatTime, loadRecord, saveRecord } from './raceRecords';
import { Gate, type GateDef, parseTrack, type TrackDef } from './track';

const gate = (x: number, z: number, dir: number, extra: Partial<GateDef> = {}): GateDef => ({ x, y: 2, z, dir, w: 3, h: 2, style: 'frame', ...extra });

/** A square lap on flat ground: start gate heading north at (0, 0), then round to the right. */
const TRACK: TrackDef = {
  id: 'test',
  name: 'Test',
  about: '',
  laps: 2,
  start: { x: 0, y: 0.2, z: 5, dir: 0 },
  gates: [gate(0, 0, 0), gate(15, -35, 90), gate(35, -15, 180), gate(15, 5, 270)],
};

type P = { x: number; y: number; z: number };

/** Fly in a straight line from a to b in small steps, 10 m/s. */
function fly(race: GateRace, a: P, b: P, events: RaceEvent[] = []): RaceEvent[] {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.max(1, Math.ceil(d / 0.5));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    race.step(0.05, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    events.push(...race.takeEvents());
  }
  return events;
}

const at = (x: number, z: number, y = 2): P => ({ x, y, z });
/** One lap's path from just behind the start gate back to it: north, east, south, west. */
const LAP: P[] = [at(0, 5), at(0, -35), at(35, -35), at(35, 5), at(0, 5)];

function go(race: GateRace): void {
  race.teleported(at(0, 5, 0.2));
  race.arm();
  for (let t = 0; t <= COUNTDOWN + 0.05; t += 0.05) race.step(0.05, at(0, 5, 0.2));
  race.takeEvents();
}

function lap(race: GateRace, path = LAP): RaceEvent[] {
  const ev: RaceEvent[] = [];
  for (let i = 0; i + 1 < path.length; i++) fly(race, path[i], path[i + 1], ev);
  return ev;
}

describe('gates', () => {
  it('count only through the opening, the right way', () => {
    const g = new Gate(gate(0, 0, 0)); // fly north (-z) through it
    expect(g.cross(at(0, 1), at(0, -1))).toBe('through');
    expect(g.cross(at(0, -1), at(0, 1))).toBeNull(); // backwards
    expect(g.cross(at(1.4, 1), at(1.4, -1))).toBe('through');
    expect(g.cross(at(1.6, 1), at(1.6, -1))).toBe('missed'); // just past the post
    expect(g.cross(at(0, 1, 3.2), at(0, -1, 3.2))).toBe('missed'); // over the top
    expect(g.cross(at(30, 1), at(30, -1))).toBeNull(); // nowhere near
    // a fast quad: one big step straight through still counts
    expect(g.cross(at(0, 6), at(0, -6))).toBe('through');
  });

  it('face the way the track says (degrees from north, clockwise)', () => {
    const east = new Gate(gate(0, 0, 90));
    expect(east.cross(at(-1, 0), at(1, 0))).toBe('through');
    expect(east.cross(at(1, 0), at(-1, 0))).toBeNull();
    const south = new Gate(gate(0, 0, 180));
    expect(south.cross(at(0, -1), at(0, 1))).toBe('through');
  });

  it('hoops and arches have round openings', () => {
    const hoop = new Gate(gate(0, 0, 0, { style: 'hoop', w: 2 }));
    expect(hoop.cross(at(0.9, 1, 2), at(0.9, -1, 2))).toBe('through');
    expect(hoop.cross(at(0.75, 1, 2.75), at(0.75, -1, 2.75))).toBe('missed'); // the corner of the square around it
    const arch = new Gate(gate(0, 0, 0, { style: 'arch', w: 2, h: 3 }));
    expect(arch.cross(at(0.9, 1, 1), at(0.9, -1, 1))).toBe('through'); // low down, near the post
    expect(arch.cross(at(0.9, 1, 3.3), at(0.9, -1, 3.3))).toBe('missed'); // high up, near the side: the round top
    expect(arch.cross(at(0, 1, 3.4), at(0, -1, 3.4))).toBe('through'); // high up in the middle
  });

  it('are solid wood round the opening, with the opening itself clear', () => {
    const c: Contact = { nx: 0, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0, depth: 0 };
    const r = 0.11;
    for (const style of ['frame', 'arch', 'hoop', 'banner'] as const) {
      for (const dir of [0, 37, 90, 200]) {
        const g = new Gate(gate(5, -3, dir, { style, w: 2.4, h: 2.6, y: 3 }));
        const solids = g.solids(() => 0);
        const hits = (p: [number, number, number]) => solids.some((b) => sphereVsBox({ x: p[0], y: p[1], z: p[2] }, r, b, c));
        // the middle of the opening, and well inside it, are clear
        expect(hits(g.point(0, 0)), `${style} ${dir} middle`).toBe(false);
        expect(hits(g.point(0.7, -0.6)), `${style} ${dir} inside`).toBe(false);
        // the sides are wood
        const side = g.w / 2 + 0.06;
        expect(hits(g.point(side, style === 'hoop' ? 0 : -0.5)), `${style} ${dir} side`).toBe(true);
        expect(hits(g.point(-side, style === 'hoop' ? 0 : -0.5)), `${style} ${dir} other side`).toBe(true);
        // and it stands on the floor (hoops on one post in the middle)
        expect(hits(g.point(style === 'hoop' ? 0 : side, -3 + 0.2)), `${style} ${dir} post`).toBe(true);
      }
    }
  });

  it('track files are checked when loaded', () => {
    expect(parseTrack(JSON.parse(JSON.stringify(TRACK))).gates.length).toBe(4);
    expect(() => parseTrack({ id: 'x', gates: [] })).toThrow();
    expect(() => parseTrack({ ...TRACK, gates: [{ ...TRACK.gates[0], style: 'tunnel' }, TRACK.gates[1]] })).toThrow();
    expect(parseTrack({ ...TRACK, laps: undefined }).laps).toBe(3);
  });
});

describe('gate race', () => {
  it('waits for the pilot to arm, then counts down to GO', () => {
    const race = new GateRace(TRACK);
    race.step(5, at(0, 5));
    expect(race.phase).toBe('waiting');
    race.arm();
    expect(race.phase).toBe('countdown');
    race.step(1, at(0, 5));
    race.disarm(); // disarming during the countdown waits again
    expect(race.phase).toBe('waiting');
    race.arm();
    race.step(COUNTDOWN - 0.1, at(0, 5));
    expect(race.phase).toBe('countdown');
    race.step(0.2, at(0, 5));
    expect(race.phase).toBe('racing');
    expect(race.takeEvents()).toEqual([{ kind: 'go' }]);
  });

  it('times laps and gates, and finishes after the last lap', () => {
    const race = new GateRace(TRACK);
    go(race);
    const ev = lap(race);
    const gateNos = (list: RaceEvent[]) => list.filter((e) => e.kind === 'gate').map((e) => (e as { gate: number }).gate);
    expect(gateNos(ev)).toEqual([0, 1, 2, 3]);
    expect(race.lap).toBe(1);
    const ev2 = lap(race);
    // through the finish line (lap 1 done), then round lap 2
    expect(gateNos(ev2)).toEqual([0, 1, 2, 3]);
    expect(ev2.filter((e) => e.kind === 'lap')).toHaveLength(1);
    // 155 m at 10 m/s: round the square (150 m) and on to the line
    expect(race.lapTimes[0]).toBeCloseTo(15.5, 0);
    expect(race.lap).toBe(2);
    const ev3 = fly(race, at(0, 5), at(0, -5));
    expect(ev3.some((e) => e.kind === 'finish')).toBe(true);
    expect(race.phase).toBe('finished');
    expect(race.lapTimes).toHaveLength(2);
    expect(race.total).toBeCloseTo(race.lapTimes[0] + race.lapTimes[1], 6);
    // the second lap (no standing start) was quicker, and is the new best
    expect(race.lapTimes[1]).toBeLessThan(race.lapTimes[0]);
    expect(race.bestLap).toBe(race.lapTimes[1]);
  });

  it('a missed gate must be flown again; later gates do not count until then', () => {
    const race = new GateRace(TRACK);
    go(race);
    fly(race, at(0, 5), at(0, -35)); // through the start gate
    expect(race.next).toBe(1);
    // skip gate 1: fly round the outside of it
    const ev = fly(race, at(0, -35), at(0, -45));
    ev.push(...fly(race, at(0, -45), at(35, -45)));
    // through gate 2 (heading south) without gate 1
    ev.push(...fly(race, at(35, -45), at(35, -10)));
    expect(ev.some((e) => e.kind === 'missed' && e.gate === 1)).toBe(true);
    expect(race.next).toBe(1);
    expect(race.missed).toBe(1);
    expect(race.splits[2]).toBeUndefined();
    // go back for it: through gate 1 heading east
    fly(race, at(35, -10), at(5, -10));
    fly(race, at(5, -10), at(5, -35));
    const back = fly(race, at(5, -35), at(25, -35));
    expect(back.some((e) => e.kind === 'gate' && e.gate === 1)).toBe(true);
    expect(race.missed).toBeNull();
    expect(race.next).toBe(2);
  });

  it('flying past the side of the next gate says missed', () => {
    const race = new GateRace(TRACK);
    go(race);
    const ev = fly(race, at(3, 5), at(3, -5)); // beside the start gate's post
    expect(ev).toEqual([{ kind: 'missed', gate: 0 }]);
    expect(race.next).toBe(0);
  });

  it('a jump (continue after a crash) never counts as going through', () => {
    const race = new GateRace(TRACK);
    go(race);
    race.teleported(at(0, -5));
    race.step(0.05, at(0, -5));
    expect(race.takeEvents()).toEqual([]);
    expect(race.next).toBe(0);
  });

  it('splits are compared with the best lap', () => {
    const race = new GateRace(TRACK, 20, [20, 5, 10, 15]);
    go(race);
    const ev = lap(race);
    ev.push(...fly(race, at(0, 5), at(0, -5)));
    const g1 = ev.find((e) => e.kind === 'gate' && e.gate === 1) as { split: number; delta: number };
    expect(g1.delta).toBeCloseTo(g1.split - 5, 6);
    const l = ev.find((e) => e.kind === 'lap') as { best: boolean };
    expect(l.best).toBe(true); // 14 s beats 20 s
    expect(race.bestSplits?.[1]).toBeCloseTo(g1.split, 6);
  });
});

describe('ghost', () => {
  it('records 50 times a second and plays back between samples', () => {
    const rec = new GhostRecorder();
    rec.restart();
    const pose = { p: { x: 0, y: 1, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
    for (let i = 0; i <= 500; i++) {
      const t = i / 500; // one second at 500 Hz physics
      pose.p.x = t * 10;
      rec.add(t, pose);
    }
    const g = rec.ghost();
    expect(g.samples.length / 7).toBe(GHOST_HZ + 1);
    expect(g.duration).toBeCloseTo(1, 6);
    const out = { p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 0 } };
    g.at(0.505, out);
    expect(out.p.x).toBeCloseTo(5.05, 3);
    expect(out.q.w).toBeCloseTo(1, 6);
    g.at(9, out); // past the end: held at the last pose
    expect(out.p.x).toBeCloseTo(10, 3);
  });

  it('saves compactly and loads back within a centimetre', () => {
    const rec = new GhostRecorder();
    const pose = { p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
    const n = 60 * 500; // a minute
    for (let i = 0; i <= n; i++) {
      const t = i / 500;
      pose.p.x = 120 * Math.cos(t / 3) + 7.123;
      pose.p.y = 5 + Math.sin(t);
      pose.p.z = -300 + 15 * t;
      const a = t * 0.7;
      pose.q = { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
      rec.add(t, pose);
    }
    const g = rec.ghost();
    const text = g.encode();
    expect(text.length).toBeLessThan(60_000);
    const back = Ghost.decode(text) as Ghost;
    expect(back.samples.length).toBe(g.samples.length);
    let worst = 0;
    for (let i = 0; i < g.samples.length; i++) worst = Math.max(worst, Math.abs(back.samples[i] - g.samples[i]));
    expect(worst).toBeLessThan(0.006);
    expect(Ghost.decode('not a ghost!')).toBeNull();
  });
});

describe('best times', () => {
  it('are kept per track, and bad saved data is ignored', () => {
    const data = new Map<string, string>();
    const s = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(loadRecord('easy', s)).toEqual(emptyRecord());
    saveRecord('easy', { bestLap: 31.5, splits: [31.5, 3], ghost: 'abc', bestRace: 99 }, s);
    expect(loadRecord('easy', s).bestLap).toBe(31.5);
    expect(loadRecord('hard', s).bestLap).toBeNull();
    data.set('fpvmissions.race.v1.easy', '{"bestLap":"fast"}');
    expect(loadRecord('easy', s).bestLap).toBeNull();
    data.set('fpvmissions.race.v1.easy', 'garbage');
    expect(loadRecord('easy', s)).toEqual(emptyRecord());
  });

  it('show as race times', () => {
    expect(formatTime(9.876)).toBe('9.88');
    expect(formatTime(75.5)).toBe('1:15.50');
    expect(formatDelta(0.421)).toBe('+0.42');
    expect(formatDelta(-1.07)).toBe('-1.07');
    expect(formatDelta(-0.0001)).toBe('+0.00');
  });
});

describe('gate solids in a world', () => {
  it('stand on what is below them', () => {
    const world = new CollisionWorld([box(-5, 0, -5, 5, 4, 5)]); // a 4 m high block
    const g = new Gate({ x: 0, y: 6, z: 0, dir: 0, w: 2, h: 2, style: 'frame' });
    const solids = g.solids((across) => {
      const [x, , z] = g.point(across, 0);
      return world.floorBelow({ x, y: g.y, z }, 0.01) - 0.01;
    });
    const lowest = Math.min(...solids.map((b) => b.min.y));
    expect(lowest).toBeCloseTo(4, 1);
  });
});
