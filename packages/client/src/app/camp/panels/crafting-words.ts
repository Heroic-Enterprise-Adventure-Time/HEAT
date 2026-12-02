import { clamp } from 'es-toolkit';

import { amountWords, CRAFT_TIERS, materialName } from '@heat/engine';

import type { Crafter, CraftView, RecipeOffer } from '../../game';
import { type Steps, stepsOf } from '../../primitives/steps';

/**
 * A craft in the player's words (game.md, "Crafting"; decision 0070): the
 * count a recipe's stepper shows and where its steps land, what a batch of
 * that count takes and makes, what the recipe says of its heroes, the craft
 * the mini game's page was opened for, and what that page says of the odds
 * and of a craft done (Issue-491), of a recipe whose roll wins one more and
 * of one whose roll makes the upgraded output in its place (Issue-492). The
 * rules are the engine's, read through the recipe's offer (`recipeOffers` in
 * `game.ts`); the hub checks them again.
 */

const listWords = (items: readonly string[]) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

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

/**
 * What a roll won makes of one crafted, beside the chip of the recipe's
 * upgraded output: "in place of 1 copper sword, with room for 200 more";
 * null for a recipe whose roll wins one more. Where the warehouse has no
 * room for it, the one crafted is made as the recipe names it.
 */
export function upgradedWords(offer: RecipeOffer): string | null {
  if (!offer.upgraded) return null;
  return `in place of ${amountWords(offer.makes.material, offer.makes.amount)}, with room for ${offer.upgraded.room} more`;
}

/** What the count stops at, under its stepper: "The camp can craft 5 at once now."; nothing where it can craft none, which the reason says. */
export function mostWords(most: number): string | null {
  return most > 0 ? `The camp can craft ${most} at once now.` : null;
}

/** A hero's level in the recipe's trait, beside their tile: "smelting 1". */
export function crafterWords(offer: RecipeOffer, crafter: Crafter): string {
  return `${offer.trait} ${crafter.level}`;
}

/**
 * What a craft made: "Made 3 copper ingots.", and "Made 1 copper ingot." for
 * one. Where the rolls made some of it the recipe's upgraded output, both:
 * "Made 2 copper swords and 1 fine copper sword.", and the upgraded output
 * alone where they made all of it that.
 */
export function madeWords({ made, upgraded }: Pick<CraftView, 'made' | 'upgraded'>): string {
  const all = upgraded ? [made, upgraded].filter((one) => one.amount > 0) : [made];
  return `Made ${listWords(all.map((one) => amountWords(one.material, one.amount)))}.`;
}

/** The craft a mini game's page was opened for: the recipe as the camp offers it now, the hero who crafts and how many. */
export interface CraftOrder {
  readonly offer: RecipeOffer;
  readonly crafter: Crafter;
  readonly count: number;
}

/**
 * The craft an address asks for, `recipes/<recipe>?hero=<id>&count=<n>`,
 * against the recipes the facility offers now: null where the camp cannot
 * make it, because the facility offers no such recipe, the camp cannot craft
 * even one, the hero is not one who can craft it here, or the count is not a
 * whole number from 1 to the most the camp can craft at once. An address
 * with no count asks for one.
 */
export function craftOrder(offers: readonly RecipeOffer[], recipeId: string | null, heroId: string | null, count: string | null): CraftOrder | null {
  const offer = offers.find((o) => o.id === recipeId);
  const crafter = offer?.crafters.find((c) => c.hero.id === heroId);
  if (!offer || !crafter || offer.reason !== null) return null;
  const asked = /^[1-9]\d*$/.test(count ?? '1') ? Number(count ?? '1') : 0;
  return asked >= 1 && asked <= offer.most ? { offer, crafter, count: asked } : null;
}

/** Who crafts how many, and with what: "Bram crafts 3, with smelting 1." */
export function orderWords(order: CraftOrder): string {
  return `${order.crafter.hero.name} crafts ${order.count}, with ${crafterWords(order.offer, order.crafter)}.`;
}

/**
 * What the mini game can win at the hero's level of the trait, tier by tier,
 * leaving out a tier that wins nothing: "Each one crafted wins one more on
 * 10 rolls in 100 at good and 20 at perfect.", and of a recipe with an
 * upgraded output, "Each one crafted is made as 1 fine copper sword on 5
 * rolls in 100 at standard, 15 at good and 25 at perfect."; where no tier
 * wins anything, that the play wins nothing more.
 */
export function oddsWords({ offer, crafter }: Pick<CraftOrder, 'crafter' | 'offer'>): string {
  const [first, ...rest] = CRAFT_TIERS.filter((tier) => crafter.odds[tier] > 0);
  if (first === undefined) return 'At this level of the trait the play wins nothing more.';
  const wins = offer.upgraded ? `is made as ${amountWords(offer.upgraded.material, offer.makes.amount)}` : 'wins one more';
  return `Each one crafted ${wins} on ${listWords([`${crafter.odds[first]} rolls in 100 at ${first}`, ...rest.map((tier) => `${crafter.odds[tier]} at ${tier}`)])}.`;
}

/** The tier the hub played a craft to, in the player's words; a tier this client does not know, from a newer deploy, as the hub named it. */
const TIERS: Readonly<Record<(typeof CRAFT_TIERS)[number], string>> = {
  standard: 'A standard craft.',
  good: 'A good craft.',
  perfect: 'A perfect craft.',
};

export function tierWords(tier: string): string {
  return Object.hasOwn(TIERS, tier) ? TIERS[tier as keyof typeof TIERS] : `A craft of the tier ${tier}.`;
}

/**
 * What the hub's rolls did to a craft, a line for each: what they added to
 * what was made, and what they won beyond the warehouse's room; where they
 * won nothing, that, unless the tier had no chance to, which the odds said
 * before the craft. Of a recipe with an upgraded output, what the rolls made
 * of it is in what the craft made (`madeWords`), so the line here is for
 * what they won that the warehouse had no room for as the upgraded output,
 * which was made as the recipe names it (Issue-492).
 */
export function bonusWords(craft: CraftView, { offer, crafter }: Pick<CraftOrder, 'crafter' | 'offer'>): string[] {
  const chance = Object.hasOwn(crafter.odds, craft.tier) ? crafter.odds[craft.tier as keyof typeof TIERS] : 0;
  const finer = offer.upgraded && materialName(offer.upgraded.material);
  if (craft.bonus === 0 && craft.lost === 0) {
    if (chance === 0) return [];
    return [finer ? `The rolls made none of them ${finer} this time.` : 'The rolls won nothing more this time.'];
  }
  if (finer) {
    const standard = materialName(offer.makes.material);
    return craft.lost > 0 ? [`The rolls won ${craft.lost} more as ${finer} that the warehouse had no room for, so they were made as ${standard}.`] : [];
  }
  return [
    ...(craft.bonus > 0 ? [`The rolls won ${craft.bonus} of them.`] : []),
    ...(craft.lost > 0 ? [`The rolls won ${craft.lost} more that the warehouse had no room for.`] : []),
  ];
}
