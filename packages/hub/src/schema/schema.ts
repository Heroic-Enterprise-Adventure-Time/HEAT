import { constantCase, sumBy, uniq } from "es-toolkit";
import * as z from "zod/mini";

import {
  ADVENTURE_OUTCOMES,
  type AdventureSnapshot,
  CART_CAPACITY,
  CRAFT_TIERS,
  FACILITY_KINDS,
  HALL_CAPACITY,
  hallCapacity,
  type Job,
  jobOf,
  LARGEST_ITEM_CAP,
  location,
  MATERIALS,
  MAX_INPUT_LOG,
  MAX_PARTY,
  type Requirement,
  type Reward,
  type SnapshotHero,
  STAGE_ENDINGS,
  STAGE_KINDS,
  type StageResult,
  type TraitLevel,
  TRAITS,
  UNIT_TYPES,
  type UnitStats,
  UNLOCK_IDS,
  WAREHOUSE_CAPACITY,
  warehouseCapacity,
} from "@heat/engine";

import { buildFacility } from "../build.js";
import { callerId } from "../context.js";
import { type Crafted, craftRecipe } from "../craft.js";
import { type AdventureRecord, type Camp, campLevels, type Caravan, type CaravanRider, type EarnedUnlock, type Hero, type HeroOutcome, type Holding, type Player, type SettledResult } from "../db/repository.js";
import { ADVENTURE_STATUSES, HERO_STATUSES } from "../db/statuses.js";
import { discardAdventure } from "../discard.js";
import { jobOfAdventure, readAdventure, readOpenAdventure, readTimeline } from "../read.js";
import { type RecentAdventure, recentAdventuresAt, type RecentHero } from "../recent.js";
import { recruitHero } from "../recruit.js";
import {
  AdventureDiscarded,
  AdventureOpen,
  AdventureSettled,
  AdventureVerifiable,
  Conflict,
  EngineUpdated,
  HallFull,
  HallLevel,
  HeroAdventuring,
  HeroDead,
  HeroNotHere,
  HeroRetired,
  InsufficientResources,
  MaxLevel,
  type Refusal,
  Requires,
  type Shortfall,
  WarehouseFull,
} from "../refusals.js";
import { replaysOf } from "../replays.js";
import { retireHero } from "../retire.js";
import { heroesSeenAt, type Sighting } from "../seen.js";
import { startAdventure } from "../start.js";
import { MAX_ABILITY_ID, MAX_OVERRIDES, OVERRIDE_KINDS, type OverrideInput, PARTY_ORDERS, submitAdventure } from "../submit.js";
import { builder } from "./builder.js";

/**
 * The graph: a player's public id; their name, camps, heroes and the open
 * adventure behind the `self` scope; other players' heroes seen at a location, by
 * their public fields only; a settled adventure, with its result and its
 * timeline; the adventures recently completed at a location, by their public
 * fields only; a job's replays, its settled adventures; the deploy's version; joining, recruiting, retiring, building, crafting, and an
 * adventure started from the job board or a facility, submitted for verification and
 * settlement, or discarded when no deploy can verify it.
 *
 * The shape is docs/standards/graphql.md, rules 4 to 6: an id the hub issues is an ID, a
 * timestamp a DateTime, a set the engine closes an enum; a mutation takes
 * one input object and answers a result union, its success wrapping what it
 * changed and each refusal an object type implementing Error (Issue-155,
 * decision 0038). Its inputs carry their shape: a scalar where the type can
 * say it, a zod schema where it cannot (rules 4 and 14; decision 0039).
 */

// --- Enums: the engine's closed sets, their values in the API's UPPER_CASE,
// mapped onto the engine's own strings so that nothing else changes. ---

function enumOf<T extends string>(name: string, description: string, values: readonly T[]) {
  const named: Record<string, { value: T }> = Object.fromEntries(values.map((value) => [constantCase(value), { value }]));
  return builder.enumType(name, { description, values: named });
}

const UnitTypeRef = enumOf("UnitType", "The unit types, the engine's `UnitType`: what a hero is and what the hall recruits.", UNIT_TYPES);
const MaterialRef = enumOf("Material", "The resources, the engine's `Material`: there is no currency.", MATERIALS);
const TraitRef = enumOf(
  "Trait",
  "The traits a unit may carry, the engine's `Trait`, each named for its craft: a gathering trait is what a party must carry for an enemy's drop to fall to it, and a crafting trait, SMELTING or SMITHING, is what a hero must carry to craft a recipe that needs it.",
  TRAITS,
);
const FacilityKindRef = enumOf("FacilityKind", "A camp's own facilities, the engine's `FacilityKind`, those every camp has and those it may build.", FACILITY_KINDS);
const AdventureOutcomeRef = enumOf(
  "AdventureOutcome",
  "How an adventure ended, the engine's `AdventureOutcome`: complete; retreat, ordered or forced by a time limit; defeat, the whole party down.",
  ADVENTURE_OUTCOMES,
);
const CraftTierRef = enumOf("CraftTier", "What a play of a recipe's mini game came to, the engine's `CraftTier`: STANDARD for a craft nobody played, and for a play below the game's first threshold.", CRAFT_TIERS);
const StageKindRef = enumOf("StageKind", "What a stage of a job is, the engine's `StageKind`.", STAGE_KINDS);
const StageEndingRef = enumOf("StageEnding", "How a stage ended, the engine's `StageEnding`: DONE for travel, a beat and arrive; the rest are a battle's.", STAGE_ENDINGS);
const UnlockRef = enumOf(
  "Unlock",
  "The unlocks, the engine's `UnlockId`: what a player earns once and holds for good. The client reads each one's name, and the words said when it is earned, from the engine it loaded.",
  UNLOCK_IDS,
);

const HeroStatusRef = builder.enumType("HeroStatus", {
  description: "Alive or dead at the camp, or retired for good.",
  values: HERO_STATUSES,
});

const AdventureStatusRef = builder.enumType("AdventureStatus", {
  description: "Open while the player plays it; settled once the hub verified it and paid out; discarded when no deploy could verify it any more.",
  values: ADVENTURE_STATUSES,
});

// --- Object types. ---

const HoldingRef = builder.objectRef<Holding>("Holding").implement({
  description: "A camp's stock of one resource.",
  fields: (t) => ({
    material: t.expose("material", { type: MaterialRef }),
    balance: t.exposeInt("balance"),
  }),
});

const FacilityLevelRef = builder.objectRef<{ kind: (typeof FACILITY_KINDS)[number]; level: number }>("FacilityLevel").implement({
  description: "One of a camp's own facilities and its level.",
  fields: (t) => ({
    kind: t.expose("kind", { type: FacilityKindRef }),
    level: t.exposeInt("level"),
  }),
});

