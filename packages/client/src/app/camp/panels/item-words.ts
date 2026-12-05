import { sumBy } from 'es-toolkit';

import { type AbilityTag, amountWords, FACILITIES, type FacilityKind, type ItemEffect, itemEffect, type Material, materialName, MATERIALS, RECIPES } from '@heat/engine';

import type { CampView } from '../../game';
import { type Steps, stepsOf } from '../../primitives/steps';

/**
 * A party's items in the player's words (game.md, "Items"; decision 0070,
 * Issue-493): what a job's page offers the party to take, what each adds,
 * why the party cannot set out with what is picked, and what the adventure's
 * pages say of what was taken. The rules the hub checks again, the job's cap
 * and the camp's balance beside a cargo of the same resource, are checked
 * here before asking (angular.md, rule 6).
 */

interface Amount {
  readonly amount: number;
  readonly material: string;
}

const isMaterial = (material: string): material is Material => (MATERIALS as readonly string[]).includes(material);
const listWords = (items: readonly string[]) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** What an effect's tag is called where the page says what an item adds to; a tag with no words here is said as the content names it. */
const TAG_WORDS: Readonly<Partial<Record<AbilityTag, string>>> = {
  'melee-attack': 'every melee strike',
};

/** What an item adds: "+1 to every melee strike". */
export function effectWords(effect: ItemEffect): string {
  return `+${effect.adds} to ${TAG_WORDS[effect.tag] ?? effect.tag}`;
}

/** One item the party can take: what the camp holds of it and what it adds. */
export interface ItemLine {
  readonly material: Material;
  readonly balance: number;
  readonly adds: string;
}

/** The items the camp holds, each beside what it adds. A resource that is no item, or one this client's engine does not know, is not offered. */
export function itemLines(camp: CampView): ItemLine[] {
  return camp.holdings.flatMap(({ material, balance }) => {
    const effect = itemEffect(material);
    return balance > 0 && effect && isMaterial(material) ? [{ material, balance, adds: effectWords(effect) }] : [];
  });
}

/** An item's line as its stepper draws it. */
export interface ItemRow extends ItemLine, Steps {
  /** The item's name in the player's words, what its stepper is called. */
  readonly name: string;
  readonly amount: number;
}

/** Each line's stepper (`stepsOf`): a step goes no lower than 0 and no higher than what the camp holds of the item or what the job's cap has left. */
export function itemRows(lines: readonly ItemLine[], amounts: ReadonlyMap<Material, number>, cap: number): ItemRow[] {
  const taken = sumBy(lines, (line) => amounts.get(line.material) ?? 0);
  return lines.map((line) => {
    const amount = amounts.get(line.material) ?? 0;
    const most = Math.max(amount, Math.min(line.balance, amount + cap - taken));
    return { ...line, name: materialName(line.material), amount, ...stepsOf(amount, 0, most) };
  });
}

/** What the party takes against the job's cap: "Items: 0 of the 1 this job's party takes." */
export function capWords(taken: number, cap: number): string {
  return `Items: ${taken} of the ${cap} this job's party takes.`;
}

/** What the pick says once, under its rows: an item does not come home. */
export const USED_UP = 'An item is used up however the adventure ends.';

/** The facilities whose recipes make an item, in the content's order. */
function makers(): FacilityKind[] {
  const kinds = Object.values(RECIPES)
    .filter((recipe) => [recipe.makes.material, recipe.upgraded].some((made) => made !== undefined && itemEffect(made) !== undefined))
    .map((recipe) => recipe.facility);
  return [...new Set(kinds)];
}

/** What a camp with no item says in place of the pick, naming where items are made: "Millbrook holds no items. They are made at the blacksmith's." */
export function noItemsWords(camp: CampView): string {
  const made = listWords(makers().map((kind) => `the ${FACILITIES[kind].name.toLowerCase()}`));
  return made ? `${camp.name} holds no items. They are made at ${made}.` : `${camp.name} holds no items.`;
}

/**
 * Why the party cannot set out with the items picked, or null when it can:
 * more in all than the job's cap, which the steppers never pick but a camp
 * read again may leave; or more of a resource than the camp holds beside a
 * cargo of it, since a caravan may carry the same swords the party takes.
 * The hub refuses the same with BAD_USER_INPUT and InsufficientResources.
 */
export function itemsReason(camp: CampView, items: readonly Amount[], cargo: readonly Amount[], cap: number): string | null {
  if (sumBy(items, (i) => i.amount) > cap) return `This job's party takes ${cap === 1 ? '1 item' : `${cap} items`} at most.`;
  for (const item of items) {
    const balance = camp.holdings.find((h) => h.material === item.material)?.balance ?? 0;
    const loaded = cargo.find((c) => c.material === item.material)?.amount ?? 0;
    if (item.amount + loaded > balance) {
      return loaded > 0 ? `${camp.name} holds only ${amountWords(item.material, balance)}, for the cargo and the party together.` : `${camp.name} holds only ${amountWords(item.material, balance)}.`;
    }
  }
  return null;
}

/** What the party took, each item with what it adds, or null for a party that took none: "The party took 1 copper sword (+1 to every melee strike)." */
export function tookWords(items: readonly Amount[]): string | null {
  if (items.length === 0) return null;
  const each = items.map((item) => {
    const effect = itemEffect(item.material);
    return effect ? `${amountWords(item.material, item.amount)} (${effectWords({ ...effect, adds: effect.adds * item.amount })})` : amountWords(item.material, item.amount);
  });
  return `The party took ${listWords(each)}.`;
}

/**
 * What became of the items once the adventure is over: used up, however it
 * ended, or back in the warehouse of the camp the party left when no deploy
 * could verify the run and it was discarded, `ended` false. Null for a
 * party that took none.
 */
export function spentWords(items: readonly Amount[], ended: boolean, origin: string): string | null {
  if (items.length === 0) return null;
  const what = listWords(items.map((item) => amountWords(item.material, item.amount)));
  return ended ? `Used up: ${what}.` : `Back in ${origin}'s warehouse: ${what}.`;
}
