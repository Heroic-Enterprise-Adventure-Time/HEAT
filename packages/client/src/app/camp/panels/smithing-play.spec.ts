import { type BlowResult, blowResult, must, replaySmithing, SMITHING, SMITHING_BEST, SmithingRun, tierOfScore, validInputLog } from '@heat/engine';

import {
  BLOW_WORDS_WIDEST,
  blowWords,
  markWords,
  placeWords,
  SCORE_LINE_WIDEST,
  scoreLine,
  scoreShare,
  scoreWords,
  SMITHING_BLOWS,
  SMITHING_MARKS,
  SMITHING_MARKS_WORDS,
  SMITHING_POINTS,
  SMITHING_ZONES,
  SmithingPlay,
  type SmithingView,
} from './smithing-play';

/** A craft's request id, which seeds the play. */
const SEED = '3f2b1c9e-5a47-4d1e-9b0a-6c2d8e4f7a10';
/** What the first two blows of that play ask, as the engine draws them from the seed. */
const { asked } = new SmithingRun(SEED);
const FIRST = must(asked[0], 'the first blow');
const SECOND = must(asked[1], 'the second blow');

/** Three ticks of the play's clock, in the page's milliseconds: a frame the spec steps a play by where it counts ticks. */
const THREE_TICKS = 50;
/** The hammer's lift, in milliseconds. */
const LIFT_MS = (SMITHING.liftTicks * 1000) / SMITHING.ticksPerSecond;
/** The longest a blow lasts, in milliseconds. */
const BLOW_MS = (SMITHING.blowTicks * 1000) / SMITHING.ticksPerSecond;

/** Presses while a blow struck now would land as this, as a player who aims does; the first press begins the play. */
const aimsAt = (...results: BlowResult[]) => (view: SmithingView) => view.hammer === null || (view.place !== null && results.includes(view.place));

/** Plays a play to its last blow in frames of this many milliseconds, the button at each frame as `pressed` says of the gauge then. */
function playThrough(frameMs: number, pressed: (view: SmithingView) => boolean): SmithingPlay {
  const play = new SmithingPlay(SEED);
  while (!play.over) play.advance(frameMs, pressed(play.view()));
  return play;
}

/** A play begun by a press and brought to where its first blow can be struck: the hammer lifted, the marker about to set out. */
function begun(): SmithingPlay {
  const play = new SmithingPlay(SEED);
  play.advance(THREE_TICKS, true);
  play.advance(LIFT_MS - THREE_TICKS, false);
  return play;
}

