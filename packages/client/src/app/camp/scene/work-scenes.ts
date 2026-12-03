import type { FacilityKind } from '@heat/engine';

import { atRest as forgeAtRest, type ForgeWork } from './forge-work';
import { atRest as smithyAtRest, type SmithyWork } from './smithy-work';
import type { WorkView } from './work-layout';

/**
 * The working scenes the stage shows (decision 0070 as amended; game.md,
 * "Crafting"; two since Issue-506): one for each facility that crafts, by
 * the facility's kind, with what each is shown. The camp reads which scene
 * the open panel has from here and draws it through one factory, a game
 * hands the stage the work of its own scene, and a scene takes no other's:
 * the work carries its scene's name. A facility that crafts and is not here
 * shows the camp, and its game plays over that.
 */

/** The facilities whose panel shows their working scene on the stage, once built: the one list of the scenes, which everything else here is keyed by (typescript.md, rule 18). */
export const WORK_SCENES = ['forge', 'smithy'] as const satisfies readonly FacilityKind[];

export type WorkScene = (typeof WORK_SCENES)[number];

/** What each working scene is shown, by the facility whose scene it is. A scene added to the list and not here does not compile. */
export interface WorkOf extends Record<WorkScene, object> {
  readonly forge: ForgeWork;
  readonly smithy: SmithyWork;
}

/** What a working scene is shown: one scene's work, which says whose it is. */
export type SceneWork = WorkOf[WorkScene];

/** Each scene with nobody at it, which the stage shows while no game's page is open. */
export const AT_REST: { readonly [Scene in WorkScene]: (still: boolean) => WorkOf[Scene] } = { forge: forgeAtRest, smithy: smithyAtRest };

/** The working scene of a facility's kind, as an address names it; null for a kind that has none, and for no kind. */
export function workSceneOf(kind: string | null | undefined): WorkScene | null {
  return WORK_SCENES.find((scene) => scene === kind) ?? null;
}

export interface WorkSceneCallbacks {
  /** The view the scene now draws, when its box or the device pixel ratio changed it. */
  readonly onView: (view: WorkView) => void;
}

export interface WorkSceneHandle {
  /** Shows the scene's own work; another scene's, which the stage may hand it while the two change places, is left aside. */
  show(work: SceneWork): void;
  destroy(): void;
}
