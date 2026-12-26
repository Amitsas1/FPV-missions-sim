import { describe, expect, it } from 'vitest';
import navRaw from '../../../public/missions/nav.json?raw';
import { cloneConfig } from '../../flight/config';
import type { Vec3 } from '../../flight/math';
import { Deliveries, type DeliveryRouteData } from '../../world/town/deliveries';
import ROUTES from '../../world/town/deliveries.json';
import { townWorld } from '../../world/town/townWorld';
import { PASS, PassRing } from '../passRing';
import { BOT_LEVELS, Bot, type BotSkill, customSkill } from './bot';
import { NavGraph, type NavData } from './navGraph';
import { PassBrain } from './passBrain';

const nav = new NavGraph(JSON.parse(navRaw) as NavData);

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

/** The ring over the fountain at GO, as the game puts it. */
const START = { c: { x: 0, y: 5, z: 0 }, n: { x: 0, y: 0, z: -1 } };

/** A game on the square: the "player" hovers out of the way, `count` bots play for `seconds` (with the delivery drones flying, if asked). */
function play(skill: BotSkill, count: number, seconds: number, seed = 7, deliveries = false) {
  const { world } = townWorld();
  const del = deliveries ? new Deliveries(ROUTES as DeliveryRouteData[]) : null;
  world.movers = del ? del.movers : [];
  const cfg = cloneConfig();
  const rand = seeded(seed);
  const bots = Array.from({ length: count }, () => new Bot(cfg, skill, nav, world, rand));
  const game = new PassRing(['you', ...bots.map((_, k) => `bot ${k + 1}`)], START);
  const me = { x: 12, y: 6, z: 12 };
  game.place(0, me, 0);
  bots.forEach((b, k) => {
    const at = { x: -6 + k * 3, y: 0.11, z: 14 };
    b.place(at, 0);
    b.hold = true;
    game.place(k + 1, at, 0);
  });
  const brain = new PassBrain(game, bots, nav, rand);
  game.arm();
  const dt = 1 / cfg.physicsHz;
  const frame = 1 / 60;
  let acc = 0;
  let crashes = 0;
  let takes = 0;
  let floating = 0;
  const wasDown = bots.map(() => false);
  const pos: Vec3[] = [me, ...bots.map((b) => b.drone.state.p)];
  const vel: Vec3[] = [{ x: 0, y: 0, z: 0 }, ...bots.map((b) => b.drone.state.v)];
  for (let t = 0; t < PASS.countdown + seconds; t += dt) {
    acc += dt;
    if (acc >= frame) {
      acc -= frame;
      for (const b of bots) {
        b.hold = !game.playing;
        b.think(frame);
      }
      if (game.playing) brain.think(frame, pos, vel);
    }
    del?.step(dt);
    for (const b of bots) b.physicsStep(dt);
    bots.forEach((b, k) => {
      if (b.drone.down && !wasDown[k]) crashes++;
      wasDown[k] = b.drone.down;
      game.setDown(k + 1, b.drone.down);
    });
    game.step(dt, pos);
    for (const e of game.takeEvents()) if (e.kind === 'take') takes++;
    if (game.playing && game.holder < 0) floating += dt;
  }
  world.movers = [];
  return { game, crashes, takes, floating };
}

describe('bots playing pass the ring', () => {
  it('pilots keep clear of the delivery drones flying through the village', () => {
    // one game is chaotic (a millimetre at the start changes everything after), so judge four together
    const games = [1, 2, 3, 4].map((seed) => play(BOT_LEVELS.pilot, 3, 120, seed, true));
    expect(games.reduce((n, g) => n + g.crashes, 0)).toBeLessThanOrEqual(4);
    expect(games.reduce((n, g) => n + g.takes, 0)).toBeGreaterThanOrEqual(24);
  }, 240_000);

  for (const level of ['rookie', 'pilot', 'ace'] as const) {
    it(`${level}s take the ring off each other in a 2-minute game`, () => {
      const { game, crashes, takes, floating } = play(BOT_LEVELS[level], 3, 120);
      // someone got it off the fountain quickly, and it kept changing hands
      expect(takes).toBeGreaterThanOrEqual(6);
      expect(floating).toBeLessThan(30);
      expect(crashes).toBeLessThanOrEqual(level === 'ace' ? 3 : 1);
      // the player only hovered
      expect(game.players[0].score).toBe(0);
      // everyone held it for a while, and the points add up to the time it was held
      const total = game.players.reduce((s, p) => s + p.score, 0);
      expect(total).toBeCloseTo(120 - floating, 0);
      expect(game.players.slice(1).filter((p) => p.score > 5).length).toBeGreaterThanOrEqual(2);
    }, 180_000);
  }

  it('Custom: the slowest, shyest bots still play; the fastest, sharpest don\'t crash much', () => {
    // (four games together: over 16 games the slowest took it 1.8 times a game, anything from 1 to 4)
    const slow = [1, 2, 3, 4].map((seed) => play(customSkill({ speed: 40, agility: 0, aggression: 0, reaction: 1 }), 3, 90, seed));
    expect(slow.reduce((n, g) => n + g.takes, 0)).toBeGreaterThanOrEqual(5);
    expect(slow.reduce((n, g) => n + g.crashes, 0)).toBeLessThanOrEqual(1);
    // the fastest are the most chaotic: judge eight games together (over 48 games: 4.5 takes, give or take 1.8, and 2 crashes a game)
    const fast = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => play(customSkill({ speed: 110, agility: 100, aggression: 100, reaction: 0.1 }), 3, 90, seed));
    expect(fast.reduce((n, g) => n + g.takes, 0)).toBeGreaterThanOrEqual(8 * 3);
    expect(fast.reduce((n, g) => n + g.crashes, 0)).toBeLessThanOrEqual(8 * 3);
  }, 400_000);
});

describe('Custom bot sliders', () => {
  it('map onto a bot\'s skill within the brief\'s ranges', () => {
    const lo = customSkill({ speed: 40, agility: 0, aggression: 0, reaction: 1 });
    const hi = customSkill({ speed: 110, agility: 100, aggression: 100, reaction: 0.1 });
    expect(lo.speed).toBeCloseTo(8);
    expect(hi.speed).toBeCloseTo(22);
    expect(lo.tilt).toBeLessThan(BOT_LEVELS.rookie.tilt);
    expect(hi.tilt).toBeGreaterThan(BOT_LEVELS.ace.tilt);
    expect(lo.aggression).toBe(0);
    expect(hi.aggression).toBe(1);
    expect(lo.reaction).toBe(1);
    expect(hi.reaction).toBe(0.1);
    // out of range is clamped
    const odd = customSkill({ speed: 500, agility: -20, aggression: 300, reaction: 9 });
    expect(odd.speed).toBeCloseTo(22);
    expect(odd.tilt).toBe(20);
    expect(odd.aggression).toBe(1);
    expect(odd.reaction).toBe(1);
  });
});
