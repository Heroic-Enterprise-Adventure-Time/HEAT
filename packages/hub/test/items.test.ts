import { randomUUID } from "node:crypto";

import { type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { range } from "es-toolkit";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  type AdventureResult,
  ITEM_EFFECTS,
  itemCap,
  JOBS,
  LARGEST_ITEM_CAP,
  location,
  type Material,
  MATERIALS,
  must,
  replay,
  type Reward,
  STARTING_LOCATION,
  type UnitType,
  warehouseCapacity,
} from "@heat/engine";

import { type Tables } from "../src/db/client.js";
import { type Hero, Repository } from "../src/db/repository.js";
import { discardAdventure } from "../src/discard.js";
import { AdventureOpen, InsufficientResources } from "../src/refusals.js";
import { type CaravanRequest, startAdventure } from "../src/start.js";
import { type OverrideInput, submitAdventure } from "../src/submit.js";
import { MemoryTimelines } from "../src/timelines.js";
import { balances, build, connected, ids, ledgerItems, player, putParty, putUnlock, stock, storedItem } from "./data.js";
import { playerKeys } from "./keys.js";
import { everyInterleaving, winnerBefore } from "./race.js";
import { BAD_USER_INPUT, refusal } from "./refusal.js";
import { standIn } from "./seeds.js";
import { VERSION as version } from "./versions.js";

/**
 * Items on an adventure against DynamoDB Local (decision 0070, Issue-493):
 * the start debits what the party takes, with a ledger entry for each, and
 * keeps it on the snapshot, which the submit replays; its refusals, by the
 * read and under a race for the balance; an item and a cargo of the same
 * resource, debited together; every ending, which returns nothing; and a
 * discard, which returns what the party took up to the warehouse's cap.
 */

let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;

beforeAll(() => {
  ({ db, tables, repo } = connected());
});

const home = STARTING_LOCATION;
const wolves = JOBS["wolves-on-the-mill-road"];
const caravan = JOBS["caravan-to-highcrag"];
const SWORD: Material = "copper-swords";
const ONE: Reward[] = [{ material: SWORD, amount: 1 }];
const NO_CARAVAN: CaravanRequest = { cargo: [], staying: [] };

/** A player with a party at Millbrook and this stock there. */
async function ready(unitTypes: readonly UnitType[], holdings: Partial<Record<Material, number>> = {}): Promise<{ p: string; heroes: Hero[] }> {
  const p = player();
  const heroes = await putParty(db, tables, p, unitTypes, home);
  await stock(repo, p, home, holdings);
  return { p, heroes };
}

/** Starts the wolves' job through the verb with these items, on the seed given. */
function start(r: Repository, p: string, heroes: readonly Hero[], items: readonly Reward[], seed = "wolves-0", requestId: string = randomUUID(), issuedBy = version) {
  return startAdventure(r, p, issuedBy, requestId, home, wolves.id, ids(heroes), NO_CARAVAN, items, undefined, () => seed);
}

const submit = (p: string, adventureId: string, overrides: OverrideInput[] = []) => submitAdventure(repo, new MemoryTimelines(), p, version, adventureId, overrides, new Date());
const ledger = (p: string, adventureId: string, entry: string) => storedItem(db, tables.player, playerKeys.ledger(p, adventureId, entry));

/** A seed on which a party of these unit types, with these items, ends the wolves' job as `ends` says. */
function seedFor(unitTypes: readonly UnitType[], items: readonly Reward[], ends: (result: AdventureResult) => boolean): string {
  const snapshot = { ...standIn(wolves.id, unitTypes), items };
  return must(range(500).map((i) => `wolves-${i}`).find((seed) => ends(replay(snapshot, seed, []).result)), "a seed on which the party ends so");
}

const RETREAT: OverrideInput[] = [{ kind: "PARTY", acceptedAtSimTime: 0, order: "RETREAT" }];

