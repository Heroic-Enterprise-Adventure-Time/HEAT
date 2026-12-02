import { type CraftTier, MINI_GAME_RULES, SMELTING, SmeltingRun, tierOfScore } from '@heat/engine';

/**
 * A play of the smelting mini game as the page runs it (Issue-491; decision
 * 0070): the engine's run, stepped by the page's clock, and the input log
 * the hub will play again. The rule is the engine's (`SmeltingRun`); this
 * turns the clock's milliseconds into its ticks, writes down each tick at
 * which the button changed, and says what the gauge shows. The hub is sent
 * the log and nothing of the score.
 */

/** Where the heat is against the band. */
export type HeatPlace = 'below' | 'in' | 'above';

/** What the gauge shows of a play: each height a share of the gauge's scale, in 100. */
export interface GaugeView {
  /** The heat, from cold at 0 to the top of the scale at 100. */
  readonly heat: number;
  /** The band's foot. */
  readonly bandLow: number;
  /** The band's height. */
  readonly bandSize: number;
  readonly place: HeatPlace;
  /** Whole seconds of the play left, counted down from its length. */
  readonly secondsLeft: number;
  /** The share of the whole play spent in the band so far, in 100: what the tier is read from. */
  readonly inBand: number;
  /** The tier the play has reached so far, which only rises. */
  readonly tier: CraftTier;
}

/** The shares of the play in the band at which it becomes good and perfect, in 100, for the marks on the gauge's meter. */
export const SMELTING_MARKS = { good: MINI_GAME_RULES.smelting.goodPercent, perfect: MINI_GAME_RULES.smelting.perfectPercent } as const;

/** How long a play lasts, in whole seconds, for the page's words. */
export const SMELTING_SECONDS = SMELTING.ticks / SMELTING.ticksPerSecond;

const share = (part: number, whole: number) => (part * 100) / whole;

function placeOf(heat: number, band: { readonly low: number; readonly high: number }): HeatPlace {
  if (heat < band.low) return 'below';
  return heat > band.high ? 'above' : 'in';
}

const PLACES: Readonly<Record<HeatPlace, string>> = { below: 'Below the band', in: 'In the band', above: 'Above the band' };

/** Where the heat is, beside the gauge and as its meter's value: "In the band". */
export function placeWords(place: HeatPlace): string {
  return PLACES[place];
}

/** The seconds of the play left, in the readings: "15 seconds left", and "1 second left" for its last (the review of PR-503). */
export function secondsWords(secondsLeft: number): string {
  return `${String(secondsLeft)} ${secondsLeft === 1 ? 'second' : 'seconds'} left`;
}

/** How much of the play the heat has spent in the band, and the tier that is so far: "In the band for 62% of the smelt: good." */
export function shareWords(view: GaugeView): string {
  return `In the band for ${view.inBand}% of the smelt: ${view.tier}.`;
}

/** The same in the few words there is room for over the stage, under the meter: "62% in the band: good." */
export function shareLine(view: Pick<GaugeView, 'inBand' | 'tier'>): string {
  return `${String(view.inBand)}% in the band: ${view.tier}.`;
}

/**
 * The longest the share line can say, which the readings keep their width
 * by (Issue-502): the most a standard play can have spent in the band, and a
 * whole play in it. Which of the two is wider is the player's font's to say.
 */
export const SHARE_LINE_WIDEST = {
  standard: shareLine({ inBand: SMELTING_MARKS.good - 1, tier: 'standard' }),
  perfect: shareLine({ inBand: 100, tier: 'perfect' }),
} as const;

/** Where the tiers begin, for the meter that carries their marks: "Good from 50%, perfect from 80%." */
export const MARKS_WORDS = `Good from ${SMELTING_MARKS.good}%, perfect from ${SMELTING_MARKS.perfect}%.`;

export class SmeltingPlay {
  private readonly run: SmeltingRun;
  private readonly changes: number[] = [];
  /** The button as the run last stepped it. */
  private held = false;
  /** Milliseconds of the clock not yet stepped: less than a tick's worth. */
  private owedMs = 0;

  /** The seed is the craft's request id, as the hub reads it: in lower case. */
  constructor(seed: string) {
    this.run = new SmeltingRun(seed);
  }

  get over(): boolean {
    return this.run.over;
  }

  /** The ticks at which the button changed, in order, the first a press: what the hub plays again. */
  get log(): readonly number[] {
    return this.changes;
  }

  /**
   * Steps the play through the ticks that this much of the clock brings due,
   * with the button as it is now, and never past the play's end. A change of
   * the button is written at the first tick it is stepped with.
   */
  advance(elapsedMs: number, pressed: boolean): void {
    this.owedMs += elapsedMs;
    const due = Math.floor((this.owedMs * SMELTING.ticksPerSecond) / 1000);
    this.owedMs -= (due * 1000) / SMELTING.ticksPerSecond;
    for (let stepped = 0; stepped < due && !this.run.over; stepped++) {
      if (pressed !== this.held) {
        this.held = pressed;
        this.changes.push(this.run.tick);
      }
      this.run.step(pressed);
    }
  }

  view(): GaugeView {
    const { heat, band, score, tick } = this.run;
    return {
      heat: share(heat, SMELTING.heatMax),
      bandLow: share(band.low, SMELTING.heatMax),
      bandSize: share(band.high - band.low, SMELTING.heatMax),
      place: placeOf(heat, band),
      secondsLeft: Math.ceil((SMELTING.ticks - tick) / SMELTING.ticksPerSecond),
      inBand: Math.floor(share(score, SMELTING.ticks)),
      tier: tierOfScore('smelting', score),
    };
  }
}
