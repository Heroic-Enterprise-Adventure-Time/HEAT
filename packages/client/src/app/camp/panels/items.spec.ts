import { computed, signal } from '@angular/core';
import { screen, waitFor, within } from '@testing-library/angular/zoneless';

import { FACILITIES } from '@heat/engine';

import { BATTLE_SCENE_FACTORY } from '../../adventure/battle-view';
import { routes } from '../../app.routes';
import { FRAME_LOOP } from '../../frame-loop';
import { type AdventureView, type CampView, type CaravanStart, Game, type HeroView } from '../../game';
import { Refusal } from '../../hub';
import { Session } from '../../session';
import { CARAVAN_ORIGIN, CARAVAN_DESTINATION as highcrag } from '../../testing/caravan-camps';
import { fakeCampScene } from '../../testing/fake-camp-scene';
import { fakeIcons } from '../../testing/fake-icons';
import { fakeSession, PLAYER } from '../../testing/fake-session';
import { testLayoutSizes } from '../../testing/layout-sizes';
import { depart, panel } from '../../testing/page';
import { renderAt } from '../../testing/render-at';
import { wordsOf } from '../../testing/texts-of';
import { CAMP_SCENE_FACTORY } from '../camp';

function hero(id: string, name: string): HeroView {
  return { id, name, unitType: 'fighter', spriteSet: 'fighter-02', location: 'millbrook', recruitedAt: '2026-10-20T07:00:00.000Z', level: 2, xp: 30, status: 'ALIVE', retiredAt: null };
}

const party = [hero('h1', 'Wren'), hero('h2', 'Moss')];

/** Millbrook with these swords beside what its caravan specs hold. */
const holding = (swords: number, fine = 0): CampView => ({
  ...CARAVAN_ORIGIN,
  holdings: [...CARAVAN_ORIGIN.holdings, { material: 'copper-swords', balance: swords }, { material: 'fine-copper-swords', balance: fine }],
});

type Items = CaravanStart['cargo'];

/** A game at Millbrook with the camp given, and a start that records what it was sent and answers as the test says. */
function fakeGame(millbrook: CampView, answer: () => Refusal | null = () => null) {
  const open = signal<AdventureView | null>(null);
  const camp = signal(millbrook);
  const fake = {
    heroesHere: signal(party),
    livingHere: signal(party),
    retiredHere: signal([]),
    onTheWay: signal([]),
    seenHere: signal([]),
    camp,
    recruits: signal([]),
    upgrade: () => null,
    recipes: () => [],
    location: signal('millbrook'),
    player: computed(() => ({ id: 'p1', camps: [camp(), highcrag], heroes: party, openAdventure: open(), unlocks: [] })),
    adventure: open,
    settled: signal(null),
    error: signal<string | null>(null),
    recentAdventuresAt: () => Promise.resolve([]),
    replaysOf: () => Promise.resolve([]),
    started: [] as { jobId: string; heroIds: readonly string[]; caravan: CaravanStart | undefined; items: Items | undefined }[],
    startAdventure: (_location: string, jobId: string, heroIds: readonly string[], caravan?: CaravanStart, items?: Items) => {
      fake.started.push({ jobId, heroIds, caravan, items });
      const refusal = answer();
      return refusal ? Promise.reject(refusal) : new Promise<never>(() => undefined);
    },
  };
  return fake;
}

const WOLVES = '/camp/millbrook/job-board/jobs/wolves-on-the-mill-road';
const CARAVAN = '/camp/millbrook/caravan-hub/jobs/caravan-to-highcrag';

function renderJob(game: ReturnType<typeof fakeGame>, at = WOLVES) {
  return renderAt(at, routes, [
    { provide: Game, useValue: game },
    { provide: Session, useValue: fakeSession(PLAYER) },
    { provide: FRAME_LOOP, useValue: () => () => undefined },
    { provide: BATTLE_SCENE_FACTORY, useValue: async () => Promise.reject(new Error('no WebGL in jsdom')) },
    { provide: CAMP_SCENE_FACTORY, useValue: fakeCampScene },
    fakeIcons,
    testLayoutSizes,
  ]);
}

const items = () => screen.getByRole('group', { name: 'Items' });
const inItems = () => within(items());
const partyTile = (name: string) => within(screen.getByRole('group', { name: 'Party' })).getByRole('button', { name });
/** One of an item's stepper buttons, "+1" or "−1", by the item's name. */
const step = (label: string, name: string) => inItems().getByRole('button', { name: `${label} ${name}` });
/** The amount an item's stepper shows, as a reader hears its chip. */
const amountOf = (name: string) => wordsOf([within(inItems().getByRole('group', { name })).getByRole('status')])[0];

