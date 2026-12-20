import * as THREE from 'three/webgpu';
import { copyQuat, copyVec, quatFromYaw } from './flight/math';
import type { Drone } from './game/drone';
import { GateRace, type RaceEvent } from './game/gateRace';
import { Ghost, GhostRecorder, type Pose } from './game/ghost';
import { emptyRecord, formatDelta, formatTime, loadRecord, saveRecord, type TrackRecord } from './game/raceRecords';
import { dirYaw, type Gate, makeGates, parseTrack, type TrackDef } from './game/track';
import { RaceView } from './render/raceView';
import type { RaceHud } from './ui/osd';
import type { CollisionWorld } from './world/collision';
import { gateFloor, trackLegs } from './world/town/trackCheck';

/** The gate race tracks, easiest first (their gates are in public/missions/<id>.json). */
export const TRACKS = [
  { id: 'easy', name: 'Easy · Square and roofs' },
  { id: 'medium', name: 'Medium · Streets and traffic' },
  { id: 'hard', name: 'Hard · Through the buildings' },
] as const;

type V = { x: number; y: number; z: number };
type Flash = { text: string; cls: '' | 'good' | 'warn' | 'bad'; until: number };

/**
 * A gate race in the town: loads a track, puts up its gates (solid, drawn),
 * holds the quad on the start until GO, runs the race rules, records the
 * best-lap ghost and keeps the best times. main.ts calls it every physics
 * step and every frame.
 */
export class RaceMode {
  race: GateRace | null = null;
  private track: TrackDef | null = null;
  private gates: Gate[] = [];
  private legs: { to: number; points: V[] }[] = [];
  private view: RaceView | null = null;
  private record: TrackRecord = emptyRecord();
  private ghost: Ghost | null = null;
  private readonly recorder = new GhostRecorder();
  private readonly pose: Pose = { p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
  private time = 0;
  private big: Flash = { text: '', cls: '', until: 0 };
  private split: Flash = { text: '', cls: '', until: 0 };
  private results = '';
  private laps = 0;
  private readonly v = new THREE.Vector3();
  private loading = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: CollisionWorld,
    private readonly drone: Drone,
    /** Called after the quad has been put on the start (reset the sticks and physics). */
    private readonly onPlaced: () => void,
  ) {}

  /** The track being raced, or null. */
  get trackId(): string | null {
    return this.track?.id ?? null;
  }

  /** Best times on a track, for the menu. */
  bestText(id: string): string {
    const r = loadRecord(id);
    if (r.bestLap === null) return '';
    return `Best lap ${formatTime(r.bestLap)}${r.bestRace !== null ? ` · race ${formatTime(r.bestRace)}` : ''}`;
  }

  /** Load a track and line up on its start. */
  async start(id: string): Promise<void> {
    const ticket = ++this.loading;
    const res = await fetch(`missions/${id}.json`);
    if (!res.ok) throw new Error(`no track ${id}`);
    const track = parseTrack(await res.json());
    if (ticket !== this.loading) return; // another track was picked meanwhile
    this.leave();
    this.track = track;
    this.gates = makeGates(track);
    this.legs = trackLegs(track, this.gates);
    const floors = this.gates.map((g) => gateFloor(this.world, g));
    // the gates are solid: hitting the wood is like hitting a wall
    this.world.props = this.gates.map((g, i) => ({ boxes: g.solids(floors[i]), x: g.x, z: g.z, reach: Math.max(g.w, g.h) / 2 + 0.5, vx: 0, vy: 0, vz: 0 }));
    this.view = new RaceView(this.gates, floors);
    this.scene.add(this.view.group);
    this.record = loadRecord(id);
    this.ghost = this.record.ghost ? Ghost.decode(this.record.ghost) : null;
    this.restart();
  }

  /** Back to the start line for a new race on the same track. */
  restart(): void {
    if (!this.track) return;
    this.race = new GateRace(this.track, this.record.bestLap, this.record.splits);
    this.laps = 0;
    this.results = '';
    this.big.until = this.split.until = 0;
    const s = this.track.start;
    this.drone.reset(s, dirYaw(s.dir));
    this.drone.battery.plugIn();
    this.race.teleported(this.drone.state.p);
    this.recorder.restart();
    this.view?.setNext(0, false);
    this.onPlaced();
  }

  /** Back to free flight. */
  leave(): void {
    if (this.view) {
      this.scene.remove(this.view.group);
      this.view.dispose();
    }
    this.view = null;
    this.world.props = [];
    this.race = null;
    this.track = null;
  }

  /** The quad was put somewhere without flying there (continue after a crash). */
  teleported(): void {
    this.race?.teleported(this.drone.state.p);
  }

  /** Every physics step, after the drone has moved. */
  physicsStep(dt: number): void {
    const race = this.race;
    const track = this.track;
    if (!race || !track) return;
    if (race.phase === 'waiting' && this.drone.armed) race.arm();
    else if (race.phase === 'countdown' && !this.drone.armed) race.disarm();
    if (race.phase === 'countdown' || race.phase === 'waiting') this.hold(track);
    race.step(dt, this.drone.state.p);
    if (race.phase === 'racing') {
      copyVec(this.pose.p, this.drone.state.p);
      copyQuat(this.pose.q, this.drone.state.q);
      this.recorder.add(race.lapClock, this.pose);
    }
    // a lap done: keep its ghost if it was the best, and start recording the next
    if (race.lapTimes.length > this.laps) {
      this.laps = race.lapTimes.length;
      const time = race.lapTimes[this.laps - 1];
      if (this.record.bestLap === null || time < this.record.bestLap) {
        this.ghost = this.recorder.ghost();
        this.record = { ...this.record, bestLap: time, splits: race.bestSplits?.slice() ?? null, ghost: this.ghost.encode() };
        saveRecord(track.id, this.record);
      }
      this.recorder.restart();
    }
  }

