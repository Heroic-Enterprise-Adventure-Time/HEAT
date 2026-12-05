import { randomUUID } from "node:crypto";

import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { beforeAll, describe, expect, it } from "vitest";

import { type FacilityKind, jobFacilityLevel, JOBS, jobsPostedBy, location, must, UNIT_PROFILES } from "@heat/engine";

import { type Tables } from "../src/db/client.js";
import { type AdventureRecord, type Camp, type Hero, type HeroStatus, Repository, TransactionConflict } from "../src/db/repository.js";
import { recruitHero } from "../src/recruit.js";
import { AdventureOpen, HeroAdventuring, HeroDead, HeroNotHere, HeroRetired, Requires } from "../src/refusals.js";
import { retireHero } from "../src/retire.js";
import { startAdventure } from "../src/start.js";
import { submitAdventure } from "../src/submit.js";
import { MemoryTimelines } from "../src/timelines.js";
import { build, connected, player, putHeroes as putHeroesAt } from "./data.js";
import { cancelled, everyInterleaving, type Race, winnerBefore } from "./race.js";
import { BAD_USER_INPUT, refusal } from "./refusal.js";
import { PREVIOUS_VERSION as version } from "./versions.js";

/**
 * startAdventure against DynamoDB Local: the job on the location's board,
 * or at a facility the camp has built, the party validated, the snapshot issued and stamped, and the one-adventure
 * rule and the adventuring mark under concurrent starts and retires.
 */

let db: DynamoDBDocumentClient;
let tables: Tables;
let repo: Repository;

beforeAll(() => {
  ({ db, tables, repo } = connected());
});

const at = "millbrook";
const wolves = "wolves-on-the-mill-road";

/**
 * The repository with its first read of a camp seeing the facility at the
 * level, as a start that read the camp just before it changed would; every
 * later read, the transaction's among them, sees the camp as it is.
 */
function staleFacility(kind: FacilityKind, level: number): Repository {
  let reads = 0;
  return new Proxy(repo, {
    get: (target, key, receiver): unknown =>
      key === "camp"
        ? async (id: string, location: string): Promise<Camp> => {
            const camp = await target.camp(id, location);
            return reads++ === 0 ? { ...camp, facilities: { ...camp.facilities, [kind]: level } } : camp;
          }
        : Reflect.get(target, key, receiver),
  });
}

/** Heroes and a camp whose counts agree with them, as recruits and deaths leave them. */
const putHeroes = (p: string, statuses: HeroStatus[], location = at): Promise<Hero[]> => putHeroesAt(db, tables, p, statuses, location);

