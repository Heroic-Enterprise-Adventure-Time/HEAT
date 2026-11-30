import type { Migration } from "./migration.js";

/**
 * The first migration, which changes nothing (the owner, 2026-11-29,
 * Issue-470). It is there so that the step, the journal's item and its read
 * through the audit profile are proved in every environment before a
 * migration moves data: its first pass in each environment records it, and
 * the next deploy's completes it.
 */
export const theJournalBegins: Migration = {
  name: "0001-the-journal-begins",
  up: () => Promise.resolve(),
};