const CampRef = builder.objectRef<Camp>("Camp").implement({
  description: "One player's view of one location: their facilities, resources and heroes there.",
  fields: (t) => ({
    location: t.exposeID("location", { description: "The location's id in the static content." }),
    name: t.string({ resolve: (camp) => location(camp.location)?.name ?? camp.location }),
    hallLevel: t.exposeInt("hallLevel"),
    warehouseLevel: t.exposeInt("warehouseLevel"),
    heroCapacity: t.int({
      description: "Active heroes the heroes hall holds at its level.",
      resolve: (camp) => hallCapacity(camp.hallLevel),
    }),
    resourceCapacity: t.int({
      description: "Stock of each resource the warehouse holds at its level.",
      resolve: (camp) => warehouseCapacity(camp.warehouseLevel),
    }),
    activeHeroes: t.exposeInt("activeHeroes", { description: "Living and dead heroes; retired ones are not active." }),
    livingHeroes: t.exposeInt("livingHeroes"),
    holdings: t.expose("holdings", { type: [HoldingRef] }),
    facilities: t.field({
      type: [FacilityLevelRef],
      description: "Each of the camp's own facilities, those every camp has and those it may build, with its level: 0 for one not built.",
      resolve: (camp) => {
        const at = location(camp.location);
        const levels = campLevels(camp);
        return [...(at?.ownFacilities ?? []), ...(at?.buildableFacilities ?? [])].map((kind) => ({ kind, level: levels[kind] ?? 0 }));
      },
    }),
  }),
});

const HeroRef = builder.objectRef<Hero>("Hero").implement({
  description: "A hero, drawn by the hub at recruitment: its sprite set and name are never the client's choice.",
  fields: (t) => ({
    id: t.exposeID("id"),
    name: t.exposeString("name"),
    unitType: t.expose("unitType", { type: UnitTypeRef }),
    spriteSet: t.exposeString("spriteSet", { description: "The set's directory under art/heroes/." }),
    location: t.exposeID("location", { description: "The location's id in the static content." }),
    recruitedAt: t.expose("recruitedAt", { type: "DateTime" }),
    level: t.exposeInt("level"),
    xp: t.exposeInt("xp"),
    status: t.field({ type: HeroStatusRef, resolve: (hero) => hero.status }),
    retiredAt: t.expose("retiredAt", { type: "DateTime", nullable: true }),
  }),
});

const SeenHeroRef = builder.objectRef<Sighting>("SeenHero").implement({
  description: "Another player's hero seen at a location: its public fields only, and nothing that says whose it is (decision 0029).",
  fields: (t) => ({
    id: t.exposeID("heroId"),
    name: t.exposeString("name"),
    unitType: t.expose("unitType", { type: UnitTypeRef }),
    spriteSet: t.exposeString("spriteSet", { description: "The set's directory under art/heroes/." }),
    level: t.exposeInt("level"),
  }),
});

const JobRef = builder.objectRef<Job>("Job").implement({
  description: "A job a location posts, on its job board or at a facility, from the static content; the client reads its stages from the engine it loaded.",
  fields: (t) => ({
    id: t.exposeID("id"),
    name: t.exposeString("name"),
    description: t.exposeString("description"),
    location: t.exposeID("location", { description: "The location that posts it." }),
    facility: t.field({
      type: FacilityKindRef,
      nullable: true,
      description: "The own facility that posts it, which the camp must have built to start it; null for a job on the job board.",
      resolve: (job) => job.facility ?? null,
    }),
  }),
});

const TraitLevelRef = builder.objectRef<TraitLevel>("TraitLevel").implement({
  description: "One trait a unit carries, gathering or crafting, and its level in it, the engine's `TraitLevel`.",
  fields: (t) => ({
    trait: t.expose("trait", { type: TraitRef }),
    level: t.exposeInt("level", {
      description:
        "A whole number from 1. When an enemy goes down, the highest level of its drop's trait among the heroes standing says how much of the drop falls. A recipe is crafted by a hero who carries its trait at its level or above.",
    }),
  }),
});

const UnitStatsRef = builder.objectRef<UnitStats>("UnitStats").implement({
  description: "A unit's numbers in battle.",
  fields: (t) => ({
    maxHealth: t.exposeInt("maxHealth"),
    speed: t.exposeInt("speed", { description: "Turns per ten seconds." }),
    damage: t.exposeInt("damage"),
    traits: t.expose("traits", {
      type: [TraitLevelRef],
      description:
        "The unit's traits, gathering and crafting, one entry a trait at most; a trait with no entry is not carried, and a party with no carrier of a drop's trait gets none of that drop. No battle reads a crafting trait.",
    }),
  }),
});

const SnapshotHeroRef = builder.objectRef<SnapshotHero>("SnapshotHero").implement({
  description: "A hero as the adventure took it at the start: its effective numbers, frozen for the run.",
  fields: (t) => ({
    heroId: t.exposeID("heroId"),
    unitType: t.expose("unitType", { type: UnitTypeRef }),
    name: t.exposeString("name"),
    spriteSet: t.exposeString("spriteSet", { description: "The set's directory under art/heroes/." }),
    level: t.exposeInt("level"),
    stats: t.expose("stats", { type: UnitStatsRef }),
  }),
});

const SnapshotRef = builder.objectRef<AdventureSnapshot>("Snapshot").implement({
  description: "The frozen snapshot the hub issued at the start, the engine's AdventureSnapshot field for field: the party's effective numbers and the job by id (decision 0030).",
  fields: (t) => ({
    version: t.exposeString("version"),
    jobId: t.exposeID("jobId"),
    heroes: t.expose("heroes", { type: [SnapshotHeroRef] }),
    items: t.field({
      type: [RewardRef],
      description: "The items the party took, each resource once with how many of it, which the start debited from the camp and the battle adds the effects of (decision 0070). None for a party that took none, and for an adventure started before items.",
      resolve: (snapshot) => snapshot.items ?? [],
    }),
  }),
});

const RewardRef = builder.objectRef<Reward>("Reward").implement({
  description: "An amount of one resource.",
  fields: (t) => ({
    material: t.expose("material", { type: MaterialRef }),
    amount: t.exposeInt("amount"),
  }),
});

