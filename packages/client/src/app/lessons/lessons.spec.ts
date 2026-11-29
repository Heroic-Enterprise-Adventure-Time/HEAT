import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { type CampView, Game, type PlayerView } from '../game';
import { fightUnderWay, partyHero } from '../testing/lesson-battle';
import { NEW_CAMP, NEW_PLAYER, newHero } from '../testing/new-player';
import { type LessonBattle, type LessonId, LESSONS, type LessonState } from './catalog';
import { LESSONS_PREFIX, loadLessonRecord, saveLessonRecord } from './lesson-record';
import { Lessons } from './lessons';
import { TARGET } from './target-key';

/** The service over a game that holds the player given, which a test changes as the hub's answers would. */
function lessonsOf(loaded: PlayerView | null) {
  const player = signal(loaded);
  // The camp on screen is the player's first, as it is at the address a player starts at.
  const camp = computed(() => player()?.camps[0] ?? null);
  TestBed.configureTestingModule({ providers: [{ provide: Game, useValue: { player, camp } }] });
  return { lessons: TestBed.inject(Lessons), player };
}

/** The lesson that prompts at the camp on screen, as the camp's page asks (Issue-453). */
const atCamp = (lessons: Lessons) => lessons.promptAt({ camp: TestBed.inject(Game).camp(), battle: null });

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

describe('the lesson that prompts (Issue-452)', () => {
  /** A player with one living villager at Millbrook, and this stock. */
  const withVillager = (holdings: CampView['holdings'] = []): PlayerView => ({
    ...NEW_PLAYER,
    camps: [{ ...NEW_CAMP, activeHeroes: 1, livingHeroes: 1, holdings }],
    heroes: [newHero()],
  });
  /** A stock that pays for a lumberjack, and for the mine. */
  const FOR_BOTH: CampView['holdings'] = [
    { material: 'timber', balance: 60 },
    { material: 'cloth', balance: 3 },
  ];

  it('prompts a player who has just joined to recruit: the lesson, its line and its trail', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(atCamp(lessons)).toEqual({
      id: 'recruit-a-hero',
      line: 'Recruit your first hero. A villager joins for nothing.',
      trail: [TARGET.menu('heroes-hall'), TARGET.recruit('villager')],
    });
  });

  it('prompts nothing until the player is read', () => {
    expect(atCamp(lessonsOf(null).lessons)).toBeNull();
  });

  it('goes when its action succeeds, and the next relevant lesson takes its place once the camp shows it', () => {
    const { lessons, player } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'recruit', unitType: 'villager' });
    // The hub has not answered with the hero yet, so nobody is there to send.
    expect(atCamp(lessons)).toBeNull();
    player.set(withVillager());
    expect(atCamp(lessons)?.id).toBe('send-a-party');
    lessons.saw({ kind: 'start', facility: undefined });
    expect(atCamp(lessons)).toBeNull();
    player.set(withVillager([{ material: 'timber', balance: 40 }]));
    expect(atCamp(lessons)?.line).toBe('You can recruit a lumberjack now.');
  });

  it("prompts one lesson at a time, the first in the catalog's order among those that are relevant", () => {
    const { lessons } = lessonsOf(withVillager(FOR_BOTH));
    expect(atCamp(lessons)?.id).toBe('recruit-a-specialist');
    lessons.saw({ kind: 'recruit', unitType: 'lumberjack' });
    expect(atCamp(lessons)?.line).toBe('You can build the mine now.');
  });

  it('does not prompt a lesson an established camp already answers, though it is relevant', () => {
    const established: PlayerView = {
      ...NEW_PLAYER,
      camps: [{ ...NEW_CAMP, activeHeroes: 2, livingHeroes: 2, holdings: FOR_BOTH, facilities: NEW_CAMP.facilities.map((f) => (f.kind === 'lumber-camp' ? { ...f, level: 1 } : f)) }],
      heroes: [newHero({ xp: 30 }), newHero({ id: 'h2', unitType: 'fighter' })],
    };
    const { lessons } = lessonsOf(established);
    // The job board, a specialist and a build are all open to this camp and all done; the player's data cannot show a facility's job.
    expect(atCamp(lessons)?.id).toBe('a-facilitys-jobs');
    lessons.saw({ kind: 'start', facility: 'lumber-camp' });
    expect(atCamp(lessons)).toBeNull();
  });

  it('puts a lesson away: the list and the record say so, the next relevant lesson prompts, and a reset brings it back', () => {
    const { lessons } = lessonsOf(withVillager(FOR_BOTH));
    lessons.putAway('recruit-a-specialist');
    expect(stateOf(lessons, 'recruit-a-specialist')).toBe('put-away');
    expect(loadLessonRecord('p1').lessons['recruit-a-specialist']).toEqual({ seen: false, putAway: true, reset: false });
    expect(atCamp(lessons)?.id).toBe('build');
    lessons.reset('recruit-a-specialist');
    expect(atCamp(lessons)?.id).toBe('recruit-a-specialist');
  });

  it('keeps a lesson done that was put away after it was seen', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    lessons.saw({ kind: 'build' });
    lessons.putAway('build');
    expect(stateOf(lessons, 'build')).toBe('done');
  });

  it('prompts nothing while the tips are off, and again once they are on', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    lessons.setTips(false);
    expect(atCamp(lessons)).toBeNull();
    lessons.setTips(true);
    expect(atCamp(lessons)?.id).toBe('recruit-a-hero');
  });

  it('stops prompting when another tab put the lesson away, or turned the tips off', () => {
    const { lessons } = lessonsOf(withVillager(FOR_BOTH));
    saveLessonRecord('p1', { version: 1, tips: true, lessons: { 'recruit-a-specialist': { seen: false, putAway: true, reset: false } } });
    anotherTabWrote(`${LESSONS_PREFIX}p1`);
    expect(atCamp(lessons)?.id).toBe('build');
    saveLessonRecord('p1', { version: 1, tips: false, lessons: {} });
    anotherTabWrote(`${LESSONS_PREFIX}p1`);
    expect(atCamp(lessons)).toBeNull();
  });
});

