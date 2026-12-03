import { randomUUID } from "node:crypto";

import { type DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { range } from "es-toolkit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  ADVENTURE_CONTENT,
  type AdventureContent,
  batchOf,
  bonusChance,
  CRAFT_TIERS,
  craftMakes,
  craftTakes,
  type FacilityKind,
  type Job,
  JOBS,
  LOCATIONS,
  type Material,
  must,
  type Recipe,
  recipeOf,
  RECIPES,
  SMELTING,
  STARTING_LOCATION,
  UNLOCK_IDS,
  warehouseCapacity,
} from "@heat/engine";

import { craftRecipe, type Play, rolled } from "../src/craft.js";
import { type Tables } from "../src/db/client.js";
import {
  AlreadyApplied,
  type Camp,
  CampChanged,
  craftCause,
  type Crafting,
  type EarnedUnlock,
  FacilityMissing,
  type Hero,
  HeroChanged,
  InsufficientBalance,
  LocationLocked,
  RecipeLocked,
  Repository,
  TransactionConflict,
} from "../src/db/repository.js";
import type { Random } from "../src/random.js";
import { Conflict, EngineUpdated, HeroAdventuring, HeroDead, HeroNotHere, HeroRetired, InsufficientResources, Requires, WarehouseFull } from "../src/refusals.js";
import { retireHero } from "../src/retire.js";
import { startAdventure } from "../src/start.js";
import { cappedCredits, SETTLE_ATTEMPTS, submitAdventure } from "../src/submit.js";
import { MemoryTimelines } from "../src/timelines.js";
import { alterHero, balances as balancesAt, build, connected, ledgerItems, player, putOld, putParty, putUnlock, startOwnJob, stock as stockAt, storedItem, whole } from "./data.js";
import { playerKeys } from "./keys.js";
import { smeltingLog, smithingLog } from "./plays.js";
import { cancelled, everyInterleaving, type Race, winnerBefore } from "./race.js";
import { BAD_USER_INPUT, refusal } from "./refusal.js";
import { seedWhere } from "./seeds.js";
import { PREVIOUS_VERSION, VERSION as version } from "./versions.js";

/**
 * Crafting against DynamoDB Local (decision 0070, Issue-490): a craft and a
 * batch, each refusal by the verb's read and by the transaction's own
 * condition, a repeated request answered once, and the races, two crafts for
 * one balance and a craft with a settlement for the warehouse's room. Then
 * the play (Issue-491): the tier the hub plays a log to, the rolls it buys,
 * each a draw the test sets (graphql.md, rule 25), and the log and the page
 * the hub refuses.
 *
 * Every craft above the play's own tests is one nobody played, by the page
 * of this deploy: an empty log is standard, and a miner's standard chance is
 * none, so what those crafts make is the standard result whatever is drawn.
 *
 * The forge has one level and no recipe needs a discovery yet. A batch that
 * needs a higher level is asked of the transaction directly, and a recipe
 * that needs an unlock is crafted with a lookup of the test's own, as a test
 * passes a time (graphql.md, rule 27).
 */

let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;

beforeAll(() => {
  ({ db, tables, repo } = connected());
});

afterEach(() => {
  vi.restoreAllMocks();
});

const at = STARTING_LOCATION;
const SMELT = RECIPES["smelt-copper"];
const ORE = must(SMELT.takes[0], "what smelting takes");
const INGOTS = SMELT.makes.material;
const cap = warehouseCapacity(1);
const most = batchOf(SMELT.facility, SMELT.facilityLevel);
const highcrag = must(LOCATIONS.find((l) => l.unlock !== undefined), "a location that needs an unlock");
const road = must(highcrag.unlock, "its unlock");

const stock = (p: string, holdings: Partial<Record<Material, number>>) => stockAt(repo, p, at, holdings);
const balances = (p: string) => balancesAt(repo, p, at);
const ledger = (p: string) => ledgerItems(db, tables.player, p, "LEDGER#craft-");
const craftRecord = (p: string, requestId: string) => storedItem(db, tables.player, playerKeys.craft(p, requestId));
const UNPLAYED: Play = { inputLog: [], version, clientVersion: version };
const smelt = (r: Repository, p: string, hero: Hero, count = 1, requestId: string = randomUUID(), now?: Date) => craftRecipe(r, p, requestId, at, SMELT.id, hero.id, count, UNPLAYED, now);

/** A player with a miner at Millbrook, the forge built and this stock; the build leaves none of what it cost. */
async function smith(holdings: Partial<Record<Material, number>> = {}): Promise<{ p: string; miner: Hero }> {
  const p = player();
  const [miner] = await putParty(db, tables, p, ["miner"], at);
  await build(repo, p, at, SMELT.facility);
  await stock(p, { "pine-logs": 0, [ORE.material]: 0, ...holdings });
  return { p, miner: must(miner, "the miner") };
}

/** A facility's item put past the repository, where no verb could build it. */
async function putFacility(p: string, location: string, kind: FacilityKind, level: number): Promise<void> {
  await db.send(new PutCommand({ TableName: tables.player, Item: whole("facility", { ...playerKeys.facility(p, location, kind), playerId: p, location, kind, level }) }));
}

/** What the verb hands the transaction for a batch of smelting, from the camp as read. */
function crafting(camp: Camp, hero: Pick<Hero, "id" | "unitType">, count = 1, over: Partial<Crafting> = {}): Crafting {
  const [makes] = cappedCredits([craftMakes(SMELT, count)], camp);
  return {
    requestId: randomUUID(),
    recipe: SMELT.id,
    count,
    hero,
    needs: { kind: SMELT.facility, level: SMELT.facilityLevel },
    takes: craftTakes(SMELT, count),
    standard: craftMakes(SMELT, count).amount,
    makes: must(makes, "what the batch makes"),
    bonus: 0,
    lost: 0,
    tier: "standard",
    ...over,
  };
}

/** Nothing of a craft was written: no record under the request, no entry in the ledger. */
async function nothingCrafted(p: string, requestId?: string): Promise<void> {
  expect(await ledger(p)).toEqual([]);
  if (requestId !== undefined) expect(await craftRecord(p, requestId)).toBeUndefined();
}

