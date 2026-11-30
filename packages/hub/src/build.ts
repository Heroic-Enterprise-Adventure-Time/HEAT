import { buildRefusal, FACILITIES, type FacilityKind, nextLevel } from "@heat/engine";

import { retryingConflicts } from "./conflict.js";
import {
  BuildRefused,
  type Camp,
  campLevels,
  InsufficientBalance,
  LocationLocked,
  type Repository,
  TransactionConflict,
} from "./db/repository.js";
import { campLocation, refuseNoCamp } from "./locations.js";
import { badInput, Conflict, InsufficientResources, MaxLevel, Requires } from "./refusals.js";

/**
 * Building and upgrading a facility (Issue-93, decision 0032): the client
 * names the camp, the facility and the level it is building, so a repeat
 * finds the level built and is answered with the camp, charging nothing. The
 * level's cost and the facilities it needs are the engine's (`nextLevel`),
 * and why it cannot be built is one rule the panel shows too
 * (`buildRefusal`). Building is instant: nothing in the game gates on real
 * time (decision 0031).
 *
 * As with recruiting, the rules are checked here against the camp as read,
 * to give the player a reason, and again in the transaction's conditions,
 * which are what hold under concurrent requests. A request that loses a race
 * reads the camp again: if the level is built, it answers with the camp;
 * otherwise it is refused with the rule that now fails.
 *
 * The refusals, answered as data (`refusals.ts`): MaxLevel, Requires (each
 * facility and the level it needs), InsufficientResources (each material's
 * amount and the camp's balance), and Conflict, when the camp changed and no
 * rule explains the failure. No such camp, which a location the player has
 * not unlocked is (locations.ts, decision 0059), no such facility, or a level
 * that is not the next, is BAD_USER_INPUT.
 */

/** Refuses the build with the first rule the camp fails, in the order the panel shows them. */
function refuseIfBarred(camp: Camp, kind: FacilityKind): void {
  const refusal = buildRefusal({ levels: campLevels(camp), holdings: camp.holdings }, kind);
  if (!refusal) return;
  switch (refusal.code) {
    case "MAX_LEVEL":
      throw new MaxLevel(refusal.message);
    case "REQUIRES":
      throw new Requires(refusal.message, refusal.missing);
    case "INSUFFICIENT_RESOURCES":
      throw new InsufficientResources(refusal.message, refusal.short);
  }
}

export function buildFacility(repo: Repository, playerId: string, locationId: string, kind: string, level: number): Promise<Camp> {
  return retryingConflicts("build", "the camp changed while building; nothing was built", () => buildOnce(repo, playerId, locationId, kind, level));
}

async function buildOnce(repo: Repository, playerId: string, locationId: string, kind: string, level: number): Promise<Camp> {
  const at = await campLocation(repo, playerId, locationId);
  const camp = await repo.camp(playerId, at.id);
  const own = [...at.ownFacilities, ...at.buildableFacilities];
  if (!own.includes(kind as FacilityKind)) badInput(`${at.name} has no ${kind} of yours to build`);
  const facility = kind as FacilityKind;

  const from = campLevels(camp)[facility] ?? 0;
  // A repeat, or a stale page: the level is built already.
  if (from >= level) return camp;
  if (level !== from + 1) badInput(`the ${FACILITIES[facility].name.toLowerCase()} is at level ${from}; level ${level} is not the next`);
  refuseIfBarred(camp, facility);
  const next = nextLevel(facility, from);
  // refuseIfBarred refuses MaxLevel when there is no next level.
  if (!next) throw new Error(`no level ${from + 1} of ${facility} to build`);

  try {
    await repo.build(playerId, camp, { kind: facility, from, cost: next.cost, requires: next.requires });
  } catch (e) {
    // The transaction's own check of the unlock, which the read above passed: an unlock is never taken away, so nothing explains it but the read.
    if (e instanceof LocationLocked) refuseNoCamp(at.id);
    if (!(e instanceof BuildRefused || e instanceof InsufficientBalance)) throw e;
    const now = await repo.camp(playerId, at.id);
    if ((campLevels(now)[facility] ?? 0) >= level) return now;
    refuseIfBarred(now, facility);
    // A fold of an old holding stops at the warehouse's cap as read, so a warehouse built since is a camp to read again (decision 0068).
    if (now.warehouseLevel !== camp.warehouseLevel) throw new TransactionConflict("the warehouse was built while building");
    throw new Conflict("the camp changed while building; nothing was built");
  }
  return repo.camp(playerId, at.id);
}
