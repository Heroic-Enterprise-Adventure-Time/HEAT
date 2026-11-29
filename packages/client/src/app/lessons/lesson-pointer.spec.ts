import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { fakeLessons } from '../testing/fake-lessons';
import { LESSON_PLACE, LessonPointer } from './lesson-pointer';
import { TARGET } from './target-key';

const MENU = TARGET.menu('mine');
const BUILD = TARGET.build('mine');

/** The pointer over lessons whose prompt a test sets, here already pointing at the mine's entry and then its Build. */
function pointerOf() {
  const lessons = fakeLessons();
  TestBed.configureTestingModule({ providers: [lessons.provider, { provide: LESSON_PLACE, useValue: signal({ camp: null, battle: null }) }, LessonPointer] });
  lessons.prompt.set({ id: 'build', line: 'You can build the mine now.', trail: [MENU, BUILD] });
  return { pointer: TestBed.inject(LessonPointer), lessons };
}

describe('LessonPointer (Issue-452)', () => {
  it('marks nothing while none of the trail is on the page', () => {
    const { pointer } = pointerOf();
    expect(pointer.marked()).toBeNull();
    pointer.enter(TARGET.build('lumber-camp'));
    expect(pointer.marked()).toBeNull();
  });

  it('marks the furthest target of the trail that is on the page, and falls back as it leaves', () => {
    const { pointer } = pointerOf();
    pointer.enter(MENU);
    expect(pointer.marked()).toBe(MENU);
    pointer.enter(BUILD);
    expect(pointer.marked()).toBe(BUILD);
    pointer.leave(BUILD);
    expect(pointer.marked()).toBe(MENU);
  });

  it('keeps a target on the page while any element still answers to it', () => {
    const { pointer } = pointerOf();
    pointer.enter(BUILD);
    pointer.enter(BUILD);
    pointer.leave(BUILD);
    expect(pointer.marked()).toBe(BUILD);
    pointer.leave(BUILD);
    expect(pointer.marked()).toBeNull();
  });

  it('follows the lesson that prompts, and marks nothing when none does', () => {
    const { pointer, lessons } = pointerOf();
    pointer.enter(MENU);
    pointer.enter(TARGET.menu('heroes-hall'));
    lessons.prompt.set({ id: 'recruit-a-hero', line: 'Recruit your first hero.', trail: [TARGET.menu('heroes-hall'), TARGET.recruit('villager')] });
    expect(pointer.marked()).toBe(TARGET.menu('heroes-hall'));
    lessons.prompt.set(null);
    expect(pointer.marked()).toBeNull();
  });
});
