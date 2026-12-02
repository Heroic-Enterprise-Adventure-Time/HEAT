import type { WorkSceneFactory } from '../camp/camp';
import { workView } from '../camp/scene/work-layout';
import type { SceneWork, WorkScene } from '../camp/scene/work-scenes';

/** A camp scene that draws nothing and records nothing: no WebGL in a test. */
export const fakeCampScene = () => Promise.resolve({ setHeroes: () => undefined, setLevels: () => undefined, destroy: () => undefined });

/** The stage a fake working scene says it was sized to: a phone's, in device pixels at a ratio of 1, where the core is drawn at 2. */
export const FAKE_STAGE = { width: 352, height: 225 } as const;

/**
 * A facility's working scene that draws nothing. It says the view of a
 * phone's stage as it is made, as a scene does when it is first sized, and
 * records which scenes were made, what they were shown, the last first to
 * hand, and which stand.
 */
export function fakeWorkScene() {
  const fake = {
    /** The scenes made, in order, each by the facility whose it is. */
    made: [] as WorkScene[],
    /** Everything the scenes were shown, in order. */
    shown: [] as SceneWork[],
    /** The scenes made and not yet destroyed. */
    standing: [] as WorkScene[],
    factory: ((scene, _host, callbacks) => {
      fake.made.push(scene);
      fake.standing.push(scene);
      callbacks.onView(workView(FAKE_STAGE.width, FAKE_STAGE.height));
      return Promise.resolve({
        show: (work: SceneWork) => {
          fake.shown.push(work);
        },
        destroy: () => {
          fake.standing.splice(fake.standing.indexOf(scene), 1);
        },
      });
    }) satisfies WorkSceneFactory,
  };
  return fake;
}
