/**
 * Crafting: the recipes, which are content, and the rules of a craft, which
 * the hub checks and the page shows (decision 0070; game.md, "Crafting").
 *
 * A recipe is offered by a facility at a level, takes resources and makes
 * one, and needs a crafting trait at a level, which the hero who crafts
 * carries by its unit type. What is made is a resource like any other. One
 * craft makes a batch: as many as the player asks for, up to what the
 * facility's level crafts at once (`FacilityLevel.batch`), what the camp can
 * pay for and what its warehouse has room for. A craft that does not fit is
 * refused, never cut short.
 *
 * A recipe names the mini game of its kind of craft and, for each level of
 * its trait, the chance each tier of a play buys (Issue-491). The tier buys
 * odds and the hub rolls: once for each unit crafted. What a roll won gives
 * is the recipe's: one more of what it makes, or, for a recipe that names an
 * upgraded output, that unit made as the upgraded resource in place of the
 * standard one (Issue-492). What a batch is sure to make is the standard
 * result (`craftMakes`), which is what must fit in the warehouse; what the
 * rolls add stops at its cap, and a unit whose upgraded resource has no room
 * is made standard, which has: the batch's standard result was known to fit.
 */

import { type CraftingTrait, traitLevel } from "./battle/unit.js";
import {
  type BuildingCamp,
  type Cost,
  FACILITIES,
  type FacilityKind,
  type FacilityLevel,
  type Location,
  type Requirement,
  UNIT_PROFILES,
  type UnitType,
  type UnlockId,
  warehouseCapacity,
} from "./content.js";
import { amountWords, type Material, materialName, type Reward } from "./index.js";
import type { CraftTier, MiniGame } from "./mini-game/index.js";
import { must } from "./must.js";

/** The recipes. The list declares the union (typescript.md, rule 18). */
export const RECIPE_IDS = ["smelt-copper", "forge-copper-sword"] as const;
export type RecipeId = (typeof RECIPE_IDS)[number];

/** The chance of a roll won, in 100, that each tier of a play buys. */
export type TierChances = Readonly<Record<CraftTier, number>>;

export interface Recipe {
  readonly id: RecipeId;
  readonly name: string;
  /** The facility that offers it. */
  readonly facility: FacilityKind;
  /** The level of its facility a camp must have to craft it at all. */
  readonly facilityLevel: number;
  /** What one of it takes, each resource named once and never the one it makes: a transaction touches an item once. */
  readonly takes: Cost;
  /** What one of it makes. */
  readonly makes: Reward;
  /**
   * What a unit is made as when its roll is won, in place of what the recipe
   * makes and in the same amount: the upgraded output, the same thing made
   * better. Never what the recipe makes or takes. A recipe with none makes
   * one more of its output for a roll won.
   */
  readonly upgraded?: Material;
  /** The crafting trait the hero who crafts it carries, */
  readonly trait: CraftingTrait;
  /** at this level or above. */
  readonly traitLevel: number;
  /** The mini game of its kind of craft, played once for a batch. */
  readonly game: MiniGame;
  /**
   * What a play buys: a row for each level of the trait, index 0 for level 1,
   * as a drop has (`Drop.levels`), each giving every tier its chance in 100
   * that a unit crafted wins its roll. There is no formula between the
   * levels or the tiers; a row below the recipe's own level is never read.
   */
  readonly bonus: readonly TierChances[];
  /**
   * The unlock a player must hold to craft it, a discovery; a recipe with
   * none is known to everyone. No recipe names one yet, and nothing earns a
   * discovery but a job's arrival (decision 0070, "Recipes and what is
   * made").
   */
  readonly unlock?: UnlockId;
}

/**
 * Every recipe. "Smelt copper" is the first (Issue-490): 5 copper ore for 1
 * copper ingot at the forge, by a hero who smelts at level 1, a working
 * assumption. Its chances are decision 0070's first numbers, working
 * assumptions too: a miner, at smelting 1, wins nothing without a play; the
 * second row is the blacksmith's, who smelts at level 2.
 *
 * "Forge a copper sword" is the first that makes an item, and the first with
 * an upgraded output (Issue-492): 5 copper ingots and 10 pine logs for 1
 * copper sword at the blacksmith's, by a hero who smiths at level 1, and a
 * roll won makes the sword a fine one. Working assumptions, its chances too,
 * which are lower than smelting's because a fine sword is a better sword
 * and not one more. Only the blacksmith smiths, at level 2; the first row is
 * for a unit type that smiths at level 1, which the content does not have
 * yet.
 */
