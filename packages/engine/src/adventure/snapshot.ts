/**
 * The frozen snapshot the hub issues at the start of an adventure
 * (architecture overview, "The adventure loop"; decision 0030).
 *
 * It holds only the party's effective numbers, the items it took and the job by id. The job's
 * stages, the monsters and the abilities are read from the static content by
 * the version that verifies, never frozen here. The seed travels beside it.
 */

import type { UnitStats } from "../battle/index.js";
import type { UnitType } from "../content.js";
import type { Reward } from "../index.js";

/** The most heroes a party takes; the fewest is one. */
export const MAX_PARTY = 4;

export interface SnapshotHero {
  readonly heroId: string;
  readonly unitType: UnitType;
  readonly name: string;
  readonly spriteSet: string;
  readonly level: number;
  /** Effective stats, with whatever the hero's level and picks add. A hero sets out at full health. */
  readonly stats: UnitStats;
}

export interface AdventureSnapshot {
  /** The version that issued the adventure, carried and never read by the engine. */
  readonly version: string;
  readonly jobId: string;
  readonly heroes: readonly SnapshotHero[];
  /**
   * The items the party took, each resource once with how many of it
   * (decision 0070). What each does is the content's, read by the version
   * that verifies, as an ability is. A snapshot issued before items names
   * none, and is read as taking none.
   */
  readonly items?: readonly Reward[];
}
