import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";

import { type DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { Context as LambdaContext } from "aws-lambda";
import { range } from "es-toolkit";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { Tables } from "../src/db/client.js";
import { MIGRATIONS } from "../src/migrations/list.js";
import type { Migration, MigrationContext } from "../src/migrations/migration.js";
import { runMigrations, type RunOptions, START_MARGIN_MS } from "../src/migrations/runner.js";
import { logger } from "../src/observability.js";
import { connected } from "./data.js";
import { ensureTables } from "./setup/table.js";
import { PREVIOUS_VERSION, VERSION } from "./versions.js";

/**
 * The runner and its journal against DynamoDB Local (decision 0068). The
 * journal is one partition, `MIGRATIONS`, so each test but the handler's
 * runs against a player table of its own, which no other test reads.
 */

let db: DynamoDBDocumentClient;
let shared: Tables;

beforeAll(() => {
  ({ db, tables: shared } = connected());
});

const LATER_VERSION = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

/** A player table no other test has, beside the shared location table. */
async function ownTables(): Promise<Tables> {
  const player = `heat-test-migrations-${randomUUID()}`;
  await ensureTables(process.env["DYNAMODB_ENDPOINT"] ?? "", [player]);
  return { player, location: shared.location };
}

/** The journal's item as stored, by its key as the layout spells it (src/db/keys.ts). */
async function journalItem(tables: Tables, name: string): Promise<Record<string, unknown> | undefined> {
  const { Item } = await db.send(new GetCommand({ TableName: tables.player, Key: { PK: "MIGRATIONS", SK: `MIGRATION#${name}` }, ConsistentRead: true }));
  return Item;
}

/** Any time the journal wrote, as ISO 8601 in UTC. */
const isoTime: unknown = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

let clock = 0;
const now = () => new Date(Date.UTC(2026, 10, 29) + clock++ * 1000).toISOString();

function options(tables: Tables, version: string, previousVersion: string | undefined, timeLeftMs = () => 300_000): RunOptions {
  return { client: db, tables, version, previousVersion, timeLeftMs, now };
}

/** A migration that records each pass it runs in `calls`. */
function recording(name: string, calls: string[], up: (context: MigrationContext) => Promise<void> = () => Promise.resolve()): Migration {
  return {
    name,
    async up(context) {
      calls.push(name);
      await up(context);
    },
  };
}

describe("the runner", () => {
  it("runs the list in its order, and each migration once a version", async () => {
    const tables = await ownTables();
    const calls: string[] = [];
    const list = ["0001-a", "0002-b", "0003-c"].map((name) => recording(name, calls));
    const report = await runMigrations(list, options(tables, VERSION, PREVIOUS_VERSION));
    expect(calls).toEqual(["0001-a", "0002-b", "0003-c"]);
    expect(report.more).toBe(false);
    expect(report.failed).toBeUndefined();
    expect(report.migrations.map((m) => [m.name, m.state, m.ran])).toEqual([
      ["0001-a", "open", true],
      ["0002-b", "open", true],
      ["0003-c", "open", true],
    ]);
    // Invoked again by the same deploy, as the pipeline does while there is more to do: nothing runs twice.
    const again = await runMigrations(list, options(tables, VERSION, PREVIOUS_VERSION));
    expect(calls).toHaveLength(3);
    expect(again.migrations.every((m) => !m.ran && m.state === "open")).toBe(true);
  });

  it("leaves a migration open after the first pass of the version that first ran it, and a later version completes it", async () => {
    const tables = await ownTables();
    const calls: string[] = [];
    const counting = recording("0001-count", calls, (context) => {
      context.count(5, 2);
      return Promise.resolve();
    });
    await runMigrations([counting], options(tables, VERSION, PREVIOUS_VERSION));
    expect(await journalItem(tables, "0001-count")).toMatchObject({
      PK: "MIGRATIONS",
      SK: "MIGRATION#0001-count",
      name: "0001-count",
      firstVersion: VERSION,
      lastVersion: VERSION,
      passes: [{ version: VERSION, scanned: 5, changed: 2, startedAt: isoTime, endedAt: isoTime }],
    });
    expect((await journalItem(tables, "0001-count"))?.["completedAt"]).toBeUndefined();

    // The next deploy: its previous is the deploy that ran the first pass.
    const report = await runMigrations([counting], options(tables, LATER_VERSION, VERSION));
    expect(calls).toEqual(["0001-count", "0001-count"]);
    expect(report.migrations).toEqual([{ name: "0001-count", state: "complete", ran: true, passes: 2, lastPass: { version: LATER_VERSION, scanned: 5, changed: 2 } }]);
    const item = await journalItem(tables, "0001-count");
    expect(item).toMatchObject({ firstVersion: VERSION, lastVersion: LATER_VERSION, completedAt: isoTime });

    // Complete: a third deploy runs nothing.
    await runMigrations([counting], options(tables, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", LATER_VERSION));
    expect(calls).toHaveLength(2);
  });

  it("completes a migration at its first pass on a stack whose previous and current versions are one, a first apply", async () => {
    const tables = await ownTables();
    const report = await runMigrations([recording("0001-first", [])], options(tables, VERSION, VERSION));
    expect(report.migrations.map((m) => [m.state, m.passes])).toEqual([["complete", 1]]);
    expect(await journalItem(tables, "0001-first")).toMatchObject({ firstVersion: VERSION, completedAt: isoTime });
  });

  it("leaves a migration open where the previous version is unknown", async () => {
    const tables = await ownTables();
    const report = await runMigrations([recording("0001-unknown", [])], options(tables, VERSION, undefined));
    expect(report.migrations.map((m) => m.state)).toEqual(["open"]);
  });

  it("stops at a migration that fails, writing nothing of it, and runs it again at the next invocation", async () => {
    const tables = await ownTables();
    const calls: string[] = [];
    let failing = true;
    const list = [
      recording("0001-fine", calls),
      recording("0002-fails", calls, () => (failing ? Promise.reject(new Error("the item was not as read")) : Promise.resolve())),
      recording("0003-after", calls),
    ];
    const report = await runMigrations(list, options(tables, VERSION, PREVIOUS_VERSION));
    expect(calls).toEqual(["0001-fine", "0002-fails"]);
    expect(report.more).toBe(false);
    expect(report.failed).toEqual({ name: "0002-fails", error: "the item was not as read" });
    expect(report.migrations.map((m) => m.state)).toEqual(["open", "pending", "pending"]);
    expect(await journalItem(tables, "0002-fails")).toBeUndefined();
    expect(await journalItem(tables, "0003-after")).toBeUndefined();

    // The job re-run by the owner: the same version runs on from the one that failed.
    failing = false;
    const rerun = await runMigrations(list, options(tables, VERSION, PREVIOUS_VERSION));
    expect(calls).toEqual(["0001-fine", "0002-fails", "0002-fails", "0003-after"]);
    expect(rerun.failed).toBeUndefined();
    expect(rerun.migrations.map((m) => m.state)).toEqual(["open", "open", "open"]);
  });

  it("pauses at a checkpoint when time runs short, and the next invocation resumes the same pass from it", async () => {
    const tables = await ownTables();
    const items = range(10);
    const seen: number[] = [];
    let budget = 3;
    const batched: Migration = {
      name: "0001-batched",
      async up(context) {
        const from = context.checkpoint === undefined ? 0 : Number(context.checkpoint);
        for (const i of items.slice(from)) {
          if (budget === 0) await context.pause(i);
          budget -= 1;
          seen.push(i);
          context.count(1, i % 2);
        }
      },
    };
    const first = await runMigrations([batched], options(tables, VERSION, PREVIOUS_VERSION));
    expect(first.more).toBe(true);
    expect(first.migrations).toEqual([{ name: "0001-batched", state: "paused", ran: true, passes: 1, lastPass: { version: VERSION, scanned: 3, changed: 1 } }]);
    expect(await journalItem(tables, "0001-batched")).toMatchObject({ checkpoint: 3 });

    budget = 4;
    const second = await runMigrations([batched], options(tables, VERSION, PREVIOUS_VERSION));
    expect(second.more).toBe(true);
    budget = 100;
    const third = await runMigrations([batched], options(tables, VERSION, PREVIOUS_VERSION));
    expect(third.more).toBe(false);
    expect(seen).toEqual(items);
    // One pass, its counts summed across the three invocations, and the checkpoint gone with the pass's end.
    expect(third.migrations).toEqual([{ name: "0001-batched", state: "open", ran: true, passes: 1, lastPass: { version: VERSION, scanned: 10, changed: 5 } }]);
    const item = await journalItem(tables, "0001-batched");
    expect(item?.["checkpoint"]).toBeUndefined();
    expect(item?.["passes"]).toHaveLength(1);
  });

  it("starts no migration with less than its margin of time left, and answers that there is more to do", async () => {
    const tables = await ownTables();
    const calls: string[] = [];
    const report = await runMigrations([recording("0001-late", calls)], options(tables, VERSION, PREVIOUS_VERSION, () => START_MARGIN_MS - 1));
    expect(calls).toEqual([]);
    expect(report.more).toBe(true);
    expect(report.migrations.map((m) => [m.state, m.ran])).toEqual([["pending", false]]);
  });

  it("reads the items as stored, past the repository, and writes conditionally", async () => {
    const tables = await ownTables();
    await db.send(new PutCommand({ TableName: tables.player, Item: { PK: "PLAYER#p-old", SK: "OLD#1", value: 1 } }));
    const reshape: Migration = {
      name: "0001-reshape",
      async up(context) {
        const { client, tables: t } = context;
        const { Items = [] } = await client.send(new QueryCommand({ TableName: t.player, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": "PLAYER#p-old" } }));
        for (const item of Items) {
          await client.send(new PutCommand({ TableName: t.player, Item: { ...item, value: Number(item["value"]) + 1, reshaped: true }, ConditionExpression: "attribute_not_exists(reshaped)" }));
          context.count(1, 1);
        }
      },
    };
    const report = await runMigrations([reshape], options(tables, VERSION, VERSION));
    expect(report.migrations[0]?.lastPass).toEqual({ version: VERSION, scanned: 1, changed: 1 });
    const { Item } = await db.send(new GetCommand({ TableName: tables.player, Key: { PK: "PLAYER#p-old", SK: "OLD#1" } }));
    expect(Item).toMatchObject({ value: 2, reshaped: true });
  });
});

describe("the list", () => {
  const modules = readdirSync(new URL("../src/migrations/", import.meta.url)).filter((f) => /^\d{4}-/.test(f));

  it("names each migration <nnnn>-<what-it-does>, numbered from 0001 in the list's order, each once", () => {
    const names = MIGRATIONS.map((m) => m.name);
    for (const name of names) expect(name).toMatch(/^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(names.map((n) => Number(n.slice(0, 4)))).toEqual(range(1, names.length + 1));
  });

  it("lists every module of the directory, each under its module's name", () => {
    expect(modules.map((f) => f.replace(/\.ts$/, "")).sort()).toEqual(MIGRATIONS.map((m) => m.name));
  });

  it("begins with the migration that changes nothing", async () => {
    const tables = await ownTables();
    const report = await runMigrations(MIGRATIONS.slice(0, 1), options(tables, VERSION, VERSION));
    expect(report.migrations).toEqual([{ name: "0001-the-journal-begins", state: "complete", ran: true, passes: 1, lastPass: { version: VERSION, scanned: 0, changed: 0 } }]);
  });
});

describe("the migrate function's handler", () => {
  type MigrateHandler = (event: unknown, context: LambdaContext) => Promise<Awaited<ReturnType<typeof runMigrations>>>;

  it("runs the list against the environment's tables and answers its report, with the event ignored", async () => {
    const handler = (await import("../src/migrations/handler.js")).handler as unknown as MigrateHandler;
    const context = { getRemainingTimeInMillis: () => 300_000, functionName: "heat-test-migrate", awsRequestId: randomUUID() } as unknown as LambdaContext;
    const report = await handler({ migrations: ["anything"] }, context);
    // The set-up's two versions differ, so the first pass leaves each migration open. The rename (0002)
    // scans the shared table, which the other files fill, and folds whatever old holdings their tests
    // of the hub's fold have left there when it runs, so neither count is known.
    expect(report).toEqual({
      version: VERSION,
      more: false,
      migrations: MIGRATIONS.map((m) => ({ name: m.name, state: "open", ran: true, passes: 1, lastPass: { version: VERSION, ...(m.name === "0001-the-journal-begins" ? { scanned: 0, changed: 0 } : { scanned: expect.any(Number) as unknown, changed: expect.any(Number) as unknown }) } })),
    });
    expect(await journalItem(shared, MIGRATIONS[0]?.name ?? "")).toMatchObject({ firstVersion: VERSION });
  });

  it("logs the whole report on one line, the journal as the run left it", async () => {
    const handler = (await import("../src/migrations/handler.js")).handler as unknown as MigrateHandler;
    const info = vi.spyOn(logger, "info");
    const context = { getRemainingTimeInMillis: () => 300_000, functionName: "heat-test-migrate", awsRequestId: randomUUID() } as unknown as LambdaContext;
    const report = await handler({}, context);
    const runs = info.mock.calls.filter(([message]) => message === "migrate run").map(([, fields]) => fields);
    info.mockRestore();
    // A second invocation by the same version runs nothing, and still logs where each migration stands.
    expect(runs).toEqual([
      { version: VERSION, previousVersion: PREVIOUS_VERSION, more: false, failed: null, ran: [], migrations: report.migrations, durationMs: expect.any(Number) as unknown },
    ]);
    expect(report.migrations.map((m) => m.state)).toEqual(MIGRATIONS.map(() => "open"));
  });
});