describe("a start with an item", () => {
  it("debits it with a ledger entry and keeps it on the snapshot, which the record answers", async () => {
    const { p, heroes } = await ready(["fighter"], { [SWORD]: 2 });
    const started = await start(repo, p, heroes, ONE);
    expect(started.snapshot.items).toEqual(ONE);
    expect((await repo.getAdventure(started.adventureId))?.snapshot.items).toEqual(ONE);
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 1 });
    expect(await ledger(p, started.adventureId, `take#${SWORD}`)).toMatchObject({ location: home, material: SWORD, delta: -1 });
  });

  it("writes no ledger entry and reads no camp for its items when the party takes none", async () => {
    const { p, heroes } = await ready(["fighter"], { [SWORD]: 2 });
    const started = await start(repo, p, heroes, []);
    expect(started.snapshot.items).toEqual([]);
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 2 });
    expect(await ledgerItems(db, tables.player, p)).toEqual([]);
  });

  it("is answered with the adventure it started when repeated, and is bad input with other items or none", async () => {
    const { p, heroes } = await ready(["fighter"], { [SWORD]: 2, "fine-copper-swords": 1 });
    const requestId = randomUUID();
    const started = await start(repo, p, heroes, ONE, "wolves-0", requestId);
    expect(await start(repo, p, heroes, ONE, "wolves-0", requestId)).toEqual(started);
    expect(await refusal(start(repo, p, heroes, [{ material: "fine-copper-swords", amount: 1 }], "wolves-0", requestId))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(start(repo, p, heroes, [], "wolves-0", requestId))).toMatchObject(BAD_USER_INPUT);
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 1, "fine-copper-swords": 1 });
  });

  it("is replayed by the submit with the item: the result is the one the engine plays from the snapshot", async () => {
    const types: UnitType[] = ["fighter", "villager"];
    const { p, heroes } = await ready(types, { [SWORD]: 1 });
    const started = await start(repo, p, heroes, ONE);
    const played = replay(started.snapshot, started.seed, []).result;
    const bare = replay({ ...started.snapshot, items: [] }, started.seed, []).result;
    expect(played.endedAtMs).not.toBe(bare.endedAtMs);
    const settled = await submit(p, started.adventureId);
    expect(settled.result).toMatchObject({ outcome: played.outcome, endedAtMs: played.endedAtMs });
  });
});

