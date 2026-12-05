import { randomUUID } from "node:crypto";

import { sumBy } from "es-toolkit";

import {
  type AdventureSnapshot,
  amountWords,
  FACILITIES,
  hallCapacity,
  hubLevelCarrying,
  itemCap,
  itemEffect,
  type Job,
  jobFacilityLevel,
  jobOf,
  type Location,
  materialName,
  must,
  type Requirement,
  type Reward,
  type SnapshotHero,
  UNIT_PROFILES,
} from "@heat/engine";

import { retryingConflicts } from "./conflict.js";
import {
  AdventureAlreadyOpen,
  type AdventureRecord,
  AlreadyApplied,
  campLevels,
  type CaravanStart,
  DestinationFull,
  FacilityMissing,
  type Hero,
  HeroChanged,
  InsufficientBalance,
  LocationLocked,
  type OriginRead,
  type Repository,
} from "./db/repository.js";
import { campLocation, refuseNoCamp } from "./locations.js";
import {
  AdventureOpen,
  badInput,
  Conflict,
  HallFull,
  HeroAdventuring,
  HeroDead,
  HeroNotHere,
  HeroRetired,
  InsufficientResources,
  Refusal,
  Requires,
} from "./refusals.js";

/**
 * Starting an adventure from a location's job board, or from a facility the
 * camp has built (overview, "The adventure loop"; decision 0030; Issue-133).
 * The client names the location, the job, the party and the request's id,
 * which becomes the adventure's id; the hub checks them, issues the seed and
 * the frozen snapshot of the party, stamped with the deploy's version, and
 * opens the player's one adventure. A repeat answers the adventure the
 * request started, as it is (graphql.md, rule 7). The seed is drawn by
 * `issueSeed`, the cryptographic source unless a test passes the seed it
 * means (graphql.md, rules 10 and 25): no caller outside a test passes one,
 * and nothing of a request reaches it.
 *
 * The rules are checked twice, as recruiting's are: here, against what was
 * read, to give the player a reason; and in the transaction's conditions,
 * which are what hold under concurrent requests. A start that loses a race
 * reads again and answers with the reason it finds.
 *
 * The refusals, answered as data (`refusals.ts`): AdventureOpen, Requires
 * (the facility that posts the job, not built to the level the job needs:
 * level 1, or level 2 for a second level's job, Issue-357), HeroDead, HeroRetired,
 * HeroNotHere and HeroAdventuring for a hero of the party, and Conflict. A
 * location the player has no camp at (locations.ts, decision 0059), a job the
 * location does not post, or a hero that is not the player's, is
 * BAD_USER_INPUT; the party is 1 to MAX_PARTY distinct lower-case ids by the
 * time it arrives (`StartAdventureInput`).
 *
 * A caravan, a job that delivers (decision 0059), also takes its cargo and
 * the heroes who stay at the destination. Its start debits the cargo from
 * the origin's holdings and holds a slot in the destination's hall for each
 * hero who stays, in the same transaction. Its refusals are
 * InsufficientResources, a cargo the origin cannot pay, and HallFull, a
 * destination hall with no slot for everyone who stays. A destination the
 * player has no camp at, or a cargo or a hero marked to stay on a job that
 * delivers nothing, is BAD_USER_INPUT: the page offers none of them. A cargo
 * whose hub is below the level that carries it is Requires, as a job's
 * facility is. Each resource is in the cargo once, the cargo within the
 * largest cart, and those who stay no more than the largest hall holds, by
 * the time it arrives (`StartAdventureInput`).
 *
 * A hero marked to stay who is not of the party is a rider (Issue-391,
 * amending decision 0059): it rides in the cart, fights nothing, and stays
 * at the destination if the caravan arrives. A rider is checked as a hero of
 * the party is, the player's, alive, at this camp, not retired and on no
 * adventure, with the same refusals, and is marked with the adventure in the
 * same transaction, so it holds its slot at home and cannot retire or set out
 * until the caravan settles. What bounds the riders is the destination
 * hall's free slots, which they share with the party's heroes who stay: not
 * the party's size, and not the cart's load. The record names each by the
 * name it had at the start.
 *
 * Any job's party may take items (decision 0070, Issue-493): resources the
 * content gives an effect, which the snapshot names and the battle adds.
 * Each is in the pick once with how many of it, and the pick is within the
 * job's cap at this camp (`itemCap`). The start debits them from the camp's
 * holdings in the same transaction, with a ledger entry of their own, and
 * they are used up however the run ends; only a discard returns them
 * (discard.ts). A resource that is no item, or more items than the cap, is
 * BAD_USER_INPUT: the page offers neither. An item the camp does not hold is
 * InsufficientResources. A resource may be an item of the party and in a
 * caravan's cargo at once: the camp has to hold both, and its holding is
 * debited once for the two.
 */