const CraftRef = builder.objectRef<Crafted>("Craft").implement({
  description:
    "A craft made (decision 0070): one batch of a recipe, by one hero, with the tier the hub played the request's log to and what its rolls added or upgraded. The caller's own, answered by the mutation that made it.",
  fields: (t) => ({
    id: t.id({ description: "The request's id, which names the craft.", resolve: ({ craft }) => craft.requestId }),
    location: t.id({ description: "The camp's location.", resolve: ({ craft }) => craft.location }),
    recipe: t.id({ description: "The recipe's id in the static content.", resolve: ({ craft }) => craft.recipe }),
    heroId: t.id({ description: "The hero who crafted.", resolve: ({ craft }) => craft.heroId }),
    count: t.int({ description: "How many of the recipe the batch was.", resolve: ({ craft }) => craft.count }),
    made: t.field({
      type: RewardRef,
      description:
        "What went into the camp's warehouse of the recipe's output. For a recipe whose roll adds one more: the standard result, all of it, since a craft is never cut short, and the bonus. For a recipe with an upgraded output: the units no roll upgraded, which is an amount of 0 when every unit was.",
      resolve: ({ craft }) => craft.made,
    }),
    upgraded: t.field({
      type: RewardRef,
      nullable: true,
      description:
        "What went into the camp's warehouse of the recipe's upgraded output, in place of as much of `made`: one unit for each roll won, while the warehouse had room for it. Null for a recipe with no upgraded output, and for a craft no roll upgraded a unit of.",
      resolve: ({ craft }) => craft.upgraded ?? null,
    }),
    tier: t.field({ type: CraftTierRef, description: "The tier of the play, which bought the odds of the rolls.", resolve: ({ craft }) => craft.tier }),
    bonus: t.field({
      type: "NonNegativeInt",
      description: "What the rolls won that went into the warehouse: how much of `made` they added, one for each roll won, up to the warehouse's cap; or, for a recipe with an upgraded output, the amount of `upgraded`.",
      resolve: ({ craft }) => craft.bonus,
    }),
    lost: t.field({
      type: "NonNegativeInt",
      description:
        "How much more the rolls won that the warehouse had no room for: turned away at its cap; or, for a recipe with an upgraded output, made as the standard output and counted in `made`, so nothing of it is gone.",
      resolve: ({ craft }) => craft.lost,
    }),
    madeAt: t.field({ type: "DateTime", resolve: ({ craft }) => craft.madeAt }),
    camp: t.field({ type: CampRef, description: "The camp as it is now, with what the craft took and made.", resolve: ({ camp }) => camp }),
  }),
});

const StageResultRef = builder.objectRef<StageResult>("StageResult").implement({
  description: "How one stage the party entered ended.",
  fields: (t) => ({
    stage: t.exposeInt("stage"),
    kind: t.expose("kind", { type: StageKindRef }),
    ended: t.expose("ended", { type: StageEndingRef }),
    startedAtMs: t.exposeInt("startedAtMs"),
    endedAtMs: t.exposeInt("endedAtMs"),
  }),
});

const HeroOutcomeRef = builder.objectRef<HeroOutcome>("HeroOutcome").implement({
  description: "One hero of the party at settlement.",
  fields: (t) => ({
    heroId: t.exposeID("heroId"),
    xpGained: t.exposeInt("xpGained"),
    xp: t.exposeInt("xp", { description: "The hero's XP after settlement." }),
    level: t.exposeInt("level", { description: "The hero's level after settlement." }),
    health: t.exposeInt("health", { description: "Health at the end of the adventure." }),
    dead: t.exposeBoolean("dead"),
  }),
});

const AdventureResultRef = builder.objectRef<SettledResult>("AdventureResult").implement({
  description: "What the hub's replay found and settlement wrote: how each stage ended, the rewards, what the warehouse took and what its cap lost, each hero's XP and fate, and the unlocks the run earned.",
  fields: (t) => ({
    unlocks: t.expose("unlocks", {
      type: [UnlockRef],
      description:
        "The unlocks the run earned, whether or not the player held them already: what the run did, and nothing of what the player held before. Which were new is the owner's alone to read, from me.unlocks, where each names the adventure that first earned it.",
    }),
    outcome: t.expose("outcome", { type: AdventureOutcomeRef }),
    endedAtMs: t.exposeInt("endedAtMs"),
    reachedStage: t.exposeInt("reachedStage"),
    stages: t.expose("stages", { type: [StageResultRef] }),
    rewards: t.expose("rewards", { type: [RewardRef], description: "What the run yielded." }),
    credited: t.expose("credited", { type: [RewardRef], description: "What went into the warehouse." }),
    lost: t.expose("lost", { type: [RewardRef], description: "What the warehouse's cap turned away." }),
    delivered: t.expose("delivered", {
      type: [RewardRef],
      description: "What a caravan's cargo put into the destination's warehouse. Empty for a job that delivers nothing, a cart that broke, a retreat or a defeat.",
    }),
    deliveryLost: t.expose("deliveryLost", { type: [RewardRef], description: "What the destination warehouse's cap turned away of a caravan's cargo." }),
    heroes: t.expose("heroes", { type: [HeroOutcomeRef] }),
  }),
});

const CaravanRiderRef = builder.objectRef<CaravanRider>("CaravanRider").implement({
  description: "A rider: a hero who rides a caravan's cart to stay at its destination and is not of its party, so the snapshot does not hold it.",
  fields: (t) => ({
    heroId: t.exposeID("heroId"),
    name: t.exposeString("name", { description: "The hero's name when the caravan set out." }),
  }),
});

const CaravanRef = builder.objectRef<Caravan>("Caravan").implement({
  description: "A caravan as it set out (decision 0059): where it delivers, what it carries, and who stays there on arrival.",
  fields: (t) => ({
    destination: t.exposeID("destination", { description: "The location the job delivers to." }),
    cargo: t.expose("cargo", { type: [RewardRef], description: "What the start took from the origin's warehouse, each resource once." }),
    staying: t.exposeIDList("staying", { description: "Everyone who stays at the destination if the caravan arrives: heroes of the party, and the riders." }),
    riders: t.expose("riders", { type: [CaravanRiderRef], description: "Those of `staying` who are not of the party, in its order. They do not fight, gain no XP, and are home alive if the caravan does not arrive." }),
  }),
});

