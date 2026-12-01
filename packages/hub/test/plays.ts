import { range } from "es-toolkit";

import { type CraftTier, must, playedTier, SMELTING, SmeltingRun } from "@heat/engine";

/**
 * What the tests of a craft share for a play of its mini game (typescript.md,
 * rule 19): a log the engine plays to the tier a test means, found by asking
 * the engine and never by restating how it scores (graphql.md, rule 26).
 */

/** The log of a play that holds the button while the heat is below the middle of the band, for the first `until` ticks, and then lets go. */
function followed(seed: string, until: number): number[] {
  const run = new SmeltingRun(seed);
  const log: number[] = [];
  let held = false;
  while (!run.over) {
    const want = run.tick < until && run.heat * 2 < run.band.low + run.band.high;
    if (want !== held) {
      held = want;
      log.push(run.tick);
    }
    run.step(held);
  }
  return log;
}

/** Half a second of the play: how much longer each play the search tries follows the band. */
const STEP = SMELTING.ticksPerSecond / 2;

/**
 * An input log, never empty, that the engine plays to `tier` on the smelting
 * game the request's id seeds: the shortest of the plays that follow the band
 * for half a second more each. The id is the one the hub reads, in lower
 * case.
 */
export function smeltingLog(requestId: string, tier: CraftTier): number[] {
  const plays = range(STEP, SMELTING.ticks + 1, STEP).map((until) => followed(requestId, until));
  return must(plays.find((log) => log.length > 0 && playedTier("smelting", requestId, log) === tier), `a play of ${requestId} the engine calls ${tier}`);
}
