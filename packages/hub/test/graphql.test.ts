import { randomUUID } from "node:crypto";

import { DeleteCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { Context as LambdaContext } from "aws-lambda";
import { constantCase, range } from "es-toolkit";
import { type GraphQLSchema, isInputObjectType, isObjectType } from "graphql";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { CART_CAPACITY, HALL_CAPACITY, LARGEST_ITEM_CAP, location, MAX_INPUT_LOG, MAX_PARTY, must, UNLOCK_IDS, WAREHOUSE_CAPACITY, warehouseCapacity } from "@heat/engine";

import type { Tables } from "../src/db/client.js";
import { Repository } from "../src/db/repository.js";
import { schema } from "../src/schema/schema.js";
import { MAX_ABILITY_ID, MAX_OVERRIDES } from "../src/submit.js";
import { type Checked, refusing } from "./checks.js";
import { build, connected, emptyResult, player, putParty, putRecentAdventure, putSettledAdventure, putUnlock, recentAdventure, settledAdventure, stock } from "./data.js";
import { event, type Handler, loadHandler } from "./event.js";
import { locationKeys } from "./keys.js";
import { smeltingLog } from "./plays.js";
import { VERSION } from "./versions.js";

/**
 * Drives the Lambda handler with synthesized HTTP API (payload 2.0) events,
 * the shape API Gateway sends after its JWT authorizer has validated the
 * token and attached the claims. Rule 2 of decision 0009: the handler is a
 * plain function of an event, so the test calls it like Lambda would.
 *
 * Every mutation takes one input object and answers a result union
 * (docs/standards/graphql.md, rules 5 and 6): the test reads `__typename`
 * as the client does, a refusal being a member of the union and malformed
 * input a GraphQLError in `errors`.
 */
let handler: Handler;
let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;

beforeAll(async () => {
  handler = await loadHandler();
  ({ db, tables, repo } = connected());
});

/** The handler's reply: the data the query selected, the errors, and the extensions. */
interface Reply<T> {
  data?: T;
  errors?: { message: string; path?: (string | number)[]; extensions?: Record<string, unknown> }[];
  extensions?: Record<string, unknown>;
}

/**
 * A query with the shape of the data it selects, `QUERY as Query<{ me: { id: string } }>`,
 * so that the reply is typed by the query that asked for it and not by the call.
 * The brand exists only in the type: the query is a string at run time.
 */
type Query<T> = string & { readonly selects: T };

/** A mutation's result union as the test selects it: the type name, and the success's field when it succeeded. */
type Result<K extends string, T> = { __typename: string } & Partial<Record<K, T>> & Record<string, unknown>;

function gql<T>(query: Query<T>, variables?: Record<string, unknown>, playerId?: string, headers?: Record<string, string>): Promise<Reply<T>>;
/** A plain string asks for nothing in particular, and its data is `unknown`. */
function gql(query: string, variables?: Record<string, unknown>, playerId?: string, headers?: Record<string, string>): Promise<Reply<unknown>>;
async function gql(query: string, variables: Record<string, unknown> = {}, playerId?: string, headers: Record<string, string> = {}): Promise<Reply<unknown>> {
  const res = await handler(event(query, variables, playerId, headers), {} as LambdaContext);
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.body ?? "{}") as Reply<unknown>;
}

/** A request Apollo refuses before executing it, which it answers with a 400 and the reason in `errors`. */
async function invalid(query: string, variables: Record<string, unknown>, playerId: string, headers: Record<string, string> = {}): Promise<Reply<unknown>> {
  const res = await handler(event(query, variables, playerId, headers), {} as LambdaContext);
  expect(res.statusCode).toBe(400);
  return JSON.parse(res.body ?? "{}") as Reply<unknown>;
}

/**
 * Every input field and argument the built schema holds a zod schema for,
 * `Type.field` or `Type.field(argument)`, with its count of refusing checks.
 * The schema is read from the options Pothos keeps on what it built, where the
 * validation plugin reads it too, as `access.test.ts` reads a scope; were an
 * upgrade to move the options, the walk would find nothing and the test fail.
 */
function checksOf(built: GraphQLSchema): Record<string, number> {
  const validate = (of: { extensions: object }) => ((of.extensions as Record<string, unknown>)["pothosOptions"] as { validate?: Checked } | undefined)?.validate;
  const found: [string, number][] = [];
  const note = (place: string, checked: Checked | undefined) => {
    if (checked) found.push([place, refusing(checked)]);
  };
  for (const type of Object.values(built.getTypeMap())) {
    if (isInputObjectType(type)) for (const field of Object.values(type.getFields())) note(`${type.name}.${field.name}`, validate(field));
    if (isObjectType(type)) {
      for (const field of Object.values(type.getFields())) for (const arg of field.args) note(`${type.name}.${field.name}(${arg.name})`, validate(arg));
    }
  }
  return Object.fromEntries(found);
}

const JOIN = `mutation { joinGame { ... on JoinGameSuccess { player { id name } } } }` as Query<{ joinGame: Result<"player", { id: string; name: string | null }> }>;
const START = `mutation($requestId: UUID!, $heroIds: [ID!]!) {
  startAdventure(input: { requestId: $requestId, location: "millbrook", jobId: "wolves-on-the-mill-road", heroIds: $heroIds }) {
    __typename
    ... on StartAdventureSuccess { adventure { id seed } }
    ... on AdventureOpen { adventureId }
  }
}` as Query<{ startAdventure: Result<"adventure", { id: string; seed: string }> }>;
const RECRUIT = `mutation($id: UUID!) {
  recruitHero(input: { location: "millbrook", unitType: VILLAGER, requestId: $id }) {
    __typename
    ... on RecruitHeroSuccess { hero { id name unitType spriteSet status } }
    ... on Error { message }
  }
}` as Query<{ recruitHero: Result<"hero", { id: string; name: string; unitType: string; spriteSet: string; status: string }> }>;
const RETIRE = `mutation($id: ID!) {
  retireHero(input: { heroId: $id }) {
    __typename
    ... on RetireHeroSuccess { hero { id status retiredAt } }
  }
}` as Query<{ retireHero: Result<"hero", { id: string; status: string; retiredAt: string | null }> }>;
const CRAFT = `mutation($requestId: UUID!, $heroId: ID!, $count: PositiveInt!, $inputLog: [NonNegativeInt!] = []) {
  craftRecipe(input: { requestId: $requestId, location: "millbrook", recipe: "smelt-copper", heroId: $heroId, count: $count, inputLog: $inputLog }) {
    __typename
    ... on CraftRecipeSuccess { craft { id location recipe heroId count made { material amount } upgraded { material amount } tier bonus lost madeAt camp { location } } }
    ... on WarehouseFull { material amount room }
    ... on EngineUpdated { version }
    ... on Error { message }
  }
}` as Query<{ craftRecipe: Result<"craft", { id: string; madeAt: string; tier: string; bonus: number; made: { amount: number } }> }>;

