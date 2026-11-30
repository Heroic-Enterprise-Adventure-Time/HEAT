import { describe, expect, it } from "vitest";

import { BEAT, FACILITIES, JOBS, replay, WAREHOUSE_CAPACITY } from "../../src/index.js";
import { haul, party, rewardOf, SEEDS, seeds, snapshot, TIMBER, villagers } from "./helpers.js";

// The villagers' pine logs run (decision 0031, with the hauls of decision 0058):
// one run of it pays for the mine, at its worst roll. Decision 0069's shape
// since Issue-475: the same two trees and wolf, a beat between each.

const timber = JOBS[TIMBER];
/** What villagers bring home from the two trees: each tree's drop at woodcutting 1. */
const VILLAGERS_TIMBER = haul("tree", 1, 2);

describe("Pine logs from the near woods", () => {
  it("fells a tree, a beat, a tree, a beat, and fights a wolf", () => {
    expect(timber.stages).toEqual([
      { kind: "gather", opponents: [{ type: "tree", count: 1 }], timeLimitMs: 60_000 },
      BEAT,
      { kind: "gather", opponents: [{ type: "tree", count: 1 }], timeLimitMs: 60_000 },
      BEAT,
      { kind: "fight", opponents: [{ type: "wolf", count: 1 }], timeLimitMs: 60_000 },
      { kind: "arrive" },
    ]);
  });

  for (const count of [1, 2, 3]) {
    it(`is completed by ${count} villager(s) on every one of ${SEEDS} seeds, with 60 to 72 pine logs, its pay, 15 XP and no death`, () => {
      expect(VILLAGERS_TIMBER).toEqual({ min: 60, max: 72 });
      const heroes = villagers(count);
      for (const seed of seeds) {
        const { result } = replay(snapshot(TIMBER, heroes), seed, []);
        expect(result.outcome, seed).toBe("complete");
        expect(result.dead, seed).toEqual([]);
        expect(result.rewards, seed).toEqual([{ material: "pine-logs", amount: rewardOf(result, "pine-logs") }, ...timber.pay]);
        expect(rewardOf(result, "pine-logs"), seed).toBeGreaterThanOrEqual(VILLAGERS_TIMBER.min);
        expect(rewardOf(result, "pine-logs"), seed).toBeLessThanOrEqual(VILLAGERS_TIMBER.max);
        expect(result.xp.every((x) => x.xp === 15), seed).toBe(true);
      }
    });
  }

  it(`brings a fighter with a villager what villagers bring, on every one of ${SEEDS} seeds: one carrier is enough, and a fighter's hits cost nothing`, () => {
    for (const seed of seeds) {
      const mixed = replay(snapshot(TIMBER, party("fighter", "villager")), seed, []).result;
      expect(mixed.outcome, seed).toBe("complete");
      expect(mixed.rewards, seed).toEqual(replay(snapshot(TIMBER, villagers(2)), seed, []).result.rewards);
    }
  });

  it("pays for the mine in one run, at its worst roll", () => {
    expect(FACILITIES.mine.levels[0]?.cost).toEqual([{ material: "pine-logs", amount: VILLAGERS_TIMBER.min }, ...timber.pay]);
  });

  it("brings home no more than a level-1 warehouse holds, even at a lumberjack's best roll", () => {
    expect(haul("tree", 2, 2).max).toBeLessThanOrEqual(WAREHOUSE_CAPACITY[0] ?? 0);
  });
});
