import { type BlowResult, blowResult, type CraftTier, MINI_GAME_RULES, SMITHING, SMITHING_BEST, SmithingRun, tierOfScore } from '@heat/engine';

import { PlayClock } from './play-clock';

/**
 * A play of the smithing mini game as the page runs it (Issue-506; decision
 * 0070): the engine's run, stepped by the page's clock, and the input log
 * the hub will play again. The rule is the engine's (`SmithingRun`, built by
 * Issue-492); the clock turns the page's milliseconds into its ticks and
 * writes down each tick at which the button changed (`PlayClock`), and this
 * says what the gauge and the scene show. The hub is sent the log and
 * nothing of the score.
 *
 * Two things the engine does not keep are kept here, because only what is
 * shown needs them. Whether a blow that missed was struck at all or ran out
 * of time: the score is the same, and the smith's hammer came down on one
 * and not on the other. And the hammer's rest after the last blow: the run
 * is over the tick that blow lands, and the scene shows the hammer down for
 * as long as it rests after any other.
 */

/** The smith's hammer in a play: lifted while the marker runs, and down on the piece for as long as the hammer rests after a blow struck. */
export type Hammer = 'lifted' | 'down';

/** A blow that is spent, as the readings show it: how it landed, or not struck at all, its time run out. */
export type BlowMark = BlowResult | 'unstruck';

/** What the gauge shows of a play: each place on the bar a share of its height, in 100. */
export interface SmithingView {
  /** Where the marker stands, from the bar's foot at 0 to its top at 100. */
  readonly marker: number;
  /** The middle of the mark the blow now open asks for; null once every blow is spent. */
  readonly mark: number | null;
  /** How a blow struck now would land, the marker where it stands; null while the hammer is lifting, when a press does nothing, and once every blow is spent. */
  readonly place: BlowResult | null;
  /** The blows spent so far, in order, each as it landed. */
  readonly blows: readonly BlowMark[];
  /** The points of the blows so far: what the tier is read from. */
  readonly score: number;
  /** The tier the play has reached so far, which only rises. */
  readonly tier: CraftTier;
  /** The smith's hammer; null before the first press, and once the play is over and the hammer has rested. */
  readonly hammer: Hammer | null;
}

/** How many blows a play is, for the page's words and the readings' marks. */
export const SMITHING_BLOWS = SMITHING.blows;

const share = (part: number, whole: number) => (part * 100) / whole;

/** How tall the mark and the stretch near it are on the bar, each about the mark's middle, in 100 of the bar's height. */
export const SMITHING_ZONES = { true: share(2 * SMITHING.trueHalf, SMITHING.barMax), near: share(2 * SMITHING.nearHalf, SMITHING.barMax) } as const;

/** The shares of the best score at which a play becomes good and perfect, in 100, for the marks on the readings' meter. */
export const SMITHING_MARKS = { good: MINI_GAME_RULES.smithing.goodPercent, perfect: MINI_GAME_RULES.smithing.perfectPercent } as const;

/** The least score of a tier: the least whole number of points that is that share of the best. */
const scoreAt = (percent: number) => Math.ceil((percent * SMITHING_BEST) / 100);

/** Where the tiers begin, for the meter that carries their marks: "Good from 40 points, perfect from 64." */
export const SMITHING_MARKS_WORDS = `Good from ${String(scoreAt(SMITHING_MARKS.good))} points, perfect from ${String(scoreAt(SMITHING_MARKS.perfect))}.`;

/** What a blow on the mark and one near it score, for the page's words. */
export const SMITHING_POINTS = { true: SMITHING.truePoints, near: SMITHING.nearPoints } as const;

const MARKS: Readonly<Record<BlowMark, string>> = { true: 'On the mark', near: 'Near the mark', miss: 'Missed', unstruck: 'Not struck' };

/** How a blow landed, in the readings and for each of their pips: "On the mark". */
export function markWords(mark: BlowMark): string {
  return MARKS[mark];
}

const PLACES: Readonly<Record<BlowResult, string>> = { true: 'On the mark', near: 'Near the mark', miss: 'Off the mark' };

/**
 * Where the marker is against the mark, as the bar's value in words: "Near
 * the mark"; while a press strikes nothing, "The hammer is lifting", and
 * before the press that begins the play, "The hammer is at rest".
 */
export function placeWords(view: Pick<SmithingView, 'place' | 'mark' | 'hammer'>): string {
  if (view.place) return PLACES[view.place];
  if (view.mark === null) return 'Every blow is spent';
  return view.hammer === null ? 'The hammer is at rest' : 'The hammer is lifting';
}

/** The blow line of a play that has spent `spent` of its blows. */
const blowLine = (spent: number) => (spent < SMITHING_BLOWS ? `Blow ${String(spent + 1)} of ${String(SMITHING_BLOWS)}` : `${String(SMITHING_BLOWS)} blows spent`);

