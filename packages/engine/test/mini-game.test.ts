import { range } from "es-toolkit";
import { describe, expect, it } from "vitest";

import {
  BLOW_RESULTS,
  type BlowResult,
  blowResult,
  CRAFT_TIERS,
  type CraftTier,
  MAX_INPUT_LOG,
  MINI_GAME_RULES,
  MINI_GAMES,
  must,
  playedTier,
  replaySmelting,
  replaySmithing,
  SMELTING,
  SmeltingRun,
  SMITHING,
  SMITHING_BEST,
  SMITHING_TICKS,
  SmithingRun,
  type StruckBlow,
  tierOfScore,
  validInputLog,
} from "../src/index.js";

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

/**
 * A play of the smithing game by aim: each blow in turn is struck as soon as
 * the marker stands where a blow lands as its aim says, and a blow aimed to
 * miss, or past the end of the aims, is never struck. Answers the log of it,
 * what the run it stepped scored and how its blows landed.
 */
function hammer(seed: string, aims: readonly BlowResult[]): { log: number[]; score: number; blows: readonly StruckBlow[]; ticks: number } {
  const run = new SmithingRun(seed);
  const log: number[] = [];
  let held = false;
  while (!run.over) {
    const aim = aims[run.blows.length] ?? "miss";
    const { mark } = must(run.blow, "the blow now open");
    // Let go on the tick after a press, so that the next press is one.
    const want: boolean = !held && !run.lifting && aim !== "miss" && blowResult(Math.abs(run.marker - mark)) === aim;
    if (want !== held) {
      held = want;
      log.push(run.tick);
    }
    run.step(held);
  }
  return { log, score: run.score, blows: run.blows, ticks: run.tick };
}

const blows = (count: number, result: BlowResult): BlowResult[] => range(count).map(() => result);

/** What a play aims at to end in each tier: a blow short of every blow near the mark, every blow near it, and five on it with the rest near. */
const AIMED: Readonly<Record<CraftTier, readonly BlowResult[]>> = {
  standard: blows(SMITHING.blows - 1, "near"),
  good: blows(SMITHING.blows, "near"),
  perfect: [...blows(5, "true"), ...blows(SMITHING.blows - 5, "near")],
};

