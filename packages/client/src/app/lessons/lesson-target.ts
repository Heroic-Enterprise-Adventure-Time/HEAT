import { computed, Directive, effect, inject, input, untracked } from '@angular/core';

import { LessonPointer } from './lesson-pointer';
import type { TargetKey } from './target-key';

/**
 * Makes an element one a lesson can point at (Issue-452; decision 0066):
 * `[heatLessonTarget]="target.build(kind)"` on the button, the link or the
 * tile itself. While the element is on the page it is on the trail of any
 * lesson that names its key, and it wears the mark, the class `lesson-mark`
 * of `primitives.css`, while the pointer says it is the one marked. A
 * control that cannot be pressed now says so with `lessonTargetReady`, the
 * opposite of its `disabled`, and is then not pointed at. A null key makes
 * the element no target, for one of a list that is not the one to point at.
 * The mark says nothing to a screen reader: the lesson's line, a live region,
 * names the action in words (`LessonLine`). On a page that provides no
 * pointer the element is no target, whatever its key.
 */
@Directive({
  selector: '[heatLessonTarget]',
  host: { '[class.lesson-mark]': 'marked()' },
})
export class LessonTarget {
  private readonly pointer = inject(LessonPointer, { optional: true });

  /** What the element answers to, from `TARGET`; null for no target. */
  readonly heatLessonTarget = input.required<TargetKey | null>();
  /** Whether the element can be pressed now. */
  readonly lessonTargetReady = input(true);

  /** The key while the element counts as on the trail. */
  private readonly key = computed(() => (this.lessonTargetReady() ? this.heatLessonTarget() : null));
  protected readonly marked = computed(() => this.key() !== null && this.pointer?.marked() === this.key());

  constructor() {
    // The element tells the pointer it is here under its key, and takes that back when the key changes and when it leaves the page.
    effect((onCleanup) => {
      const key = this.key();
      const pointer = this.pointer;
      if (key === null || pointer === null) return;
      untracked(() => {
        pointer.enter(key);
      });
      onCleanup(() => {
        pointer.leave(key);
      });
    });
  }
}