/** Which blow the play is at: "Blow 4 of 8", and once the last is spent, "8 blows spent". */
export function blowWords(view: Pick<SmithingView, 'blows'>): string {
  return blowLine(view.blows.length);
}

/**
 * The two shapes the blow line takes, which it keeps its width by through a
 * play, as the score line does: a blow under way, its digits all of one
 * width, and every blow spent.
 */
export const BLOW_WORDS_WIDEST = { first: blowLine(0), second: blowLine(SMITHING_BLOWS) } as const;

/** The score against the best, and the tier that is so far: "45 points of 80: good." */
export function scoreWords(view: Pick<SmithingView, 'score' | 'tier'>): string {
  return `${String(view.score)} points of ${String(SMITHING_BEST)}: ${view.tier}.`;
}

/** The same in the few words there is room for over the stage, under the meter: "45 of 80: good." */
export function scoreLine(view: Pick<SmithingView, 'score' | 'tier'>): string {
  return `${String(view.score)} of ${String(SMITHING_BEST)}: ${view.tier}.`;
}

/**
 * The longest the score line can say, which the readings keep their width
 * by, as smelting's do (Issue-502): the most a standard play can score, and
 * the best. Which of the two is wider is the player's font's to say.
 */
export const SCORE_LINE_WIDEST = {
  first: scoreLine({ score: scoreAt(SMITHING_MARKS.good) - SMITHING.nearPoints, tier: 'standard' }),
  second: scoreLine({ score: SMITHING_BEST, tier: 'perfect' }),
} as const;

/** The score as a share of the best, in 100, for the readings' meter. */
export function scoreShare(score: number): number {
  return share(score, SMITHING_BEST);
}

export class SmithingPlay {
  private readonly run: SmithingRun;
  private readonly clock = new PlayClock(SMITHING.ticksPerSecond);
  /** Whether each blow spent was struck, by a press, or ran out of time. */
  private readonly struck: boolean[] = [];
  /** The ticks the hammer has rested since the last blow landed, which the run, over by then, does not count. */
  private rested = 0;

  /** The seed is the craft's request id, as the hub reads it: in lower case. */
  constructor(seed: string) {
    this.run = new SmithingRun(seed);
  }

  /** Whether every blow is spent: the log is whole, and the craft can be sent. */
  get over(): boolean {
    return this.run.over;
  }

  /** Whether the scene has nothing more of the play to show: it is over, and the hammer has rested after a last blow that was struck. */
  get settled(): boolean {
    return this.run.over && (this.struck.at(-1) !== true || this.rested >= SMITHING.liftTicks);
  }

  /** The ticks at which the button changed, in order, the first a press: what the hub plays again. */
  get log(): readonly number[] {
    return this.clock.log;
  }

  /**
   * Steps the play through the ticks that this much of the clock brings due,
   * with the button as it is now, and never past the play's end, after which
   * the same ticks count the hammer's rest. A change of the button is
   * written at the first tick it is stepped with, and is a press where the
   * button went down. The answer is whether any tick was stepped, and so
   * whether the button was read: a press shorter than a frame is held by the
   * page until one is.
   */
  advance(elapsedMs: number, pressed: boolean): boolean {
    const due = this.clock.due(elapsedMs);
    for (let stepped = 0; stepped < due && !this.settled; stepped++) {
      if (this.run.over) {
        this.rested++;
        continue;
      }
      const press = this.clock.button(this.run.tick, pressed);
      // A blow lands on this tick by a press while the marker runs, or by its time running out, and never both.
      const open = !this.run.lifting;
      const spent = this.run.blows.length;
      this.run.step(pressed);
      if (this.run.blows.length > spent) this.struck.push(press && open);
    }
    return due > 0;
  }

  /** The hammer: down while it rests after a blow that was struck, lifted through the rest of a play, and null outside one. */
  private get hammer(): Hammer | null {
    if (this.clock.log.length === 0 || this.settled) return null;
    const resting = this.run.over || this.run.lifting;
    return resting && this.struck.at(-1) === true ? 'down' : 'lifted';
  }

  view(): SmithingView {
    const { blow, marker, score, lifting } = this.run;
    return {
      marker: share(marker, SMITHING.barMax),
      mark: blow ? share(blow.mark, SMITHING.barMax) : null,
      place: blow && !lifting ? blowResult(Math.abs(marker - blow.mark)) : null,
      blows: this.run.blows.map((landed, i): BlowMark => (this.struck[i] === true ? landed.result : 'unstruck')),
      score,
      tier: tierOfScore('smithing', score),
      hammer: this.hammer,
    };
  }
}