describe("startAdventure", () => {
  it("starts the wolves job with the free villager: the record, the snapshot, the open item and the mark", async () => {
    const p = player();
    const villager = await recruitHero(repo, p, at, "villager", randomUUID());
    const now = new Date("2026-10-22T09:00:00Z");

    const started = await startAdventure(repo, p, version, randomUUID(), at, wolves, [villager.id], undefined, undefined, now);

    expect(started).toMatchObject({ playerId: p, location: at, jobId: wolves, version, startedAt: now.toISOString(), status: "OPEN" });
    expect(started.seed).toMatch(/^[0-9a-f-]{36}$/);
    expect(started.snapshot).toEqual({
      version,
      jobId: wolves,
      heroes: [{
        heroId: villager.id, unitType: "villager", name: villager.name, spriteSet: villager.spriteSet, level: 1,
        stats: must(UNIT_PROFILES.villager, "the villager profile").stats,
      }],
      items: [],
    });
    expect(await repo.getAdventure(started.adventureId)).toEqual(started);
    expect(await repo.openAdventure(p)).toEqual({ adventureId: started.adventureId, seed: started.seed, startedAt: started.startedAt });
    expect((await repo.getHero(p, villager.id))?.adventureId).toBe(started.adventureId);
  });

  it("takes a party of up to four, in the order given", async () => {
    const p = player();
    const heroes = await putHeroes(p, ["ALIVE", "ALIVE", "ALIVE", "ALIVE"]);
    const ids = heroes.map((h) => h.id).reverse();
    const started = await startAdventure(repo, p, version, randomUUID(), at, "timber-from-the-near-woods", ids);
    expect(started.snapshot.heroes.map((h) => h.heroId)).toEqual(ids);
  });

  it("refuses a second start while one is open, naming the open one", async () => {
    const p = player();
    const heroes = await putHeroes(p, ["ALIVE", "ALIVE"]);
    const a = must(heroes[0], "hero a");
    const b = must(heroes[1], "hero b");
    const first = await startAdventure(repo, p, version, randomUUID(), at, wolves, [a.id]);
    const refused = await refusal(startAdventure(repo, p, version, randomUUID(), at, wolves, [b.id]));
    expect(refused).toBeInstanceOf(AdventureOpen);
    expect(refused).toMatchObject({ adventureId: first.adventureId });
    expect((await repo.getHero(p, b.id))?.adventureId).toBeNull();
  });

  it("answers a repeat with the adventure it started, open, settled or discarded, and refuses its id for another start", async () => {
    const p = player();
    const villager = await recruitHero(repo, p, at, "villager", randomUUID());
    const requestId = randomUUID();
    const first = await startAdventure(repo, p, version, requestId, at, wolves, [villager.id]);
    expect(first.adventureId).toBe(requestId);
    expect(await startAdventure(repo, p, version, requestId, at, wolves, [villager.id])).toEqual(first);
    expect(await refusal(startAdventure(repo, p, version, requestId, at, "timber-from-the-near-woods", [villager.id]))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(startAdventure(repo, player(), version, requestId, at, wolves, [villager.id]))).toMatchObject(BAD_USER_INPUT);

    // Settled: the lone villager dies to the wolves (settle.test.ts), so the repeat's party is refused, and then found started.
    await submitAdventure(repo, new MemoryTimelines(), p, version, requestId, []);
    expect(await startAdventure(repo, p, version, requestId, at, wolves, [villager.id])).toMatchObject({ adventureId: requestId, status: "SETTLED" });

    // Discarded: the party is back and alive, so the repeat reaches the transaction, whose record already exists.
    const q = player();
    const hero = must((await putHeroes(q, ["ALIVE"]))[0], "the hero");
    const again = randomUUID();
    await repo.discard(q, await startAdventure(repo, q, version, again, at, wolves, [hero.id]));
    expect(await startAdventure(repo, q, version, again, at, wolves, [hero.id])).toMatchObject({ adventureId: again, status: "DISCARDED" });
    expect(await repo.openAdventure(q)).toBeUndefined();
    expect((await repo.getHero(q, hero.id))?.adventureId).toBeNull();
  });

  it("answers the adventure when the SDK sends a start again after it committed", async () => {
    const p = player();
    const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
    const requestId = randomUUID();
    // The transaction commits and its answer is lost, so the SDK sends it again, which its own writes refuse.
    const resent = new Proxy(repo, {
      get: (target, key, receiver): unknown =>
        key === "startAdventure"
          ? async (...args: Parameters<Repository["startAdventure"]>): Promise<AdventureRecord> => {
              await target.startAdventure(...args);
              return target.startAdventure(...args);
            }
          : Reflect.get(target, key, receiver),
    });
    const started = await startAdventure(resent, p, version, requestId, at, wolves, [hero.id]);
    expect(started).toMatchObject({ adventureId: requestId, status: "OPEN" });
    expect(await repo.openAdventure(p)).toMatchObject({ adventureId: requestId });
  });

  it("answers a repeat with the first's adventure wherever the first commits", async () => {
    const answered = await everyInterleaving(async (k) => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      const requestId = randomUUID();
      let first: AdventureRecord | undefined;
      const late = winnerBefore(repo, k, async () => (first = await startAdventure(repo, p, version, requestId, at, wolves, [hero.id])));
      const repeat = await startAdventure(late.repo, p, version, requestId, at, wolves, [hero.id]);
      if (!late.ran()) return false;
      expect(repeat).toEqual(first);
      return true;
    });
    // Before each of openAdventure, getHero and startAdventure.
    expect(answered).toBe(3);
  });

  it("refuses a job that is not on the location's board, and a location that does not exist", async () => {
    const p = player();
    const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
    expect(await refusal(startAdventure(repo, p, version, randomUUID(), at, "dragons-in-the-well", [hero.id]))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(startAdventure(repo, p, version, randomUUID(), at, "toString", [hero.id]))).toMatchObject(BAD_USER_INPUT);
    expect(await refusal(startAdventure(repo, p, version, randomUUID(), "atlantis", wolves, [hero.id]))).toMatchObject(BAD_USER_INPUT);
  });

  it("refuses another player's hero, a hero elsewhere, a dead hero and a retired one", async () => {
    const p = player();
    const theirs = must((await putHeroes(player(), ["ALIVE"]))[0], "their hero");
    const away = must((await putHeroes(p, ["ALIVE"], "elsewhere"))[0], "the hero elsewhere");
    const heroes = await putHeroes(p, ["ALIVE", "DEAD", "RETIRED"]);
    const alive = must(heroes[0], "the living hero");
    const dead = must(heroes[1], "the dead hero");
    const retired = must(heroes[2], "the retired hero");
    const refused = (ids: string[]) => refusal(startAdventure(repo, p, version, randomUUID(), at, wolves, ids));
    // Another player's hero is not said to exist, so it is the client's defect, not a refusal.
    expect(await refused([alive.id, theirs.id])).toMatchObject(BAD_USER_INPUT);
    expect(await refused([randomUUID()])).toMatchObject(BAD_USER_INPUT);
    expect(await refused([alive.id, away.id])).toBeInstanceOf(HeroNotHere);
    expect(await refused([alive.id, dead.id])).toBeInstanceOf(HeroDead);
    expect(await refused([alive.id, retired.id])).toBeInstanceOf(HeroRetired);
    expect(await refused([alive.id, dead.id])).toMatchObject({ heroId: dead.id });
    expect(await repo.openAdventure(p)).toBeUndefined();
    expect((await repo.getHero(p, alive.id))?.adventureId).toBeNull();
  });

  it("lets exactly one of several concurrent starts win, and answers the others with it", async () => {
    for (let round = 0; round < 5; round++) {
      const p = player();
      const heroes = await putHeroes(p, ["ALIVE", "ALIVE", "ALIVE"]);
      const first = must(heroes[0], "the first hero").id;
      const second = must(heroes[1], "the second hero").id;
      const third = must(heroes[2], "the third hero").id;
      // Two starts with the same hero, one with another: every pair conflicts somewhere.
      const parties = [[first], [first], [second, third]];
      const results = await Promise.allSettled(parties.map((ids) => startAdventure(repo, p, version, randomUUID(), at, wolves, ids)));
      const won = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      expect(won).toHaveLength(1);
      const winner = must(won[0], "the winning start");
      for (const r of results) {
        if (r.status === "rejected") {
          expect(r.reason).toBeInstanceOf(AdventureOpen);
          expect(r.reason).toMatchObject({ adventureId: winner.adventureId });
        }
      }
      expect((await repo.openAdventure(p))?.adventureId).toBe(winner.adventureId);
      const marked = (await repo.heroes(p)).filter((h) => h.adventureId !== null).map((h) => h.id).sort();
      expect(marked).toEqual(winner.snapshot.heroes.map((h) => h.heroId).sort());
    }
  });

  /** Two starts of one hero, the winner placed by `place`: the loser answers AdventureOpen, naming it. */
  function lostStart(place: (k: number, winner: () => Promise<unknown>) => Race): Promise<number> {
    return everyInterleaving(async (k) => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      let winner: AdventureRecord | undefined;
      const late = place(k, async () => (winner = await startAdventure(repo, p, version, randomUUID(), at, wolves, [hero.id])));
      const lost = await refusal(startAdventure(late.repo, p, version, randomUUID(), at, wolves, [hero.id]));
      if (!late.ran()) return false;
      expect(lost).toBeInstanceOf(AdventureOpen);
      expect(lost).toMatchObject({ adventureId: winner?.adventureId });
      return true;
    });
  }

  it("answers AdventureOpen, naming the winner, wherever another start of the same hero commits", async () => {
    // Before each of openAdventure, getHero and startAdventure.
    expect(await lostStart((k, winner) => winnerBefore(repo, k, winner))).toBe(3);
  });

  it("retries a start cancelled by another start still committing, and answers AdventureOpen", async () => {
    // Before each of the next run's openAdventure, getHero and startAdventure.
    expect(await lostStart((k, winner) => cancelled(repo, "startAdventure", new TransactionConflict("conflict"), k, winner))).toBe(3);
  });
});

