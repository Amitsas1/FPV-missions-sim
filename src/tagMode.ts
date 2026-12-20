import type * as THREE from 'three/webgpu';
import { type FlightConfig, type Toughness, cloneConfig } from './flight/config';
import { type Vec3, copyQuat, copyVec, quatFromYaw } from './flight/math';
import { headingOf } from './game/bots/autopilot';
import { BOT_LEVELS, Bot, type BotLevel } from './game/bots/bot';
import { NavGraph, type NavData } from './game/bots/navGraph';
import { TagBrain } from './game/bots/tagBrain';
import type { Drone } from './game/drone';
import { formatTime } from './game/raceRecords';
import { RingTag, TAG, type TagEvent } from './game/ringTag';
import { edgeArrow, onScreen } from './render/screenPoint';
import { TAG_COLOURS, TagView } from './render/tagView';
import type { CollisionWorld } from './world/collision';
import type { HudMarker, MissionHud } from './ui/osd';
import type { Sounds } from './ui/sound';

/** The ring tag games (PR 23 adds "pass the ring"). */
export const TAG_GAMES = [{ id: 'trail', name: 'Everyone trails a ring · 5 min' }] as const;

const BOT_NAMES = ['KESTREL', 'HORNET', 'SWIFT', 'FALCON', 'WASP', 'MERLIN', 'RAVEN'];
const LEVEL_NAMES: Record<BotLevel, string> = { rookie: 'ROOKIE', pilot: 'PILOT', ace: 'ACE' };

type V = { x: number; y: number; z: number };
type Flash = { text: string; cls: '' | 'good' | 'warn' | 'bad'; until: number };

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const ordinal = (n: number): string => `${n}${n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'}`;

/**
 * Ring tag in the village against bots: places everyone on the square, holds
 * them until GO, flies the bots, scores passes through rings, and shows the
 * rings, the bots' names, a scoreboard and small edge flashes.
 */