describe("the smithing game", () => {
  it("gives a seed and a log one score, the one the run that made the log counted", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      for (const aims of [blows(SMITHING.blows, "true"), ["true", "miss", "near", "true"] as const]) {
        const { log, score } = hammer(seed, aims);
        expect(replaySmithing(seed, log), seed).toBe(score);
        expect(replaySmithing(seed, log), seed).toBe(score);
      }
    }
  });

  it("asks of each blow what the seed says, and nothing the player does changes it", () => {
    expect(new SmithingRun("craft-a").asked).not.toEqual(new SmithingRun("craft-b").asked);
    const run = new SmithingRun("craft-a");
    const asked = [...run.asked];
    while (!run.over) run.step(run.tick % 7 < 3);
    expect(run.asked).toEqual(asked);
    expect(new SmithingRun("craft-a").asked).toEqual(asked);
  });

  it("keeps every mark and everything near it on the bar, away from where the marker sets out, and every pace inside its bounds", () => {
    for (const seed of SEEDS) {
      const { asked } = new SmithingRun(seed);
      expect(asked, seed).toHaveLength(SMITHING.blows);
      for (const { mark, pace } of asked) {
        expect(mark - SMITHING.nearHalf, seed).toBeGreaterThan(0);
        expect(mark + SMITHING.nearHalf, seed).toBeLessThanOrEqual(SMITHING.barMax);
        expect(pace, seed).toBeGreaterThanOrEqual(SMITHING.paceMin);
        expect(pace, seed).toBeLessThanOrEqual(SMITHING.paceMax);
      }
    }
  });

  it("never steps the marker over the mark, and brings the slowest marker to the highest mark inside a blow", () => {
    expect(SMITHING.paceMax).toBeLessThan(2 * SMITHING.trueHalf + 1);
    expect(Math.ceil(SMITHING.markMax / SMITHING.paceMin)).toBeLessThan(SMITHING.blowTicks - SMITHING.liftTicks);
  });

  it("lands a blow by how far the marker stood from the mark: on it, near it, or a miss", () => {
    const { trueHalf, nearHalf } = SMITHING;
    expect([0, trueHalf, trueHalf + 1, nearHalf, nearHalf + 1, SMITHING.barMax].map(blowResult)).toEqual(["true", "true", "near", "near", "miss", "miss"]);
    expect(BLOW_RESULTS).toEqual(["miss", "near", "true"]);
  });

  it("lands every blow as it was aimed, on every seed, and scores 10 for one on the mark, 5 for one near it and nothing for a miss", () => {
    const aims: BlowResult[] = ["true", "near", "miss", "true", "near", "miss", "true", "near"];
    for (const seed of SEEDS) {
      const played = hammer(seed, aims);
      expect(played.blows.map((b) => b.result), seed).toEqual(aims);
      expect(played.score, seed).toBe(3 * 10 + 3 * 5);
    }
    expect(SMITHING_BEST).toBe(SMITHING.blows * 10);
  });

  it("records where the marker stood for each blow, which is where the play's own rule judged it", () => {
    const run = new SmithingRun("craft-a");
    const played = hammer("craft-a", blows(SMITHING.blows, "true"));
    for (const [i, { result, marker }] of played.blows.entries()) {
      expect(result).toBe(blowResult(Math.abs(marker - must(run.asked[i], `blow ${i}`).mark)));
    }
  });

  it("scores nothing for an anvil nobody strikes, and runs every blow to its end and no further", () => {
    for (const seed of SEEDS) expect(replaySmithing(seed, []), seed).toBe(0);
    const run = new SmithingRun("craft-a");
    while (!run.over) run.step(false);
    expect(run.tick).toBe(SMITHING_TICKS);
    expect(run.blows.map((b) => b.result)).toEqual(blows(SMITHING.blows, "miss"));
    expect(run.blow).toBeUndefined();
    run.step(true);
    expect([run.tick, run.score, run.blows.length]).toEqual([SMITHING_TICKS, 0, SMITHING.blows]);
  });

  it("ends a play as its last blow lands, sooner than every blow run out", () => {
    for (const seed of SEEDS.slice(0, 50)) expect(hammer(seed, blows(SMITHING.blows, "true")).ticks, seed).toBeLessThan(SMITHING_TICKS);
  });

  it("opens each blow with the hammer lifting, the marker at the bar's foot, where a press does nothing", () => {
    const run = new SmithingRun("craft-a");
    // Pressed on every other tick of the lift: no blow lands, and the marker has not set out.
    for (const tick of range(SMITHING.liftTicks)) {
      expect(run.lifting, `tick ${tick}`).toBe(true);
      run.step(tick % 2 === 0);
      expect([run.marker, run.blows.length], `tick ${tick}`).toEqual([0, 0]);
    }
    expect(run.lifting).toBe(false);
    // The first press after it is a blow, where the marker stands: at the foot, a miss.
    run.step(true);
    expect(run.blows).toEqual([{ result: "miss", marker: 0 }]);
    expect([run.lifting, run.marker]).toEqual([true, 0]);
  });

  it("strikes on a press and not while the button stays down", () => {
    // Held from the first tick to the last: the one press is in the first blow's lift, so nothing is struck.
    for (const seed of SEEDS.slice(0, 50)) {
      const run = new SmithingRun(seed);
      while (!run.over) run.step(true);
      expect([run.tick, run.score], seed).toEqual([SMITHING_TICKS, 0]);
    }
  });

  // A press as the marker sets out is a blow, and spends it: the fastest marker is still short of
  // everything near the lowest mark eight ticks on, which is a press seven times a second and more.
  it("gives a player who mashes the button nothing, on every seed", () => {
    expect(8 * SMITHING.paceMax).toBeLessThan(SMITHING.markMin - SMITHING.nearHalf);
    for (const seed of SEEDS) {
      for (const changed of [1, 2, 3, 4]) {
        expect(replaySmithing(seed, range(0, SMITHING_TICKS, changed)), `${seed}, the button changed every ${changed} ticks`).toBe(0);
      }
    }
  });

  it("turns the marker at each end of the bar and keeps it on the bar", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const run = new SmithingRun(seed);
      const path: number[] = [];
      while (run.blows.length === 0) {
        run.step(false);
        path.push(run.marker);
      }
      expect(Math.min(...path), seed).toBeGreaterThanOrEqual(0);
      expect(Math.max(...path), seed).toBeLessThanOrEqual(SMITHING.barMax);
      // It comes back: the marker at the blow's end is below the highest it stood.
      expect(Math.max(...path), seed).toBeGreaterThan(SMITHING.barMax - SMITHING.paceMax);
    }
  });
});

describe("a play's tier", () => {
  it("is standard for an empty log, on every seed and in every game", () => {
    for (const game of MINI_GAMES) for (const seed of SEEDS) expect(playedTier(game, seed, []), `${game} ${seed}`).toBe("standard");
  });

  it.each(CRAFT_TIERS)("is %s for a play that follows the band for its share of the play, on every seed", (tier) => {
    for (const seed of SEEDS) expect(playedTier("smelting", seed, follow(seed, FOLLOWED[tier]).log), seed).toBe(tier);
  });

  it.each(CRAFT_TIERS)("is %s for a smith's play whose blows land as that tier's aims, on every seed", (tier) => {
    for (const seed of SEEDS) expect(playedTier("smithing", seed, hammer(seed, AIMED[tier]).log), seed).toBe(tier);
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
  it("is whole ticks inside the play, each after the one before, in every game", () => {
    for (const game of MINI_GAMES) {
      const { ticks } = MINI_GAME_RULES[game];
      expect(validInputLog(game, []), game).toBe(true);
      expect(validInputLog(game, [0, 1, 2, ticks - 1]), game).toBe(true);
      expect(validInputLog(game, range(ticks)), game).toBe(true);
      for (const bad of [[-1], [ticks], [1.5], [Number.NaN], [3, 3], [5, 4], [0, 2, 1]]) expect(validInputLog(game, bad), `${game} ${JSON.stringify(bad)}`).toBe(false);
    }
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
