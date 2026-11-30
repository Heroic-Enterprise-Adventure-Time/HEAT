import { injectLambdaContext } from "@aws-lambda-powertools/logger/middleware";
import { logMetrics } from "@aws-lambda-powertools/metrics/middleware";
import middy from "@middy/core";
import type { Context as LambdaContext } from "aws-lambda";

import { configFromEnv, createDocumentClient } from "../db/client.js";
import { logger, metrics } from "../observability.js";
import { previousVersionFromEnv, versionFromEnv } from "../version.js";
import { MIGRATIONS } from "./list.js";
import { runMigrations, type RunReport } from "./runner.js";

/**
 * The migrate function (decision 0068): it has no route, and only the
 * pipeline invokes it, by scripts/migrate.sh, after every apply, under the
 * apply role. It runs the list against the environment's tables and answers
 * a report of where each migration stands, `more` while a pass paused at a
 * checkpoint, and `failed` when one failed, which the script turns into a red
 * step. Its own bundle and its own role: nothing in the hub imports this
 * directory, which lint holds, and the hub's role gains nothing of it.
 *
 * The event is ignored: what runs is the list less the journal, never what a
 * caller asks for. It logs as a function outside Apollo does
 * (docs/standards/graphql.md, rule 31): one line per invocation with what it
 * answered and how long it took, and Umzug's line per migration. That line,
 * `migrate run`, carries the whole report, which the runner builds from a
 * consistent read of the journal after the run: it is how the agent, whose
 * roles read no table item, reads an environment's journal, through the plan
 * role's read of its log group (decision 0068, the owner, 2026-11-29).
 */

const config = configFromEnv();
const client = createDocumentClient(config);
const version = versionFromEnv();
const previousVersion = previousVersionFromEnv();

async function migrate(context: LambdaContext): Promise<RunReport> {
  const started = performance.now();
  const report = await runMigrations(MIGRATIONS, { client, tables: config.tables, version, previousVersion, timeLeftMs: () => context.getRemainingTimeInMillis() });
  logger.info("migrate run", {
    version: report.version,
    previousVersion: previousVersion ?? null,
    more: report.more,
    failed: report.failed?.name ?? null,
    ran: report.migrations.filter((m) => m.ran).map((m) => m.name),
    migrations: report.migrations,
    durationMs: Math.round(performance.now() - started),
  });
  return report;
}

/** Powertools' two middlewares, as the hub has them (decision 0040). */
export const handler = middy((_event: unknown, context: LambdaContext) => migrate(context), { timeoutEarlyInMillis: 0 })
  .use(injectLambdaContext(logger))
  .use(logMetrics(metrics, { captureColdStartMetric: true }));
