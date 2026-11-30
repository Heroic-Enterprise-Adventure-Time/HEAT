import { describe, expect, it } from "vitest";

import { type AdventureResult, BEAT, JOBS, jobsPostedBy, must, STARTING_LOCATION, WAREHOUSE_CAPACITY } from "../../src/index.js";
import { GOBLINS, haul, MILLBROOK_RECRUITS, ORE, party, played, rewardOf, SEAM, SEEDS, villagers } from "./helpers.js";

// The first mixed stage (Issue-286, decision 0052): three copper veins hold the
// front line and goblin rock throwers stand behind them. Decision 0069's
// shape since Issue-475: a vein and a goblin, a beat, and two veins and two
// goblins. Its numbers are checked over seeds with a ranger and without one,
// with the hauls of decision 0058.

const goblins = JOBS[GOBLINS];
/** What a party with a villager standing brings home from the three veins: each vein's drop at mining 1. */
const VILLAGERS_ORE = haul("ore-vein", 1, 3);

const oreOf = (result: AdventureResult) => rewardOf(result, "copper-ore");

describe("Goblins in the old workings", () => {
  it("is the mine's second job: a vein with a goblin behind it, a beat, and two veins with two goblins behind them", () => {
    expect(jobsPostedBy(STARTING_LOCATION, "mine").map((j) => j.id)).toEqual([ORE, GOBLINS, SEAM]);
    expect(goblins.stages).toEqual([
      { kind: "gather", opponents: [{ type: "ore-vein", count: 1 }, { type: "goblin-rock-thrower", count: 1 }], timeLimitMs: 90_000 },
      BEAT,
      { kind: "gather", opponents: [{ type: "ore-vein", count: 2 }, { type: "goblin-rock-thrower", count: 2 }], timeLimitMs: 120_000 },
      { kind: "arrive" },
    ]);
    expect(goblins.pay).toEqual([]);
    // A miner's best roll fits a level-1 warehouse.
    expect(haul("ore-vein", 2, 3).max).toBeLessThanOrEqual(WAREHOUSE_CAPACITY[0] ?? 0);
  });

  for (const count of [1, 2]) {
    it(`defeats ${count} villager(s) on every one of ${SEEDS} seeds`, () => {
      for (const { seed, result } of played(GOBLINS, villagers(count))) expect(result.outcome, seed).toBe("defeat");
    });
  }

  it(`defeats three villagers on all but a handful of ${SEEDS} seeds`, () => {
    const complete = played(GOBLINS, villagers(3)).filter((r) => r.result.outcome === "complete").length;
    expect(complete).toBeLessThan(SEEDS * 0.01);
  });

  it(`is completed by four villagers on every one of ${SEEDS} seeds with 60 to 72 copper ore, at the cost of a villager on about half`, () => {
    expect(VILLAGERS_ORE).toEqual({ min: 60, max: 72 });
    const runs = played(GOBLINS, villagers(4));
    for (const { seed, result } of runs) {
      expect(result.outcome, seed).toBe("complete");
      expect(oreOf(result), seed).toBeGreaterThanOrEqual(VILLAGERS_ORE.min);
      expect(oreOf(result), seed).toBeLessThanOrEqual(VILLAGERS_ORE.max);
    }
    const lost = runs.filter((r) => r.result.dead.length > 0).length;
    expect(lost).toBeGreaterThan(SEEDS * 0.35);
    expect(lost).toBeLessThan(SEEDS * 0.6);
  });

  it(`defeats a fighter with one villager on every one of ${SEEDS} seeds: neither reaches the goblins in time`, () => {
    for (const { seed, result } of played(GOBLINS, party("fighter", "villager"))) expect(result.outcome, seed).toBe("defeat");
  });

  it(`is completed by a ranger with two villagers on every one of ${SEEDS} seeds, losing a villager on a few, for 30 XP and all the copper ore villagers bring: the ranger's shots at a vein cost nothing (decision 0058)`, () => {
    const runs = played(GOBLINS, party("ranger", "villager", "villager"));
    for (const { seed, result } of runs) {
      expect(result.outcome, seed).toBe("complete");
      expect(result.dead.every((d) => d.startsWith("villager")), seed).toBe(true);
      expect(oreOf(result), seed).toBeGreaterThanOrEqual(VILLAGERS_ORE.min);
      expect(oreOf(result), seed).toBeLessThanOrEqual(VILLAGERS_ORE.max);
      expect(result.xp.every((x) => x.xp === 30), seed).toBe(true);
    }
    const lost = runs.filter((r) => r.result.dead.length > 0).length;
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(SEEDS * 0.05);
  });

  it(`is completed by a ranger with a fighter and a villager on every one of ${SEEDS} seeds with no death, for the same copper ore: one miner standing is enough`, () => {
    for (const { seed, result } of played(GOBLINS, party("ranger", "fighter", "villager"))) {
      expect(result.outcome, seed).toBe("complete");
      expect(result.dead, seed).toEqual([]);
      expect(oreOf(result), seed).toBeGreaterThanOrEqual(VILLAGERS_ORE.min);
      expect(oreOf(result), seed).toBeLessThanOrEqual(VILLAGERS_ORE.max);
    }
  });

  it(`leaves a ranger whose one villager fell with no copper ore from the veins that came down after: the carrier is worth protecting, on ${SEEDS} seeds`, () => {
    const runs = played(GOBLINS, party("ranger", "villager"));
    const lost = runs.filter((r) => r.result.dead.includes("villager-2"));
    expect(lost.length).toBeGreaterThan(0);
    for (const { seed, result } of runs) {
      expect(result.outcome, seed).toBe("complete");
      if (result.dead.includes("villager-2")) expect(oreOf(result), seed).toBeLessThan(VILLAGERS_ORE.min);
      else expect(oreOf(result), seed).toBeGreaterThanOrEqual(VILLAGERS_ORE.min);
    }
  });

  it(`ends every stage well inside its time limit for every party above that completes it, on ${SEEDS} seeds`, () => {
    for (const heroes of [villagers(4), party("ranger", "villager", "villager"), party("ranger", "fighter", "villager"), party("ranger", "villager")]) {
      for (const { seed, result } of played(GOBLINS, heroes)) {
        for (const stage of result.stages) {
          const job = must(goblins.stages[stage.stage], `${seed}: stage ${String(stage.stage)}`);
          if (job.kind === "gather") expect(stage.endedAtMs - stage.startedAtMs, seed).toBeLessThan(job.timeLimitMs / 2);
        }
      }
    }
  });

  it("is paid for in the hall: a ranger needs the hall's second level, and costs pine logs and cloth", () => {
    const ranger = MILLBROOK_RECRUITS.find((r) => r.unitType === "ranger");
    expect(ranger).toEqual({ unitType: "ranger", hallLevel: 2, cost: [{ material: "pine-logs", amount: 40 }, { material: "cloth", amount: 10 }] });
  });
});