describe("craftRecipe: a craft", () => {
  it("smelts 5 copper ore into 1 copper ingot, with the craft's record and one ledger entry per resource", async () => {
    const { p, miner } = await smith({ "copper-ore": 12 });
    const requestId = randomUUID();
    const now = new Date("2026-11-30T12:00:00.000Z");
    const made = await smelt(repo, p, miner, 1, requestId, now);

    const craft = { requestId, location: at, recipe: SMELT.id, heroId: miner.id, count: 1, made: { material: INGOTS, amount: 1 }, madeAt: now.toISOString(), tier: "standard", bonus: 0, lost: 0 };
    expect(made.craft).toEqual(craft);
    expect(made.camp).toEqual(await repo.camp(p, at));
    expect(await balances(p)).toMatchObject({ "copper-ore": 7, "copper-ingots": 1 });
    expect(await craftRecord(p, requestId)).toEqual({ ...playerKeys.craft(p, requestId), playerId: p, ...craft, __edb_e__: "craft", __edb_v__: "1" });
    expect((await ledger(p)).map((e) => [e["SK"], e["material"], e["delta"]]).sort()).toEqual([
      [`LEDGER#${craftCause(requestId)}#credit#copper-ingots`, "copper-ingots", 1],
      [`LEDGER#${craftCause(requestId)}#debit#copper-ore`, "copper-ore", -5],
    ]);
    // Nothing marks the hero, and a craft gives no XP.
    expect(await repo.getHero(p, miner.id)).toEqual(miner);
  });

  it("makes a batch at once: as many as the forge's level crafts, each resource debited and credited once", async () => {
    const { p, miner } = await smith({ "copper-ore": 30 });
    const requestId = randomUUID();
    const made = await smelt(repo, p, miner, most, requestId);
    expect(made.craft).toMatchObject({ count: most, made: { material: INGOTS, amount: most } });
    expect(await balances(p)).toMatchObject({ "copper-ore": 30 - ORE.amount * most, "copper-ingots": most });
    expect((await ledger(p)).map((e) => e["delta"]).sort()).toEqual([-ORE.amount * most, most].sort());
  });

  it("fills the warehouse exactly, and crafts onto ingots the camp already has", async () => {
    const { p, miner } = await smith({ "copper-ore": 10, "copper-ingots": cap - 2 });
    await smelt(repo, p, miner, 2);
    expect(await balances(p)).toMatchObject({ "copper-ore": 0, "copper-ingots": cap });
  });

  it("crafts at the facility of a camp whose warehouse was raised, under that level's cap", async () => {
    const { p, miner } = await smith();
    await build(repo, p, at, "warehouse", 2);
    await stock(p, { "copper-ore": 5, "copper-ingots": cap });
    await smelt(repo, p, miner);
    expect(await balances(p)).toMatchObject({ "copper-ingots": cap + 1 });
  });

  it("takes copper ore stored under its old id too, folding it (decision 0068)", async () => {
    const { p, miner } = await smith({ "copper-ore": 2 });
    await putOld(db, tables.player, p, at, { ore: 8 });
    await smelt(repo, p, miner, 2);
    expect(await balances(p)).toMatchObject({ "copper-ore": 0, "copper-ingots": 2 });
    expect(await storedItem(db, tables.player, playerKeys.holding(p, at, "ore"))).toBeUndefined();
  });
});

describe("craftRecipe: refused by its read, before any transaction", () => {
  /** The refusal of a craft that must not reach the repository's transaction, and has written nothing. */
  async function refusedByRead(p: string, craft: (requestId: string) => Promise<unknown>): Promise<unknown> {
    const transaction = vi.spyOn(Repository.prototype, "craft");
    const requestId = randomUUID();
    const before = await balances(p);
    const refused = await refusal(craft(requestId));
    expect(refused).toBeDefined();
    expect(transaction).not.toHaveBeenCalled();
    expect(await balances(p)).toEqual(before);
    await nothingCrafted(p, requestId);
    return refused;
  }

  it("with Requires, while the camp has no forge", async () => {
    const p = player();
    const [miner] = await putParty(db, tables, p, ["miner"], at);
    await stock(p, { "copper-ore": 50 });
    const refused = await refusedByRead(p, (id) => smelt(repo, p, must(miner, "the miner"), 1, id));
    expect(refused).toBeInstanceOf(Requires);
    expect(refused).toMatchObject({ message: "Smelt copper needs a level 1 forge first.", missing: [{ kind: "forge", level: 1 }] });
  });

  it("with the hero's own refusal: dead, retired, at another camp, on an adventure", async () => {
    const dead = await smith({ "copper-ore": 50 });
    await alterHero(db, tables.player, dead.p, dead.miner.id, { status: "DEAD" });
    const isDead = await refusedByRead(dead.p, (id) => smelt(repo, dead.p, dead.miner, 1, id));
    expect(isDead).toBeInstanceOf(HeroDead);
    expect(isDead).toMatchObject({ heroId: dead.miner.id });

    const retired = await smith({ "copper-ore": 50 });
    await retireHero(repo, retired.p, retired.miner.id);
    expect(await refusedByRead(retired.p, (id) => smelt(repo, retired.p, retired.miner, 1, id))).toBeInstanceOf(HeroRetired);

    const away = await smith({ "copper-ore": 50 });
    await alterHero(db, tables.player, away.p, away.miner.id, { location: highcrag.id });
    expect(await refusedByRead(away.p, (id) => smelt(repo, away.p, away.miner, 1, id))).toBeInstanceOf(HeroNotHere);

    const out = await smith({ "copper-ore": 50 });
    await startAdventure(repo, out.p, version, randomUUID(), at, "wolves-on-the-mill-road", [out.miner.id]);
    expect(await refusedByRead(out.p, (id) => smelt(repo, out.p, out.miner, 1, id))).toBeInstanceOf(HeroAdventuring);
  });

  it("as bad input, for a hero whose unit type does not smelt, another player's hero and no hero at all", async () => {
    const { p } = await smith({ "copper-ore": 50 });
    const [villager] = await putParty(db, tables, p, ["villager"], at);
    const noTrait = await refusedByRead(p, (id) => smelt(repo, p, must(villager, "the villager"), 1, id));
    expect(noTrait).toMatchObject({ ...BAD_USER_INPUT, message: "Hero 0 does not know smelting well enough for Smelt copper" });

    const theirs = await smith();
    expect(await refusedByRead(p, (id) => smelt(repo, p, theirs.miner, 1, id))).toMatchObject({ ...BAD_USER_INPUT, message: "not one of your heroes" });
    expect(await refusedByRead(p, (id) => craftRecipe(repo, p, id, at, SMELT.id, randomUUID(), 1, UNPLAYED))).toMatchObject(BAD_USER_INPUT);
  });

  it("with InsufficientResources, saying what the batch takes and what the camp has", async () => {
    const { p, miner } = await smith({ "copper-ore": 14 });
    const refused = await refusedByRead(p, (id) => smelt(repo, p, miner, 3, id));
    expect(refused).toBeInstanceOf(InsufficientResources);
    expect(refused).toMatchObject({ message: "3 of Smelt copper takes 15 copper ore, and the camp has 14.", short: [{ material: "copper-ore", amount: 15, balance: 14 }] });
  });

  it("with WarehouseFull, saying the room there is, since a craft is never cut short", async () => {
    const { p, miner } = await smith({ "copper-ore": 50, "copper-ingots": cap - 2 });
    const refused = await refusedByRead(p, (id) => smelt(repo, p, miner, 3, id));
    expect(refused).toBeInstanceOf(WarehouseFull);
    expect(refused).toMatchObject({ message: "The warehouse is short of room for copper ingots: this makes 3, and it has room for 2.", material: INGOTS, amount: 3, room: 2 });
  });

  it("for the forge before the hero, and the hero before the stock", async () => {
    const p = player();
    const [miner] = await putParty(db, tables, p, ["miner"], at);
    await alterHero(db, tables.player, p, must(miner, "the miner").id, { status: "DEAD" });
    expect(await refusedByRead(p, (id) => smelt(repo, p, must(miner, "the miner"), 1, id))).toBeInstanceOf(Requires);

    const broke = await smith();
    await alterHero(db, tables.player, broke.p, broke.miner.id, { status: "DEAD" });
    expect(await refusedByRead(broke.p, (id) => smelt(repo, broke.p, broke.miner, 1, id))).toBeInstanceOf(HeroDead);
  });

  it("as bad input, for a recipe the content does not have, one the location does not offer, and a count no forge makes at once", async () => {
    const { p, miner } = await smith({ "copper-ore": 100 });
    expect(await refusedByRead(p, (id) => craftRecipe(repo, p, id, at, "smelt-gold", miner.id, 1, UNPLAYED))).toMatchObject({ ...BAD_USER_INPUT, message: "Millbrook has no recipe smelt-gold of yours" });
    expect(await refusedByRead(p, (id) => smelt(repo, p, miner, most + 1, id))).toMatchObject({ ...BAD_USER_INPUT, message: `no forge makes ${most + 1} of Smelt copper at once` });

    // Highcrag builds no forge: its camp is the player's, and it has no recipe to offer.
    await putUnlock(db, tables.player, p, road);
    expect(await refusedByRead(p, (id) => craftRecipe(repo, p, id, highcrag.id, SMELT.id, miner.id, 1, UNPLAYED))).toMatchObject({
      ...BAD_USER_INPUT,
      message: `${highcrag.name} has no recipe ${SMELT.id} of yours`,
    });
  });

  it("as bad input, at a location the player has no camp at, as every verb that names one", async () => {
    const { p, miner } = await smith({ "copper-ore": 100 });
    expect(await refusedByRead(p, (id) => craftRecipe(repo, p, id, highcrag.id, SMELT.id, miner.id, 1, UNPLAYED))).toMatchObject({
      ...BAD_USER_INPUT,
      message: `there is no camp of yours at ${highcrag.id}`,
    });
    expect(await refusedByRead(p, (id) => craftRecipe(repo, p, id, "atlantis", SMELT.id, miner.id, 1, UNPLAYED))).toMatchObject(BAD_USER_INPUT);
  });
});