/**
 * What a caravan carries and who stays, as the request names them; empty for
 * any other job. Of those who stay, the ones not of the party are its riders.
 */
export interface CaravanRequest {
  cargo: readonly Reward[];
  staying: readonly string[];
}

const NO_CARAVAN: CaravanRequest = { cargo: [], staying: [] };

/** A second start answers with the adventure already open, which the client reads from `me`. */
function refuseOpen(adventureId: string): never {
  throw new AdventureOpen("an adventure is already open", adventureId);
}

/** The job, if the location posts it, on its board or at one of its facilities: every job names the location. */
export function jobAt(locationId: string, jobId: string): Job | undefined {
  const job = jobOf(jobId);
  return job?.location === locationId ? job : undefined;
}

/** Why a hero cannot set out from the location, or craft there, or nothing if it can. */
export function heroRefusal(hero: Hero, locationId: string): Refusal | undefined {
  if (hero.status === "DEAD") return new HeroDead(`${hero.name} is dead`, hero.id);
  if (hero.status === "RETIRED") return new HeroRetired(`${hero.name} has retired`, hero.id);
  if (hero.location !== locationId) return new HeroNotHere(`${hero.name} is not at this camp`, hero.id);
  if (hero.adventureId !== null) return new HeroAdventuring(`${hero.name} is on an adventure`, hero.id);
  return undefined;
}

/**
 * The hero as the snapshot gives it: its effective stats are its unit
 * type's, because levels add no stats yet and there are no picks
 * (game.md, "Heroes", keeps them for a later issue).
 */
function snapshotHero(hero: Hero): SnapshotHero {
  const profile = UNIT_PROFILES[hero.unitType];
  // Every unit type a location recruits has a profile; a unit type without
  // one is content not built yet, not a player's mistake.
  if (!profile) throw new Error(`unit type ${hero.unitType} has no combat profile`);
  return {
    heroId: hero.id,
    unitType: hero.unitType,
    name: hero.name,
    spriteSet: hero.spriteSet,
    level: hero.level,
    stats: profile.stats,
  };
}

/**
 * The adventure this request started, if any: its request id is the
 * adventure's id (graphql.md, rule 7), and it is answered as it is now,
 * open, settled or discarded. The id with another location, job or party,
 * or another player's adventure, is the client's defect: BAD_USER_INPUT,
 * never the first request's adventure.
 */
async function startedBy(
  repo: Repository,
  playerId: string,
  requestId: string,
  locationId: string,
  jobId: string,
  heroIds: readonly string[],
  caravan: CaravanRequest,
  items: readonly Reward[],
): Promise<AdventureRecord | undefined> {
  const adventure = await repo.getAdventure(requestId);
  if (!adventure) return undefined;
  const party = adventure.snapshot.heroes.map((h) => h.heroId);
  // The ids and the materials are distinct (StartAdventureInput), so the same ones in any order are the same.
  const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && b.every((id) => a.includes(id));
  const cargo = adventure.caravan?.cargo ?? [];
  const sameCargo = cargo.length === caravan.cargo.length && caravan.cargo.every((c) => cargo.some((d) => d.material === c.material && d.amount === c.amount));
  const sameCaravan = sameCargo && sameIds(adventure.caravan?.staying ?? [], caravan.staying);
  const took = adventure.snapshot.items ?? [];
  const sameItems = took.length === items.length && items.every((i) => took.some((t) => t.material === i.material && t.amount === i.amount));
  const same = sameItems && adventure.playerId === playerId && adventure.location === locationId && adventure.jobId === jobId && sameIds(party, heroIds) && sameCaravan;
  if (!same) badInput(`request ${requestId} started another adventure`);
  return adventure;
}

export function startAdventure(
  repo: Repository,
  playerId: string,
  version: string,
  requestId: string,
  locationId: string,
  jobId: string,
  heroIds: readonly string[],
  caravan: CaravanRequest = NO_CARAVAN,
  items: readonly Reward[] = [],
  now = new Date(),
  issueSeed: () => string = randomUUID,
): Promise<AdventureRecord> {
  return retryingConflicts("start", "the party changed while starting; no adventure was started", async () => {
    try {
      return await startOnce(repo, playerId, version, requestId, locationId, jobId, heroIds, now, issueSeed, caravan, items);
    } catch (e) {
      // A refusal is final only once the work is read as not done after it
      // (graphql.md, rule 9). A repeat of a start that committed, the
      // player's or the SDK's retry of a transaction whose answer timed out,
      // finds its own adventure open, or its party on it or back, and is
      // answered with that adventure.
      if (!(e instanceof Refusal)) throw e;
      const started = await startedBy(repo, playerId, requestId, locationId, jobId, heroIds, caravan, items);
      if (started) return started;
      throw e;
    }
  });
}