describe('A play of the smithing mini game on the page (Issue-506)', () => {
  it("opens with the marker at the bar's foot, the first blow's mark on the bar, no blow spent and the hammer in nobody's hand", () => {
    const play = new SmithingPlay(SEED);
    expect(play.view()).toEqual({ marker: 0, mark: FIRST.mark / 10, place: null, blows: [], score: 0, tier: 'standard', hammer: null });
    expect(play.log).toEqual([]);
    expect([play.over, play.settled]).toEqual([false, false]);
  });

  it("steps one tick for each sixtieth of a second of the page's clock: the hammer lifts for half a second from the press that begins the play, and the marker then sets out at the blow's pace", () => {
    const play = new SmithingPlay(SEED);
    // 16 ms is short of a tick: nothing was stepped, and the page is told the button was not read.
    expect(play.advance(16, true)).toBe(false);
    expect(play.view().hammer).toBeNull();
    expect(play.advance(LIFT_MS - 16, true)).toBe(true);
    // Thirty ticks in: the lift is over, the marker still at the foot, and a blow struck now would be struck there.
    expect(play.view()).toMatchObject({ marker: 0, place: blowResult(FIRST.mark), hammer: 'lifted' });
    play.advance(THREE_TICKS, true);
    expect(play.view().marker).toBeCloseTo((3 * FIRST.pace) / 10);
    // The button held on from the first press is one press, which the lift took: no blow is struck by holding.
    expect(play.view().blows).toEqual([]);
    expect(play.log).toEqual([0]);
  });

  it('writes down the tick at which the button changed, as the run was stepped with it, the first a press', () => {
    const play = new SmithingPlay(SEED);
    // A press let go again before any tick was stepped with it changed nothing in the run, and is not written.
    play.advance(10, true);
    play.advance(10, false);
    expect(play.log).toEqual([]);
    play.advance(500, true);
    play.advance(250, false);
    play.advance(250, true);
    // One tick was stepped with the button up, thirty with it down, and fifteen with it up.
    expect(play.log).toEqual([1, 31, 46]);
    // The second press came sixteen ticks after the lift, and is a blow, struck where the marker stood then.
    expect(play.view().blows).toEqual([blowResult(Math.abs(16 * FIRST.pace - FIRST.mark))]);
  });

  it.each([16, 17, 33, 250])("leaves a log the engine plays again to the score and the tier the readings showed, in frames of %d ms (decision 0070, 'The hub replays the log')", (frameMs) => {
    const play = playThrough(frameMs, aimsAt('true', 'near'));
    const view = play.view();
    expect(validInputLog('smithing', play.log)).toBe(true);
    const score = replaySmithing(SEED, play.log);
    expect(score).toBe(view.score);
    expect(tierOfScore('smithing', score)).toBe(view.tier);
    expect(view.blows).toHaveLength(SMITHING_BLOWS);
  });

  it('reaches each tier by how true the blows are, at sixty frames a second: every blow on the mark is perfect, every blow near it good, and a hammer never brought down standard', () => {
    expect(playThrough(16, aimsAt('true')).view()).toMatchObject({ score: SMITHING_BEST, tier: 'perfect', blows: Array<string>(SMITHING_BLOWS).fill('true') });
    // The marker comes on to the stretch near the mark before the mark: a blow struck as soon as it lands at all is near.
    expect(playThrough(16, aimsAt('true', 'near')).view()).toMatchObject({ score: SMITHING_BLOWS * SMITHING_POINTS.near, tier: 'good', blows: Array<string>(SMITHING_BLOWS).fill('near') });
    // The press that begins the play and no other: every blow's time runs out.
    const idle = playThrough(16, (view) => view.hammer === null);
    expect(idle.view()).toMatchObject({ score: 0, tier: 'standard', blows: Array<string>(SMITHING_BLOWS).fill('unstruck') });
    expect(idle.log).toHaveLength(2);
  });

  it('strikes nothing at a press while the hammer lifts, and says so in place of where the marker is', () => {
    const play = new SmithingPlay(SEED);
    play.advance(THREE_TICKS, true);
    play.advance(THREE_TICKS, false);
    expect(play.view()).toMatchObject({ place: null, hammer: 'lifted' });
    expect(placeWords(play.view())).toBe('The hammer is lifting');
    play.advance(THREE_TICKS, true);
    expect(play.view().blows).toEqual([]);
    expect(play.log).toEqual([0, 3, 6]);
  });

  it('brings the hammer down at a blow struck, for as long as it rests before the next, and keeps it lifted through a blow whose time runs out', () => {
    const play = begun();
    expect(play.view().hammer).toBe('lifted');
    // The marker has not set out: a blow struck here is a miss, and the hammer comes down all the same.
    play.advance(THREE_TICKS, true);
    expect(play.view()).toMatchObject({ blows: ['miss'], hammer: 'down', place: null, marker: 0, mark: SECOND.mark / 10 });
    // That frame struck on its first tick and rested two more; one tick short of the whole rest, the hammer is still down.
    play.advance(LIFT_MS - THREE_TICKS, false);
    expect(play.view().hammer).toBe('down');
    play.advance(THREE_TICKS, false);
    expect(play.view().hammer).toBe('lifted');
    // Nobody strikes the second blow: its time runs out, it is not struck, and the hammer stays up.
    play.advance(BLOW_MS - LIFT_MS, false);
    expect(play.view()).toMatchObject({ blows: ['miss', 'unstruck'], hammer: 'lifted', score: 0 });
  });

  it('is over the tick its last blow lands, and settled once the hammer has rested after it as after any other blow', () => {
    const play = playThrough(THREE_TICKS, aimsAt('true', 'near'));
    const log = [...play.log];
    expect([play.over, play.settled]).toEqual([true, false]);
    expect(play.view()).toMatchObject({ mark: null, place: null, hammer: 'down' });
    play.advance(LIFT_MS - THREE_TICKS, true);
    expect(play.settled).toBe(false);
    play.advance(THREE_TICKS, false);
    expect(play.settled).toBe(true);
    expect(play.view().hammer).toBeNull();
    // The log was whole when the play was over, whatever the button did after.
    expect(play.log).toEqual(log);
  });

  it('is settled the tick it is over where the last blow ran out of time, with no hammer to rest', () => {
    const play = playThrough(THREE_TICKS, (view) => view.hammer === null);
    expect([play.over, play.settled]).toEqual([true, true]);
    expect(play.view().hammer).toBeNull();
  });

  it('says how a blow landed, where the marker is, which blow the play is at, and the score against where the tiers begin', () => {
    expect([markWords('true'), markWords('near'), markWords('miss'), markWords('unstruck')]).toEqual(['On the mark', 'Near the mark', 'Missed', 'Not struck']);
    const open = { mark: 50, hammer: 'lifted' } as const;
    expect([placeWords({ ...open, place: 'true' }), placeWords({ ...open, place: 'near' }), placeWords({ ...open, place: 'miss' })]).toEqual(['On the mark', 'Near the mark', 'Off the mark']);
    expect(placeWords({ ...open, place: null })).toBe('The hammer is lifting');
    expect(placeWords({ mark: 50, hammer: null, place: null })).toBe('The hammer is at rest');
    expect(placeWords({ mark: null, hammer: null, place: null })).toBe('Every blow is spent');
    expect([blowWords({ blows: [] }), blowWords({ blows: ['true', 'unstruck', 'miss'] }), blowWords({ blows: Array<'near'>(SMITHING_BLOWS).fill('near') })]).toEqual(['Blow 1 of 8', 'Blow 4 of 8', '8 blows spent']);
    expect(scoreWords({ score: 45, tier: 'good' })).toBe('45 points of 80: good.');
    // The same in the few words there is room for over the stage.
    expect(scoreLine({ score: 45, tier: 'good' })).toBe('45 of 80: good.');
    // The longest it can say, which the readings keep their width by (Issue-502): the most a standard play scores, and the best.
    expect(SCORE_LINE_WIDEST).toEqual({ first: '35 of 80: standard.', second: '80 of 80: perfect.' });
    // And the blow line's two shapes, which it keeps its width by.
    expect(BLOW_WORDS_WIDEST).toEqual({ first: 'Blow 1 of 8', second: '8 blows spent' });
    expect(SMITHING_MARKS_WORDS).toBe('Good from 40 points, perfect from 64.');
    expect([tierOfScore('smithing', 35), tierOfScore('smithing', 40), tierOfScore('smithing', 60), tierOfScore('smithing', 65)]).toEqual(['standard', 'good', 'good', 'perfect']);
  });

  it("measures the bar's mark and the stretch near it, and the score, as shares in 100", () => {
    expect(SMITHING_ZONES).toEqual({ true: 8, near: 24 });
    expect(SMITHING_MARKS).toEqual({ good: 50, perfect: 80 });
    expect([scoreShare(0), scoreShare(40), scoreShare(SMITHING_BEST)]).toEqual([0, 50, 100]);
  });
});
