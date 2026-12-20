import type * as THREE from 'three/webgpu';
import { copyQuat, copyVec, quatFromYaw } from './flight/math';
import type { Drone } from './game/drone';
import { PARCELS, ParcelHunt, type ParcelEvent, type ParcelLevel, betterParcels } from './game/parcels';
import { formatTime, type HuntRecord, loadHuntRecord, saveHuntRecord } from './game/raceRecords';
import { edgeArrow, onScreen } from './render/screenPoint';
import type { HudMarker, MissionHud } from './ui/osd';
import type { Sounds } from './ui/sound';
import { DELIVERY_SIZE, type Deliveries } from './world/town/deliveries';

/** The parcel games. */
export const PARCEL_GAMES = [
  { id: 'easy', name: `Easy · Most parcels in ${PARCELS.timeLimit / 60} min` },
  { id: 'hard', name: 'Hard · All of them, fastest time' },
] as const;

type V = { x: number; y: number; z: number };
type Flash = { text: string; cls: '' | 'good' | 'warn' | 'bad'; until: number };

/** The parcels' marker colour. */
const PARCEL_MARK = '#ffb347';
/** Records are kept with the balloon hunt's, under their own names. */
const recordKey = (level: string): string => `parcels-${level}`;

/**
 * The parcel game: the delivery drones keep flying their loops; touch one
 * (or its parcel) to grab the parcel. Holds the quad at the start until GO,
 * shows markers over the drones that still have a parcel, and keeps the best
 * score.
 */
export class ParcelMode {
  game: ParcelHunt | null = null;
  private best: HuntRecord | null = null;
  private time = 0;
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
  ) {}

  /** The game being flown ('easy' / 'hard'), or null. */
  get level(): ParcelLevel | null {
    return this.game?.level ?? null;
  }

  /** Best score, for the menu. */
  bestText(level: string): string {
    const r = loadHuntRecord(recordKey(level));
    return r ? this.bestLine(level as ParcelLevel, r) : '';
  }

  private bestLine(level: ParcelLevel, r: HuntRecord): string {
    const n = this.deliveries.drones.length;
    if (level === 'hard') return r.popped === n ? `Best ${formatTime(r.time)}` : '';
    return `Best ${r.popped}/${n}${r.popped ? ` · ${formatTime(r.time)}` : ''}`;
  }

  start(level: ParcelLevel): void {
    this.leave();
    this.best = loadHuntRecord(recordKey(level));
    this.begin(level);
  }

  /** A new round at the same level. */
  restart(): void {
    if (this.game) this.begin(this.game.level);
  }

  private begin(level: ParcelLevel): void {
    this.game = new ParcelHunt(level, this.deliveries.drones.length);
    this.deliveries.startRound();
    this.results = '';
    this.big.until = this.note.until = 0;
    this.drone.reset(this.spawn, this.spawn.yaw);
    this.drone.battery.plugIn();
    this.onPlaced();
  }

  /** Back to free flight: the drones get their parcels back and fly on. */
  leave(): void {
    if (this.game && this.deliveries.playing) this.deliveries.endRound();
    this.game = null;
  }

  /** Every physics step, after the drone and the delivery drones have moved. */
  physicsStep(dt: number): void {
    const game = this.game;
    if (!game) return;
    if (game.phase === 'waiting' && this.drone.armed) game.arm();
    else if (game.phase === 'countdown' && !this.drone.armed) game.disarm();
    if (game.phase === 'countdown' || game.phase === 'waiting') this.hold();
    game.step(dt);
    if (game.phase !== 'playing' || this.drone.down) return;
    const p = this.drone.state.p;
    this.deliveries.drones.forEach((d, i) => {
      if (!d.parcel || !this.deliveries.touching(i, p, this.radius, PARCELS.reach)) return;
      if (game.grab(i)) this.deliveries.grab(i);
    });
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

  /** Every frame: markers over the drones with parcels, and what the OSD shows (null when not playing). */
  frame(dt: number, camera: THREE.PerspectiveCamera, opts: { againHint: string }): MissionHud | null {
    const game = this.game;
    if (!game) return null;
    this.time += dt;
    for (const e of game.takeEvents()) this.onEvent(e, game);
    const p = this.drone.state.p;
    const markers: HudMarker[] = [];
    let arrow: number | null = null;
    if (game.phase !== 'finished') {
      // a marker over every drone still carrying a parcel, and an arrow to the nearest when none is on screen
      let nearest: V | null = null;
      let nd = Infinity;
      for (const d of this.deliveries.drones) {
        if (!d.parcel) continue;
        const dist = Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z);
        if (dist < nd) {
          nd = dist;
          nearest = d;
        }
        const s = onScreen({ x: d.x, y: d.y + DELIVERY_SIZE.top + 0.5, z: d.z }, camera);
        if (s) markers.push({ x: s.x, y: s.y, colour: PARCEL_MARK, text: `${Math.round(dist)}m` });
      }
      if (markers.length === 0 && nearest) arrow = edgeArrow(nearest, camera);
    }

    let big = this.time < this.big.until ? this.big : null;
    if (game.phase === 'waiting') big = { text: 'ARM TO START', cls: '', until: 0 };
    else if (game.phase === 'countdown') big = { text: String(Math.ceil(game.countdown)), cls: 'warn', until: 0 };
    let note = this.time < this.note.until ? this.note : null;
    const easy = game.level === 'easy';
    if (!note && easy && game.phase === 'playing' && game.timeLeft < 30) note = { text: `${Math.ceil(game.timeLeft)} S LEFT`, cls: 'bad', until: 0 };
    const started = game.phase === 'playing' || game.phase === 'finished';
    const clock = easy ? (started ? game.timeLeft : PARCELS.timeLimit) : started ? game.clock : 0;
    return {
      line: `PARCELS ${game.got}/${game.count}`,
      clock: formatTime(clock),
      best: this.best ? this.bestLine(game.level, this.best).toUpperCase() : '',
      big: big?.text ?? '',
      bigClass: big?.cls ?? '',
      split: note?.text ?? '',
      splitClass: note?.cls === 'good' || note?.cls === 'bad' ? note.cls : '',
      arrow,
      results: this.results ? `${this.results}\n${opts.againHint}` : '',
      markers,
    };
  }

  private onEvent(e: ParcelEvent, game: ParcelHunt): void {
    switch (e.kind) {
      case 'go':
        this.big = { text: 'GO!', cls: 'good', until: this.time + 1 };
        break;
      case 'grab':
        this.sounds.tag(true);
        this.note = { text: `GOT IT!  ${e.got}/${game.count}`, cls: 'good', until: this.time + 1.5 };
        break;
      case 'finish': {
        const score = game.score;
        const newBest = betterParcels(score, this.best && { parcels: this.best.popped, time: this.best.time });
        if (newBest) {
          this.best = { popped: score.parcels, time: score.time };
          saveHuntRecord(recordKey(game.level), this.best);
        }
        const head = e.all ? `ALL ${game.count} PARCELS` : 'TIME UP';
        const result = e.all ? `TIME ${formatTime(score.time)}` : `${score.parcels}/${game.count} PARCELS${score.parcels ? ` · LAST AT ${formatTime(score.time)}` : ''}`;
        this.results = `${head}${newBest ? '  NEW BEST' : ''}\n${result}`;
        this.big = { text: e.all ? 'ALL DELIVERED!' : 'TIME UP', cls: e.all ? 'good' : 'bad', until: this.time + 2.5 };
        // the drones get new parcels and fly on
        this.deliveries.endRound();
        break;
      }
      default:
        break;
    }
  }
}
