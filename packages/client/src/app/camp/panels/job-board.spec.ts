import { computed, signal } from '@angular/core';
import { screen, waitFor, within } from '@testing-library/angular/zoneless';

import { JOBS, jobsPostedBy, must, UNIT_PROFILES } from '@heat/engine';

import { BATTLE_SCENE_FACTORY } from '../../adventure/battle-view';
import { routes } from '../../app.routes';
import { FRAME_LOOP } from '../../frame-loop';
import { type AdventureView, Game, type HeroView, type RecentAdventureView, type ReplayView } from '../../game';
import { Refusal } from '../../hub';
import { LESSON_MARK } from '../../lessons/lesson-target';
import type { Prompting } from '../../lessons/lessons';
import { TARGET } from '../../lessons/target-key';
import { Session } from '../../session';
import { fakeCampScene } from '../../testing/fake-camp-scene';
import { fakeIcons } from '../../testing/fake-icons';
import { fakeLessons } from '../../testing/fake-lessons';
import { fakeSession, PLAYER } from '../../testing/fake-session';
import { testLayoutSizes } from '../../testing/layout-sizes';
import { depart, itemHolding, listItems, menu, panel, panelBox } from '../../testing/page';
import { renderAt } from '../../testing/render-at';
import { textsOf, wordsOf } from '../../testing/texts-of';
import { CAMP_SCENE_FACTORY } from '../camp';
import { loadLastParty, saveLastParty } from './last-party';

function hero(id: string, name: string, status: HeroView['status'] = 'ALIVE'): HeroView {
  return {
    id,
    name,
    unitType: 'villager',
    spriteSet: 'villager-01',
    location: 'millbrook',
    recruitedAt: '2026-10-20T07:00:00.000Z',
    level: 1,
    xp: 0,
    status,
    retiredAt: null,
  };
}

const HOUR_MS = 60 * 60 * 1000;
/** A time the given hours before now, as the hub writes one. */
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString();

/** Another player's adventure settled here, as the job board's list reads it: no owner and no hero id (decision 0050). */
function recent(id: string, jobId: string, name: string, outcome: RecentAdventureView['outcome'], hours: number): RecentAdventureView {
  return {
    id,
    outcome,
    settledAt: hoursAgo(hours),
    job: { id: jobId, name },
    party: [
      { name: 'Bram', unitType: 'fighter', level: 2, died: false },
      { name: 'Tansy', unitType: 'villager', level: 1, died: outcome === 'defeat' },
    ],
  };
}

/** A replay of the wolves job, as its list reads the adventure: the party as it set out and the result's levels and deaths. */
function wolvesReplay(id: string, outcome: NonNullable<ReplayView['result']>['outcome'], hours: number): ReplayView {
  return {
    id,
    location: 'millbrook',
    settledAt: hoursAgo(hours),
    job: { id: 'wolves-on-the-mill-road', name: 'Wolves on the mill road' },
    result: { outcome, heroes: [{ heroId: 'x1', level: 3, dead: outcome === 'defeat' }] },
    snapshot: { items: [], heroes: [{ heroId: 'x1', name: 'Bram', unitType: 'fighter', spriteSet: 'fighter-02', level: 2 }] },
  };
}

const party = [hero('h1', 'Wren'), hero('h2', 'Moss'), hero('h3', 'Lark'), hero('h4', 'Fen'), hero('h5', 'Ash')];

