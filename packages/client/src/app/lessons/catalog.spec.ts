import { type FacilityKind, LOCATIONS, must } from '@heat/engine';

import type { CampView, PlayerView } from '../game';
import { NEW_CAMP, NEW_PLAYER, newHero } from '../testing/new-player';
import { isSpecialist, type LessonEvent, type LessonId, LESSONS, lessonState } from './catalog';
import { NO_MARKS } from './lesson-record';
import { TARGET } from './target-key';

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

describe("a lesson's prompt (Issue-452)", () => {
  /** A player whose one camp is Millbrook as given, with these changes, and these heroes. */
  const playerAt = (camp: Partial<CampView>, heroes: PlayerView['heroes'] = []): PlayerView => ({ ...NEW_PLAYER, camps: [{ ...NEW_CAMP, ...camp }], heroes });
  /** What a lesson says and points at for a player looking at their first camp, or null while it is not relevant. */
  const prompt = (id: LessonId, player: PlayerView) => lesson(id).prompt({ player, camp: must(player.camps[0], 'the camp') });
  /** One living villager at the camp, as the camp counts it. */
  const ONE_ALIVE = { activeHeroes: 1, livingHeroes: 1 };
  const facilities = (levels: Partial<Record<FacilityKind, number>>) => NEW_CAMP.facilities.map((f) => ({ ...f, level: levels[f.kind] ?? f.level }));

  it('is not relevant for any lesson where the page shows no camp', () => {
    expect(LESSONS.map((l) => l.prompt({ player: NEW_PLAYER, camp: null }))).toEqual(LESSONS.map(() => null));
  });

  it('points an empty camp at the hall and then at the hero it gives for nothing, named in its line', () => {
    expect(prompt('recruit-a-hero', NEW_PLAYER)).toEqual({
      line: 'Recruit your first hero. A villager joins for nothing.',
      trail: [TARGET.menu('heroes-hall'), TARGET.recruit('villager')],
    });
  });

  it('does not offer the free hero where somebody is alive, where the hall has no slot, or where the location gives nobody for nothing', () => {
    expect(prompt('recruit-a-hero', playerAt(ONE_ALIVE))).toBeNull();
    expect(prompt('recruit-a-hero', playerAt({ activeHeroes: 4, livingHeroes: 0 }))).toBeNull();
    expect(prompt('recruit-a-hero', playerAt({ location: 'highcrag' }))).toBeNull();
  });

  it("points a camp with a living hero at the board, its first job, a hero and Depart", () => {
    expect(prompt('send-a-party', playerAt(ONE_ALIVE, [newHero()]))).toEqual({
      line: 'Send a hero on a job.',
      trail: [TARGET.menu('job-board'), TARGET.job('pick-up-sticks'), TARGET.party('job-board', 'pick-up-sticks'), TARGET.depart('job-board', 'pick-up-sticks')],
    });
  });

  it('sends no party while nobody is alive at the camp or an adventure is open', () => {
    expect(prompt('send-a-party', NEW_PLAYER)).toBeNull();
    expect(prompt('send-a-party', playerAt({}, [newHero({ status: 'DEAD' })]))).toBeNull();
    expect(prompt('send-a-party', playerAt({}, [newHero({ location: 'highcrag' })]))).toBeNull();
    expect(prompt('send-a-party', { ...playerAt(ONE_ALIVE, [newHero()]), openAdventure: {} as PlayerView['openAdventure'] })).toBeNull();
  });

  it('names the first specialist the stock pays for, in the order the hall lists them, and points at its Recruit', () => {
    const withStock = (holdings: CampView['holdings']) => prompt('recruit-a-specialist', playerAt({ ...ONE_ALIVE, holdings }, [newHero()]));
    expect(withStock([{ material: 'timber', balance: 40 }])).toEqual({
      line: 'You can recruit a lumberjack now.',
      trail: [TARGET.menu('heroes-hall'), TARGET.recruit('lumberjack')],
    });
    expect(withStock([{ material: 'ore', balance: 40 }])?.line).toBe('You can recruit a fighter now.');
    // A villager is no specialist, though the stock pays for one.
    expect(withStock([{ material: 'timber', balance: 20 }])).toBeNull();
    expect(withStock([])).toBeNull();
  });

  it('offers no specialist to a hall with no slot, whatever the stock', () => {
    expect(prompt('recruit-a-specialist', playerAt({ activeHeroes: 4, livingHeroes: 4, holdings: [{ material: 'timber', balance: 40 }] }))).toBeNull();
  });

  it('names the first facility, in the order of the menu, that the stock can build, and points at its entry and its Build', () => {
    const withStock = (holdings: CampView['holdings']) => prompt('build', playerAt({ holdings }));
    const mine: CampView['holdings'] = [{ material: 'timber', balance: 60 }, { material: 'cloth', balance: 3 }];
    expect(withStock(mine)).toEqual({ line: 'You can build the mine now.', trail: [TARGET.menu('mine'), TARGET.build('mine')] });
    // The lumber camp stands before the mine in the menu.
    expect(withStock([...mine, { material: 'ore', balance: 20 }])?.line).toBe('You can build the lumber camp now.');
    expect(withStock([{ material: 'timber', balance: 59 }, { material: 'cloth', balance: 3 }])).toBeNull();
    expect(withStock([])).toBeNull();
  });

  it('says upgrade of a facility that stands, and offers none that needs another built first', () => {
    const rich: CampView['holdings'] = [{ material: 'timber', balance: 100 }, { material: 'ore', balance: 60 }, { material: 'cloth', balance: 20 }];
    expect(prompt('build', playerAt({ holdings: [{ material: 'timber', balance: 80 }, { material: 'cloth', balance: 20 }] }))).toEqual({
      line: 'You can upgrade the heroes hall now.',
      trail: [TARGET.menu('heroes-hall'), TARGET.build('heroes-hall')],
    });
    // The hall, the mine and the lumber camp are at their highest level here: the warehouse is what the stock pays for, and the caravan hub needs the warehouse's second level whatever the stock.
    const built = facilities({ 'heroes-hall': 3, warehouse: 1, mine: 2, 'lumber-camp': 2 });
    expect(prompt('build', playerAt({ holdings: rich, facilities: built }))?.line).toBe('You can upgrade the warehouse now.');
    expect(prompt('build', playerAt({ holdings: [{ material: 'timber', balance: 100 }, { material: 'cloth', balance: 20 }], facilities: built }))).toBeNull();
  });

  it("points at the first facility standing that posts a job a party could start, its first job, a hero and Depart", () => {
    const withMine = playerAt({ ...ONE_ALIVE, facilities: facilities({ mine: 1 }) }, [newHero()]);
    expect(prompt('a-facilitys-jobs', withMine)).toEqual({
      line: 'The mine posts jobs of its own.',
      trail: [TARGET.menu('mine'), TARGET.job('ore-from-the-hill'), TARGET.party('mine', 'ore-from-the-hill'), TARGET.depart('mine', 'ore-from-the-hill')],
    });
    const withBoth = playerAt({ ...ONE_ALIVE, facilities: facilities({ mine: 1, 'lumber-camp': 1 }) }, [newHero()]);
    expect(prompt('a-facilitys-jobs', withBoth)?.line).toBe('The lumber camp posts jobs of its own.');
  });

  it("says nothing of a facility's jobs while none that posts any stands, nobody is alive, or an adventure is open", () => {
    expect(prompt('a-facilitys-jobs', playerAt(ONE_ALIVE, [newHero()]))).toBeNull();
    expect(prompt('a-facilitys-jobs', playerAt({ facilities: facilities({ mine: 1 }) }))).toBeNull();
    const away = { ...playerAt({ ...ONE_ALIVE, facilities: facilities({ mine: 1 }) }, [newHero()]), openAdventure: {} as PlayerView['openAdventure'] };
    expect(prompt('a-facilitys-jobs', away)).toBeNull();
  });

  it('points a camp whose hall is full of the dead at the hall, one of the dead and its Retire', () => {
    const dead = ['h1', 'h2', 'h3', 'h4'].map((id) => newHero({ id, status: 'DEAD' }));
    expect(prompt('retire-a-hero', playerAt({ activeHeroes: 4, livingHeroes: 0 }, dead))).toEqual({
      line: 'Nobody is left. Retire a hero to make room.',
      trail: [TARGET.menu('heroes-hall'), TARGET.hero('h1'), TARGET.retire('h1')],
    });
  });

  it('asks nobody to retire while somebody is alive, the hall has a slot, or the location gives nobody for nothing', () => {
    const dead = ['h1', 'h2', 'h3', 'h4'].map((id) => newHero({ id, status: 'DEAD' }));
    expect(prompt('retire-a-hero', playerAt({ activeHeroes: 4, livingHeroes: 1 }, [...dead.slice(1), newHero()]))).toBeNull();
    expect(prompt('retire-a-hero', playerAt({ activeHeroes: 3, livingHeroes: 0 }, dead.slice(1)))).toBeNull();
    const atHighcrag = dead.map((hero) => ({ ...hero, location: 'highcrag' }));
    expect(prompt('retire-a-hero', playerAt({ location: 'highcrag', activeHeroes: 4, livingHeroes: 0 }, atHighcrag))).toBeNull();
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