const AdventureRef = builder.objectRef<AdventureRecord>("Adventure").implement({
  description: "An adventure as the hub issued it: what the client needs to play it with the seed, and once settled its result and its timeline.",
  fields: (t) => ({
    id: t.exposeID("adventureId"),
    seed: t.exposeString("seed"),
    startedAt: t.expose("startedAt", { type: "DateTime" }),
    settledAt: t.expose("settledAt", { type: "DateTime", nullable: true, description: "When the adventure settled. Null until it has." }),
    location: t.exposeID("location", { description: "The location's id in the static content." }),
    job: t.field({ type: JobRef, resolve: (adventure) => jobOfAdventure(adventure) }),
    snapshot: t.expose("snapshot", { type: SnapshotRef }),
    version: t.exposeString("version", { description: "The deploy that issued the adventure, and the only one that verifies it." }),
    status: t.field({ type: AdventureStatusRef, resolve: (adventure) => adventure.status }),
    result: t.field({ type: AdventureResultRef, nullable: true, resolve: (adventure) => adventure.result }),
    caravan: t.field({
      type: CaravanRef,
      nullable: true,
      description: "The caravan, on a job that delivers; null on any other. Read as the adventure is: by its player while it is open, by anyone once it is settled.",
      resolve: (adventure) => adventure.caravan,
    }),
    timeline: t.field({
      type: "JSON",
      nullable: true,
      description: "The timeline the hub's replay wrote at settlement, the engine's AdventureTimeline, display only: any version of the client plays it. Null until the adventure is settled. Read from the store once per adventure, so it is asked of the one adventure being played, not of each in a list.",
      resolve: (adventure, _args, ctx) => readTimeline(ctx.timelines, adventure),
    }),
  }),
});

const RecentAdventureHeroRef = builder.objectRef<RecentHero>("RecentAdventureHero").implement({
  description: "One hero of a recently completed adventure's party: its public fields only, with no id and nothing that says whose it is (decision 0050).",
  fields: (t) => ({
    name: t.exposeString("name"),
    unitType: t.expose("unitType", { type: UnitTypeRef }),
    spriteSet: t.exposeString("spriteSet", { description: "The set's directory under art/heroes/." }),
    level: t.exposeInt("level", { description: "The hero's level after settlement." }),
    died: t.exposeBoolean("died"),
  }),
});

const RecentAdventureRef = builder.objectRef<RecentAdventure>("RecentAdventure").implement({
  description: "An adventure settled at a location within the last week: its public line, and nothing that says whose it was (decision 0050). Its replay is adventure(id).",
  fields: (t) => ({
    id: t.exposeID("adventureId"),
    // The list leaves out an adventure whose job this version does not know (recent.ts).
    job: t.field({ type: JobRef, resolve: (recent) => jobOfAdventure(recent) }),
    outcome: t.expose("outcome", { type: AdventureOutcomeRef }),
    stages: t.expose("stages", { type: [StageResultRef], description: "How each stage the party entered ended." }),
    credited: t.expose("credited", { type: [RewardRef], description: "What went into the warehouse." }),
    party: t.expose("party", { type: [RecentAdventureHeroRef], description: "The party, in the order it set out." }),
    settledAt: t.expose("settledAt", { type: "DateTime" }),
  }),
});

const EarnedUnlockRef = builder.objectRef<EarnedUnlock>("EarnedUnlock").implement({
  description: "An unlock the player holds, as it was first earned. It is never taken away, and earning it again changes nothing here.",
  fields: (t) => ({
    unlock: t.expose("unlock", { type: UnlockRef }),
    earnedAt: t.expose("earnedAt", { type: "DateTime" }),
    adventureId: t.exposeID("adventureId", { description: "The adventure that first earned it, so an unlock in that adventure's result was new to the player, and one in a later result was not." }),
  }),
});

const PlayerRef = builder.objectRef<Player>("Player").implement({
  description: "A player: the id anyone may read, and the name, camps, heroes, unlocks and open adventure only the player may.",
  fields: (t) => ({
    id: t.exposeID("id"),
    name: t.exposeString("name", {
      nullable: true,
      description: "Private: the name the profile was made with, which is the player's id until a public name is decided. Null, with an error on this field, for anyone else.",
      authScopes: (player) => ({ self: player.id }),
    }),
    camps: t.field({
      type: [CampRef],
      nullable: true,
      description:
        "Private: only the player may read their own camps, one at the starting location and one at each location whose unlock they hold. Null, with an error on this field, for anyone else.",
      authScopes: (player) => ({ self: player.id }),
      resolve: (player, _args, ctx) => ctx.repo.camps(player.id),
    }),
    unlocks: t.field({
      type: [EarnedUnlockRef],
      nullable: true,
      description: "Private: only the player may read the unlocks they hold. Null, with an error on this field, for anyone else.",
      authScopes: (player) => ({ self: player.id }),
      resolve: (player, _args, ctx) => ctx.repo.unlocks(player.id),
    }),
    heroes: t.field({
      type: [HeroRef],
      nullable: true,
      description: "Private: only the player may read their own heroes.",
      authScopes: (player) => ({ self: player.id }),
      resolve: (player, _args, ctx) => ctx.repo.heroes(player.id),
    }),
    openAdventure: t.field({
      type: AdventureRef,
      nullable: true,
      authScopes: (player) => ({ self: player.id }),
      resolve: (player, _args, ctx) => readOpenAdventure(ctx.repo, player.id),
    }),
  }),
});

// --- The refusals, as data: an Error interface and one object type per
// refusal class (src/refusals.ts), shared by the unions that list them. ---

const ErrorInterface = builder.interfaceRef<Refusal>("Error").implement({
  description: "A refusal: the game's rule the request failed, in the player's words. Every refusal type implements it; the type's name says which rule, and its own fields say what the client needs.",
  fields: (t) => ({
    message: t.exposeString("message", { description: "In the player's words; the client may show it as it is." }),
  }),
});

const ShortfallRef = builder.objectRef<Shortfall>("Shortfall").implement({
  description: "One resource the camp is short of: what the thing costs and what the camp has.",
  fields: (t) => ({
    material: t.expose("material", { type: MaterialRef }),
    amount: t.exposeInt("amount", { description: "The amount the thing costs." }),
    balance: t.exposeInt("balance", { description: "The camp's balance." }),
  }),
});

const RequirementRef = builder.objectRef<Requirement>("Requirement").implement({
  description: "A facility the camp needs first, at this level or above.",
  fields: (t) => ({
    kind: t.expose("kind", { type: FacilityKindRef }),
    level: t.exposeInt("level"),
  }),
});

