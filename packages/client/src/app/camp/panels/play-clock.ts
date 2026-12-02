/**
 * The page's clock for a play of a mini game (Issue-491; shared by the two
 * games since Issue-506; decision 0070): what turns the frame loop's
 * milliseconds into the engine's ticks, and writes the input log the hub
 * plays again, the ticks at which the button changed. The play itself is the
 * engine's run, which whoever holds this clock steps, one tick for each the
 * clock brings due.
 */
export class PlayClock {
  private readonly ticksPerSecond: number;
  private readonly changes: number[] = [];
  /** The button as the last tick was stepped with it. */
  private held = false;
  /** Milliseconds of the clock not yet stepped: less than a tick's worth. */
  private owedMs = 0;

  constructor(ticksPerSecond: number) {
    this.ticksPerSecond = ticksPerSecond;
  }

  /** The ticks at which the button changed, in order, the first a press: what the hub plays again. */
  get log(): readonly number[] {
    return this.changes;
  }

  /** The whole ticks that this much more of the clock brings due; what is left of a tick is kept for the next frame. */
  due(elapsedMs: number): number {
    this.owedMs += elapsedMs;
    const due = Math.floor((this.owedMs * this.ticksPerSecond) / 1000);
    this.owedMs -= (due * 1000) / this.ticksPerSecond;
    return due;
  }

  /**
   * The button as the tick `tick` is about to be stepped with it. A change
   * is written at that tick, the first the run is stepped with it; the
   * answer is whether the button went down on it, which the engine reads as
   * a press.
   */
  button(tick: number, pressed: boolean): boolean {
    if (pressed === this.held) return false;
    this.held = pressed;
    this.changes.push(tick);
    return pressed;
  }
}
