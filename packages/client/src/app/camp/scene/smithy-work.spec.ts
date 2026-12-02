import { range } from 'es-toolkit';

import { SMITHING } from '@heat/engine';

import type { BlowMark } from '../panels/smithing-play';
import { atRest, atWork, pieceFrame, SPARKS, STILL_FRAME } from './smithy-work';

/** A play with these blows spent, each as it landed, and the hammer as given. */
const play = (blows: readonly BlowMark[], hammer: 'lifted' | 'down' | null) => ({ blows, hammer });

describe("What the smithy's working scene shows of a play (Issue-506)", () => {
  it('shows the smithy at rest with the anvil bare and nobody at it', () => {
    expect(atRest(false)).toEqual({ scene: 'smithy', still: false, piece: null, hero: null, sparks: null });
    expect(atRest(true)).toEqual({ scene: 'smithy', still: true, piece: null, hero: null, sparks: null });
  });

  it("shows a craft's hero at the anvil from the page's opening, at ease with no hammer, and the piece as it was laid", () => {
    expect(atWork(play([], null), 'blacksmith-01', false)).toEqual({ scene: 'smithy', still: false, piece: 0, hero: { set: 'blacksmith-01', hammer: null }, sparks: null });
  });

  it('puts the hammer in the hand as the play says it is, lifted or down', () => {
    expect(atWork(play([], 'lifted'), 'miner-01', false).hero).toEqual({ set: 'miner-01', hammer: 'lifted' });
    expect(atWork(play(['near'], 'down'), 'miner-01', false).hero).toEqual({ set: 'miner-01', hammer: 'down' });
  });

  it('works the piece on by the blows spent, struck or not, to the whole of it at the last', () => {
    expect(atWork(play(['true'], 'down'), 'blacksmith-01', false).piece).toBe(1 / SMITHING.blows);
    expect(atWork(play(['true', 'unstruck', 'miss', 'unstruck'], 'lifted'), 'blacksmith-01', false).piece).toBe(0.5);
    expect(atWork(play(Array<BlowMark>(SMITHING.blows).fill('unstruck'), null), 'blacksmith-01', false).piece).toBe(1);
  });

  it('throws the sparks of the last blow struck, by how it landed and which blow it was, and none for a blow whose time ran out', () => {
    expect(atWork(play(['true'], 'down'), 'blacksmith-01', false).sparks).toEqual({ blow: 1, result: 'true' });
    expect(atWork(play(['true', 'near'], 'down'), 'blacksmith-01', false).sparks).toEqual({ blow: 2, result: 'near' });
    // A blow struck off the mark is still a blow: the hammer came down, and a few sparks fly.
    expect(atWork(play(['true', 'near', 'miss'], 'down'), 'blacksmith-01', false).sparks).toEqual({ blow: 3, result: 'miss' });
    expect(atWork(play(['true', 'near', 'miss', 'unstruck'], 'lifted'), 'blacksmith-01', false).sparks).toBeNull();
    // The same blow is named through the hammer's rest and after it, so the scene throws its sparks once.
    expect(atWork(play(['true'], 'lifted'), 'blacksmith-01', false).sparks).toEqual({ blow: 1, result: 'true' });
    // And after the play's end, when the hammer is put down.
    expect(atWork(play(['true'], null), 'blacksmith-01', false).sparks).toEqual({ blow: 1, result: 'true' });
  });

  it('shows the sparks as one still picture while the hammer is down, and no longer, for a player who asked for less motion (angular.md, rule 23)', () => {
    expect(atWork(play(['near'], 'down'), 'blacksmith-01', true)).toEqual({ scene: 'smithy', still: true, piece: 1 / SMITHING.blows, hero: { set: 'blacksmith-01', hammer: 'down' }, sparks: { blow: 1, result: 'near' } });
    expect(atWork(play(['near'], 'lifted'), 'blacksmith-01', true).sparks).toBeNull();
    expect(atWork(play(['near'], null), 'blacksmith-01', true).sparks).toBeNull();
  });

  it('shows the piece by its shapes in even steps, the first as it was laid and the last only when the work is whole', () => {
    // The smithy's piece shows four shapes over a play of eight blows.
    expect(range(SMITHING.blows + 1).map((spent) => pieceFrame(spent / SMITHING.blows, 4))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 3]);
    expect([pieceFrame(0, 2), pieceFrame(0.99, 2), pieceFrame(1, 2)]).toEqual([0, 0, 1]);
  });

  it('has a kind of sparks, and a still frame of them, for each way a blow struck can land', () => {
    expect([...SPARKS].sort()).toEqual(['miss', 'near', 'true']);
    expect(Object.keys(STILL_FRAME.sparks).sort()).toEqual(['miss', 'near', 'true']);
  });
});