builder.objectType(HallLevel, {
  name: "HallLevel",
  description: "The unit type needs a higher heroes hall.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ level: t.exposeInt("hallLevel", { description: "The hall level the unit type needs." }) }),
});
builder.objectType(HallFull, {
  name: "HallFull",
  description: "The heroes hall holds no more active heroes at its level.",
  interfaces: [ErrorInterface],
});
builder.objectType(InsufficientResources, {
  name: "InsufficientResources",
  description: "The camp cannot pay for it.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ short: t.expose("short", { type: [ShortfallRef], description: "Each resource the camp is short of." }) }),
});
builder.objectType(MaxLevel, {
  name: "MaxLevel",
  description: "The facility is at its highest level at this location.",
  interfaces: [ErrorInterface],
});
builder.objectType(Requires, {
  name: "Requires",
  description: "Another facility is needed first.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ missing: t.expose("missing", { type: [RequirementRef], description: "Each facility and the level it needs." }) }),
});
builder.objectType(WarehouseFull, {
  name: "WarehouseFull",
  description: "What the craft makes does not fit under the warehouse's cap, and a craft is never cut short.",
  interfaces: [ErrorInterface],
  fields: (t) => ({
    material: t.expose("material", { type: MaterialRef, description: "The resource the craft makes." }),
    amount: t.exposeInt("amount", { description: "The amount the craft makes." }),
    room: t.exposeInt("room", { description: "The room the warehouse has for that resource." }),
  }),
});
builder.objectType(Conflict, {
  name: "Conflict",
  description: "The camp or the party changed while the request ran, and no rule explains the failure. Nothing was changed; try again.",
  interfaces: [ErrorInterface],
});
builder.objectType(AdventureOpen, {
  name: "AdventureOpen",
  description: "The player's one adventure is open (decision 0003).",
  interfaces: [ErrorInterface],
  fields: (t) => ({ adventureId: t.exposeID("adventureId", { description: "The open one, which the client reads from me.openAdventure." }) }),
});
builder.objectType(HeroDead, {
  name: "HeroDead",
  description: "A hero of the party is dead.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ heroId: t.exposeID("heroId", { description: "The hero the refusal is about." }) }),
});
builder.objectType(HeroRetired, {
  name: "HeroRetired",
  description: "A hero of the party has retired.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ heroId: t.exposeID("heroId", { description: "The hero the refusal is about." }) }),
});
builder.objectType(HeroNotHere, {
  name: "HeroNotHere",
  description: "A hero of the party is not at this camp.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ heroId: t.exposeID("heroId", { description: "The hero the refusal is about." }) }),
});
builder.objectType(HeroAdventuring, {
  name: "HeroAdventuring",
  description: "The hero is on an adventure: it can neither set out again nor retire until the adventure is settled.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ heroId: t.exposeID("heroId", { description: "The hero the refusal is about." }) }),
});
builder.objectType(AdventureDiscarded, {
  name: "AdventureDiscarded",
  description: "The adventure was discarded: no deploy could verify it, and nothing was credited.",
  interfaces: [ErrorInterface],
});
builder.objectType(AdventureSettled, {
  name: "AdventureSettled",
  description: "The adventure is settled, so it cannot be discarded.",
  interfaces: [ErrorInterface],
});
builder.objectType(EngineUpdated, {
  name: "EngineUpdated",
  description:
    "This deploy's engine is not the one that ran what the request brings, so it cannot verify it (decision 0030). An adventure another version issued: try /previous/graphql, and discard it when that deploy says the same. A craft's mini game played on a page of another version: nothing was crafted, and the page loads this version and plays again.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ version: t.exposeString("version", { description: "This deploy's version." }) }),
});
builder.objectType(AdventureVerifiable, {
  name: "AdventureVerifiable",
  description: "The adventure can still be submitted, so it is not discarded: a player who dislikes how a run is going finishes it.",
  interfaces: [ErrorInterface],
  fields: (t) => ({ version: t.exposeString("version", { description: "The version that issued the adventure and still verifies it." }) }),
});

/** The errors option of a mutation: its result union, its success type wrapping what it changed, and the refusals it lists. */
function answers(verb: string, changed: { field: string; what: string }, types: (new (...args: never[]) => Refusal)[]) {
  return {
    types,
    union: {
      name: `${verb}Result`,
      description: `What ${verb[0]?.toLowerCase() ?? ""}${verb.slice(1)} answers: ${verb}Success${types.length > 0 ? ", or one of the refusals the union lists, each an Error" : ", since nothing refuses it"}.`,
    },
    result: { name: `${verb}Success`, description: `The mutation did its work: ${changed.what}.` },
    dataField: { name: changed.field },
  };
}

// --- Inputs. ---

const OverrideInputRef = builder.inputRef<OverrideInput>("OverrideInput").implement({
  description: "One entry of the override log, as the engine kept it: a hero's forced action (UNIT, with unitId and abilityId) or a party order (PARTY, with order), stamped with the adventure's clock when it was taken up.",
  fields: (t) => ({
    kind: t.field({
      type: builder.enumType("OverrideKind", {
        description: "What a log entry is: a hero's forced action, or an order to the whole party.",
        values: OVERRIDE_KINDS,
      }),
      required: true,
    }),
    acceptedAtSimTime: t.field({ type: "NonNegativeInt", required: true, description: "Milliseconds on the adventure's clock." }),
    unitId: t.id({ description: "The hero, for a UNIT entry." }),
    abilityId: t.id({
      description: `The ability forced, for a UNIT entry: at most ${MAX_ABILITY_ID} characters.`,
      validate: z.string().check(z.maxLength(MAX_ABILITY_ID, `an ability id is at most ${MAX_ABILITY_ID} characters`)),
    }),
    order: t.field({
      type: builder.enumType("PartyOrder", {
        description: "The orders a party takes: press on into the next stage, or retreat home.",
        values: PARTY_ORDERS,
      }),
      description: "The order, for a PARTY entry.",
    }),
  }),
});

const RecruitHeroInput = builder.inputType("RecruitHeroInput", {
  description: "Where to recruit and what, and the request's id.",
  fields: (t) => ({
    location: t.id({ required: true, description: "The camp's location, whose heroes hall recruits." }),
    unitType: t.field({ type: UnitTypeRef, required: true, description: "A unit type on the location's recruitment list." }),
    requestId: t.field({
      type: "UUID",
      required: true,
      description: "A UUID the client makes, which becomes the hero's id; a repeat answers the hero already made.",
      // The scalar passes any case and a stray closing brace, and this value is a key: one
      // request has one spelling, or a repeat in another case would make a second hero.
      validate: z.uuid("a request id is a UUID").check(z.toLowerCase()),
    }),
  }),
});

const BuildFacilityInput = builder.inputType("BuildFacilityInput", {
  description: "Which facility to build at which camp, and the level being built.",
  fields: (t) => ({
    location: t.id({ required: true, description: "The camp's location." }),
    kind: t.field({ type: FacilityKindRef, required: true, description: "One of the camp's own facilities." }),
    level: t.field({ type: "PositiveInt", required: true, description: "The level being built: the next one. A level already built answers the camp and charges nothing." }),
  }),
});

