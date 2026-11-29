import { Component, computed, inject, input } from '@angular/core';

import { LessonTarget } from '../lessons/lesson-target';
import { TARGET } from '../lessons/target-key';
import { Play, SPEEDS } from './play';

/**
 * Pause and the speeds of a battle being played (decision 0002), the run's
 * or a replay's, with the `Play` its page provides; with `health`, each
 * hero's health under them, as a replay shows the party. The group is a
 * target a lesson can point at, on a page that provides a pointer, the open
 * adventure's and not a replay's (Issue-453).
 */
@Component({
  selector: 'heat-playback',
  imports: [LessonTarget],
  templateUrl: './playback.html',
  styleUrl: './battle-panel.css'
})
export class Playback {
  protected readonly play = inject(Play);
  readonly health = input(false);
  protected readonly speeds = SPEEDS;
  protected readonly target = TARGET;
  /**
   * What the pause button does next. Its name is its state, so it has no
   * `aria-pressed`: a toggle keeps one name and says its state with the
   * attribute, and a button with both is read out as "Resume, pressed".
   */
  protected readonly pauseLabel = computed(() => (this.play.paused() ? 'Resume' : 'Pause'));
}
