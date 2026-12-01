import type { ForgeSceneFactory } from '../camp/camp';
import { workView } from '../camp/scene/forge-layout';
import type { ForgeWork } from '../camp/scene/forge-work';

/** A camp scene that draws nothing and records nothing: no WebGL in a test. */
export const fakeCampScene = () => Promise.resolve({ setHeroes: () => undefined, setLevels: () => undefined, destroy: () => undefined });

/** The stage a fake forge scene says it was sized to: a phone's, in device pixels at a ratio of 1, where the core is drawn at 2. */
export const FAKE_STAGE = { width: 352, height: 225 } as const;

/**
 * A forge scene that draws nothing. It says the view of a phone's stage as
 * it is made, as the scene does when it is first sized, and records what it
 * is shown, the last first to hand, and how many of it stand.
 */
export function fakeForgeScene() {
  const fake = {
    /** Everything the scenes were shown, in order. */
    shown: [] as ForgeWork[],
    /** The scenes made and not yet destroyed. */
    standing: 0,
    factory: ((_host, callbacks) => {
      fake.standing++;
      callbacks.onView(workView(FAKE_STAGE.width, FAKE_STAGE.height));
      return Promise.resolve({
        show: (work: ForgeWork) => {
          fake.shown.push(work);
        },
        destroy: () => {
          fake.standing--;
        },
      });
    }) satisfies ForgeSceneFactory,
  };
  return fake;
}