/** What the warehouse at its highest level holds of a resource, the most any craft can make at once. */
const LARGEST_WAREHOUSE = Math.max(0, ...WAREHOUSE_CAPACITY);

const CraftRecipeInput = builder.inputType("CraftRecipeInput", {
  description: "Which recipe to craft, where, by whom and how many, the request's id, and what the player did in the recipe's mini game.",
  fields: (t) => ({
    requestId: t.field({
      type: "UUID",
      required: true,
      description: "A UUID the client makes, which names the craft and, in lower case, seeds its mini game; a repeat answers the craft already made.",
      // One spelling per request, as RecruitHeroInput's: the value is the record's key.
      validate: z.uuid("a request id is a UUID").check(z.toLowerCase()),
    }),
    location: t.id({ required: true, description: "The camp's location, whose facility offers the recipe." }),
    recipe: t.id({ required: true, description: "A recipe of the static content that a facility of the location offers and the player knows." }),
    // One spelling per hero, as the party's ids in StartAdventureInput: the value is the record's key.
    heroId: t.id({
      required: true,
      description: "One of the player's heroes at that camp, whose unit type carries the recipe's trait at its level.",
      validate: z.string().check(z.toLowerCase()),
    }),
    count: t.field({
      type: "PositiveInt",
      required: true,
      description: `How many to make at once: at most what the facility's level crafts in one batch, and never more than ${LARGEST_WAREHOUSE}, which the warehouse at its highest level holds of a resource.`,
      validate: z.number().check(z.maximum(LARGEST_WAREHOUSE, `a craft makes at most ${LARGEST_WAREHOUSE} at once`)),
    }),
    inputLog: t.field({
      type: ["NonNegativeInt"],
      required: true,
      description: `The input log of the recipe's mini game: the ticks at which the player pressed or let go, in order, the first a press. Empty for a craft nobody played, which is the standard tier. At most ${MAX_INPUT_LOG} entries.`,
      validate: z.array(z.number()).check(z.maxLength(MAX_INPUT_LOG, `a log holds at most ${MAX_INPUT_LOG} entries`)),
    }),
  }),
});

const RetireHeroInput = builder.inputType("RetireHeroInput", {
  description: "Which hero to retire.",
  fields: (t) => ({
    // One spelling per hero, as the party's ids in StartAdventureInput: the value is the record's key.
    heroId: t.id({ required: true, validate: z.string().check(z.toLowerCase()) }),
  }),
});

const PARTY_SIZE = `a party is 1 to ${MAX_PARTY} heroes`;

/** What the cart of the caravan hub at its highest level carries in all, the most any cargo can be (decision 0059). */
const LARGEST_CART = Math.max(0, ...CART_CAPACITY);

/** What the heroes hall at its highest level holds, the most who can stay at a caravan's destination, of the party or riding (Issue-391). */
const LARGEST_HALL = Math.max(0, ...HALL_CAPACITY);
const STAYING_SIZE = `at most ${LARGEST_HALL} heroes stay`;

const CargoInput = builder.inputType("CargoInput", {
  description: "An amount of one resource a caravan carries.",
  fields: (t) => ({
    material: t.field({ type: MaterialRef, required: true }),
    amount: t.field({ type: "PositiveInt", required: true }),
  }),
});

const ITEMS_SIZE = `a party takes at most ${LARGEST_ITEM_CAP} ${LARGEST_ITEM_CAP === 1 ? "item" : "items"}`;

const ItemInput = builder.inputType("ItemInput", {
  description: "An amount of one item a party takes on an adventure.",
  fields: (t) => ({
    material: t.field({ type: MaterialRef, required: true }),
    amount: t.field({ type: "PositiveInt", required: true }),
  }),
});

const StartAdventureInput = builder.inputType("StartAdventureInput", {
  description: "Which job to start, where, and with whom, and the request's id.",
  fields: (t) => ({
    requestId: t.field({
      type: "UUID",
      required: true,
      description: "A UUID the client makes, which becomes the adventure's id; a repeat answers the adventure already started.",
      // One spelling per request, as RecruitHeroInput's: the value is the record's key.
      validate: z.uuid("a request id is a UUID").check(z.toLowerCase()),
    }),
    location: t.id({ required: true, description: "The camp's location, which posts the job." }),
    jobId: t.id({ required: true, description: "A job the location posts, on its job board or at a facility the camp has built to the level the job needs." }),
    heroIds: t.idList({
      required: true,
      description: `The party: 1 to ${MAX_PARTY} of the player's living heroes at that camp, each once.`,
      validate: z.array(z.string().check(z.toLowerCase())).check(
        z.minLength(1, PARTY_SIZE),
        z.maxLength(MAX_PARTY, PARTY_SIZE),
        z.refine((ids) => uniq(ids).length === ids.length, "a hero is in the party twice"),
      ),
    }),
    cargo: t.field({
      type: [CargoInput],
      required: true,
      defaultValue: [],
      description: `What a caravan carries from the camp's warehouse, each resource at most once, at most ${LARGEST_CART} in all, which the cart of the caravan hub at its highest level carries; a hub below that level carries less, which the start refuses. Empty for a job that delivers nothing.`,
      validate: z.array(z.object({ material: z.string(), amount: z.number() })).check(
        z.refine((cargo) => uniq(cargo.map((c) => c.material)).length === cargo.length, "a resource is in the cargo twice"),
        z.refine((cargo) => sumBy(cargo, (c) => c.amount) <= LARGEST_CART, `a cart carries at most ${LARGEST_CART} in all`),
      ),
    }),
    items: t.field({
      type: [ItemInput],
      required: true,
      defaultValue: [],
      description: `The items the party takes from the camp's warehouse, each resource at most once, at most ${LARGEST_ITEM_CAP} in all, the most any job allows at any camp; a job that allows fewer refuses the start. They are used up however the run ends. Empty for a party that takes none.`,
      validate: z.array(z.object({ material: z.string(), amount: z.number() })).check(
        z.refine((items) => uniq(items.map((i) => i.material)).length === items.length, "an item is taken twice"),
        z.refine((items) => sumBy(items, (i) => i.amount) <= LARGEST_ITEM_CAP, ITEMS_SIZE),
      ),
    }),
    staying: t.idList({
      required: true,
      defaultValue: [],
      description: `The heroes who stay at a caravan's destination if it arrives, each once, at most ${LARGEST_HALL}, which the heroes hall at its highest level holds; a hall with fewer free slots refuses the start. One who is of the party fights and stays; one who is not is a rider, a living hero of the player's at that camp who rides in the cart. Empty for a job that delivers nothing.`,
      validate: z.array(z.string().check(z.toLowerCase())).check(
        z.maxLength(LARGEST_HALL, STAYING_SIZE),
        z.refine((ids) => uniq(ids).length === ids.length, "a hero stays twice"),
      ),
    }),
  }),
});

