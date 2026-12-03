/**
 * Abilities: what a unit does on its turn, with tags, reach by line and a
 * warmup.
 *
 * Adapted from BattleScript Online, bso-game-shared/src/domain/ability.ts and
 * tags.ts. Kept: the definition with its tags, targeting by line ("column
 * reach" there), the selection rule and the warmup. Left behind (decision
 * 0030): costs and resource pools, per-ability cooldowns, status effects,
 * custom resolvers, area shapes and presentation cues. The effects are HEAT's
 * own: damage, guard and move up. A node is struck as a unit is, by a
 * regular attack (decision 0072).
 */

import type { Line } from "./unit.js";

export type AbilityTag = "melee-attack" | "ranged-attack" | "physical" | "slashing" | "piercing" | "support" | "movement";

/** From the actor's line, the lines of the target side the ability reaches. */
export interface LineReach {
  readonly actorLine: Line;
  readonly targetLines: readonly Line[];
}

/**
 * How the target is chosen among the units in reach. Ties are broken by the
 * seeded random number generator, because a line has no order within it.
 *
 * - `closest`: the nearest line.
 * - `weakest`: the lowest health.
 *
 * A regular attack aimed at resource nodes takes the weakest node in reach,
 * whatever its own selection, so one node is finished before the next is
 * started (decision 0072; resolution.ts).
 * - `below-half`: an ally below half its health, the lowest share first.
 * - `cart`: a caravan's cart and nothing else, so an ability with it has no
 *   target where there is no cart in reach (decision 0059).
 */
export type TargetSelection = "closest" | "weakest" | "below-half" | "cart";

export type Targeting =
  | { readonly side: "self" }
  | {
      readonly side: "enemy" | "ally";
      readonly reach: readonly LineReach[];
      readonly selection: TargetSelection;
    };

/**
 * What an ability does when it resolves.
 *
 * - `damage`: the actor's damage to a unit or a resource node. No hit
 *   gathers anything: a node's drops go by the party's level in the drop's
 *   trait when the node goes down (decision 0058).
 * - `guard`: until it expires, hits aimed at the ally land on the actor.
 * - `move-up`: the actor steps up one line.
 */
export type AbilityEffect =
  | { readonly kind: "damage" }
  | { readonly kind: "guard"; readonly durationMs: number }
  | { readonly kind: "move-up" };

export interface AbilityDefinition {
  readonly abilityId: string;
  readonly name: string;
  readonly tags: readonly AbilityTag[];
  readonly targeting: Targeting;
  /** Time between declaring and resolving, in whole milliseconds. */
  readonly warmupMs: number;
  readonly effect: AbilityEffect;
}
