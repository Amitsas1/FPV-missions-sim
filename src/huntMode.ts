import type * as THREE from 'three/webgpu';
import { copyQuat, copyVec, quatFromYaw } from './flight/math';
import { BalloonHunt, betterScore, HUNT, type HuntEvent, type HuntLevel, parseSpots, pickSpots, type SpotDef } from './game/balloons';
import type { Drone } from './game/drone';
import { hintWay } from './game/hintWay';
import { formatTime, type HuntRecord, loadHuntRecord, saveHuntRecord } from './game/raceRecords';
import { BALLOON_COLOURS, BalloonView } from './render/balloonView';
import { followLine } from './render/dottedLine';
import { edgeArrow, onScreen } from './render/screenPoint';
import type { HudMarker, MissionHud } from './ui/osd';
import type { Sounds } from './ui/sound';
import type { CollisionWorld, Contact } from './world/collision';

/** The balloon hunts. */
export const HUNTS = [
  { id: 'easy', name: 'Easy · Big balloons, outdoors' },
  { id: 'hard', name: `Hard · Small, indoors too, ${HUNT.timeLimit / 60} min` },
] as const;

type V = { x: number; y: number; z: number };
type Flash = { text: string; cls: '' | 'good' | 'warn' | 'bad'; until: number };

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/**
 * A balloon hunt in the village: picks 10 balloons, holds the quad at the
 * start until GO, pops balloons it flies into, shows the hint's line and
 * (on Easy) markers over the balloons, and keeps the best score.
 */
