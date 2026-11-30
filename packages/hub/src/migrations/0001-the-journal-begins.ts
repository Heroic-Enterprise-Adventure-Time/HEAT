import type { Migration } from "./migration.js";

/**
 * The first migration, which changes nothing (the owner, 2026-11-29,
 * Issue-470). It is there so that the step and the journal's item are proved
 * in every environment before a migration moves data, as the job's summary
 * and the function's `migrate run` log line show; the agent's audit role
 * reads neither the table nor the log. Its first pass in each environment
 * records it, and completes it where the function's previous version is its
 * current one, as on a stack's first apply; elsewhere the next deploy's pass
 * completes it.
 */
export const theJournalBegins: Migration = {
  name: "0001-the-journal-begins",
  up: () => Promise.resolve(),
};
