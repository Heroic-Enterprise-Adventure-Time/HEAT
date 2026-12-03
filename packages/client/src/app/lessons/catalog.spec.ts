import { ADVENTURE_OUTCOMES, type FacilityKind, LOCATIONS, must } from '@heat/engine';

import type { CampView, PlayerView } from '../game';
import { fightUnderWay, partyHero } from '../testing/lesson-battle';
import { NEW_CAMP, NEW_PLAYER, newHero } from '../testing/new-player';
import { BADLY_HURT_SHARE, isSpecialist, type LessonBattle, type LessonEvent, type LessonId, LESSONS, lessonState } from './catalog';
import { NO_MARKS } from './lesson-record';
import { TARGET } from './target-key';

const lesson = (id: LessonId) => must(LESSONS.find((l) => l.id === id), id);

/** The lessons an event accomplishes, by id, in the catalog's order. */
const doneBy = (event: LessonEvent) => LESSONS.filter((l) => l.doneBy(event)).map((l) => l.id);

/** The lessons the player's data credits with no event, by id, in the catalog's order. */
const alreadyTrue = (player: PlayerView) => LESSONS.filter((l) => l.alreadyTrue?.(player)).map((l) => l.id);

describe('the lesson catalog (Issue-451; decision 0066)', () => {
  it("lists the camp's six lessons and the battle's three, in the order the Handbook shows them, Retreat before the battle's other two (Issue-453)", () => {
    expect(LESSONS.map((l) => l.title)).toEqual([
      'Recruit a hero',
      'Send a party',
      'Retreat',
      'Watch a battle',
      'Recruit a specialist',
      'Build',
      "A facility's jobs",
      'Force an action',
      'Retire a hero',
    ]);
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
    expect(doneBy({ kind: 'playback' })).toEqual(['watch-a-battle']);
    expect(doneBy({ kind: 'force' })).toEqual(['force-an-action']);
    expect(doneBy({ kind: 'retreat' })).toEqual(['retreat']);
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
    expect(sent({ ...NEW_PLAYER, camps: [{ ...NEW_CAMP, holdings: [{ material: 'pine-logs', balance: 0 }] }] })).toBe(false);
    expect(sent({ ...NEW_PLAYER, camps: [{ ...NEW_CAMP, holdings: [{ material: 'pine-logs', balance: 12 }] }] })).toBe(true);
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

  it('credits no player with a job of a facility, or with a battle paused, an action forced or a retreat, which their data cannot show', () => {
    expect(lesson('a-facilitys-jobs').alreadyTrue).toBeNull();
    expect(lesson('watch-a-battle').alreadyTrue).toBeNull();
    expect(lesson('force-an-action').alreadyTrue).toBeNull();
    expect(lesson('retreat').alreadyTrue).toBeNull();
  });
});

describe("a lesson's prompt (Issue-452)", () => {
  /** A player whose one camp is Millbrook as given, with these changes, and these heroes. */
  const playerAt = (camp: Partial<CampView>, heroes: PlayerView['heroes'] = []): PlayerView => ({ ...NEW_PLAYER, camps: [{ ...NEW_CAMP, ...camp }], heroes });
  /** What a lesson says and points at for a player looking at their first camp, or null while it is not relevant. */
  const prompt = (id: LessonId, player: PlayerView) => lesson(id).prompt({ player, camp: must(player.camps[0], 'the camp'), battle: null });
  /** One living villager at the camp, as the camp counts it. */
  const ONE_ALIVE = { activeHeroes: 1, livingHeroes: 1 };
  const facilities = (levels: Partial<Record<FacilityKind, number>>) => NEW_CAMP.facilities.map((f) => ({ ...f, level: levels[f.kind] ?? f.level }));

  it('is not relevant for any lesson where the page shows no camp and no battle', () => {
    expect(LESSONS.map((l) => l.prompt({ player: NEW_PLAYER, camp: null, battle: null }))).toEqual(LESSONS.map(() => null));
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
    expect(withStock([{ material: 'pine-logs', balance: 40 }])).toEqual({
      line: 'You can recruit a lumberjack now.',
      trail: [TARGET.menu('heroes-hall'), TARGET.recruit('lumberjack')],
    });
    expect(withStock([{ material: 'copper-ore', balance: 40 }])?.line).toBe('You can recruit a fighter now.');
    // A villager is no specialist, though the stock pays for one.
    expect(withStock([{ material: 'pine-logs', balance: 20 }])).toBeNull();
    expect(withStock([])).toBeNull();
  });

  it('offers no specialist to a hall with no slot, whatever the stock', () => {
    expect(prompt('recruit-a-specialist', playerAt({ activeHeroes: 4, livingHeroes: 4, holdings: [{ material: 'pine-logs', balance: 40 }] }))).toBeNull();
  });

  it('names the first facility, in the order of the menu, that the stock can build, and points at its entry and its Build', () => {
    const withStock = (holdings: CampView['holdings']) => prompt('build', playerAt({ holdings }));
    const mine: CampView['holdings'] = [{ material: 'pine-logs', balance: 60 }, { material: 'cloth', balance: 3 }];
    expect(withStock(mine)).toEqual({ line: 'You can build the mine now.', trail: [TARGET.menu('mine'), TARGET.build('mine')] });
    // The lumber camp stands before the mine in the menu.
    expect(withStock([...mine, { material: 'copper-ore', balance: 20 }])?.line).toBe('You can build the lumber camp now.');
    expect(withStock([{ material: 'pine-logs', balance: 59 }, { material: 'cloth', balance: 3 }])).toBeNull();
    expect(withStock([])).toBeNull();
  });

  it('says upgrade of a facility that stands, and offers none that needs another built first', () => {
    const rich: CampView['holdings'] = [{ material: 'pine-logs', balance: 100 }, { material: 'copper-ore', balance: 60 }, { material: 'cloth', balance: 20 }];
    expect(prompt('build', playerAt({ holdings: [{ material: 'pine-logs', balance: 80 }, { material: 'cloth', balance: 20 }] }))).toEqual({
      line: 'You can upgrade the heroes hall now.',
      trail: [TARGET.menu('heroes-hall'), TARGET.build('heroes-hall')],
    });
    // The hall, the mine and the lumber camp are at their highest level here: the warehouse is what the stock pays for, and the caravan hub needs the warehouse's second level whatever the stock.
    const built = facilities({ 'heroes-hall': 3, warehouse: 1, mine: 2, 'lumber-camp': 2 });
    expect(prompt('build', playerAt({ holdings: rich, facilities: built }))?.line).toBe('You can upgrade the warehouse now.');
    expect(prompt('build', playerAt({ holdings: [{ material: 'pine-logs', balance: 100 }, { material: 'cloth', balance: 20 }], facilities: built }))).toBeNull();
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
      line: 'Nobody is alive and the hall is full. Retire a hero to free a slot.',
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

describe("the battle's lessons (Issue-453)", () => {
  /** What a lesson says and points at on the adventure's page, or null while it is not relevant. */
  const prompt = (id: LessonId, battle: LessonBattle) => lesson(id).prompt({ player: NEW_PLAYER, camp: null, battle });
  /** The ids of the lessons relevant to a battle, in the catalog's order. */
  const relevant = (battle: LessonBattle) => LESSONS.filter((l) => l.prompt({ player: NEW_PLAYER, camp: null, battle }) !== null).map((l) => l.id);

  it("is relevant only on the battle's page: none of the battle's lessons at a camp, and none of the camp's in a battle", () => {
    const atCamp = LESSONS.filter((l) => l.prompt({ player: NEW_PLAYER, camp: NEW_CAMP, battle: null }) !== null).map((l) => l.id);
    expect(atCamp).not.toContain('retreat');
    expect(atCamp).not.toContain('watch-a-battle');
    expect(atCamp).not.toContain('force-an-action');
    expect(relevant(fightUnderWay([partyHero('h1', 1), partyHero('h2')]))).toEqual(['retreat', 'watch-a-battle', 'force-an-action']);
  });

  it('points at the playback group for the whole run, on the road too, until it is over', () => {
    expect(prompt('watch-a-battle', fightUnderWay([partyHero('h1')], { stageKind: 'travel', timeLimitMs: null }))).toEqual({
      line: 'The battle plays itself. Pause it or speed it up.',
      trail: [TARGET.playback()],
    });
    expect(prompt('watch-a-battle', fightUnderWay([partyHero('h1')], { outcome: 'complete' }))).toBeNull();
  });

  it("points at the first standing hero's abilities in a fight, and nowhere outside one", () => {
    expect(prompt('force-an-action', fightUnderWay([partyHero('h1', 0), partyHero('h2')]))).toEqual({ line: "Pick a hero's next action.", trail: [TARGET.abilities('h2')] });
    expect(prompt('force-an-action', fightUnderWay([partyHero('h1')], { stageKind: 'gather' }))).toBeNull();
    expect(prompt('force-an-action', fightUnderWay([partyHero('h1')], { timeLimitMs: null }))).toBeNull();
    expect(prompt('force-an-action', fightUnderWay([partyHero('h1')], { outcome: 'retreat' }))).toBeNull();
  });

  it('points at Retreat in a fight where a hero is down or badly hurt, and not while the party is well or already retreating', () => {
    const badly = Math.floor(30 * BADLY_HURT_SHARE);
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly)]))).toEqual({ line: 'The party is in trouble. A retreat keeps what dropped.', trail: [TARGET.retreat()] });
    expect(prompt('retreat', fightUnderWay([partyHero('h1', 0), partyHero('h2')]))).not.toBeNull();
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly + 1)]))).toBeNull();
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly)], { order: 'retreat' }))).toBeNull();
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly)], { stageKind: 'gather' }))).toBeNull();
  });

  it('points at Retreat in a beat between fights where the party is in trouble, where a retreat is certain, and not on the road (decision 0069)', () => {
    const badly = Math.floor(30 * BADLY_HURT_SHARE);
    const beat = { stageKind: 'beat', timeLimitMs: null } as const;
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly)], beat))).toEqual({ line: 'The party is in trouble. A retreat keeps what dropped.', trail: [TARGET.retreat()] });
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly + 1)], beat))).toBeNull();
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly)], { ...beat, order: 'retreat' }))).toBeNull();
    expect(prompt('retreat', fightUnderWay([partyHero('h1', badly)], { stageKind: 'travel', timeLimitMs: null }))).toBeNull();
  });

  it('points at Retreat in no run that is over, however it ended, the party fallen included, since nothing can be ordered then (Issue-460)', () => {
    // The fight's clock left as it was, so that the outcome alone is what ends the prompt.
    for (const outcome of ADVENTURE_OUTCOMES) {
      expect(prompt('retreat', fightUnderWay([partyHero('h1', 0), partyHero('h2', 4)], { outcome }))).toBeNull();
    }
    // The wipe itself: every hero down and the run lost.
    expect(prompt('retreat', fightUnderWay([partyHero('h1', 0), partyHero('h2', 0)], { outcome: 'defeat' }))).toBeNull();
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
