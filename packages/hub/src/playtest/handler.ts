import { injectLambdaContext } from "@aws-lambda-powertools/logger/middleware";
import { logMetrics } from "@aws-lambda-powertools/metrics/middleware";
import middy from "@middy/core";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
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
 * location, a request id that makes a repeat credit nothing, and the
 * resources, every material to the cap when none are named. The caller is the
 * token's subject alone, so a grant reaches only the caller's own camps.
 *
 * Answers 200 with what was granted, 400 for a body or a location refused,
 * 401 with no subject, which the authorizer makes unreachable, and 409 when
 * the camp kept changing.
 */

const GrantRequest = z.object({
  location: z.string().check(z.minLength(1, "a location is named")),
  requestId: z.uuid("a request id is a UUID").check(z.toLowerCase()),
  resources: z.optional(
    z
      .array(z.object({ material: z.enum(MATERIALS, `a material is one of ${MATERIALS.join(", ")}`), amount: z.int().check(z.positive("an amount is above zero")) }))
      .check(z.maxLength(MATERIALS.length, `at most ${MATERIALS.length} resources`)),
  ),
});

const config = configFromEnv();
const repo = new Repository(createDocumentClient(config), config.tables);

const answer = (statusCode: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function grant(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const playerId = playerIdFromEvent(event);
  if (playerId === undefined) return answer(401, { message: "not signed in" });
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "");
  } catch {
    return answer(400, { message: "the body is not JSON" });
  }
  const request = GrantRequest.safeParse(body);
  if (!request.success) return answer(400, { message: request.error.issues.map((i) => i.message).join("; ") });
  const { location, requestId, resources } = request.data;
  try {
    return answer(200, await grantResources(repo, playerId, location, requestId, resources));
  } catch (e) {
    if (e instanceof GraphQLError && e.extensions["code"] === "BAD_USER_INPUT") return answer(400, { message: e.message });
    if (e instanceof Conflict) return answer(409, { message: e.message });
    throw e;
  }
}

/** Powertools' two middlewares, as the hub has them (decision 0040). */
export const handler = middy((event: APIGatewayProxyEventV2) => grant(event), { timeoutEarlyInMillis: 0 })
  .use(injectLambdaContext(logger))
  .use(logMetrics(metrics, { captureColdStartMetric: true }));
