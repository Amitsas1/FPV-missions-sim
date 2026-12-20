import { describe, expect, it } from 'vitest';
import navRaw from '../../../public/missions/nav.json?raw';
import { cloneConfig } from '../../flight/config';
import type { Vec3 } from '../../flight/math';
import { townWorld } from '../../world/town/townWorld';
import { BOT_LEVELS, Bot, type BotLevel } from './bot';
import { NavGraph, type NavData } from './navGraph';

const nav = new NavGraph(JSON.parse(navRaw) as NavData);

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

/** Fly a bot from the square towards `to`; returns seconds taken (Infinity if it never got there) and crashes. */
function flyTo(level: BotLevel, to: Vec3, limit: number, seed = 1) {
  const { world } = townWorld();
  const cfg = cloneConfig();
  const bot = new Bot(cfg, BOT_LEVELS[level], nav, world, seeded(seed));
  bot.place({ x: 0, y: 0.11, z: 14 }, 0);
  bot.chase(to);
  let crashes = 0;
  let wasDown = false;
  const dt = 1 / cfg.physicsHz;
  const frame = 1 / 60;
  let acc = 0;
  for (let t = 0; t < limit; t += dt) {
    acc += dt;
    if (acc >= frame) {
      acc -= frame;
      bot.think(frame);
    }
    bot.physicsStep(dt);
    const down = bot.drone.down;
    if (down && !wasDown) crashes++;
    wasDown = down;
    const p = bot.drone.state.p;
    if (Math.hypot(p.x - to.x, p.y - to.y, p.z - to.z) < 2) return { time: t, crashes };
  }
  const p = bot.drone.state.p;
  return { time: Infinity, crashes, at: { x: p.x, y: p.y, z: p.z } };
}

describe('bots find their way through the village', () => {
  const places: [string, Vec3][] = [
    ['over the garage', { x: 190, y: 16, z: -15 }],
    ['the far north-west', { x: -140, y: 12, z: -140 }],
    ['the south-east', { x: 180, y: 10, z: 100 }],
  ];
  for (const level of ['rookie', 'pilot', 'ace'] as BotLevel[]) {
    it(`${level}: reaches places across the village`, () => {
      for (const [name, to] of places) {
        // stand the target above the land and clear of walls: use the waypoint nearest it
        const goal = nav.point(nav.nearest(to)[0]);
        const r = flyTo(level, goal, 90);
        expect(r.crashes, `${level} to ${name}`).toBeLessThanOrEqual(level === 'ace' ? 1 : 0);
        expect(r.time, `${level} to ${name} ${JSON.stringify(r)}`).toBeLessThan(90);
      }
    }, 120_000);
  }

  // Over long runs: a Pilot crashes about once in 30 minutes of flying, an Ace about once in 6
  it('random trips: bots seldom crash (Hard crashes)', () => {
    const { world } = townWorld();
    const rand = seeded(11);
    for (const level of ['rookie', 'pilot', 'ace'] as BotLevel[]) {
      const cfg = cloneConfig();
      const bot = new Bot(cfg, BOT_LEVELS[level], nav, world, rand);
      bot.toughness = 'hard';
      bot.place({ x: 0, y: 0.11, z: 14 }, 0);
      let crashes = 0;
      let wasDown = false;
      const dt = 1 / cfg.physicsHz;
      for (let k = 0; k < 12; k++) {
        const to = nav.point(Math.floor(rand() * nav.n));
        bot.chase(to);
        let acc = 0;
        let arrived = false;
        for (let t = 0; t < 60 && !arrived; t += dt) {
          acc += dt;
          if (acc >= 1 / 60) {
            acc -= 1 / 60;
            bot.think(1 / 60);
          }
          bot.physicsStep(dt);
          if (bot.drone.down && !wasDown) crashes++;
          wasDown = bot.drone.down;
          const p = bot.drone.state.p;
          arrived = Math.hypot(p.x - to.x, p.y - to.y, p.z - to.z) < 2;
        }
        expect(arrived, `${level} trip ${k}`).toBe(true);
      }
      expect(crashes, level).toBeLessThanOrEqual({ rookie: 0, pilot: 1, ace: 3 }[level]);
    }
  }, 300_000);

  it('an Ace is quicker than a Rookie', () => {
    const goal = nav.point(nav.nearest({ x: 190, y: 16, z: -15 })[0]);
    const ace = flyTo('ace', goal, 90);
    const rookie = flyTo('rookie', goal, 90);
    expect(ace.time).toBeLessThan(rookie.time * 0.75);
  }, 60_000);
});
