import type { CampView, HeroView, PlayerView } from '../game';

/** Millbrook as a profile is made with it: the hall and the warehouse at the level every camp is given, nothing built, nobody there and nothing held. */
export const NEW_CAMP: CampView = {
  location: 'millbrook',
  name: 'Millbrook',
  hallLevel: 1,
  heroCapacity: 4,
  activeHeroes: 0,
  livingHeroes: 0,
  warehouseLevel: 1,
  resourceCapacity: 100,
  holdings: [],
  facilities: [
    { kind: 'heroes-hall', level: 1 },
    { kind: 'warehouse', level: 1 },
    { kind: 'mine', level: 0 },
    { kind: 'lumber-camp', level: 0 },
    { kind: 'caravan-hub', level: 0 },
    { kind: 'forge', level: 0 },
    { kind: 'smithy', level: 0 },
  ],
};

/** A player who has just joined and done nothing: the one camp, no hero, no unlock and no adventure. */
export const NEW_PLAYER: PlayerView = { id: 'p1', camps: [NEW_CAMP], heroes: [], unlocks: [], openAdventure: null };

/** A villager just recruited at Millbrook, with what a test changes of it. */
export function newHero(changes: Partial<HeroView> = {}): HeroView {
  return {
    id: 'h1',
    name: 'Wren',
    unitType: 'villager',
    spriteSet: 'villager-01',
    location: 'millbrook',
    recruitedAt: '2026-10-20T07:00:00.000Z',
    level: 1,
    xp: 0,
    status: 'ALIVE',
    retiredAt: null,
    ...changes,
  };
}
