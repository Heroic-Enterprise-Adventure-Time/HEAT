import type { LessonEvent } from '../lessons/catalog';
import { Lessons } from '../lessons/lessons';

/** The lessons with what the page told them it saw succeed recorded, in place of the real ones, for a spec of a component that reports an event. */
export function fakeLessons() {
  const seen: LessonEvent[] = [];
  return { seen, provider: { provide: Lessons, useValue: { saw: (event: LessonEvent) => void seen.push(event) } } };
}
