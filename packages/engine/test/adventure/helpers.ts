/** Builders for the adventure tests. */

import { range, sum } from "es-toolkit";

import {
  ADVENTURE_CONTENT,
  type AdventureContent,
  type AdventureEvent,
  type AdventureResult,
  type AdventureSnapshot,
  dropRow,
  expandStages,
  isResourceType,
  type Job,
  type JobId,
  largestStages,
  leastStages,
  location,
  type Material,
  MONSTERS,
  must,
  replay,
  RESOURCE_NODES,
  type ResourceType,
  type SnapshotHero,
  STARTING_LOCATION,
  UNIT_PROFILES,
  type UnitStats,
  type UnitType,
} from "../../src/index.js";

export function hero(heroId: string, unitType: UnitType, stats: Partial<UnitStats> = {}): SnapshotHero {
  const profile = UNIT_PROFILES[unitType];
  if (!profile) throw new Error(`No profile for ${unitType}`);
  return { heroId, unitType, name: heroId, spriteSet: `${unitType}-01`, level: 1, stats: { ...profile.stats, ...stats } };
}

/** A party by its unit types, each hero named for its type and its place: `villager-2`. */
export function party(...types: UnitType[]): SnapshotHero[] {
  return types.map((type, i) => hero(`${type}-${i + 1}`, type));
}

/** A party of villagers alone. */
export function villagers(count: number): SnapshotHero[] {
  return range(count).map((i) => hero(`villager-${i + 1}`, "villager"));
}

/** How much of a material a result brings home; none is 0. */
export function rewardOf(result: AdventureResult, material: Material): number {
  return result.rewards.find((r) => r.material === material)?.amount ?? 0;
}

/** How many hides a result brings home; none is 0. */
export function hideOf(result: AdventureResult): number {
  return rewardOf(result, "hide");
}

/** What Millbrook's hall recruits, each with its hall level and its cost, read from the content (typescript.md, rule 25). */
export const MILLBROOK_RECRUITS = must(location(STARTING_LOCATION), "Millbrook").recruits;

/** Every unit type Millbrook recruits, read from the content. */
export const RECRUITED_TYPES = MILLBROOK_RECRUITS.map((r) => r.unitType);

/** Highcrag, the second location, and what its hall recruits, read from the content. */
export const HIGHCRAG = "highcrag";
export const HIGHCRAG_RECRUITS = must(location(HIGHCRAG), "Highcrag").recruits;

/**
 * The least and the most that `count` of a resource node drop for a party
 * whose highest level in the node's trait is `level`, from the content's rows
 * (decision 0058).
 */
export function haul(type: ResourceType, level: number, count = 1): { readonly min: number; readonly max: number } {
  const drop = must(RESOURCE_NODES[type].drops[0], `the drop of a ${type}`);
  const row = must(dropRow(drop, level), `its row at level ${level}`);
  return { min: row.min * count, max: row.max * count };
}

/** The XP of the enemies a job always sets against a party, every stage's together: its least roll. */
export function enemiesXp(job: Job): number {
  return sum(
    leastStages(job).flatMap((stage) =>
      stage.kind === "fight" || stage.kind === "gather" ? stage.opponents.map((o) => o.count * (isResourceType(o.type) ? RESOURCE_NODES[o.type].xp : MONSTERS[o.type].xp)) : [],
    ),
  );
}

export function snapshot(jobId: string, heroes: readonly SnapshotHero[]): AdventureSnapshot {
  return { version: "test-version", jobId, heroes };
}

/** The game's content with one more job, or a job replaced. */
export function contentWithJob(job: Job): AdventureContent {
  return { ...ADVENTURE_CONTENT, jobs: { ...ADVENTURE_CONTENT.jobs, [job.id]: job } };
}

/**
 * The job at its largest roll, as a job with no variance: every entry
 * appears, at its most. What a time limit has to fit, and the hardest the
 * job can be for a party.
 */
export function atLargest(job: Job): Job {
  return { ...job, id: `${job.id}-at-its-largest`, stages: largestStages(job) };
}

/** Whether this adventure of the job meets the type in any stage. */
export function meets(job: Job, seed: string, type: string): boolean {
  return expandStages(job, seed).some((stage) => (stage.kind === "fight" || stage.kind === "gather") && stage.opponents.some((o) => o.type === type));
}

/** A party in words, for a test's name or a failure's message: its unit types in order. */
export function named(heroes: readonly SnapshotHero[]): string {
  return heroes.map((h) => h.unitType).join(", ");
}

/** A job's fight or gather, where the test expects it among the job's stages: first, since no job opens with a travel, unless told otherwise. */
export function battleStage(job: Job, kind: "fight" | "gather", index = 0) {
  const stage = job.stages[index];
  if (stage?.kind !== kind) throw new Error(`${job.name} has no ${kind} at stage ${index}`);
  return stage;
}

export function ofKind<K extends AdventureEvent["kind"]>(events: readonly AdventureEvent[], kind: K): Extract<AdventureEvent, { kind: K }>[] {
  return events.filter((e): e is Extract<AdventureEvent, { kind: K }> => e.kind === kind);
}

/** How many seeds a job is played over to say what a party brings home from it, and the seeds. */
export const SEEDS = 500;
export const seeds = range(SEEDS).map((i) => `seed-${i}`);

/** A job's runs on every seed: each seed and its result. */
export type Runs = readonly { readonly seed: string; readonly result: AdventureResult }[];

/**
 * What `played` has played, by content and then by job and party (Issue-482).
 * The content is the outer key, by identity, so that a test that passes its
 * own content never reads another content's results; the party is keyed by
 * every field of every hero, stats included, so that two parties of the same
 * types and other stats are told apart.
 */