describe("authorization at the field level", () => {
  it("serves public fields to anyone and private fields only to the owner", async () => {
    const owner = player();
    const other = player();
    const email = "owner@example.com";
    await repo.putPlayer({ id: owner, name: email });
    await repo.setBalance(owner, "millbrook", "pine-logs", 5);

    const q = `query($id: ID!) { player(id: $id) { id name camps { location holdings { material balance } } heroes { id } } }`;

    // The name holds the player's email, which is personal data and never public (graphql.md, rule 23).
    const asOther = await gql(q as Query<{ player: { id: string; name: string | null; camps: unknown; heroes: unknown } }>, { id: owner }, other);
    expect(asOther.data?.player.id).toBe(owner);
    expect(asOther.data?.player.name).toBeNull();
    expect(asOther.data?.player.camps).toBeNull();
    expect(asOther.data?.player.heroes).toBeNull();
    expect(asOther.errors?.map((e) => e.path)).toEqual(expect.arrayContaining([["player", "name"], ["player", "camps"], ["player", "heroes"]]));
    expect(asOther.errors?.map((e) => e.extensions?.["code"])).toEqual(["FORBIDDEN", "FORBIDDEN", "FORBIDDEN"]);
    expect(JSON.stringify(asOther)).not.toContain(email);

    const asOwner = await gql(q as Query<{ player: { name: string | null; camps: { location: string; holdings: { material: string; balance: number }[] }[] } }>, { id: owner }, owner);
    expect(asOwner.errors).toBeUndefined();
    expect(asOwner.data?.player.name).toBe(email);
    // The engine's `timber` is the enum value TIMBER on the wire (graphql.md, rule 4).
    expect(asOwner.data?.player.camps).toEqual([{ location: "millbrook", holdings: [{ material: "PINE_LOGS", balance: 5 }] }]);

    const anonymous = await gql(`{ me { id } }` as Query<{ me: unknown }>);
    expect(anonymous.data?.me).toBeNull();
    expect(anonymous.errors?.[0]?.path).toEqual(["me"]);
    expect(anonymous.errors?.[0]?.extensions?.["code"]).toBe("UNAUTHENTICATED");

    // The same code for an anonymous caller failing `self`: it is the caller that decides, not the scope.
    const anonymousOwner = await gql(q as Query<{ player: { name: string | null; camps: unknown; heroes: unknown } }>, { id: owner });
    expect(anonymousOwner.data?.player.name).toBeNull();
    expect(anonymousOwner.data?.player.camps).toBeNull();
    expect(anonymousOwner.errors?.map((e) => e.extensions?.["code"])).toEqual(["UNAUTHENTICATED", "UNAUTHENTICATED", "UNAUTHENTICATED"]);
    expect(JSON.stringify(anonymousOwner)).not.toContain(email);
  });
});

describe("first sign-in", () => {
  it("makes the profile once, with joinGame, and starting an adventure no longer does", async () => {
    const p = player();
    await gql(START, { requestId: randomUUID(), heroIds: [randomUUID()] }, p);
    expect(await repo.getPlayer(p)).toBeUndefined();

    const joined = await gql(JOIN, {}, p);
    expect(joined.errors).toBeUndefined();
    expect(joined.data?.joinGame.player).toEqual({ id: p, name: p });

    await repo.putPlayer({ id: p, name: "Renamed in the table" });
    const again = await gql(JOIN, {}, p);
    expect(again.data?.joinGame.player?.name).toBe("Renamed in the table");
  });

  it("stores nothing of a token's email, which an ID token carries (decision 0043)", async () => {
    const p = player();
    const withEmail = event(JOIN, {}, p);
    withEmail.requestContext.authorizer.jwt.claims["email"] = "player@example.com";
    await handler(withEmail, {} as LambdaContext);
    expect(await repo.getPlayer(p)).toEqual({ id: p, name: p });
  });
});

