/**
 * What every mini game's play is to whoever steps it (decision 0070): one
 * button, a tick at a time, and a score. The page's game and the hub's
 * replay both step the same run, so neither can count differently from the
 * other, and one function plays a log through any of them (Issue-492, with
 * the second game).
 */

/** One play, stepped a tick at a time by whoever holds it, with the button as it stands on that tick. */
export interface MiniGameRun {
  /** How many ticks have been stepped. */
  readonly tick: number;
  /** Whether the play has ended; a step after that does nothing. */
  readonly over: boolean;
  /** What the play has scored so far. */
  readonly score: number;
  step(held: boolean): void;
}

/**
 * The score of a play, from a run not yet stepped and the play's log: the
 * ticks at which the button changed, the first a press, each read before the
 * tick it names is stepped. The log is one `validInputLog` passed; an entry
 * out of its order, or after the play's end, is not read.
 */
export function replayRun(run: MiniGameRun, log: readonly number[]): number {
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