/**
 * Every facility a camp at Millbrook may build that posts a job, with the
 * first job it posts, read from the content (typescript.md, rule 25): the
 * mine (Issue-133), the lumber camp (Issue-291) and the caravan hub
 * (Issue-352), which needs a level-2 warehouse first. A facility every camp
 * has, the hall or the warehouse, is not among them: a job of its own could
 * never be refused for want of it.
 */
const posters = must(location(at), "Millbrook").buildableFacilities.flatMap((kind) => {
  const job = jobsPostedBy(at, kind)[0];
  return job ? [{ kind, job: job.id }] : [];
});

describe("a facility's job (Issue-133, Issue-291, Issue-352)", () => {
  it("is the mine's, the lumber camp's and the caravan hub's: the facilities a camp at Millbrook may build that post one", () => {
    expect(posters.map((poster) => poster.kind)).toEqual(["mine", "lumber-camp", "caravan-hub"]);
  });

  for (const { kind, job } of posters) {
    it(`refuses the ${kind}'s job while the camp has not built it, and writes nothing`, async () => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      const refused = await refusal(startAdventure(repo, p, version, randomUUID(), at, job, [hero.id]));
      expect(refused).toBeInstanceOf(Requires);
      expect(refused).toMatchObject({ missing: [{ kind, level: 1 }] });
      expect(await repo.openAdventure(p)).toBeUndefined();
      expect((await repo.getHero(p, hero.id))?.adventureId).toBeNull();
    });

    it(`starts the ${kind}'s job once the camp has built it`, async () => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      await build(repo, p, at, kind);
      const started = await startAdventure(repo, p, version, randomUUID(), at, job, [hero.id]);
      expect(started).toMatchObject({ location: at, jobId: job, status: "OPEN" });
      expect((await repo.openAdventure(p))?.adventureId).toBe(started.adventureId);
      expect((await repo.getHero(p, hero.id))?.adventureId).toBe(started.adventureId);
    });

    it(`refuses the ${kind}'s job at a camp that has built every other facility that posts one: a job needs its own`, async () => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      for (const other of posters) if (other.kind !== kind) await build(repo, p, at, other.kind);
      const refused = await refusal(startAdventure(repo, p, version, randomUUID(), at, job, [hero.id]));
      expect(refused).toBeInstanceOf(Requires);
      expect(refused).toMatchObject({ missing: [{ kind, level: 1 }] });
      expect(await repo.openAdventure(p)).toBeUndefined();
    });

    it(`holds the rule for the ${kind} in the transaction, against a camp read with it built`, async () => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      // The first read of the camp sees the facility, as no camp yet can lose one; the transaction finds no item for it.
      const refused = await refusal(startAdventure(staleFacility(kind, 1), p, version, randomUUID(), at, job, [hero.id]));
      expect(refused).toBeInstanceOf(Requires);
      expect(refused).toMatchObject({ missing: [{ kind, level: 1 }] });
      expect(await repo.openAdventure(p)).toBeUndefined();
      expect((await repo.getHero(p, hero.id))?.adventureId).toBeNull();
    });
  }

  it("needs nothing built for a job on the job board", async () => {
    const p = player();
    const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
    expect((await startAdventure(repo, p, version, randomUUID(), at, wolves, [hero.id])).jobId).toBe(wolves);
  });
});

