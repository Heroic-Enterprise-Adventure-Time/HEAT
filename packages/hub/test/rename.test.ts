import { randomUUID } from "node:crypto";

import { type DynamoDBDocumentClient, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { range } from "es-toolkit";
import { beforeAll, describe, expect, it } from "vitest";

import { FACILITIES, type Material, must, STARTING_LOCATION, warehouseCapacity } from "@heat/engine";

import { buildFacility } from "../src/build.js";
import type { Tables } from "../src/db/client.js";
import { grantCause, Repository } from "../src/db/repository.js";
import { copperOreAndPineLogs, PAGE_MARGIN_MS } from "../src/migrations/0002-copper-ore-and-pine-logs.js";
import { MIGRATIONS } from "../src/migrations/list.js";
import type { MigrationContext } from "../src/migrations/migration.js";
import { runMigrations } from "../src/migrations/runner.js";
import { grantResources } from "../src/playtest/grant.js";
import { recruitHero } from "../src/recruit.js";
import { balances, connected, emptyResult, place, putCamp, putOld, putRecentAdventure, putSettledAdventure, recentAdventure, settledAdventure, stock, storedItem, whole } from "./data.js";
import { playerKeys } from "./keys.js";
import { everyInterleaving, winnerBefore } from "./race.js";
import { ensureTables } from "./setup/table.js";
import { PREVIOUS_VERSION, VERSION } from "./versions.js";

/**
 * The rename of ore and timber (decision 0068, Issue-471) against DynamoDB
 * Local: the migration that folds every camp's old holding into its new one,
 * run, run again, paused and resumed, and raced with a hub write that folds
 * the same holding; and the hub's own fold, in the read and in each write
 * that touches a resource stored under its old id; and a record written
 * before the rename, read under today's ids. The caravan's writes and
 * settlement's credit are in caravan.test.ts and settle.test.ts, beside the
 * set-ups they share.
 *
 * The migration scans a whole player table, so each of its tests has a table
 * of its own; the hub's tests use the shared one, a player each.
 */

const at = STARTING_LOCATION;
const CAP = warehouseCapacity(1);
const NAME = copperOreAndPineLogs.name;

let db: DynamoDBDocumentClient;
let shared: Tables;
let repo: Repository;

beforeAll(() => {
  ({ db, tables: shared, repo } = connected());
});

/** A player table no other test has, beside the shared location table, and a repository on it. */
async function own(): Promise<{ tables: Tables; repo: Repository }> {
  const player = `heat-test-rename-${randomUUID()}`;
  await ensureTables(process.env["DYNAMODB_ENDPOINT"] ?? "", [player]);
  const tables = { player, location: shared.location };
  return { tables, repo: new Repository(db, tables) };
}

const newPlayer = () => `p-${randomUUID()}`;

/** Thrown by a test's `pause`, carrying where the pass stopped. */
class Paused extends Error {
  constructor(readonly checkpoint: unknown) {
    super("paused");
  }
}

/** One pass of the migration as the runner gives it, with the counts it made. */
async function pass(tables: Tables, given: { pass?: number; checkpoint?: unknown; timeLeftMs?: () => number; client?: DynamoDBDocumentClient } = {}) {
  const counts = { scanned: 0, changed: 0 };
  const context: MigrationContext = {
    client: given.client ?? db,
    tables,
    checkpoint: given.checkpoint,
    pass: given.pass ?? 1,
    count(scanned, changed) {
      counts.scanned += scanned;
      counts.changed += changed;
    },
    timeLeftMs: given.timeLeftMs ?? (() => 300_000),
    pause: (checkpoint) => Promise.reject(new Paused(checkpoint)),
  };
  await copperOreAndPineLogs.up(context);
  return counts;
}

/** A client on which `winner` runs to completion just before the first transaction is sent. */
function racing(winner: () => Promise<unknown>): DynamoDBDocumentClient & { ran: () => boolean } {
  let ran = false;
  const send = async (command: unknown): Promise<unknown> => {
    if (!ran && command instanceof TransactWriteCommand) {
      ran = true;
      await winner();
    }
    return db.send(command as TransactWriteCommand);
  };
  return { send, ran: () => ran } as unknown as DynamoDBDocumentClient & { ran: () => boolean };
}

const oldItem = (tables: Tables, p: string, former: "timber" | "ore") => storedItem(db, tables.player, playerKeys.holding(p, at, former));
const foldEntry = (tables: Tables, p: string, n: number, material: string) => storedItem(db, tables.player, playerKeys.ledger(p, NAME, `fold#${n}#${at}#${material}`));

describe("the migration 0002-copper-ore-and-pine-logs", () => {
  it("folds each old holding into its new one, the sum up to the warehouse's cap, and says in the ledger what the cap lost", async () => {
    const { tables, repo: mine } = await own();
    const p = newPlayer();
    await putCamp(db, tables, p, at, 1, 1);
    await putOld(db, tables.player, p, at, { timber: 70, ore: 20 });
    await mine.setBalance(p, at, "pine-logs", 50);
    expect(await pass(tables)).toMatchObject({ changed: 2 });
    expect(await balances(mine, p, at)).toEqual({ "pine-logs": CAP, "copper-ore": 20 });
    expect(await oldItem(tables, p, "timber")).toBeUndefined();
    expect(await oldItem(tables, p, "ore")).toBeUndefined();
    // The item put under the new id is the old one's, as ElectroDB writes a holding.
    expect(await storedItem(db, tables.player, playerKeys.holding(p, at, "copper-ore"))).toEqual(
      whole("holding", { ...playerKeys.holding(p, at, "copper-ore"), playerId: p, location: at, material: "copper-ore", balance: 20 }),
    );
    expect(await foldEntry(tables, p, 1, "pine-logs")).toMatchObject({ playerId: p, cause: NAME, location: at, material: "pine-logs", delta: 0, lost: 120 - CAP, __edb_e__: "ledger" });
    expect(await foldEntry(tables, p, 1, "copper-ore")).toBeUndefined();
  });

  it("changes nothing when run again, and folds what the previous deploy credits again under the next pass's number", async () => {
    const { tables, repo: mine } = await own();
    const p = newPlayer();
    await putCamp(db, tables, p, at, 1, 1);
    await putOld(db, tables.player, p, at, { timber: 90 });
    expect(await pass(tables)).toMatchObject({ changed: 1 });
    expect(await pass(tables)).toMatchObject({ changed: 0 });
    // The previous deploy settles an adventure it started, under the old id.
    await putOld(db, tables.player, p, at, { timber: 30 });
    expect(await pass(tables, { pass: 2 })).toMatchObject({ changed: 1 });
    expect(await balances(mine, p, at)).toEqual({ "pine-logs": CAP });
    expect(await foldEntry(tables, p, 1, "pine-logs")).toBeUndefined();
    expect(await foldEntry(tables, p, 2, "pine-logs")).toMatchObject({ lost: 120 - CAP });
  });

  it("is given its pass's number by the runner, one for each version that runs it", async () => {
    const { tables, repo: mine } = await own();
    const p = newPlayer();
    await putOld(db, tables.player, p, at, { ore: 40 });
    const run = (version: string, previousVersion: string) => runMigrations(MIGRATIONS, { client: db, tables, version, previousVersion, timeLeftMs: () => 300_000 });
    const first = await run(VERSION, PREVIOUS_VERSION);
    expect(first.migrations.find((m) => m.name === NAME)?.lastPass).toMatchObject({ changed: 1 });
    expect(await balances(mine, p, at)).toEqual({ "copper-ore": 40 });
    await putOld(db, tables.player, p, at, { ore: 80 });
    const later = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const second = await run(later, VERSION);
    expect(second.migrations.find((m) => m.name === NAME)).toMatchObject({ passes: 2, lastPass: { changed: 1 } });
    // A camp with no item is at the first level: 120 is over its cap.
    expect(await balances(mine, p, at)).toEqual({ "copper-ore": CAP });
    expect(await storedItem(db, tables.player, playerKeys.ledger(p, NAME, `fold#2#${at}#copper-ore`))).toMatchObject({ lost: 120 - CAP });
  });

  it("stops at a checkpoint when the time left is short, and the next invocation resumes from it and folds the rest", async () => {
    const { tables, repo: mine } = await own();
    // More items than one page scans: a camp and an old holding for each of 60 players.
    const players = range(60).map(() => newPlayer());
    await Promise.all(players.map(async (p) => {
      await putCamp(db, tables, p, at, 1, 1);
      await putOld(db, tables.player, p, at, { timber: 10 });
    }));
    let calls = 0;
    let checkpoint: unknown;
    let first = 0;
    try {
      // Time enough for the first page and no more.
      await pass(tables, { timeLeftMs: () => (calls++ === 0 ? 300_000 : PAGE_MARGIN_MS - 1) });
    } catch (e) {
      if (!(e instanceof Paused)) throw e;
      checkpoint = e.checkpoint;
    }
    expect(checkpoint).toEqual({ PK: expect.any(String) as unknown, SK: expect.any(String) as unknown });
    for (const p of players) if ((await oldItem(tables, p, "timber")) === undefined) first++;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(players.length);
    expect(await pass(tables, { checkpoint })).toMatchObject({ changed: players.length - first });
    for (const p of players) expect(await balances(mine, p, at)).toEqual({ "pine-logs": 10 });
  });

  it("loses nothing to a hub write that folds the same holding between the migration's read and its write", async () => {
    const { tables, repo: mine } = await own();
    const p = newPlayer();
    await putCamp(db, tables, p, at, 1, 1);
    await putOld(db, tables.player, p, at, { timber: 30 });
    await mine.setBalance(p, at, "pine-logs", 20);
    const client = racing(() => grantResources(mine, p, at, randomUUID(), [{ material: "pine-logs", amount: 10 }]));
    // The grant folded the old item first, so the migration finds it gone on its second read and changes nothing.
    expect(await pass(tables, { client })).toMatchObject({ changed: 0 });
    expect(client.ran()).toBe(true);
    expect(await balances(mine, p, at)).toEqual({ "pine-logs": 60 });
    expect(await oldItem(tables, p, "timber")).toBeUndefined();
  });

  it("loses nothing to a hub write that read the old holding before the migration folded it, wherever the migration lands", async () => {
    const { tables, repo: mine } = await own();
    const interleavings = await everyInterleaving(async (k) => {
      const p = newPlayer();
      await putCamp(db, tables, p, at, 1, 1);
      await putOld(db, tables.player, p, at, { timber: 30 });
      await mine.setBalance(p, at, "pine-logs", 20);
      const late = winnerBefore(mine, k, () => pass(tables));
      const requestId = randomUUID();
      const granted = await grantResources(late.repo, p, at, requestId, [{ material: "pine-logs", amount: 10 }]);
      if (!late.ran()) return false;
      expect(granted.credited).toEqual([{ material: "pine-logs", amount: 10 }]);
      expect(await balances(mine, p, at)).toEqual({ "pine-logs": 60 });
      expect(await oldItem(tables, p, "timber")).toBeUndefined();
      expect(await storedItem(db, tables.player, playerKeys.ledger(p, grantCause(requestId), "grant#pine-logs"))).toMatchObject({ delta: 10, lost: 0 });
      return true;
    });
    expect(interleavings).toBeGreaterThan(0);
  });
});

describe("the hub's fold of an old holding", () => {
  it("reads a resource stored under both ids as the two balances' sum up to the cap, and says what folding it would lose", async () => {
    const p = newPlayer();
    await putCamp(db, shared, p, at, 1, 1);
    await putOld(db, shared.player, p, at, { timber: 70 });
    await stock(repo, p, at, { "pine-logs": 50 });
    const camp = await repo.camp(p, at);
    expect(camp.holdings).toEqual([{ material: "pine-logs", balance: CAP }]);
    expect(camp.unfolded).toEqual([{ material: "pine-logs", former: "timber", current: 50, old: 70, lost: 120 - CAP }]);
  });

  it("folds a credit's resource into one item, the cap's loss in a ledger entry of its own beside the credit's", async () => {
    const p = newPlayer();
    await putCamp(db, shared, p, at, 1, 1);
    await putOld(db, shared.player, p, at, { timber: 70 });
    await stock(repo, p, at, { "pine-logs": 50 });
    const requestId = randomUUID();
    const granted = await grantResources(repo, p, at, requestId, [{ material: "pine-logs", amount: 5 }]);
    expect(granted.lost).toEqual([{ material: "pine-logs", amount: 5 }]);
    expect(await balances(repo, p, at)).toEqual({ "pine-logs": CAP });
    expect(await oldItem(shared, p, "timber")).toBeUndefined();
    const cause = grantCause(requestId);
    expect(await storedItem(db, shared.player, playerKeys.ledger(p, cause, "fold-grant#pine-logs"))).toMatchObject({ material: "pine-logs", delta: 0, lost: 120 - CAP });
    expect(await storedItem(db, shared.player, playerKeys.ledger(p, cause, "grant#pine-logs"))).toMatchObject({ delta: 0, lost: 5 });
  });

  it("folds a recruit's cost, paid from the old item and the new together", async () => {
    const p = newPlayer();
    await putCamp(db, shared, p, at, 1, 1);
    await putOld(db, shared.player, p, at, { timber: 15 });
    await stock(repo, p, at, { "pine-logs": 10 });
    const requestId = randomUUID();
    await recruitHero(repo, p, at, "villager", requestId);
    expect(await balances(repo, p, at)).toEqual({ "pine-logs": 5 });
    expect(await oldItem(shared, p, "timber")).toBeUndefined();
    expect(await storedItem(db, shared.player, playerKeys.ledger(p, requestId, "debit#pine-logs"))).toMatchObject({ material: "pine-logs", delta: -20 });
  });

  it("folds a build's cost, with the old item alone where the new one was never written", async () => {
    const p = newPlayer();
    const cost = must(FACILITIES.mine.levels[0], "the mine's first level").cost;
    const logs = must(cost.find((c) => c.material === "pine-logs"), "the mine's pine logs").amount;
    await putCamp(db, shared, p, at, 1, 1);
    await putOld(db, shared.player, p, at, { timber: logs });
    await stock(repo, p, at, Object.fromEntries(cost.filter((c) => c.material !== "pine-logs").map((c) => [c.material, c.amount])));
    const camp = await buildFacility(repo, p, at, "mine", 1);
    expect(camp.facilities).toEqual({ mine: 1 });
    expect((await balances(repo, p, at))["pine-logs"]).toBe(0);
    expect(await oldItem(shared, p, "timber")).toBeUndefined();
  });

  it("folds a warehouse's build at the cap of the level it builds, so the build loses nothing the new level holds", async () => {
    const p = newPlayer();
    const cost = must(FACILITIES.warehouse.levels[1], "the warehouse's second level").cost;
    const logs = must(cost.find((c) => c.material === "pine-logs"), "the warehouse's pine logs").amount;
    await putCamp(db, shared, p, at, 1, 1);
    await putOld(db, shared.player, p, at, { timber: 80 });
    await stock(repo, p, at, Object.fromEntries(cost.map((c) => [c.material, c.material === "pine-logs" ? 60 : c.amount])));
    const camp = await buildFacility(repo, p, at, "warehouse", 2);
    expect(camp.warehouseLevel).toBe(2);
    // 140 is over the first level's cap and under the second's.
    expect((await balances(repo, p, at))["pine-logs"]).toBe(140 - logs);
    expect(await oldItem(shared, p, "timber")).toBeUndefined();
  });
});

/**
 * A fold holds both items at the balances read and the warehouse at the level
 * read, so any write to either between a verb's read and its transaction
 * misses it though the camp may still cover the cost; the verb runs again on
 * a fresh read (graphql.md, rules 18 and 20). The caravan's load is raced in
 * caravan.test.ts.
 */
describe("the hub's fold of an old holding, raced", () => {
  /** Stands for a warehouse build that commits between a verb's read and its transaction. */
  const raiseWarehouse = (p: string) =>
    db.send(new UpdateCommand({ TableName: shared.player, Key: playerKeys.camp(p, at), UpdateExpression: "SET warehouseLevel = :two", ExpressionAttributeValues: { ":two": 2 } }));

  it("recruits, at every point a grant of the folded resource can land, from the camp as it is after the grant", async () => {
    const interleavings = await everyInterleaving(async (k) => {
      const p = newPlayer();
      await putCamp(db, shared, p, at, 1, 1);
      await putOld(db, shared.player, p, at, { timber: 15 });
      await stock(repo, p, at, { "pine-logs": 10 });
      const late = winnerBefore(repo, k, () => grantResources(repo, p, at, randomUUID(), [{ material: "pine-logs", amount: 5 }]));
      const requestId = randomUUID();
      const hero = await recruitHero(late.repo, p, at, "villager", requestId);
      if (!late.ran()) return false;
      expect(hero.id, `k=${k}`).toBe(requestId);
      expect(await balances(repo, p, at), `k=${k}`).toEqual({ "pine-logs": 10 });
      expect(await oldItem(shared, p, "timber")).toBeUndefined();
      return true;
    });
    expect(interleavings).toBeGreaterThan(0);
  });

  it("builds, at every point a grant of the folded resource can land, from the camp as it is after the grant", async () => {
    const cost = must(FACILITIES.mine.levels[0], "the mine's first level").cost;
    const logs = must(cost.find((c) => c.material === "pine-logs"), "the mine's pine logs").amount;
    const interleavings = await everyInterleaving(async (k) => {
      const p = newPlayer();
      await putCamp(db, shared, p, at, 1, 1);
      await putOld(db, shared.player, p, at, { timber: logs });
      await stock(repo, p, at, Object.fromEntries(cost.filter((c) => c.material !== "pine-logs").map((c) => [c.material, c.amount])));
      const late = winnerBefore(repo, k, () => grantResources(repo, p, at, randomUUID(), [{ material: "pine-logs", amount: 5 }]));
      const camp = await buildFacility(late.repo, p, at, "mine", 1);
      if (!late.ran()) return false;
      expect(camp.facilities, `k=${k}`).toEqual({ mine: 1 });
      expect((await balances(repo, p, at))["pine-logs"], `k=${k}`).toBe(5);
      expect(await oldItem(shared, p, "timber")).toBeUndefined();
      return true;
    });
    expect(interleavings).toBeGreaterThan(0);
  });

  it("recruits, at every point a warehouse build can land, folding up to the cap of the level built and losing nothing", async () => {
    const interleavings = await everyInterleaving(async (k) => {
      const p = newPlayer();
      await putCamp(db, shared, p, at, 1, 1);
      await putOld(db, shared.player, p, at, { timber: 80 });
      await stock(repo, p, at, { "pine-logs": 60 });
      const late = winnerBefore(repo, k, () => raiseWarehouse(p));
      const requestId = randomUUID();
      await recruitHero(late.repo, p, at, "villager", requestId);
      if (!late.ran()) return false;
      // 140 is over the first level's cap and under the second's; the villager costs 20.
      expect(await balances(repo, p, at), `k=${k}`).toEqual({ "pine-logs": 120 });
      expect(await storedItem(db, shared.player, playerKeys.ledger(p, requestId, "fold-debit#pine-logs")), `k=${k}`).toBeUndefined();
      return true;
    });
    expect(interleavings).toBeGreaterThan(0);
  });

  it("builds, at every point a warehouse build can land, folding up to the cap of the level built and losing nothing", async () => {
    const cost = must(FACILITIES.mine.levels[0], "the mine's first level").cost;
    const logs = must(cost.find((c) => c.material === "pine-logs"), "the mine's pine logs").amount;
    const interleavings = await everyInterleaving(async (k) => {
      const p = newPlayer();
      await putCamp(db, shared, p, at, 1, 1);
      await putOld(db, shared.player, p, at, { timber: 80 });
      await stock(repo, p, at, { ...Object.fromEntries(cost.filter((c) => c.material !== "pine-logs").map((c) => [c.material, c.amount])), "pine-logs": 60 });
      // The build reads the camp again after its transaction, and a warehouse built after that is no race.
      const built = { after: false };
      const late = winnerBefore(repo, k, async () => {
        built.after = (await repo.camp(p, at)).facilities.mine === 1;
        await raiseWarehouse(p);
      });
      const camp = await buildFacility(late.repo, p, at, "mine", 1);
      if (!late.ran()) return false;
      expect(camp.facilities, `k=${k}`).toEqual({ mine: 1 });
      expect((await balances(repo, p, at))["pine-logs"], `k=${k}`).toBe(built.after ? CAP - logs : 140 - logs);
      return true;
    });
    expect(interleavings).toBeGreaterThan(0);
  });
});

describe("a record written before the rename", () => {
  /** An amount under an id the engine no longer has, as the deploy before the rename wrote it. */
  const old = (material: string, amount: number) => ({ material: material as Material, amount });

  it("answers a settled result's five lists under today's ids", async () => {
    const result = { ...emptyResult("complete"), rewards: [old("timber", 30), old("cloth", 3)], credited: [old("timber", 20)], lost: [old("timber", 10)], delivered: [old("ore", 5)], deliveryLost: [old("ore", 1)] };
    const record = await putSettledAdventure(db, shared.location, settledAdventure("timber-from-the-near-woods", new Date(), { result }));
    expect((await repo.getAdventure(record.adventureId))?.result).toMatchObject({
      rewards: [{ material: "pine-logs", amount: 30 }, { material: "cloth", amount: 3 }],
      credited: [{ material: "pine-logs", amount: 20 }],
      lost: [{ material: "pine-logs", amount: 10 }],
      delivered: [{ material: "copper-ore", amount: 5 }],
      deliveryLost: [{ material: "copper-ore", amount: 1 }],
    });
  });

  it("answers a caravan's cargo under today's ids", async () => {
    const caravan = { destination: "highcrag", cargo: [old("ore", 30), old("timber", 20)], staying: [], riders: [] };
    const record = await putSettledAdventure(db, shared.location, settledAdventure("caravan-to-highcrag", new Date(), { caravan }));
    expect((await repo.getAdventure(record.adventureId))?.caravan?.cargo).toEqual([{ material: "copper-ore", amount: 30 }, { material: "pine-logs", amount: 20 }]);
  });

  it("answers a feed item's credits under today's ids", async () => {
    const where = place();
    await putRecentAdventure(db, shared.location, recentAdventure(where, new Date(), { credited: [old("timber", 12), old("ore", 4)] }));
    expect((await repo.recentAdventures(where, 10)).map((r) => r.credited)).toEqual([[{ material: "pine-logs", amount: 12 }, { material: "copper-ore", amount: 4 }]]);
  });
});
