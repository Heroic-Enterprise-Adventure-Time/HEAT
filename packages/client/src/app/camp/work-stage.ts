import { computed, Injectable, type Signal, signal, type TemplateRef } from '@angular/core';

import type { WorkView } from './scene/work-layout';
import type { SceneWork } from './scene/work-scenes';

/**
 * What the camp and a mini game share while the stage shows a facility's
 * working scene (decision 0070 as amended, Issue-499; game.md, "Crafting"):
 * the frame every mini game plays in, whichever facility's scene that is
 * (`scene/work-scenes.ts`; two since Issue-506). The game's page is a panel, a child
 * route loaded on first use, and the stage is the camp's; so the game hands
 * the camp what the scene shows of its play and the controls that stand
 * over the stage, and the camp hands back the view the scene drew, for the
 * game to place its controls by. Provided by the camp component, as
 * `CampState` is, so the game the router puts in the panel reads the same
 * one, and the game takes back what it handed over when its page closes.
 *
 * What the game hands over is derived from its own state, so it hands over
 * the derivations themselves, once, and the stage reads through them: no
 * effect copies a value across (angular.md, rule 1; the review of PR-501).
 */
@Injectable()
export class WorkStage {
  /** The game whose page is open; null while none is. */
  private readonly staged = signal<StagedPlay | null>(null);
  /** What the scene shows of the play, from the game whose page is open; null while none is, and the scene is at rest. */
  readonly work = computed(() => this.staged()?.work() ?? null);
  /** The play's controls, the game's own template, which the camp draws over the stage; null while no game is open. */
  readonly controls = computed(() => this.staged()?.controls() ?? null);
  /** The view the working scene last drew; null while the stage shows none. */
  readonly view = signal<WorkView | null>(null);

  /** A game's page opens: the stage shows its play from here on. */
  open(play: StagedPlay): void {
    this.staged.set(play);
  }

  /** A game's page closes, and takes back what it handed over; another game's, opened since, stays. */
  close(play: StagedPlay): void {
    if (this.staged() === play) this.staged.set(null);
  }
}

/** What a game hands the stage of its play, each as the game derives it. */
export interface StagedPlay {
  /** What the game's own scene shows; null while the game has no craft to play. */
  readonly work: Signal<SceneWork | null>;
  /** The template of the play's controls; null while there is none to draw. */
  readonly controls: Signal<TemplateRef<unknown> | null>;
}
