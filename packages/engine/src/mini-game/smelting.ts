/**
 * The smelting mini game (decision 0070, Issue-491): one button, held and
 * released to keep the heat inside a band for fifteen seconds. The heat
 * rises while the button is held and falls while it is not, the band drifts
 * by the seed, and the score is the number of ticks the heat spent inside
 * the band.
 *
 * New in HEAT. It is stepped in fixed ticks and has no clock of its own: the
 * page steps it by the frames it is given, and the hub steps it through the
 * log of a play, so the two run one rule. Every number in it is whole and
 * every step adds, subtracts or compares, so that a browser's JavaScript
 * engine and Node's agree exactly; nothing here calls `Math.sin` or carries a
 * fraction from one tick to the next.
 *
 * The band's path is the seed's alone: its generator is drawn from at ticks
 * the heat does not move, so nothing a player does reaches it.
 */

import { SeededRng } from "../battle/rng.js";

/**
 * The game's numbers, working assumptions, the owner's to judge by its feel
 * (decision 0070's second amendment). The heat and the band are on one
 * scale, 0 to `heatMax`.
 */
export const SMELTING = {
  /** How many ticks a second of play is. */
  ticksPerSecond: 60,
  /** How long a play is: fifteen seconds. */
  ticks: 900,
  /** The top of the scale; the heat starts at its foot, cold. */
  heatMax: 1000,
  /** What the heat gains in a tick while the button is held, */
  rise: 7,
  /** and what it loses in one while it is not. */
  fall: 5,
  /** Half the band's width: the heat is inside from the centre less this to the centre and this, both included. */
  bandHalf: 100,
  /** The lowest the band's centre goes, which keeps its foot above cold: a furnace nobody heats is never inside it. */
  centreMin: 200,
  /** The highest the band's centre goes, which keeps its top on the scale. */
  centreMax: 880,
  /** The least the centre moves in a tick on its way to where it is going, */
  driftMin: 1,
  /** and the most, which is less than the heat falls, so that a band coming down can be followed. */
  driftMax: 4,
} as const;

/** The band at one tick: its foot and its top, both inside it. */
export interface SmeltingBand {
  readonly low: number;
  readonly high: number;
}

/**
 * One play, stepped a tick at a time by whoever holds it. The page's game
 * and the hub's replay both construct it and call `step`, so neither can
 * count differently from the other.
 */
export class SmeltingRun {
  private readonly rng: SeededRng;
  private centre: number = SMELTING.centreMin;
  private target: number = SMELTING.centreMin;
  private drift: number = SMELTING.driftMin;
  private heatNow = 0;
  private ticksDone = 0;
  private inside = 0;

  constructor(seed: string) {
    this.rng = new SeededRng(`${seed}#smelting`);
  }

  /** How many ticks have been stepped. */
  get tick(): number {
    return this.ticksDone;
  }

  /** Whether the play has run its length; a step after that does nothing. */
  get over(): boolean {
    return this.ticksDone >= SMELTING.ticks;
  }

  get heat(): number {
    return this.heatNow;
  }

  get band(): SmeltingBand {
    return { low: this.centre - SMELTING.bandHalf, high: this.centre + SMELTING.bandHalf };
  }

  /** Whether the heat is inside the band now. */
  get inBand(): boolean {
    return Math.abs(this.heatNow - this.centre) <= SMELTING.bandHalf;
  }

  /** The ticks the heat has spent inside the band so far. */
  get score(): number {
    return this.inside;
  }

  /** One tick: the band drifts, the heat rises or falls, and the tick counts if the heat is then inside. */
  step(held: boolean): void {
    if (this.over) return;
    if (this.centre === this.target) {
      // Two draws each time the band arrives, whatever the heat is doing.
      this.target = this.rng.nextInt(SMELTING.centreMin, SMELTING.centreMax);
      this.drift = this.rng.nextInt(SMELTING.driftMin, SMELTING.driftMax);
    }
    const left = this.target - this.centre;
    this.centre += Math.sign(left) * Math.min(Math.abs(left), this.drift);
    this.heatNow = held ? Math.min(SMELTING.heatMax, this.heatNow + SMELTING.rise) : Math.max(0, this.heatNow - SMELTING.fall);
    if (this.inBand) this.inside++;
    this.ticksDone++;
  }
}

/**
 * The score of a play, from its seed and its log: the ticks at which the
 * button changed, the first a press, each read before the tick it names is
 * stepped. The log is one `validInputLog` passed; an entry out of its order
 * is not read.
 */
export function replaySmelting(seed: string, log: readonly number[]): number {
  const run = new SmeltingRun(seed);
  let held = false;
  let next = 0;
  while (!run.over) {
    if (log[next] === run.tick) {
      held = !held;
      next++;
    }
    run.step(held);
  }
  return run.score;
}