describe("the craft's transaction: each condition, against a camp or a hero read before it changed", () => {
  /** The failure of the transaction, which has written nothing. */
  async function refusedByWrite(p: string, camp: Camp, c: Crafting): Promise<unknown> {
    const before = await balances(p);
    const refused = await refusal(repo.craft(p, camp, c));
    expect(await balances(p)).toEqual(before);
    await nothingCrafted(p, c.requestId);
    return refused;
  }

  it("holds the forge: no craft at a camp with none, and none of a batch that needs a level above the one built", async () => {
    const p = player();
    const [miner] = await putParty(db, tables, p, ["miner"], at);
    await stock(p, { "copper-ore": 50 });
    expect(await refusedByWrite(p, await repo.camp(p, at), crafting(await repo.camp(p, at), must(miner, "the miner")))).toBeInstanceOf(FacilityMissing);

    const built = await smith({ "copper-ore": 50 });
    const camp = await repo.camp(built.p, at);
    expect(await refusedByWrite(built.p, camp, crafting(camp, built.miner, most, { needs: { kind: SMELT.facility, level: 2 } }))).toBeInstanceOf(FacilityMissing);
    // At a forge of the second level, put past the verbs, the same batch is crafted.
    await putFacility(built.p, at, SMELT.facility, 2);
    await repo.craft(built.p, camp, crafting(camp, built.miner, most, { needs: { kind: SMELT.facility, level: 2 } }));
    expect(await balances(built.p)).toMatchObject({ "copper-ingots": most });
  });

  it("holds the hero: alive, at the camp, on no adventure, and of the unit type read", async () => {
    const changes: readonly ((p: string, miner: Hero) => Promise<unknown>)[] = [
      (p, miner) => alterHero(db, tables.player, p, miner.id, { status: "DEAD" }),
      (p, miner) => retireHero(repo, p, miner.id),
      (p, miner) => alterHero(db, tables.player, p, miner.id, { location: highcrag.id }),
      (p, miner) => startAdventure(repo, p, version, randomUUID(), at, "wolves-on-the-mill-road", [miner.id]),
    ];
    for (const change of changes) {
      const { p, miner } = await smith({ "copper-ore": 50 });
      const camp = await repo.camp(p, at);
      await change(p, miner);
      expect(await refusedByWrite(p, camp, crafting(camp, miner))).toBeInstanceOf(HeroChanged);
    }
    // The unit type is what carries the trait: a craft that read another is not this hero's.
    const { p, miner } = await smith({ "copper-ore": 50 });
    const camp = await repo.camp(p, at);
    expect(await refusedByWrite(p, camp, crafting(camp, { id: miner.id, unitType: "villager" }))).toBeInstanceOf(HeroChanged);
    expect(await refusedByWrite(p, camp, crafting(camp, { id: randomUUID(), unitType: "miner" }))).toBeInstanceOf(HeroChanged);
  });

  it("holds each input's balance, against holdings read before another debit", async () => {
    const { p, miner } = await smith({ "copper-ore": 5 });
    const camp = await repo.camp(p, at);
    await repo.debit(p, at, "elsewhere", "copper-ore", 1);
    expect(await refusal(repo.craft(p, camp, crafting(camp, miner)))).toBeInstanceOf(InsufficientBalance);
    expect(await balances(p)).toMatchObject({ "copper-ore": 4 });
    await nothingCrafted(p);
  });

  it("holds the output's balance and the warehouse's level as read, so that the cap is never passed", async () => {
    const full = await smith({ "copper-ore": 50, "copper-ingots": cap - 1 });
    const camp = await repo.camp(full.p, at);
    await stock(full.p, { "copper-ingots": cap });
    expect(await refusedByWrite(full.p, camp, crafting(camp, full.miner))).toBeInstanceOf(CampChanged);

    const raised = await smith({ "copper-ore": 50 });
    const before = await repo.camp(raised.p, at);
    await build(repo, raised.p, at, "warehouse", 2);
    await stock(raised.p, { "copper-ore": 50 });
    expect(await refusedByWrite(raised.p, before, crafting(before, raised.miner))).toBeInstanceOf(CampChanged);
  });

  it("writes a craft's record once: the request id used again is AlreadyApplied, whatever else it asks", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const camp = await repo.camp(p, at);
    const first = crafting(camp, miner);
    await repo.craft(p, camp, first);
    const after = await repo.camp(p, at);
    expect(await refusal(repo.craft(p, after, crafting(after, miner, 2, { requestId: first.requestId })))).toBeInstanceOf(AlreadyApplied);
    expect(await balances(p)).toMatchObject({ "copper-ore": 45, "copper-ingots": 1 });
    expect(await ledger(p)).toHaveLength(2);
  });

  it("is never handed a craft the cap would cut short", async () => {
    const { p, miner } = await smith({ "copper-ore": 50, "copper-ingots": cap });
    const camp = await repo.camp(p, at);
    await expect(repo.craft(p, camp, crafting(camp, miner))).rejects.toBeInstanceOf(RangeError);
    await nothingCrafted(p);
  });

  it("holds the location's unlock, and the recipe's where it names one", async () => {
    // A camp at Highcrag that passes every other condition, put past the verbs, for a player who has not opened the road.
    const p = player();
    const [miner] = await putParty(db, tables, p, ["miner"], highcrag.id);
    await putFacility(p, highcrag.id, SMELT.facility, 1);
    await stockAt(repo, p, highcrag.id, { "copper-ore": 50 });
    const there = await repo.camp(p, highcrag.id);
    const locked = crafting(there, must(miner, "the miner"));
    expect(await refusal(repo.craft(p, there, locked))).toBeInstanceOf(LocationLocked);
    // A recipe that needs the same unlock checks its item once, as a transaction must.
    const discovered = crafting(there, must(miner, "the miner"), 1, { unlock: road });
    expect(await refusal(repo.craft(p, there, discovered))).toBeInstanceOf(LocationLocked);
    expect(await balancesAt(repo, p, highcrag.id)).toEqual({ "copper-ore": 50 });
    expect(await craftRecord(p, locked.requestId)).toBeUndefined();
    await putUnlock(db, tables.player, p, road);
    await repo.craft(p, there, discovered);
    expect(await balancesAt(repo, p, highcrag.id)).toEqual({ "copper-ore": 45, "copper-ingots": 1 });

    const home = await smith({ "copper-ore": 50 });
    const camp = await repo.camp(home.p, at);
    expect(await refusedByWrite(home.p, camp, crafting(camp, home.miner, 1, { unlock: road }))).toBeInstanceOf(RecipeLocked);
    await putUnlock(db, tables.player, home.p, road);
    await repo.craft(home.p, camp, crafting(camp, home.miner, 1, { unlock: road }));
    expect(await balances(home.p)).toMatchObject({ "copper-ingots": 1 });
  });
});