/**
 * Every job that a facility's second level posts (Issue-357), read from the
 * content (typescript.md, rule 25): the mine's deep seam and the lumber
 * camp's old-growth stand, each needing its facility at level 2.
 */
const secondLevelJobs = Object.values(JOBS).flatMap((job) => (job.facility && jobFacilityLevel(job) === 2 ? [{ kind: job.facility, job: job.id }] : []));

describe("a second level's job (Issue-357)", () => {
  it("is the mine's and the lumber camp's", () => {
    expect(secondLevelJobs.map((j) => j.kind)).toEqual(["mine", "lumber-camp"]);
  });

  for (const { kind, job } of secondLevelJobs) {
    it(`refuses ${job} at a level-1 ${kind}, saying it needs level 2, and writes nothing`, async () => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      await build(repo, p, at, kind, 1);
      const refused = await refusal(startAdventure(repo, p, version, randomUUID(), at, job, [hero.id]));
      expect(refused).toBeInstanceOf(Requires);
      expect(refused).toMatchObject({ missing: [{ kind, level: 2 }] });
      expect(await repo.openAdventure(p)).toBeUndefined();
      expect((await repo.getHero(p, hero.id))?.adventureId).toBeNull();
    });

    it(`starts ${job} once the ${kind} is at level 2`, async () => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      await build(repo, p, at, kind, 2);
      const started = await startAdventure(repo, p, version, randomUUID(), at, job, [hero.id]);
      expect(started).toMatchObject({ location: at, jobId: job, status: "OPEN" });
    });

    it(`holds level 2 of the ${kind} in the transaction, against a camp read with it built`, async () => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      await build(repo, p, at, kind, 1);
      const refused = await refusal(startAdventure(staleFacility(kind, 2), p, version, randomUUID(), at, job, [hero.id]));
      expect(refused).toBeInstanceOf(Requires);
      expect(refused).toMatchObject({ missing: [{ kind, level: 2 }] });
      expect(await repo.openAdventure(p)).toBeUndefined();
    });
  }
});

