import { ABILITIES, type AbilityId, isResourceType, type MonsterType, type ResourceType, type UnitType } from "./content.js";

/**
 * The art of an action (game.md, "How the game looks"; Issue-130): the
 * weapon a unit shows beside it while it acts, and the effect an action
 * draws where it lands, the ability's on a unit and the node's on a resource
 * node, by the set's directory under art/weapons/ and art/effects/. The test
 * checks these against every set's provenance.json, `wielders`, `abilities`
 * or `nodes`, so a new set is added here and there together.
 *
 * A weapon goes by the unit type, a generic one of the kind the type uses:
 * nothing is equipped, and an item the party takes does not change what a
 * unit is drawn with (decision 0070; battle.md). A unit with no entry,
 * such as the wolf, acts with nothing in hand. An ability with no entry, such
 * as moving up, draws no effect. An effect with a projectile, the arrow and
 * the rock, flies it from the actor to the target before its impact plays
 * (assets.md, rule 35).
 */
export const WEAPON_SPRITES: Readonly<Partial<Record<UnitType | MonsterType, string>>> = {
  villager: "hand-axe-01",
  miner: "pickaxe-01",
  lumberjack: "felling-axe-01",
  fighter: "sword-01",
  knight: "longsword-01",
  bandit: "dagger-01",
  ranger: "bow-01",
  blacksmith: "hammer-01",
};

export const ABILITY_EFFECTS: Readonly<Partial<Record<AbilityId, string>>> = {
  strike: "slash-01",
  "strike-weakest": "slash-01",
  bite: "bite-01",
  guard: "guard-01",
  shoot: "arrow-01",
  "throw-rock": "rock-01",
};

/**
 * The effect a blow draws on a resource node, by the node (decision 0072):
 * a tree takes the chop's, a vein or an outcrop the mine's, whoever strikes
 * it. There is no ability for a node, so a node's look is its own, and a new
 * node is given one here and in its effect's provenance, `nodes`.
 */
export const NODE_EFFECTS: Readonly<Record<ResourceType, string>> = {
  tree: "chop-01",
  "ore-vein": "mine-01",
  "stone-outcrop": "mine-01",
};

/**
 * The effect an action draws where it lands, by what it lands on: on a
 * resource node the node's, unless the action flies a projectile at it,
 * whose own impact plays, and on anything else the ability's. An id this
 * engine does not know, as a stored timeline's `chop` or `mine` is since
 * decision 0072, was a blow, so it too draws the node's on a node, and
 * nothing anywhere else. That keeps a settled replay looking as it did.
 */
export function effectOf(abilityId: string, targetType: string): string | undefined {
  const ability = Object.hasOwn(ABILITIES, abilityId) ? ABILITIES[abilityId as AbilityId] : undefined;
  if (isResourceType(targetType) && !ability?.tags.includes("ranged-attack")) return NODE_EFFECTS[targetType];
  return ability ? ABILITY_EFFECTS[abilityId as AbilityId] : undefined;
}
