import { Injectable, signal, type TemplateRef } from '@angular/core';

import type { WorkView } from './scene/forge-layout';
import type { ForgeWork } from './scene/forge-work';

/**
 * What the camp and a mini game share while the stage shows a facility's
 * working scene (decision 0070 as amended, Issue-499; game.md, "Crafting"):
 * the frame every mini game plays in. The game's page is a panel, a child
 * route loaded on first use, and the stage is the camp's; so the game hands
 * the camp what the scene shows of its play and the controls that stand
 * over the stage, and the camp hands back the view the scene drew, for the
 * game to place its controls by. Provided by the camp component, as
 * `CampState` is, so the game the router puts in the panel reads the same
 * one, and the game takes back what it handed over when its page closes.
 */
@Injectable()
export class WorkStage {
  /** What the scene shows of the play, from the game whose page is open; null while none is, and the scene is at rest. */
  readonly work = signal<ForgeWork | null>(null);
  /** The play's controls, the game's own template, which the camp draws over the stage; null while no game is open. */
  readonly controls = signal<TemplateRef<unknown> | null>(null);
  /** The view the working scene last drew; null while the stage shows none. */
  readonly view = signal<WorkView | null>(null);
}
