import { describe, expect, it } from "vitest";

import { CRAFTING_TRAITS, GATHERING_TRAITS, type JobId, JOBS, type Material, must, replay, UNIT_PROFILES } from "../../src/index.js";
import { GOBLINS, MILLBROOK_RECRUITS, ORE, party, rewardOf, SEEDS, seeds, snapshot, STICKS, TIMBER, villagers } from "./helpers.js";

// The blacksmith (Issue-492, as decision 0070 has it): a crafter, who smelts
// and smiths at level 2 and gathers nothing. It fights as a villager does,
// with a villager's body and a villager's actions, so on the jobs a villager
// is measured on it wins where a villager wins and brings home nothing of
// what its blows fell.

/** The gather jobs a lone villager is measured on, and what each gives a hero who can gather it. */
const GATHERED: readonly { job: JobId; material: Material }[] = [
  { job: STICKS, material: "pine-logs" },
  { job: TIMBER, material: "pine-logs" },
  { job: ORE, material: "copper-ore" },
];

describe("The blacksmith", () => {
  it("has a villager's body and a villager's actions, and carries smelting and smithing at level 2 and no gathering trait", () => {
    const villager = must(UNIT_PROFILES.villager, "the villager");
    const blacksmith = must(UNIT_PROFILES.blacksmith, "the blacksmith");
    expect(blacksmith.homeLine).toBe(villager.homeLine);
    expect(blacksmith.actions).toEqual(villager.actions);
    expect({ ...blacksmith.stats, traits: [] }).toEqual({ ...villager.stats, traits: [] });
    expect(blacksmith.stats.traits).toEqual([{ trait: "smelting", level: 2 }, { trait: "smithing", level: 2 }]);
    expect(blacksmith.stats.traits.filter((t) => (GATHERING_TRAITS as readonly string[]).includes(t.trait))).toEqual([]);
    // It is the one unit type that carries every crafting trait.
    expect(blacksmith.stats.traits.map((t) => t.trait)).toEqual([...CRAFTING_TRAITS]);
  });

  for (const { job, material } of GATHERED) {
    it(`alone, completes "${JOBS[job].name}" on every one of ${SEEDS} seeds as a lone villager does, with no death and no ${material}, which it cannot gather`, () => {
      for (const seed of seeds) {
        const { result } = replay(snapshot(job, party("blacksmith")), seed, []);
        const villager = replay(snapshot(job, villagers(1)), seed, []).result;
        expect(result.outcome, seed).toBe("complete");
        expect(result.outcome, seed).toBe(villager.outcome);
        expect(result.dead, seed).toEqual([]);
        expect(rewardOf(result, material), seed).toBe(0);
        expect(rewardOf(villager, material), seed).toBeGreaterThan(0);
      }
    });
  }

  it(`on the goblins job, in a villager's place, loses where villagers lose and wins where they win, on every one of ${SEEDS} seeds`, () => {
    for (const seed of seeds) {
      expect(replay(snapshot(GOBLINS, party("blacksmith")), seed, []).result.outcome, seed).toBe(replay(snapshot(GOBLINS, villagers(1)), seed, []).result.outcome);
      const withVillagers = replay(snapshot(GOBLINS, party("ranger", "villager", "villager")), seed, []).result;
      const withBlacksmith = replay(snapshot(GOBLINS, party("ranger", "blacksmith", "villager")), seed, []).result;
      expect(withBlacksmith.outcome, seed).toBe(withVillagers.outcome);
      expect(withBlacksmith.dead.length, seed).toBe(withVillagers.dead.length);
    }
  });

  it("is recruited at Millbrook at hall level 1 for 10 copper ingots and 20 pine logs: the first hero who costs something made", () => {
    expect(MILLBROOK_RECRUITS.find((r) => r.unitType === "blacksmith")).toEqual({
      unitType: "blacksmith",
      hallLevel: 1,
      cost: [{ material: "copper-ingots", amount: 10 }, { material: "pine-logs", amount: 20 }],
    });
  });
});