  /** Waiting on the start: the quad stays put (motors may spin up, like at a real start). */
  private hold(track: TrackDef): void {
    const s = this.drone.state;
    const st = track.start;
    s.p.x = st.x;
    s.p.z = st.z;
    s.p.y = Math.min(s.p.y, st.y + 0.05);
    s.v.x = s.v.y = s.v.z = 0;
    s.w.x = s.w.y = s.w.z = 0;
    quatFromYaw(s.q, dirYaw(st.dir));
    copyVec(this.drone.prevP, s.p);
    copyQuat(this.drone.prevQ, s.q);
  }

  /**
   * Every frame: the gates' highlight, the line to the next gate, the ghost,
   * and what the OSD shows (null in free flight).
   */
  frame(dt: number, camera: THREE.PerspectiveCamera, opts: { line: boolean; ghost: boolean; startHint: string }): RaceHud | null {
    const race = this.race;
    const view = this.view;
    if (!race || !view) return null;
    this.time += dt;
    for (const e of race.takeEvents()) this.onEvent(e, race);
    view.update(dt);
    const racing = race.phase !== 'finished';
    const next = this.gates[race.next];
    view.setNext(racing ? race.next : null, race.missed !== null);

    // the dotted line, along the track's line into the next gate
    if (opts.line && racing) {
      const leg = race.next === 0 && !race.hasStarted ? this.legs[0] : this.legs.find((l, i) => i > 0 && l.to === race.next);
      view.setLine(this.drone.state.p, next, leg ? leg.points.slice(0, -1) : [], camera.position);
    } else {
      view.setLine(null, null, [], camera.position);
    }

    // the ghost of the best lap, flying alongside
    if (opts.ghost && this.ghost && race.phase === 'racing' && race.lapClock <= this.ghost.duration + 0.3) {
      this.ghost.at(race.lapClock, this.pose);
      view.setGhost(this.pose);
    } else {
      view.setGhost(null);
    }

    // an arrow at the edge of the view when the next gate is off the screen
    let arrow: number | null = null;
    if (racing) {
      this.v.set(next.x, next.y, next.z).applyMatrix4(camera.matrixWorldInverse);
      const behind = this.v.z > 0;
      const ndc = this.v.clone().applyMatrix4(camera.projectionMatrix);
      if (behind || Math.abs(ndc.x) > 0.85 || Math.abs(ndc.y) > 0.85) arrow = Math.atan2(this.v.x, behind && Math.abs(this.v.x) < 0.01 ? -1 : this.v.y);
    }

    let big = this.time < this.big.until ? this.big : null;
    if (race.phase === 'waiting') big = { text: 'ARM TO START', cls: '', until: 0 };
    else if (race.phase === 'countdown') big = { text: String(Math.ceil(race.countdown)), cls: 'warn', until: 0 };
    else if (race.phase === 'racing' && race.missed !== null) big = { text: `MISSED GATE ${race.missed + 1}\nGO BACK`, cls: 'bad', until: 0 };
    const split = this.time < this.split.until ? this.split : null;
    const clock = race.phase === 'waiting' || race.phase === 'countdown' ? 0 : race.phase === 'finished' ? race.total : race.clock;
    return {
      lap: race.lap,
      laps: race.laps,
      gate: race.next + 1,
      gates: this.gates.length,
      clock: formatTime(clock),
      best: race.bestLap !== null ? formatTime(race.bestLap) : '',
      big: big?.text ?? '',
      bigClass: big?.cls ?? '',
      split: split?.text ?? '',
      splitClass: split?.cls === 'good' || split?.cls === 'bad' ? split.cls : '',
      arrow,
      results: this.results ? `${this.results}\n${opts.startHint}` : '',
    };
  }

  private onEvent(e: RaceEvent, race: GateRace): void {
    switch (e.kind) {
      case 'go':
        this.big = { text: 'GO!', cls: 'good', until: this.time + 1 };
        break;
      case 'gate':
        if (e.delta !== null) this.split = { text: formatDelta(e.delta), cls: e.delta <= 0 ? 'good' : 'bad', until: this.time + 2 };
        else if (e.gate !== 0 || race.lap > 1) this.split = { text: formatTime(e.split), cls: '', until: this.time + 2 };
        break;
      case 'lap':
        if (e.lap < race.laps) this.big = { text: `LAP ${e.lap}  ${formatTime(e.time)}${e.best ? '\nBEST LAP' : ''}`, cls: e.best ? 'good' : '', until: this.time + 2.2 };
        break;
      case 'finish': {
        const track = this.track as TrackDef;
        const newBest = this.record.bestRace === null || e.total < this.record.bestRace;
        if (newBest) {
          this.record = { ...this.record, bestRace: e.total };
          saveRecord(track.id, this.record);
        }
        const laps = race.lapTimes.map((t, i) => `LAP ${i + 1}  ${formatTime(t)}${t === Math.min(...race.lapTimes) ? ' *' : ''}`).join('\n');
        this.results = `FINISHED  ${formatTime(e.total)}${newBest ? '  NEW BEST' : ''}\n${laps}\nBEST LAP ${formatTime(this.record.bestLap ?? e.total)}`;
        this.big = { text: 'FINISH', cls: 'good', until: this.time + 2.5 };
        break;
      }
      default:
        break;
    }
  }
}
