import { signal } from '@angular/core';

import type { LessonEvent, LessonId } from '../lessons/catalog';
import { Lessons, type Prompting } from '../lessons/lessons';

/**
 * The lessons in place of the real ones, for a spec of a page that reports
 * an event or shows a prompt: what the page told them it saw succeed, the
 * lesson that prompts, which a test sets and which prompts at whatever place
 * the page provides, and what the prompt's two buttons
 * asked for, each recorded.
 */
export function fakeLessons() {
  const seen: LessonEvent[] = [];
  const prompt = signal<Prompting | null>(null);
  const putAway: LessonId[] = [];
  const tips: boolean[] = [];
  const fake: Pick<Lessons, 'promptAt' | 'putAway' | 'saw' | 'setTips'> = {
    promptAt: () => prompt(),
    saw: (event) => void seen.push(event),
    putAway: (id) => void putAway.push(id),
    setTips: (on) => void tips.push(on),
  };
  return { seen, prompt, putAway, tips, provider: { provide: Lessons, useValue: fake } };
}