export const RECIPES: Readonly<Record<RecipeId, Recipe>> = {
  "smelt-copper": {
    id: "smelt-copper",
    name: "Smelt copper",
    facility: "forge",
    facilityLevel: 1,
    takes: [{ material: "copper-ore", amount: 5 }],
    makes: { material: "copper-ingots", amount: 1 },
    trait: "smelting",
    traitLevel: 1,
    game: "smelting",
    bonus: [
      { standard: 0, good: 10, perfect: 20 },
      { standard: 10, good: 20, perfect: 35 },
    ],
  },
  "forge-copper-sword": {
    id: "forge-copper-sword",
    name: "Forge a copper sword",
    facility: "smithy",
    facilityLevel: 1,
    takes: [
      { material: "copper-ingots", amount: 5 },
      { material: "pine-logs", amount: 10 },
    ],
    makes: { material: "copper-swords", amount: 1 },
    upgraded: "fine-copper-swords",
    trait: "smithing",
    traitLevel: 1,
    game: "smithing",
    bonus: [
      { standard: 0, good: 5, perfect: 10 },
      { standard: 5, good: 15, perfect: 25 },
    ],
  },
};

/** The recipe with this id, or undefined for an id this version's content does not know. */
export function recipeOf(id: string): Recipe | undefined {
  return Object.hasOwn(RECIPES, id) ? RECIPES[id as RecipeId] : undefined;
}

/** The recipes a facility offers, in the content's order, whatever its level. */
export function recipesOfferedBy(kind: FacilityKind): Recipe[] {
  return Object.values(RECIPES).filter((recipe) => recipe.facility === kind);
}

/** Whether a camp at the location could craft the recipe: its facility is one a camp there has or may build. */
export function offersRecipe(at: Location, recipe: Recipe): boolean {
  return [...at.ownFacilities, ...at.buildableFacilities].includes(recipe.facility);
}

/** Whether a player holding these unlocks knows the recipe: one that names no unlock is known to everyone. */
export function knowsRecipe(held: ReadonlySet<string>, recipe: Recipe): boolean {
  return recipe.unlock === undefined || held.has(recipe.unlock);
}

/** The most of one recipe a facility at this level crafts at once: nothing below level 1, or where its level offers no recipe; the highest level's above it. */
export function batchOf(kind: FacilityKind, level: number): number {
  const levels = FACILITIES[kind].levels;
  if (level < 1) return 0;
  return levels[Math.min(level, levels.length) - 1]?.batch ?? 0;
}

/**
 * The least level of its facility at which a camp crafts this many of the
 * recipe at once: the recipe's own level or above, with a batch that covers
 * the count. Undefined where no level does, as `hubLevelCarrying` is for a
 * cargo no cart carries. The levels are the facility's own; a test passes
 * others, to ask of a facility with more levels than the content has yet.
 */
export function craftLevel(recipe: Recipe, count: number, levels: readonly Pick<FacilityLevel, "batch">[] = FACILITIES[recipe.facility].levels): number | undefined {
  const i = levels.findIndex((level, at) => at + 1 >= recipe.facilityLevel && (level.batch ?? 0) >= count);
  return i === -1 ? undefined : i + 1;
}

/** The unit type's level in the recipe's trait where it can craft the recipe, and 0 where it cannot: it carries no such trait, or below the recipe's level. */
export function craftingLevel(unitType: UnitType, recipe: Recipe): number {
  const profile = UNIT_PROFILES[unitType];
  const level = profile ? traitLevel(profile.stats, recipe.trait) : 0;
  return level >= recipe.traitLevel ? level : 0;
}

/**
 * The chance, in 100, that one unit of a batch wins its roll, for a
 * hero at this level of the recipe's trait after a play of this tier: the
 * level's own row, the last row for a level above it, and nothing below
 * level 1, as `dropRow` reads a drop.
 */