export class TagMode {
  game: RingTag | null = null;
  private bots: Bot[] = [];
  private brain: TagBrain | null = null;
  private view: TagView | null = null;
  private nav: NavGraph | null = null;
  private pos: Vec3[] = [];
  private vel: Vec3[] = [];
  private names: string[] = [];
  private level: BotLevel = 'pilot';
  private count = 3;
  private toughness: Toughness = 'normal';
  private time = 0;
  private big: Flash = { text: '', cls: '', until: 0 };
  private note: Flash = { text: '', cls: '', until: 0 };
  private flash: { kind: 'good' | 'bad'; id: number } | undefined;
  private flashes = 0;
  private results = '';
  private loading = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: CollisionWorld,
    private readonly drone: Drone,
    private readonly cfg: FlightConfig,
    private readonly sounds: Sounds,
    /** Where the player waits for GO; the bots line up beside it. */
    private readonly spawn: V & { yaw: number },
    /** Called after the quad has been put on the start (reset the sticks and physics). */
    private readonly onPlaced: () => void,
  ) {}

  get active(): boolean {
    return this.game !== null;
  }

  /** Is the game on (not waiting, not over)? */
  get playing(): boolean {
    return this.game?.playing ?? false;
  }

  async start(opts: { bots: number; level: BotLevel; crashes: Toughness }): Promise<void> {
    const ticket = ++this.loading;
    if (!this.nav) {
      const res = await fetch('missions/nav.json');
      if (!res.ok) throw new Error('no waypoint map');
      this.nav = new NavGraph((await res.json()) as NavData);
    }
    if (ticket !== this.loading) return;
    this.leave();
    this.count = Math.max(1, Math.min(7, Math.round(opts.bots)));
    this.level = opts.level;
    this.toughness = opts.crashes;
    this.begin();
  }

  /** A new round with the same bots. */
  restart(): void {
    if (this.game) this.begin();
  }

  /** The crash setting changed: the bots follow it too. */
  setToughness(t: Toughness): void {
    this.toughness = t;
    for (const b of this.bots) b.toughness = t;
  }

  private begin(): void {
    const nav = this.nav;
    if (!nav) return;
    this.dropView();
    const sp = this.spawn;
    this.names = ['YOU', ...BOT_NAMES.slice(0, this.count)];
    const game = new RingTag(this.names);
    this.bots = [];
    // the player on the start, the bots in a row beside it, alternating sides
    this.drone.reset(sp, sp.yaw);
    this.drone.battery.plugIn();
    game.place(0, this.drone.state.p, sp.yaw);
    // the bots get their own copy of the physics settings
    const cfg = cloneConfig(this.cfg);
    const rx = Math.cos(sp.yaw);
    const rz = -Math.sin(sp.yaw);
    for (let k = 0; k < this.count; k++) {
      const bot = new Bot(cfg, BOT_LEVELS[this.level], nav, this.world);
      bot.toughness = this.toughness;
      const side = k % 2 === 0 ? 1 : -1;
      const off = side * (Math.floor(k / 2) + 1) * 2.5;
      const at = { x: sp.x + rx * off, y: sp.y + 2, z: sp.z + rz * off };
      at.y = this.world.floorBelow(at, cfg.quad.radius);
      bot.place(at, sp.yaw);
      bot.hold = true;
      const i = k + 1;
      bot.onContinue = () => game.moved(i, bot.drone.state.p, headingOf(bot.drone.state));
      game.place(i, at, sp.yaw);
      this.bots.push(bot);
    }
    this.pos = [this.drone.state.p, ...this.bots.map((b) => b.drone.state.p)];
    this.vel = [this.drone.state.v, ...this.bots.map((b) => b.drone.state.v)];
    this.brain = new TagBrain(game, this.bots, nav);
    this.view = new TagView(this.count);
    this.scene.add(this.view.group);
    this.game = game;
    this.results = '';
    this.big.until = this.note.until = 0;
    this.flash = undefined;
    this.onPlaced();
  }

  private dropView(): void {
    if (this.view) {
      this.scene.remove(this.view.group);
      this.view.dispose();
    }
    this.view = null;
  }

  /** Back to free flight. */
  leave(): void {
    this.dropView();
    this.game = null;
    this.bots = [];
    this.brain = null;
  }

  /** The player was put somewhere without flying there (continue after a crash). */
  teleported(): void {
    this.game?.moved(0, this.drone.state.p, headingOf(this.drone.state));
  }

  /** Every physics step, after the player's quad has moved. */
  physicsStep(dt: number): void {
    const game = this.game;
    if (!game) return;
    if (game.phase === 'waiting' && this.drone.armed) game.arm();
    else if (game.phase === 'countdown' && !this.drone.armed) game.disarm();
    const before = game.phase === 'waiting' || game.phase === 'countdown';
    if (before) this.hold();
    game.setDown(0, this.drone.down);
    this.bots.forEach((b, k) => {
      b.hold = before;
      b.physicsStep(dt);
      game.setDown(k + 1, b.drone.down);
    });
    game.step(dt, this.pos);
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

  /** Every frame: the bots decide, everything is drawn, and what the OSD shows (null when not playing tag). */
  frame(dt: number, alpha: number, camera: THREE.PerspectiveCamera, opts: { againHint: string }): MissionHud | null {
    const game = this.game;
    const view = this.view;
    if (!game || !view) return null;
    this.time += dt;
    const step = Math.min(dt, 0.1);
    for (const e of game.takeEvents()) this.onEvent(e, game);
    for (const b of this.bots) b.think(step);
    if (game.playing) this.brain?.think(step, this.pos, this.vel);
    else if (game.phase === 'finished') this.bots.forEach((b) => b.chase(b.drone.state.p));
    view.update(
      this.bots.map((b) => b.drone),
      game.players,
      (i) => game.live(i) || game.phase !== 'playing',
      alpha,
      camera.position,
    );

    const p = this.drone.state.p;
    // the bots' names and distances over them; an arrow to the nearest ring when none is on the screen
    const markers: HudMarker[] = [];
    this.bots.forEach((b, k) => {
      const q = b.drone.state.p;
      const s = onScreen({ x: q.x, y: q.y + 0.35, z: q.z }, camera);
      if (!s) return;
      const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
      markers.push({ x: s.x, y: s.y, colour: hex(TAG_COLOURS[k + 1]), text: `${this.names[k + 1]} ${Math.round(d)}m` });
    });
    let arrow: number | null = null;
    if (markers.length === 0 && game.playing) {
      let best = -1;
      let bestD = Infinity;
      for (let i = 1; i < game.players.length; i++) {
        if (!game.live(i)) continue;
        const c = game.players[i].trail.ring.c;
        const d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z);
        if (d < bestD) [best, bestD] = [i, d];
      }
      if (best > 0) arrow = edgeArrow(game.players[best].trail.ring.c, camera);
    }

    let big = this.time < this.big.until ? this.big : null;
    if (game.phase === 'waiting') big = { text: 'ARM TO START', cls: '', until: 0 };
    else if (game.phase === 'countdown') big = { text: String(Math.ceil(game.countdown)), cls: 'warn', until: 0 };
    let note = this.time < this.note.until ? this.note : null;
    if (!note && game.playing && game.timeLeft < 30) note = { text: `${Math.ceil(game.timeLeft)} S LEFT`, cls: 'warn', until: 0 };
    if (!note && game.playing && !game.live(0) && !game.players[0].down) note = { text: 'YOUR RING IS DARK', cls: '', until: 0 };

    const order = game.standings();
    const me = game.players[0];
    const rank = order.indexOf(0) + 1;
    const started = game.phase === 'playing' || game.phase === 'finished';
    return {
      line: `SCORE ${me.score}   ${ordinal(rank)} OF ${order.length}`,
      clock: formatTime(started ? game.timeLeft : TAG.roundTime),
      best: `${this.count} ${LEVEL_NAMES[this.level]} BOT${this.count > 1 ? 'S' : ''}`,
      big: big?.text ?? '',
      bigClass: big?.cls ?? '',
      split: note?.text ?? '',
      splitClass: note?.cls === 'good' || note?.cls === 'bad' ? note.cls : '',
      arrow,
      results: this.results ? `${this.results}\n${opts.againHint}` : '',
      markers,
      board: order.map((i) => ({
        text: `${this.names[i]}  ${game.players[i].score}`,
        colour: hex(TAG_COLOURS[i % TAG_COLOURS.length]),
        me: i === 0,
      })),
      flash: this.flash,
    };
  }

  private onEvent(e: TagEvent, game: RingTag): void {
    switch (e.kind) {
      case 'go':
        this.big = { text: 'GO!', cls: 'good', until: this.time + 1 };
        break;
      case 'score':
        if (e.by === 0) {
          this.note = { text: `+1  ${this.names[e.of]}`, cls: 'good', until: this.time + 1.5 };
          this.flash = { kind: 'good', id: ++this.flashes };
          this.sounds.tag(true);
        } else if (e.of === 0) {
          this.note = { text: `-1  ${this.names[e.by]} GOT YOU`, cls: 'bad', until: this.time + 1.5 };
          this.flash = { kind: 'bad', id: ++this.flashes };
          this.sounds.tag(false);
        }
        break;
      case 'finish': {
        const order = game.standings();
        const top = game.players[order[0]].score;
        const shared = order.filter((i) => game.players[i].score === top).length > 1;
        const won = order[0] === 0 && !shared;
        const text = won ? 'YOU WIN!' : shared && game.players[0].score === top ? 'DRAW' : 'TIME UP';
        this.big = { text, cls: won ? 'good' : 'warn', until: this.time + 2.5 };
        this.results = order
          .slice(0, 8)
          .map((i, n) => {
            const pl = game.players[i];
            return `${ordinal(n + 1)}  ${this.names[i].padEnd(8)} ${String(pl.score).padStart(3)}   ${pl.tags} THROUGH · ${pl.tagged} TAGGED`;
          })
          .join('\n');
        break;
      }
      default:
        break;
    }
  }
}
