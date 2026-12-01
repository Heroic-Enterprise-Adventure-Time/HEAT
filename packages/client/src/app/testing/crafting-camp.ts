import { computed, type EnvironmentProviders, type Provider, signal } from '@angular/core';

import type { FacilityKind } from '@heat/engine';

import { BATTLE_SCENE_FACTORY } from '../adventure/battle-view';
import { routes } from '../app.routes';
import { CAMP_SCENE_FACTORY, FORGE_SCENE_FACTORY } from '../camp/camp';
import { FRAME_LOOP } from '../frame-loop';
import { type CampView, type CraftView, Game, type HeroView, type RecipeOffer, recipeOffers } from '../game';
import type { Refusal } from '../hub';
import { Session } from '../session';
import { CARAVAN_ORIGIN } from './caravan-camps';
import { fakeCampScene, fakeForgeScene } from './fake-camp-scene';
import { fakeIcons } from './fake-icons';
import { fakeSession, PLAYER } from './fake-session';
import { testLayoutSizes } from './layout-sizes';
import { renderAt } from './render-at';

/**
 * A camp that crafts, for the specs of a facility's recipes and of a
 * recipe's mini game (Issue-490, Issue-491): Millbrook with a forge, its
 * heroes, and a game whose craft records what it was sent.
 */

function hero(id: string, name: string, unitType: string): HeroView {
  return { id, name, unitType, spriteSet: `${unitType}-01`, location: 'millbrook', recruitedAt: '2026-10-20T07:00:00.000Z', level: 2, xp: 30, status: 'ALIVE', retiredAt: null };
}

/** Two miners, who smelt, and a villager between them, who does not. */
export const BRAM = hero('h1', 'Bram', 'miner');
export const WREN = hero('h2', 'Wren', 'villager');
export const CORA = hero('h3', 'Cora', 'miner');

/** Millbrook with its forge at the level given, holding this much copper ore and this many copper ingots, in a warehouse of 200. */
export function forgeCamp(forge: number, ore: number, ingots = 0): CampView {
  return {
    ...CARAVAN_ORIGIN,
    holdings: [
      { material: 'copper-ore', balance: ore },
      { material: 'copper-ingots', balance: ingots },
    ],
    facilities: CARAVAN_ORIGIN.facilities.map((f) => (f.kind === 'forge' ? { ...f, level: forge } : f)),
  };
}

/** What the fake's hub does with a craft beyond making it: the tier it plays the log to, and what its rolls add and lose. */
export interface FakeRolls {
  readonly tier: string;
  readonly bonus: number;
  readonly lost: number;
}

/**
 * A game at Millbrook with the camp and heroes given, and a craft that
 * records what it was sent and answers as the test says: by default as the
 * hub does for a craft nobody played, 5 copper ore for each copper ingot at
 * the standard tier, with the camp then read again.
 */
export function fakeCraftingGame(start: CampView, heroes: readonly HeroView[] = [BRAM, WREN, CORA]) {
  const camp = signal(start);
  const offered = signal<readonly RecipeOffer[] | null>(null);
  const fake = {
    heroesHere: signal(heroes),
    livingHere: signal(heroes),
    retiredHere: signal([]),
    onTheWay: signal([]),
    seenHere: signal([]),
    camp,
    recruits: signal([]),
    upgrade: () => null,
    /** An offer a test hands the panel in place of the engine's, or null for the engine's. */
    offered,
    recipes: (kind: FacilityKind): readonly RecipeOffer[] => offered() ?? recipeOffers(camp(), kind, heroes, new Set()),
    location: signal('millbrook'),
    player: computed(() => ({ id: 'p1', camps: [camp()], heroes, openAdventure: null, unlocks: [] })),
    adventure: signal(null),
    settled: signal(null),
    crafting: signal(false),
    error: signal<string | null>(null),
    recentAdventuresAt: () => Promise.resolve([]),
    replaysOf: () => Promise.resolve([]),
    crafted: [] as { recipe: string; heroId: string; count: number; requestId: string; inputLog: readonly number[] }[],
    /** What the next craft answers in place of crafting: a refusal or a failure thrown, as the hub's would be, or 'never', for a hub that has not answered yet. */
    answer: null as Refusal | Error | 'never' | null,
    /** The tier the hub plays the next craft's log to, and what its rolls do. */
    rolls: { tier: 'standard', bonus: 0, lost: 0 } as FakeRolls,
    craft: (recipe: string, heroId: string, count: number, requestId: string, inputLog: readonly number[]): Promise<CraftView> => {
      fake.crafted.push({ recipe, heroId, count, requestId, inputLog: [...inputLog] });
      if (fake.answer === 'never') return new Promise<never>(() => undefined);
      if (fake.answer) return Promise.reject(fake.answer);
      const amount = count + fake.rolls.bonus;
      const made = { 'copper-ore': -5 * count, 'copper-ingots': amount } as Readonly<Record<string, number>>;
      camp.update((c) => ({ ...c, holdings: c.holdings.map((h) => ({ ...h, balance: h.balance + (made[h.material] ?? 0) })) }));
      return Promise.resolve({ id: requestId, made: { material: 'copper-ingots', amount }, ...fake.rolls });
    },
  };
  return fake;
}

/**
 * Renders an address under Millbrook's camp, `forge` or
 * `forge/recipes/smelt-copper?hero=h1`, with the fake game. A spec that
 * steps frames provides its own loop after the still one here, and one that
 * reads what the forge's scene was shown provides its own fake of that.
 */
export function renderCrafting(game: ReturnType<typeof fakeCraftingGame>, path = 'forge', providers: (Provider | EnvironmentProviders)[] = []) {
  return renderAt(`/camp/millbrook/${path}`, routes, [
    { provide: Game, useValue: game },
    { provide: Session, useValue: fakeSession(PLAYER) },
    { provide: FRAME_LOOP, useValue: () => () => undefined },
    { provide: BATTLE_SCENE_FACTORY, useValue: async () => Promise.reject(new Error('no WebGL in jsdom')) },
    { provide: CAMP_SCENE_FACTORY, useValue: fakeCampScene },
    { provide: FORGE_SCENE_FACTORY, useValue: fakeForgeScene().factory },
    fakeIcons,
    testLayoutSizes,
    ...providers,
  ]);
}
