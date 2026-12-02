import { randomInt } from "node:crypto";

import { once } from "es-toolkit";

import {
  bonusChance,
  craftingLevel,
  craftLevel,
  craftMakes,
  craftRefusal,
  craftTakes,
  FACILITIES,
  knowsRecipe,
  offersRecipe,
  playedTier,
  type Recipe,
  recipeOf,
  type Reward,
  validInputLog,
} from "@heat/engine";

import { retryingConflicts } from "./conflict.js";
import {
  AlreadyApplied,
  type Camp,
  CampChanged,
  campLevels,
  type CappedCredit,
  type Crafting,
  type CraftRecord,
  FacilityMissing,
  HeroChanged,
  InsufficientBalance,
  LocationLocked,
  RecipeLocked,
  type Repository,
} from "./db/repository.js";
import { campLocation, refuseNoCamp } from "./locations.js";
import type { Random } from "./random.js";
import { badInput, Conflict, EngineUpdated, InsufficientResources, type Refusal, Requires, WarehouseFull } from "./refusals.js";
import { heroRefusal } from "./start.js";
import { cappedCredits, SETTLE_ATTEMPTS } from "./submit.js";

/**
 * Crafting (decision 0070, Issue-490): the client names the camp's location,
 * a recipe its facility offers, one of the player's heroes there and how many
 * to make, with a request id and the input log of the recipe's mini game.
 * One craft makes the whole batch at once: the inputs leave the camp's
 * warehouse and what is made goes into it. Nothing marks the hero, nothing in
 * the game gates on real time (decision 0031), and no XP is given.
 *
 * The play (Issue-491). The browser sends what the player did, never how well
 * it went: the hub plays the log again with the engine's core, the seed being
 * the request's id as the hub reads it, in lower case, and that gives the
 * tier. An empty log is the standard tier, with no play. The tier buys odds
 * and the hub rolls (graphql.md, rule 10): one draw in a hundred for each unit
 * of the batch, against the chance the recipe gives the tier at the level the
 * hero's unit type holds of its trait, and each draw won adds one more of
 * what the recipe makes. The draws are made once for a request, however many
 * times it reads the camp again. The standard result is sure and is what a
 * craft that does not fit is refused for; what the rolls add stops at the
 * warehouse's cap, and the record says the tier, what the rolls added and
 * what the cap turned away.
 *
 * The upgraded output (Issue-492). For a recipe that names one, a draw won
 * adds nothing: it makes that unit as the upgraded resource in place of the
 * standard one, so the batch is as many units either way, credited as two
 * resources, each under the warehouse's cap for it. A unit whose upgraded
 * resource the warehouse has no room for is made standard, which is known to
 * fit, the whole batch having been checked as standard; the record says how
 * many were, and nothing is lost (`rolled`).
 *
 * A log is a play only under the engine that ran it, and the hub holds one
 * engine, its own: a log that is not empty from a page that does not say
 * this deploy's version is refused with EngineUpdated, before anything is
 * written, and the page loads the new version. An empty log needs no engine
 * and is taken from any page, which is how the stack test crafts.
 *
 * The request id names the craft (docs/standards/graphql.md, rule 7): its
 * record is written once, in the craft's own transaction, so a repeat makes
 * nothing, rolls nothing again and is answered with the craft already made,
 * and the id reused for another location, recipe, hero or count is refused
 * as malformed. A repeat's log is not compared with the first's: the record
 * keeps the tier and not the log, and a log that differed could change
 * nothing, the craft being made.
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
 * cap, with the room there is, since a craft is never cut short;
 * EngineUpdated, above; and Conflict, when the camp kept changing. A log that
 * is no play of the recipe's game, ticks out of order or past its end, a
 * location the player has no camp at
 * (locations.ts), a recipe no facility of the location offers or the player
 * does not know, a count no level of the facility crafts at once, a hero that
 * is not the player's, or one whose unit type does not carry the recipe's
 * trait at its level, is BAD_USER_INPUT: the panel offers none of them.
 *
 * The draw is `node:crypto`'s and the recipes are the engine's; a test
 * passes its own draw, and its own lookup, as it passes a time, to roll what
 * it means to and to craft a recipe the game does not have: no caller outside
 * a test passes either, and nothing of a request reaches them.
 */

/** A play of the recipe's mini game as a request brings it, and what says whether this deploy's engine is the one that ran it. */
export interface Play {
  /** The ticks at which the player pressed or let go; empty for a craft nobody played. */
  inputLog: readonly number[];
  /** This deploy's version (decision 0030). */
  version: string;
  /** The version the page said it runs, if it said one. */
  clientVersion: string | undefined;
}

/** A roll is a draw from 0 up to this, won when it is below the chance, which is in a hundred. */
const ROLL = 100;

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

