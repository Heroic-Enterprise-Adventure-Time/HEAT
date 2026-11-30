import { computed, signal } from '@angular/core';
import { waitFor, within } from '@testing-library/angular/zoneless';

import { type FacilityKind, must } from '@heat/engine';

import { BATTLE_SCENE_FACTORY } from '../../adventure/battle-view';
import { routes } from '../../app.routes';
import { FRAME_LOOP } from '../../frame-loop';
import { type CampView, Game, type HeroView, type MadeView, type RecipeOffer, recipeOffers } from '../../game';
import { Refusal } from '../../hub';
import { Session } from '../../session';
import { CARAVAN_ORIGIN } from '../../testing/caravan-camps';
import { fakeCampScene } from '../../testing/fake-camp-scene';
import { fakeIcons } from '../../testing/fake-icons';
import { fakeSession, PLAYER } from '../../testing/fake-session';
import { testLayoutSizes } from '../../testing/layout-sizes';
import { panel } from '../../testing/page';
import { renderAt } from '../../testing/render-at';
import { wordsOf } from '../../testing/texts-of';
import { CAMP_SCENE_FACTORY } from '../camp';

function hero(id: string, name: string, unitType: string): HeroView {
  return { id, name, unitType, spriteSet: `${unitType}-01`, location: 'millbrook', recruitedAt: '2026-10-20T07:00:00.000Z', level: 2, xp: 30, status: 'ALIVE', retiredAt: null };
}

/** Two miners, who smelt, and a villager between them, who does not. */
const bram = hero('h1', 'Bram', 'miner');
const wren = hero('h2', 'Wren', 'villager');
const cora = hero('h3', 'Cora', 'miner');

/** Millbrook with its forge at the level given, holding this much copper ore and this many copper ingots, in a warehouse of 200. */
function campWith(forge: number, ore: number, ingots = 0): CampView {
  return {
    ...CARAVAN_ORIGIN,
    holdings: [
      { material: 'copper-ore', balance: ore },
      { material: 'copper-ingots', balance: ingots },
    ],
    facilities: CARAVAN_ORIGIN.facilities.map((f) => (f.kind === 'forge' ? { ...f, level: forge } : f)),
  };
}

/** A game at Millbrook with the camp and heroes given, and a craft that records what it was sent and answers as the test says: by default as the hub does, 5 copper ore for each copper ingot. */
function fakeGame(start: CampView, heroes: readonly HeroView[] = [bram, wren, cora]) {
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
    error: signal<string | null>(null),
    recentAdventuresAt: () => Promise.resolve([]),
    replaysOf: () => Promise.resolve([]),
    crafted: [] as { recipe: string; heroId: string; count: number }[],
    /** What the next craft answers in place of crafting: a refusal thrown, as the hub's would be, or 'never', for a hub that has not answered yet. */
    answer: null as Refusal | 'never' | null,
    craft: (recipe: string, heroId: string, count: number): Promise<MadeView> => {
      fake.crafted.push({ recipe, heroId, count });
      if (fake.answer === 'never') return new Promise<never>(() => undefined);
      if (fake.answer) return Promise.reject(fake.answer);
      const made = { 'copper-ore': -5 * count, 'copper-ingots': count } as Readonly<Record<string, number>>;
      camp.update((c) => ({ ...c, holdings: c.holdings.map((h) => ({ ...h, balance: h.balance + (made[h.material] ?? 0) })) }));
      return Promise.resolve({ material: 'copper-ingots', amount: count });
    },
  };
  return fake;
}

function renderFacility(game: ReturnType<typeof fakeGame>, facility = 'forge') {
  return renderAt(`/camp/millbrook/${facility}`, routes, [
    { provide: Game, useValue: game },
    { provide: Session, useValue: fakeSession(PLAYER) },
    { provide: FRAME_LOOP, useValue: () => () => undefined },
    { provide: BATTLE_SCENE_FACTORY, useValue: async () => Promise.reject(new Error('no WebGL in jsdom')) },
    { provide: CAMP_SCENE_FACTORY, useValue: fakeCampScene },
    fakeIcons,
    testLayoutSizes,
  ]);
}

