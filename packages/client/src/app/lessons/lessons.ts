import { computed, inject, linkedSignal, Service } from '@angular/core';

import { Game } from '../game';
import { type LessonEvent, type LessonId, LESSONS, type LessonState, lessonState } from './catalog';
import { EMPTY_RECORD, type LessonMarks, type LessonRecord, loadLessonRecord, NO_MARKS, saveLessonRecord } from './lesson-record';

/** A lesson as the Handbook lists it. */
export interface ListedLesson {
  readonly id: LessonId;
  readonly title: string;
  readonly state: LessonState;
}

/**
 * The signed-in player's lessons (Issue-451; decision 0066): the record the
 * browser keeps under their id, read when the player is first read and again
 * when another player signs in, and every lesson of the catalog with its
 * state, worked out from the record and the player as `Game` holds them. A
 * component tells it what the page saw succeed (`saw`), and the Handbook
 * resets a lesson and turns the tips off and on. Each change is written to
 * the browser as it is made. With nobody read yet, it lists nothing and
 * keeps nothing.
 */
@Service()
export class Lessons {
  private readonly game = inject(Game);

  private readonly playerId = computed(() => this.game.player()?.id ?? null);
  /** The player's record, which starts again from the browser's when the player's id changes. */
  private readonly record = linkedSignal<LessonRecord>(() => {
    const id = this.playerId();
    return id === null ? EMPTY_RECORD : loadLessonRecord(id);
  });

  /** Whether the player is read, and so whether there is a record to show and to change. */
  readonly ready = computed(() => this.playerId() !== null);

  /** The switch: whether the lessons prompt. Nothing prompts until Issue-452. */
  readonly tips = computed(() => this.record().tips);

  /** Every lesson in the catalog's order, with its state; empty until the player is read. */
  readonly list = computed((): readonly ListedLesson[] => {
    const player = this.game.player();
    if (!player) return [];
    const { lessons } = this.record();
    return LESSONS.map((lesson) => ({ id: lesson.id, title: lesson.title, state: lessonState(lesson, lessons[lesson.id], player) }));
  });

  /** Notes what the page saw succeed: every lesson the event accomplishes is done, whether or not it was prompting. */
  saw(event: LessonEvent): void {
    const done = LESSONS.filter((lesson) => lesson.doneBy(event) && !this.record().lessons[lesson.id]?.seen);
    if (done.length === 0) return;
    this.write((record) => ({
      ...record,
      lessons: { ...record.lessons, ...Object.fromEntries(done.map((lesson) => [lesson.id, { ...(record.lessons[lesson.id] ?? NO_MARKS), seen: true }])) },
    }));
  }

  /** Resets one lesson: it is neither done nor put away, and the player's data no longer credits it, so it waits for its event. */
  reset(id: LessonId): void {
    const marks: LessonMarks = { seen: false, putAway: false, reset: true };
    this.write((record) => ({ ...record, lessons: { ...record.lessons, [id]: marks } }));
  }

  /** Turns the tips off or on, and leaves what was accomplished as it is. */
  setTips(tips: boolean): void {
    this.write((record) => ({ ...record, tips }));
  }

  private write(change: (record: LessonRecord) => LessonRecord): void {
    const id = this.playerId();
    if (id === null) return;
    const next = change(this.record());
    this.record.set(next);
    saveLessonRecord(id, next);
  }
}