describe("A job's items (Issue-493)", () => {
  it('offers each item the camp holds, with what it adds and how many the camp holds, against the cap, and says an item is used up', async () => {
    await renderJob(fakeGame(holding(3, 1)));
    expect(items()).toHaveAccessibleDescription("Items: 0 of the 1 this job's party takes.");
    expect(inItems().getByText('+1 to every melee strike; Millbrook holds 3')).toBeInTheDocument();
    expect(inItems().getByText('+2 to every melee strike; Millbrook holds 1')).toBeInTheDocument();
    expect(inItems().getByText('An item is used up however the adventure ends.')).toBeInTheDocument();
    expect(amountOf('copper swords')).toBe('copper swords 0');
    expect(step('−1', 'copper swords')).toBeDisabled();
    expect(step('+1', 'copper swords')).toBeEnabled();
    // Pine logs and copper ore, which the camp holds, are no items.
    expect(inItems().queryByRole('group', { name: 'pine logs' })).not.toBeInTheDocument();
  });

  it('says a camp with no item holds none and where they are made, with no stepper, and still departs', async () => {
    const game = fakeGame(holding(0));
    const { user } = await renderJob(game);
    expect(items()).toHaveAccessibleDescription(`Millbrook holds no items. They are made at the ${FACILITIES.smithy.name.toLowerCase()}.`);
    expect(inItems().queryByRole('button')).not.toBeInTheDocument();
    expect(inItems().queryByText(/used up/)).not.toBeInTheDocument();
    await user.click(partyTile('Wren'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    expect(game.started).toEqual([{ jobId: 'wolves-on-the-mill-road', heroIds: ['h1'], caravan: undefined, items: [] }]);
  });

  it("takes no more than the job's cap: with one item picked, no item steps up", async () => {
    const { user } = await renderJob(fakeGame(holding(3, 1)));
    await user.click(step('+1', 'copper swords'));
    await waitFor(() => { expect(amountOf('copper swords')).toBe('copper swords 1'); });
    expect(items()).toHaveAccessibleDescription("Items: 1 of the 1 this job's party takes.");
    expect(step('+1', 'copper swords')).toBeDisabled();
    expect(step('+1', 'fine copper swords')).toBeDisabled();
    await user.click(step('−1', 'copper swords'));
    await waitFor(() => { expect(step('+1', 'fine copper swords')).toBeEnabled(); });
  });

  it('Departs with the item picked, leaving out an item at 0', async () => {
    const game = fakeGame(holding(3, 1));
    const { user } = await renderJob(game);
    await user.click(partyTile('Wren'));
    await user.click(step('+1', 'fine copper swords'));
    await waitFor(() => { expect(amountOf('fine copper swords')).toBe('fine copper swords 1'); });
    await user.click(depart());
    expect(game.started).toEqual([{ jobId: 'wolves-on-the-mill-road', heroIds: ['h1'], caravan: undefined, items: [{ material: 'fine-copper-swords', amount: 1 }] }]);
  });

  it('starts again with no item picked when the player comes back from another job, as the cargo does', async () => {
    const { router, user } = await renderJob(fakeGame(holding(3)));
    await user.click(step('+1', 'copper swords'));
    await waitFor(() => { expect(amountOf('copper swords')).toBe('copper swords 1'); });
    await router.navigateByUrl('/camp/millbrook/mine/jobs/ore-from-the-hill');
    await waitFor(() => { expect(screen.queryByRole('heading', { name: 'Wolves on the mill road', level: 2 })).not.toBeInTheDocument(); });
    await router.navigateByUrl(WOLVES);
    expect(await screen.findByRole('heading', { name: 'Wolves on the mill road', level: 2 })).toBeInTheDocument();
    expect(amountOf('copper swords')).toBe('copper swords 0');
  });

  it('says so, and does not depart, when the camp read again no longer holds the item picked', async () => {
    const game = fakeGame(holding(1), () => new Refusal('InsufficientResources', 'the party would take 1 copper sword, and the camp has 0'));
    const { user } = await renderJob(game);
    await user.click(partyTile('Wren'));
    await user.click(step('+1', 'copper swords'));
    await waitFor(() => { expect(amountOf('copper swords')).toBe('copper swords 1'); });
    await user.click(depart());
    expect(await panel().findByRole('alert')).toHaveTextContent('The camp no longer holds what the party would take.');
    // The camp as the refusal's reload read it: the sword is gone, so it is no longer offered and nothing is sent of it.
    game.camp.set(holding(0));
    await waitFor(() => { expect(inItems().queryByRole('button')).not.toBeInTheDocument(); });
    await user.click(depart());
    expect(game.started.at(-1)?.items).toEqual([]);
  });

  it('holds a caravan whose cargo and party would take more of one resource than the camp holds, and says why', async () => {
    const game = fakeGame(holding(3));
    const { user } = await renderJob(game, CARAVAN);
    const cargo = () => within(screen.getByRole('group', { name: 'Cargo' }));
    await user.click(partyTile('Wren'));
    await user.click(step('+1', 'copper swords'));
    await user.click(cargo().getByRole('button', { name: '+10 copper swords' }));
    expect(await panel().findByText('Millbrook holds only 3 copper swords, for the cargo and the party together.')).toBeInTheDocument();
    expect(depart()).toBeDisabled();
    await user.click(cargo().getByRole('button', { name: '−1 copper swords' }));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    expect(game.started[0]).toMatchObject({ caravan: { cargo: [{ material: 'copper-swords', amount: 2 }] }, items: [{ material: 'copper-swords', amount: 1 }] });
  });
});
