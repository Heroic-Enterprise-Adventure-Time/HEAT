import { range } from "es-toolkit";
import { describe, expect, it } from "vitest";

import { CRAFT_TIERS, type CraftTier, MAX_INPUT_LOG, MINI_GAME_RULES, MINI_GAMES, playedTier, replaySmelting, SMELTING, SmeltingRun, tierOfScore, validInputLog } from "../src/index.js";

/** The seeds the tests play, each a craft's request id as far as the game can tell. */
const SEEDS = range(200).map((n) => `craft-${n}`);

/**
 * A play by the simplest policy there is: for the first `until` ticks, hold
 * the button whenever the heat is below the middle of the band, and after
 * that let go. Answers the log of it and what the run it stepped scored.
 */
function follow(seed: string, until: number): { log: number[]; score: number } {
  const run = new SmeltingRun(seed);
  const log: number[] = [];
  let held = false;
  while (!run.over) {
    const want = run.tick < until && run.heat * 2 < run.band.low + run.band.high;
    if (want !== held) {
      held = want;
      log.push(run.tick);
    }
    run.step(held);
  }
  return { log, score: run.score };
}

/** How long the policy follows the band to end in each tier: all of the play, two thirds of it, a third of it. */
const FOLLOWED: Readonly<Record<CraftTier, number>> = { standard: SMELTING.ticks / 3, good: (SMELTING.ticks * 2) / 3, perfect: SMELTING.ticks };

/** The band's foot and top at every tick of a play, with the button as `held` says. */
function bandPath(seed: string, held: (tick: number) => boolean): number[] {
  const run = new SmeltingRun(seed);
  const path: number[] = [];
  while (!run.over) {
    run.step(held(run.tick));
    path.push(run.band.low, run.band.high);
  }
  return path;
}

describe("the smelting game", () => {
  it("gives a seed and a log one score, the one the run that made the log counted", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const { log, score } = follow(seed, SMELTING.ticks);
      expect(replaySmelting(seed, log), seed).toBe(score);
      expect(replaySmelting(seed, log), seed).toBe(score);
    }
  });

  it("drifts the band by the seed, and by nothing the player does", () => {
    const [first, second] = [bandPath("craft-a", () => false), bandPath("craft-b", () => false)];
    expect(first).not.toEqual(second);
    expect(bandPath("craft-a", () => true)).toEqual(first);
    expect(bandPath("craft-a", (tick) => tick % 7 < 3)).toEqual(first);
  });

  it("keeps the band on the scale and its foot above cold, on every tick", () => {
    for (const seed of SEEDS) {
      const path = bandPath(seed, () => false);
      expect(Math.min(...path), seed).toBeGreaterThan(0);
      expect(Math.max(...path), seed).toBeLessThanOrEqual(SMELTING.heatMax);
    }
  });

  it("moves the band slower than the heat falls or rises, so a band can be followed", () => {
    expect(SMELTING.driftMax).toBeLessThan(SMELTING.fall);
    expect(SMELTING.driftMax).toBeLessThan(SMELTING.rise);
  });

  it("scores nothing for a furnace nobody heats, and runs its length and no further", () => {
    for (const seed of SEEDS) expect(replaySmelting(seed, []), seed).toBe(0);
    const run = new SmeltingRun("craft-a");
    while (!run.over) run.step(true);
    expect(run.tick).toBe(SMELTING.ticks);
    const { heat, score } = run;
    run.step(false);
    expect([run.tick, run.heat, run.score]).toEqual([SMELTING.ticks, heat, score]);
  });

  it("holds the heat between cold and the top of the scale", () => {
    const run = new SmeltingRun("craft-a");
    while (!run.over) {
      run.step(run.tick < SMELTING.ticks / 2);
      expect(run.heat).toBeGreaterThanOrEqual(0);
      expect(run.heat).toBeLessThanOrEqual(SMELTING.heatMax);
    }
    expect(run.heat).toBe(0);
  });
});

describe("a play's tier", () => {
  it("is standard for an empty log, on every seed and in every game", () => {
    for (const game of MINI_GAMES) for (const seed of SEEDS) expect(playedTier(game, seed, []), `${game} ${seed}`).toBe("standard");
  });

  it.each(CRAFT_TIERS)("is %s for a play that follows the band for its share of the play, on every seed", (tier) => {
    for (const seed of SEEDS) expect(playedTier("smelting", seed, follow(seed, FOLLOWED[tier]).log), seed).toBe(tier);
  });

  it("is the higher tier for a score on a threshold, and the lower one a point below it", () => {
    for (const game of MINI_GAMES) {
      const { best, goodPercent, perfectPercent } = MINI_GAME_RULES[game];
      const [good, perfect] = [(best * goodPercent) / 100, (best * perfectPercent) / 100];
      expect(Number.isInteger(good) && Number.isInteger(perfect), `${game}'s thresholds are whole scores`).toBe(true);
      expect([0, good - 1, good, perfect - 1, perfect, best].map((score) => tierOfScore(game, score)), game).toEqual(["standard", "standard", "good", "good", "perfect", "perfect"]);
    }
  });
});

describe("an input log", () => {
  it("is whole ticks inside the play, each after the one before", () => {
    const last = SMELTING.ticks - 1;
    expect(validInputLog("smelting", [])).toBe(true);
    expect(validInputLog("smelting", [0, 1, 2, last])).toBe(true);
    expect(validInputLog("smelting", range(SMELTING.ticks))).toBe(true);
    for (const bad of [[-1], [SMELTING.ticks], [1.5], [Number.NaN], [3, 3], [5, 4], [0, 2, 1]]) expect(validInputLog("smelting", bad), JSON.stringify(bad)).toBe(false);
  });

  it("is never longer than its game's ticks, the longest of which bounds every log", () => {
    for (const game of MINI_GAMES) {
      const { ticks } = MINI_GAME_RULES[game];
      expect(validInputLog(game, range(ticks + 1)), game).toBe(false);
      expect(MAX_INPUT_LOG, game).toBeGreaterThanOrEqual(ticks);
    }
    expect(MINI_GAMES.map((game) => MINI_GAME_RULES[game].ticks)).toContain(MAX_INPUT_LOG);
  });
});
