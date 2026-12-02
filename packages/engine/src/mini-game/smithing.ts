/**
 * The smithing mini game (decision 0070, Issue-492): timed blows. One
 * button, as smelting has, and the other skill: timing, where smelting is
 * balance. A marker runs along a bar, there and back, and a press is a
 * hammer blow, scored by where the marker stood: on the mark, near it, or a
 * miss. A play is eight blows, and its score their sum.
 *
 * New in HEAT. Stepped in fixed ticks with no clock of its own, in whole
 * numbers that only add, subtract and compare, as smelting is and for the
 * same reason: a browser and the hub count the same.
 *
 * What each blow asks, where its mark is and how fast its marker runs, is
 * the seed's alone: every blow's is drawn before the first tick, so nothing
 * a player does reaches the generator. When a blow opens is the player's,
 * since the next opens as the one before is struck.
 *
 * Each blow opens with the hammer lifting, when the marker stands at the
 * bar's foot and a press does nothing. That takes the press that starts the
 * play, and it makes mashing the button miss: a press as the marker sets out
 * is a blow, and spends it.
 */

import { range } from "es-toolkit";

import { SeededRng } from "../battle/rng.js";
import { must } from "../must.js";
import { type MiniGameRun, replayRun } from "./run.js";

/**
 * The game's numbers, working assumptions, the owner's to judge by its feel
 * once it is played in the stage (Issue-506). The marker and the mark are on
 * one scale, 0 to `barMax`.
 */
export const SMITHING = {
  /** How many ticks a second of play is. */
  ticksPerSecond: 60,
  /** How many blows a play is. */
  blows: 8,
  /** How long a blow may take, its lift included, before it is a miss: two and a half seconds. */
  blowTicks: 150,
  /** How long the hammer lifts as a blow opens, when a press does nothing: half a second. */
  liftTicks: 30,
  /** The top of the bar; the marker sets out from its foot. */
  barMax: 1000,
  /** The lowest the mark stands, which keeps it away from where the marker sets out, */
  markMin: 300,
  /** and the highest, which keeps everything near it on the bar. */
  markMax: 880,
  /** The least the marker moves in a tick, */
  paceMin: 10,
  /** and the most, which is less than the mark is wide, so that the marker never steps over it. */
  paceMax: 20,
  /** A blow is on the mark where the marker stood this near it or nearer, */
  trueHalf: 40,
  /** and near the mark where it stood this near or nearer. */
  nearHalf: 120,
  /** What a blow on the mark scores, */
  truePoints: 10,
  /** and one near it. A miss scores nothing. */
  nearPoints: 5,
} as const;

/** The most ticks a play lasts, every blow run to its end, which bounds its log. */
export const SMITHING_TICKS = SMITHING.blows * SMITHING.blowTicks;

/** The most a play scores: every blow on the mark. */
export const SMITHING_BEST = SMITHING.blows * SMITHING.truePoints;

/** How a blow landed, the least first. The list declares the union (typescript.md, rule 18). */
export const BLOW_RESULTS = ["miss", "near", "true"] as const;
export type BlowResult = (typeof BLOW_RESULTS)[number];

const POINTS: Readonly<Record<BlowResult, number>> = { miss: 0, near: SMITHING.nearPoints, true: SMITHING.truePoints };

/** What one blow asks: where its mark's middle is, and how far its marker moves in a tick. */
export interface SmithingBlow {
  readonly mark: number;
  readonly pace: number;
}

/** A blow as it landed: how, and where the marker stood, which for a blow never struck is where its time ran out. */
export interface StruckBlow {
  readonly result: BlowResult;
  readonly marker: number;
}

/** How a blow lands with the marker this far from the mark's middle. */
export function blowResult(distance: number): BlowResult {
  if (distance <= SMITHING.trueHalf) return "true";
  return distance <= SMITHING.nearHalf ? "near" : "miss";
}

/**
 * One play, stepped a tick at a time by whoever holds it. The page's game
 * and the hub's replay both construct it and call `step`, so neither can
 * count differently from the other.
 */
export class SmithingRun implements MiniGameRun {
  /** What each blow asks, in order, drawn from the seed alone. */
  readonly asked: readonly SmithingBlow[];
  private readonly landed: StruckBlow[] = [];
  /** The ticks stepped of the blow now open. */
  private blowTick = 0;
  private markerNow = 0;
  private rising = true;
  private wasHeld = false;
  private ticksDone = 0;
  private points = 0;

  constructor(seed: string) {
    const rng = new SeededRng(`${seed}#smithing`);
    // Two draws a blow, the mark and then the pace, all before the first tick.
    this.asked = range(SMITHING.blows).map(() => {
      const mark = rng.nextInt(SMITHING.markMin, SMITHING.markMax);
      return { mark, pace: rng.nextInt(SMITHING.paceMin, SMITHING.paceMax) };
    });
  }

  get tick(): number {
    return this.ticksDone;
  }

  /** Whether every blow has landed or run out. */
  get over(): boolean {
    return this.landed.length >= SMITHING.blows;
  }

  /** The points of the blows so far. */
  get score(): number {
    return this.points;
  }

  /** The blows that have landed or run out, in order. */
  get blows(): readonly StruckBlow[] {
    return this.landed;
  }

  /** What the blow now open asks; undefined once the play is over. */
  get blow(): SmithingBlow | undefined {
    return this.asked[this.landed.length];
  }

  /** Where the marker stands on the bar now. */
  get marker(): number {
    return this.markerNow;
  }

  /** Whether the hammer is lifting: the blow has opened, the marker has not set out, and a press does nothing. */
  get lifting(): boolean {
    return !this.over && this.blowTick < SMITHING.liftTicks;
  }

  /**
   * One tick. A press, the button down on this tick and up on the one
   * before, strikes where the marker stands, unless the hammer is lifting.
   * Otherwise the marker moves, turning at each end of the bar, and a blow
   * whose time runs out is a miss.
   */
  step(held: boolean): void {
    if (this.over) return;
    const pressed = held && !this.wasHeld;
    this.wasHeld = held;
    const { mark, pace } = must(this.blow, "the blow now open");
    this.ticksDone++;
    if (this.blowTick >= SMITHING.liftTicks) {
      if (pressed) {
        this.land(blowResult(Math.abs(this.markerNow - mark)));
        return;
      }
      const next = this.markerNow + (this.rising ? pace : -pace);
      if (next > SMITHING.barMax) {
        this.markerNow = 2 * SMITHING.barMax - next;
        this.rising = false;
      } else if (next < 0) {
        this.markerNow = -next;
        this.rising = true;
      } else {
        this.markerNow = next;
      }
    }
    this.blowTick++;
    if (this.blowTick >= SMITHING.blowTicks) this.land("miss");
  }

  /** The blow now open lands, and the next opens with the marker back at the bar's foot. */
  private land(result: BlowResult): void {
    this.landed.push({ result, marker: this.markerNow });
    this.points += POINTS[result];
    this.blowTick = 0;
    this.markerNow = 0;
    this.rising = true;
  }
}

/** The score of a play, from its seed and its log (`replayRun`). */
export function replaySmithing(seed: string, log: readonly number[]): number {
  return replayRun(new SmithingRun(seed), log);
}