export class HuntMode {
  hunt: BalloonHunt | null = null;
  private spots: SpotDef[] | null = null;
  private view: BalloonView | null = null;
  private best: HuntRecord | null = null;
  private time = 0;
  private big: Flash = { text: '', cls: '', until: 0 };
  private note: Flash = { text: '', cls: '', until: 0 };
  private results = '';
  private loading = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly drone: Drone,
    private readonly sounds: Sounds,
    /** Where the quad waits for GO. */
    private readonly spawn: V & { yaw: number },
    /** Called after the quad has been put on the start (reset the sticks and physics). */
    private readonly onPlaced: () => void,
    private readonly world: CollisionWorld,
    /** Is a place inside a building? */
    private readonly indoors: (p: V) => boolean,
  ) {}

  private readonly touched: Contact[] = [];

  /** Could the quad fly straight from `a` to `b`? */
  private readonly clear = (a: V, b: V): boolean => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.15);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const q = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      if (this.world.sphereContacts(q, 0.08, this.touched, false)) return false;
    }
    return true;
  };

  /** The hunt being flown ('easy' / 'hard'), or null. */
  get level(): HuntLevel | null {
    return this.hunt?.level ?? null;
  }

  /** Best score, for the menu. */
  bestText(level: string): string {
    const r = loadHuntRecord(level);
    if (!r) return '';
    if (level === 'hard') return `Best ${r.popped}/${HUNT.count} · ${formatTime(r.time)} left`;
    return r.popped === HUNT.count ? `Best ${formatTime(r.time)}` : `Best ${r.popped}/${HUNT.count}`;
  }

  async start(level: HuntLevel): Promise<void> {
    const ticket = ++this.loading;
    if (!this.spots) {
      const res = await fetch('missions/balloons.json');
      if (!res.ok) throw new Error('no balloon spots');
      this.spots = parseSpots(await res.json());
    }
    if (ticket !== this.loading) return;
    this.leave();
    this.best = loadHuntRecord(level);
    this.begin(level);
  }

  /** A new hunt at the same level, with a new set of balloons. */
  restart(): void {
    if (this.hunt) this.begin(this.hunt.level);
  }

  private begin(level: HuntLevel): void {
    if (!this.spots) return;
    if (this.view) {
      this.scene.remove(this.view.group);
      this.view.dispose();
    }
    this.hunt = new BalloonHunt(level, pickSpots(this.spots, level));
    this.view = new BalloonView(this.hunt.balloons);
    this.scene.add(this.view.group);
    this.results = '';
    this.big.until = this.note.until = 0;
    this.drone.reset(this.spawn, this.spawn.yaw);
    this.drone.battery.plugIn();
    this.hunt.teleported(this.drone.state.p);
    this.onPlaced();
  }

  /** Back to free flight. */
  leave(): void {
    if (this.view) {
      this.scene.remove(this.view.group);
      this.view.dispose();
    }
    this.view = null;
    this.hunt = null;
  }

  /** The quad was put somewhere without flying there (continue after a crash). */
  teleported(): void {
    this.hunt?.teleported(this.drone.state.p);
  }

  /** The pilot asked for a hint. */
  askHint(): void {
    this.hunt?.askHint(this.drone.state.p);
  }

  /** Is the hunt on (so the HINT button is worth showing)? */
  get hunting(): boolean {
    return this.hunt?.phase === 'hunting';
  }

  /** Every physics step, after the drone has moved. */
  physicsStep(dt: number): void {
    const hunt = this.hunt;
    if (!hunt) return;
    if (hunt.phase === 'waiting' && this.drone.armed) hunt.arm();
    else if (hunt.phase === 'countdown' && !this.drone.armed) hunt.disarm();
    if (hunt.phase === 'countdown' || hunt.phase === 'waiting') this.hold();
    hunt.step(dt, this.drone.state.p);
  }

  /** Waiting at the start: the quad stays put. */
  private hold(): void {
    const s = this.drone.state;
    const st = this.spawn;
    s.p.x = st.x;
    s.p.z = st.z;
    s.p.y = Math.min(s.p.y, st.y + 0.05);
    s.v.x = s.v.y = s.v.z = 0;
    s.w.x = s.w.y = s.w.z = 0;
    quatFromYaw(s.q, st.yaw);
    copyVec(this.drone.prevP, s.p);
    copyQuat(this.drone.prevQ, s.q);
  }

  /** Every frame: the balloons, the hint's line, markers, and what the OSD shows (null when not hunting). */
  frame(dt: number, camera: THREE.PerspectiveCamera, opts: { againHint: string }): MissionHud | null {
    const hunt = this.hunt;
    const view = this.view;
    if (!hunt || !view) return null;
    this.time += dt;
    for (const e of hunt.takeEvents()) this.onEvent(e, hunt, view);
    view.update(dt);
    const p = this.drone.state.p;

    // the hint: the dotted line to the balloon (in through the door for one inside)
    const target = hunt.hinting && hunt.hint !== null ? hunt.balloons[hunt.hint] : null;
    if (target) {
      const b: V = { x: target.x, y: target.y, z: target.z };
      const via = target.spot.via?.map(([x, y, z]) => ({ x, y, z })) ?? [];
      const way = [...via, b];
      const { line, seen } = hintWay(p, way, this.clear);
      // (in another room of the house: the nearest part of the way in is as good a hint as any)
      view.line.set(via.length ? (seen || !this.indoors(p) ? line : followLine(p, way)) : [p, b], camera.position);
    } else {
      view.line.set(null, camera.position);
    }

    // Easy: a marker over every balloon on the screen, and an arrow to the nearest when none is
    const markers: HudMarker[] = [];
    let arrow: number | null = null;
    const active = hunt.phase !== 'finished';
    if (hunt.level === 'easy' && active) {
      hunt.balloons.forEach((b, i) => {
        if (b.popped) return;
        const s = onScreen({ x: b.x, y: b.y + b.radius * 1.3 + 0.2, z: b.z }, camera);
        if (!s) return;
        const d = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z);
        markers.push({ x: s.x, y: s.y, colour: hex(BALLOON_COLOURS[i % BALLOON_COLOURS.length]), text: `${Math.round(d)}m` });
      });
      const n = hunt.nearest(p);
      if (markers.length === 0 && n !== null) arrow = edgeArrow(hunt.balloons[n], camera);
    }
    if (target) arrow = edgeArrow(target, camera);

    let big = this.time < this.big.until ? this.big : null;
    if (hunt.phase === 'waiting') big = { text: 'ARM TO START', cls: '', until: 0 };
    else if (hunt.phase === 'countdown') big = { text: String(Math.ceil(hunt.countdown)), cls: 'warn', until: 0 };
    let note = this.time < this.note.until ? this.note : null;
    const hard = hunt.level === 'hard';
    if (!note && hard && hunt.phase === 'hunting' && hunt.timeLeft < 30) note = { text: `${Math.ceil(hunt.timeLeft)} S LEFT`, cls: 'bad', until: 0 };
    const started = hunt.phase === 'hunting' || hunt.phase === 'finished';
    const clock = hard ? (started ? hunt.timeLeft : HUNT.timeLimit) : started ? hunt.time : 0;
    const best = this.best;
    return {
      line: `BALLOONS ${hunt.popped}/${hunt.count}`,
      clock: formatTime(clock),
      best: best ? (hard ? `BEST ${best.popped}/${HUNT.count} · ${formatTime(best.time)} LEFT` : best.popped === HUNT.count ? `BEST ${formatTime(best.time)}` : `BEST ${best.popped}/${HUNT.count}`) : '',
      big: big?.text ?? '',
      bigClass: big?.cls ?? '',
      split: note?.text ?? '',
      splitClass: note?.cls === 'good' || note?.cls === 'bad' ? note.cls : '',
      arrow,
      results: this.results ? `${this.results}\n${opts.againHint}` : '',
      markers,
    };
  }

  private onEvent(e: HuntEvent, hunt: BalloonHunt, view: BalloonView): void {
    switch (e.kind) {
      case 'go':
        this.big = { text: 'GO!', cls: 'good', until: this.time + 1 };
        break;
      case 'pop': {
        const b = hunt.balloons[e.index];
        view.pop(e.index);
        this.sounds.pop(b.radius / HUNT.radius.easy);
        this.note = { text: `POP!  ${e.popped}/${hunt.count}`, cls: 'good', until: this.time + 1.5 };
        break;
      }
      case 'hint':
        this.note = { text: `HINT  +${HUNT.hintCost} S`, cls: 'bad', until: this.time + 1.5 };
        break;
      case 'finish': {
        const score = hunt.score;
        const newBest = betterScore(hunt.level, score, this.best);
        if (newBest) {
          this.best = { popped: score.popped, time: score.time };
          saveHuntRecord(hunt.level, this.best);
        }
        const hard = hunt.level === 'hard';
        const head = e.all ? `ALL ${hunt.count} POPPED` : 'TIME UP';
        const result = hard ? `${score.popped}/${hunt.count} POPPED · ${formatTime(score.time)} LEFT` : `TIME ${formatTime(score.time)}`;
        const hints = hunt.penalty > 0 ? `\nHINTS +${hunt.penalty} S` : '';
        this.results = `${head}${newBest ? '  NEW BEST' : ''}\n${result}${hints}`;
        this.big = { text: e.all ? 'ALL POPPED!' : 'TIME UP', cls: e.all ? 'good' : 'bad', until: this.time + 2.5 };
        break;
      }
      default:
        break;
    }
  }
}