describe("the battle's lessons as they prompt (Issue-453)", () => {
  /** The ids of the battle's three lessons. */
  const BATTLE_LESSONS: ReadonlySet<LessonId> = new Set(['retreat', 'watch-a-battle', 'force-an-action']);
  /** The prompting lesson on the adventure's page, in this battle. */
  const atBattle = (lessons: Lessons, battle: LessonBattle) => lessons.promptAt({ camp: null, battle });

  it('prompts a player with a record of the camp lessons alone, which knows nothing of the battle, and keeps that record as it was', () => {
    saveLessonRecord('p1', { version: 1, tips: true, lessons: { 'send-a-party': { seen: true, putAway: false, reset: false } } });
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(atBattle(lessons, fightUnderWay())?.id).toBe('watch-a-battle');
    expect(loadLessonRecord('p1').lessons).toEqual({ 'send-a-party': { seen: true, putAway: false, reset: false } });
  });

  it('prompts a retreat before the others while the party is in trouble, and each in turn as it is done', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    const well = fightUnderWay();
    const hurt = fightUnderWay([partyHero('h1', 5)]);
    expect(atBattle(lessons, hurt)?.id).toBe('retreat');
    expect(atBattle(lessons, well)?.id).toBe('watch-a-battle');
    lessons.saw({ kind: 'playback' });
    expect(atBattle(lessons, well)?.id).toBe('force-an-action');
    lessons.saw({ kind: 'force' });
    expect(atBattle(lessons, well)).toBeNull();
    expect(atBattle(lessons, hurt)?.id).toBe('retreat');
    lessons.saw({ kind: 'retreat' });
    expect(atBattle(lessons, hurt)).toBeNull();
  });

  it('leaves Retreat not yet when the party falls in trouble before it is ordered, and prompts nothing once the run is over (Issue-460)', () => {
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(atBattle(lessons, fightUnderWay([partyHero('h1', 5)]))?.id).toBe('retreat');
    // The field as the wipe leaves it: the hero down, the battle's clock stopped and the run lost.
    const fallen = fightUnderWay([partyHero('h1', 0)], { timeLimitMs: null, outcome: 'defeat' });
    expect(atBattle(lessons, fallen)).toBeNull();
    expect(stateOf(lessons, 'retreat')).toBe('not-yet');
    expect(loadLessonRecord('p1').lessons).toEqual({});
  });

  it("prompts none of the battle's lessons at the camp, a hurt party or not", () => {
    // Every camp lesson is put away, so a battle lesson that prompted at the camp would show and not hide behind one.
    const campLessons = LESSONS.filter((l) => !BATTLE_LESSONS.has(l.id)).map((l) => l.id);
    saveLessonRecord('p1', { version: 1, tips: true, lessons: Object.fromEntries(campLessons.map((id) => [id, { seen: false, putAway: true, reset: false }])) });
    const { lessons } = lessonsOf(NEW_PLAYER);
    expect(atCamp(lessons)).toBeNull();
    expect(atBattle(lessons, fightUnderWay([partyHero('h1', 5)]))?.id).toBe('retreat');
  });
});
