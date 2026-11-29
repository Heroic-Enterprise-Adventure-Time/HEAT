import { computed, DestroyRef, inject, linkedSignal, Service } from '@angular/core';

import { Game } from '../game';
import { type LessonEvent, type LessonId, type LessonPlace, type LessonPrompt, LESSONS, type LessonState, lessonState } from './catalog';
import { EMPTY_RECORD, type LessonMarks, type LessonRecord, LESSONS_PREFIX, loadLessonRecord, NO_MARKS, saveLessonRecord } from './lesson-record';

/** A lesson as the Handbook lists it. */
export interface ListedLesson {
  readonly id: LessonId;
  readonly title: string;
  readonly state: LessonState;
}

/** The lesson that prompts: which one, the line the page says and the trail it points along. */
export interface Prompting extends LessonPrompt {
  readonly id: LessonId;
}

/**
 * The signed-in player's lessons (Issue-451; decision 0066): the record the
 * browser keeps under their id, read when the player is first read, again
 * when another player signs in and again when the browser says another tab
 * wrote it, and every lesson of the catalog with its
 * state, worked out from the record and the player as `Game` holds them,
 * and the one lesson that prompts now at the page's place (`promptAt`;
 * Issue-452, Issue-453). A component
 * tells it what the page saw succeed (`saw`), the Handbook resets a lesson
 * and turns the tips off and on, and the prompt's line puts its lesson away
 * and turns the tips off. Each change is written to
 * the browser as it is made, onto what the browser holds then and not onto
 * what this page read earlier, so that a second tab's marks are kept. With
 * nobody read yet, it lists nothing and keeps nothing.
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

  constructor() {
    // The browser tells every other page of the origin when one writes its storage, and never the page that wrote.
    const listening = new AbortController();
    window.addEventListener('storage', (event) => { this.heard(event); }, { signal: listening.signal });
    inject(DestroyRef).onDestroy(() => { listening.abort(); });
  }

  /** Whether the player is read, and so whether there is a record to show and to change. */
  readonly ready = computed(() => this.playerId() !== null);

  /** The switch: whether the lessons prompt. */
  readonly tips = computed(() => this.record().tips);

  /** Every lesson in the catalog's order, with its state; empty until the player is read. */
  readonly list = computed((): readonly ListedLesson[] => {
    const player = this.game.player();
    if (!player) return [];
    const { lessons } = this.record();
    return LESSONS.map((lesson) => ({ id: lesson.id, title: lesson.title, state: lessonState(lesson, lessons[lesson.id], player) }));
  });

  /**
   * The one lesson that prompts now at a place, or null (Issue-452): the
   * first in the catalog's order that is relevant there, not done and not
   * put away, and none while the tips are off or before the player is read.
   * The order is a priority among the relevant, not a sequence. The place is
   * the page's, the camp on screen or the battle being played, which the
   * page's pointer reads (`LessonPointer`; Issue-453). It reads the record
   * and the player as the list does, so a lesson another tab put away stops
   * prompting here too; read inside a `computed`, it is followed like a
   * signal.
   */
  promptAt(place: LessonPlace): Prompting | null {
    const player = this.game.player();
    const { tips, lessons } = this.record();
    if (!player || !tips) return null;
    const view = { player, ...place };
    for (const lesson of LESSONS) {
      if (lessonState(lesson, lessons[lesson.id], player) !== 'not-yet') continue;
      const prompt = lesson.prompt(view);
      if (prompt) return { id: lesson.id, ...prompt };
    }
    return null;
  }

  /** Notes what the page saw succeed: every lesson the event accomplishes is done, whether or not it was prompting. */
  saw(event: LessonEvent): void {
    const accomplished = LESSONS.filter((lesson) => lesson.doneBy(event));
    if (accomplished.length === 0) return;
    this.write((record) => {
      const done = accomplished.filter((lesson) => !record.lessons[lesson.id]?.seen);
      if (done.length === 0) return record;
      return {
        ...record,
        lessons: { ...record.lessons, ...Object.fromEntries(done.map((lesson) => [lesson.id, { ...(record.lessons[lesson.id] ?? NO_MARKS), seen: true }])) },
      };
    });
  }

  /** Resets one lesson: it is neither done nor put away, and the player's data no longer credits it, so it waits for its event. */
  reset(id: LessonId): void {
    const marks: LessonMarks = { seen: false, putAway: false, reset: true };
    this.write((record) => ({ ...record, lessons: { ...record.lessons, [id]: marks } }));
  }

  /** Puts one lesson's prompt away by hand, which is not having done it: the Handbook lists it as put away, and a reset there brings the prompt back. */
  putAway(id: LessonId): void {
    this.write((record) => ({ ...record, lessons: { ...record.lessons, [id]: { ...(record.lessons[id] ?? NO_MARKS), putAway: true } } }));
  }

  /** Turns the tips off or on, and leaves what was accomplished as it is. */
  setTips(tips: boolean): void {
    this.write((record) => ({ ...record, tips }));
  }

  /** Reads the player's record again when another tab wrote it, or cleared the storage, which the browser reports with no key. */
  private heard(event: StorageEvent): void {
    const id = this.playerId();
    if (id === null) return;
    if (event.key !== null && event.key !== `${LESSONS_PREFIX}${id}`) return;
    this.record.set(loadLessonRecord(id));
  }

  /**
   * Makes one change to what the browser holds for the player now, read
   * again here: another tab may have written since this page read it, and a
   * change made to the earlier reading would write that tab's marks away.
   */
  private write(change: (record: LessonRecord) => LessonRecord): void {
    const id = this.playerId();
    if (id === null) return;
    const kept = loadLessonRecord(id);
    const next = change(kept);
    this.record.set(next);
    if (next !== kept) saveLessonRecord(id, next);
  }
}
