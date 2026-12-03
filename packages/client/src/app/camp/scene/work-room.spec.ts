import { afterEach, describe, expect, it, vi } from 'vitest';

import { heroOnDemand } from './work-room';

/** Lets the promises a load settled with run their callbacks. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve));

describe("A working scene's hero, loaded when first asked for", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for a set once, answers nothing until it arrives, and then answers its art', async () => {
    const load = vi.fn((set: string) => Promise.resolve(`the art of ${set}`));
    const loaded = vi.fn();
    const heroes = heroOnDemand(load, loaded);

    expect(heroes.of('blacksmith-01')).toBeNull();
    expect(heroes.of('blacksmith-01')).toBeNull();
    await settled();

    expect(load).toHaveBeenCalledTimes(1);
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(heroes.of('blacksmith-01')).toBe('the art of blacksmith-01');
  });

  it('reports a set that does not load once, however often a play asks for it, and loads the next set asked for', async () => {
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    const failure = new Error('no such set');
    const load = vi.fn((set: string) => (set === 'blacksmith-01' ? Promise.reject(failure) : Promise.resolve(`the art of ${set}`)));
    const loaded = vi.fn();
    const heroes = heroOnDemand(load, loaded);

    // A play hands the scene new work on every frame, and each asks for its hero.
    for (let frame = 0; frame < 3; frame++) {
      expect(heroes.of('blacksmith-01')).toBeNull();
      await settled();
    }

    expect(load).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(failure);
    expect(loaded).not.toHaveBeenCalled();

    expect(heroes.of('blacksmith-02')).toBeNull();
    await settled();

    expect(load).toHaveBeenCalledTimes(2);
    expect(heroes.of('blacksmith-02')).toBe('the art of blacksmith-02');
  });

  it('keeps the art of a set that arrives after the scene has stopped to itself', async () => {
    const loaded = vi.fn();
    const heroes = heroOnDemand((set: string) => Promise.resolve(set), loaded);

    expect(heroes.of('blacksmith-01')).toBeNull();
    heroes.stop();
    await settled();

    expect(loaded).not.toHaveBeenCalled();
  });
});
