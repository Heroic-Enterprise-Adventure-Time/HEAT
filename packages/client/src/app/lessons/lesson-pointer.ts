import { computed, inject, Injectable, signal } from '@angular/core';

import { Lessons } from './lessons';
import type { TargetKey } from './target-key';

/**
 * Where the prompting lesson's mark is (Issue-452; decision 0066). Every
 * element that can be pointed at says while it is on the page and can be
 * pressed (`LessonTarget`), and the mark is on the furthest target of the
 * lesson's trail among those: from another panel, the menu's entry; on the
 * right panel, the button. A target that is on the page and cannot be
 * pressed now, as Depart is before a hero is picked, is not counted, so the
 * mark stays on the step that comes first. With no lesson prompting, or none
 * of its targets on the page, nothing is marked. Provided by the page that
 * shows the lesson's line, the camp, so the mark and the line are on the
 * same pages, and a target shown anywhere else, as a hero's tile is in a
 * battle, has no pointer and is never marked.
 */
@Injectable()
export class LessonPointer {
  private readonly lessons = inject(Lessons);

  /** How many elements on the page answer to each target now; a target with none is not in it. */
  private readonly onPage = signal<ReadonlyMap<TargetKey, number>>(new Map());

  /** The target that wears the mark, or null. */
  readonly marked = computed((): TargetKey | null => {
    const onPage = this.onPage();
    const trail = this.lessons.prompt()?.trail ?? [];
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
