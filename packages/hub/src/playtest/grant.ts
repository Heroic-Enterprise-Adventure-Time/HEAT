import { MATERIALS, type Reward, warehouseCapacity } from "@heat/engine";

import { retryingConflicts } from "../conflict.js";
import { AlreadyApplied, CampChanged, type GrantApplied, type Holding, LocationLocked, type Repository } from "../db/repository.js";
import { campLocation, refuseNoCamp } from "../locations.js";
import { badInput, Conflict } from "../refusals.js";
import { cappedCredits, SETTLE_ATTEMPTS } from "../submit.js";

/**
 * A sandbox stack's grant (decision 0067): resources put into the caller's
 * own camp, so that a check that starts from a developed camp does not have
 * to play up to it. Only the playtest function calls it, and only a sandbox
 * stack deploys that function, so dev and prod have neither the function nor
 * the route (terraform/modules/environment, `sandbox_only_functions`).
 *
 * It is a credit like settlement's: each resource up to the warehouse's cap,
 * the rest lost, each holding on the condition that its balance and the
 * warehouse are those read, read again when they moved, as settlement does,
 * and each with a ledger entry under the request's id, so the ledger still
 * accounts for every balance. With no resources named, it fills every
 * material to the cap. It writes nothing but its own record, holdings and
 * their ledger entries: a facility, a hero or an unlock is reached through
 * the game's own verbs, with what the grant gave.
 *
 * The request id names the grant, as a recruit's names the hero
 * (docs/standards/graphql.md, rule 7): its record is written once, so a
 * repeat credits nothing and is answered with the camp as it is, and the id
 * reused at another location or for other resources is refused as malformed.
 *
 * A location the caller has no camp at is refused as every verb that takes a
 * location refuses it, by the read and by the transaction's condition
 * (locations.ts).
 */

export interface Granted {
  location: string;
  warehouseLevel: number;
  /** What went into the holdings, by material; none on a repeat. */
  credited: Reward[];
  /** What the warehouse's cap turned away, by material; none on a repeat. */
  lost: Reward[];
  /** The camp's holdings after the grant, as read. */
  holdings: Holding[];
  /** Whether the request was applied before, so this one credited nothing. */
  repeated: boolean;
}

export function grantResources(repo: Repository, playerId: string, locationId: string, requestId: string, wanted?: readonly Reward[]): Promise<Granted> {
  return retryingConflicts("grant", "the camp changed while granting; nothing was granted", () => grantOnce(repo, playerId, locationId, requestId, wanted));
}

async function grantOnce(repo: Repository, playerId: string, locationId: string, requestId: string, wanted: readonly Reward[] | undefined): Promise<Granted> {
  const at = await campLocation(repo, playerId, locationId);
  for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt++) {
    const camp = await repo.camp(playerId, at.id);
    const balances = new Map(camp.holdings.map((h) => [h.material, h.balance]));
    const credits = cappedCredits(wanted ?? fill(camp.warehouseLevel, balances), camp.warehouseLevel, balances);
    try {
      await repo.grant(playerId, camp, requestId, wanted, credits);
    } catch (e) {
      // A balance or the warehouse moved since the read: read the camp again at once, as settlement does.
      if (e instanceof CampChanged) continue;
      if (e instanceof LocationLocked) refuseNoCamp(at.id);
      if (!(e instanceof AlreadyApplied)) throw e;
      const before = await repo.grantApplied(playerId, requestId);
      if (before && !sameGrant(before, at.id, wanted)) badInput(`the request id ${requestId} was used for another grant`);
      const after = await repo.camp(playerId, at.id);
      return { location: at.id, warehouseLevel: after.warehouseLevel, credited: [], lost: [], holdings: after.holdings, repeated: true };
    }
    const after = new Map(balances);
    for (const { material, credit } of credits) after.set(material, (balances.get(material) ?? 0) + credit);
    return {
      location: at.id,
      warehouseLevel: camp.warehouseLevel,
      credited: credits.filter((c) => c.credit > 0).map((c) => ({ material: c.material, amount: c.credit })),
      lost: credits.filter((c) => c.lost > 0).map((c) => ({ material: c.material, amount: c.lost })),
      holdings: [...after].map(([material, balance]) => ({ material, balance })),
      repeated: false,
    };
  }
  throw new Conflict("the camp kept changing while granting; nothing was granted");
}

/** Every material up to the warehouse's cap, from the balances read: nothing for one already at it. */
function fill(warehouseLevel: number, balances: ReadonlyMap<string, number>): Reward[] {
  const cap = warehouseCapacity(warehouseLevel);
  return MATERIALS.flatMap((material) => {
    const amount = cap - (balances.get(material) ?? 0);
    return amount > 0 ? [{ material, amount }] : [];
  });
}

/** Whether a request asks for what the grant applied under its id asked for: the same location, and the same resources in any order, or a fill again. */
function sameGrant(before: GrantApplied, location: string, wanted: readonly Reward[] | undefined): boolean {
  const asked = (rewards: readonly Reward[] | undefined) =>
    rewards === undefined ? "fill" : JSON.stringify([...rewards].sort((a, b) => a.material.localeCompare(b.material)).map((r) => [r.material, r.amount]));
  return before.location === location && asked(before.resources) === asked(wanted);
}