describe("no retiring a hero while it is adventuring", () => {
  it("refuses the retire until the adventure is settled, or until the hero is dead", async () => {
    const p = player();
    const villager = await recruitHero(repo, p, at, "villager", randomUUID());
    const started = await startAdventure(repo, p, version, randomUUID(), at, wolves, [villager.id]);
    expect(await refusal(retireHero(repo, p, villager.id))).toBeInstanceOf(HeroAdventuring);
    expect((await repo.getHero(p, villager.id))?.status).toBe("ALIVE");

    // A lone villager does not survive the wolves (settle.test.ts); a dead
    // hero may retire, and its mark is gone with the settlement.
    await submitAdventure(repo, new MemoryTimelines(), p, version, started.adventureId, []);
    expect((await repo.getHero(p, villager.id))?.adventureId).toBeNull();
    expect((await retireHero(repo, p, villager.id)).status).toBe("RETIRED");
  });

  it("holds the rule in the transaction, against a hero read before the start", async () => {
    const p = player();
    const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
    const stale = must(await repo.getHero(p, hero.id), "the hero");
    await startAdventure(repo, p, version, randomUUID(), at, wolves, [hero.id]);
    await expect(repo.retire(p, stale)).rejects.toThrow();
    expect((await repo.getHero(p, hero.id))?.status).toBe("ALIVE");
  });

  it("lets a start and a retire of the same hero race to one consistent end", async () => {
    for (let round = 0; round < 5; round++) {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      const [start, retire] = await Promise.allSettled([
        startAdventure(repo, p, version, randomUUID(), at, wolves, [hero.id]),
        retireHero(repo, p, hero.id),
      ]);
      const after = must(await repo.getHero(p, hero.id), "the hero");
      const open = await repo.openAdventure(p);
      if (start.status === "fulfilled") {
        // The start won: the hero is on it and still alive.
        expect(after).toMatchObject({ status: "ALIVE", adventureId: start.value.adventureId });
        expect(retire.status).toBe("rejected");
      } else {
        // The start lost: no adventure, and the hero retired or is untouched.
        expect(open).toBeUndefined();
        expect(after.adventureId).toBeNull();
        expect(after.status).toBe(retire.status === "fulfilled" ? "RETIRED" : "ALIVE");
      }
      expect(await repo.camp(p, at)).toMatchObject({ livingHeroes: after.status === "ALIVE" ? 1 : 0 });
    }
  });

  type Place = (k: number, winner: () => Promise<unknown>, method: keyof Repository) => Race;
  const before: Place = (k, winner) => winnerBefore(repo, k, winner);
  const afterConflict: Place = (k, winner, method) => cancelled(repo, method, new TransactionConflict("conflict"), k, winner);

  /** A start of a hero whose retire is placed by `place`: the start is told the hero has retired, and opens nothing. */
  function startLosesToRetire(place: Place): Promise<number> {
    return everyInterleaving(async (k) => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      const late = place(k, () => retireHero(repo, p, hero.id), "startAdventure");
      const lost = await refusal(startAdventure(late.repo, p, version, randomUUID(), at, wolves, [hero.id]));
      if (!late.ran()) return false;
      expect(lost).toBeInstanceOf(HeroRetired);
      expect(await repo.openAdventure(p)).toBeUndefined();
      expect(await repo.getHero(p, hero.id)).toMatchObject({ status: "RETIRED", adventureId: null });
      expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 0, livingHeroes: 0 });
      return true;
    });
  }

  /** A retire of a hero whose start is placed by `place`: the retire is told the hero is adventuring, and the hero is on that adventure, alive. */
  function retireLosesToStart(place: Place): Promise<number> {
    return everyInterleaving(async (k) => {
      const p = player();
      const hero = must((await putHeroes(p, ["ALIVE"]))[0], "the hero");
      let started: AdventureRecord | undefined;
      const late = place(k, async () => (started = await startAdventure(repo, p, version, randomUUID(), at, wolves, [hero.id])), "retire");
      const lost = await refusal(retireHero(late.repo, p, hero.id));
      if (!late.ran()) return false;
      expect(lost).toBeInstanceOf(HeroAdventuring);
      expect(await repo.getHero(p, hero.id)).toMatchObject({ status: "ALIVE", adventureId: started?.adventureId });
      expect((await repo.openAdventure(p))?.adventureId).toBe(started?.adventureId);
      expect(await repo.camp(p, at)).toMatchObject({ activeHeroes: 1, livingHeroes: 1 });
      return true;
    });
  }

  it("refuses a start with HeroRetired wherever the hero's retire commits before the start's write (Issue-261)", async () => {
    // Before each of openAdventure, getHero and startAdventure.
    expect(await startLosesToRetire(before)).toBe(3);
  });

  it("retries a start cancelled by the hero's retire, still committing, and refuses it with HeroRetired", async () => {
    // Before each of the next run's openAdventure, getHero and startAdventure.
    expect(await startLosesToRetire(afterConflict)).toBe(3);
  });

  it("refuses a retire with HeroAdventuring wherever the hero's start commits before the retire's write (Issue-261)", async () => {
    // Before each of getHero and retire.
    expect(await retireLosesToStart(before)).toBe(2);
  });

  it("retries a retire cancelled by the hero's start, still committing, and refuses it with HeroAdventuring", async () => {
    // Before each of the next run's getHero and retire.
    expect(await retireLosesToStart(afterConflict)).toBe(2);
  });
});
