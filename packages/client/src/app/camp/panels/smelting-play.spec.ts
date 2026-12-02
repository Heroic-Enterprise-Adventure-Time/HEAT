import { replaySmelting, SMELTING, tierOfScore, validInputLog } from '@heat/engine';

import { type GaugeView, MARKS_WORDS, placeWords, secondsWords, SHARE_LINE_WIDEST, shareLine, shareWords, SMELTING_MARKS, SMELTING_SECONDS, SmeltingPlay } from './smelting-play';

/** A craft's request id, which seeds the play. */
const SEED = '3f2b1c9e-5a47-4d1e-9b0a-6c2d8e4f7a10';

/** Holds the button while the heat is under the middle of the band, as a player following the band does. */
const followsBand = (view: GaugeView) => view.heat < view.bandLow + view.bandSize / 2;

/** Plays a play to its end in frames of this many milliseconds, the button at each frame as `pressed` says of the gauge then. */
function playThrough(frameMs: number, pressed: (view: GaugeView) => boolean): SmeltingPlay {
  const play = new SmeltingPlay(SEED);
  while (!play.over) play.advance(frameMs, pressed(play.view()));
  return play;
}

describe('A play of the smelting mini game on the page (Issue-491)', () => {
  it("opens cold and under the band, with the play's whole length left and nothing in its log", () => {
    const play = new SmeltingPlay(SEED);
    expect(play.view()).toEqual({ heat: 0, bandLow: 10, bandSize: 20, place: 'below', secondsLeft: SMELTING_SECONDS, inBand: 0, tier: 'standard' });
    expect(play.log).toEqual([]);
    expect(play.over).toBe(false);
  });

  it("steps one tick for each sixtieth of a second of the page's clock, and keeps what is left of a frame for the next", () => {
    const play = new SmeltingPlay(SEED);
    // 16 ms is short of a tick, and the next millisecond completes it.
    play.advance(16, true);
    expect(play.view().heat).toBe(0);
    play.advance(1, true);
    expect(play.view().heat).toBeCloseTo((SMELTING.rise * 100) / SMELTING.heatMax);
    // A second more is sixty ticks more: 1017 ms in all are 61 ticks.
    play.advance(1000, true);
    expect(play.view().heat).toBeCloseTo((61 * SMELTING.rise * 100) / SMELTING.heatMax);
    expect(play.view().secondsLeft).toBe(SMELTING_SECONDS - 1);
  });

  it('writes down the tick at which the button changed, as the run was stepped with it, the first a press', () => {
    const play = new SmeltingPlay(SEED);
    // A press let go again before any tick was stepped with it changed nothing in the run, and is not written.
    play.advance(10, true);
    play.advance(10, false);
    expect(play.log).toEqual([]);
    play.advance(500, true);
    play.advance(250, false);
    play.advance(250, true);
    // One tick was stepped with the button up, thirty with it down, and fifteen with it up.
    expect(play.log).toEqual([1, 31, 46]);
  });

  it.each([16, 17, 33, 250])("leaves a log the engine plays again to the score and the tier the gauge showed, in frames of %d ms (decision 0070, 'The hub replays the log')", (frameMs) => {
    const play = playThrough(frameMs, followsBand);
    const view = play.view();
    expect(validInputLog('smelting', play.log)).toBe(true);
    const score = replaySmelting(SEED, play.log);
    expect(Math.floor((score * 100) / SMELTING.ticks)).toBe(view.inBand);
    expect(tierOfScore('smelting', score)).toBe(view.tier);
  });

  it('reaches a better tier than standard for a player who follows the band at sixty frames a second', () => {
    expect(playThrough(16, followsBand).view().inBand).toBeGreaterThanOrEqual(SMELTING_MARKS.good);
    // And a button never pressed leaves the heat cold, under the band, at standard.
    expect(playThrough(16, () => false).view()).toMatchObject({ heat: 0, tier: 'standard' });
  });

  it("stops at the play's end, whatever the clock goes on to say", () => {
    const play = new SmeltingPlay(SEED);
    play.advance((SMELTING_SECONDS + 5) * 1000, true);
    expect(play.over).toBe(true);
    expect(play.view().secondsLeft).toBe(0);
    play.advance(1000, false);
    expect(play.log).toEqual([0]);
  });

  it('says where the heat is, how much of the smelt it has spent in the band, and where the tiers begin', () => {
    expect([placeWords('below'), placeWords('in'), placeWords('above')]).toEqual(['Below the band', 'In the band', 'Above the band']);
    // The seconds left, and the last of them as one (the review of PR-503).
    expect([secondsWords(15), secondsWords(2), secondsWords(1), secondsWords(0)]).toEqual(['15 seconds left', '2 seconds left', '1 second left', '0 seconds left']);
    expect(shareWords({ ...new SmeltingPlay(SEED).view(), inBand: 62, tier: 'good' })).toBe('In the band for 62% of the smelt: good.');
    // The same in the few words there is room for over the stage.
    expect(shareLine({ ...new SmeltingPlay(SEED).view(), inBand: 62, tier: 'good' })).toBe('62% in the band: good.');
    // The longest it can say, which the readings keep their width by (Issue-502).
    expect(SHARE_LINE_WIDEST).toEqual({ standard: '49% in the band: standard.', perfect: '100% in the band: perfect.' });
    expect(MARKS_WORDS).toBe(`Good from ${SMELTING_MARKS.good}%, perfect from ${SMELTING_MARKS.perfect}%.`);
  });
});