const SubmitAdventureInput = builder.inputType("SubmitAdventureInput", {
  description: "Which adventure to submit, with its override log.",
  fields: (t) => ({
    adventureId: t.id({ required: true }),
    overrides: t.field({
      type: [OverrideInputRef],
      required: true,
      description: `The override log, as the engine kept it; empty when the player forced nothing, and at most ${MAX_OVERRIDES} entries.`,
      validate: z.array(z.unknown()).check(z.maxLength(MAX_OVERRIDES, `a log holds at most ${MAX_OVERRIDES} entries`)),
    }),
  }),
});

const DiscardAdventureInput = builder.inputType("DiscardAdventureInput", {
  description: "Which adventure to discard.",
  fields: (t) => ({ adventureId: t.id({ required: true }) }),
});

// --- The roots. Every root field is nullable (graphql.md, rule 6), so one
// field's failure nulls that field and not the response. ---

/** A location of the static content, where a field does nothing else with the id (graphql.md, rule 14). */
const knownLocation = z.string().check(z.refine((id) => location(id) !== undefined, { error: ({ input }) => `no location ${String(input)}` }));
const KNOWN_LOCATION = "A location of the static content; any other id is refused.";
const postedJob = z.string().check(z.refine((id) => jobOf(id) !== undefined, { error: ({ input }) => `no job ${String(input)}` }));

builder.queryFields((t) => ({
  player: t.field({
    type: PlayerRef,
    nullable: true,
    description: "Public: any caller may look a player up by id, and reads only the id back, or null where the id has no profile, so it also says whether an id is a player's.",
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, ctx) => ctx.repo.getPlayer(args.id),
  }),
  me: t.field({
    type: PlayerRef,
    nullable: true,
    authScopes: { authenticated: true },
    description: "The signed-in player, or null before joinGame has made their profile.",
    resolve: (_root, _args, ctx) => ctx.repo.getPlayer(callerId(ctx)),
  }),
  version: t.string({
    nullable: true,
    description: "The deploy's version: the commit this route's deploy runs. /graphql answers the current deploy's, /previous/graphql the one before.",
    resolve: (_root, _args, ctx) => ctx.version,
  }),
  adventure: t.field({
    type: AdventureRef,
    nullable: true,
    authScopes: { authenticated: true },
    description: "An adventure by id: any settled one, for its replay; an open or discarded one only for its own player. Null otherwise.",
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, ctx) => readAdventure(ctx.repo, callerId(ctx), args.id),
  }),
  heroesSeenAt: t.field({
    type: [SeenHeroRef],
    nullable: true,
    authScopes: { authenticated: true },
    description: "A random few of other players' heroes seen at the location lately, never all of them and never the caller's own.",
    args: { location: t.arg.id({ required: true, description: KNOWN_LOCATION, validate: knownLocation }) },
    resolve: (_root, args, ctx) => heroesSeenAt(ctx.repo, callerId(ctx), args.location),
  }),
  recentAdventuresAt: t.field({
    type: [RecentAdventureRef],
    nullable: true,
    authScopes: { authenticated: true },
    description: "The adventures most recently settled at the location, newest first, at most 20 and none older than a week; the caller's own are among them like anyone's, and nothing says whose an adventure was.",
    args: { location: t.arg.id({ required: true, description: KNOWN_LOCATION, validate: knownLocation }) },
    resolve: (_root, args, ctx) => recentAdventuresAt(ctx.repo, args.location),
  }),
  replaysOf: t.field({
    type: [AdventureRef],
    nullable: true,
    authScopes: { authenticated: true },
    description: "The job's replays: its adventures most recently settled, newest first, at most 20, whatever their outcome and whoever's they were, which nothing says. One settled a moment ago may not be listed yet. A job this version does not post is refused.",
    args: { job: t.arg.id({ required: true, description: "A job of the static content; any other id is refused.", validate: postedJob }) },
    resolve: (_root, args, ctx) => replaysOf(ctx.repo, args.job),
  }),
}));

