import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { MigrationError, Umzug } from "umzug";

import type { Tables } from "../db/client.js";
import { logger } from "../observability.js";
import { type Counts, Journal, type JournalEntry, journalStorage, paused, pausedPass } from "./journal.js";
import { type Migration, type MigrationContext, MoreToDo } from "./migration.js";

/**
 * The runner (decision 0068): Umzug, given the list and a storage of our own
 * over the journal, runs in the list's order each migration the journal does
 * not report as done, and stops at the first that pauses or fails. One
 * invocation of the migrate function is one run; the pipeline invokes it
 * again while it answers that there is more to do (scripts/migrate.sh).
 */

/** Below this much time left, the run starts no further migration and answers that there is more to do. */
export const START_MARGIN_MS = 30_000;

/** Where a listed migration stands in the journal after the run. */
export type MigrationState = "complete" | "open" | "paused" | "pending";

export interface MigrationReport {
  name: string;
  state: MigrationState;
  /** Whether this invocation ran a pass of it, to its end or to a checkpoint. */
  ran: boolean;
  /** How many passes the journal holds, the paused one included. */
  passes: number;
  /** The last pass's version and counts, when there is one. */
  lastPass?: { version: string; scanned: number; changed: number };
}

export interface RunReport {
  version: string;
  /** Whether a migration paused, or none was started for lack of time: the pipeline invokes the function again. */
  more: boolean;
  /** The migration that failed, and why; the run stops there and the journal holds no pass of it. */
  failed?: { name: string; error: string };
  migrations: MigrationReport[];
}

export interface RunOptions {
  client: DynamoDBDocumentClient;
  tables: Tables;
  /** The deploy's version, HEAT_VERSION, and the previous alias's, HEAT_PREVIOUS_VERSION (decision 0030). */
  version: string;
  previousVersion: string | undefined;
  timeLeftMs: () => number;
  /** The clock the journal's times are read from; a test passes its own. */
  now?: () => string;
}

function stateOf(entry: JournalEntry | undefined): MigrationState {
  if (entry === undefined) return "pending";
  if (entry.completedAt !== undefined) return "complete";
  return entry.passes.at(-1)?.endedAt === undefined ? "paused" : "open";
}

function reportOf(name: string, entry: JournalEntry | undefined, ran: boolean): MigrationReport {
  const last = entry?.passes.at(-1);
  return {
    name,
    state: stateOf(entry),
    ran,
    passes: entry?.passes.length ?? 0,
    ...(last === undefined ? {} : { lastPass: { version: last.version, scanned: last.scanned, changed: last.changed } }),
  };
}

/** Umzug's log lines, through the hub's logger: one per migration started and finished. */
const umzugLogger = {
  info: (record: Record<string, unknown>) => { logger.info("migration", record); },
  warn: (record: Record<string, unknown>) => { logger.warn("migration", record); },
  error: (record: Record<string, unknown>) => { logger.error("migration", record); },
  debug: (record: Record<string, unknown>) => { logger.debug("migration", record); },
};

/** Runs the list's migrations that the journal does not report as done, in order, and reports where each stands. */
export async function runMigrations(migrations: readonly Migration[], options: RunOptions): Promise<RunReport> {
  const { client, tables, version, previousVersion, timeLeftMs } = options;
  const now = options.now ?? (() => new Date().toISOString());
  const journal = new Journal(client, tables);
  const counts = new Map<string, Counts>();
  const ran = new Set<string>();
  const countsOf = (name: string): Counts => counts.get(name) ?? { scanned: 0, changed: 0 };

  const runnable = migrations.map((migration) => ({
    name: migration.name,
    async up() {
      if (timeLeftMs() < START_MARGIN_MS) throw new MoreToDo(migration.name);
      const entry = await journal.entry(migration.name);
      const open = pausedPass(entry, version);
      counts.set(migration.name, { scanned: open?.scanned ?? 0, changed: open?.changed ?? 0 });
      ran.add(migration.name);
      const context: MigrationContext = {
        client,
        tables,
        checkpoint: open === undefined ? undefined : entry?.checkpoint,
        // A paused pass is the journal's last; a new one comes after every pass it holds.
        pass: (entry?.passes.length ?? 0) + (open === undefined ? 1 : 0),
        count(scanned, changed) {
          const so = countsOf(migration.name);
          counts.set(migration.name, { scanned: so.scanned + scanned, changed: so.changed + changed });
        },
        timeLeftMs,
        async pause(checkpoint) {
          await journal.put(paused(await journal.entry(migration.name), migration.name, version, countsOf(migration.name), checkpoint, now()));
          throw new MoreToDo(migration.name);
        },
      };
      await migration.up(context);
    },
  }));

  const umzug = new Umzug({
    migrations: runnable,
    storage: journalStorage(journal, version, previousVersion, countsOf, now),
    logger: umzugLogger,
  });

  let more = false;
  let failed: RunReport["failed"];
  try {
    await umzug.up();
  } catch (e) {
    const cause = e instanceof MigrationError ? e.cause : e;
    if (cause instanceof MoreToDo) {
      more = true;
    } else {
      const name = e instanceof MigrationError ? e.migration.name : "the journal";
      failed = { name, error: cause instanceof Error ? cause.message : String(cause) };
      logger.error("migration failed", { migration: name, error: failed.error });
    }
  }

  const entries = await journal.entries();
  return {
    version,
    more,
    ...(failed === undefined ? {} : { failed }),
    migrations: migrations.map((m) => reportOf(m.name, entries.get(m.name), ran.has(m.name))),
  };
}
