import { randomUUID } from "node:crypto";

import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import { sortBy } from "es-toolkit";
import { beforeAll, describe, expect, it } from "vitest";

import { heroNames, location, type Material, must, SPRITE_SET_PRESENTATION, SPRITE_SETS } from "@heat/engine";

import { type Tables } from "../src/db/client.js";
import { type Hero, InsufficientBalance, RecruitRefused, Repository, TransactionConflict } from "../src/db/repository.js";
import { recruitHero } from "../src/recruit.js";
import { HallFull, HallLevel, InsufficientResources } from "../src/refusals.js";
import { connected, heroFixture, player, putCamp as putCampAt, stock } from "./data.js";
import { playerKeys } from "./keys.js";
import { cancelled, everyInterleaving, type Race, winnerBefore } from "./race.js";
import { BAD_USER_INPUT, refusal } from "./refusal.js";

let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;

beforeAll(() => {
  ({ db, tables, repo } = connected());
});

const at = "millbrook";

/** A camp in a given state, as the transactions that kill heroes will leave it. */
const putCamp = (p: string, activeHeroes: number, livingHeroes: number) => putCampAt(db, tables, p, at, activeHeroes, livingHeroes);

describe("recruitHero: the free villager", () => {
  it("gives a new player a villager drawn by the hub, and counts it into the camp", async () => {
    const p = player();
    const requestId = randomUUID();
    const hero = await recruitHero(repo, p, at, "villager", requestId);
    expect(hero).toMatchObject({ id: requestId, location: at, unitType: "villager", level: 1, xp: 0, status: "ALIVE" });
    expect(SPRITE_SETS.villager).toContain(hero.spriteSet);
    expect(heroNames(SPRITE_SET_PRESENTATION[hero.spriteSet] ?? "either")).toContain(hero.name);
    expect(await repo.heroes(p)).toEqual([hero]);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1, hallLevel: 1, stored: true });
  });

  it("charges for a second villager while a hero is alive, and refuses it without the pine logs", async () => {
    const p = player();
    await recruitHero(repo, p, at, "villager", randomUUID());
    expect(await refusal(recruitHero(repo, p, at, "villager", randomUUID()))).toBeInstanceOf(InsufficientResources);
    expect((await repo.heroes(p)).length).toBe(1);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1 });
  });

  it("answers a repeated request with the hero it already made", async () => {
    const p = player();
    const requestId = randomUUID();
    const first = await recruitHero(repo, p, at, "villager", requestId);
    expect(await recruitHero(repo, p, at, "villager", requestId)).toEqual(first);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1 });
  });

  it("refuses a request id reused for another unit type, before any rule is read", async () => {
    const p = player();
    const requestId = randomUUID();
    await recruitHero(repo, p, at, "villager", requestId);
    // A fighter has no copper ore here, and the refusal is still the reuse, not the price.
    expect(await refusal(recruitHero(repo, p, at, "fighter", requestId))).toMatchObject(BAD_USER_INPUT);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1 });
  });

  it("lets exactly one of five concurrent recruits win", async () => {
    const p = player();
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map(() => recruitHero(repo, p, at, "villager", randomUUID())));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await repo.heroes(p)).length).toBe(1);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1 });
  });

  it("makes one hero from three concurrent repeats of one request", async () => {
    const p = player();
    const requestId = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => recruitHero(repo, p, at, "villager", requestId)));
    expect(new Set(results.map((h) => h.id))).toEqual(new Set([requestId]));
    expect((await repo.heroes(p)).length).toBe(1);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1 });
  });

  it("draws the name to suit the sprite set it drew", async () => {
    // The first draw picks the set, the second the name.
    const draws = (set: string) => {
      const values = [SPRITE_SETS.villager.indexOf(set), 0];
      return (max: number) => Math.min(values.shift() ?? 0, max - 1);
    };
    const man = await recruitHero(repo, player(), at, "villager", randomUUID(), draws("villager-08"));
    expect(man).toMatchObject({ spriteSet: "villager-08", name: heroNames("masculine")[0] });
    const woman = await recruitHero(repo, player(), at, "villager", randomUUID(), draws("villager-07"));
    expect(woman).toMatchObject({ spriteSet: "villager-07", name: heroNames("feminine")[0] });
  });

  it("is free again in a camp of dead heroes with a free slot", async () => {
    const p = player();
    await putCamp(p, 2, 0);
    await recruitHero(repo, p, at, "villager", randomUUID());
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 3, livingHeroes: 1 });
  });

  it("refuses when the hall is full of dead heroes", async () => {
    const p = player();
    await putCamp(p, 4, 0);
    expect(await refusal(recruitHero(repo, p, at, "villager", randomUUID()))).toBeInstanceOf(HallFull);
    expect(await repo.heroes(p)).toEqual([]);
  });

  it("holds the rules in the transaction, against a camp read before another recruit", async () => {
    const p = player();
    await putCamp(p, 0, 0);
    const stale = await repo.camp(p, at);
    await recruitHero(repo, p, at, "villager", randomUUID());
    const hero = heroFixture(at);
    await expect(repo.recruit(p, stale, 4, hero, [], "none")).rejects.toBeInstanceOf(RecruitRefused);
    expect((await repo.heroes(p)).length).toBe(1);
  });

  it("refuses a fighter with no copper ore and an unknown unit type", async () => {
    const p = player();
    expect(await refusal(recruitHero(repo, p, at, "fighter", randomUUID()))).toBeInstanceOf(InsufficientResources);
    expect(await refusal(recruitHero(repo, p, at, "dragon", randomUUID()))).toMatchObject(BAD_USER_INPUT);
    expect(await repo.heroes(p)).toEqual([]);
  });
});

