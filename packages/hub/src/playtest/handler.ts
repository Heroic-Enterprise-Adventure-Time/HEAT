import { injectLambdaContext } from "@aws-lambda-powertools/logger/middleware";
import { logMetrics } from "@aws-lambda-powertools/metrics/middleware";
import middy from "@middy/core";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { GraphQLError } from "graphql";
import * as z from "zod/mini";

import { MATERIALS } from "@heat/engine";

import { playerIdFromEvent } from "../context.js";
import { configFromEnv, createDocumentClient } from "../db/client.js";
import { Repository } from "../db/repository.js";
import { logger, metrics } from "../observability.js";
import { Conflict } from "../refusals.js";
import { grantResources } from "./grant.js";

/**
 * The playtest function (decision 0067): `POST /playtest/grant` on a sandbox
 * stack's API, behind the stack's JWT authorizer like every route, and in no
 * other environment, because only the sandbox root deploys this function
 * (manifest.json, `sandboxOnly`; terraform/modules/environment,
 * `sandbox_only_functions`). Its own bundle: nothing in the hub imports this
 * directory, which lint holds, so the hub's code in dev and prod has none of
 * it.
 *
 * It is not GraphQL: the hub's schema is one for every environment, printed
 * and committed (docs/standards/typescript.md, rule 11), and a field that
 * exists on a sandbox stack alone would make it two. The body is JSON,
 * checked by zod as the hub's inputs are (decision 0039): the camp's
 * location, a request id that names the grant, and the resources, each
 * material once, every material to the cap when none are named. The caller is
 * the token's subject alone, so a grant reaches only the caller's own camps.
 *
 * Answers 200 with what was granted, 400 for a body or a location refused,
 * 401 with no subject, which the authorizer makes unreachable, and 409 when
 * the camp kept changing. It logs as the hub does, through the Powertools
 * logger (docs/standards/graphql.md, rules 16 and 31): one line per request
 * with the route, the status and the duration, and a warning for each
 * refusal with its words, never the body.
 */

const ROUTE = "POST /playtest/grant";

/** The body's checks, exported so that the test walks them (docs/standards/graphql.md, rule 30). */
export const GrantRequest = z.object({
  location: z.string().check(z.minLength(1, "a location is named")),
  requestId: z.uuid("a request id is a UUID").check(z.toLowerCase()),
  resources: z.optional(
    z
      .array(z.object({ material: z.enum(MATERIALS, `a material is one of ${MATERIALS.join(", ")}`), amount: z.int("an amount is a whole number").check(z.positive("an amount is above zero")) }))
      .check(
        z.maxLength(MATERIALS.length, `at most ${MATERIALS.length} resources`),
        z.refine((resources) => new Set(resources.map((r) => r.material)).size === resources.length, "each material is named once"),
      ),
  ),
});

const config = configFromEnv();
const repo = new Repository(createDocumentClient(config), config.tables);

const answer = (statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** A refusal, answered and logged with its words: the one piece of the request a warning may carry (graphql.md, rule 16). */
function refuse(statusCode: number, message: string): APIGatewayProxyStructuredResultV2 {
  logger.warn("playtest refused", { route: ROUTE, status: statusCode, error: message });
  return answer(statusCode, { message });
}

async function grant(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const playerId = playerIdFromEvent(event);
  if (playerId === undefined) return refuse(401, "not signed in");
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "");
  } catch {
    return refuse(400, "the body is not JSON");
  }
  const request = GrantRequest.safeParse(body);
  if (!request.success) return refuse(400, request.error.issues.map((i) => i.message).join("; "));
  const { location, requestId, resources } = request.data;
  try {
    return answer(200, await grantResources(repo, playerId, location, requestId, resources));
  } catch (e) {
    if (e instanceof GraphQLError && e.extensions["code"] === "BAD_USER_INPUT") return refuse(400, e.message);
    if (e instanceof Conflict) return refuse(409, e.message);
    throw e;
  }
}

/** The request's line: its route, the status answered and how long it took. */
async function logged(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const started = performance.now();
  const result = await grant(event);
  logger.info("playtest request", { route: ROUTE, status: result.statusCode ?? null, durationMs: Math.round(performance.now() - started) });
  return result;
}

/** Powertools' two middlewares, as the hub has them (decision 0040). */
export const handler = middy((event: APIGatewayProxyEventV2) => logged(event), { timeoutEarlyInMillis: 0 })
  .use(injectLambdaContext(logger))
  .use(logMetrics(metrics, { captureColdStartMetric: true }));