/** A game with settable heroes and adventure, and a start that answers as the test says, in place of the real one. */
function fakeGame(heroes: HeroView[], answer: (heroIds: readonly string[]) => AdventureView | Refusal = adventureOf) {
  const all = signal(heroes);
  const open = signal<AdventureView | null>(null);
  const camps = signal<{ location: string }[]>([]);
  const here = computed(() => all().filter((h) => h.status !== 'RETIRED'));
  const fake = {
    heroesHere: here,
    livingHere: computed(() => here().filter((h) => h.status === 'ALIVE')),
    seenHere: signal([]),
    retiredHere: computed(() => all().filter((h) => h.status === 'RETIRED')),
    onTheWay: signal<readonly HeroView[]>([]),
    camp: signal({
      location: 'millbrook',
      name: 'Millbrook',
      hallLevel: 1,
      heroCapacity: 4,
      activeHeroes: heroes.length,
      livingHeroes: heroes.length,
      holdings: [{ material: 'pine-logs', balance: 90 }],
      resourceCapacity: 100,
      facilities: [{ kind: 'mine', level: 1 }],
    }),
    recruits: signal([]),
    upgrade: () => null,
    recipes: () => [],
    location: signal('millbrook'),
    /** The locations the player has a camp at; a camp is sent away from an address the player has none at. */
    camps,
    player: computed(() => ({ id: 'p1', camps: camps(), heroes: all(), openAdventure: open() })),
    adventure: open,
    settled: signal(null),
    error: signal<string | null>(null),
    started: [] as { location: string; jobId: string; heroIds: readonly string[] }[],
    /** What the two lists answer; each is a function, so a test can make one fail or never answer. */
    recent: (): Promise<readonly RecentAdventureView[]> => Promise.resolve([]),
    replays: (): Promise<readonly ReplayView[]> => Promise.resolve([]),
    recentReads: [] as string[],
    replayReads: [] as string[],
    recentAdventuresAt: (at: string) => {
      fake.recentReads.push(at);
      return fake.recent();
    },
    replaysOf: (jobId: string) => {
      fake.replayReads.push(jobId);
      return fake.replays();
    },
    startAdventure: (location: string, jobId: string, heroIds: readonly string[]) => {
      fake.started.push({ location, jobId, heroIds });
      const result = answer(heroIds);
      if (result instanceof Refusal) return Promise.reject(result);
      open.set(result);
      return Promise.resolve(result);
    },
    all,
  };
  return fake;
}

function adventureOf(heroIds: readonly string[]): AdventureView {
  return {
    id: 'a1',
    startedAt: '2026-10-22T07:00:00.000Z',
    location: 'millbrook',
    seed: 's1',
    version: 'v1',
    caravan: null,
    job: { id: 'wolves-on-the-mill-road', name: 'Wolves on the mill road', description: 'Two wolves have been at the carts.' },
    snapshot: {
      items: [],
      version: 'v1',
      jobId: 'wolves-on-the-mill-road',
      heroes: party
        .filter((h) => heroIds.includes(h.id))
        .map((h) => ({ heroId: h.id, name: h.name, unitType: h.unitType, spriteSet: h.spriteSet, level: h.level, stats: must(UNIT_PROFILES.villager, 'the villager profile').stats })),
    },
  };
}

async function renderJobs(game: ReturnType<typeof fakeGame>, url: string) {
  const lessons = fakeLessons();
  const view = await renderAt(url, routes, [
    { provide: Game, useValue: game },
    lessons.provider,
    { provide: Session, useValue: fakeSession(PLAYER) },
    // The adventure's frames never come, so a run stays at its start.
    { provide: FRAME_LOOP, useValue: () => () => undefined },
    { provide: BATTLE_SCENE_FACTORY, useValue: async () => Promise.reject(new Error('no WebGL in jsdom')) },
    { provide: CAMP_SCENE_FACTORY, useValue: fakeCampScene },
    fakeIcons,
    testLayoutSizes,
  ]);
  return { ...view, lessons: lessons.seen, pointing: lessons };
}

const WOLVES = '/camp/millbrook/job-board/jobs/wolves-on-the-mill-road';
/** What Highcrag's job board posts, read from the content. */
const HIGHCRAG_BOARD = jobsPostedBy('highcrag', 'job-board');

/** A hero's tile in the party pick, a toggle named by the hero. */
const tile = (name: string) => within(screen.getByRole('group', { name: 'Party' })).getByRole('button', { name });
/** The list of the party's heroes, which a lesson's mark goes round. */
const tiles = () => panel().getByRole('list', { name: 'Party' });
const job = (name: string) => within(itemHolding('Jobs', 'link', name));
/** "Send a party" as it prompts at Millbrook: the board's first job, and on that job's page the party's heroes and Depart. */
const SEND_A_PARTY: Prompting = {
  id: 'send-a-party',
  line: 'Send a hero on a job.',
  trail: [TARGET.menu('job-board'), TARGET.job('pick-up-sticks'), TARGET.party('job-board', 'pick-up-sticks'), TARGET.depart('job-board', 'pick-up-sticks')],
};

