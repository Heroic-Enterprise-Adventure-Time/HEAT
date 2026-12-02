import { type BlowResult, SMITHING } from '@heat/engine';

import type { Hammer, SmithingView } from '../panels/smithing-play';

/**
 * What the smithy's working scene shows of a play (decision 0070 as amended,
 * Issue-506; game.md, "Crafting"): how far the piece on the anvil is worked,
 * how the smith holds the hammer, and the sparks of the last blow. Plain
 * functions of the play's state, the one the gauge reads, so the scene and
 * the gauge cannot disagree and a spec steps them by hand (angular.md, rules
 * 9 and 23). The scene draws what it is handed and keeps no clock of the
 * play.
 *
 * The piece is metal being worked and no one thing made of it: the smithing
 * game will make more than a blade (the owner, 2026-12-02), so nothing here
 * knows the recipe.
 */

/** The sparks a blow throws, by how it landed (assets.md, rule 44): the most on the mark, a few off it. */
export const SPARKS = ['true', 'near', 'miss'] as const satisfies readonly BlowResult[];

/**
 * The frame of the hearth's fire, and of each burst of sparks, that a player
 * who asked for less motion is shown in place of its clip, counted from 0.
 * Each was picked by eye, frame by frame, as the one that reads most plainly
 * as what it is: the fire at its fullest with no spark loose above it, which
 * held still would read as a stray pixel, and each burst spread as wide as
 * it goes before it thins to embers (`docs/process/assets.md`, rule 45). A
 * set made again is picked again.
 */
export const STILL_FRAME = { fire: 7, sparks: { true: 4, near: 4, miss: 3 } } as const satisfies { readonly fire: number; readonly sparks: Readonly<Record<BlowResult, number>> };

/** What the scene shows. */
export interface SmithyWork {
  readonly scene: 'smithy';
  /** For a player who asked for less motion: the fire and the sparks are each a still frame. */
  readonly still: boolean;
  /** How far the piece on the anvil is worked, from 0, as it was laid there, to 1; null while the anvil is bare. */
  readonly piece: number | null;
  /** The smith at the anvil, by sprite set, and the hammer in their hand, none while they stand at ease; null while nobody crafts. */
  readonly hero: { readonly set: string; readonly hammer: Hammer | null } | null;
  /** The sparks of the last blow struck, and which blow of the play it was, so that the scene throws each blow's once; null while there are none to show. */
  readonly sparks: { readonly blow: number; readonly result: BlowResult } | null;
}

/** The smithy with nobody at it: the fire burning in the hearth and the anvil bare. */
export function atRest(still: boolean): SmithyWork {
  return { scene: 'smithy', still, piece: null, hero: null, sparks: null };
}

/**
 * The smithy while a craft's page is open: the piece on the anvil, worked as
 * far as the blows spent have brought it, struck or not; the hero the craft
 * names at the anvil, the hammer following the play; and the sparks of the
 * last blow that was struck. For a player who asked for less motion the
 * sparks are one still picture, shown while the hammer is down and no
 * longer.
 */
export function atWork(play: Pick<SmithingView, 'blows' | 'hammer'>, heroSet: string, still: boolean): SmithyWork {
  const spent = play.blows.length;
  const last = play.blows.at(-1);
  const thrown = last !== undefined && last !== 'unstruck' && (!still || play.hammer === 'down');
  return {
    scene: 'smithy',
    still,
    piece: spent / SMITHING.blows,
    hero: { set: heroSet, hammer: play.hammer },
    sparks: thrown ? { blow: spent, result: last } : null,
  };
}

/**
 * The shape of a piece of `frames` shapes, the first as it is laid on the
 * anvil and the last as worked as the scene shows it, for a piece this far
 * worked: on in even steps, and the last shape only when the work is whole.
 */
export function pieceFrame(worked: number, frames: number): number {
  return Math.floor(worked * (frames - 1));
}