/**
 * What the rolls won make of a batch at the camp as read, as the craft's
 * credits and what its record says of them. The batch's standard result
 * fits: the camp was not refused.
 *
 * A recipe with no upgraded output: one more of what it makes for each roll
 * won, up to the warehouse's cap, the rest lost. One with an upgraded output:
 * a unit made as that for each roll won while the warehouse has room for a
 * whole unit of it, and the units past that made standard, counted as `lost`
 * though they are in `makes`.
 */
export function rolled(recipe: Recipe, count: number, won: number, camp: Camp): Pick<Crafting, "bonus" | "lost" | "makes" | "upgraded"> {
  const standard = craftMakes(recipe, count);
  const credit = (reward: Reward): CappedCredit => {
    const [capped] = cappedCredits([reward], camp);
    if (!capped) throw new Error(`${recipe.id} makes nothing`);
    return capped;
  };
  if (recipe.upgraded === undefined) {
    const makes = credit({ material: standard.material, amount: standard.amount + won });
    return { makes, bonus: makes.credit - standard.amount, lost: makes.lost };
  }
  const each = recipe.makes.amount;
  const room = credit({ material: recipe.upgraded, amount: won * each });
  const units = Math.floor(room.credit / each);
  return {
    makes: credit({ material: standard.material, amount: (count - units) * each }),
    // Whole units of it, and nothing of it turned away: a unit with no room is in `makes`.
    upgraded: units > 0 ? { ...room, credit: units * each, lost: 0 } : undefined,
    bonus: units * each,
    lost: (won - units) * each,
  };
}

export function craftRecipe(
  repo: Repository,
  playerId: string,
  requestId: string,
  locationId: string,
  recipeId: string,
  heroId: string,
  count: number,
  play: Play,
  now = new Date(),
  random: Random = randomInt,
  recipes: (id: string) => Recipe | undefined = recipeOf,
): Promise<Crafted> {
  // One draw for each unit, made once for the request and only if it comes to rolling.
  const rolls = once(() => Array.from({ length: count }, () => random(ROLL)));
  return retryingConflicts("craft", "the camp changed while crafting; nothing was crafted", () =>
    craftOnce(repo, playerId, requestId, { locationId, recipeId, heroId, count }, play, now, rolls, recipes),
  );
}

async function craftOnce(
  repo: Repository,
  playerId: string,
  requestId: string,
  asked: Asked,
  play: Play,
  now: Date,
  rolls: () => readonly number[],
  recipes: (id: string) => Recipe | undefined,
): Promise<Crafted> {
  const { recipeId, heroId, count } = asked;
  const already = await madeBy(repo, playerId, requestId, asked);
  if (already) return already;
  // After the repeat, which is answered whatever page asks: its craft is made.
  if (play.inputLog.length > 0 && play.clientVersion !== play.version) throw new EngineUpdated("The game has been updated since this was played, so nothing was crafted.", play.version);

  const at = await campLocation(repo, playerId, asked.locationId);
  const recipe = recipes(recipeId);
  // A recipe the player does not know is not said to exist, as a locked location is not said to be one.
  const unknown = (): never => badInput(`${at.name} has no recipe ${recipeId} of yours`);
  if (!recipe || !offersRecipe(at, recipe)) return unknown();
  if (recipe.unlock !== undefined && !knowsRecipe(new Set((await repo.unlocks(playerId)).map((held) => held.unlock)), recipe)) return unknown();
  const facility = FACILITIES[recipe.facility].name.toLowerCase();
  const level = craftLevel(recipe, count);
  if (level === undefined) badInput(`no ${facility} makes ${count} of ${recipe.name} at once`);
  if (!validInputLog(recipe.game, play.inputLog)) badInput(`the log is no play of ${recipe.game}`);
  const tier = playedTier(recipe.game, requestId, play.inputLog);
  const standard = craftMakes(recipe, count);

  for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt++) {
    const hero = await repo.getHero(playerId, heroId);
    // Another player's hero is not said to exist.
    if (!hero) badInput("not one of your heroes");
    const trait = craftingLevel(hero.unitType, recipe);
    if (trait === 0) badInput(`${hero.name} does not know ${recipe.trait} well enough for ${recipe.name}`);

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

    // The standard result fits, or the camp refused above; what the rolls won goes in with it, or in its place, up to the cap.
    const chance = bonusChance(recipe, trait, tier);
    const won = rolls().filter((roll) => roll < chance).length;
    try {
      const craft = await repo.craft(
        playerId,
        camp,
        {
          requestId,
          recipe: recipe.id,
          count,
          hero,
          needs: { kind: recipe.facility, level },
          takes: craftTakes(recipe, count),
          standard: standard.amount,
          ...rolled(recipe, count, won, camp),
          tier,
          unlock: recipe.unlock,
        },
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
