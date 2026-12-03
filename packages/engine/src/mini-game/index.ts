/**
 * The mini games of crafting (decision 0070, Issue-491): each kind of craft
 * has one, played once for a batch, and how well it went is a tier, which
 * buys the batch's odds of a bonus and never a certainty.
 *
 * New in HEAT. A game is deterministic: a seed, the craft's request id, and
 * the log of what the player did give one score, and the game's thresholds
 * turn the score into a tier. The browser sends the log with the craft and
 * the hub plays it again, so the hub never takes the browser's word for a
 * result. That proves the tier is reachable under the rules with that seed,
 * and not that a person played: the seed is the browser's own
 * (`docs/architecture/adventure-loop.md`, "What verification proves").
 *
 * A log is the ticks at which the player's input changed, in order, no two
 * alike, each inside the play's length, so its length is bounded by the
 * game's ticks. An empty log is the standard tier, whatever the game: nobody
 * has to play.
 */

import { replaySmelting, SMELTING } from "./smelting.js";
import { replaySmithing, SMITHING_BEST, SMITHING_TICKS } from "./smithing.js";

export * from "./run.js";
export * from "./smelting.js";
export * from "./smithing.js";

/** How well a play went, the least first. The list declares the union (typescript.md, rule 18). */
export const CRAFT_TIERS = ["standard", "good", "perfect"] as const;
export type CraftTier = (typeof CRAFT_TIERS)[number];

/** The mini games, one for each kind of craft. The list declares the union. */
export const MINI_GAMES = ["smelting", "smithing"] as const;
export type MiniGame = (typeof MINI_GAMES)[number];

/** A mini game as the craft sees it: how long a play is, what a log scores and what a score is worth. */
export interface MiniGameRules {
  /** How many ticks a play lasts, which bounds its log. */
  readonly ticks: number;
  /** The most a play can score. */
  readonly best: number;
  /** The least share of the best score, in whole percent, that is the good tier, */
  readonly goodPercent: number;
  /** and the least that is the perfect tier. */
  readonly perfectPercent: number;
  /** The score of a log played with a seed, from 0 to `best`. */
  readonly score: (seed: string, log: readonly number[]) => number;
}

/**
 * Every mini game's rules. The thresholds are working assumptions. Smelting:
 * good from half the play inside the band, perfect from four fifths.
 * Smithing (Issue-492): good from half the best score, which is every blow
 * near the mark, and perfect from four fifths, which is five blows of the
 * eight on it and the rest near.
 */
export const MINI_GAME_RULES: Readonly<Record<MiniGame, MiniGameRules>> = {
  smelting: { ticks: SMELTING.ticks, best: SMELTING.ticks, goodPercent: 50, perfectPercent: 80, score: replaySmelting },
  smithing: { ticks: SMITHING_TICKS, best: SMITHING_BEST, goodPercent: 50, perfectPercent: 80, score: replaySmithing },
};

/** The longest log any mini game takes, which is what the hub's schema bounds an input log by. */
export const MAX_INPUT_LOG = Math.max(...MINI_GAMES.map((game) => MINI_GAME_RULES[game].ticks));

/** Whether a log is one the game can have made: whole ticks inside the play, each after the one before. */
export function validInputLog(game: MiniGame, log: readonly number[]): boolean {
  const { ticks } = MINI_GAME_RULES[game];
  return log.every((tick, i) => Number.isInteger(tick) && tick >= 0 && tick < ticks && (i === 0 || tick > (log[i - 1] ?? tick)));
}

/** The tier a score is worth. Whole numbers on both sides, so a score on a threshold is the higher tier everywhere. */
export function tierOfScore(game: MiniGame, score: number): CraftTier {
  const { best, goodPercent, perfectPercent } = MINI_GAME_RULES[game];
  if (score * 100 >= perfectPercent * best) return "perfect";
  return score * 100 >= goodPercent * best ? "good" : "standard";
}

/**
 * The tier of a play: its log played again with its seed. An empty log is
 * standard without a play. The log is one `validInputLog` passed, which the
 * caller checks, because what a bad log is answered with is the caller's.
 */
export function playedTier(game: MiniGame, seed: string, log: readonly number[]): CraftTier {
  if (log.length === 0) return "standard";
  return tierOfScore(game, MINI_GAME_RULES[game].score(seed, log));
}
