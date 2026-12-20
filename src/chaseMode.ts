import type * as THREE from 'three/webgpu';
import { copyQuat, copyVec, quatFromYaw } from './flight/math';
import { CHASE, ChaseGame, type ChaseEvent, type ChaseLevel, betterChase } from './game/chase';
import type { Drone } from './game/drone';
import { formatTime, type HuntRecord, loadHuntRecord, saveHuntRecord } from './game/raceRecords';
import { edgeArrow, onScreen } from './render/screenPoint';
import type { HudMarker, MissionHud } from './ui/osd';
import type { Sounds } from './ui/sound';
import { DELIVERY_SIZE, type Deliveries, SEARCH } from './world/town/deliveries';

/** The chase games. */
export const CHASE_GAMES = [
  { id: 'easy', name: 'Easy · Markers show where they are' },
  { id: 'hard', name: 'Hard · No markers: find them yourself' },
] as const;

type V = { x: number; y: number; z: number };
type Flash = { text: string; cls: '' | 'good' | 'warn' | 'bad'; until: number };

/** The markers' colour. */
const MARK = '#ffb347';
/** A delivered drone stays on its doorstep this long before it is gone, s. */
const GONE_AFTER = 1;
/** Records are kept with the balloon hunt's, under their own names. */
const recordKey = (level: string): string => `chase-${level}`;

/**
 * Catch the delivery: the streets are cleared, then five delivery drones
 * come in one by one (10 s apart), each looking for an address you don't
 * know. Touch one (or its parcel) to catch it before it lands there.
 * Holds the quad at the start until GO; Easy shows markers; keeps the best.
 */
export class ChaseMode {
  game: ChaseGame | null = null;
  private best: HuntRecord | null = null;
  private time = 0;
  /** Physics time since the round began, and when each delivered drone goes. */
  private clock = 0;
  private goneAt: number[] = [];
  /** Which way into the village each drone takes (index into the entries). */
  private ways: number[] = [];
  private sent = 0;
  private big: Flash = { text: '', cls: '', until: 0 };
  private note: Flash = { text: '', cls: '', until: 0 };
  private results = '';

  constructor(
    private readonly deliveries: Deliveries,
    private readonly drone: Drone,
    private readonly sounds: Sounds,
    /** The quad's collision radius, m. */
    private readonly radius: number,
    /** Where the quad waits for GO. */
    private readonly spawn: V & { yaw: number },
    /** Called after the quad has been put on the start (reset the sticks and physics). */
    private readonly onPlaced: () => void,
    private readonly random: () => number = Math.random,
  ) {}

  /** The game being flown ('easy' / 'hard'), or null. */
  get level(): ChaseLevel | null {
    return this.game?.level ?? null;
  }

  /** Best score, for the menu. */
  bestText(level: string): string {
    const r = loadHuntRecord(recordKey(level));
    return r ? this.bestLine(r) : '';
  }

  private bestLine(r: HuntRecord): string {
    return `Best ${r.popped}/${CHASE.drones}${r.popped === CHASE.drones ? ` · ${formatTime(r.time)}` : ''}`;
  }

  start(level: ChaseLevel): void {
    this.leave();
    this.best = loadHuntRecord(recordKey(level));
    this.begin(level);
  }

  /** A new round at the same level. */
  restart(): void {
    if (this.game) this.begin(this.game.level);
  }

  private begin(level: ChaseLevel): void {
    this.game = new ChaseGame(level);
    this.deliveries.startChase();
    // each drone on a different loop, by one of that loop's ways in
    const loops = [...new Set(this.deliveries.entryLoops)];
    for (let i = loops.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [loops[i], loops[j]] = [loops[j], loops[i]];
    }
    this.ways = [];
    for (let k = 0; k < CHASE.drones; k++) {
      const loop = loops[k % loops.length];
      const ways = this.deliveries.entryLoops.map((l, i) => (l === loop ? i : -1)).filter((i) => i >= 0);
      this.ways.push(ways[Math.floor(this.random() * ways.length)]);
    }
    this.sent = 0;
    this.clock = 0;
    this.goneAt = [];
    this.results = '';
    this.big.until = this.note.until = 0;
    this.drone.reset(this.spawn, this.spawn.yaw);
    this.drone.battery.plugIn();
    this.onPlaced();
  }

  /** Back to free flight: the drones go back to their loops. */
  leave(): void {
    if (this.game && this.deliveries.chasing) this.deliveries.endRound();
    this.game = null;
  }

