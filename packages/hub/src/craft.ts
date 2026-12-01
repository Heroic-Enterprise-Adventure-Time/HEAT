import { craftingLevel, craftLevel, craftMakes, craftRefusal, craftTakes, FACILITIES, knowsRecipe, offersRecipe, type Recipe, recipeOf } from "@heat/engine";

import { retryingConflicts } from "./conflict.js";
import {
  AlreadyApplied,
  type Camp,
  CampChanged,
  campLevels,
  type CraftRecord,
  FacilityMissing,
  HeroChanged,
  InsufficientBalance,
  LocationLocked,
  RecipeLocked,
  type Repository,
} from "./db/repository.js";
import { campLocation, refuseNoCamp } from "./locations.js";
import { badInput, Conflict, InsufficientResources, type Refusal, Requires, WarehouseFull } from "./refusals.js";
import { heroRefusal } from "./start.js";
import { cappedCredits, SETTLE_ATTEMPTS } from "./submit.js";

/**
 * Crafting (decision 0070, Issue-490): the client names the camp's location,
 * a recipe its facility offers, one of the player's heroes there and how many
 * to make, with a request id. One craft makes the whole batch at once, at the
 * standard result: the inputs leave the camp's warehouse and what is made
 * goes into it. Nothing marks the hero, nothing in the game gates on real
 * time (decision 0031), and no XP is given. The mini game, and what its tier
 * buys, are Issue-491's.
 *
 * The request id names the craft (docs/standards/graphql.md, rule 7): its
 * record is written once, in the craft's own transaction, so a repeat makes
 * nothing and is answered with the craft already made, and the id reused for
 * another location, recipe, hero or count is refused as malformed.
 *
 * The rules are the engine's (`craftRefusal`, `craftLevel`, `craftingLevel`),
 * checked twice, on purpose: here, against the camp and the hero as read, to
 * give the player a reason; and in the transaction's conditions, which are
 * what hold under concurrent requests. A craft that loses a race reads the
 * camp and the hero again, and is refused with the rule that now fails or
 * crafts against what it then reads, as settlement credits. Before any
 * refusal the craft's record is read again, after the camp: a repeat of the
 * same request that won is what the camp shows, and its craft is the answer
 * (rule 9).
 *
 * The refusals, answered as data (`refusals.ts`): Requires, while the
 * recipe's facility is not built to the level that crafts the count; HeroDead,
 * HeroRetired, HeroNotHere and HeroAdventuring, for the hero;
 * InsufficientResources, each input's amount and the camp's balance;
 * WarehouseFull, when what the batch makes does not fit under the warehouse's
 * cap, with the room there is, since a craft is never cut short; and
 * Conflict, when the camp kept changing. A location the player has no camp at
 * (locations.ts), a recipe no facility of the location offers or the player
 * does not know, a count no level of the facility crafts at once, a hero that
 * is not the player's, or one whose unit type does not carry the recipe's
 * trait at its level, is BAD_USER_INPUT: the panel offers none of them.
 *
 * The recipes are the engine's; a test passes its own lookup, as it passes a
 * time, to craft a recipe the game does not have: no caller outside a test
 * passes one, and nothing of a request reaches it.
 */

/** A craft made, and the camp it was made at as it is now. */
export interface Crafted {
  craft: CraftRecord;
  camp: Camp;
}

/** What a request asks for, which its record holds: a repeat asks for the same. */
interface Asked {
  locationId: string;
  recipeId: string;
  heroId: string;
  count: number;
}

/**
 * The craft this request made, if any, with the camp as it is. A request id
 * reused for another location, recipe, hero or count is the client's defect,
 * not a repeat: BAD_USER_INPUT, never the first request's craft (graphql.md,
 * rule 7).
 */
async function madeBy(repo: Repository, playerId: string, requestId: string, asked: Asked): Promise<Crafted | undefined> {
  const craft = await repo.craftApplied(playerId, requestId);
  if (!craft) return undefined;
  const same = craft.location === asked.locationId && craft.recipe === asked.recipeId && craft.heroId === asked.heroId && craft.count === asked.count;
  if (!same) badInput(`request ${requestId} crafted something else`);
  return { craft, camp: await repo.camp(playerId, craft.location) };
}