describe("craftRecipe: a recipe that needs a discovery", () => {
  // No recipe of the content names an unlock yet: this one is smelting, known only to a player who has opened the road.
  const discovered: Recipe = { ...SMELT, unlock: road };
  const recipes = (id: string) => (id === discovered.id ? discovered : recipeOf(id));
  const craftDiscovered = (r: Repository, p: string, hero: Hero, requestId: string = randomUUID()) => craftRecipe(r, p, requestId, at, discovered.id, hero.id, 1, UNPLAYED, undefined, undefined, recipes);

  /** A repository whose read says the player holds every unlock: what is left to refuse is the transaction's own condition. */
  function trusting(): Repository {
    return new (class extends Repository {
      override unlocks(): Promise<EarnedUnlock[]> {
        return Promise.resolve(UNLOCK_IDS.map((unlock) => ({ unlock, earnedAt: "2026-11-30T12:00:00.000Z", adventureId: "none" })));
      }
    })(db, tables);
  }

  it("is refused by its read as a recipe the camp does not have, before any transaction", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const transaction = vi.spyOn(Repository.prototype, "craft");
    expect(await refusal(craftDiscovered(repo, p, miner))).toMatchObject({ ...BAD_USER_INPUT, message: `Millbrook has no recipe ${discovered.id} of yours` });
    expect(transaction).not.toHaveBeenCalled();
    await nothingCrafted(p);
  });

  it("is refused by its transaction when the read is wrong, in the same words, and writes nothing", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const transaction = vi.spyOn(Repository.prototype, "craft");
    const requestId = randomUUID();
    expect(await refusal(craftDiscovered(trusting(), p, miner, requestId))).toMatchObject({ ...BAD_USER_INPUT, message: `Millbrook has no recipe ${discovered.id} of yours` });
    expect(transaction).toHaveBeenCalledTimes(1);
    await expect(transaction.mock.results[0]?.value).rejects.toBeInstanceOf(RecipeLocked);
    expect(await balances(p)).toMatchObject({ "copper-ore": 50 });
    await nothingCrafted(p, requestId);
  });

  it("is crafted once the unlock is held", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    await putUnlock(db, tables.player, p, road);
    await craftDiscovered(repo, p, miner);
    expect(await balances(p)).toMatchObject({ "copper-ore": 45, "copper-ingots": 1 });
  });

  it("reads and checks no unlock for a recipe that names none, at a location that needs none", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const send = vi.spyOn(db, "send");
    await smelt(repo, p, miner);
    const requests = send.mock.calls.map(([command]) => JSON.stringify(command.input));
    expect(requests.some((request) => request.includes("TransactItems"))).toBe(true);
    expect(requests.join()).not.toContain("UNLOCK#");
  });

  it("answers a location's unlock the transaction found missing as no camp there", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    vi.spyOn(Repository.prototype, "craft").mockRejectedValue(new LocationLocked("condition failed"));
    expect(await refusal(smelt(repo, p, miner))).toMatchObject({ ...BAD_USER_INPUT, message: `there is no camp of yours at ${at}` });
  });
});

describe("craftRecipe: a repeated request", () => {
  it("is answered with the craft already made, and makes nothing", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const requestId = randomUUID();
    const first = await smelt(repo, p, miner, 2, requestId, new Date("2026-11-30T12:00:00.000Z"));
    const again = await smelt(repo, p, miner, 2, requestId, new Date("2026-11-30T13:00:00.000Z"));
    expect(again).toEqual(first);
    expect(await balances(p)).toMatchObject({ "copper-ore": 40, "copper-ingots": 2 });
    expect(await ledger(p)).toHaveLength(2);
  });

  it("is answered with its craft whatever the camp has become: out of ore, full, or the hero dead", async () => {
    const { p, miner } = await smith({ "copper-ore": 5, "copper-ingots": cap - 1 });
    const requestId = randomUUID();
    const first = await smelt(repo, p, miner, 1, requestId);
    await alterHero(db, tables.player, p, miner.id, { status: "DEAD" });
    expect((await smelt(repo, p, miner, 1, requestId)).craft).toEqual(first.craft);
    // Another request is refused for what the camp now lacks.
    expect(await refusal(smelt(repo, p, miner))).toBeInstanceOf(HeroDead);
  });

  it("is refused as malformed when the request id comes again with another count, hero, recipe or location, and makes nothing", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const [other] = await putParty(db, tables, p, ["miner"], at);
    await putUnlock(db, tables.player, p, road);
    const requestId = randomUUID();
    await smelt(repo, p, miner, 1, requestId);
    const reused = { ...BAD_USER_INPUT, message: `request ${requestId} crafted something else` };
    expect(await refusal(smelt(repo, p, miner, 2, requestId))).toMatchObject(reused);
    expect(await refusal(smelt(repo, p, must(other, "another miner"), 1, requestId))).toMatchObject(reused);
    expect(await refusal(craftRecipe(repo, p, requestId, at, "smelt-gold", miner.id, 1, UNPLAYED))).toMatchObject(reused);
    expect(await refusal(craftRecipe(repo, p, requestId, highcrag.id, SMELT.id, miner.id, 1, UNPLAYED))).toMatchObject(reused);
    expect(await balances(p)).toMatchObject({ "copper-ore": 45, "copper-ingots": 1 });
    expect(await ledger(p)).toHaveLength(2);
  });

  it("crafts once for five concurrent requests, and answers each with the craft", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const requestId = randomUUID();
    const results = await Promise.all(range(5).map(() => smelt(repo, p, miner, 1, requestId)));
    const stored = await repo.craftApplied(p, requestId);
    expect(results.map((r) => r.craft)).toEqual(range(5).map(() => stored));
    expect(await balances(p)).toMatchObject({ "copper-ore": 45, "copper-ingots": 1 });
    expect(await ledger(p)).toHaveLength(2);
  });

  /** A craft raced by its own repeat on a camp that pays for one, the repeat committing as `race` places it: both are answered with the one craft. */
  function lostToItsRepeat(race: (k: number, winner: () => Promise<unknown>) => Race): Promise<number> {
    return everyInterleaving(async (k) => {
      const { p, miner } = await smith({ "copper-ore": 5 });
      const requestId = randomUUID();
      const late = race(k, () => smelt(repo, p, miner, 1, requestId));
      const lost = await smelt(late.repo, p, miner, 1, requestId);
      expect(lost.craft, `k=${k}`).toEqual(await repo.craftApplied(p, requestId));
      expect(await balances(p), `k=${k}`).toMatchObject({ "copper-ore": 0, "copper-ingots": 1 });
      expect(await ledger(p)).toHaveLength(2);
      return late.ran();
    });
  }

  it("answers a repeat that loses the race with the craft, wherever the other commits (graphql.md, rule 9)", async () => {
    // Before each of the record's read, the hero's, the camp's, the transaction and the camp read after it.
    expect(await lostToItsRepeat((k, winner) => winnerBefore(repo, k, winner))).toBe(5);
  });

  it("runs again when its repeat, still committing, cancels it, and answers the craft", async () => {
    // Before each of the next run's reads: the record's, the hero's, the camp's, and the record's again before the refusal.
    expect(await lostToItsRepeat((k, winner) => cancelled(repo, "craft", new TransactionConflict("conflict"), k, winner))).toBeGreaterThan(0);
  });
});