describe("a start with an item refused", () => {
  /** What a refused start leaves: the stock as it was, nothing open and no ledger entry. */
  async function untouched(p: string, holdings: Record<string, number>) {
    expect(await balances(repo, p, home)).toMatchObject(holdings);
    expect(await repo.openAdventure(p)).toBeUndefined();
    expect(await ledgerItems(db, tables.player, p)).toEqual([]);
  }

  it("for every resource that is no item, as bad input naming it, before any transaction", async () => {
    const { p, heroes } = await ready(["fighter"], { "pine-logs": 5 });
    const transaction = vi.spyOn(Repository.prototype, "startAdventure");
    try {
      const plain = MATERIALS.filter((m) => !(m in ITEM_EFFECTS));
      expect(plain.length).toBeGreaterThan(0);
      for (const material of plain) expect(await refusal(start(repo, p, heroes, [{ material, amount: 1 }])), material).toMatchObject(BAD_USER_INPUT);
      expect(String(await refusal(start(repo, p, heroes, [{ material: "pine-logs", amount: 1 }])))).toContain("is no item");
      expect(transaction).not.toHaveBeenCalled();
    } finally {
      transaction.mockRestore();
    }
    await untouched(p, { "pine-logs": 5 });
  });

  it("for more than the job's cap, of one item or across two, as bad input saying the cap, before any transaction", async () => {
    const { p, heroes } = await ready(["fighter"], { [SWORD]: 5, "fine-copper-swords": 5 });
    const cap = itemCap(wolves, {});
    const transaction = vi.spyOn(Repository.prototype, "startAdventure");
    try {
      const over = await refusal(start(repo, p, heroes, [{ material: SWORD, amount: cap + 1 }]));
      expect(over).toMatchObject(BAD_USER_INPUT);
      expect(String(over)).toContain(`takes at most ${String(cap)}`);
      expect(await refusal(start(repo, p, heroes, [{ material: SWORD, amount: cap }, { material: "fine-copper-swords", amount: 1 }]))).toMatchObject(BAD_USER_INPUT);
      expect(transaction).not.toHaveBeenCalled();
    } finally {
      transaction.mockRestore();
    }
    await untouched(p, { [SWORD]: 5, "fine-copper-swords": 5 });
  });

  it("for an item the camp holds none of, by its read, with what it is short of", async () => {
    const { p, heroes } = await ready(["fighter"]);
    const transaction = vi.spyOn(Repository.prototype, "startAdventure");
    try {
      const refused = await refusal(start(repo, p, heroes, ONE));
      expect(refused).toBeInstanceOf(InsufficientResources);
      expect(refused).toMatchObject({ short: [{ material: SWORD, amount: 1, balance: 0 }] });
      expect(transaction).not.toHaveBeenCalled();
    } finally {
      transaction.mockRestore();
    }
    await untouched(p, {});
  });

  it("for an item spent between its read and its transaction, at every point a spend can land, and the balance is debited by the spend alone", async () => {
    const races = await everyInterleaving(async (k) => {
      const { p, heroes } = await ready(["fighter"], { [SWORD]: 1 });
      const race = winnerBefore(repo, k, () => repo.debit(p, home, randomUUID(), SWORD, 1));
      const refused = await refusal(start(race.repo, p, heroes, ONE));
      if (!race.ran()) return false;
      expect(refused, `k=${k}`).toBeInstanceOf(InsufficientResources);
      expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 0 });
      expect(await repo.openAdventure(p)).toBeUndefined();
      return true;
    });
    expect(races).toBeGreaterThan(0);
  });

  it("as two starts race for one item: it is debited once, and the loser is told an adventure is open", async () => {
    const races = await everyInterleaving(async (k) => {
      const { p, heroes } = await ready(["fighter", "fighter"], { [SWORD]: 1 });
      const [first, second] = heroes.map((h) => [h]);
      let winner: string | undefined;
      const race = winnerBefore(repo, k, async () => (winner = (await start(repo, p, must(first, "a party"), ONE)).adventureId));
      const refused = await refusal(start(race.repo, p, must(second, "another party"), ONE));
      if (!race.ran()) return false;
      expect(refused, `k=${k}`).toBeInstanceOf(AdventureOpen);
      expect(refused).toMatchObject({ adventureId: winner });
      expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 0 });
      return true;
    });
    expect(races).toBeGreaterThan(0);
  });
});

