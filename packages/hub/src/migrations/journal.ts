import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { CustomAttributeType, Entity, type EntityItem } from "electrodb";
import type { UmzugStorage } from "umzug";

import type { Tables } from "../db/client.js";
import { ITEM_VERSION, KEY, TEMPLATES } from "../db/keys.js";

/**
 * The journal of data migrations (decision 0068): one item per migration in
 * the player table, `MIGRATIONS | MIGRATION#<name>` (src/db/keys.ts), a
 * partition that is no player's, so that what an environment has applied
 * travels with its data, a restore included. The list in `list.ts` is the
 * changelog; the journal says which of its entries this environment has.
 *
 * A migration runs twice, because two deploys serve: the previous one stays
 * reachable and settles the adventures it issued (decision 0030), so it goes
 * on writing the old shape after the first pass. A pass run by the version
 * that first ran the migration therefore leaves it open, and a pass run by
 * any later version completes it, since by then the previous deploy is one
 * that writes the new shape. On a stack whose previous and current versions
 * are one, a first apply, the first pass completes it.
 *
 * The journal's item is an entity of its own, beside the hub's in
 * src/db/entities.ts and not among them, because only the migrate function
 * reads or writes it.
 */

/** One pass of a migration: the version that ran it, when, and what it scanned and changed. No `endedAt` while it is paused at a checkpoint. */
export interface Pass {
  version: string;
  startedAt: string;
  endedAt?: string;
  scanned: number;
  changed: number;
}

/** A migration's item in the journal. */
export interface JournalEntry {
  name: string;
  firstVersion: string;
  lastVersion: string;
  passes: Pass[];
  /** Where a paused pass stopped, which the next invocation resumes from; absent between passes. */
  checkpoint?: unknown;
  completedAt?: string;
}

/** The counts of a pass so far. */
export interface Counts {
  scanned: number;
  changed: number;
}

const text = { type: "string", required: true } as const;

function journalEntity(client: DynamoDBDocumentClient, tables: Tables) {
  return new Entity(
    {
      model: { entity: "migration", service: "heat", version: ITEM_VERSION },
      attributes: {
        name: text,
        firstVersion: text,
        lastVersion: text,
        passes: { type: CustomAttributeType<Pass[]>("any"), required: true },
        checkpoint: { type: CustomAttributeType<unknown>("any") },
        completedAt: { type: "string" },
      },
      indexes: {
        primary: {
          pk: { field: KEY.pk, composite: [], template: TEMPLATES.migrationsPk, casing: "none" },
          sk: { field: KEY.sk, composite: ["name"], template: TEMPLATES.migration, casing: "none" },
        },
      },
    },
    { client, table: tables.player },
  );
}

type Stored = EntityItem<ReturnType<typeof journalEntity>>;

/** ElectroDB drops an attribute its entity does not declare; this fails to compile instead. */
type NothingUndeclared<Undeclared extends never> = Undeclared;
export type EntityCoversTheEntry = NothingUndeclared<Exclude<keyof JournalEntry, keyof Stored>>;

function entryOf(item: Stored): JournalEntry {
  const { name, firstVersion, lastVersion, passes, checkpoint, completedAt } = item;
  return {
    name,
    firstVersion,
    lastVersion,
    passes,
    ...(checkpoint === undefined ? {} : { checkpoint }),
    ...(completedAt === undefined ? {} : { completedAt }),
  };
}

/** The journal's reads and writes. Strongly consistent, so an invocation reads what the one before it wrote. */
export class Journal {
  private readonly entity;

  constructor(client: DynamoDBDocumentClient, tables: Tables) {
    this.entity = journalEntity(client, tables);
  }

  /** Every migration the journal holds, by name. */
  async entries(): Promise<Map<string, JournalEntry>> {
    const { data } = await this.entity.query.primary({}).go({ pages: "all", consistent: true });
    return new Map(data.map((item) => [item.name, entryOf(item)]));
  }

