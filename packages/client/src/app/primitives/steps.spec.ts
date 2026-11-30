import { stepsOf } from './steps';

describe('The steps of an amount (Issue-386, Issue-490)', () => {
  it('steps by 1, 10 and 100 either way, the largest step down first', () => {
    const { down, up } = stepsOf(150, 0, 400);
    expect(down.map((s) => [s.label, s.to, s.disabled])).toEqual([['−100', 50, false], ['−10', 140, false], ['−1', 149, false]]);
    expect(up.map((s) => [s.label, s.to, s.disabled])).toEqual([['+1', 151, false], ['+10', 160, false], ['+100', 250, false]]);
  });

  it('clamps a step to the least and the most, and never refuses it', () => {
    const { down, up } = stepsOf(3, 1, 5);
    expect(down.map((s) => s.to)).toEqual([1, 1, 2]);
    expect(up.map((s) => s.to)).toEqual([4, 5, 5]);
    expect([...down, ...up].map((s) => s.disabled)).toEqual([false, false, false, false, false, false]);
  });

  it('disables a step that would change nothing, at either limit', () => {
    expect(stepsOf(1, 1, 5).down.map((s) => s.disabled)).toEqual([true, true, true]);
    expect(stepsOf(5, 1, 5).up.map((s) => s.disabled)).toEqual([true, true, true]);
    // One amount is all there is: nothing steps.
    const only = stepsOf(1, 1, 1);
    expect([...only.down, ...only.up].map((s) => s.disabled)).toEqual([true, true, true, true, true, true]);
  });
});