describe("craftRecipe: races", () => {
  /**
   * Two crafts of different requests on ore that pays for one, the other
   * placed by `place`: whichever writes first crafts, and the other is told
   * what is short.
   */
  function oneOfTwoCrafts(place: (k: number, winner: () => Promise<unknown>) => Race): Promise<number> {
    return everyInterleaving(async (k) => {
      const { p, miner } = await smith({ "copper-ore": 5 });
      const ids = { mine: randomUUID(), other: randomUUID() };
      let other: unknown;
      const late = place(k, async () => {
        other = await refusal(smelt(repo, p, miner, 1, ids.other));
      });
      const mine = await refusal(smelt(late.repo, p, miner, 1, ids.mine));
      if (!late.ran()) return false;
      const refused = [mine, other].filter((r) => r !== undefined);
      expect(refused, `k=${k}`).toHaveLength(1);
      expect(refused[0], `k=${k}`).toBeInstanceOf(InsufficientResources);
      expect(refused[0]).toMatchObject({ short: [{ material: "copper-ore", amount: 5, balance: 0 }] });
      expect(await balances(p), `k=${k}`).toMatchObject({ "copper-ore": 0, "copper-ingots": 1 });
      // Every entry in the ledger is the craft's that was made, and the refused one left no record.
      const [made, lost] = mine === undefined ? [ids.mine, ids.other] : [ids.other, ids.mine];
      expect((await ledger(p)).map((e) => String(e["SK"])).sort()).toEqual([`LEDGER#${craftCause(made)}#credit#copper-ingots`, `LEDGER#${craftCause(made)}#debit#copper-ore`]);
      expect(await craftRecord(p, lost)).toBeUndefined();
      return true;
    });
  }

  it("gives the ore of one craft to one of two, wherever the other commits, and tells the other what is short", async () => {
    // Before each of the record's read, the hero's, the camp's, the transaction and the camp read after it.
    expect(await oneOfTwoCrafts((k, winner) => winnerBefore(repo, k, winner))).toBe(5);
  });

  it("runs a craft again when another's, still committing, cancels it, and tells it what is short", async () => {
    expect(await oneOfTwoCrafts((k, winner) => cancelled(repo, "craft", new TransactionConflict("conflict"), k, winner))).toBeGreaterThan(0);
  });

  it("crafts for both of two concurrent requests the ore pays for, and never below nothing", async () => {
    const { p, miner } = await smith({ "copper-ore": 12 });
    const results = await Promise.allSettled(range(3).map(() => smelt(repo, p, miner)));
    const made = results.filter((r) => r.status === "fulfilled").length;
    expect(made).toBeGreaterThanOrEqual(1);
    expect(made).toBeLessThanOrEqual(2);
    expect(await balances(p)).toMatchObject({ "copper-ore": 12 - 5 * made, "copper-ingots": made });
    expect(await ledger(p)).toHaveLength(2 * made);
  });

  // A job of the test's own that pays an ingot, which no job of the content does: what a settlement credits is then
  // the resource a craft makes, and the two meet at the warehouse's cap. A lone fighter completes it.
  const ingotRun: Job = {
    ...JOBS["wolves-on-the-mill-road"],
    id: "ingots-off-the-mill-road",
    stages: [{ kind: "travel", lengthMs: 4000 }, { kind: "fight", opponents: [{ type: "wolf", count: 2 }], timeLimitMs: 60_000 }, { kind: "arrive" }],
    pay: [{ material: INGOTS, amount: 1 }],
  };
  const content: AdventureContent = { ...ADVENTURE_CONTENT, jobs: { ...ADVENTURE_CONTENT.jobs, [ingotRun.id]: ingotRun } };
  const SEED = seedWhere(ingotRun.id, ["fighter"], (result) => result.outcome === "complete" && result.dead.length === 0, content);

  /** A camp with room for one more ingot, ore for a craft, a miner at the forge and a fighter out on the run that pays an ingot. */
  async function oneIngotOfRoom(): Promise<{ p: string; miner: Hero; adventureId: string }> {
    const p = player();
    const [miner, fighter] = await putParty(db, tables, p, ["miner", "fighter"], at);
    await build(repo, p, at, SMELT.facility);
    await stock(p, { "pine-logs": 0, "copper-ore": 5, "copper-ingots": cap - 1 });
    const started = await startOwnJob(repo, p, at, ingotRun.id, [must(fighter, "the fighter")], SEED);
    return { p, miner: must(miner, "the miner"), adventureId: started.adventureId };
  }

  const settle = (r: Repository, p: string, adventureId: string) => submitAdventure(r, new MemoryTimelines(), p, version, adventureId, [], new Date(), content);

  it("refuses a craft the warehouse has no room for once a settlement has filled it, wherever the settlement commits", async () => {
    const races = await everyInterleaving(async (k) => {
      const { p, miner, adventureId } = await oneIngotOfRoom();
      const late = winnerBefore(repo, k, () => settle(repo, p, adventureId));
      const requestId = randomUUID();
      const refused = await refusal(smelt(late.repo, p, miner, 1, requestId));
      if (!late.ran()) return false;
      // Past the craft's own write the settlement finds the warehouse full instead, and the craft stands.
      const settled = must(await repo.getAdventure(adventureId), "the record").result;
      if (refused === undefined) {
        expect(settled?.lost, `k=${k}`).toContainEqual({ material: INGOTS, amount: 1 });
        expect(await craftRecord(p, requestId)).toBeDefined();
        expect(await balances(p)).toMatchObject({ "copper-ore": 0, "copper-ingots": cap });
      } else {
        expect(refused, `k=${k}`).toBeInstanceOf(WarehouseFull);
        expect(refused).toMatchObject({ material: INGOTS, amount: 1, room: 0 });
        expect(settled?.credited, `k=${k}`).toContainEqual({ material: INGOTS, amount: 1 });
        await nothingCrafted(p, requestId);
        expect(await balances(p)).toMatchObject({ "copper-ore": 5, "copper-ingots": cap });
      }
      return true;
    });
    // Before each of the record's read, the hero's, the camp's, the transaction and the camp read after it.
    expect(races).toBe(5);
  });

  it("turns away a settlement's ingot once a craft has filled the warehouse, wherever the craft commits, and says it is lost", async () => {
    const races = await everyInterleaving(async (k) => {
      const { p, miner, adventureId } = await oneIngotOfRoom();
      const late = winnerBefore(repo, k, () => refusal(smelt(repo, p, miner)));
      const settled = await settle(late.repo, p, adventureId);
      // The settlement's last calls come after its write: a craft that lands there is refused, and is not this test's.
      if (!late.ran() || settled.result?.lost.every((l) => l.material !== INGOTS)) return false;
      expect(settled.result?.lost, `k=${k}`).toContainEqual({ material: INGOTS, amount: 1 });
      expect(await balances(p), `k=${k}`).toMatchObject({ "copper-ore": 0, "copper-ingots": cap });
      return true;
    });
    expect(races).toBeGreaterThan(0);
  });

  it("answers Conflict when the camp moves on every attempt, and writes nothing", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const transaction = vi.spyOn(Repository.prototype, "craft").mockRejectedValue(new CampChanged("condition failed"));
    const refused = await refusal(smelt(repo, p, miner));
    expect(refused).toBeInstanceOf(Conflict);
    expect(refused).toMatchObject({ message: "the camp kept changing while crafting; nothing was crafted" });
    expect(transaction).toHaveBeenCalledTimes(SETTLE_ATTEMPTS);
    await nothingCrafted(p);
  });
});

