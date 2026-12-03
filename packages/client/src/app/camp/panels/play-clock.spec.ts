import { PlayClock } from './play-clock';

describe("The page's clock for a play of a mini game (Issue-491, Issue-506)", () => {
  it('brings one tick due for each sixtieth of a second, and keeps what is left of a frame for the next', () => {
    const clock = new PlayClock(60);
    // 16 ms is short of a tick, and the next millisecond completes it.
    expect([clock.due(16), clock.due(1), clock.due(1000), clock.due(0)]).toEqual([0, 1, 60, 0]);
    // A frame as long as the page lets one be is fifteen ticks.
    expect(clock.due(250)).toBe(15);
  });

  it('writes down the tick at which the button changed, and says a press where it went down', () => {
    const clock = new PlayClock(60);
    expect(clock.log).toEqual([]);
    // Up, as it was: nothing changed.
    expect(clock.button(0, false)).toBe(false);
    expect(clock.button(1, true)).toBe(true);
    // Held on: one press, however long.
    expect(clock.button(2, true)).toBe(false);
    expect(clock.button(31, false)).toBe(false);
    expect(clock.button(46, true)).toBe(true);
    expect(clock.log).toEqual([1, 31, 46]);
  });
});