/** The first rule the camp fails, or nothing if it fails none: the engine's rule (`craftRefusal`), as this API's refusal. */
function barred(camp: Camp, recipe: Recipe, count: number): Refusal | undefined {
  const refusal = craftRefusal({ levels: campLevels(camp), holdings: camp.holdings }, recipe, count);
  if (!refusal) return undefined;
  switch (refusal.code) {
    case "REQUIRES":
      return new Requires(refusal.message, refusal.missing);
    case "INSUFFICIENT_RESOURCES":
      return new InsufficientResources(refusal.message, refusal.short);
    case "WAREHOUSE_FULL":
      return new WarehouseFull(refusal.message, refusal.material, refusal.amount, refusal.room);
  }
}

export function craftRecipe(
  repo: Repository,
  playerId: string,
  requestId: string,
  locationId: string,
  recipeId: string,
  heroId: string,
  count: number,
  now = new Date(),
  recipes: (id: string) => Recipe | undefined = recipeOf,
): Promise<Crafted> {
  return retryingConflicts("craft", "the camp changed while crafting; nothing was crafted", () =>
    craftOnce(repo, playerId, requestId, { locationId, recipeId, heroId, count }, now, recipes),
  );
}

async function craftOnce(repo: Repository, playerId: string, requestId: string, asked: Asked, now: Date, recipes: (id: string) => Recipe | undefined): Promise<Crafted> {
  const { recipeId, heroId, count } = asked;
  const already = await madeBy(repo, playerId, requestId, asked);
  if (already) return already;

  const at = await campLocation(repo, playerId, asked.locationId);
  const recipe = recipes(recipeId);
  // A recipe the player does not know is not said to exist, as a locked location is not said to be one.
  const unknown = (): never => badInput(`${at.name} has no recipe ${recipeId} of yours`);
  if (!recipe || !offersRecipe(at, recipe)) return unknown();
  if (recipe.unlock !== undefined && !knowsRecipe(new Set((await repo.unlocks(playerId)).map((held) => held.unlock)), recipe)) return unknown();
  const facility = FACILITIES[recipe.facility].name.toLowerCase();
  const level = craftLevel(recipe, count);
  if (level === undefined) badInput(`no ${facility} makes ${count} of ${recipe.name} at once`);

  for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt++) {
    const hero = await repo.getHero(playerId, heroId);
    // Another player's hero is not said to exist.
    if (!hero) badInput("not one of your heroes");
    if (craftingLevel(hero.unitType, recipe) === 0) badInput(`${hero.name} does not know ${recipe.trait} well enough for ${recipe.name}`);

    const camp = await repo.camp(playerId, at.id);
    // The facility first, without which there is no craft to speak of, then the hero, then what the camp has and has room for.
    const campFails = barred(camp, recipe, count);
    const refusal = campFails instanceof Requires ? campFails : heroRefusal(hero, at.id) ?? campFails;
    if (refusal) {
      // A repeat of this request may have crafted after the read above, and the
      // camp then shows its craft: the record, read after the camp, is the
      // answer whatever the camp says (graphql.md, rule 9).
      const made = await madeBy(repo, playerId, requestId, asked);
      if (made) return made;
      throw refusal;
    }

    const [makes] = cappedCredits([craftMakes(recipe, count)], camp);
    if (!makes) throw new Error(`${recipe.id} makes nothing`);
    try {
      const craft = await repo.craft(
        playerId,
        camp,
        { requestId, recipe: recipe.id, count, hero, needs: { kind: recipe.facility, level }, takes: craftTakes(recipe, count), makes, unlock: recipe.unlock },
        now,
      );
      return { craft, camp: await repo.camp(playerId, at.id) };
    } catch (e) {
      // The transaction's own check of an unlock, which the reads above passed: an unlock is never taken away, so nothing explains it but the read.
      if (e instanceof LocationLocked) refuseNoCamp(at.id);
      if (e instanceof RecipeLocked) return unknown();
      if (e instanceof AlreadyApplied) {
        const made = await madeBy(repo, playerId, requestId, asked);
        if (made) return made;
        throw new Error(`craft ${requestId} is applied and has no record`, { cause: e });
      }
      // The hero, the facility, a balance or the warehouse is not as read: read again at once, as settlement does,
      // and the next pass refuses with the rule that now fails, or crafts against what it reads.
      if (!(e instanceof CampChanged || e instanceof HeroChanged || e instanceof FacilityMissing || e instanceof InsufficientBalance)) throw e;
    }
  }
  throw new Conflict("the camp kept changing while crafting; nothing was crafted");
}