export function bonusChance(recipe: Recipe, level: number, tier: CraftTier): number {
  return level < 1 ? 0 : (recipe.bonus[Math.min(level, recipe.bonus.length) - 1]?.[tier] ?? 0);
}

/** What a batch of the recipe takes: each input, count times. */
export function craftTakes(recipe: Recipe, count: number): Cost {
  return recipe.takes.map(({ material, amount }) => ({ material, amount: amount * count }));
}

/** What a batch of the recipe makes at the standard result: its output, count times. */
export function craftMakes(recipe: Recipe, count: number): Reward {
  return { material: recipe.makes.material, amount: recipe.makes.amount * count };
}

/** Why a batch cannot be crafted, in the order the panel shows them; each says exactly what is lacking. */
export type CraftRefusal =
  | { code: "REQUIRES"; message: string; missing: readonly Requirement[] }
  | { code: "INSUFFICIENT_RESOURCES"; message: string; short: readonly { material: Material; amount: number; balance: number }[] }
  | { code: "WAREHOUSE_FULL"; message: string; material: Material; amount: number; room: number };

const balanceOf = (camp: BuildingCamp, material: Material): number => camp.holdings.find((h) => h.material === material)?.balance ?? 0;

/** What the camp's warehouse can still take of a resource. */
function roomFor(camp: BuildingCamp, material: Material): number {
  return Math.max(0, warehouseCapacity(camp.levels.warehouse ?? 1) - balanceOf(camp, material));
}

/**
 * Why the camp cannot craft this many of the recipe now, or null when it
 * can: the facility's level, then the cost, then the warehouse's room. One
 * rule, which the hub checks and the panel shows, as `buildRefusal` is for a
 * build. The count is one some level of the facility crafts (`craftLevel`);
 * the hero is not the camp's to answer for, and is checked beside this. The
 * levels are passed on to `craftLevel`.
 */
export function craftRefusal(camp: BuildingCamp, recipe: Recipe, count: number, levels?: readonly Pick<FacilityLevel, "batch">[]): CraftRefusal | null {
  const level = must(craftLevel(recipe, count, levels), `a level of the ${recipe.facility} that crafts ${count} of ${recipe.id}`);
  const facility = FACILITIES[recipe.facility].name.toLowerCase();
  if ((camp.levels[recipe.facility] ?? 0) < level) {
    const what = level > recipe.facilityLevel ? `A batch of ${count}` : recipe.name;
    return { code: "REQUIRES", message: `${what} needs a level ${level} ${facility} first.`, missing: [{ kind: recipe.facility, level }] };
  }
  const short = craftTakes(recipe, count)
    .map(({ material, amount }) => ({ material, amount, balance: balanceOf(camp, material) }))
    .filter((s) => s.balance < s.amount);
  if (short.length > 0) {
    const words = short.map((s) => `${amountWords(s.material, s.amount)}, and the camp has ${s.balance}`).join("; ");
    return { code: "INSUFFICIENT_RESOURCES", message: `${count === 1 ? recipe.name : `${count} of ${recipe.name}`} takes ${words}.`, short };
  }
  const { material, amount } = craftMakes(recipe, count);
  const room = roomFor(camp, material);
  if (amount > room) {
    return { code: "WAREHOUSE_FULL", message: `The warehouse is short of room for ${materialName(material)}: this makes ${amount}, and it has room for ${room}.`, material, amount, room };
  }
  return null;
}

/**
 * The most of the recipe the camp can craft at once now: what its facility's
 * level crafts, what its stock pays for and what its warehouse has room for,
 * whichever is least; 0 where the facility is below the recipe's level. What
 * the panel's count stops at.
 */
export function craftable(camp: BuildingCamp, recipe: Recipe): number {
  const level = camp.levels[recipe.facility] ?? 0;
  if (level < recipe.facilityLevel) return 0;
  const paid = recipe.takes.map(({ material, amount }) => Math.floor(balanceOf(camp, material) / amount));
  return Math.min(batchOf(recipe.facility, level), ...paid, Math.floor(roomFor(camp, recipe.makes.material) / recipe.makes.amount));
}