describe("craftRecipe: the play, its tier and the rolls (Issue-491)", () => {
  /** A play as this deploy's own page sends it. */
  const played = (inputLog: readonly number[]): Play => ({ inputLog, version, clientVersion: version });

  /** A draw that answers these in turn, and fails the test that asks for one more. */
  function drawing(values: readonly number[]) {
    const left = [...values];
    return vi.fn<Random>(() => must(left.shift(), "a draw the test set"));
  }

  // Each row is rolled against by a miner, with a recipe of the test's own whose first row it is. That a level reads
  // its own row is the engine's test of `bonusChance`, and the blacksmith, who smelts at level 2, reads the second below.
  const ROWS = SMELT.bonus.map((_, row): ((id: string) => Recipe | undefined) => (id) => (id === SMELT.id ? { ...SMELT, bonus: SMELT.bonus.slice(row) } : recipeOf(id)));
  const perfect = bonusChance(SMELT, 1, "perfect");

  it.each(CRAFT_TIERS.flatMap((tier) => ROWS.map((_, row) => [tier, row + 1, row] as const)))("rolls a %s play against that tier's chance in row %i", async (tier, _level, row) => {
    const chance = must(SMELT.bonus[row], "the row")[tier];
    const { p, miner } = await smith({ "copper-ore": 10 });
    const requestId = randomUUID();
    // One draw just under the chance and one on it: the first is won wherever there is a chance at all, the second never.
    const random = drawing(chance === 0 ? [0, 99] : [chance - 1, chance]);
    const won = chance === 0 ? 0 : 1;
    const made = await craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 2, played(smeltingLog(requestId, tier)), undefined, random, ROWS[row]);
    expect(made.craft).toMatchObject({ tier, bonus: won, lost: 0, made: { material: INGOTS, amount: 2 + won } });
    expect(await balances(p)).toMatchObject({ "copper-ore": 0, "copper-ingots": 2 + won });
    expect(random.mock.calls).toEqual([[100], [100]]);
  });

  it("plays an empty log to standard, which rolls as any tier does where its row gives it a chance", async () => {
    const [first, second] = [await smith({ "copper-ore": 5 }), await smith({ "copper-ore": 5 })];
    const unplayed = await craftRecipe(repo, first.p, randomUUID(), at, SMELT.id, first.miner.id, 1, played([]), undefined, drawing([0]), ROWS[0]);
    expect(unplayed.craft).toMatchObject({ tier: "standard", bonus: 0, made: { amount: 1 } });
    const skilled = await craftRecipe(repo, second.p, randomUUID(), at, SMELT.id, second.miner.id, 1, played([]), undefined, drawing([0]), ROWS[1]);
    expect(skilled.craft).toMatchObject({ tier: "standard", bonus: 1, made: { amount: 2 } });
  });

  it("rolls once for each unit of a batch and adds one for each roll won, to the record, the warehouse and the ledger", async () => {
    const { p, miner } = await smith({ "copper-ore": ORE.amount * most });
    const requestId = randomUUID();
    // Every other unit's roll is won.
    const random = drawing(range(most).map((unit) => (unit % 2 === 0 ? perfect - 1 : perfect)));
    const won = Math.ceil(most / 2);
    const made = await craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, most, played(smeltingLog(requestId, "perfect")), undefined, random);

    expect(random.mock.calls).toEqual(range(most).map(() => [100]));
    expect(made.craft).toMatchObject({ count: most, tier: "perfect", bonus: won, lost: 0, made: { material: INGOTS, amount: most + won } });
    expect(await repo.craftApplied(p, requestId)).toEqual(made.craft);
    expect(await balances(p)).toMatchObject({ "copper-ore": 0, "copper-ingots": most + won });
    expect((await ledger(p)).find((e) => e["material"] === INGOTS)).toMatchObject({ delta: most + won, lost: 0 });
  });

  it("stops what the rolls add at the warehouse's cap, and says in the record and the ledger what was lost", async () => {
    // Room for four: the three the batch is sure to make, and one of the three its rolls win.
    const { p, miner } = await smith({ "copper-ore": 50, "copper-ingots": cap - 4 });
    const requestId = randomUUID();
    const made = await craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 3, played(smeltingLog(requestId, "perfect")), undefined, drawing([0, 0, 0]));
    expect(made.craft).toMatchObject({ tier: "perfect", bonus: 1, lost: 2, made: { material: INGOTS, amount: 4 } });
    expect(await balances(p)).toMatchObject({ "copper-ore": 35, "copper-ingots": cap });
    expect((await ledger(p)).find((e) => e["material"] === INGOTS)).toMatchObject({ delta: 4, lost: 2 });

    // A batch that fills the warehouse by itself is crafted, and all its rolls won are lost.
    await stock(p, { "copper-ingots": cap - 1 });
    const next = randomUUID();
    const filled = await craftRecipe(repo, p, next, at, SMELT.id, miner.id, 1, played(smeltingLog(next, "perfect")), undefined, drawing([0]));
    expect(filled.craft).toMatchObject({ bonus: 0, lost: 1, made: { amount: 1 } });
    expect(await balances(p)).toMatchObject({ "copper-ingots": cap });
  });

  it("answers a repeat with the craft and rolls nothing again, whatever log it brings and whatever page sends it", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const requestId = randomUUID();
    const log = smeltingLog(requestId, "perfect");
    const first = await craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 1, played(log), undefined, drawing([0]));
    expect(first.craft).toMatchObject({ tier: "perfect", bonus: 1 });

    const random = drawing([]);
    for (const play of [played(log), played([]), played(smeltingLog(requestId, "standard")), { inputLog: log, version, clientVersion: PREVIOUS_VERSION }]) {
      expect(await craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 1, play, undefined, random)).toEqual(first);
    }
    expect(random).not.toHaveBeenCalled();
    expect(await balances(p)).toMatchObject({ "copper-ore": 45, "copper-ingots": 2 });
    expect(await ledger(p)).toHaveLength(2);
  });

  it("draws once for a request, however often it reads the camp again", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const transaction = vi.spyOn(Repository.prototype, "craft").mockRejectedValueOnce(new CampChanged("condition failed"));
    const requestId = randomUUID();
    const random = drawing([0]);
    const made = await craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 1, played(smeltingLog(requestId, "perfect")), undefined, random);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(random).toHaveBeenCalledTimes(1);
    expect(made.craft).toMatchObject({ bonus: 1 });
  });

  it.each([
    ["a tick past the game's last", [SMELTING.ticks]],
    ["ticks out of order", [5, 4]],
    ["a tick twice", [7, 7]],
    ["more entries than the game has ticks", range(SMELTING.ticks + 1)],
  ])("refuses a log with %s as bad input, before any transaction", async (_what, inputLog) => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const transaction = vi.spyOn(Repository.prototype, "craft");
    const requestId = randomUUID();
    const random = drawing([]);
    expect(await refusal(craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 1, played(inputLog), undefined, random))).toMatchObject({ ...BAD_USER_INPUT, message: "the log is no play of smelting" });
    expect(transaction).not.toHaveBeenCalled();
    expect(random).not.toHaveBeenCalled();
    await nothingCrafted(p, requestId);
  });

  it("refuses a play from a page of another version, or of none, with EngineUpdated and this deploy's version, and writes nothing", async () => {
    const { p, miner } = await smith({ "copper-ore": 50 });
    const transaction = vi.spyOn(Repository.prototype, "craft");
    const requestId = randomUUID();
    const inputLog = smeltingLog(requestId, "perfect");
    for (const clientVersion of [PREVIOUS_VERSION, undefined]) {
      const refused = await refusal(craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 1, { inputLog, version, clientVersion }));
      expect(refused).toBeInstanceOf(EngineUpdated);
      expect(refused).toMatchObject({ version, message: "The game has been updated since this was played, so nothing was crafted." });
    }
    expect(transaction).not.toHaveBeenCalled();
    await nothingCrafted(p, requestId);

    // An empty log is no play, so no engine has to match: any page crafts at standard, as the stack test does.
    const made = await craftRecipe(repo, p, requestId, at, SMELT.id, miner.id, 1, { inputLog: [], version, clientVersion: undefined });
    expect(made.craft).toMatchObject({ tier: "standard", bonus: 0, lost: 0 });
  });

  it("reads a craft made before the mini game as standard with no bonus, and answers its repeat", async () => {
    const { p, miner } = await smith();
    const requestId = randomUUID();
    const old = { requestId, location: at, recipe: SMELT.id, heroId: miner.id, count: 1, made: { material: INGOTS, amount: 1 }, madeAt: "2026-11-30T12:00:00.000Z" };
    await db.send(new PutCommand({ TableName: tables.player, Item: whole("craft", { ...playerKeys.craft(p, requestId), playerId: p, ...old }) }));
    const read = { ...old, tier: "standard", bonus: 0, lost: 0 };
    expect(await repo.craftApplied(p, requestId)).toEqual(read);
    expect((await smelt(repo, p, miner, 1, requestId)).craft).toEqual(read);
  });
});

