import { randomUUID } from "node:crypto";

import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { Context as LambdaContext } from "aws-lambda";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { LOCATIONS, MATERIALS, must, STARTING_LOCATION, warehouseCapacity } from "@heat/engine";

import type { Tables } from "../src/db/client.js";
import { CampChanged, type EarnedUnlock, grantCause, Repository, TransactionConflict } from "../src/db/repository.js";
import { logger } from "../src/observability.js";
import { grantResources } from "../src/playtest/grant.js";
import { Conflict } from "../src/refusals.js";
import { SETTLE_ATTEMPTS } from "../src/submit.js";
import { type Checked, refusing } from "./checks.js";
import { balances, build, connected, ledgerItems, player, putUnlock, stock, storedItem } from "./data.js";
import { type Handler, loadPlaytestHandler, post } from "./event.js";
import { cancelled, everyInterleaving, winnerBefore } from "./race.js";
import { BAD_USER_INPUT, refusal } from "./refusal.js";

/**
 * A sandbox stack's grant (decision 0067): the verb against DynamoDB Local,
 * and the playtest function's handler with the event API Gateway sends.
 */

let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;
let handler: Handler;
let grantRequest: Checked;

beforeAll(async () => {
  ({ db, tables, repo } = connected());
  handler = await loadPlaytestHandler();
  grantRequest = (await import("../src/playtest/handler.js")).GrantRequest;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const at = STARTING_LOCATION;
const highcrag = must(LOCATIONS.find((l) => l.unlock !== undefined), "a location that needs an unlock");
const road = must(highcrag.unlock, "its unlock");
const cap = warehouseCapacity(1);
const full = (amount: number) => Object.fromEntries(MATERIALS.map((m) => [m, amount]));

/** The player's ledger entries, by sort key, with each one's delta and what the cap lost. */
async function ledger(p: string): Promise<Record<string, { delta: unknown; lost: unknown }>> {
  const items = await ledgerItems(db, tables.player, p);
  return Object.fromEntries(items.map((e) => [String(e["SK"]), { delta: e["delta"], lost: e["lost"] }]));
}

/** What the ledger says each material's balance is: the sum of its entries' deltas. */
async function ledgerBalances(p: string): Promise<Record<string, number>> {
  const sums: Record<string, number> = {};
  for (const [sk, { delta }] of Object.entries(await ledger(p))) {
    const material = must(sk.split("#").at(-1), "an entry's material");
    sums[material] = (sums[material] ?? 0) + Number(delta);
  }
  return sums;
}

/** The grant's own record as stored, or undefined. */
const grantRecord = (p: string, requestId: string) => storedItem(db, tables.player, { PK: `PLAYER#${p}`, SK: `GRANT#${requestId}` });

describe("grant: the verb", () => {
  it("fills every material to a level-1 warehouse's cap, one ledger entry each, which account for the balances", async () => {
    const p = player();
    const requestId = randomUUID();
    const granted = await grantResources(repo, p, at, requestId);
    expect(granted).toMatchObject({ location: at, warehouseLevel: 1, lost: [], repeated: false });
    expect(granted.credited).toEqual(MATERIALS.map((material) => ({ material, amount: cap })));
    expect(await balances(repo, p, at)).toEqual(full(cap));
    expect(await ledger(p)).toEqual(Object.fromEntries(MATERIALS.map((m) => [`LEDGER#${grantCause(requestId)}#grant#${m}`, { delta: cap, lost: 0 }])));
    expect(await ledgerBalances(p)).toEqual(await balances(repo, p, at));
  });

  it("credits a named resource up to the cap and records what the cap lost", async () => {
    const p = player();
    await stock(repo, p, at, { "pine-logs": cap - 10 });
    const requestId = randomUUID();
    const granted = await grantResources(repo, p, at, requestId, [{ material: "pine-logs", amount: 30 }]);
    expect(granted).toMatchObject({ credited: [{ material: "pine-logs", amount: 10 }], lost: [{ material: "pine-logs", amount: 20 }] });
    expect(await balances(repo, p, at)).toEqual({ "pine-logs": cap });
    expect(await ledger(p)).toEqual({ [`LEDGER#${grantCause(requestId)}#grant#pine-logs`]: { delta: 10, lost: 20 } });
  });

  it("fills to the cap of the warehouse the camp has built", async () => {
    const p = player();
    await build(repo, p, at, "warehouse", 2);
    await grantResources(repo, p, at, randomUUID());
    expect(await balances(repo, p, at)).toEqual(full(warehouseCapacity(2)));
  });

  it("writes the grant's record, where and what it asked for, beside its entries", async () => {
    const p = player();
    const requestId = randomUUID();
    await grantResources(repo, p, at, requestId, [{ material: "copper-ore", amount: 5 }]);
    expect(await grantRecord(p, requestId)).toMatchObject({ location: at, requestId, resources: [{ material: "copper-ore", amount: 5 }] });
  });

  it("credits nothing to a camp already full, and still writes the grant's record, so a retry after spending credits nothing", async () => {
    const p = player();
    await stock(repo, p, at, full(cap));
    const requestId = randomUUID();
    expect(await grantResources(repo, p, at, requestId)).toMatchObject({ credited: [], lost: [], repeated: false });
    expect(await ledger(p)).toEqual({});
    expect(await grantRecord(p, requestId)).toMatchObject({ location: at });
    expect((await grantRecord(p, requestId))?.["resources"]).toBeUndefined();
    await stock(repo, p, at, { "copper-ore": 0 });
    expect(await grantResources(repo, p, at, requestId)).toMatchObject({ credited: [], repeated: true });
    expect(await balances(repo, p, at)).toMatchObject({ "copper-ore": 0 });
  });

  it("credits nothing on a repeated request, and answers the camp as it is", async () => {
    const p = player();
    const requestId = randomUUID();
    await grantResources(repo, p, at, requestId, [{ material: "copper-ore", amount: 5 }]);
    const again = await grantResources(repo, p, at, requestId, [{ material: "copper-ore", amount: 5 }]);
    expect(again).toMatchObject({ credited: [], lost: [], repeated: true, holdings: [{ material: "copper-ore", balance: 5 }] });
    expect(await balances(repo, p, at)).toEqual({ "copper-ore": 5 });
  });

  it("answers a repeat that names the same resources in another order as a repeat", async () => {
    const p = player();
    const requestId = randomUUID();
    await grantResources(repo, p, at, requestId, [{ material: "copper-ore", amount: 5 }, { material: "stone", amount: 3 }]);
    expect(await grantResources(repo, p, at, requestId, [{ material: "stone", amount: 3 }, { material: "copper-ore", amount: 5 }])).toMatchObject({ repeated: true });
    expect(await balances(repo, p, at)).toEqual({ "copper-ore": 5, stone: 3 });
  });

  it.each([
    { name: "other resources", again: [{ material: "pine-logs" as const, amount: 5 }] },
    { name: "another amount", again: [{ material: "copper-ore" as const, amount: 6 }] },
    { name: "a fill", again: undefined },
  ])("refuses the request id reused for $name as malformed, and credits nothing", async ({ again }) => {
    const p = player();
    const requestId = randomUUID();
    await grantResources(repo, p, at, requestId, [{ material: "copper-ore", amount: 5 }]);
    expect(await refusal(grantResources(repo, p, at, requestId, again))).toMatchObject({ ...BAD_USER_INPUT, message: `the request id ${requestId} was used for another grant` });
    expect(await balances(repo, p, at)).toEqual({ "copper-ore": 5 });
    expect(await ledgerBalances(p)).toEqual({ "copper-ore": 5 });
  });

  it("refuses the request id reused at another location as malformed, and credits nothing there", async () => {
    const p = player();
    await putUnlock(db, tables.player, p, road);
    const requestId = randomUUID();
    await grantResources(repo, p, at, requestId, [{ material: "copper-ore", amount: 5 }]);
    expect(await refusal(grantResources(repo, p, highcrag.id, requestId, [{ material: "copper-ore", amount: 5 }]))).toMatchObject(BAD_USER_INPUT);
    expect(await balances(repo, p, highcrag.id)).toEqual({});
  });

  it("refuses a location the player has not unlocked, by its read, and writes nothing", async () => {
    const p = player();
    expect(await refusal(grantResources(repo, p, highcrag.id, randomUUID()))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(grantResources(repo, p, "nowhere", randomUUID()))).toMatchObject(BAD_USER_INPUT);
    expect(await ledger(p)).toEqual({});
  });

  it("refuses a location the player has not unlocked by its transaction, when the read says otherwise", async () => {
    const p = player();
    const held: EarnedUnlock = { unlock: road, earnedAt: new Date().toISOString(), adventureId: randomUUID() };
    // The read is made to say the unlock is held; the transaction's condition on the unlock's item still refuses.
    const fooled = new Proxy(repo, {
      get: (target, key, receiver): unknown =>
        key === "unlocks" ? () => Promise.resolve([held]) : (Reflect.get(target, key, receiver) as unknown),
    });
    const requestId = randomUUID();
    expect(await refusal(grantResources(fooled, p, highcrag.id, requestId))).toMatchObject(BAD_USER_INPUT);
    expect(await balances(repo, p, highcrag.id)).toEqual({});
    expect(await grantRecord(p, requestId)).toBeUndefined();
  });

  it("grants at a location once the player holds its unlock, into that camp's own stock", async () => {
    const p = player();
    await putUnlock(db, tables.player, p, road);
    await grantResources(repo, p, highcrag.id, randomUUID(), [{ material: "stone", amount: 40 }]);
    expect(await balances(repo, p, highcrag.id)).toEqual({ stone: 40 });
    expect(await balances(repo, p, at)).toEqual({});
  });

  it("reads the camp again when a balance moves between its read and its write, wherever the move lands", async () => {
    const interleavings = await everyInterleaving(async (k) => {
      const p = player();
      const race = winnerBefore(repo, k, () => stock(repo, p, at, { "pine-logs": 50 }));
      await grantResources(race.repo, p, at, randomUUID(), [{ material: "pine-logs", amount: cap }]);
      expect(await balances(repo, p, at)).toEqual({ "pine-logs": cap });
      return race.ran();
    });
    expect(interleavings).toBeGreaterThan(0);
  });

  it("caps two grants that race for the same holding at the warehouse's cap together", async () => {
    const interleavings = await everyInterleaving(async (k) => {
      const p = player();
      const race = winnerBefore(repo, k, () => grantResources(repo, p, at, randomUUID(), [{ material: "hide", amount: 70 }]));
      await grantResources(race.repo, p, at, randomUUID(), [{ material: "hide", amount: 70 }]);
      // Past the loser's last call the winner never runs, and the loser's 70 is all there is.
      const hide = race.ran() ? cap : 70;
      expect(await balances(repo, p, at)).toEqual({ hide });
      expect(await ledgerBalances(p)).toEqual({ hide });
      return race.ran();
    });
    expect(interleavings).toBeGreaterThan(0);
  });

  it("runs again from its first read when another transaction still committing cancels it, and caps the two together", async () => {
    const interleavings = await everyInterleaving(async (k) => {
      const p = player();
      const race = cancelled(repo, "grant", new TransactionConflict("conflict"), k, () => grantResources(repo, p, at, randomUUID(), [{ material: "hide", amount: 70 }]));
      await grantResources(race.repo, p, at, randomUUID(), [{ material: "hide", amount: 70 }]);
      const hide = race.ran() ? cap : 70;
      expect(await balances(repo, p, at)).toEqual({ hide });
      expect(await ledgerBalances(p)).toEqual({ hide });
      return race.ran();
    });
    expect(interleavings).toBeGreaterThan(0);
  });

  it("answers Conflict when the camp moves on every attempt, and writes nothing", async () => {
    const p = player();
    const grant = vi.spyOn(Repository.prototype, "grant").mockRejectedValue(new CampChanged("condition failed"));
    expect(await refusal(grantResources(repo, p, at, randomUUID()))).toBeInstanceOf(Conflict);
    expect(grant).toHaveBeenCalledTimes(SETTLE_ATTEMPTS);
    expect(await balances(repo, p, at)).toEqual({});
  });
});

/** The handler's answer: its status and its JSON body. */
async function send(body: string, playerId?: string): Promise<{ status: number | undefined; body: Record<string, unknown> }> {
  const res = await handler(post("/playtest/grant", body, playerId), {} as LambdaContext);
  return { status: res.statusCode, body: JSON.parse(res.body ?? "{}") as Record<string, unknown> };
}

const body = (resources?: unknown) => ({ location: at, requestId: randomUUID(), ...(resources === undefined ? {} : { resources }) });

/**
 * One body for each check of the request's schema, with the words it is
 * refused in (docs/standards/graphql.md, rule 30): the test below walks
 * `GrantRequest` and counts its checks against these, so a check added later
 * fails it until it has a case.
 */
const CHECKS: readonly { name: string; body: unknown; words: string }[] = [
  { name: "no location", body: { location: "", requestId: randomUUID() }, words: "a location is named" },
  { name: "a request id that is no UUID", body: { location: at, requestId: "r-1" }, words: "a request id is a UUID" },
  { name: "an amount that is not whole", body: body([{ material: "copper-ore", amount: 1.5 }]), words: "an amount is a whole number" },
  { name: "an amount of nothing", body: body([{ material: "copper-ore", amount: 0 }]), words: "an amount is above zero" },
  { name: "more resources than there are materials", body: body([...MATERIALS, "copper-ore"].map((material) => ({ material, amount: 1 }))), words: `at most ${MATERIALS.length} resources` },
  { name: "a material named twice", body: body([{ material: "copper-ore", amount: 1 }, { material: "copper-ore", amount: 2 }]), words: "each material is named once" },
];

/** What a type alone refuses, which the walk does not count: a plain route has no GraphQL type in front of zod. */
const TYPES: readonly { name: string; body: unknown; words: string }[] = [
  { name: "a material the content does not have", body: body([{ material: "gold", amount: 1 }]), words: `a material is one of ${MATERIALS.join(", ")}` },
];

describe("the playtest function's handler", () => {
  it("grants into the caller's own camp, whatever the body names", async () => {
    const p = player();
    const other = player();
    const { status, body: answered } = await send(JSON.stringify({ location: at, requestId: randomUUID(), playerId: other }), p);
    expect(status).toBe(200);
    expect(answered).toMatchObject({ location: at, repeated: false });
    expect(await balances(repo, p, at)).toEqual(full(cap));
    expect(await balances(repo, other, at)).toEqual({});
  });

  it("refuses a caller with no subject with 401, which the authorizer makes unreachable", async () => {
    expect((await send(JSON.stringify(body()))).status).toBe(401);
  });

  it("refuses a body that is not JSON with 400", async () => {
    expect(await send("not json", player())).toEqual({ status: 400, body: { message: "the body is not JSON" } });
  });

  it("has a case for every check of the request's schema", () => {
    expect(CHECKS).toHaveLength(refusing(grantRequest));
  });

  it.each([...CHECKS, ...TYPES])("refuses $name with 400, in its words", async ({ body: sent, words }) => {
    const p = player();
    const answer = await send(JSON.stringify(sent), p);
    expect(answer.status).toBe(400);
    expect(String(answer.body["message"])).toContain(words);
    expect(await balances(repo, p, at)).toEqual({});
  });

  it("refuses a location the caller has no camp at with 400", async () => {
    const answer = await send(JSON.stringify({ location: highcrag.id, requestId: randomUUID() }), player());
    expect(answer).toEqual({ status: 400, body: { message: `there is no camp of yours at ${highcrag.id}` } });
  });

  it("answers 409 when the camp kept changing", async () => {
    vi.spyOn(Repository.prototype, "grant").mockRejectedValue(new CampChanged("condition failed"));
    const answer = await send(JSON.stringify(body()), player());
    expect(answer).toEqual({ status: 409, body: { message: "the camp kept changing while granting; nothing was granted" } });
  });

  it("logs one line per request, with its route, status and duration, and a warning with a refusal's words", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    await send(JSON.stringify(body()), player());
    await send("not json", player());
    expect(info.mock.calls.map(([message, fields]) => [message, fields])).toEqual([
      ["playtest request", { route: "POST /playtest/grant", status: 200, durationMs: expect.any(Number) as unknown }],
      ["playtest request", { route: "POST /playtest/grant", status: 400, durationMs: expect.any(Number) as unknown }],
    ]);
    expect(warn.mock.calls).toEqual([["playtest refused", { route: "POST /playtest/grant", status: 400, error: "the body is not JSON" }]]);
  });
});