describe('Job board', () => {
  it("lists the board's jobs, easiest first, each with its pay and its bonus XP and nothing of what it drops, each linked to its detail", async () => {
    await renderJobs(fakeGame([]), '/camp/millbrook/job-board');
    expect(panel().getByRole('heading', { name: 'Job board', level: 2 })).toBeInTheDocument();
    expect(textsOf(listItems('Jobs').map((li) => within(li).getByRole('link')))).toEqual(['Pick up sticks', 'Pine logs from the near woods', 'Wolves on the mill road']);
    expect(wordsOf(listItems('Jobs'))).toEqual(['Pick up sticks No pay 2 bonus XP', 'Pine logs from the near woods cloth 3 4 bonus XP', 'Wolves on the mill road cloth 10 10 bonus XP']);
    expect(job('Pine logs from the near woods').getByRole('img', { name: 'cloth' })).toBeInTheDocument();
    expect(panel().queryByText(/timber$|up to/)).not.toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Pick up sticks' })).toHaveAttribute('href', '/camp/millbrook/job-board/jobs/pick-up-sticks');
    expect(menu().getByRole('link', { name: 'Job board', current: 'page' })).toBeInTheDocument();
  });

  it("shows a job's description, its pay beside the camp's balance and room, its bonus XP and what a retreat keeps, and neither its stages nor what it drops (decision 0058)", async () => {
    await renderJobs(fakeGame([must(party[0], 'the first of the party')]), '/camp/millbrook/job-board/jobs/timber-from-the-near-woods');
    expect(panel().getByRole('heading', { name: 'Pine logs from the near woods', level: 2 })).toBeInTheDocument();
    expect(panel().getByText(JOBS['timber-from-the-near-woods'].description)).toBeInTheDocument();
    // The camp holds 90 pine logs of 100, and the page does not say so: the room for a drop would name the drop.
    expect(wordsOf(listItems('Reward'))).toEqual(['cloth 3 room for 100 more']);
    expect(panel().getByText('Bonus: 4 XP to each hero who arrives.')).toBeInTheDocument();
    expect(panel().getByText('A retreat keeps what dropped and the XP earned, and loses the pay and the bonus.')).toBeInTheDocument();
    expect(panel().queryByRole('list', { name: 'Stages' })).not.toBeInTheDocument();
    expect(panel().queryByText(/Travel|Gather|Fight a wolf/)).not.toBeInTheDocument();
    expect(menu().getByRole('link', { name: 'Job board', current: 'page' })).toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Back to Job board' })).toHaveAttribute('href', '/camp/millbrook/job-board');
  });

  it('picks one to four living heroes, never the dead, and Departs only with one picked', async () => {
    const { user } = await renderJobs(fakeGame([...party, hero('h6', 'Rook', 'DEAD')]), WOLVES);
    expect(screen.queryByRole('button', { name: 'Rook' })).not.toBeInTheDocument();
    // The tiles are one labeled group, the Party heading's, described by the rule they follow.
    const group = screen.getByRole('group', { name: 'Party' });
    expect(group).toHaveAccessibleDescription('Pick one to 4 heroes.');
    expect(within(group).getAllByRole('button')).toHaveLength(5);
    expect(tile('Wren')).toHaveAccessibleDescription('villager, level 1');
    expect(tile('Wren')).toHaveAttribute('aria-pressed', 'false');
    expect(depart()).toBeDisabled();

    for (const name of ['Wren', 'Moss', 'Lark', 'Fen']) await user.click(tile(name));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    expect(tile('Wren')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('Wren')).toBeEnabled();
    expect(tile('Fen')).toBeEnabled();
    expect(tile('Ash')).toBeDisabled();

    await user.click(tile('Wren'));
    await waitFor(() => { expect(tile('Ash')).toBeEnabled(); });
  });

  it('Departs through startAdventure and goes to the adventure, which shows the job and the party', async () => {
    const game = fakeGame(party);
    const { router, user, lessons } = await renderJobs(game, WOLVES);
    await user.click(tile('Wren'));
    await user.click(tile('Lark'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    await waitFor(() => { expect(router.url).toBe('/adventure'); });
    expect(game.started).toEqual([{ location: 'millbrook', jobId: 'wolves-on-the-mill-road', heroIds: ['h1', 'h3'] }]);
    // The job board's job names no facility, so it is no job of a facility's.
    expect(lessons).toEqual([{ kind: 'start', facility: undefined }]);

    expect(await screen.findByRole('heading', { name: 'Wolves on the mill road', level: 2 })).toBeInTheDocument();
    // The run starts once the scene has loaded, or failed to as it does in jsdom.
    const heroes = await screen.findAllByRole('group', { name: /next action$/ });
    expect(heroes).toHaveLength(2);
    expect(heroes[0]).toHaveAccessibleName('Wren next action');
    expect(heroes[1]).toHaveAccessibleName('Lark next action');
  });

  it('opens a job with the last party sent on it picked, less whoever is not alive here now, and another job with nobody (Issue-440)', async () => {
    // Rook has died since and h9 is no longer at this camp.
    saveLastParty('millbrook', 'wolves-on-the-mill-road', ['h1', 'h3', 'h6', 'h9']);
    const { router } = await renderJobs(fakeGame([...party, hero('h6', 'Rook', 'DEAD')]), WOLVES);
    expect(tile('Wren')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('Lark')).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['Moss', 'Fen', 'Ash']) expect(tile(name)).toHaveAttribute('aria-pressed', 'false');
    expect(depart()).toBeEnabled();

    await router.navigateByUrl('/camp/millbrook/job-board/jobs/timber-from-the-near-woods');
    expect(await screen.findByRole('heading', { name: 'Pine logs from the near woods', level: 2 })).toBeInTheDocument();
    expect(tile('Wren')).toHaveAttribute('aria-pressed', 'false');
    expect(depart()).toBeDisabled();
  });

  it("keeps a party picked by hand while the job's facility reads as not built for a moment, in place of the last one sent (PR-442)", async () => {
    saveLastParty('millbrook', 'ore-from-the-hill', ['h2']);
    const game = fakeGame(party);
    const { user } = await renderJobs(game, '/camp/millbrook/mine/jobs/ore-from-the-hill');
    expect(tile('Moss')).toHaveAttribute('aria-pressed', 'true');
    await user.click(tile('Moss'));
    await user.click(tile('Wren'));
    await waitFor(() => { expect(tile('Wren')).toHaveAttribute('aria-pressed', 'true'); });

    // The camp read with no mine, so that the mine posts nothing, and then read as it is.
    const camp = game.camp();
    game.camp.set({ ...camp, facilities: [] });
    await waitFor(() => { expect(screen.queryByRole('group', { name: 'Party' })).not.toBeInTheDocument(); });
    game.camp.set(camp);
    await waitFor(() => { expect(tile('Wren')).toHaveAttribute('aria-pressed', 'true'); });
    expect(tile('Moss')).toHaveAttribute('aria-pressed', 'false');
  });

  it("keeps the party that left as the job's last at that camp, and nothing of a party the hub refused (Issue-440)", async () => {
    const game = fakeGame(party, (heroIds) => (heroIds.includes('h2') ? new Refusal('HeroDead', 'hero h2 is dead') : adventureOf(heroIds)));
    const { router, user } = await renderJobs(game, WOLVES);
    await user.click(tile('Moss'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(loadLastParty('millbrook', 'wolves-on-the-mill-road')).toEqual([]);

    await user.click(tile('Moss'));
    await user.click(tile('Wren'));
    await user.click(tile('Lark'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    await waitFor(() => { expect(router.url).toBe('/adventure'); });
    expect(loadLastParty('millbrook', 'wolves-on-the-mill-road')).toEqual(['h1', 'h3']);
    expect(loadLastParty('highcrag', 'wolves-on-the-mill-road')).toEqual([]);
  });

  it("lists Highcrag's own board at Highcrag, and Departs from the camp it is opened in (Issue-352)", async () => {
    const game = fakeGame(party);
    game.camps.set([{ location: 'millbrook' }, { location: 'highcrag' }]);
    const { router, user } = await renderJobs(game, '/camp/highcrag/job-board');
    expect(textsOf(listItems('Jobs').map((li) => within(li).getByRole('link')))).toEqual(HIGHCRAG_BOARD.map((j) => j.name));
    expect(HIGHCRAG_BOARD.map((j) => j.id)).toEqual(['ore-from-the-crag']);

    await user.click(panel().getByRole('link', { name: 'Copper ore from the crag' }));
    await waitFor(() => { expect(router.url).toBe('/camp/highcrag/job-board/jobs/ore-from-the-crag'); });
    await user.click(await screen.findByRole('button', { name: 'Wren' }));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    await waitFor(() => { expect(router.url).toBe('/adventure'); });
    expect(game.started).toEqual([{ location: 'highcrag', jobId: 'ore-from-the-crag', heroIds: ['h1'] }]);
  });

  it("marks a lesson's way to Depart: the job in the board's list, the party's heroes while nobody is picked and no one of them, and then Depart, each brought into view (Issue-452)", async () => {
    // jsdom has no scrollIntoView: the spec gives every element one that says who was asked.
    const shown: string[] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: function (this: HTMLElement) { shown.push(this.textContent.trim().split(/\s+/).slice(0, 4).join(' ')); } });
    onTestFinished(() => { Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView'); });
    const { user, pointing } = await renderJobs(fakeGame(party), '/camp/millbrook/job-board');
    pointing.prompt.set(SEND_A_PARTY);
    await waitFor(() => { expect(panel().getByRole('link', { name: 'Pick up sticks' })).toHaveClass(LESSON_MARK); });
    expect(panel().getByRole('link', { name: 'Wolves on the mill road' })).not.toHaveClass(LESSON_MARK);
    expect(panel().getByRole('status')).toHaveTextContent(/^Send a hero on a job\.$/);

    await user.click(panel().getByRole('link', { name: 'Pick up sticks' }));
    await waitFor(() => { expect(tiles()).toHaveClass(LESSON_MARK); });
    expect(tile('Wren')).not.toHaveClass(LESSON_MARK);
    expect(tile('Moss')).not.toHaveClass(LESSON_MARK);
    expect(depart()).toBeDisabled();
    expect(depart()).not.toHaveClass(LESSON_MARK);

    await user.click(tile('Moss'));
    await waitFor(() => { expect(depart()).toHaveClass(LESSON_MARK); });
    expect(tiles()).not.toHaveClass(LESSON_MARK);
    await waitFor(() => { expect(shown.at(-1)).toBe('Depart'); });
    expect(shown.filter((name) => name === 'Depart')).toHaveLength(1);
    expect(shown.slice(-3)).toEqual(['Pick up sticks', expect.stringContaining('Wren'), 'Depart']);
  });

  it("marks nothing on the page of a job the lesson does not name, and the board's entry in its place (the review of PR-457)", async () => {
    const { user, pointing } = await renderJobs(fakeGame(party), WOLVES);
    pointing.prompt.set(SEND_A_PARTY);
    await waitFor(() => { expect(menu().getByRole('link', { name: 'Job board' })).toHaveClass(LESSON_MARK); });
    expect(tiles()).not.toHaveClass(LESSON_MARK);

    await user.click(tile('Wren'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    expect(depart()).not.toHaveClass(LESSON_MARK);
    expect(menu().getByRole('link', { name: 'Job board' })).toHaveClass(LESSON_MARK);
  });

  it("shows a start's refusal in place, in the player's words", async () => {
    const game = fakeGame(party, () => new Refusal('HeroDead', 'hero h1 is dead'));
    const { router, user } = await renderJobs(game, WOLVES);
    await user.click(tile('Wren'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    expect(await screen.findByText('One of the heroes picked is dead.')).toHaveRole('alert');
    expect(router.url).toBe(WOLVES);
  });

  it("tells the lessons that a facility's job started, with the facility that posts it (Issue-451)", async () => {
    const game = fakeGame(party);
    const { router, user, lessons } = await renderJobs(game, '/camp/millbrook/mine/jobs/ore-from-the-hill');
    await user.click(tile('Wren'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    await waitFor(() => { expect(router.url).toBe('/adventure'); });
    expect(lessons).toEqual([{ kind: 'start', facility: 'mine' }]);
  });

  it("says to build the facility when the hub refuses a facility's job with Requires, which is no lesson's event (Issue-133)", async () => {
    const game = fakeGame(party, () => new Refusal('Requires', 'Copper ore from the hill needs a level 1 mine first'));
    const { user, lessons } = await renderJobs(game, '/camp/millbrook/mine/jobs/ore-from-the-hill');
    await user.click(tile('Wren'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    expect(await screen.findByText('Build the mine first.')).toHaveRole('alert');
    expect(game.started[0]?.jobId).toBe('ore-from-the-hill');
    expect(lessons).toEqual([]);
  });

  it("shows a refusal it has no words for as the hub put it", async () => {
    const game = fakeGame(party, () => new Refusal('SomethingNew', 'something new'));
    const { user } = await renderJobs(game, WOLVES);
    await user.click(tile('Wren'));
    await waitFor(() => { expect(depart()).toBeEnabled(); });
    await user.click(depart());
    expect(await screen.findByText('something new')).toHaveRole('alert');
  });

  it('sends a camp with no living hero to the hall', async () => {
    await renderJobs(fakeGame([hero('h6', 'Rook', 'DEAD')]), WOLVES);
    expect(screen.queryByRole('group', { name: 'Party' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Depart' })).not.toBeInTheDocument();
    expect(panelBox()).toHaveTextContent('No hero here is alive.');
    expect(panel().getByRole('link', { name: 'Recruit at the heroes hall' })).toHaveAttribute('href', '/camp/millbrook/heroes-hall');
  });

  it('leads to the open adventure from the job, the board and the menu, instead of offering Depart', async () => {
    const game = fakeGame(party);
    game.adventure.set(adventureOf(['h1']));
    await renderJobs(game, '/camp/millbrook/job-board/jobs/timber-from-the-near-woods');
    expect(screen.queryByRole('button', { name: 'Depart' })).not.toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Wolves on the mill road' })).toHaveAttribute('href', '/adventure');
    const entry = menu().getByRole('link', { name: 'Adventure' });
    expect(entry).toHaveAttribute('href', '/adventure');
    expect(within(entry).getByRole('presentation')).toHaveAttribute('src', '/art/icons/adventure.test.png');
  });

  it('has no adventure entry in the menu while none is open', async () => {
    await renderJobs(fakeGame(party), '/camp/millbrook/job-board');
    expect(menu().queryByRole('link', { name: 'Adventure' })).not.toBeInTheDocument();
  });

  it('says so for a job the board does not post', async () => {
    await renderJobs(fakeGame(party), '/camp/millbrook/job-board/jobs/nothing');
    expect(panel().getByText('The job board has no such job.')).toBeInTheDocument();
  });

  it('sends /adventure to the camp when no adventure is open', async () => {
    const { router } = await renderJobs(fakeGame(party), '/adventure');
    await waitFor(() => { expect(router.url).toBe('/camp/millbrook/heroes-hall'); });
  });
});

describe('What was done here (Issue-290), behind the more menu (Issue-386)', () => {
  const RECENT = '/camp/millbrook/job-board/recent';
  const WOLVES_REPLAYS = `${WOLVES}/replays`;
  const recentItems = () => listItems('Recently here');
  const replayItems = () => listItems('Replays');
  const more = () => panel().getByRole('button', { name: 'More' });

  it("opens the board's more menu on what was done here, and closes it on Escape, back on its button", async () => {
    const { user } = await renderJobs(fakeGame(party), '/camp/millbrook/job-board');
    expect(more()).toHaveAttribute('aria-expanded', 'false');
    expect(panel().queryByRole('link', { name: 'Recently here' })).not.toBeInTheDocument();
    await user.click(more());
    expect(more()).toHaveAttribute('aria-expanded', 'true');
    // The button controls the open list, the one element on the page with its id (PR-392's review).
    const id = more().getAttribute('aria-controls') ?? '';
    expect(document.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
    expect(document.getElementById(id)).toHaveRole('list');
    expect(panel().getByRole('link', { name: 'Recently here' })).toHaveAttribute('href', RECENT);
    await user.keyboard('{Escape}');
    expect(more()).toHaveAttribute('aria-expanded', 'false');
    expect(more()).toHaveFocus();
    expect(panel().queryByRole('link', { name: 'Recently here' })).not.toBeInTheDocument();
  });

  it("opens a job's more menu on its replays, and reads neither list on the board or the job itself", async () => {
    const game = fakeGame(party);
    const { router, user } = await renderJobs(game, WOLVES);
    await user.click(more());
    await user.click(panel().getByRole('link', { name: 'Replays' }));
    await waitFor(() => { expect(router.url).toBe(WOLVES_REPLAYS); });
    expect(await panel().findByRole('heading', { name: 'Replays', level: 2 })).toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Back to Wolves on the mill road' })).toHaveAttribute('href', WOLVES);
    expect(game.replayReads).toEqual(['wolves-on-the-mill-road']);
    expect(game.recentReads).toEqual([]);
  });

  it('lists the adventures recently settled here, newest first, each with its job, how it ended, when and its party, opening its replay', async () => {
    const game = fakeGame(party);
    game.recent = () => Promise.resolve([recent('r1', 'pick-up-sticks', 'Pick up sticks', 'complete', 1), recent('r2', 'wolves-on-the-mill-road', 'Wolves on the mill road', 'defeat', 50)]);
    await renderJobs(game, RECENT);
    expect(panel().getByRole('link', { name: 'Back to Job board' })).toHaveAttribute('href', '/camp/millbrook/job-board');
    expect(menu().getByRole('link', { name: 'Job board', current: 'page' })).toBeInTheDocument();
    expect(await panel().findByRole('list', { name: 'Recently here' })).toBeInTheDocument();
    expect(textsOf(recentItems())).toEqual([
      'Pick up sticks Job done, 1 hour ago. Bram (fighter, level 2), Tansy (villager, level 1).',
      'Wolves on the mill road The party fell, 2 days ago. Bram (fighter, level 2), Tansy (villager, level 1, died).',
    ]);
    expect(within(itemHolding('Recently here', 'link', 'Wolves on the mill road: The party fell, 2 days ago.')).getByRole('link')).toHaveAttribute('href', '/replays/r2');
    expect(game.recentReads).toEqual(['millbrook']);
  });

  it('shows ten of the twenty the hub may answer', async () => {
    const game = fakeGame(party);
    game.recent = () => Promise.resolve(Array.from({ length: 20 }, (_, i) => recent(`r${i}`, 'pick-up-sticks', 'Pick up sticks', 'complete', i)));
    await renderJobs(game, RECENT);
    await panel().findByRole('list', { name: 'Recently here' });
    expect(recentItems()).toHaveLength(10);
  });

  it('says so when nothing was done here in the last week', async () => {
    await renderJobs(fakeGame(party), RECENT);
    expect(await panel().findByText('Nothing was done here in the last week.')).toBeInTheDocument();
    expect(panel().queryByRole('list', { name: 'Recently here' })).not.toBeInTheDocument();
  });

  it('says Loading until the list answers, and that it could not be read if the read fails', async () => {
    const game = fakeGame(party);
    let fail: (e: Error) => void = () => undefined;
    game.recent = () => new Promise((_, reject) => { fail = reject; });
    // The page is not stable while the read is under way, so the render is waited for after it fails.
    const view = renderJobs(game, RECENT);
    expect(await screen.findByText('Loading…')).toBeInTheDocument();
    fail(new Error('the hub was not reached'));
    await view;
    const failed = await panel().findByText('The list could not be read.');
    expect(failed).not.toHaveRole('alert');
  });

  it("lists a job's replays, every outcome, each led by when it settled and opening its replay", async () => {
    const game = fakeGame(party);
    game.replays = () => Promise.resolve([wolvesReplay('a7', 'retreat', 3), wolvesReplay('a6', 'complete', 0)]);
    await renderJobs(game, WOLVES_REPLAYS);
    expect(await panel().findByRole('list', { name: 'Replays' })).toBeInTheDocument();
    expect(textsOf(replayItems())).toEqual([
      '3 hours ago The party turned back. Bram (fighter, level 3).',
      'just now Job done. Bram (fighter, level 3).',
    ]);
    expect(panel().getByRole('link', { name: '3 hours ago: The party turned back.' })).toHaveAttribute('href', '/replays/a7');
    expect(panel().getByRole('link', { name: 'just now: Job done.' })).toHaveAttribute('href', '/replays/a6');
    expect(game.replayReads).toEqual(['wolves-on-the-mill-road']);
  });

  it("says Loading for another job's replays while they are read, never the last job's", async () => {
    const game = fakeGame(party);
    game.replays = () => Promise.resolve([wolvesReplay('a7', 'retreat', 3)]);
    const { router } = await renderJobs(game, WOLVES_REPLAYS);
    await panel().findByRole('list', { name: 'Replays' });
    let answer: (replays: readonly ReplayView[]) => void = () => undefined;
    game.replays = () => new Promise((resolve) => { answer = resolve; });
    // The page is not stable while the read is under way, so the navigation is waited for after it answers.
    const going = router.navigateByUrl('/camp/millbrook/job-board/jobs/timber-from-the-near-woods/replays');
    expect(await panel().findByText('Loading…')).toBeInTheDocument();
    expect(panel().queryByRole('link', { name: /^3 hours ago/ })).not.toBeInTheDocument();
    answer([]);
    await going;
    expect(await panel().findByText('No replays of this job yet.')).toBeInTheDocument();
  });

  it('says so when a job has no replays yet', async () => {
    await renderJobs(fakeGame(party), WOLVES_REPLAYS);
    expect(await panel().findByText('No replays of this job yet.')).toBeInTheDocument();
    expect(panel().queryByRole('list', { name: 'Replays' })).not.toBeInTheDocument();
  });

  it('reads no replays for a job the board does not post, and leads back to the board', async () => {
    const game = fakeGame(party);
    await renderJobs(game, '/camp/millbrook/job-board/jobs/nothing/replays');
    expect(panel().getByText('There is no such job here.')).toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Back to Job board' })).toHaveAttribute('href', '/camp/millbrook/job-board');
    expect(game.replayReads).toEqual([]);
  });

  it('keeps a job under its own poster for its replays: a mine job has them under the mine', async () => {
    const game = fakeGame(party);
    await renderJobs(game, '/camp/millbrook/mine/jobs/ore-from-the-hill/replays');
    expect(await panel().findByText('No replays of this job yet.')).toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Back to Copper ore from the hill' })).toHaveAttribute('href', '/camp/millbrook/mine/jobs/ore-from-the-hill');
    expect(game.replayReads).toEqual(['ore-from-the-hill']);
  });

  it('does not read the replays again after the player acts', async () => {
    const game = fakeGame(party);
    const { router, user } = await renderJobs(game, WOLVES_REPLAYS);
    await panel().findByText('No replays of this job yet.');
    await router.navigateByUrl(WOLVES);
    await user.click(await screen.findByRole('button', { name: 'Wren' }));
    game.all.set([...party, hero('h7', 'Pip')]);
    await waitFor(() => { expect(tile('Pip')).toBeInTheDocument(); });
    expect(game.replayReads).toEqual(['wolves-on-the-mill-road']);
  });
});
