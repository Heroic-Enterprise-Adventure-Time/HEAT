import { theJournalBegins } from "./0001-the-journal-begins.js";
import { copperOreAndPineLogs } from "./0002-copper-ore-and-pine-logs.js";
import type { Migration } from "./migration.js";

/**
 * Every data migration, in the order they run (decision 0068). The array is
 * the order: the function is one bundled file, so there is no glob. A
 * migration is added at the end and never edited once merged to `main`, and
 * its name is its module's, `<nnnn>-<what-it-does>`.
 */
export const MIGRATIONS: readonly Migration[] = [theJournalBegins, copperOreAndPineLogs];
