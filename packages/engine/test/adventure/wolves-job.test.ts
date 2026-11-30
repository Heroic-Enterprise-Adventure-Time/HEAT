import { countBy } from "es-toolkit";
import { describe, expect, it } from "vitest";

import { type AdventureResult, JOBS, MONSTERS, must, replay, type SnapshotHero } from "../../src/index.js";
import { haul, hideOf, named, ORE, party, played, RECRUITED_TYPES, rewardOf, SEEDS, snapshot, TIMBER, TWO_WOLVES_CONTENT, TWO_WOLVES_JOB, villagers, WOLVES } from "./helpers.js";

const wolves = JOBS[WOLVES];

/** How many fights a run won before it ended. */
const won = (result: AdventureResult) => result.stages.filter((s) => s.ended === "win").length;

// Wolves on the mill road, the first job of decision 0069's shape: one wolf,
// a beat, one wolf, a beat, and two wolves, health carried from fight to
// fight and nothing healed between. A retreat ordered in a beat is certain,
// so a party that has seen how the first fights went can head home with what
// it won; one that presses on meets the pair.

/** A party the wolves job is played by, pressing on from start to end, and what it does on each of the seeds. */
interface PressingOn {
  readonly heroes: readonly SnapshotHero[];
  readonly does: string;
  readonly check: (runs: readonly { readonly seed: string; readonly result: AdventureResult }[]) => void;
}

const everyRun = (expectation: (result: AdventureResult, seed: string) => void) => (runs: readonly { readonly seed: string; readonly result: AdventureResult }[]) => {
  for (const { seed, result } of runs) expectation(result, seed);
};
const clearsWithNoDeath = everyRun((result, seed) => {
  expect(result.outcome, seed).toBe("complete");
  expect(result.dead, seed).toEqual([]);
});

const PRESSING_ON: readonly PressingOn[] = [
  {
    heroes: villagers(2),
    does: "is defeated on every seed",
    check: everyRun((result, seed) => { expect(result.outcome, seed).toBe("defeat"); }),
  },
  {
    heroes: party("fighter", "villager"),
    does: "clears on all but a few seeds, and loses one of the two on about a third",
    check: (runs) => {
      const complete = runs.filter((r) => r.result.outcome === "complete").length;
      expect(complete).toBeGreaterThan(SEEDS * 0.95);
      expect(complete).toBeLessThan(SEEDS);
      const lost = runs.filter((r) => r.result.dead.length > 0).length;
      expect(lost).toBeGreaterThan(SEEDS * 0.25);
      expect(lost).toBeLessThan(SEEDS * 0.45);
    },
  },
  {
    heroes: villagers(3),
    does: "clears on every seed, and loses one of the three on a few",
    check: (runs) => {
      for (const { seed, result } of runs) expect(result.outcome, seed).toBe("complete");
      const lost = runs.filter((r) => r.result.dead.length > 0).length;
      expect(lost).toBeGreaterThan(0);
      expect(lost).toBeLessThan(SEEDS * 0.1);
    },
  },
  {
    heroes: party("fighter", "ranger"),
    does: "clears on every seed, and loses the fighter on about one in five",
    check: (runs) => {
      for (const { seed, result } of runs) {
        expect(result.outcome, seed).toBe("complete");
        expect(result.dead.every((d) => d.startsWith("fighter")), seed).toBe(true);
      }
      const lost = runs.filter((r) => r.result.dead.length > 0).length;
      expect(lost).toBeGreaterThan(SEEDS * 0.12);
      expect(lost).toBeLessThan(SEEDS * 0.3);
    },
  },
  { heroes: party("fighter", "villager", "villager"), does: "clears on every seed with no death", check: clearsWithNoDeath },
  { heroes: villagers(4), does: "clears on every seed with no death", check: clearsWithNoDeath },
  { heroes: party("fighter", "fighter"), does: "clears on every seed with no death", check: clearsWithNoDeath },
  { heroes: party("fighter", "ranger", "villager"), does: "clears on every seed with no death", check: clearsWithNoDeath },
];

describe("Wolves on the mill road, three fights that grow harder with a beat between each (decision 0069)", () => {
  for (const { heroes, does, check } of PRESSING_ON) {
    it(`pressing on, ${named(heroes)} ${does} of ${SEEDS}`, () => {
      check(played(WOLVES, heroes));
    });
  }

  for (const unitType of RECRUITED_TYPES) {
    it(`takes a lone ${unitType} pressing on on every one of ${SEEDS} seeds, which comes home alive from the first beat with the first wolf's XP on every one`, () => {
      const heroes = party(unitType);
      for (const { seed, result } of played(WOLVES, heroes)) {
        expect(result.outcome, seed).toBe("defeat");
        // Every lone hero beats the first wolf; the fighter alone beats the second too, and falls to the pair.
        expect(won(result), seed).toBe(unitType === "fighter" ? 2 : 1);
        const firstFight = must(result.stages[0], `${seed}: the first fight`);
        const home = replay(snapshot(WOLVES, heroes), seed, [{ kind: "party", acceptedAtSimTime: firstFight.endedAtMs + 1, order: "retreat" }]).result;
        expect(home.outcome, seed).toBe("retreat");
        expect(home.dead, seed).toEqual([]);
        expect(home.xp, seed).toEqual([{ heroId: `${unitType}-1`, xp: MONSTERS.wolf.xp }]);
        // No pay: a retreat gives it up, and the bonus with it (decision 0058).
        expect(rewardOf(home, "cloth"), seed).toBe(0);
      }
    });
  }

  it(`pays its cloth and 30 XP to each hero that arrives: the four wolves' and the bonus`, () => {
    for (const { seed, result } of played(WOLVES, party("fighter", "villager", "villager"))) {
      expect(result.rewards, seed).toEqual(wolves.pay);
      expect(result.xp.every((x) => x.xp === 30), seed).toBe(true);
    }
  });
});

