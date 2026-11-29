import { randomUUID } from "node:crypto";

import { type DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { Context as LambdaContext } from "aws-lambda";
import { beforeAll, describe, expect, it } from "vitest";

import { LOCATIONS, MATERIALS, must, STARTING_LOCATION, warehouseCapacity } from "@heat/engine";

import type { Tables } from "../src/db/client.js";
import { type EarnedUnlock, grantCause, type Repository } from "../src/db/repository.js";
import { grantResources } from "../src/playtest/grant.js";
import { balances, build, connected, player, putUnlock, stock } from "./data.js";
import { type Handler, loadPlaytestHandler, post } from "./event.js";
import { everyInterleaving, winnerBefore } from "./race.js";
import { BAD_USER_INPUT, refusal } from "./refusal.js";

/**
 * A sandbox stack's grant (decision 0067): the verb against DynamoDB Local,
 * and the playtest function's handler with the event API Gateway sends.
 */

let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;
let handler: Handler;

beforeAll(async () => {
  ({ db, tables, repo } = connected());
  handler = await loadPlaytestHandler();
});

const at = STARTING_LOCATION;
const highcrag = must(LOCATIONS.find((l) => l.unlock !== undefined), "a location that needs an unlock");
const road = must(highcrag.unlock, "its unlock");
const cap = warehouseCapacity(1);
const full = (amount: number) => Object.fromEntries(MATERIALS.map((m) => [m, amount]));

/** The player's ledger entries, by sort key, with each one's delta and what the cap lost. */
async function ledger(p: string): Promise<Record<string, { delta: unknown; lost: unknown }>> {
  const r = await db.send(
    new QueryCommand({
      TableName: tables.player,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
      ExpressionAttributeValues: { ":pk": `PLAYER#${p}`, ":sk": "LEDGER#" },
      ConsistentRead: true,
    }),
  );
  const items: Record<string, unknown>[] = r.Items ?? [];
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
    await stock(repo, p, at, { timber: cap - 10 });
    const requestId = randomUUID();
    const granted = await grantResources(repo, p, at, requestId, [{ material: "timber", amount: 30 }]);
    expect(granted).toMatchObject({ credited: [{ material: "timber", amount: 10 }], lost: [{ material: "timber", amount: 20 }] });
    expect(await balances(repo, p, at)).toEqual({ timber: cap });
    expect(await ledger(p)).toEqual({ [`LEDGER#${grantCause(requestId)}#grant#timber`]: { delta: 10, lost: 20 } });
  });

  it("fills to the cap of the warehouse the camp has built", async () => {
    const p = player();
    await build(repo, p, at, "warehouse", 2);
    await grantResources(repo, p, at, randomUUID());
    expect(await balances(repo, p, at)).toEqual(full(warehouseCapacity(2)));
  });

  it("credits nothing to a camp already full, and writes no entry", async () => {
    const p = player();
    await stock(repo, p, at, full(cap));
    expect(await grantResources(repo, p, at, randomUUID())).toMatchObject({ credited: [], lost: [], repeated: false });
    expect(await ledger(p)).toEqual({});
  });

  it("credits nothing on a repeated request, and answers the camp as it is", async () => {
    const p = player();
    const requestId = randomUUID();
    await grantResources(repo, p, at, requestId, [{ material: "ore", amount: 5 }]);
    const again = await grantResources(repo, p, at, requestId, [{ material: "ore", amount: 5 }]);
    expect(again).toMatchObject({ credited: [], lost: [], repeated: true, holdings: [{ material: "ore", balance: 5 }] });
    expect(await balances(repo, p, at)).toEqual({ ore: 5 });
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
    expect(await refusal(grantResources(fooled, p, highcrag.id, randomUUID()))).toMatchObject(BAD_USER_INPUT);
    expect(await balances(repo, p, highcrag.id)).toEqual({});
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
      const race = winnerBefore(repo, k, () => stock(repo, p, at, { timber: 50 }));
      await grantResources(race.repo, p, at, randomUUID(), [{ material: "timber", amount: cap }]);
      expect(await balances(repo, p, at)).toEqual({ timber: cap });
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
});

/** The handler's answer: its status and its JSON body. */
async function send(body: string, playerId?: string): Promise<{ status: number | undefined; body: Record<string, unknown> }> {
  const res = await handler(post("/playtest/grant", body, playerId), {} as LambdaContext);
  return { status: res.statusCode, body: JSON.parse(res.body ?? "{}") as Record<string, unknown> };
}

/** Each body the request's checks refuse, with the words it is refused in: one case per check (graphql.md, rule 30, held here too). */
const REFUSED: readonly { name: string; body: unknown; words: string }[] = [
  { name: "no location", body: { location: "", requestId: randomUUID() }, words: "a location is named" },
  { name: "a request id that is no UUID", body: { location: at, requestId: "r-1" }, words: "a request id is a UUID" },
  { name: "a material the content does not have", body: { location: at, requestId: randomUUID(), resources: [{ material: "gold", amount: 1 }] }, words: `a material is one of ${MATERIALS.join(", ")}` },
  { name: "an amount of nothing", body: { location: at, requestId: randomUUID(), resources: [{ material: "ore", amount: 0 }] }, words: "an amount is above zero" },
  {
    name: "more resources than there are materials",
    body: { location: at, requestId: randomUUID(), resources: [...MATERIALS, "ore"].map((material) => ({ material, amount: 1 })) },
    words: `at most ${MATERIALS.length} resources`,
  },
];

describe("the playtest function's handler", () => {
  it("grants into the caller's own camp, whatever the body names", async () => {
    const p = player();
    const other = player();
    const { status, body } = await send(JSON.stringify({ location: at, requestId: randomUUID(), playerId: other }), p);
    expect(status).toBe(200);
    expect(body).toMatchObject({ location: at, repeated: false });
    expect(await balances(repo, p, at)).toEqual(full(cap));
    expect(await balances(repo, other, at)).toEqual({});
  });

  it("refuses a caller with no subject with 401, which the authorizer makes unreachable", async () => {
    expect((await send(JSON.stringify({ location: at, requestId: randomUUID() }))).status).toBe(401);
  });

  it("refuses a body that is not JSON with 400", async () => {
    expect(await send("not json", player())).toEqual({ status: 400, body: { message: "the body is not JSON" } });
  });

  it.each(REFUSED)("refuses $name with 400, in its words", async ({ body, words }) => {
    const p = player();
    const answer = await send(JSON.stringify(body), p);
    expect(answer.status).toBe(400);
    expect(String(answer.body["message"])).toContain(words);
    expect(await balances(repo, p, at)).toEqual({});
  });

  it("refuses a location the caller has no camp at with 400", async () => {
    const answer = await send(JSON.stringify({ location: highcrag.id, requestId: randomUUID() }), player());
    expect(answer).toEqual({ status: 400, body: { message: `there is no camp of yours at ${highcrag.id}` } });
  });
});
