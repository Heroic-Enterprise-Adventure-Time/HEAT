import { clamp } from 'es-toolkit';

import { materialName } from '@heat/engine';

import type { Crafter, MadeView, RecipeOffer } from '../../game';
import { type Steps, stepsOf } from '../../primitives/steps';

/**
 * A craft in the player's words (game.md, "Crafting"; decision 0070): the
 * count a recipe's stepper shows and where its steps land, what a batch of
 * that count takes and makes, and what the recipe says of its heroes and of
 * a craft done. The rules are the engine's, read through the recipe's offer
 * (`recipeOffers` in `game.ts`); the hub checks them again.
 */

/**
 * The count a recipe shows: what the player set, held between 1 and the most
 * the camp can craft at once now, so that stock spent elsewhere brings the
 * count down with it. Where the camp can craft none it is 1, so the recipe
 * still shows what one takes.
 */
export function countOf(asked: number, most: number): number {
  return clamp(asked, 1, Math.max(1, most));
}

/** The count's stepper, from 1 to the most the camp can craft at once now. */
export function countSteps(count: number, most: number): Steps {
  return stepsOf(count, 1, Math.max(1, most));
}

/** What a batch takes: each of the recipe's resources, count times, beside the camp's balance of it. */
export function batchTakes(offer: RecipeOffer, count: number): RecipeOffer['takes'] {
  return offer.takes.map((take) => ({ ...take, amount: take.amount * count }));
}

/** What a batch makes: the recipe's resource, count times, beside the room the warehouse has left for it. */
export function batchMakes(offer: RecipeOffer, count: number): RecipeOffer['makes'] {
  return { ...offer.makes, amount: offer.makes.amount * count };
}

/** What the count stops at, under its stepper: "The camp can craft 5 at once now."; nothing where it can craft none, which the reason says. */
export function mostWords(most: number): string | null {
  return most > 0 ? `The camp can craft ${most} at once now.` : null;
}

/** A hero's level in the recipe's trait, beside their tile: "smelting 1". */
export function crafterWords(offer: RecipeOffer, crafter: Crafter): string {
  return `${offer.trait} ${crafter.level}`;
}

/** What a craft made: "Made 3 copper ingots." */
export function madeWords(made: MadeView): string {
  return `Made ${made.amount} ${materialName(made.material)}.`;
}