  /** Every physics step, after the drone and the delivery drones have moved. */
  physicsStep(dt: number): void {
    const game = this.game;
    if (!game) return;
    this.clock += dt;
    if (game.phase === 'waiting' && this.drone.armed) game.arm();
    else if (game.phase === 'countdown' && !this.drone.armed) game.disarm();
    if (game.phase === 'countdown' || game.phase === 'waiting') this.hold();
    game.step(dt);
    // send in the drones whose time has come, each searching 20–40 s
    while (this.sent < game.launched) {
      const k = this.sent++;
      this.deliveries.launch(k, this.ways[k], SEARCH.min + this.random() * (SEARCH.max - SEARCH.min));
    }
    // delivered ones go after a moment on the doorstep
    this.goneAt.forEach((t, k) => {
      if (t !== undefined && this.clock >= t && this.deliveries.drones[k].state !== 'gone') this.deliveries.remove(k);
    });
    if (game.phase !== 'playing') return;
    const p = this.drone.state.p;
    for (let k = 0; k < this.sent; k++) {
      if (game.status[k] !== 'flying') continue;
      const d = this.deliveries.drones[k];
      // landed at its address with the parcel: delivered
      if (d.state === 'landed' && d.parcel) {
        game.deliver(k);
        this.goneAt[k] = this.clock + GONE_AFTER;
        continue;
      }
      if (!this.drone.down && d.parcel && this.deliveries.touching(k, p, this.radius, CHASE.reach) && game.catch(k)) this.deliveries.grab(k);
    }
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

  /** Every frame: markers (Easy) and what the OSD shows (null when not playing). */
  frame(dt: number, camera: THREE.PerspectiveCamera, opts: { againHint: string }): MissionHud | null {
    const game = this.game;
    if (!game) return null;
    this.time += dt;
    for (const e of game.takeEvents()) this.onEvent(e, game);
    const p = this.drone.state.p;
    const markers: HudMarker[] = [];
    let arrow: number | null = null;
    if (game.level === 'easy' && game.phase === 'playing') {
      // a marker over every drone still searching, and an arrow to the nearest when none is on screen
      let nearest: V | null = null;
      let nd = Infinity;
      for (let k = 0; k < this.sent; k++) {
        if (game.status[k] !== 'flying') continue;
        const d = this.deliveries.drones[k];
        const dist = Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z);
        if (dist < nd) {
          nd = dist;
          nearest = d;
        }
        const s = onScreen({ x: d.x, y: d.y + DELIVERY_SIZE.top + 0.5, z: d.z }, camera);
        if (s) markers.push({ x: s.x, y: s.y, colour: MARK, text: `${Math.round(dist)}m` });
      }
      if (markers.length === 0 && nearest) arrow = edgeArrow(nearest, camera);
    }

    let big = this.time < this.big.until ? this.big : null;
    if (game.phase === 'waiting') big = { text: 'ARM TO START', cls: '', until: 0 };
    else if (game.phase === 'countdown') big = { text: String(Math.ceil(game.countdown)), cls: 'warn', until: 0 };
    let note = this.time < this.note.until ? this.note : null;
    const next = game.nextIn;
    if (!note && game.phase === 'playing' && next !== null && next > 0) note = { text: `NEXT DRONE IN ${Math.ceil(next)}`, cls: '', until: 0 };
    const started = game.phase === 'playing' || game.phase === 'finished';
    const away = game.delivered ? ` · GOT AWAY ${game.delivered}` : '';
    return {
      line: `CAUGHT ${game.caught}/${game.count}${away}`,
      clock: formatTime(started ? game.clock : 0),
      best: this.best ? this.bestLine(this.best).toUpperCase() : '',
      big: big?.text ?? '',
      bigClass: big?.cls ?? '',
      split: note?.text ?? '',
      splitClass: note?.cls === 'good' || note?.cls === 'bad' ? note.cls : '',
      arrow,
      results: this.results ? `${this.results}\n${opts.againHint}` : '',
      markers,
    };
  }

  private onEvent(e: ChaseEvent, game: ChaseGame): void {
    switch (e.kind) {
      case 'go':
        this.big = { text: 'GO!', cls: 'good', until: this.time + 1 };
        break;
      case 'launch':
        if (e.index > 0) this.note = { text: `DRONE ${e.index + 1} OF ${game.count} IS COMING`, cls: '', until: this.time + 2 };
        break;
      case 'caught':
        this.sounds.tag(true);
        this.note = { text: `CAUGHT!  ${e.caught}/${game.count}`, cls: 'good', until: this.time + 1.5 };
        break;
      case 'delivered':
        this.sounds.tag(false);
        this.note = { text: 'DELIVERED: ONE GOT AWAY', cls: 'bad', until: this.time + 2 };
        break;
      case 'finish': {
        const score = game.score;
        const newBest = betterChase(score, this.best && { caught: this.best.popped, time: this.best.time });
        if (newBest) {
          this.best = { popped: score.caught, time: score.time };
          saveHuntRecord(recordKey(game.level), this.best);
        }
        const all = score.caught === game.count;
        const head = all ? `ALL ${game.count} CAUGHT` : `${score.caught} OF ${game.count} CAUGHT`;
        const result = all ? `TIME ${formatTime(score.time)}` : `${game.delivered} DELIVERED`;
        this.results = `${head}${newBest ? '  NEW BEST' : ''}\n${result}`;
        this.big = { text: all ? 'ALL CAUGHT!' : `${score.caught}/${game.count} CAUGHT`, cls: all ? 'good' : score.caught ? 'warn' : 'bad', until: this.time + 2.5 };
        break;
      }
      default:
        break;
    }
  }
}
