import { randomUUID } from "node:crypto";

import { type DynamoDBDocumentClient, PutCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { range } from "es-toolkit";
import { beforeAll, describe, expect, it } from "vitest";

import { type FormerMaterial, type Material, STARTING_LOCATION, warehouseCapacity } from "@heat/engine";

import type { Tables } from "../src/db/client.js";
import { grantCause, Repository } from "../src/db/repository.js";
import { copperOreAndPineLogs, PAGE_MARGIN_MS } from "../src/migrations/0002-copper-ore-and-pine-logs.js";
import { MIGRATIONS } from "../src/migrations/list.js";
import type { MigrationContext } from "../src/migrations/migration.js";
import { runMigrations } from "../src/migrations/runner.js";
import { grantResources } from "../src/playtest/grant.js";
import { balances, connected, emptyResult, place, putCamp, putRecentAdventure, putSettledAdventure, recentAdventure, settledAdventure, stock, storedItem, whole } from "./data.js";
import { playerKeys } from "./keys.js";
import { everyInterleaving, winnerBefore } from "./race.js";
import { ensureTables } from "./setup/table.js";
import { PREVIOUS_VERSION, VERSION } from "./versions.js";

/**
 * The rename of ore and timber (decision 0068, Issue-471) against DynamoDB
 * Local: the migration that folds every camp's old holding into its new one,
 * run, run again, paused and resumed, and raced with a hub credit of the same
 * resource; the hub's read of a camp, which no longer reads an old holding
 * (Issue-472); and a record written before the rename, read under today's
 * ids.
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

/**
 * Holdings under the ids a resource was stored under before it was renamed,
 * `timber` and `ore`, as the deploy before the rename wrote them: put past
 * the repository, whose entity states today's ids alone, as the migration
 * reads them.
 */
async function putOld(tables: Tables, p: string, holdings: Partial<Record<FormerMaterial, number>>): Promise<void> {
  for (const [material, balance] of Object.entries(holdings)) {
    await db.send(new PutCommand({ TableName: tables.player, Item: whole("holding", { ...playerKeys.holding(p, at, material), playerId: p, location: at, material, balance }) }));
  }
}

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
    await putOld(tables, p, { timber: 70, ore: 20 });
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
    await putOld(tables, p, { timber: 90 });
    expect(await pass(tables)).toMatchObject({ changed: 1 });
    expect(await pass(tables)).toMatchObject({ changed: 0 });
    // The previous deploy settles an adventure it started, under the old id.
    await putOld(tables, p, { timber: 30 });
    expect(await pass(tables, { pass: 2 })).toMatchObject({ changed: 1 });
    expect(await balances(mine, p, at)).toEqual({ "pine-logs": CAP });
    expect(await foldEntry(tables, p, 1, "pine-logs")).toBeUndefined();
    expect(await foldEntry(tables, p, 2, "pine-logs")).toMatchObject({ lost: 120 - CAP });
  });

  it("is given its pass's number by the runner, one for each version that runs it", async () => {
    const { tables, repo: mine } = await own();
    const p = newPlayer();
    await putOld(tables, p, { ore: 40 });
    const run = (version: string, previousVersion: string) => runMigrations(MIGRATIONS, { client: db, tables, version, previousVersion, timeLeftMs: () => 300_000 });
    const first = await run(VERSION, PREVIOUS_VERSION);
    expect(first.migrations.find((m) => m.name === NAME)?.lastPass).toMatchObject({ changed: 1 });
    expect(await balances(mine, p, at)).toEqual({ "copper-ore": 40 });
    await putOld(tables, p, { ore: 80 });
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
      await putOld(tables, p, { timber: 10 });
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

  it("loses nothing to a hub credit of the new holding between the migration's read and its write", async () => {
    const { tables, repo: mine } = await own();
    const p = newPlayer();
    await putCamp(db, tables, p, at, 1, 1);
    await putOld(tables, p, { timber: 30 });
    await mine.setBalance(p, at, "pine-logs", 20);
    const client = racing(() => grantResources(mine, p, at, randomUUID(), [{ material: "pine-logs", amount: 10 }]));
    // The grant moved the new item, so the migration's fold misses its condition, reads again and folds onto the grant's.
    expect(await pass(tables, { client })).toMatchObject({ changed: 1 });
    expect(client.ran()).toBe(true);
    expect(await balances(mine, p, at)).toEqual({ "pine-logs": 60 });
    expect(await oldItem(tables, p, "timber")).toBeUndefined();
  });

  it("loses nothing to a hub credit that read the new holding before the migration folded into it, wherever the migration lands", async () => {
    const { tables, repo: mine } = await own();
    const interleavings = await everyInterleaving(async (k) => {
      const p = newPlayer();
      await putCamp(db, tables, p, at, 1, 1);
      await putOld(tables, p, { timber: 30 });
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

describe("a holding under an old id, after the migration", () => {
  it("is not read by the hub, which reads a camp's holdings under today's ids alone", async () => {
    const p = newPlayer();
    await putCamp(db, shared, p, at, 1, 1);
    await stock(repo, p, at, { "pine-logs": 20 });
    await putOld(shared, p, { timber: 30, ore: 5 });
    expect(await balances(repo, p, at)).toEqual({ "pine-logs": 20 });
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