const playedRuns = new WeakMap<AdventureContent, Map<string, Runs>>();

/**
 * The job played by this party on every seed with nothing overridden: each
 * seed and its result. A job, party and content played once are not played
 * again in the same test file, so a test that reads what earlier tests played
 * costs almost nothing (Issue-482). The runs are shared between callers and
 * are read only.
 */
export function played(jobId: string, heroes: readonly SnapshotHero[], content: AdventureContent = ADVENTURE_CONTENT): Runs {
  let byContent = playedRuns.get(content);
  if (byContent === undefined) {
    byContent = new Map();
    playedRuns.set(content, byContent);
  }
  const key = JSON.stringify([jobId, heroes]);
  const known = byContent.get(key);
  if (known !== undefined) return known;
  const runs = seeds.map((seed) => ({ seed, result: replay(snapshot(jobId, heroes), seed, [], content).result }));
  byContent.set(key, runs);
  return runs;
}

/**
 * The jobs by id, each checked against the engine's union, so that a job
 * renamed in the content fails to compile here and not at run time in a test
 * (typescript.md, rule 31).
 */
export const STICKS = "pick-up-sticks" satisfies JobId;
export const WOLVES = "wolves-on-the-mill-road" satisfies JobId;
export const TIMBER = "timber-from-the-near-woods" satisfies JobId;
export const ORE = "ore-from-the-hill" satisfies JobId;
export const GOBLINS = "goblins-in-the-old-workings" satisfies JobId;
export const LUMBER = "lumber-from-the-deep-woods" satisfies JobId;
export const ROAD = "scout-the-road-to-highcrag" satisfies JobId;
export const CRAG = "ore-from-the-crag" satisfies JobId;
export const CARAVAN = "caravan-to-highcrag" satisfies JobId;
export const QUARRY_FACE = "stone-from-the-quarry-face" satisfies JobId;
export const QUARRY_GOBLINS = "goblins-in-the-quarry" satisfies JobId;
export const CARAVAN_BACK = "caravan-to-millbrook" satisfies JobId;
export const SEAM = "the-deep-seam" satisfies JobId;
export const STAND = "the-old-growth-stand" satisfies JobId;

/**
 * A caravan of the tests' own (Issue-353), kept apart from the content's
 * "Caravan to Highcrag" (Issue-354) so that the cart's rules are held apart
 * from the road's numbers. Millbrook's hub to Highcrag, two fights with a bandit in
 * each and a wolf on half of them, so a cart stands beside the party in two
 * stages and carries its health from the first to the second.
 */
export const CARAVAN_JOB: Job = {
  id: "test-caravan",
  name: "Test caravan",
  description: "A caravan the engine's tests play.",
  location: STARTING_LOCATION,
  facility: "caravan-hub",
  deliversTo: HIGHCRAG,
  stages: [
    { kind: "travel", lengthMs: 3000 },
    { kind: "fight", opponents: [{ type: "bandit", count: 1 }, { type: "wolf", count: 1, chancePercent: 50 }], timeLimitMs: 60_000 },
    { kind: "travel", lengthMs: 3000 },
    { kind: "fight", opponents: [{ type: "bandit", count: 1 }, { type: "wolf", count: 1, chancePercent: 50 }], timeLimitMs: 60_000 },
    { kind: "arrive" },
  ],
  pay: [],
  bonusXp: 0,
  items: 1,
};

/** The game's content with the tests' caravan in it. */
export const CARAVAN_CONTENT = contentWithJob(CARAVAN_JOB);

/**
 * The wolves job as it was before decision 0069, kept as the tests' own: a
 * travel, one fight of two wolves and the arrival. The engine's rules of a
 * retreat in a fight, of a travel, and of a fight a lone hero may or may not
 * hold are tested on it, apart from the content's job, which changed shape.
 */
export const TWO_WOLVES_JOB: Job = {
  id: "test-two-wolves",
  name: "Test two wolves",
  description: "Two wolves the engine's tests fight.",
  location: STARTING_LOCATION,
  stages: [
    { kind: "travel", lengthMs: 4000 },
    { kind: "fight", opponents: [{ type: "wolf", count: 2 }], timeLimitMs: 60_000 },
    { kind: "arrive" },
  ],
  pay: [{ material: "cloth", amount: 10 }],
  bonusXp: 10,
  items: 1,
};

/** The game's content with the tests' two wolves in it. */
export const TWO_WOLVES_CONTENT = contentWithJob(TWO_WOLVES_JOB);

/**
 * The pine logs job as it was before Issue-475, kept as the tests' own: a
 * travel, a gather of two trees, a fight of one wolf and the arrival. The
 * engine's rules of a gather carried into a fight, of a retreat among nodes
 * and of a gather's time limit are tested on it, apart from the content's
 * job, which changed shape.
 */
export const TREES_THEN_WOLF_JOB: Job = {
  id: "test-trees-then-wolf",
  name: "Test trees then wolf",
  description: "Two trees and a wolf the engine's tests meet.",
  location: STARTING_LOCATION,
  stages: [
    { kind: "travel", lengthMs: 4000 },
    { kind: "gather", opponents: [{ type: "tree", count: 2 }], timeLimitMs: 90_000 },
    { kind: "fight", opponents: [{ type: "wolf", count: 1 }], timeLimitMs: 60_000 },
    { kind: "arrive" },
  ],
  pay: [{ material: "cloth", amount: 3 }],
  bonusXp: 4,
  items: 1,
};

/** The game's content with the tests' trees and wolf in it. */
export const TREES_THEN_WOLF_CONTENT = contentWithJob(TREES_THEN_WOLF_JOB);
