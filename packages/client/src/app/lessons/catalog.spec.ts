import { LOCATIONS, must } from '@heat/engine';

import type { PlayerView } from '../game';
import { NEW_CAMP, NEW_PLAYER, newHero } from '../testing/new-player';
import { isSpecialist, type LessonEvent, type LessonId, LESSONS, lessonState } from './catalog';
import { NO_MARKS } from './lesson-record';

const lesson = (id: LessonId) => must(LESSONS.find((l) => l.id === id), id);

/** The lessons an event accomplishes, by id, in the catalog's order. */
const doneBy = (event: LessonEvent) => LESSONS.filter((l) => l.doneBy(event)).map((l) => l.id);

/** The lessons the player's data credits with no event, by id, in the catalog's order. */
const alreadyTrue = (player: PlayerView) => LESSONS.filter((l) => l.alreadyTrue?.(player)).map((l) => l.id);

describe('the lesson catalog (Issue-451; decision 0066)', () => {
  it("lists the camp's six lessons, in the order the Handbook shows them", () => {
    expect(LESSONS.map((l) => l.title)).toEqual(['Recruit a hero', 'Send a party', 'Recruit a specialist', 'Build', "A facility's jobs", 'Retire a hero']);
  });

  it('gives each lesson an id of its own', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
  });

  it('takes the villager for the one hero a hall gives for nothing, and every other unit type a location recruits for a specialist', () => {
    const recruited = LOCATIONS.flatMap((at) => at.recruits).map((recruit) => recruit.unitType);
    expect(recruited.filter((unitType) => !isSpecialist(unitType))).toEqual(['villager']);
    expect(isSpecialist('a-unit-type-a-newer-deploy-sends')).toBe(true);
  });

  it('says which lessons each event accomplishes', () => {
    expect(doneBy({ kind: 'recruit', unitType: 'villager' })).toEqual(['recruit-a-hero']);
    expect(doneBy({ kind: 'recruit', unitType: 'fighter' })).toEqual(['recruit-a-hero', 'recruit-a-specialist']);
    expect(doneBy({ kind: 'start', facility: undefined })).toEqual(['send-a-party']);
    expect(doneBy({ kind: 'start', facility: 'mine' })).toEqual(['send-a-party', 'a-facilitys-jobs']);
    expect(doneBy({ kind: 'build' })).toEqual(['build']);
    expect(doneBy({ kind: 'retire' })).toEqual(['retire-a-hero']);
  });

  it('credits a player who has just joined with nothing', () => {
    expect(alreadyTrue(NEW_PLAYER)).toEqual([]);
  });

  it('credits a recruit from any hero the player has had, living, dead or retired', () => {
    expect(alreadyTrue({ ...NEW_PLAYER, heroes: [newHero()] })).toEqual(['recruit-a-hero']);
    expect(alreadyTrue({ ...NEW_PLAYER, heroes: [newHero({ status: 'DEAD' })] })).toEqual(['recruit-a-hero']);
    expect(alreadyTrue({ ...NEW_PLAYER, heroes: [newHero({ status: 'RETIRED', retiredAt: '2026-10-21T12:00:00.000Z' })] })).toEqual(['recruit-a-hero', 'retire-a-hero']);
  });

  it('credits a party sent from XP, a level, a holding, an unlock or an open adventure, each alone', () => {
    const sent = (player: PlayerView) => alreadyTrue(player).includes('send-a-party');
    expect(sent({ ...NEW_PLAYER, heroes: [newHero()] })).toBe(false);
    expect(sent({ ...NEW_PLAYER, heroes: [newHero({ xp: 5 })] })).toBe(true);
    expect(sent({ ...NEW_PLAYER, heroes: [newHero({ level: 2 })] })).toBe(true);
    expect(sent({ ...NEW_PLAYER, camps: [{ ...NEW_CAMP, holdings: [{ material: 'timber', balance: 0 }] }] })).toBe(false);
    expect(sent({ ...NEW_PLAYER, camps: [{ ...NEW_CAMP, holdings: [{ material: 'timber', balance: 12 }] }] })).toBe(true);
    expect(sent({ ...NEW_PLAYER, unlocks: [{ unlock: 'road-to-highcrag', adventureId: 'a0' }] })).toBe(true);
    expect(sent({ ...NEW_PLAYER, openAdventure: {} as PlayerView['openAdventure'] })).toBe(true);
  });

  it('does not credit a specialist to a player whose villager died and who took the free one after it', () => {
    const two = { ...NEW_PLAYER, heroes: [newHero({ status: 'DEAD' }), newHero({ id: 'h2' })] };
    expect(alreadyTrue(two)).toEqual(['recruit-a-hero']);
    expect(alreadyTrue({ ...two, heroes: [...two.heroes, newHero({ id: 'h3', unitType: 'fighter' })] })).toEqual(['recruit-a-hero', 'recruit-a-specialist']);
  });

  it('credits a build from a facility above the level a camp is given it at, at any camp', () => {
    const built = (facilities: PlayerView['camps'][number]['facilities']) =>
      alreadyTrue({ ...NEW_PLAYER, camps: [NEW_CAMP, { ...NEW_CAMP, location: 'highcrag', facilities }] }).includes('build');
    expect(built(NEW_CAMP.facilities)).toBe(false);
    expect(built([{ kind: 'mine', level: 1 }])).toBe(true);
    expect(built([{ kind: 'heroes-hall', level: 2 }])).toBe(true);
    expect(built([{ kind: 'warehouse', level: 1 }])).toBe(false);
  });

  it('credits no player with a job of a facility, which their data cannot show', () => {
    expect(lesson('a-facilitys-jobs').alreadyTrue).toBeNull();
  });
});

describe("a lesson's state", () => {
  const recruit = lesson('recruit-a-hero');
  const veteran = { ...NEW_PLAYER, heroes: [newHero()] };

  it('is not yet, for a lesson nothing is known of and nothing credits', () => {
    expect(lessonState(recruit, undefined, NEW_PLAYER)).toBe('not-yet');
    expect(lessonState(recruit, NO_MARKS, NEW_PLAYER)).toBe('not-yet');
  });

  it("is done when its event was seen, whatever the player's data shows", () => {
    expect(lessonState(recruit, { ...NO_MARKS, seen: true }, NEW_PLAYER)).toBe('done');
    expect(lessonState(recruit, { seen: true, putAway: true, reset: true }, NEW_PLAYER)).toBe('done');
  });

  it("is done when the player's data shows it already, with no event", () => {
    expect(lessonState(recruit, undefined, veteran)).toBe('done');
    expect(lessonState(recruit, { ...NO_MARKS, putAway: true }, veteran)).toBe('done');
  });

  it("is not yet once it was reset, though the player's data still shows it", () => {
    expect(lessonState(recruit, { ...NO_MARKS, reset: true }, veteran)).toBe('not-yet');
  });

  it('is put away, and not done, when its prompt was dismissed by hand', () => {
    expect(lessonState(recruit, { ...NO_MARKS, putAway: true }, NEW_PLAYER)).toBe('put-away');
    expect(lessonState(recruit, { seen: false, putAway: true, reset: true }, veteran)).toBe('put-away');
  });
});