describe("an item and a cargo of the same resource", () => {
  const there = must(caravan.deliversTo, "the caravan's destination");

  /** A player whose party can take the caravan, with this many swords at Millbrook. */
  async function hubReady(swords: number) {
    const { p, heroes } = await ready(["fighter"]);
    await build(repo, p, home, must(caravan.facility, "the facility that posts the caravan"));
    await putUnlock(db, tables.player, p, must(location(there)?.unlock, "the destination's unlock"));
    await stock(repo, p, home, { [SWORD]: swords });
    return { p, heroes };
  }
  const go = (p: string, heroes: readonly Hero[], cargo: number, issuedBy = version) =>
    startAdventure(repo, p, issuedBy, randomUUID(), home, caravan.id, ids(heroes), { cargo: [{ material: SWORD, amount: cargo }], staying: [] }, ONE, undefined, () => "caravan-0");

  it("are debited together, once, with a ledger entry for the load and one for the item", async () => {
    const { p, heroes } = await hubReady(5);
    const started = await go(p, heroes, 3);
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 1 });
    expect(await ledger(p, started.adventureId, `load#${SWORD}`)).toMatchObject({ material: SWORD, delta: -3 });
    expect(await ledger(p, started.adventureId, `take#${SWORD}`)).toMatchObject({ material: SWORD, delta: -1 });
  });

  it("are refused when the camp holds the cargo and not the item beside it, saying what is left for the item", async () => {
    const { p, heroes } = await hubReady(3);
    const refused = await refusal(go(p, heroes, 3));
    expect(refused).toBeInstanceOf(InsufficientResources);
    expect(refused).toMatchObject({ short: [{ material: SWORD, amount: 1, balance: 0 }] });
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 3 });
    expect(await repo.openAdventure(p)).toBeUndefined();
  });

  it("come back together on a discard, as one credit with one ledger entry", async () => {
    const { p, heroes } = await hubReady(5);
    const started = await go(p, heroes, 3, "an-old-deploy");
    await discardAdventure(repo, p, { current: version, previous: undefined }, started.adventureId);
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 5 });
    expect(await ledger(p, started.adventureId, `return#${SWORD}`)).toMatchObject({ location: home, delta: 4, lost: 0 });
    expect(await balances(repo, p, there)).toEqual({});
  });
});

describe("an adventure with an item, ended", () => {
  it.each([
    ["on an arrival", ["fighter", "villager"], (r: AdventureResult) => r.outcome === "complete", [], "complete"],
    ["on a retreat", ["fighter", "villager"], () => true, RETREAT, "retreat"],
    ["when all are down", ["villager"], (r: AdventureResult) => r.outcome === "defeat", [], "defeat"],
  ] as const)("%s returns nothing: the item is used up", async (_what, types, ends, overrides, outcome) => {
    const { p, heroes } = await ready(types, { [SWORD]: 2 });
    const started = await start(repo, p, heroes, ONE, seedFor(types, ONE, ends));
    const settled = await submit(p, started.adventureId, [...overrides]);
    expect(settled.result).toMatchObject({ outcome });
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 1 });
    expect((await ledgerItems(db, tables.player, p)).filter((entry) => entry["material"] === SWORD)).toHaveLength(1);
  });
});

describe("an adventure with an item, discarded", () => {
  it("returns the item to the camp, with a ledger entry, once", async () => {
    const { p, heroes } = await ready(["fighter"], { [SWORD]: 2 });
    // Issued by a deploy that can no longer verify it, which is when a discard is allowed (decision 0030).
    const started = await start(repo, p, heroes, ONE, "wolves-0", randomUUID(), "an-old-deploy");
    const discarded = await discardAdventure(repo, p, { current: version, previous: undefined }, started.adventureId);
    expect(discarded.status).toBe("DISCARDED");
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 2 });
    expect(await ledger(p, started.adventureId, `return#${SWORD}`)).toMatchObject({ location: home, delta: 1, lost: 0 });
    expect((await discardAdventure(repo, p, { current: version, previous: undefined }, started.adventureId)).status).toBe("DISCARDED");
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: 2 });
  });

  it("loses the item to a warehouse that filled while the party was out", async () => {
    const { p, heroes } = await ready(["fighter"], { [SWORD]: 1 });
    const started = await start(repo, p, heroes, ONE, "wolves-0", randomUUID(), "an-old-deploy");
    const cap = warehouseCapacity(1);
    await stock(repo, p, home, { [SWORD]: cap });
    await discardAdventure(repo, p, { current: version, previous: undefined }, started.adventureId);
    expect(await balances(repo, p, home)).toMatchObject({ [SWORD]: cap });
    expect(await ledger(p, started.adventureId, `return#${SWORD}`)).toMatchObject({ delta: 0, lost: 1 });
  });
});

describe("the largest cap", () => {
  it("is the most any job allows, which the schema bounds a start's items by", () => {
    expect(LARGEST_ITEM_CAP).toBe(Math.max(...Object.values(JOBS).map((job) => itemCap(job, {}))));
  });
});