// Hide and skinning, the first new pair (Issue-340, decision 0058): the wolf
// drops hide to a party with a ranger standing, and nothing to any other. The
// wolves job, four wolves and no node, is where a party goes for it; the
// pine logs job and the copper ore job each end in one wolf. No job's description says
// so: not every drop is told.

describe("The wolf's hide on Millbrook's jobs", () => {
  it("is told by no job's description", () => {
    for (const job of Object.values(JOBS)) expect(job.description.toLowerCase(), job.id).not.toMatch(/hide|skin|pelt/);
  });

  it(`comes home with a fighter, a ranger and a villager from the wolves job on every one of ${SEEDS} seeds with no death: none to four hides beside the cloth, two on most`, () => {
    const runs = played(WOLVES, party("fighter", "ranger", "villager"));
    for (const { seed, result } of runs) {
      expect(result.outcome, seed).toBe("complete");
      expect(result.dead, seed).toEqual([]);
      const hide = hideOf(result);
      // The pay first, then the hide: a result lists what came home in the resources' order.
      expect(result.rewards, seed).toEqual(hide > 0 ? [...wolves.pay, { material: "hide", amount: hide }] : wolves.pay);
    }
    const byHide = countBy(runs, (r) => hideOf(r.result));
    expect(Object.keys(byHide).sort()).toEqual(["0", "1", "2", "3", "4"]);
    // Four wolves, each half the time: about one in sixteen none or four, a quarter one or three, three in eight two.
    for (const [hides, share] of [[0, 1 / 16], [1, 1 / 4], [2, 3 / 8], [3, 1 / 4], [4, 1 / 16]] as const) {
      expect(byHide[hides], `${String(hides)} hides`).toBeGreaterThan(SEEDS * share * 0.5);
      expect(byHide[hides], `${String(hides)} hides`).toBeLessThan(SEEDS * share * 1.5);
    }
  });

  for (const heroes of [party("fighter", "villager", "villager"), villagers(4), party("fighter", "fighter")]) {
    it(`never comes home without a ranger: ${named(heroes)} clear the wolves on every one of ${SEEDS} seeds for the cloth alone`, () => {
      for (const { seed, result } of played(WOLVES, heroes)) {
        expect(result.outcome, seed).toBe("complete");
        expect(result.rewards, seed).toEqual(wolves.pay);
      }
    });
  }

  it("is the same for a seed whoever stands beside the ranger: the roll is the wolf's own", () => {
    const one = played(WOLVES, party("fighter", "ranger", "villager"));
    const other = played(WOLVES, party("fighter", "fighter", "ranger"));
    for (const [i, { seed, result }] of one.entries()) expect(hideOf(must(other[i], seed).result), seed).toBe(hideOf(result));
  });

  // The two that follow are the trait's rules when a ranger falls, played on
  // the tests' own two wolves, where the parties they need come out both ways.
  it("needs one ranger standing, not every ranger: of two, one may fall and the hide still comes home", () => {
    const runs = played(TWO_WOLVES_JOB.id, party("ranger", "ranger"), TWO_WOLVES_CONTENT);
    for (const { seed, result } of runs) expect(result.outcome, seed).toBe("complete");
    const lostOne = runs.filter((r) => r.result.dead.length === 1);
    expect(lostOne.length).toBeGreaterThan(0);
    expect(lostOne.some((r) => hideOf(r.result) > 0)).toBe(true);
  });

  it("is lost with everything else when the ranger falls last: a ranger beside one villager brings hide home only from the runs it survives", () => {
    const runs = played(TWO_WOLVES_JOB.id, party("ranger", "villager"), TWO_WOLVES_CONTENT);
    const fell = runs.filter((r) => r.result.dead.includes("ranger-1"));
    expect(fell.length).toBeGreaterThan(0);
    for (const { seed, result } of fell) {
      expect(result.outcome, seed).toBe("defeat");
      expect(result.rewards, seed).toEqual([]);
    }
    expect(runs.some((r) => !r.result.dead.includes("ranger-1") && hideOf(r.result) > 0)).toBe(true);
  });

  for (const [jobId, material, type] of [[TIMBER, "pine-logs", "tree"], [ORE, "copper-ore", "ore-vein"]] as const) {
    it(`comes home from ${JOBS[jobId].name} too, which ends in one wolf: a ranger with two villagers brings one hide on about half of ${SEEDS} seeds, beside all the ${material}`, () => {
      const staple = haul(type, 1, 2);
      const runs = played(jobId, party("ranger", "villager", "villager"));
      for (const { seed, result } of runs) {
        expect(result.outcome, seed).toBe("complete");
        expect(result.dead, seed).toEqual([]);
        expect(rewardOf(result, material), seed).toBeGreaterThanOrEqual(staple.min);
        expect(rewardOf(result, material), seed).toBeLessThanOrEqual(staple.max);
        expect(hideOf(result), seed).toBeLessThanOrEqual(1);
      }
      const withHide = runs.filter((r) => hideOf(r.result) === 1).length;
      expect(withHide).toBeGreaterThan(SEEDS * 0.4);
      expect(withHide).toBeLessThan(SEEDS * 0.6);
      // Villagers alone bring none.
      for (const { seed, result } of played(jobId, villagers(2))) expect(hideOf(result), seed).toBe(0);
    });
  }
});
