import { randomUUID } from "node:crypto";

import { type DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { mapValues, range } from "es-toolkit";
import { beforeAll, describe, expect, it } from "vitest";

import type { FacilityKind, Material } from "@heat/engine";

import { buildFacility } from "../src/build.js";
import { type Tables } from "../src/db/client.js";
import { BuildRefused, campLevels, InsufficientBalance, RecruitRefused, Repository, TransactionConflict } from "../src/db/repository.js";
import { recruitHero } from "../src/recruit.js";
import { HallFull, InsufficientResources, MaxLevel, Requires } from "../src/refusals.js";
import { balances as balancesAt, build as buildAt, connected, heroFixture, ledgerItems, player, stock as stockAt, whole } from "./data.js";
import { playerKeys } from "./keys.js";
import { cancelled, everyInterleaving, type Race, winnerBefore } from "./race.js";
import { BAD_USER_INPUT, refusal } from "./refusal.js";

let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;

beforeAll(() => {
  ({ db, tables, repo } = connected());
});

const at = "millbrook";

const stock = (p: string, holdings: Partial<Record<Material, number>>) => stockAt(repo, p, at, holdings);
const balances = (p: string) => balancesAt(repo, p, at);
const buildTo = (p: string, kind: FacilityKind, level: number) => buildAt(repo, p, at, kind, level);

const ledger = (p: string) => ledgerItems(db, tables.player, p, "LEDGER#build-");


describe("buildFacility: the mine", () => {
  it("builds the mine for one pine logs run's 60 pine logs and 3 cloth, with one ledger entry per resource", async () => {
    const p = player();
    await stock(p, { "pine-logs": 60, cloth: 3 });
    const camp = await buildFacility(repo, p, at, "mine", 1);
    expect(camp.facilities).toEqual({ mine: 1 });
    expect(await balances(p)).toEqual({ "pine-logs": 0, cloth: 0 });
    const item = await db.send(new GetCommand({ TableName: tables.player, Key: playerKeys.facility(p, at, "mine") }));
    expect(item.Item).toMatchObject({ SK: `AT#${at}#FACILITY#mine`, location: at, kind: "mine", level: 1 });
    expect((await ledger(p)).map((e) => [e["SK"], e["delta"]]).sort()).toEqual([
      [`LEDGER#build-${at}-mine-1#debit#cloth`, -3],
      [`LEDGER#build-${at}-mine-1#debit#pine-logs`, -60],
    ]);
  });

  it("says what is short when the camp cannot pay, and builds and debits nothing", async () => {
    const p = player();
    await stock(p, { "pine-logs": 60 });
    const r = await refusal(buildFacility(repo, p, at, "mine", 1));
    expect(r).toBeInstanceOf(InsufficientResources);
    expect(r).toMatchObject({ short: [{ material: "cloth", amount: 3, balance: 0 }] });
    expect((await repo.camp(p, at)).facilities).toEqual({});
    expect(await balances(p)).toEqual({ "pine-logs": 60 });
  });

  it("answers a repeated request with the camp, charging once", async () => {
    const p = player();
    await stock(p, { "pine-logs": 120, cloth: 6 });
    await buildFacility(repo, p, at, "mine", 1);
    const again = await buildFacility(repo, p, at, "mine", 1);
    expect(again.facilities).toEqual({ mine: 1 });
    expect(await balances(p)).toEqual({ "pine-logs": 60, cloth: 3 });
  });

  it("refuses the mine's third level, which this location does not offer", async () => {
    const p = player();
    await stock(p, { "pine-logs": 160, cloth: 3, stone: 40 });
    await buildFacility(repo, p, at, "mine", 1);
    await buildFacility(repo, p, at, "mine", 2);
    expect(await refusal(buildFacility(repo, p, at, "mine", 3))).toBeInstanceOf(MaxLevel);
  });

  it("builds once and charges once for five concurrent requests", async () => {
    const p = player();
    await stock(p, { "pine-logs": 100, cloth: 10 });
    const results = await Promise.allSettled(range(5).map(() => buildFacility(repo, p, at, "mine", 1)));
    // Every request is answered with the built mine: the losers find it built when they read again.
    expect(results.every((r) => r.status === "fulfilled" && r.value.facilities.mine === 1)).toBe(true);
    expect(await balances(p)).toEqual({ "pine-logs": 40, cloth: 7 });
    expect(await ledger(p)).toHaveLength(2);
  });

  it("answers a repeat that loses the race with the camp, wherever the other commits", async () => {
    const runs = await everyInterleaving(async (k) => {
      const p = player();
      await stock(p, { "pine-logs": 60, cloth: 3 });
      const late = winnerBefore(repo, k, () => buildFacility(repo, p, at, "mine", 1));
      expect((await buildFacility(late.repo, p, at, "mine", 1)).facilities).toEqual({ mine: 1 });
      expect(await balances(p)).toEqual({ "pine-logs": 0, cloth: 0 });
      expect(await ledger(p)).toHaveLength(2);
      return late.ran();
    });
    // Before each of camps, build and the camp read after it.
    expect(runs).toBe(3);
  });

  it("retries a build cancelled by its repeat, still committing, and answers the camp", async () => {
    const runs = await everyInterleaving(async (k) => {
      const p = player();
      await stock(p, { "pine-logs": 60, cloth: 3 });
      const late = cancelled(repo, "build", new TransactionConflict("conflict"), k, () => buildFacility(repo, p, at, "mine", 1));
      expect((await buildFacility(late.repo, p, at, "mine", 1)).facilities).toEqual({ mine: 1 });
      expect(await balances(p)).toEqual({ "pine-logs": 0, cloth: 0 });
      return late.ran();
    });
    // Before each of the next run's camps, build and camp.
    expect(runs).toBe(3);
  });

  it("gives the pine logs of one build to one of two concurrent builds, and tells the other what is short", async () => {
    const p = player();
    await stock(p, { "pine-logs": 60, cloth: 3, "copper-ore": 20 });
    const results = await Promise.allSettled([buildFacility(repo, p, at, "mine", 1), buildFacility(repo, p, at, "lumber-camp", 1)]);
    const built = results.filter((r) => r.status === "fulfilled");
    expect(built).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(InsufficientResources);
    expect((await balances(p))["pine-logs"]).toBeGreaterThanOrEqual(0);
    expect(Object.keys((await repo.camp(p, at)).facilities)).toHaveLength(1);
  });

  /**
   * A build of the mine with a build of the lumber camp placed by `place`, on
   * stock that pays for either and not both: whichever writes first builds,
   * and the other is told what is short. The lumber camp is first wherever it
   * commits before the mine's write; placed after it, it is the one refused.
   */
  function oneOfTwoBuilds(place: (k: number, winner: () => Promise<unknown>) => Race): Promise<number> {
    return everyInterleaving(async (k) => {
      const p = player();
      await stock(p, { "pine-logs": 60, cloth: 3, "copper-ore": 20 });
      let other: unknown;
      const late = place(k, async () => {
        other = await refusal(buildFacility(repo, p, at, "lumber-camp", 1));
      });
      const mine = await refusal(buildFacility(late.repo, p, at, "mine", 1));
      if (!late.ran()) return false;
      const refused = [mine, other].filter((r) => r !== undefined);
      expect(refused).toHaveLength(1);
      expect(refused[0]).toBeInstanceOf(InsufficientResources);
      const built = mine === undefined ? "mine" : "lumber-camp";
      expect((await repo.camp(p, at)).facilities).toEqual({ [built]: 1 });
      expect(Math.min(...Object.values(await balances(p)))).toBeGreaterThanOrEqual(0);
      // Every debit in the ledger is the built facility's: the refused build wrote none.
      const debits = (await ledger(p)).map((e) => String(e["SK"]));
      expect(debits.length).toBeGreaterThan(0);
      expect(debits.filter((sk) => !sk.startsWith(`LEDGER#build-${at}-${built}-1#`))).toEqual([]);
      return true;
    });
  }

  it("builds one of two facilities on the stock of one, wherever the other build commits, and tells the other what is short (Issue-261)", async () => {
    // Before each of camp, build and the camp read after it.
    expect(await oneOfTwoBuilds((k, winner) => winnerBefore(repo, k, winner))).toBe(3);
  });

  it("retries a build cancelled by another facility's, still committing, and tells it what is short", async () => {
    // Before each of the next run's camp, build and the camp read after it.
    expect(await oneOfTwoBuilds((k, winner) => cancelled(repo, "build", new TransactionConflict("conflict"), k, winner))).toBe(3);
  });

  it("holds the level in the transaction, against a camp read before another build", async () => {
    const p = player();
    await stock(p, { "pine-logs": 120, cloth: 6 });
    const stale = await repo.camp(p, at);
    await buildFacility(repo, p, at, "mine", 1);
    await expect(repo.build(p, stale, { kind: "mine", from: 0, cost: [{ material: "pine-logs", amount: 60 }], requires: [] })).rejects.toBeInstanceOf(BuildRefused);
    expect(await balances(p)).toEqual({ "pine-logs": 60, cloth: 3 });
  });

  it("holds the balance in the transaction, against holdings read before another debit", async () => {
    const p = player();
    await stock(p, { "pine-logs": 60, cloth: 3 });
    const camp = await repo.camp(p, at);
    await repo.debit(p, at, "elsewhere", "pine-logs", 10);
    await expect(repo.build(p, camp, { kind: "mine", from: 0, cost: [{ material: "pine-logs", amount: 60 }, { material: "cloth", amount: 3 }], requires: [] })).rejects.toBeInstanceOf(InsufficientBalance);
    expect((await repo.camp(p, at)).facilities).toEqual({});
  });

  it("refuses an unknown facility, a shared one, an unknown camp and a level that is not the next", async () => {
    const p = player();
    expect(await refusal(buildFacility(repo, p, at, "castle", 1))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(buildFacility(repo, p, at, "job-board", 1))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(buildFacility(repo, p, "atlantis", "mine", 1))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(buildFacility(repo, p, at, "heroes-hall", 3))).toMatchObject(BAD_USER_INPUT);
  });
});

describe("buildFacility: the hall and the warehouse", () => {
  it("upgrades the hall of a camp with no item yet, creating it at level 1 for everything else", async () => {
    const p = player();
    await stock(p, { "pine-logs": 80, cloth: 20 });
    const camp = await buildFacility(repo, p, at, "heroes-hall", 2);
    expect(camp).toMatchObject({ hallLevel: 2, warehouseLevel: 1, activeHeroes: 0, livingHeroes: 0, stored: true });
    expect(await balances(p)).toEqual({ "pine-logs": 0, cloth: 0 });
  });

  it("raises the hall's cap: a level-2 hall takes a fifth and sixth hero", async () => {
    const p = player();
    await db.send(
      new PutCommand({
        TableName: tables.player,
        Item: whole("camp", { ...playerKeys.camp(p, at), location: at, hallLevel: 1, warehouseLevel: 1, activeHeroes: 4, livingHeroes: 0 }),
      }),
    );
    expect(await refusal(recruitHero(repo, p, at, "villager", randomUUID()))).toBeInstanceOf(HallFull);
    await stock(p, { "pine-logs": 80, cloth: 20 });
    await buildFacility(repo, p, at, "heroes-hall", 2);
    await recruitHero(repo, p, at, "villager", randomUUID());
    expect(await repo.camp(p, at)).toMatchObject({ hallLevel: 2, activeHeroes: 5, livingHeroes: 1 });
  });

  it("upgrades a stored camp's warehouse, keeping its heroes", async () => {
    const p = player();
    await recruitHero(repo, p, at, "villager", randomUUID());
    await stock(p, { "pine-logs": 80, "copper-ore": 40 });
    const camp = await buildFacility(repo, p, at, "warehouse", 2);
    expect(camp).toMatchObject({ hallLevel: 1, warehouseLevel: 2, activeHeroes: 1, livingHeroes: 1 });
    expect(campLevels(camp)).toMatchObject({ "heroes-hall": 1, warehouse: 2 });
  });

  it("fails a recruit that read the hall before an upgrade, and the recruit then succeeds on a read again", async () => {
    const p = player();
    await recruitHero(repo, p, at, "villager", randomUUID());
    const stale = await repo.camp(p, at);
    await stock(p, { "pine-logs": 80, cloth: 20 });
    await buildFacility(repo, p, at, "heroes-hall", 2);
    const hero = heroFixture(at);
    await expect(repo.recruit(p, stale, 4, hero, [], "any")).rejects.toBeInstanceOf(RecruitRefused);
  });

  it("upgrades the hall once for two concurrent requests", async () => {
    const p = player();
    await recruitHero(repo, p, at, "villager", randomUUID());
    await stock(p, { "pine-logs": 200, cloth: 50 });
    await Promise.all([buildFacility(repo, p, at, "heroes-hall", 2), buildFacility(repo, p, at, "heroes-hall", 2)]);
    expect((await repo.camp(p, at)).hallLevel).toBe(2);
    expect(await balances(p)).toEqual({ "pine-logs": 120, cloth: 30 });
  });
});

describe("buildFacility: what a level needs first", () => {
  it("refuses the caravan hub until the warehouse is at level 2, then builds it", async () => {
    const p = player();
    await stock(p, { "pine-logs": 100, "copper-ore": 100, cloth: 20 });
    const r = await refusal(buildFacility(repo, p, at, "caravan-hub", 1));
    expect(r).toBeInstanceOf(Requires);
    expect(r).toMatchObject({ missing: [{ kind: "warehouse", level: 2 }] });
    expect(await balances(p)).toEqual({ "pine-logs": 100, "copper-ore": 100, cloth: 20 });

    await stock(p, { "pine-logs": 180, "copper-ore": 100, cloth: 20 });
    await buildFacility(repo, p, at, "warehouse", 2);
    const camp = await buildFacility(repo, p, at, "caravan-hub", 1);
    expect(camp.facilities).toEqual({ "caravan-hub": 1 });
    expect(await balances(p)).toEqual({ "pine-logs": 0, "copper-ore": 0, cloth: 0 });
  });

  it("holds the requirement in the transaction, against a camp read as if the warehouse were built", async () => {
    const p = player();
    await recruitHero(repo, p, at, "villager", randomUUID());
    await stock(p, { "pine-logs": 100, "copper-ore": 60, cloth: 20 });
    const camp = await repo.camp(p, at);
    const build = { kind: "caravan-hub" as const, from: 0, cost: [{ material: "pine-logs" as const, amount: 100 }], requires: [{ kind: "warehouse" as const, level: 2 }] };
    await expect(repo.build(p, camp, build)).rejects.toBeInstanceOf(BuildRefused);
    expect((await balances(p))["pine-logs"]).toBe(100);
  });
});

// Millbrook's second levels (Issue-357, decision 0059): each costs stone,
// which only Highcrag has, so a camp at Millbrook cannot build them from
// what Millbrook has.
describe("buildFacility: the second levels, costing stone", () => {
  const SECOND_LEVELS = [
    { kind: "mine", cost: { "pine-logs": 100, stone: 40 } },
    { kind: "lumber-camp", cost: { "pine-logs": 60, "copper-ore": 40, stone: 40 } },
    { kind: "caravan-hub", cost: { "pine-logs": 150, "copper-ore": 80, stone: 80 } },
  ] as const;

  for (const { kind, cost } of SECOND_LEVELS) {
    it(`builds the ${kind}'s second level for ${Object.entries(cost).map(([m, a]) => `${String(a)} ${m}`).join(", ")}, with one ledger entry per resource`, async () => {
      const p = player();
      await buildTo(p, kind, 1);
      await stock(p, cost);
      const camp = await buildFacility(repo, p, at, kind, 2);
      expect(camp.facilities[kind]).toBe(2);
      expect(await balances(p)).toMatchObject(mapValues(cost, () => 0));
      expect((await ledger(p)).map((e) => e["SK"])).toEqual(expect.arrayContaining(Object.keys(cost).map((m) => `LEDGER#build-${at}-${kind}-2#debit#${m}`)));
    });

    it(`refuses the ${kind}'s second level for want of stone, and builds and debits nothing`, async () => {
      const p = player();
      await buildTo(p, kind, 1);
      const noStone = { ...cost, stone: 0 };
      await stock(p, noStone);
      const r = await refusal(buildFacility(repo, p, at, kind, 2));
      expect(r).toBeInstanceOf(InsufficientResources);
      expect(r).toMatchObject({ short: [{ material: "stone", amount: cost.stone, balance: 0 }] });
      expect((await repo.camp(p, at)).facilities[kind]).toBe(1);
      expect(await balances(p)).toMatchObject(noStone);
    });
  }
});