/** The recipe's part of the panel, to query within. */
const recipe = (name = 'Smelt copper') => within(panel().getByRole('region', { name }));
/** What the recipe takes and what it makes, as a reader hears each. */
const takesAndMakes = () => wordsOf(recipe().getAllByRole('definition'));
const crafters = () => within(recipe().getByRole('list', { name: 'Who crafts Smelt copper' }));
const tile = (name: string) => crafters().getByRole('button', { name });
const count = () => within(recipe().getByRole('group', { name: 'Smelt copper count' }));
const step = (label: string) => count().getByRole('button', { name: `${label} Smelt copper count` });
const craft = () => recipe().getByRole('button', { name: 'Craft' });

describe("A facility's recipes (Issue-490)", () => {
  it("lists the built forge's recipe: what one takes beside the camp's balance, what it makes beside the warehouse's room, the heroes who can craft it and a count of 1", async () => {
    await renderFacility(fakeGame(campWith(1, 40)));
    expect(panel().getByRole('heading', { name: 'Recipes', level: 3 })).toBeInTheDocument();
    expect(recipe().getByRole('heading', { name: 'Smelt copper', level: 4 })).toBeInTheDocument();
    expect(takesAndMakes()).toEqual(['copper ore 5 the camp has 40', 'copper ingots 1 room for 200 more']);
    // The two miners smelt and the villager does not; the first is picked until the player picks.
    expect(wordsOf(crafters().getAllByRole('listitem'))).toEqual(['Bram miner, level 2 smelting 1', 'Cora miner, level 2 smelting 1']);
    expect(tile('Bram')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('Cora')).toHaveAttribute('aria-pressed', 'false');
    expect(count().getByRole('status')).toHaveTextContent(/^1$/);
    expect(recipe().getByText('The camp can craft 5 at once now.')).toBeInTheDocument();
    expect(craft()).toBeEnabled();
  });

  it('lists the heroes in the order the offer gives them, the best first, and picks the first', async () => {
    const game = fakeGame(campWith(1, 40));
    const offer = must(game.recipes('forge')[0], "the forge's recipe");
    game.offered.set([{ ...offer, crafters: [{ hero: cora, level: 2 }, { hero: bram, level: 1 }] }]);
    await renderFacility(game);
    expect(wordsOf(crafters().getAllByRole('listitem'))).toEqual(['Cora miner, level 2 smelting 2', 'Bram miner, level 2 smelting 1']);
    expect(tile('Cora')).toHaveAttribute('aria-pressed', 'true');
  });

  it("steps the count up to what the forge crafts at once, and the batch's cost and yield follow it", async () => {
    const { user } = await renderFacility(fakeGame(campWith(1, 40)));
    expect(step('−1')).toBeDisabled();
    await user.click(step('+1'));
    await waitFor(() => { expect(takesAndMakes()).toEqual(['copper ore 10 the camp has 40', 'copper ingots 2 room for 200 more']); });
    // A step is clamped, never refused: the forge's first level crafts 5 at once.
    await user.click(step('+100'));
    await waitFor(() => { expect(count().getByRole('status')).toHaveTextContent(/^5$/); });
    expect(takesAndMakes()).toEqual(['copper ore 25 the camp has 40', 'copper ingots 5 room for 200 more']);
    expect(step('+1')).toBeDisabled();
    await user.click(step('−10'));
    await waitFor(() => { expect(count().getByRole('status')).toHaveTextContent(/^1$/); });
  });

  it('stops the count at what the stock pays for, and at the room the warehouse has left', async () => {
    const game = fakeGame(campWith(1, 12));
    const { user, settle } = await renderFacility(game);
    expect(recipe().getByText('The camp can craft 2 at once now.')).toBeInTheDocument();
    await user.click(step('+10'));
    await waitFor(() => { expect(count().getByRole('status')).toHaveTextContent(/^2$/); });

    // 199 ingots in a warehouse of 200: room for one more, whatever the stock would pay for.
    game.camp.set(campWith(1, 40, 199));
    await settle();
    expect(recipe().getByText('The camp can craft 1 at once now.')).toBeInTheDocument();
    expect(count().getByRole('status')).toHaveTextContent(/^1$/);
    expect(takesAndMakes()).toEqual(['copper ore 5 the camp has 40', 'copper ingots 1 room for 1 more']);
  });

  it('crafts the count by the hero picked, says what it made, and shows the camp as it then is', async () => {
    const game = fakeGame(campWith(1, 40));
    const { user } = await renderFacility(game);
    await user.click(tile('Cora'));
    await waitFor(() => { expect(tile('Cora')).toHaveAttribute('aria-pressed', 'true'); });
    expect(tile('Bram')).toHaveAttribute('aria-pressed', 'false');
    await user.click(step('+1'));
    await user.click(craft());
    expect(await recipe().findByText('Made 2 copper ingots.')).toHaveAttribute('role', 'status');
    expect(game.crafted).toEqual([{ recipe: 'smelt-copper', heroId: 'h3', count: 2 }]);
    expect(takesAndMakes()).toEqual(['copper ore 10 the camp has 30', 'copper ingots 2 room for 198 more']);
  });

  it('disables the control while the hub answers', async () => {
    const game = fakeGame(campWith(1, 40));
    game.answer = 'never';
    const { user } = await renderFacility(game);
    await user.click(craft());
    await waitFor(() => { expect(craft()).toBeDisabled(); });
    expect(game.crafted).toHaveLength(1);
  });

  it("shows the hub's refusal in place, in the player's words, and a refusal it does not know as the hub put it", async () => {
    const game = fakeGame(campWith(1, 40));
    game.answer = new Refusal('WarehouseFull', 'The warehouse is short of room for copper ingots: this makes 1, and it has room for 0.');
    const { user } = await renderFacility(game);
    await user.click(craft());
    expect(await recipe().findByRole('alert')).toHaveTextContent(/^The warehouse has no room for what this makes\.$/);

    game.answer = new Refusal('ForgeCold', 'The forge has gone cold.');
    await user.click(craft());
    await waitFor(() => { expect(recipe().getByRole('alert')).toHaveTextContent(/^The forge has gone cold\.$/); });

    // The next try clears it.
    game.answer = null;
    await user.click(craft());
    await waitFor(() => { expect(recipe().queryByRole('alert')).not.toBeInTheDocument(); });
    expect(recipe().getByText('Made 1 copper ingots.')).toBeInTheDocument();
  });

  it('disables the control with the reason when the camp cannot pay for one, and marks the cost it is short of', async () => {
    await renderFacility(fakeGame(campWith(1, 3)));
    expect(craft()).toBeDisabled();
    expect(recipe().getByText('Smelt copper takes 5 copper ore, and the camp has 3.')).toBeInTheDocument();
    expect(takesAndMakes()).toEqual(['copper ore 5, more than the camp has the camp has 3', 'copper ingots 1 room for 200 more']);
    expect(recipe().queryByText(/at once now/)).not.toBeInTheDocument();
  });

  it('disables the control with the reason when the warehouse has no room for what one makes', async () => {
    await renderFacility(fakeGame(campWith(1, 40, 200)));
    expect(craft()).toBeDisabled();
    expect(recipe().getByText('The warehouse is short of room for copper ingots: this makes 1, and it has room for 0.')).toBeInTheDocument();
  });

  it('disables the control with the reason when no hero here can craft the recipe, and offers nobody', async () => {
    await renderFacility(fakeGame(campWith(1, 40), [wren]));
    expect(craft()).toBeDisabled();
    expect(recipe().getByText('No hero here knows smelting at level 1.')).toBeInTheDocument();
    expect(recipe().queryByRole('list', { name: 'Who crafts Smelt copper' })).not.toBeInTheDocument();
  });

  it('lists no recipe before the forge is built, and none at a facility that offers none', async () => {
    const { router, settle } = await renderFacility(fakeGame(campWith(0, 40)));
    expect(panel().getByRole('heading', { name: 'Forge', level: 2 })).toBeInTheDocument();
    expect(panel().queryByRole('heading', { name: 'Recipes' })).not.toBeInTheDocument();

    await router.navigateByUrl('/camp/millbrook/mine');
    await settle();
    expect(panel().getByRole('heading', { name: 'Mine', level: 2 })).toBeInTheDocument();
    expect(panel().queryByRole('heading', { name: 'Recipes' })).not.toBeInTheDocument();
  });
});
