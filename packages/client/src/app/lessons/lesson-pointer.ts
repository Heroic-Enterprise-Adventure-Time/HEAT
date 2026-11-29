import { computed, inject, Injectable, InjectionToken, type Signal, signal } from '@angular/core';

import type { LessonPlace } from './catalog';
import { Lessons, type Prompting } from './lessons';
import type { TargetKey } from './target-key';

/**
 * The place the page's lessons prompt at (Issue-453): the camp on screen, or
 * the battle being played, which the page that provides the pointer provides
 * beside it, so that on each page only its own lessons can be relevant.
 */
export const LESSON_PLACE = new InjectionToken<Signal<LessonPlace>>('LESSON_PLACE');

/**
 * The prompting lesson on this page, and where its mark is (Issue-452;
 * decision 0066). The lesson is the one that prompts at the page's place
 * (`LESSON_PLACE`), the camp's or the battle's. Every element that can be
 * pointed at says while it is on the page and can be pressed
 * (`LessonTarget`), and the mark is on the furthest target of the lesson's
 * trail among those: from another panel, the menu's entry; on the right
 * panel, the button. A target that is on the page and cannot be pressed
 * now, as Depart is before a hero is picked, is not counted, so the mark
 * stays on the step that comes first. With no lesson prompting, or none of
 * its targets on the page, nothing is marked. Provided by each page that
 * shows the lesson's line, the camp and the open adventure (Issue-453), so
 * the mark and the line are on the same pages, and a target shown anywhere
 * else, as the playback group is on a replay's page, has no pointer and is
 * never marked.
 */
@Injectable()
export class LessonPointer {
  private readonly lessons = inject(Lessons);
  private readonly place = inject(LESSON_PLACE);

  /** How many elements on the page answer to each target now; a target with none is not in it. */
  private readonly onPage = signal<ReadonlyMap<TargetKey, number>>(new Map());

  /** The lesson that prompts on this page, its line and its trail, or null. */
  readonly prompt = computed((): Prompting | null => this.lessons.promptAt(this.place()));

  /** The target that wears the mark, or null. */
  readonly marked = computed((): TargetKey | null => {
    const onPage = this.onPage();
    const trail = this.prompt()?.trail ?? [];
    return [...trail].reverse().find((target) => onPage.has(target)) ?? null;
  });

  /** An element that answers to the target came onto the page, or can be pressed again. */
  enter(target: TargetKey): void {
    this.count(target, 1);
  }

  /** An element that answered to the target left the page, or cannot be pressed now. */
  leave(target: TargetKey): void {
    this.count(target, -1);
  }

  private count(target: TargetKey, change: number): void {
    this.onPage.update((onPage) => {
      const next = new Map(onPage);
      const count = (next.get(target) ?? 0) + change;
      if (count > 0) next.set(target, count);
      else next.delete(target);
      return next;
    });
  }
}