async function startOnce(
  repo: Repository,
  playerId: string,
  version: string,
  requestId: string,
  locationId: string,
  jobId: string,
  heroIds: readonly string[],
  now: Date,
  issueSeed: () => string,
  caravan: CaravanRequest,
  items: readonly Reward[],
): Promise<AdventureRecord> {
  const open = await repo.openAdventure(playerId);
  if (open) refuseOpen(open.adventureId);

  const at = await campLocation(repo, playerId, locationId);
  const job = jobAt(at.id, jobId);
  if (!job) badInput(`${at.name} has no job ${jobId}`);
  const { destination, hubLevel } = await caravanShape(repo, playerId, job, caravan);
  for (const { material } of items) if (!itemEffect(material)) badInput(`${materialName(material)} is no item a party takes`);
  // The cap goes by the camp's levels, and a level is never taken away, so a read that is behind can only say fewer: no condition holds it.
  const taking = sumBy(items, (i) => i.amount);
  if (taking > 0) {
    const cap = itemCap(job, campLevels(await repo.camp(playerId, at.id)));
    if (taking > cap) badInput(`${job.name} takes at most ${cap} ${cap === 1 ? "item" : "items"}`);
  }

  // A facility's job needs the facility built to the level that posts it
  // (game.md, "Locations and camps"; Issue-357), and a caravan's hub the level
  // whose cart carries its cargo (decision 0059).
  const needs: Requirement[] = job.facility ? [{ kind: job.facility, level: Math.max(jobFacilityLevel(job), hubLevel) }] : [];
  const checkFacilities = async (): Promise<void> => {
    if (needs.length === 0) return;
    const levels = campLevels(await repo.camp(playerId, at.id));
    const missing = needs.filter((r) => (levels[r.kind] ?? 0) < r.level);
    if (missing.length === 0) return;
    const words = missing.map((r) => `a level ${r.level} ${FACILITIES[r.kind].name.toLowerCase()}`).join(" and ");
    throw new Requires(`${job.name} needs ${words} first`, missing);
  };
  await checkFacilities();

  // A caravan's riders: those who stay and are not of the party (Issue-391). A job that delivers nothing has none (`caravanShape`).
  const riderIds = caravan.staying.filter((id) => !heroIds.includes(id));
  /** The heroes of these ids, each able to set out from here; a rider is checked as a hero of the party is. */
  const setOut = async (ids: readonly string[]): Promise<Hero[]> => {
    const read = await Promise.all(ids.map((id) => repo.getHero(playerId, id)));
    const able: Hero[] = [];
    for (const hero of read) {
      // Another player's hero is not said to exist.
      if (!hero) badInput("not one of your heroes");
      const refusal = heroRefusal(hero, at.id);
      if (!refusal) {
        able.push(hero);
        continue;
      }
      // A hero on an adventure means the player's one adventure is open: a
      // start that read none before another committed says which it is.
      if (refusal instanceof HeroAdventuring) {
        const winner = await repo.openAdventure(playerId);
        if (winner) refuseOpen(winner.adventureId);
      }
      throw refusal;
    }
    return able;
  };
  /** The party, then the riders, so that a refusal for a hero of the party is the one given when both would be refused. */
  const checkParty = async (): Promise<{ heroes: Hero[]; riders: Hero[] }> => ({ heroes: await setOut(heroIds), riders: await setOut(riderIds) });
  const { heroes, riders } = await checkParty();

  // A caravan's cargo and the party's items against the origin's holdings, and a caravan's heroes who stay against
  // the destination's hall. Another start that committed since the first read took the balance or the slot with its
  // own adventure, so before any of these refusals the open item is read again, as a hero on an adventure is answered above.
  const refuseCaravan = async (refusal: Refusal): Promise<never> => {
    const winner = await repo.openAdventure(playerId);
    if (winner) refuseOpen(winner.adventureId);
    throw refusal;
  };
  const checkCaravan = async (): Promise<CaravanStart | undefined> => {
    if (destination === undefined) return undefined;
    const origin = await repo.camp(playerId, at.id);
    const short = caravan.cargo
      .map(({ material, amount }) => ({ material, amount, balance: origin.holdings.find((h) => h.material === material)?.balance ?? 0 }))
      .filter((c) => c.balance < c.amount);
    if (short.length > 0) {
      const words = short.map((c) => `${amountWords(c.material, c.amount)}, and the camp has ${c.balance}`).join("; ");
      return refuseCaravan(new InsufficientResources(`the cargo needs ${words}`, short));
    }
    const there = await repo.camp(playerId, destination.id);
    const capacity = hallCapacity(there.hallLevel);
    if (there.activeHeroes + caravan.staying.length > capacity) return refuseCaravan(new HallFull(`the heroes hall at ${destination.name} has no room for everyone who stays`));
    const named = riders.map((rider) => ({ heroId: rider.id, name: rider.name }));
    return { caravan: { destination: destination.id, cargo: [...caravan.cargo], staying: [...caravan.staying], riders: named }, destination: there, capacity, origin };
  };
  const carrying = await checkCaravan();
  /** The items against what the camp holds beyond a cargo of the same resource, and the camp as read, for their debit. */
  const checkItems = async (): Promise<OriginRead | undefined> => {
    if (items.length === 0) return undefined;
    const origin = await repo.camp(playerId, at.id);
    const short = items
      .map(({ material, amount }) => {
        const loaded = caravan.cargo.find((c) => c.material === material)?.amount ?? 0;
        return { material, amount, balance: Math.max(0, (origin.holdings.find((h) => h.material === material)?.balance ?? 0) - loaded) };
      })
      .filter((i) => i.balance < i.amount);
    if (short.length > 0) {
      const words = short.map((i) => `${amountWords(i.material, i.amount)}, and the camp has ${i.balance}`).join("; ");
      return refuseCaravan(new InsufficientResources(`the party would take ${words}`, short));
    }
    return origin;
  };
  const itemsFrom = await checkItems();

  const snapshot: AdventureSnapshot = { version, jobId: job.id, heroes: heroes.map(snapshotHero), items: [...items] };
  try {
    return await repo.startAdventure(playerId, {
      adventureId: requestId,
      seed: issueSeed(),
      location: at.id,
      jobId: job.id,
      snapshot,
      version,
      startedAt: now.toISOString(),
    }, needs, carrying, itemsFrom);
  } catch (e) {
    // The transaction's own check of an unlock, which the reads above passed: an unlock is never taken away, so
    // nothing explains it but a read. The one that failed is the destination's where the origin needs none.
    if (e instanceof LocationLocked) refuseNoCamp(destination !== undefined && at.unlock === undefined ? destination.id : at.id);
    // AlreadyApplied: the record exists with no open item, a repeat after the adventure ended.
    const raced = [AdventureAlreadyOpen, AlreadyApplied, HeroChanged, FacilityMissing, InsufficientBalance, DestinationFull].some((t) => e instanceof t);
    if (!raced) throw e;
    // Another request got there first: answer with what it changed.
    const winner = await repo.openAdventure(playerId);
    if (winner) refuseOpen(winner.adventureId);
    await checkParty();
    await checkFacilities();
    await checkCaravan();
    await checkItems();
    throw new Conflict("the party changed while starting; no adventure was started");
  }
}

/**
 * A caravan's request against its job, before anything of a camp is read:
 * the destination, which must be a camp of the player's, and the least hub
 * level whose cart carries the cargo, which the start holds as the hub's
 * requirement (decision 0059). A job that delivers nothing takes no cargo
 * and leaves nobody, and asks nothing more of its hub than the job does. Who
 * stays is not checked against the party here: one who is not of it is a
 * rider, checked with the party (Issue-391).
 */
async function caravanShape(
  repo: Repository,
  playerId: string,
  job: Job,
  caravan: CaravanRequest,
): Promise<{ destination: Location | undefined; hubLevel: number }> {
  if (job.deliversTo === undefined) {
    if (caravan.cargo.length > 0 || caravan.staying.length > 0) badInput(`${job.name} carries no cargo and leaves nobody anywhere`);
    return { destination: undefined, hubLevel: 1 };
  }
  const destination = await campLocation(repo, playerId, job.deliversTo);
  // The schema refuses a cargo larger than the largest cart (graphql.md, rule 14), so a level always carries it.
  const hubLevel = must(hubLevelCarrying(sumBy(caravan.cargo, (c) => c.amount)), "the hub level whose cart carries the cargo");
  return { destination, hubLevel };
}
