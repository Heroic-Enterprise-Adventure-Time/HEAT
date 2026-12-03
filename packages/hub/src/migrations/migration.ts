import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

import type { Tables } from "../db/client.js";

/**
 * A data migration (decision 0068): a change to the items already stored,
 * shipped with the code that needs it, and listed once, in order, in
 * `list.ts`. Its name is its module's, `<nnnn>-<what-it-does>`, and the
 * journal's key. There is no `down`: a migration is rolled forward, and a
 * wrong one is corrected by a new one, because one merged to `main` has run
 * in `dev` by then and is never edited.
 *
 * A migration reads and writes the items as stored, through the document
 * client, because its subject is a shape the repository's entities no longer
 * state (docs/standards/graphql.md, rule 17). Every change it makes is
 * idempotent and conditional: one item, or the few items one fact is spread
 * over, in one write or one transaction, on the condition that what it read
 * is still there, so that a second run finds nothing to do for what the
 * first did and a run that fails partway is resumed by running it again.
 */
export interface Migration {
  readonly name: string;
  readonly up: (context: MigrationContext) => Promise<void>;
}

/**
 * What a migration is given for one pass: the tables and the client to reach
 * them, where an earlier invocation of the same pass stopped, a count of what
 * it scanned and changed for the journal, and the time left before the
 * function's timeout.
 */
export interface MigrationContext {
  readonly client: DynamoDBDocumentClient;
  readonly tables: Tables;
  /** Where the pass stopped last, as `pause` saved it; undefined at a pass's start. */
  readonly checkpoint: unknown;
  /**
   * The pass's number in the journal, from 1, the same for every invocation
   * that resumes it: what a migration names a write by when a later pass may
   * make the same write again, as a ledger entry for a holding folded twice
   * (Issue-471).
   */
  readonly pass: number;
  /** Adds to the pass's counts, which the journal keeps and the run's summary shows. */
  count(scanned: number, changed: number): void;
  /** How long the invocation has before the function's timeout, in milliseconds. */
  timeLeftMs(): number;
  /**
   * Saves `checkpoint` and the counts so far in the journal and stops the
   * run, which answers that there is more to do; the next invocation resumes
   * the pass from `checkpoint`. A migration calls it when `timeLeftMs` is
   * shorter than its next step needs.
   */
  pause(checkpoint: unknown): Promise<never>;
}

/** Thrown by `pause`: the pass is not finished and the run stops, answering that there is more to do. */
export class MoreToDo extends Error {
  constructor(readonly migration: string) {
    super(`${migration} paused at a checkpoint`);
    this.name = "MoreToDo";
  }
}
