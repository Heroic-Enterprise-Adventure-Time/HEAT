/**
 * The engine: the static content, the battle engine adapted from
 * BattleScript Online (architecture overview, "Engine provenance"), and the
 * adventure engine with its replay entry point. One package, imported by the
 * hub, which verifies, and the Angular client, which plays, so both run the
 * same rules. The spike's rewards-for-a-seed function went with Issue-114.
 */

/**
 * The resources; there is no currency (game.md, "Resources"). The list
 * declares the union (typescript.md, rule 18), and its order is the order a
 * result lists what came home. Hide was the first resource nothing cost
 * (Issue-340, decision 0058) until the knight (Issue-356); stone is the first
 * that no party gathers below a trait's second level (decision 0059). Copper
 * ingots are the first that is made and not brought home (decision 0070,
 * Issue-490), and pay for the blacksmith's, the blacksmith and a sword
 * (Issue-492). The two swords are the first items: resources as the rest
 * are, held, capped and carried, which the content gives an effect on an
 * adventure (Issue-493); the fine one is made only by a roll won.
 */
export const MATERIALS = ["pine-logs", "copper-ore", "cloth", "hide", "stone", "copper-ingots", "copper-swords", "fine-copper-swords"] as const;
export type Material = (typeof MATERIALS)[number];

/** Whether an id, as a camp's balances or a result names it, is a resource of today's list. */
export function isMaterial(id: string): id is Material {
  return (MATERIALS as readonly string[]).includes(id);
}

/**
 * The ids a resource was stored under before it was renamed, old id to new,
 * kept for good (decision 0068, "The proving case"): `timber` became
 * `pine-logs` and `ore` `copper-ore`, the lowest tier of each family
 * (Issue-471). A ledger entry, a settled result, a caravan's cargo, a feed
 * item and a stored timeline keep the id they were written with, and are read
 * through this map.
 */
export const MATERIAL_ALIASES = { timber: "pine-logs", ore: "copper-ore" } as const satisfies Record<FormerMaterial, Material>;
/** Every id a resource may be stored under: today's, and the ones renamed. */
export const STORED_MATERIALS = [...MATERIALS, "timber", "ore"] as const;
export type StoredMaterial = (typeof STORED_MATERIALS)[number];
export type FormerMaterial = Exclude<StoredMaterial, Material>;

/** A resource's id as written, read as today's: an old id becomes its new one, and any other is answered as it is. */
export function currentMaterial(id: StoredMaterial): Material;
export function currentMaterial(id: string): string;
export function currentMaterial(id: string): string {
  return Object.hasOwn(MATERIAL_ALIASES, id) ? MATERIAL_ALIASES[id as FormerMaterial] : id;
}

/**
 * A resource's name for one of it, `pine log` for `pine-logs`, and for one
 * that is not counted the same as its name, `cloth`; every resource names
 * its one, so that a resource added is named here too (Issue-502).
 */
const ONE_OF: Readonly<Record<Material, string>> = {
  "pine-logs": "pine log",
  "copper-ore": "copper ore",
  cloth: "cloth",
  hide: "hide",
  stone: "stone",
  "copper-ingots": "copper ingot",
  "copper-swords": "copper sword",
  "fine-copper-swords": "fine copper sword",
};

/**
 * A resource's name in the player's words, said alone, `pine logs` for
 * `pine-logs`: its id, read as today's, with a space for each hyphen. An id
 * this engine does not know is named the same way (angular.md, rule 6). An
 * amount said with the name is `amountWords`'s.
 */
export function materialName(id: string): string {
  return currentMaterial(id).replaceAll("-", " ");
}

/**
 * An amount of a resource in the player's words, `60 pine logs`, and one of
 * it named as one, `1 pine log`: the one way an amount is said with its
 * name, so that a place that says one cannot leave the amount out of the
 * name (Issue-502). An id this engine does not know is named as
 * `materialName` names it, whatever the amount.
 */
export function amountWords(id: string, amount: number): string {
  const current = currentMaterial(id);
  return `${amount} ${amount === 1 && Object.hasOwn(ONE_OF, current) ? ONE_OF[current as Material] : materialName(current)}`;
}

export interface Reward {
  material: Material;
  amount: number;
}

export * from "./content.js";
export * from "./crafting.js";
export * from "./mini-game/index.js";
export * from "./battle/index.js";
export * from "./adventure/index.js";
export * from "./action-art.js";
export * from "./monster-art.js";
export * from "./must.js";
