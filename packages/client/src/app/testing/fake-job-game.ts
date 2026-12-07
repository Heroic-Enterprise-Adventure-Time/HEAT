import { computed, signal } from '@angular/core';

import type { AdventureView, CampView, CaravanStart, HeroView } from '../game';
import type { Refusal } from '../hub';

/** A living fighter at Millbrook, for a job's page to pick. */
export function jobHero(id: string, name: string): HeroView {
  return { id, name, unitType: 'fighter', spriteSet: 'fighter-02', location: 'millbrook', recruitedAt: '2026-10-20T07:00:00.000Z', level: 2, xp: 30, status: 'ALIVE', retiredAt: null };
}

/**
 * A game for the specs of a job's page: the player at the first camp given,
 * with these heroes there, and a start that records what it was sent and
 * answers as the test says, a refusal or a start that never settles. `camp`
 * can be set, as a reload after a refusal reads the camp again, and the
 * player's camps follow it.
 */
export function fakeJobGame(heroes: readonly HeroView[], camps: readonly [CampView, ...CampView[]], answer: () => Refusal | null = () => null) {
  const open = signal<AdventureView | null>(null);
  const camp = signal(camps[0]);
  const fake = {
    heroesHere: signal(heroes),
    livingHere: signal(heroes),
    retiredHere: signal([]),
    onTheWay: signal([]),
    seenHere: signal([]),
    camp,
    recruits: signal([]),
    upgrade: () => null,
    recipes: () => [],
    location: signal(camps[0].location),
    player: computed(() => ({ id: 'p1', camps: camps.map((c) => (c.location === camp().location ? camp() : c)), heroes, openAdventure: open(), unlocks: [] })),
    adventure: open,
    settled: signal(null),
    error: signal<string | null>(null),
    recentAdventuresAt: () => Promise.resolve([]),
    replaysOf: () => Promise.resolve([]),
    started: [] as { jobId: string; heroIds: readonly string[]; caravan: CaravanStart | undefined; items: CaravanStart['cargo'] | undefined }[],
    startAdventure: (_location: string, jobId: string, heroIds: readonly string[], caravan?: CaravanStart, items?: CaravanStart['cargo']) => {
      fake.started.push({ jobId, heroIds, caravan, items });
      const refusal = answer();
      return refusal ? Promise.reject(refusal) : new Promise<never>(() => undefined);
    },
  };
  return fake;
}
