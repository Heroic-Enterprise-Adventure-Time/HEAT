import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Game, type PlayerView } from '../game';
import { NEW_PLAYER, newHero } from '../testing/new-player';
import { type LessonId, LESSONS, type LessonState } from './catalog';
import { LESSONS_PREFIX, loadLessonRecord, saveLessonRecord } from './lesson-record';
import { Lessons } from './lessons';

/** The service over a game that holds the player given, which a test changes as the hub's answers would. */
function lessonsOf(loaded: PlayerView | null) {
  const player = signal(loaded);
  TestBed.configureTestingModule({ providers: [{ provide: Game, useValue: { player } }] });
  return { lessons: TestBed.inject(Lessons), player };
}

const stateOf = (lessons: Lessons, id: LessonId): LessonState | undefined => lessons.list().find((l) => l.id === id)?.state;

/** What the browser tells a page when another tab wrote the key, or cleared the storage, which has no key. */
const anotherTabWrote = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }));

describe('Lessons (Issue-451)', () => {
  it('lists every lesson as not yet for a player who has just joined, with the tips on', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(lessons.list().map((l) => l.state)).toEqual(LESSONS.map(() => 'not-yet'));
    expect(lessons.tips()).toBe(true);
  });

  it('lists nothing and keeps nothing until the player is read', () => {
    const { lessons } = lessonsOf(null);
    expect(lessons.list()).toEqual([]);
    expect(lessons.ready()).toBe(false);
    lessons.saw({ kind: 'build' });
    lessons.setTips(false);
    expect(lessons.tips()).toBe(true);
    expect(localStorage).toHaveLength(0);
  });

  it("credits what the player's data shows, with nothing kept in the browser", () => {
    const { lessons } = lessonsOf({ ...NEW_PLAYER, heroes: [newHero({ xp: 5 })] });
    expect(stateOf(lessons, 'recruit-a-hero')).toBe('done');
    expect(stateOf(lessons, 'send-a-party')).toBe('done');
    expect(stateOf(lessons, 'build')).toBe('not-yet');
    expect(localStorage).toHaveLength(0);
  });

  it('marks every lesson an event accomplishes done, and keeps it under the player', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'start', facility: 'mine' });
    expect(stateOf(lessons, 'send-a-party')).toBe('done');
    expect(stateOf(lessons, 'a-facilitys-jobs')).toBe('done');
    expect(stateOf(lessons, 'build')).toBe('not-yet');
    expect(loadLessonRecord('p1').lessons).toEqual({
      'send-a-party': { seen: true, putAway: false, reset: false },
      'a-facilitys-jobs': { seen: true, putAway: false, reset: false },
    });
  });

  it('returns a lesson to not yet on a reset, though the data still shows it, until its event is seen again', () => {
    const { lessons } = lessonsOf({ ...NEW_PLAYER, heroes: [newHero()] });
    lessons.saw({ kind: 'recruit', unitType: 'villager' });
    lessons.reset('recruit-a-hero');
    expect(stateOf(lessons, 'recruit-a-hero')).toBe('not-yet');
    expect(loadLessonRecord('p1').lessons['recruit-a-hero']).toEqual({ seen: false, putAway: false, reset: true });
    lessons.saw({ kind: 'recruit', unitType: 'villager' });
    expect(stateOf(lessons, 'recruit-a-hero')).toBe('done');
  });

  it('resets one lesson and leaves the others as they were', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'build' });
    lessons.saw({ kind: 'retire' });
    lessons.reset('build');
    expect(stateOf(lessons, 'build')).toBe('not-yet');
    expect(stateOf(lessons, 'retire-a-hero')).toBe('done');
  });

  it('shows a lesson the record holds as put away, and clears that on a reset', () => {
    saveLessonRecord('p1', { version: 1, tips: true, lessons: { build: { seen: false, putAway: true, reset: false } } });
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(stateOf(lessons, 'build')).toBe('put-away');
    lessons.reset('build');
    expect(stateOf(lessons, 'build')).toBe('not-yet');
  });

  it('turns the tips off and on, kept in the browser, and changes nothing of what was accomplished', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'build' });
    lessons.setTips(false);
    expect(lessons.tips()).toBe(false);
    expect(loadLessonRecord('p1').tips).toBe(false);
    expect(stateOf(lessons, 'build')).toBe('done');
    lessons.setTips(true);
    expect(loadLessonRecord('p1').tips).toBe(true);
  });

  it('reads what the browser kept for the player, a reload later', () => {
    saveLessonRecord('p1', { version: 1, tips: false, lessons: { build: { seen: true, putAway: false, reset: false } } });
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(lessons.tips()).toBe(false);
    expect(stateOf(lessons, 'build')).toBe('done');
  });

  it('gives a second player in the same browser a record of their own', () => {
    const { lessons, player } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'build' });
    lessons.setTips(false);

    player.set({ ...NEW_PLAYER, id: 'p2' });
    expect(stateOf(lessons, 'build')).toBe('not-yet');
    expect(lessons.tips()).toBe(true);
    lessons.saw({ kind: 'retire' });
    expect(loadLessonRecord('p2').lessons).toEqual({ 'retire-a-hero': { seen: true, putAway: false, reset: false } });

    player.set(NEW_PLAYER);
    expect(stateOf(lessons, 'build')).toBe('done');
    expect(stateOf(lessons, 'retire-a-hero')).toBe('not-yet');
    expect(lessons.tips()).toBe(false);
  });

  it('keeps its record as the hub answers the same player again', () => {
    const { lessons, player } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'build' });
    localStorage.removeItem(`${LESSONS_PREFIX}p1`);
    player.set({ ...NEW_PLAYER, heroes: [newHero()] });
    expect(stateOf(lessons, 'build')).toBe('done');
  });

  it('keeps what another tab wrote since this page read the record', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    saveLessonRecord('p1', { version: 1, tips: false, lessons: { build: { seen: true, putAway: false, reset: false } } });
    lessons.saw({ kind: 'retire' });
    expect(loadLessonRecord('p1')).toEqual({
      version: 1,
      tips: false,
      lessons: { build: { seen: true, putAway: false, reset: false }, 'retire-a-hero': { seen: true, putAway: false, reset: false } },
    });
    expect(stateOf(lessons, 'build')).toBe('done');
    expect(lessons.tips()).toBe(false);
  });

  it('marks a lesson done again when another tab reset it, though this page had seen it', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'build' });
    saveLessonRecord('p1', { version: 1, tips: true, lessons: { build: { seen: false, putAway: false, reset: true } } });
    lessons.saw({ kind: 'build' });
    expect(loadLessonRecord('p1').lessons).toEqual({ build: { seen: true, putAway: false, reset: true } });
  });

  it('shows what another tab wrote as the browser says so, with no write or reload of its own', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(stateOf(lessons, 'build')).toBe('not-yet');
    saveLessonRecord('p1', { version: 1, tips: false, lessons: { build: { seen: true, putAway: false, reset: false } } });
    expect(stateOf(lessons, 'build')).toBe('not-yet');
    anotherTabWrote(`${LESSONS_PREFIX}p1`);
    expect(stateOf(lessons, 'build')).toBe('done');
    expect(lessons.tips()).toBe(false);
  });

  it('reads again when another tab cleared the storage, and not for a key that is not the player\'s record', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'build' });
    localStorage.clear();
    anotherTabWrote(`${LESSONS_PREFIX}p2`);
    anotherTabWrote('something.else');
    expect(stateOf(lessons, 'build')).toBe('done');
    anotherTabWrote(null);
    expect(stateOf(lessons, 'build')).toBe('not-yet');
  });

  it('hears nothing of another tab until the player is read', () => {
    const { lessons, player } = lessonsOf(null);
    anotherTabWrote(null);
    expect(lessons.list()).toEqual([]);
    player.set(NEW_PLAYER);
    expect(lessons.list()).toHaveLength(LESSONS.length);
  });

  it('reads a record that is not one as empty, and writes over it', () => {
    localStorage.setItem(`${LESSONS_PREFIX}p1`, '{not json');
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(stateOf(lessons, 'build')).toBe('not-yet');
    lessons.saw({ kind: 'build' });
    expect(loadLessonRecord('p1').lessons).toEqual({ build: { seen: true, putAway: false, reset: false } });
  });
});