describe("craftRecipe: the upgraded output (Issue-492)", () => {
  const SWORD = RECIPES["forge-copper-sword"];
  const SWORDS = SWORD.makes.material;
  const FINE = must(SWORD.upgraded, "what a roll won makes of a copper sword");
  /** What five swords take, which is what the blacksmith's crafts at once. */
  const STOCKED = Object.fromEntries(craftTakes(SWORD, batchOf(SWORD.facility, SWORD.facilityLevel)).map(({ material, amount }) => [material, amount]));
  /** The chance an unplayed craft buys the blacksmith, who smiths at level 2: a draw below it is a roll won. */
  const chance = bonusChance(SWORD, 2, "standard");
  const [WON, NOT] = [chance - 1, chance];

  function drawing(values: readonly number[]) {
    const left = [...values];
    return vi.fn<Random>(() => must(left.shift(), "a draw the test set"));
  }

  /** A player with a blacksmith at Millbrook, the blacksmith's built, the forge before it, and this stock. */
  async function swordsmith(holdings: Partial<Record<Material, number>> = STOCKED): Promise<{ p: string; blacksmith: Hero }> {
    const p = player();
    const [blacksmith] = await putParty(db, tables, p, ["blacksmith"], at);
    await build(repo, p, at, SWORD.facility);
    await stock(p, { "pine-logs": 0, "copper-ore": 0, "copper-ingots": 0, ...holdings });
    return { p, blacksmith: must(blacksmith, "the blacksmith") };
  }

  const forge = (p: string, hero: Hero, count: number, draws: readonly number[], requestId: string = randomUUID(), play: Play = UNPLAYED) => {
    const random = drawing(draws);
    return { random, made: craftRecipe(repo, p, requestId, at, SWORD.id, hero.id, count, play, undefined, random) };
  };

  const credits = async (p: string): Promise<Record<string, unknown>> =>
    Object.fromEntries((await ledger(p)).filter((e) => String(e["SK"]).includes("#credit#")).map((e): [string, unknown] => [String(e["material"]), [e["delta"], e["lost"]]]));

  it("stands on a chance an unplayed craft buys the blacksmith, so that a draw decides it", () => {
    expect(chance).toBeGreaterThan(0);
    expect(chance).toBeLessThan(100);
  });

  it("makes a unit a fine sword for each roll won, as many units either way, each resource credited once under its own entry", async () => {
    const { p, blacksmith } = await swordsmith();
    const requestId = randomUUID();
    const { made, random } = forge(p, blacksmith, 5, [WON, NOT, WON, NOT, NOT], requestId);
    const { craft } = await made;

    expect(random.mock.calls).toEqual(range(5).map(() => [100]));
    expect(craft).toMatchObject({ count: 5, tier: "standard", made: { material: SWORDS, amount: 3 }, upgraded: { material: FINE, amount: 2 }, bonus: 2, lost: 0 });
    expect(await repo.craftApplied(p, requestId)).toEqual(craft);
    expect(await craftRecord(p, requestId)).toMatchObject({ made: { material: SWORDS, amount: 3 }, upgraded: { material: FINE, amount: 2 } });
    expect(await balances(p)).toMatchObject({ "copper-ingots": 0, "pine-logs": 0, [SWORDS]: 3, [FINE]: 2 });
    expect(await credits(p)).toEqual({ [SWORDS]: [3, 0], [FINE]: [2, 0] });
    expect(await ledger(p)).toHaveLength(SWORD.takes.length + 2);
  });

  it("makes every sword standard where no roll is won, with no upgraded output in the record and no entry for one", async () => {
    const { p, blacksmith } = await swordsmith();
    const requestId = randomUUID();
    const { craft } = await forge(p, blacksmith, 3, [NOT, 99, NOT], requestId).made;
    expect(craft).toMatchObject({ made: { material: SWORDS, amount: 3 }, bonus: 0, lost: 0 });
    expect(craft).not.toHaveProperty("upgraded");
    expect(await craftRecord(p, requestId)).not.toHaveProperty("upgraded");
    expect(await credits(p)).toEqual({ [SWORDS]: [3, 0] });
    expect((await balances(p))[FINE] ?? 0).toBe(0);
  });

  it("makes every sword a fine one where every roll is won: nothing of the standard sword, and its entry alone", async () => {
    const { p, blacksmith } = await swordsmith();
    const { craft } = await forge(p, blacksmith, 2, [WON, 0]).made;
    expect(craft).toMatchObject({ made: { material: SWORDS, amount: 0 }, upgraded: { material: FINE, amount: 2 }, bonus: 2, lost: 0 });
    expect(await credits(p)).toEqual({ [SWORDS]: [0, 0], [FINE]: [2, 0] });
    expect((await balances(p))[SWORDS] ?? 0).toBe(0);
    expect(await balances(p)).toMatchObject({ [FINE]: 2 });
  });

  it.each(CRAFT_TIERS)("rolls a %s play of the smithing game against that tier's chance in the blacksmith's row", async (tier) => {
    const bought = bonusChance(SWORD, 2, tier);
    const { p, blacksmith } = await swordsmith();
    const requestId = randomUUID();
    const play: Play = { inputLog: smithingLog(requestId, tier), version, clientVersion: version };
    // One draw just under the chance and one on it: the first is won, the second never.
    const { craft } = await forge(p, blacksmith, 2, [bought - 1, bought], requestId, play).made;
    expect(craft).toMatchObject({ tier, made: { material: SWORDS, amount: 1 }, upgraded: { material: FINE, amount: 1 }, bonus: 1, lost: 0 });
  });

  it("makes a sword standard where the warehouse has no room for a fine one, says how many in the record, and loses nothing", async () => {
    // Room for one fine sword, and all three rolls won.
    const { p, blacksmith } = await swordsmith({ ...STOCKED, [FINE]: cap - 1 });
    const { craft } = await forge(p, blacksmith, 3, [WON, WON, WON]).made;
    expect(craft).toMatchObject({ made: { material: SWORDS, amount: 2 }, upgraded: { material: FINE, amount: 1 }, bonus: 1, lost: 2 });
    expect(await balances(p)).toMatchObject({ [SWORDS]: 2, [FINE]: cap });
    expect(await credits(p)).toEqual({ [SWORDS]: [2, 0], [FINE]: [1, 0] });

    // With no room for one at all, every roll won is a standard sword, and nothing is written of a fine one.
    await stock(p, STOCKED);
    const next = randomUUID();
    const full = await forge(p, blacksmith, 2, [WON, WON], next).made;
    expect(full.craft).toMatchObject({ made: { material: SWORDS, amount: 2 }, bonus: 0, lost: 2 });
    expect(full.craft).not.toHaveProperty("upgraded");
    expect(await balances(p)).toMatchObject({ [SWORDS]: 4, [FINE]: cap });
    expect((await ledger(p)).filter((e) => String(e["SK"]).includes(next)).map((e) => e["material"])).not.toContain(FINE);
  });

  it("refuses a batch the warehouse has no room for as standard swords, whatever its rolls would have upgraded, before any draw", async () => {
    const { p, blacksmith } = await swordsmith({ ...STOCKED, [SWORDS]: cap - 1 });
    const transaction = vi.spyOn(Repository.prototype, "craft");
    const requestId = randomUUID();
    const { made, random } = forge(p, blacksmith, 2, [], requestId);
    const refused = await refusal(made);
    expect(refused).toBeInstanceOf(WarehouseFull);
    expect(refused).toMatchObject({ material: SWORDS, amount: 2, room: 1 });
    expect(random).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    await nothingCrafted(p, requestId);
  });

  it("answers a repeat with the craft, its upgraded output too, and rolls nothing again", async () => {
    const { p, blacksmith } = await swordsmith();
    const requestId = randomUUID();
    const first = await forge(p, blacksmith, 2, [WON, NOT], requestId).made;
    const again = forge(p, blacksmith, 2, [], requestId);
    expect(await again.made).toEqual(first);
    expect(again.random).not.toHaveBeenCalled();
    expect(await balances(p)).toMatchObject({ [SWORDS]: 1, [FINE]: 1 });
  });

  it("holds both credits to the balances read: a fine sword that arrives between the read and the write is a camp changed, and the next pass crafts", async () => {
    const { p, blacksmith } = await swordsmith();
    const camp = await repo.camp(p, at);
    await stock(p, { [FINE]: 1 });
    const stale = { ...rolled(SWORD, 2, 1, camp), requestId: randomUUID(), recipe: SWORD.id, count: 2, hero: blacksmith, needs: { kind: SWORD.facility, level: 1 }, takes: craftTakes(SWORD, 2), standard: 2, tier: "standard" as const };
    await expect(repo.craft(p, camp, stale)).rejects.toBeInstanceOf(CampChanged);
    await nothingCrafted(p, stale.requestId);
    const { craft } = await forge(p, blacksmith, 2, [WON, NOT]).made;
    expect(craft).toMatchObject({ upgraded: { material: FINE, amount: 1 } });
    expect(await balances(p)).toMatchObject({ [SWORDS]: 1, [FINE]: 2 });
  });

  it("refuses a miner, who does not smith, as bad input", async () => {
    const { p } = await swordsmith();
    const [miner] = await putParty(db, tables, p, ["miner"], at);
    const refused = await refusal(craftRecipe(repo, p, randomUUID(), at, SWORD.id, must(miner, "the miner").id, 1, UNPLAYED));
    expect(refused).toMatchObject({ ...BAD_USER_INPUT, message: expect.stringContaining("does not know smithing well enough for Forge a copper sword") as unknown });
  });

  it("lets the blacksmith smelt by the second row of smelting, which an unplayed craft gives a chance", async () => {
    const { p, blacksmith } = await swordsmith({ "copper-ore": 10 });
    const second = bonusChance(SMELT, 2, "standard");
    const random = drawing([second - 1, second]);
    const { craft } = await craftRecipe(repo, p, randomUUID(), at, SMELT.id, blacksmith.id, 2, UNPLAYED, undefined, random);
    // Smelting has no upgraded output: its roll won is one more ingot.
    expect(craft).toMatchObject({ tier: "standard", made: { material: INGOTS, amount: 3 }, bonus: 1, lost: 0 });
    expect(craft).not.toHaveProperty("upgraded");
  });
});