describe("the camp through the graph", () => {
  it("shows a new player the starting camp, recruits the free villager, and refuses a second", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    const camp = `{ me { camps { location name hallLevel heroCapacity resourceCapacity activeHeroes livingHeroes } heroes { id name unitType spriteSet status } } }`;

    const before = await gql(camp as Query<{ me: { camps: unknown[]; heroes: unknown[] } }>, {}, p);
    expect(before.data?.me).toEqual({
      camps: [{ location: "millbrook", name: "Millbrook", hallLevel: 1, heroCapacity: 4, resourceCapacity: 100, activeHeroes: 0, livingHeroes: 0 }],
      heroes: [],
    });

    const requestId = randomUUID();
    const made = await gql(RECRUIT, { id: requestId }, p);
    expect(made.errors).toBeUndefined();
    expect(made.data?.recruitHero.__typename).toBe("RecruitHeroSuccess");
    expect(made.data?.recruitHero.hero).toMatchObject({ id: requestId, unitType: "VILLAGER", status: "ALIVE" });

    const after = await gql(camp as Query<{ me: { camps: { activeHeroes: number }[]; heroes: unknown[] } }>, {}, p);
    expect(after.data?.me.camps[0]?.activeHeroes).toBe(1);
    expect(after.data?.me.heroes).toEqual([made.data?.recruitHero.hero]);

    // The refusal is data: a member of the result union, with its message, and no entry in errors.
    const second = await gql(RECRUIT, { id: randomUUID() }, p);
    expect(second.errors).toBeUndefined();
    expect(second.data?.recruitHero).toEqual({ __typename: "InsufficientResources", message: "a villager costs 20 pine logs, and the camp has 0" });
  });

  it("answers a unit type the hall is too low for with HallLevel and the level it needs", async () => {
    const high = must(location("millbrook")?.recruits.find((r) => r.hallLevel > 1), "a recruit that needs a higher hall");
    const recruit = `mutation($id: UUID!, $unitType: UnitType!) {
      recruitHero(input: { location: "millbrook", unitType: $unitType, requestId: $id }) { __typename ... on HallLevel { level message } }
    }` as Query<{ recruitHero: { __typename: string; level?: number; message?: string } }>;
    const refused = await gql(recruit, { id: randomUUID(), unitType: constantCase(high.unitType) }, player());
    expect(refused.errors).toBeUndefined();
    expect(refused.data?.recruitHero).toEqual({ __typename: "HallLevel", level: high.hallLevel, message: `a ${high.unitType} needs a level ${high.hallLevel} hall` });
  });

  it("crafts a batch at the forge, answers its repeat in any case of the ids with the same craft, and a craft with no room as WarehouseFull", async () => {
    const p = player();
    const [miner] = await putParty(db, tables, p, ["miner"], "millbrook");
    const heroId = must(miner, "the miner").id;
    await build(repo, p, "millbrook", "forge");
    await stock(repo, p, "millbrook", { "copper-ore": 30, "copper-ingots": warehouseCapacity(1) - 2 });

    const requestId = randomUUID();
    const made = await gql(CRAFT, { requestId, heroId, count: 2 }, p);
    expect(made.errors).toBeUndefined();
    expect(made.data?.craftRecipe).toEqual({
      __typename: "CraftRecipeSuccess",
      craft: { id: requestId, location: "millbrook", recipe: "smelt-copper", heroId, count: 2, made: { material: "COPPER_INGOTS", amount: 2 }, upgraded: null, tier: "STANDARD", bonus: 0, lost: 0, madeAt: expect.any(String) as unknown, camp: { location: "millbrook" } },
    });
    const again = await gql(CRAFT, { requestId: requestId.toUpperCase(), heroId: heroId.toUpperCase(), count: 2 }, p);
    expect(again.data?.craftRecipe).toEqual(made.data?.craftRecipe);
    expect((await repo.holdings(p, "millbrook")).find((h) => h.material === "copper-ore")?.balance).toBe(20);

    // The refusal is data, with what the craft makes and the room there is.
    const full = await gql(CRAFT, { requestId: randomUUID(), heroId, count: 1 }, p);
    expect(full.errors).toBeUndefined();
    expect(full.data?.craftRecipe).toEqual({
      __typename: "WarehouseFull",
      message: "The warehouse is short of room for copper ingots: this makes 1, and it has room for 0.",
      material: "COPPER_INGOTS",
      amount: 1,
      room: 0,
    });

    // Another player's hero is not said to exist, and a caller with no token crafts nothing.
    const theirs = await gql(CRAFT, { requestId: randomUUID(), heroId, count: 1 }, player());
    expect(theirs.data?.craftRecipe).toBeNull();
    expect(theirs.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
    const anonymous = await gql(CRAFT, { requestId: randomUUID(), heroId, count: 1 });
    expect(anonymous.errors?.[0]?.extensions?.["code"]).toBe("UNAUTHENTICATED");
  });

  it("plays a craft's log to its tier, seeded by the request's id in lower case, and refuses a play from a page of another version as EngineUpdated", async () => {
    const p = player();
    const [miner] = await putParty(db, tables, p, ["miner"], "millbrook");
    const heroId = must(miner, "the miner").id;
    await build(repo, p, "millbrook", "forge");
    await stock(repo, p, "millbrook", { "copper-ore": 30 });
    const requestId = randomUUID();
    const inputLog = smeltingLog(requestId, "perfect");

    // The refusal is data, the response says the page is behind, and nothing is crafted.
    const stale = await gql(CRAFT, { requestId, heroId, count: 1, inputLog }, p, { "heat-version": "0".repeat(40) });
    expect(stale.errors).toBeUndefined();
    expect(stale.data?.craftRecipe).toEqual({ __typename: "EngineUpdated", version: VERSION, message: "The game has been updated since this was played, so nothing was crafted." });
    expect(stale.extensions?.["outdated"]).toBe(true);
    expect(await repo.craftApplied(p, requestId)).toBeUndefined();

    // The hub's own draw decides the bonus: one more ingot, or none.
    const made = await gql(CRAFT, { requestId: requestId.toUpperCase(), heroId, count: 1, inputLog }, p, { "heat-version": VERSION });
    expect(made.errors).toBeUndefined();
    const craft = made.data?.craftRecipe.craft;
    expect(craft).toMatchObject({ id: requestId, tier: "PERFECT", lost: 0 });
    expect([0, 1]).toContain(craft?.bonus);
    expect(craft?.made.amount).toBe(1 + (craft?.bonus ?? 0));

    // A log that is no play is malformed input.
    const backwards = await gql(CRAFT, { requestId: randomUUID(), heroId, count: 1, inputLog: [5, 4] }, p, { "heat-version": VERSION });
    expect(backwards.data?.craftRecipe).toBeNull();
    expect(backwards.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
  });

  it("retires the villager, which frees the next villager", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    const id = randomUUID();
    await gql(RECRUIT, { id }, p);

    const retired = await gql(RETIRE, { id }, p);
    expect(retired.errors).toBeUndefined();
    expect(retired.data?.retireHero.hero).toMatchObject({ id, status: "RETIRED" });
    expect(retired.data?.retireHero.hero?.retiredAt).toEqual(expect.any(String));

    const counts = await gql(`{ me { camps { activeHeroes livingHeroes } } }` as Query<{ me: { camps: unknown[] } }>, {}, p);
    expect(counts.data?.me.camps).toEqual([{ activeHeroes: 0, livingHeroes: 0 }]);
    const next = await gql(RECRUIT, { id: randomUUID() }, p);
    expect(next.data?.recruitHero.__typename).toBe("RecruitHeroSuccess");

    // Another player's hero is not said to exist: the client's defect, in errors, not a refusal type.
    const missing = await gql(RETIRE, { id: randomUUID() }, player());
    expect(missing.data?.retireHero).toBeNull();
    expect(missing.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
  });

  it("shows other players' heroes seen at the location by their public fields, never the caller's own", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    const mine = randomUUID();
    await gql(RECRUIT, { id: mine }, p);

    const seen = `query($at: ID!) { heroesSeenAt(location: $at) { id name unitType spriteSet level } }`;
    const r = await gql(seen as Query<{ heroesSeenAt: { id: string }[] }>, { at: "millbrook" }, p);
    expect(r.errors).toBeUndefined();
    expect(r.data?.heroesSeenAt.length).toBeLessThanOrEqual(6);
    expect(r.data?.heroesSeenAt.map((h) => h.id)).not.toContain(mine);

    const fields = await gql(`{ __type(name: "SeenHero") { fields { name } } }` as Query<{ __type: { fields: { name: string }[] } }>);
    expect(fields.data?.__type.fields.map((f) => f.name).sort()).toEqual(["id", "level", "name", "spriteSet", "unitType"]);

    const anonymous = await gql(seen, { at: "millbrook" });
    expect(anonymous.errors).toBeDefined();
    const nowhere = await gql(seen, { at: "atlantis" }, p);
    expect((nowhere.errors?.[0] as { extensions?: { code?: string } } | undefined)?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("lists the adventures recently completed at the location by their public fields, to any signed-in player", async () => {
    // Settled far in the future, so that it is first whatever the other test files settle at Millbrook meanwhile.
    const settledAt = "9999-01-01T00:00:00.000Z";
    const { adventureId } = await putRecentAdventure(db, tables.location, recentAdventure("millbrook", new Date(settledAt), {
      outcome: "retreat",
      stages: [{ stage: 0, kind: "travel", ended: "done", startedAtMs: 0, endedAtMs: 1000 }, { stage: 1, kind: "fight", ended: "retreat", startedAtMs: 1000, endedAtMs: 4000 }],
      credited: [{ material: "cloth", amount: 3 }],
      party: [{ name: "Ada", unitType: "villager", spriteSet: "villager-01", level: 2, died: false }, { name: "Bram", unitType: "fighter", spriteSet: "fighter-01", level: 1, died: true }],
    }));

    const recent = `query($at: ID!) { recentAdventuresAt(location: $at) { id job { id name } outcome stages { stage kind ended } credited { material amount } party { name unitType spriteSet level died } settledAt } }`;
    const r = await gql(recent as Query<{ recentAdventuresAt: unknown[] }>, { at: "millbrook" }, player());
    expect(r.errors).toBeUndefined();
    expect(r.data?.recentAdventuresAt.length).toBeLessThanOrEqual(20);
    expect(r.data?.recentAdventuresAt[0]).toEqual({
      id: adventureId,
      job: { id: "wolves-on-the-mill-road", name: "Wolves on the mill road" },
      outcome: "RETREAT",
      stages: [{ stage: 0, kind: "TRAVEL", ended: "DONE" }, { stage: 1, kind: "FIGHT", ended: "RETREAT" }],
      credited: [{ material: "CLOTH", amount: 3 }],
      party: [{ name: "Ada", unitType: "VILLAGER", spriteSet: "villager-01", level: 2, died: false }, { name: "Bram", unitType: "FIGHTER", spriteSet: "fighter-01", level: 1, died: true }],
      settledAt,
    });

    // Nothing on either type could say whose an adventure was: no owner, and no hero id.
    const fieldsOf = async (type: string) =>
      (await gql(`query($type: String!) { __type(name: $type) { fields { name } } }` as Query<{ __type: { fields: { name: string }[] } }>, { type })).data?.__type.fields.map((f) => f.name).sort();
    expect(await fieldsOf("RecentAdventure")).toEqual(["credited", "id", "job", "outcome", "party", "settledAt", "stages"]);
    expect(await fieldsOf("RecentAdventureHero")).toEqual(["died", "level", "name", "spriteSet", "unitType"]);

    const anonymous = await gql(recent, { at: "millbrook" });
    expect(anonymous.errors?.[0]?.extensions?.["code"]).toBe("UNAUTHENTICATED");
    const nowhere = await gql(recent, { at: "atlantis" }, player());
    expect(nowhere.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
  });

  it("serves the unlocks a player holds to that player alone, with the camp one opens, and the unlocks a settled run earned to any signed-in player (decision 0059)", async () => {
    const owner = player();
    const other = player();
    await gql(JOIN, {}, owner);
    const mine = `{ me { unlocks { unlock earnedAt adventureId } camps { location name } } }` as Query<{ me: { unlocks: unknown[]; camps: unknown[] } }>;
    const before = await gql(mine, {}, owner);
    expect(before.errors).toBeUndefined();
    expect(before.data?.me).toEqual({ unlocks: [], camps: [{ location: "millbrook", name: "Millbrook" }] });
    // A location the player has not unlocked is not theirs to recruit at: the client's defect, not a refusal.
    const HIGHCRAG = `mutation($id: UUID!) { recruitHero(input: { location: "highcrag", unitType: FIGHTER, requestId: $id }) { __typename } }` as Query<{ recruitHero: unknown }>;
    const locked = await gql(HIGHCRAG, { id: randomUUID() }, owner);
    expect(locked.data?.recruitHero).toBeNull();
    expect(locked.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");

    // As settlement leaves them: a settled record whose result lists the unlock, and the unlock's item naming that adventure.
    const unlock = must(UNLOCK_IDS[0], "an unlock of the content");
    const earnedAt = "2026-11-24T12:00:00.000Z";
    const record = await putSettledAdventure(
      db,
      tables.location,
      settledAdventure("wolves-on-the-mill-road", new Date(earnedAt), { playerId: owner, result: { ...emptyResult("complete"), unlocks: [unlock] } }),
    );
    await putUnlock(db, tables.player, owner, unlock, { earnedAt, adventureId: record.adventureId });

    const after = await gql(mine, {}, owner);
    expect(after.errors).toBeUndefined();
    // The engine's `road-to-highcrag` is the enum value ROAD_TO_HIGHCRAG on the wire (graphql.md, rule 4).
    expect(after.data?.me.unlocks).toEqual([{ unlock: constantCase(unlock), earnedAt, adventureId: record.adventureId }]);
    expect(after.data?.me.camps).toEqual([{ location: "millbrook", name: "Millbrook" }, { location: "highcrag", name: "Highcrag" }]);
    // Now the recruit is read, and refused by a rule of the game: nothing is free at Highcrag.
    const unlocked = await gql(HIGHCRAG, { id: randomUUID() }, owner);
    expect(unlocked.data?.recruitHero).toEqual({ __typename: "InsufficientResources" });

    const theirs = await gql(`query($id: ID!) { player(id: $id) { id unlocks { unlock } } }` as Query<{ player: { id: string; unlocks: unknown } }>, { id: owner }, other);
    expect(theirs.data?.player).toEqual({ id: owner, unlocks: null });
    expect(theirs.errors?.map((e) => [e.path, e.extensions?.["code"]])).toEqual([[["player", "unlocks"], "FORBIDDEN"]]);

    // What the run earned is public, as its rewards are, and nothing in it says whose the run was or whether the unlock was new.
    const run = await gql(`query($id: ID!) { adventure(id: $id) { id result { outcome unlocks } } }` as Query<{ adventure: unknown }>, { id: record.adventureId }, other);
    expect(run.errors).toBeUndefined();
    expect(run.data?.adventure).toEqual({ id: record.adventureId, result: { outcome: "COMPLETE", unlocks: [constantCase(unlock)] } });
    expect(JSON.stringify(run)).not.toContain(owner);
  });

  it("lists a job's replays, its settled adventures, to any signed-in player, and nothing of whose they were", async () => {
    // Settled far in the future, so that it is first whatever the other test files settle of the job meanwhile.
    const settledAt = "9999-01-01T00:00:00.000Z";
    const wolves = "wolves-on-the-mill-road";
    const record = await putSettledAdventure(db, tables.location, settledAdventure(wolves, new Date(settledAt), { result: emptyResult("retreat") }));
    // Taken out again, or it would be first in the job's replays for every test that runs after this one.
    onTestFinished(async () => {
      await db.send(new DeleteCommand({ TableName: tables.location, Key: locationKeys.adventure(record.adventureId) }));
    });

    const replays = `query($job: ID!) { replaysOf(job: $job) { id job { id } location status settledAt result { outcome } snapshot { jobId heroes { heroId } } } }`;
    const viewer = player();
    // The index is eventually consistent (decision 0050).
    const r = await vi.waitFor(async () => {
      const answer = await gql(replays as Query<{ replaysOf: unknown[] }>, { job: wolves }, viewer);
      expect(answer.data?.replaysOf[0]).toMatchObject({ id: record.adventureId });
      return answer;
    });
    expect(r.errors).toBeUndefined();
    expect(r.data?.replaysOf.length).toBeLessThanOrEqual(20);
    expect(r.data?.replaysOf[0]).toEqual({
      id: record.adventureId,
      job: { id: wolves },
      location: "millbrook",
      status: "SETTLED",
      settledAt,
      result: { outcome: "RETREAT" },
      snapshot: { jobId: wolves, heroes: [] },
    });
    // The record keeps its player's id, the index projects it, and no field serves it (decision 0043).
    expect(JSON.stringify(r.data)).not.toContain(record.playerId);

    const anonymous = await gql(replays, { job: wolves });
    expect(anonymous.errors?.[0]?.extensions?.["code"]).toBe("UNAUTHENTICATED");
    const unposted = await gql(replays, { job: "a-job-of-another-version" }, viewer);
    expect(unposted.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
  });

  it("answers a settled caravan's riders to any signed-in player, each by its id and the name it set out with, and nothing of whose they were (Issue-391)", async () => {
    const [escort, rider] = [randomUUID(), randomUUID()];
    // Settled long ago, so that it is last in the job's replays for the tests that read them.
    const record = await putSettledAdventure(
      db,
      tables.location,
      settledAdventure("caravan-to-highcrag", new Date("2020-01-01T00:00:00.000Z"), {
        caravan: { destination: "highcrag", cargo: [{ material: "copper-ore", amount: 30 }], staying: [escort, rider], riders: [{ heroId: rider, name: "Cora" }] },
      }),
    );
    onTestFinished(async () => {
      await db.send(new DeleteCommand({ TableName: tables.location, Key: locationKeys.adventure(record.adventureId) }));
    });
    const caravan = `query($id: ID!) { adventure(id: $id) { caravan { destination staying riders { heroId name } } } }` as Query<{ adventure: unknown }>;
    const read = await gql(caravan, { id: record.adventureId }, player());
    expect(read.errors).toBeUndefined();
    expect(read.data?.adventure).toEqual({ caravan: { destination: "highcrag", staying: [escort, rider], riders: [{ heroId: rider, name: "Cora" }] } });
    expect(JSON.stringify(read.data)).not.toContain(record.playerId);
    const anonymous = await gql(caravan, { id: record.adventureId });
    expect(anonymous.errors?.[0]?.extensions?.["code"]).toBe("UNAUTHENTICATED");
  });

  it("answers the items a party took on its snapshot, and none for a record written before items (Issue-493)", async () => {
    const at = new Date("2020-01-01T00:00:00.000Z");
    const bare = settledAdventure("wolves-on-the-mill-road", at);
    const took = settledAdventure("wolves-on-the-mill-road", at, { snapshot: { ...bare.snapshot, items: [{ material: "copper-swords", amount: 1 }] } });
    expect(bare.snapshot.items).toBeUndefined();
    for (const record of [bare, took]) {
      await putSettledAdventure(db, tables.location, record);
      onTestFinished(async () => {
        await db.send(new DeleteCommand({ TableName: tables.location, Key: locationKeys.adventure(record.adventureId) }));
      });
    }
    const items = `query($id: ID!) { adventure(id: $id) { snapshot { items { material amount } } } }` as Query<{ adventure: unknown }>;
    expect((await gql(items, { id: bare.adventureId }, player())).data?.adventure).toEqual({ snapshot: { items: [] } });
    expect((await gql(items, { id: took.adventureId }, player())).data?.adventure).toEqual({ snapshot: { items: [{ material: "COPPER_SWORDS", amount: 1 }] } });
  });
});

describe("the adventure loop through the graph", () => {
  it("starts a job with the villager, shows it on me, refuses a second start, and settles with the engine's rewards once", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    const villager = randomUUID();
    await gql(RECRUIT, { id: villager }, p);

    const start = await gql(START, { requestId: randomUUID(), heroIds: [villager] }, p);
    expect(start.errors).toBeUndefined();
    const { id: adventureId, seed } = must(start.data?.startAdventure.adventure, "the start's adventure");

    const me = await gql(
      `{ me { openAdventure { id seed location version job { id name location } snapshot { version jobId heroes { heroId unitType level stats { maxHealth speed damage traits { trait level } } } } } } }` as Query<{ me: { openAdventure: unknown } }>,
      {}, p,
    );
    expect(me.errors).toBeUndefined();
    const version = process.env["HEAT_VERSION"];
    expect(me.data?.me.openAdventure).toEqual({
      id: adventureId, seed, location: "millbrook", version,
      job: { id: "wolves-on-the-mill-road", name: "Wolves on the mill road", location: "millbrook" },
      snapshot: {
        version, jobId: "wolves-on-the-mill-road",
        heroes: [{ heroId: villager, unitType: "VILLAGER", level: 1, stats: { maxHealth: 30, speed: 8, damage: 4, traits: [{ trait: "WOODCUTTING", level: 1 }, { trait: "MINING", level: 1 }] } }],
      },
    });

    const again = await gql(START, { requestId: randomUUID(), heroIds: [villager] }, p);
    expect(again.errors).toBeUndefined();
    expect(again.data?.startAdventure).toEqual({ __typename: "AdventureOpen", adventureId });

    const retire = await gql(RETIRE, { id: villager }, p);
    expect(retire.data?.retireHero.__typename).toBe("HeroAdventuring");

    // Submit's refusals that come before the replay bucket: settling itself
    // is proven against the in-memory store (settle.test.ts) and on the
    // stack against the real bucket.
    const SUBMIT = `mutation($id: ID!, $log: [OverrideInput!]!) {
      submitAdventure(input: { adventureId: $id, overrides: $log }) { __typename ... on SubmitAdventureSuccess { adventure { id status } } }
    }` as Query<{ submitAdventure: Result<"adventure", { id: string; status: string }> | null }>;
    const stranger = await gql(SUBMIT, { id: adventureId, log: [] }, player());
    expect(stranger.data?.submitAdventure).toBeNull();
    expect(stranger.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
    const badLog = await gql(SUBMIT, { id: adventureId, log: [{ kind: "UNIT", acceptedAtSimTime: 0, unitId: "nobody", abilityId: "swing" }] }, p);
    expect(badLog.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
    const discard = await gql(
      `mutation($id: ID!) { discardAdventure(input: { adventureId: $id }) { __typename ... on AdventureVerifiable { version } } }` as Query<{ discardAdventure: Result<never, never> }>,
      { id: adventureId }, p,
    );
    expect(discard.errors).toBeUndefined();
    expect(discard.data?.discardAdventure).toEqual({ __typename: "AdventureVerifiable", version });

    // The record, open: its player reads it with no result and no timeline; nobody else does.
    const read = `query($id: ID!) { adventure(id: $id) { id status result { outcome } timeline } }`;
    const own = await gql(read as Query<{ adventure: unknown }>, { id: adventureId }, p);
    expect(own.data?.adventure).toEqual({ id: adventureId, status: "OPEN", result: null, timeline: null });
    const other = await gql(read as Query<{ adventure: unknown }>, { id: adventureId }, player());
    expect(other.data?.adventure).toBeNull();
  });

  it("refuses an input the schema cannot read before any resolver runs", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    // A unit type outside the enum, and a mutation called with its old positional arguments.
    const dragon = await invalid(`mutation($id: UUID!) { recruitHero(input: { location: "millbrook", unitType: DRAGON, requestId: $id }) { __typename } }`, { id: randomUUID() }, p);
    expect(dragon.data).toBeUndefined();
    expect(dragon.errors?.[0]?.extensions?.["code"]).toBe("GRAPHQL_VALIDATION_FAILED");
    const positional = await invalid(`mutation { recruitHero(unitType: VILLAGER, requestId: "x") { __typename } }`, {}, p);
    expect(positional.errors?.[0]?.extensions?.["code"]).toBe("GRAPHQL_VALIDATION_FAILED");
    // A recruit that names no location, as a tab loaded before Issue-351 sends it.
    const nowhere = await invalid(`mutation($id: UUID!) { recruitHero(input: { unitType: VILLAGER, requestId: $id }) { __typename } }`, { id: randomUUID() }, p);
    expect(nowhere.errors?.[0]?.extensions?.["code"]).toBe("GRAPHQL_VALIDATION_FAILED");
    expect(await repo.heroes(p)).toEqual([]);
  });

  describe("every boundary of the contract", () => {
    const code = (reply: Reply<unknown>) => reply.errors?.[0]?.extensions?.["code"];
    const message = (reply: Reply<unknown>) => reply.errors?.[0]?.message;
    const ANY_LOG = `mutation($log: [OverrideInput!]!) { submitAdventure(input: { adventureId: "any", overrides: $log }) { __typename } }`;
    const BUILD = `mutation($level: PositiveInt!) { buildFacility(input: { location: "millbrook", kind: MINE, level: $level }) { __typename } }`;
    const unitEntry = { kind: "UNIT", acceptedAtSimTime: 0, unitId: "any", abilityId: "swing" };
    const CARAVAN_START = `mutation($cargo: [CargoInput!]!, $staying: [ID!]!) {
      startAdventure(input: { requestId: "${randomUUID()}", location: "millbrook", jobId: "caravan-to-highcrag", heroIds: ["any"], cargo: $cargo, staying: $staying }) { __typename }
    }`;
    const ITEM_START = `mutation($items: [ItemInput!]!) {
      startAdventure(input: { requestId: "${randomUUID()}", location: "millbrook", jobId: "wolves-on-the-mill-road", heroIds: ["any"], items: $items }) { __typename }
    }`;
    const AT = (field: string) => `query($location: ID!) { ${field}(location: $location) { __typename } }`;
    const REPLAYS = `query($job: ID!) { replaysOf(job: $job) { __typename } }`;
    const hero = randomUUID();
    const largest = Math.max(...CART_CAPACITY);
    const largestHall = Math.max(...HALL_CAPACITY);
    const largestWarehouse = Math.max(...WAREHOUSE_CAPACITY);
    const PARTY_SIZE = `a party is 1 to ${MAX_PARTY} heroes`;
    const NOT_A_UUID = `${randomUUID()}}`;

    type Case = readonly [what: string, query: string, variables: Record<string, unknown>, words: string];

    /**
     * Every zod check on an input field or an argument (graphql.md, rules 14
     * and 30), by where the schema holds it, with one case per check: what it
     * refuses, sent through the handler, and the words it answers. A place
     * with no case holds only rewrites, a lower-casing, which refuse nothing.
     * The walk counts the checks in the built schema, so a check added there
     * fails here until it has a case.
     */
    const CHECKS: Record<string, readonly Case[]> = {
      "CraftRecipeInput.count": [["more than the largest warehouse holds", CRAFT, { requestId: randomUUID(), heroId: hero, count: largestWarehouse + 1 }, `a craft makes at most ${largestWarehouse} at once`]],
      "CraftRecipeInput.heroId": [],
      "CraftRecipeInput.inputLog": [["a log of too many entries", CRAFT, { requestId: randomUUID(), heroId: hero, count: 1, inputLog: range(MAX_INPUT_LOG + 1) }, `a log holds at most ${MAX_INPUT_LOG} entries`]],
      "CraftRecipeInput.requestId": [["what the scalar lets through as a UUID", CRAFT, { requestId: NOT_A_UUID, heroId: hero, count: 1 }, "a request id is a UUID"]],
      "OverrideInput.abilityId": [["an ability id of too many characters", ANY_LOG, { log: [{ ...unitEntry, abilityId: "a".repeat(MAX_ABILITY_ID + 1) }] }, `an ability id is at most ${MAX_ABILITY_ID} characters`]],
      "Query.heroesSeenAt(location)": [["a location the content does not hold", AT("heroesSeenAt"), { location: "nowhere" }, "no location nowhere"]],
      "Query.recentAdventuresAt(location)": [["a location the content does not hold", AT("recentAdventuresAt"), { location: "nowhere" }, "no location nowhere"]],
      "Query.replaysOf(job)": [["a job the content does not hold", REPLAYS, { job: "no-such-job" }, "no job no-such-job"]],
      // The UUID scalar lets a trailing brace through.
      "RecruitHeroInput.requestId": [["what the scalar lets through as a UUID", RECRUIT, { id: NOT_A_UUID }, "a request id is a UUID"]],
      "RetireHeroInput.heroId": [],
      "StartAdventureInput.cargo": [
        ["a resource twice", CARAVAN_START, { cargo: [{ material: "COPPER_ORE", amount: 1 }, { material: "COPPER_ORE", amount: 1 }], staying: [] }, "a resource is in the cargo twice"],
        ["more than the largest cart carries", CARAVAN_START, { cargo: [{ material: "COPPER_ORE", amount: largest }, { material: "PINE_LOGS", amount: 1 }], staying: [] }, `a cart carries at most ${largest} in all`],
      ],
      "StartAdventureInput.heroIds": [
        ["a party of none", START, { requestId: randomUUID(), heroIds: [] }, PARTY_SIZE],
        ["a party of too many", START, { requestId: randomUUID(), heroIds: Array.from({ length: MAX_PARTY + 1 }, () => randomUUID()) }, PARTY_SIZE],
        ["a hero twice, in another case", START, { requestId: randomUUID(), heroIds: [hero, hero.toUpperCase()] }, "a hero is in the party twice"],
      ],
      "StartAdventureInput.items": [
        ["an item twice", ITEM_START, { items: [{ material: "COPPER_SWORDS", amount: 1 }, { material: "COPPER_SWORDS", amount: 1 }] }, "an item is taken twice"],
        ["more items than any job allows", ITEM_START, { items: [{ material: "COPPER_SWORDS", amount: LARGEST_ITEM_CAP + 1 }] }, `a party takes at most ${LARGEST_ITEM_CAP}`],
      ],
      "StartAdventureInput.requestId": [["what the scalar lets through as a UUID", START, { requestId: NOT_A_UUID, heroIds: [hero] }, "a request id is a UUID"]],
      "StartAdventureInput.staying": [
        ["more heroes who stay than the largest hall holds", CARAVAN_START, { cargo: [], staying: Array.from({ length: largestHall + 1 }, () => randomUUID()) }, `at most ${largestHall} heroes stay`],
        ["a hero who stays twice, in another case", CARAVAN_START, { cargo: [], staying: [hero, hero.toUpperCase()] }, "a hero stays twice"],
      ],
      "SubmitAdventureInput.overrides": [["a log of too many entries", ANY_LOG, { log: Array.from({ length: MAX_OVERRIDES + 1 }, () => unitEntry) }, `a log holds at most ${MAX_OVERRIDES} entries`]],
    };

    it("has a case for every check the schema holds on an input field or an argument", () => {
      expect(Object.fromEntries(Object.entries(CHECKS).map(([place, cases]) => [place, cases.length]))).toEqual(checksOf(schema));
    });

    it.each(Object.entries(CHECKS).flatMap(([place, cases]) => cases.map((c) => [place, ...c] as const)))("refuses at %s %s", async (_place, _what, query, variables, words) => {
      const p = player();
      const reply = await gql(query, variables, p);
      expect(code(reply)).toBe("BAD_USER_INPUT");
      expect(message(reply)).toContain(words);
      expect(await repo.openAdventure(p)).toBeUndefined();
      expect(await repo.heroes(p)).toEqual([]);
    });

    it.each(["not-a-uuid", 7])("refuses the request id %s by its scalar", async (id) => {
      const reply = await invalid(RECRUIT, { id }, player());
      expect(code(reply)).toBe("BAD_USER_INPUT");
      expect(message(reply)).toContain("$id");
    });

    it("takes a request id in any case as one request", async () => {
      const p = player();
      await gql(JOIN, {}, p);
      const id = randomUUID();
      const first = await gql(RECRUIT, { id: id.toUpperCase() }, p);
      const repeat = await gql(RECRUIT, { id }, p);
      expect(first.data?.recruitHero).toMatchObject({ __typename: "RecruitHeroSuccess", hero: { id } });
      expect(repeat.data?.recruitHero).toMatchObject({ __typename: "RecruitHeroSuccess", hero: { id } });
    });

    it("takes a hero's id in any case as that hero", async () => {
      const p = player();
      await gql(JOIN, {}, p);
      const id = randomUUID();
      await gql(RECRUIT, { id }, p);
      const retired = await gql(RETIRE, { id: id.toUpperCase() }, p);
      expect(retired.data?.retireHero).toMatchObject({ __typename: "RetireHeroSuccess", hero: { id, status: "RETIRED" } });
    });

    it("refuses a malformed party before a refusal: an open adventure is not read first", async () => {
      const p = player();
      await gql(JOIN, {}, p);
      const villager = randomUUID();
      await gql(RECRUIT, { id: villager }, p);
      await gql(START, { requestId: randomUUID(), heroIds: [villager] }, p);
      const open = must(await repo.openAdventure(p), "the open adventure");

      const reply = await gql(START, { requestId: randomUUID(), heroIds: Array.from({ length: MAX_PARTY + 1 }, () => randomUUID()) }, p);
      expect(code(reply)).toBe("BAD_USER_INPUT");
      expect((await repo.openAdventure(p))?.adventureId).toBe(open.adventureId);
    });

    it.each([-1, 1.5, "7abc", 1e21])("refuses the time %s", async (acceptedAtSimTime) => {
      const reply = await invalid(ANY_LOG, { log: [{ ...unitEntry, acceptedAtSimTime }] }, player());
      expect(code(reply)).toBe("BAD_USER_INPUT");
      expect(message(reply)).toContain("acceptedAtSimTime");
    });

    it.each([0, -1, 1.5, "2abc", 1e21])("refuses the level %s", async (level) => {
      const reply = await invalid(BUILD, { level }, player());
      expect(code(reply)).toBe("BAD_USER_INPUT");
      expect(message(reply)).toContain("$level");
    });

    it("checks input before a scope, and a well-formed request still needs the scope", async () => {
      expect(code(await gql(START, { requestId: randomUUID(), heroIds: [] }))).toBe("BAD_USER_INPUT");
      expect(code(await gql(START, { requestId: randomUUID(), heroIds: [randomUUID()] }))).toBe("UNAUTHENTICATED");
    });
  });
});

describe("the deploy's version", () => {
  it("flags outdated on a response to a client of another version, errors included, and never otherwise", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    const version = must(process.env["HEAT_VERSION"], "HEAT_VERSION");

    const asked = await gql(`{ version }` as Query<{ version: string }>, {}, p);
    expect(asked.data?.version).toBe(version);

    const same = await gql(`{ me { id } }`, {}, p, { "heat-version": version });
    expect(same.extensions?.["outdated"]).toBeUndefined();
    const none = await gql(`{ me { id } }`, {}, p);
    expect(none.extensions?.["outdated"]).toBeUndefined();

    const other = await gql(`{ me { id } }` as Query<{ me: { id: string } }>, {}, p, { "heat-version": "0".repeat(40) });
    expect(other.data?.me.id).toBe(p);
    expect(other.extensions?.["outdated"]).toBe(true);
    // A party of none is malformed input, in errors; the flag rides on that response too.
    const refused = await gql(START, { requestId: randomUUID(), heroIds: [] }, p, { "heat-version": "0".repeat(40) });
    expect(refused.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
    expect(refused.extensions?.["outdated"]).toBe(true);
  });

  it("flags outdated on a document refused at validation, which is how a tab loaded before a field was dropped hears of the deploy", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    // `gather` was UnitStats' field until Issue-339; a client of that deploy still asks for it.
    const dropped = `{ me { openAdventure { snapshot { heroes { stats { gather { material rating } } } } } } }`;
    const stale = await invalid(dropped, {}, p, { "heat-version": "0".repeat(40) });
    expect(stale.errors?.[0]?.extensions?.["code"]).toBe("GRAPHQL_VALIDATION_FAILED");
    expect(stale.extensions?.["outdated"]).toBe(true);
    // The deploy's own client is refused the same document and is not told to reload.
    const current = await invalid(dropped, {}, p, { "heat-version": must(process.env["HEAT_VERSION"], "HEAT_VERSION") });
    expect(current.extensions?.["outdated"]).toBeUndefined();
  });

  it("flags outdated on an input that lacks a field since required, which is how a tab loaded before a recruit named its location hears of the deploy", async () => {
    const p = player();
    await gql(JOIN, {}, p);
    // The client's own document, which is unchanged; until Issue-351 its input held no location.
    const recruit = `mutation($input: RecruitHeroInput!) { recruitHero(input: $input) { __typename } }`;
    const stale = await invalid(recruit, { input: { unitType: "VILLAGER", requestId: randomUUID() } }, p, { "heat-version": "0".repeat(40) });
    expect(stale.errors?.[0]?.extensions?.["code"]).toBe("BAD_USER_INPUT");
    expect(stale.errors?.[0]?.message).toContain("location");
    expect(stale.extensions?.["outdated"]).toBe(true);
    expect(await repo.heroes(p)).toEqual([]);
  });
});