/** A camp with living heroes and holdings, as recruits and settlements leave it. */
async function putPaidCamp(p: string, livingHeroes: number, holdings: Partial<Record<Material, number>>) {
  await putCamp(p, livingHeroes, livingHeroes);
  await stock(repo, p, at, holdings);
}

const wren = (): Hero => heroFixture(at);

async function ledgerDelta(p: string, heroId: string, material: string): Promise<number | undefined> {
  const r = await db.send(new GetCommand({ TableName: tables.player, Key: playerKeys.ledger(p, heroId, `debit#${material}`) }));
  return r.Item?.["delta"] as number | undefined;
}

const byMaterial = (holdings: { material: string; balance: number }[]) => sortBy(holdings, ["material"]);

describe("recruitHero: paid", () => {
  it("recruits a villager for 20 pine logs while a hero is alive, with one debit and one ledger entry", async () => {
    const p = player();
    await putPaidCamp(p, 1, { "pine-logs": 35 });
    const requestId = randomUUID();
    const hero = await recruitHero(repo, p, at, "villager", requestId);
    expect(hero).toMatchObject({ id: requestId, unitType: "villager", status: "ALIVE" });
    expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 15 }]);
    expect(await ledgerDelta(p, requestId, "pine-logs")).toBe(-20);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
  });

  it("recruits a fighter for 40 copper ore, put into the holdings directly since no job yields copper ore yet", async () => {
    const p = player();
    await putPaidCamp(p, 1, { "copper-ore": 40, "pine-logs": 10 });
    const requestId = randomUUID();
    const hero = await recruitHero(repo, p, at, "fighter", requestId);
    expect(hero.unitType).toBe("fighter");
    expect(SPRITE_SETS.fighter).toContain(hero.spriteSet);
    expect(byMaterial(await repo.holdings(p, at))).toEqual([
      { material: "copper-ore", balance: 0 },
      { material: "pine-logs", balance: 10 },
    ]);
    expect(await ledgerDelta(p, requestId, "copper-ore")).toBe(-40);
    expect(await ledgerDelta(p, requestId, "pine-logs")).toBeUndefined();
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
  });

  it("recruits a lumberjack for 40 pine logs, drawn from its own sprite set, at hall level 1 (Issue-287)", async () => {
    const p = player();
    await putPaidCamp(p, 1, { "pine-logs": 45 });
    const requestId = randomUUID();
    const hero = await recruitHero(repo, p, at, "lumberjack", requestId);
    expect(hero).toMatchObject({ id: requestId, unitType: "lumberjack", status: "ALIVE" });
    expect(SPRITE_SETS.lumberjack).toContain(hero.spriteSet);
    expect(heroNames(SPRITE_SET_PRESENTATION[hero.spriteSet] ?? "either")).toContain(hero.name);
    expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 5 }]);
    expect(await ledgerDelta(p, requestId, "pine-logs")).toBe(-40);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
  });

  it("recruits a miner for 30 copper ore and 20 pine logs, one ledger entry per material, and says what is short without both (Issue-287)", async () => {
    const p = player();
    await putPaidCamp(p, 1, { "copper-ore": 30, "pine-logs": 10 });
    const refused = await refusal(recruitHero(repo, p, at, "miner", randomUUID()));
    expect(refused).toBeInstanceOf(InsufficientResources);
    expect(refused).toMatchObject({ short: [{ material: "pine-logs", amount: 20, balance: 10 }] });
    await repo.setBalance(p, at, "pine-logs", 25);
    const requestId = randomUUID();
    const hero = await recruitHero(repo, p, at, "miner", requestId);
    expect(hero).toMatchObject({ id: requestId, unitType: "miner", status: "ALIVE" });
    expect(SPRITE_SETS.miner).toContain(hero.spriteSet);
    expect(byMaterial(await repo.holdings(p, at))).toEqual([
      { material: "copper-ore", balance: 0 },
      { material: "pine-logs", balance: 5 },
    ]);
    expect(await ledgerDelta(p, requestId, "copper-ore")).toBe(-30);
    expect(await ledgerDelta(p, requestId, "pine-logs")).toBe(-20);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
  });

  it("charges a fighter even when no hero is alive: only the villager is free", async () => {
    const p = player();
    const refused = await refusal(recruitHero(repo, p, at, "fighter", randomUUID()));
    expect(refused).toBeInstanceOf(InsufficientResources);
    expect(refused).toMatchObject({ short: [{ material: "copper-ore", amount: 40, balance: 0 }] });
    await putPaidCamp(p, 0, { "copper-ore": 40 });
    await recruitHero(repo, p, at, "fighter", randomUUID());
    expect(await repo.holdings(p, at)).toEqual([{ material: "copper-ore", balance: 0 }]);
  });

  it("refuses a unit type the hall is too low for with the level it needs, before the price, and debits nothing", async () => {
    // The first recruit this location offers above a new camp's hall, with its price in stock: the hall's level is the rule that answers.
    const high = must(location(at)?.recruits.find((r) => r.hallLevel > 1), "a recruit that needs a higher hall");
    const p = player();
    const price = Object.fromEntries(high.cost.map((c) => [c.material, c.amount]));
    await putPaidCamp(p, 1, price);
    const refused = await refusal(recruitHero(repo, p, at, high.unitType, randomUUID()));
    expect(refused).toBeInstanceOf(HallLevel);
    expect(refused).toMatchObject({ hallLevel: high.hallLevel, message: `a ${high.unitType} needs a level ${high.hallLevel} hall` });
    expect(sortBy(await repo.holdings(p, at), ["material"])).toEqual(sortBy(high.cost.map((c) => ({ material: c.material, balance: c.amount })), ["material"]));
    expect(await repo.heroes(p)).toEqual([]);
  });

  it("says what is short when the camp cannot pay, and debits nothing", async () => {
    const p = player();
    await putPaidCamp(p, 1, { "pine-logs": 19 });
    const refused = await refusal(recruitHero(repo, p, at, "villager", randomUUID()));
    expect(refused).toBeInstanceOf(InsufficientResources);
    expect(refused).toMatchObject({ short: [{ material: "pine-logs", amount: 20, balance: 19 }] });
    expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 19 }]);
    expect(await repo.heroes(p)).toEqual([]);
  });

  it("debits once for three concurrent repeats of one paid request", async () => {
    const p = player();
    await putPaidCamp(p, 1, { "pine-logs": 60 });
    const requestId = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => recruitHero(repo, p, at, "villager", requestId)));
    expect(new Set(results.map((h) => h.id))).toEqual(new Set([requestId]));
    expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 40 }]);
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
  });

  it("gives the last slot to one of two concurrent paid recruits, and tells the other the hall is full", async () => {
    for (let round = 0; round < 5; round++) {
      const p = player();
      await putPaidCamp(p, 3, { "pine-logs": 100 });
      const results = await Promise.allSettled([1, 2].map(() => recruitHero(repo, p, at, "villager", randomUUID())));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const lost = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(must(lost, "the refused recruit").reason).toBeInstanceOf(HallFull);
      expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 80 }]);
      expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 4, livingHeroes: 4 });
    }
  });

  it("pays for one of two concurrent recruits with pine logs for one, and tells the other what is short", async () => {
    for (let round = 0; round < 5; round++) {
      const p = player();
      await putPaidCamp(p, 1, { "pine-logs": 30 });
      const results = await Promise.allSettled([1, 2].map(() => recruitHero(repo, p, at, "villager", randomUUID())));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const lost = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(must(lost, "the refused recruit").reason).toBeInstanceOf(InsufficientResources);
      expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 10 }]);
      expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
    }
  });

  type Place = (k: number, winner: () => Promise<unknown>) => Race;
  const before: Place = (k, winner) => winnerBefore(repo, k, winner);
  const afterConflict: Place = (k, winner) => cancelled(repo, "recruit", new TransactionConflict("conflict"), k, winner);

  /**
   * A paid recruit with another request's recruit placed by `place`, at a camp
   * with the given living heroes and pine logs: wherever the other commits first,
   * this one is told `rule`, and the camp is left as the one recruit left it.
   */
  function lostRecruit(living: number, pineLogs: number, rule: typeof HallFull | typeof InsufficientResources, place: Place): Promise<number> {
    return everyInterleaving(async (k) => {
      const p = player();
      await putPaidCamp(p, living, { "pine-logs": pineLogs });
      const late = place(k, () => recruitHero(repo, p, at, "villager", randomUUID()));
      const lost = await refusal(recruitHero(late.repo, p, at, "villager", randomUUID()));
      if (!late.ran()) return false;
      expect(lost).toBeInstanceOf(rule);
      expect(await repo.heroes(p)).toHaveLength(1);
      expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: pineLogs - 20 }]);
      expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: living + 1, livingHeroes: living + 1 });
      return true;
    });
  }

  it("tells a recruit the hall is full wherever another request's recruit takes the last slot first (Issue-261)", async () => {
    // Before each of getHero, camp, heroes and recruit.
    expect(await lostRecruit(3, 100, HallFull, before)).toBe(4);
  });

  it("tells a recruit what is short wherever another request's recruit spends the pine logs first (Issue-261)", async () => {
    expect(await lostRecruit(1, 30, InsufficientResources, before)).toBe(4);
  });

  it("retries a recruit cancelled by another request's, still committing, and tells it the rule that now fails", async () => {
    // Before each of the next run's getHero, camp, heroes and recruit.
    expect(await lostRecruit(3, 100, HallFull, afterConflict)).toBe(4);
    expect(await lostRecruit(1, 30, InsufficientResources, afterConflict)).toBe(4);
  });

  it("holds the price in the transaction: a villager read as free is refused once a hero lives", async () => {
    const p = player();
    await putPaidCamp(p, 0, { "pine-logs": 100 });
    const stale = await repo.camp(p, at);
    await recruitHero(repo, p, at, "villager", randomUUID());
    await expect(repo.recruit(p, stale, 4, wren(), [], "none")).rejects.toBeInstanceOf(RecruitRefused);
    expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 100 }]);
  });

  it("holds the balance in the transaction, against holdings read before another debit", async () => {
    const p = player();
    await putPaidCamp(p, 1, { "pine-logs": 20 });
    await recruitHero(repo, p, at, "villager", randomUUID());
    const hero = wren();
    const camp = await repo.camp(p, at);
    await expect(repo.recruit(p, camp, 4, hero, [{ material: "pine-logs", amount: 20 }], "some")).rejects.toBeInstanceOf(InsufficientBalance);
    expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 0 }]);
    expect(await ledgerDelta(p, hero.id, "pine-logs")).toBeUndefined();
    expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
  });
});