describe("rolled: what the rolls won make of a batch", () => {
  const SWORD = RECIPES["forge-copper-sword"];
  /** A recipe of the test's own that makes two of each unit, which no recipe of the game does yet. */
  const PAIRS: Recipe = { ...SWORD, makes: { ...SWORD.makes, amount: 2 } };
  const campWith = (holdings: Partial<Record<Material, number>>): Camp =>
    ({ warehouseLevel: 1, unfolded: [], holdings: Object.entries(holdings).map(([material, balance]) => ({ material, balance })) }) as unknown as Camp;

  it("upgrades whole units only, by the room the warehouse has for the upgraded output", () => {
    // Room for three fine swords is room for one unit of two.
    expect(rolled(PAIRS, 4, 3, campWith({ "fine-copper-swords": cap - 3 }))).toMatchObject({
      makes: { material: "copper-swords", credit: 6, lost: 0 },
      upgraded: { material: "fine-copper-swords", credit: 2, lost: 0, read: cap - 3 },
      bonus: 2,
      lost: 4,
    });
  });

  it("adds one for each roll won to a recipe with no upgraded output, up to the cap", () => {
    expect(rolled(SMELT, 3, 3, campWith({ "copper-ingots": cap - 4 }))).toEqual({ makes: { material: INGOTS, read: cap - 4, credit: 4, lost: 2, fold: undefined }, bonus: 1, lost: 2 });
  });
});

describe("the recipes, as the craft's transaction needs them", () => {
  // The transaction checks the facility's own item, which the hall and the warehouse do not have: their levels are the camp's.
  it("are offered by facilities a camp builds, each with an item of its own", () => {
    for (const recipe of Object.values(RECIPES)) expect(["heroes-hall", "warehouse"], recipe.id).not.toContain(recipe.facility);
  });
});