builder.mutationFields((t) => ({
  joinGame: t.field({
    type: PlayerRef,
    nullable: true,
    authScopes: { authenticated: true },
    description: "Makes the signed-in player's profile if they have none, named with their id, and answers it. Called by the client after every sign-in; a repeat changes nothing. Nothing refuses it.",
    errors: answers("JoinGame", { field: "player", what: "the player's profile, made or found" }, []),
    resolve: (_root, _args, ctx) => ctx.repo.joinPlayer(callerId(ctx)),
  }),
  recruitHero: t.field({
    type: HeroRef,
    nullable: true,
    authScopes: { authenticated: true },
    description:
      "Recruits a hero of the unit type at the heroes hall of the player's camp at the location, paid in resources from that camp's holdings; a villager is free when no hero at the camp is alive, where the location recruits one. The request id becomes the hero's id, so a repeat answers with the hero already made. Refused with HallLevel, HallFull, InsufficientResources or Conflict; a location the player has no camp at, a unit type the location does not recruit, or a request id reused for another location or unit type, is BAD_USER_INPUT.",
    errors: answers("RecruitHero", { field: "hero", what: "the hero recruited, or already made by this request" }, [HallLevel, HallFull, InsufficientResources, Conflict]),
    args: { input: t.arg({ type: RecruitHeroInput, required: true }) },
    resolve: (_root, { input }, ctx) => recruitHero(ctx.repo, callerId(ctx), input.location, input.unitType, input.requestId),
  }),
  buildFacility: t.field({
    type: CampRef,
    nullable: true,
    authScopes: { authenticated: true },
    description:
      "Builds the next level of one of the camp's own facilities, at once, paid in resources from the camp's holdings, and answers the camp. The client names the level it is building, so a repeat finds it built and is answered with the camp, charging nothing. Refused with MaxLevel, Requires, InsufficientResources or Conflict; a camp or facility the player has none of, or a level that is not the next, is BAD_USER_INPUT.",
    errors: answers("BuildFacility", { field: "camp", what: "the camp with the level built" }, [MaxLevel, Requires, InsufficientResources, Conflict]),
    args: { input: t.arg({ type: BuildFacilityInput, required: true }) },
    resolve: (_root, { input }, ctx) => buildFacility(ctx.repo, callerId(ctx), input.location, input.kind, input.level),
  }),
  craftRecipe: t.field({
    type: CraftRef,
    nullable: true,
    authScopes: { authenticated: true },
    description:
      "Crafts a batch of a recipe at the facility of the player's camp that offers it, by one of the player's heroes there, at once: what the batch takes leaves the camp's holdings and what it makes goes into them. The hub plays the input log again with the engine's core, seeded by the request's id, to a tier, and rolls once for each unit against the chance the recipe gives that tier at the hero's level of its trait; a roll won adds one more, up to the warehouse's cap, or, for a recipe with an upgraded output, makes that unit as the upgraded resource in place of the standard one, while the warehouse has room for it, and as the standard one after that. An empty log is the standard tier. The client names the request, so a repeat makes nothing, rolls nothing again and is answered with the craft already made, whatever log it brings; the request id with another location, recipe, hero or count is BAD_USER_INPUT. Refused with EngineUpdated when the log is not empty and the page that played it does not say this deploy's version in its heat-version header, Requires while the facility is not built to the level that crafts the count, HeroDead, HeroRetired, HeroNotHere or HeroAdventuring for the hero, InsufficientResources, WarehouseFull when the standard result does not fit under the warehouse's cap, or Conflict; a log that is no play of the recipe's game, a location the player has no camp at, a recipe the location does not offer or the player does not know, a count no level of the facility crafts at once, a hero that is not the player's or one whose unit type does not carry the recipe's trait at its level, is BAD_USER_INPUT.",
    errors: answers("CraftRecipe", { field: "craft", what: "the craft made, or already made by this request" }, [
      EngineUpdated,
      Requires,
      HeroDead,
      HeroRetired,
      HeroNotHere,
      HeroAdventuring,
      InsufficientResources,
      WarehouseFull,
      Conflict,
    ]),
    args: { input: t.arg({ type: CraftRecipeInput, required: true }) },
    resolve: (_root, { input }, ctx) => 
      craftRecipe(ctx.repo, callerId(ctx), input.requestId, input.location, input.recipe, input.heroId, input.count, {
        inputLog: input.inputLog,
        version: ctx.version,
        clientVersion: ctx.clientVersion,
      }),
  }),
  retireHero: t.field({
    type: HeroRef,
    nullable: true,
    authScopes: { authenticated: true },
    description:
      "Retires one of the player's heroes, alive or dead: permanent, and the hero stays on the record. It frees a slot in the heroes hall. A hero already retired is answered as it is. Refused with HeroAdventuring or Conflict; a hero that is not the player's is BAD_USER_INPUT.",
    errors: answers("RetireHero", { field: "hero", what: "the hero, retired" }, [HeroAdventuring, Conflict]),
    args: { input: t.arg({ type: RetireHeroInput, required: true }) },
    resolve: (_root, { input }, ctx) => retireHero(ctx.repo, callerId(ctx), input.heroId),
  }),
  startAdventure: t.field({
    type: AdventureRef,
    nullable: true,
    authScopes: { authenticated: true },
    description:
      `Starts a job the location posts, on its job board or at a facility the camp has built, with a party of 1 to ${MAX_PARTY} of the player's living heroes at that camp: issues the seed and the frozen snapshot, stamped with the deploy's version, and opens the player's one adventure. The client names the request, so a repeat finds the adventure it started and is answered with it as it is; the request id with another location, job or party is BAD_USER_INPUT. Refused with AdventureOpen while another is open, Requires while the facility that posts the job is not built, HeroDead, HeroRetired, HeroNotHere or HeroAdventuring for a hero of the party or a rider, or Conflict; a location the player has no camp at, a job the location does not post, a party of the wrong size or a hero that is not the player's is BAD_USER_INPUT. A caravan, a job that delivers, takes its cargo from the camp's warehouse and holds a slot in the destination's heroes hall for each hero who stays, and is also refused with InsufficientResources when the camp cannot pay the cargo and HallFull when the destination's hall has no room for everyone who stays. A hero who stays and is not of the party is a rider: it is checked as a hero of the party is, fights nothing, and is on the adventure until it settles. A destination the player has no camp at, a cargo the cart cannot carry, or a cargo or a hero who stays on a job that delivers nothing, is BAD_USER_INPUT, and so is the request id with another cargo or other heroes who stay.`,
    errors: answers("StartAdventure", { field: "adventure", what: "the adventure opened" }, [
      AdventureOpen,
      Requires,
      HeroDead,
      HeroRetired,
      HeroNotHere,
      HeroAdventuring,
      InsufficientResources,
      HallFull,
      Conflict,
    ]),
    args: { input: t.arg({ type: StartAdventureInput, required: true }) },
    resolve: (_root, { input }, ctx) =>
      startAdventure(ctx.repo, callerId(ctx), ctx.version, input.requestId, input.location, input.jobId, input.heroIds, { cargo: input.cargo, staying: input.staying }, input.items),
  }),
  submitAdventure: t.field({
    type: AdventureRef,
    nullable: true,
    authScopes: { authenticated: true },
    description:
      "Submits the caller's open adventure with its override log. The hub replays the log with the engine of the version that issued the adventure, stores the timeline, and settles: XP and levels, the rewards up to the warehouse's cap, the deaths, and the unlocks the run earned. A settled adventure answers as it is; nothing is paid twice. Refused with EngineUpdated when another version issued it, AdventureDiscarded, or Conflict; an adventure that is not the player's, or a malformed log, is BAD_USER_INPUT.",
    errors: answers("SubmitAdventure", { field: "adventure", what: "the adventure, settled, with its result" }, [EngineUpdated, AdventureDiscarded, Conflict]),
    args: { input: t.arg({ type: SubmitAdventureInput, required: true }) },
    resolve: (_root, { input }, ctx) => submitAdventure(ctx.repo, ctx.timelines, callerId(ctx), ctx.version, input.adventureId, input.overrides),
  }),
  discardAdventure: t.field({
    type: AdventureRef,
    nullable: true,
    authScopes: { authenticated: true },
    description:
      "Discards the caller's open adventure when no deploy can verify it any more: its party comes home and nothing is credited. A discarded adventure answers as it is. Refused with AdventureVerifiable while this deploy or the previous one could still verify it, AdventureSettled, or Conflict; an adventure that is not the player's is BAD_USER_INPUT.",
    errors: answers("DiscardAdventure", { field: "adventure", what: "the adventure, discarded" }, [AdventureVerifiable, AdventureSettled, Conflict]),
    args: { input: t.arg({ type: DiscardAdventureInput, required: true }) },
    resolve: (_root, { input }, ctx) =>
      discardAdventure(ctx.repo, callerId(ctx), { current: ctx.version, previous: ctx.previousVersion }, input.adventureId),
  }),
}));

export const schema = builder.toSchema();