describe("recruitHero: a repeat that loses the race to the request it repeats (Issue-175)", () => {
  /**
   * Runs a repeat of one request with the request itself committing before
   * each of the repeat's calls in turn, and answers how many it ran: the
   * repeat answers the hero, made once, wherever the other commits.
   */
  async function race(
    setup: (p: string) => Promise<void>,
    made: (p: string) => Promise<void>,
    place: (k: number, winner: () => Promise<unknown>) => Race = (k, winner) => winnerBefore(repo, k, winner),
  ): Promise<number> {
    return everyInterleaving(async (k) => {
      const p = player();
      await setup(p);
      const requestId = randomUUID();
      const late = place(k, () => recruitHero(repo, p, at, "villager", requestId));
      const hero = await recruitHero(late.repo, p, at, "villager", requestId);
      expect(hero).toEqual(await repo.getHero(p, requestId));
      await made(p);
      return late.ran();
    });
  }

  it("answers the free villager with the hero, never a price the hero it repeats has set", async () => {
    const runs = await race(() => Promise.resolve(), async (p) => {
      expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1 });
    });
    // Before each of getHero, camp, heroes and recruit.
    expect(runs).toBe(4);
  });

  it("answers a paid villager with the hero, never the balance the hero it repeats has spent", async () => {
    const runs = await race((p) => putPaidCamp(p, 1, { "pine-logs": 20 }), async (p) => {
      expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 0 }]);
      expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 2, livingHeroes: 2 });
    });
    expect(runs).toBe(4);
  });

  it("retries a recruit cancelled by the request it repeats, still committing, and answers its hero", async () => {
    const conflict = (k: number, winner: () => Promise<unknown>): Race => cancelled(repo, "recruit", new TransactionConflict("conflict"), k, winner);
    const runs = await race((p) => putPaidCamp(p, 1, { "pine-logs": 20 }), async (p) => {
      expect(await repo.holdings(p, at)).toEqual([{ material: "pine-logs", balance: 0 }]);
    }, conflict);
    // Before each of the next run's getHero, camp, heroes and recruit.
    expect(runs).toBe(4);
  });
});
