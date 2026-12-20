import { describe, expect, it } from 'vitest';
import navRaw from '../../../public/missions/nav.json?raw';
import { cloneConfig } from '../../flight/config';
import type { Vec3 } from '../../flight/math';
import { townWorld } from '../../world/town/townWorld';
import { RingTag, TAG } from '../ringTag';
import { BOT_LEVELS, Bot, type BotLevel } from './bot';
import { NavGraph, type NavData } from './navGraph';
import { TagBrain } from './tagBrain';

const nav = new NavGraph(JSON.parse(navRaw) as NavData);

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

/** A game on the square: the "player" hovers 4 m up, `count` bots of one level play for `seconds`. */
function play(level: BotLevel, count: number, seconds: number) {
  const { world } = townWorld();
  const cfg = cloneConfig();
  const rand = seeded(5);
  const bots = Array.from({ length: count }, () => new Bot(cfg, BOT_LEVELS[level], nav, world, rand));
  const game = new RingTag(['you', ...bots.map((_, k) => `bot ${k + 1}`)]);
  const me = { x: 0, y: 4, z: 0 };
  game.place(0, me, 0);
  bots.forEach((b, k) => {
    const at = { x: -6 + k * 3, y: 0.11, z: 14 };
    b.place(at, 0);
    b.hold = true;
    game.place(k + 1, at, 0);
  });
  const brain = new TagBrain(game, bots, nav, rand);
  game.arm();
  const dt = 1 / cfg.physicsHz;
  const frame = 1 / 60;
  let acc = 0;
  let crashes = 0;
  const wasDown = bots.map(() => false);
  const pos: Vec3[] = [me, ...bots.map((b) => b.drone.state.p)];
  const vel: Vec3[] = [{ x: 0, y: 0, z: 0 }, ...bots.map((b) => b.drone.state.v)];
  let flying = 0;
  for (let t = 0; t < TAG.countdown + seconds; t += dt) {
    acc += dt;
    if (acc >= frame) {
      acc -= frame;
      for (const b of bots) {
        b.hold = !game.playing;
        b.think(frame);
      }
      if (game.playing) brain.think(frame, pos, vel);
    }
    for (const b of bots) b.physicsStep(dt);
    bots.forEach((b, k) => {
      if (b.drone.down && !wasDown[k]) crashes++;
      wasDown[k] = b.drone.down;
      game.setDown(k + 1, b.drone.down);
      if (b.flying) flying++;
    });
    game.step(dt, pos);
  }
  return { game, crashes, flying };
}

describe('bots playing ring tag', () => {
  it('wait for GO on the ground', () => {
    const { game, flying } = play('pilot', 3, 0);
    expect(game.phase).toBe('playing');
    expect(flying).toBe(0);
  }, 60_000);

  // over a 5-minute round, 3 bots make about 30 (Rookie), 35 (Pilot) and 70 (Ace) passes
  let onPlayer = 0;
  for (const level of ['rookie', 'pilot', 'ace'] as BotLevel[]) {
    it(`${level}s score on each other (and a hovering player) in a 2-minute game`, () => {
      const { game, crashes } = play(level, 3, 120);
      const botTags = game.players.slice(1).reduce((s, p) => s + p.tags, 0);
      onPlayer += game.players[0].tagged;
      expect(game.players[0].tags).toBe(0);
      expect(botTags).toBeGreaterThanOrEqual(8);
      expect(crashes).toBeLessThanOrEqual(level === 'ace' ? 3 : 1);
      // every point won is a point lost
      expect(game.players.reduce((s, p) => s + p.score, 0)).toBe(0);
    }, 180_000);
  }
  it('the hovering player got scored on', () => {
    expect(onPlayer).toBeGreaterThanOrEqual(3);
  });
});