  async entry(name: string): Promise<JournalEntry | undefined> {
    const { data } = await this.entity.get({ name }).go({ consistent: true });
    return data === null ? undefined : entryOf(data);
  }

  /**
   * Writes the entry whole. One run at a time is the pipeline's, by the
   * apply's concurrency group, so the journal holds no lock and the write
   * no condition (decision 0068).
   */
  async put(entry: JournalEntry): Promise<void> {
    await this.entity.put(entry).go();
  }
}

/** The pass `version` has open: the last one, when that version ran it and it is paused. */
export function pausedPass(entry: JournalEntry | undefined, version: string): Pass | undefined {
  const last = entry?.passes.at(-1);
  return last?.version === version && last.endedAt === undefined ? last : undefined;
}

/**
 * Whether the run skips the migration: it is complete, or this version has
 * finished a pass of it already. The second is what keeps an invocation that
 * follows one which answered "more to do" from running an open migration's
 * pass again; the next deploy's version runs it.
 */
export function isDone(entry: JournalEntry | undefined, version: string): boolean {
  if (entry === undefined) return false;
  if (entry.completedAt !== undefined) return true;
  const last = entry.passes.at(-1);
  return last?.version === version && last.endedAt !== undefined;
}

/** The entry with the pass `version` is running brought up to `counts`, and `endedAt` set when the pass is finished. */
function withPass(entry: JournalEntry | undefined, name: string, version: string, counts: Counts, now: string, endedAt?: string): JournalEntry {
  const open = pausedPass(entry, version);
  const pass: Pass = { version, startedAt: open?.startedAt ?? now, scanned: counts.scanned, changed: counts.changed, ...(endedAt === undefined ? {} : { endedAt }) };
  const earlier = open === undefined ? (entry?.passes ?? []) : (entry?.passes.slice(0, -1) ?? []);
  return {
    name,
    firstVersion: entry?.firstVersion ?? version,
    lastVersion: version,
    passes: [...earlier, pass],
    ...(entry?.completedAt === undefined ? {} : { completedAt: entry.completedAt }),
  };
}

/** The entry with a pass paused at `checkpoint`. */
export function paused(entry: JournalEntry | undefined, name: string, version: string, counts: Counts, checkpoint: unknown, now: string): JournalEntry {
  return { ...withPass(entry, name, version, counts, now), checkpoint };
}

/**
 * The entry with a pass finished: complete when a later version than the
 * first ran it, or when the stack's previous and current versions are one;
 * open otherwise. An unknown previous version leaves it open, which costs one
 * more pass at the next deploy and nothing else.
 */
export function finished(entry: JournalEntry | undefined, name: string, version: string, previousVersion: string | undefined, counts: Counts, now: string): JournalEntry {
  const next = withPass(entry, name, version, counts, now, now);
  const completes = next.firstVersion !== version || previousVersion === version;
  return completes ? { ...next, completedAt: entry?.completedAt ?? now } : next;
}

/**
 * Umzug's storage over the journal (decision 0068): it reports as executed
 * what `isDone` says, and logs a finished pass. Umzug logs a migration after
 * its `up` resolves, so a pass that pauses or fails is never logged here:
 * `pause` writes a paused pass itself, and a failure leaves the journal as
 * the last write left it.
 */
export function journalStorage(journal: Journal, version: string, previousVersion: string | undefined, countsOf: (name: string) => Counts, now: () => string): UmzugStorage {
  return {
    async executed() {
      const entries = await journal.entries();
      return [...entries.values()].filter((entry) => isDone(entry, version)).map((entry) => entry.name);
    },
    async logMigration({ name }) {
      await journal.put(finished(await journal.entry(name), name, version, previousVersion, countsOf(name), now()));
    },
    unlogMigration({ name }) {
      return Promise.reject(new Error(`${name}: a migration is rolled forward, never back (decision 0068)`));
    },
  };
}
