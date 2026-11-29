import { Component, inject } from '@angular/core';

import { Game } from '../game';
import type { LessonState } from '../lessons/catalog';
import { Lessons } from '../lessons/lessons';

/** A lesson's state in the player's words, so that the list never tells a state by colour alone. */
const STATE_WORDS: Readonly<Record<LessonState, string>> = {
  done: 'Done',
  'put-away': 'Put away',
  'not-yet': 'Not yet',
};

/**
 * The Handbook's first section, `/handbook/lessons` (Issue-451; decision
 * 0066): the Tips switch, which turns the lessons' prompts off and on and
 * changes nothing of what was accomplished, and every lesson of the catalog
 * with its state in words and its Reset. A reset returns that one lesson to
 * "Not yet", where it waits to be done again; a lesson that is not yet done
 * has nothing to reset, which its state beside the button says. Until the
 * player is read there is no record to show, and the section says so: the
 * switch would otherwise show as on, whatever the browser kept. Where the
 * player could not be read, it says why, in the hub's words, as the camp does.
 */
@Component({
  selector: 'heat-lessons-section',
  templateUrl: './lessons-section.html',
  styleUrl: './lessons-section.css',
})
export class LessonsSection {
  protected readonly game = inject(Game);
  protected readonly lessons = inject(Lessons);
  protected readonly stateWords = STATE_WORDS;
}
