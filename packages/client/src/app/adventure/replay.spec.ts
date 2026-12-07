import { signal } from '@angular/core';
import { screen, waitFor, within } from '@testing-library/angular/zoneless';

import { type AdventureSnapshot, must, replay, UNIT_PROFILES } from '@heat/engine';

import { FRAME_LOOP } from '../frame-loop';
import { Game, type ReplayedView } from '../game';
import { ApiError } from '../hub';
import { LESSON_MARK } from '../lessons/lesson-target';
import { TARGET } from '../lessons/target-key';
import { Blank } from '../testing/blank';
import { fakeBattleScene, fakeFrameLoop, landsBlow, runToBlow } from '../testing/fake-battle';
import { fakeLessons } from '../testing/fake-lessons';
import { testLayoutSizes } from '../testing/layout-sizes';
import { button, listItems } from '../testing/page';
import { renderAt } from '../testing/render-at';
import { textsOf, wordsOf } from '../testing/texts-of';
import { BATTLE_SCENE_FACTORY } from './battle-view';
import { Replay } from './replay';

const snapshot = {
  version: 'v1',
  jobId: 'timber-from-the-near-woods',
  heroes: [
    { heroId: 'x1', name: 'Bram', unitType: 'fighter', spriteSet: 'fighter-02', level: 2, stats: must(UNIT_PROFILES.fighter, 'the fighter profile').stats },
    { heroId: 'x2', name: 'Tansy', unitType: 'villager', spriteSet: 'villager-01', level: 1, stats: must(UNIT_PROFILES.villager, 'the villager profile').stats },
  ],
};
const played = replay(snapshot as AdventureSnapshot, 'seed-9', []);

/** Another player's settled adventure as its replay page reads it: no owner, the result and the stored timeline. */
function settled(timeline: ReplayedView['timeline'] = played.timeline): ReplayedView {
  return {
    id: 'a9',
    location: 'millbrook',
    status: 'SETTLED',
    settledAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    job: { id: 'timber-from-the-near-woods', name: 'Pine logs from the near woods' },
    snapshot: { items: [], heroes: snapshot.heroes.map(({ heroId, name, unitType, spriteSet, level }) => ({ heroId, name, unitType, spriteSet, level })) },
    result: {
      outcome: 'complete',
      stages: [
        { stage: 0, kind: 'travel', ended: 'done' },
        { stage: 1, kind: 'gather', ended: 'win' },
        { stage: 2, kind: 'fight', ended: 'win' },
        { stage: 3, kind: 'arrive', ended: 'done' },
      ],
      rewards: [],
      credited: [],
      lost: [],
      delivered: [],
      deliveryLost: [],
      heroes: [
        { heroId: 'x1', xpGained: 15, xp: 40, level: 3, dead: false },
        { heroId: 'x2', xpGained: 0, xp: 0, level: 1, dead: true },
      ],
    },
    timeline,
  };
}

/** A game whose replay read answers as the test says, for the id asked, recording each id. */
function fakeGame(answer: (id: string) => Promise<ReplayedView | null>) {
  const fake = {
    location: signal('millbrook'),
    reads: [] as string[],
    replay: (id: string) => {
      fake.reads.push(id);
      return answer(id);
    },
  };
  return fake;
}

async function renderReplay(game: ReturnType<typeof fakeGame>, scene = fakeBattleScene()) {
  const frames = fakeFrameLoop();
  const lessons = fakeLessons();
  const view = await renderAt(
    '/replays/a9',
    [
      { path: 'replays/:id', component: Replay },
      { path: 'camp/:location/job-board', component: Blank },
      { path: '', component: Blank },
    ],
    [
      { provide: Game, useValue: game },
      lessons.provider,
      { provide: FRAME_LOOP, useValue: frames.loop },
      { provide: BATTLE_SCENE_FACTORY, useValue: scene.factory },
      testLayoutSizes,
    ],
  );
  const run = async (ms: number) => {
    frames.advance(ms);
    await view.settle();
  };
  return { ...view, run, frames, lessons };
}

const panel = () => within(screen.getByRole('complementary', { name: /./ }));

describe('Replay page (Issue-290)', () => {
  it('plays the stored timeline in the scene as soon as it is read, beside the job, where, when, how it ended, its stages and its party', async () => {
    const scene = fakeBattleScene();
    const game = fakeGame(() => Promise.resolve(settled()));
    const { run } = await renderReplay(game, scene);
    await waitFor(() => { expect(scene.resets).toHaveLength(1); });
    expect(game.reads).toEqual(['a9']);
    expect(scene.resets[0]?.field).toMatchObject({ stage: 0, outcome: null });
    expect(scene.resets[0]?.sets).toEqual(new Map([['x1', 'fighter-02'], ['x2', 'villager-01']]));
    // The scene was handed the replay's cast first: the party by its sprite sets, and who the timeline's battles set against it.
    expect(scene.prepared).toHaveLength(1);
    expect(scene.prepared[0]?.flatMap((member) => member.spriteSet ?? [])).toEqual(['fighter-02', 'villager-01']);
    expect(scene.prepared[0]).toContainEqual({ kind: 'resource', type: 'tree' });
    // And the ground of the location it was played from (Issue-352).
    expect(scene.grounds).toEqual(['meadow-01']);

    expect(panel().getByRole('heading', { name: 'Pine logs from the near woods', level: 2 })).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toHaveAccessibleName('Pine logs from the near woods');
    expect(panel().getByText('Replay. At Millbrook, 2 hours ago.')).toBeInTheDocument();
    expect(panel().getByText('Job done.')).toBeInTheDocument();
    expect(textsOf(listItems('Stages'))).toEqual(['travel: done', 'gather: won', 'fight: won', 'arrive: done']);
    expect(wordsOf(listItems('Party'))).toEqual(['Bram fighter, level 3', 'Tansy villager, level 1 died']);
    expect(panel().getByRole('link', { name: 'Back to Millbrook' })).toHaveAttribute('href', '/camp/millbrook/job-board');

    const before = scene.fed.length;
    await run(10_000);
    expect(scene.fed.length).toBeGreaterThan(before);
    // No engine runs and nothing can be told to the heroes: a replay is display only.
    expect(screen.queryByRole('group', { name: /next action$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Party orders' })).not.toBeInTheDocument();
  });

  it('says what the party took under the party, and nothing for a party that took none (Issue-493)', async () => {
    const took = settled();
    await renderReplay(fakeGame(() => Promise.resolve({ ...took, snapshot: { ...took.snapshot, items: [{ material: 'fine-copper-swords', amount: 1 }] } })));
    expect(await panel().findByText('The party took 1 fine copper sword (+2 to every melee strike).')).toBeInTheDocument();
  });

  it('says nothing of items for a party that took none', async () => {
    await renderReplay(fakeGame(() => Promise.resolve(settled())));
    await panel().findByRole('list', { name: 'Party' });
    expect(panel().queryByText(/The party took/)).not.toBeInTheDocument();
  });

  it("has the pause and speeds of the adventure's own page, and plays again from the start", async () => {
    const scene = fakeBattleScene();
    const { run, user, lessons } = await renderReplay(fakeGame(() => Promise.resolve(settled())), scene);
    await waitFor(() => { expect(scene.resets).toHaveLength(1); });
    const playback = within(screen.getByRole('group', { name: 'Playback' }));
    expect(textsOf(playback.getAllByRole('button'))).toEqual(['Pause', '1×', '2×', '4×']);

    await user.click(playback.getByRole('button', { name: '4×' }));
    expect(playback.getByRole('button', { name: '4×' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(playback.getByRole('button', { name: 'Pause' }));
    const paused = scene.fed.length;
    await run(10_000);
    expect(scene.fed).toHaveLength(paused);
    // The button's name is its state: it is no toggle, and says nothing of being pressed.
    expect(playback.getByRole('button', { name: 'Resume' })).not.toHaveAttribute('aria-pressed');
    // The same control as the run's, so it does what the battle's lesson asks (Issue-453).
    expect(lessons.seen).toEqual([{ kind: 'playback' }, { kind: 'playback' }]);

    await user.click(button('Watch from the start'));
    await waitFor(() => { expect(scene.resets).toHaveLength(2); });
    expect(scene.resets[1]?.field).toMatchObject({ stage: 0, outcome: null });
  });

  it('prompts no lesson and marks nothing, having no party to order, though a lesson of the battle prompts (Issue-453)', async () => {
    const scene = fakeBattleScene();
    const { lessons } = await renderReplay(fakeGame(() => Promise.resolve(settled())), scene);
    await waitFor(() => { expect(scene.resets).toHaveLength(1); });
    lessons.prompt.set({ id: 'watch-a-battle', line: 'The battle plays itself. Pause it or speed it up.', trail: [TARGET.playback()] });
    await waitFor(() => { expect(screen.getByRole('group', { name: 'Playback' })).toBeInTheDocument(); });
    expect(screen.queryByText('The battle plays itself. Pause it or speed it up.')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Playback' })).not.toHaveClass(LESSON_MARK);
  });

  it('holds the clock after a blow as a run does, for as long as the scene asks (Issue-335)', async () => {
    const scene = fakeBattleScene();
    scene.holdFor = (events) => (landsBlow(events) ? 3000 : 0);
    const { run } = await renderReplay(fakeGame(() => Promise.resolve(settled())), scene);
    await waitFor(() => { expect(scene.resets).toHaveLength(1); });
    const fed = await runToBlow(run, scene);
    await run(3000);
    expect(scene.fed).toHaveLength(fed);
    await run(3000);
    expect(scene.fed.length).toBeGreaterThan(fed);
  });

  it('shows the health of each hero as the replay plays', async () => {
    const scene = fakeBattleScene();
    await renderReplay(fakeGame(() => Promise.resolve(settled())), scene);
    await waitFor(() => { expect(scene.resets).toHaveLength(1); });
    expect(await screen.findByRole('meter', { name: 'Bram health' })).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Tansy health' })).toBeInTheDocument();
  });

  it('says Loading until the read answers', async () => {
    let answer: (replayed: ReplayedView) => void = () => undefined;
    // The page is not stable while the read is under way, so the render is waited for after it answers.
    const view = renderReplay(fakeGame(() => new Promise((resolve) => { answer = resolve; })));
    expect(await screen.findByText('Loading…')).toBeInTheDocument();
    expect(panel().getByRole('heading', { name: 'Replay', level: 2 })).toBeInTheDocument();
    answer(settled());
    await view;
    expect(await panel().findByRole('heading', { name: 'Pine logs from the near woods', level: 2 })).toBeInTheDocument();
  });

  it('says a replay stored before the battles changed is unavailable, and plays none of it, with the rest of the page', async () => {
    const scene = fakeBattleScene();
    const old = { ...played.timeline, schemaVersion: played.timeline.schemaVersion - 1 };
    await renderReplay(fakeGame(() => Promise.resolve(settled(old))), scene);
    expect(await screen.findByText('Replay unavailable: this adventure was played before the battles changed.')).toHaveRole('alert');
    expect(panel().getByText('Job done.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Playback' })).not.toBeInTheDocument();
    expect(scene.resets).toHaveLength(0);
  });

  it('says a settled replay whose timeline the hub could not give could not be read, and plays none of it, with the rest of the page', async () => {
    const scene = fakeBattleScene();
    await renderReplay(fakeGame(() => Promise.resolve(settled(null))), scene);
    expect(await panel().findByText('The replay could not be read.')).toHaveRole('alert');
    expect(panel().queryByText(/battles changed/)).not.toBeInTheDocument();
    expect(panel().getByText('Job done.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Playback' })).not.toBeInTheDocument();
    expect(scene.resets).toHaveLength(0);
  });

  it('stops the replay it left when the page goes on to another one', async () => {
    const scene = fakeBattleScene();
    let answer: (replayed: ReplayedView | null) => void = () => undefined;
    const game = fakeGame((id) => (id === 'a9' ? Promise.resolve(settled()) : new Promise((resolve) => { answer = resolve; })));
    const { router, frames } = await renderReplay(game, scene);
    await waitFor(() => { expect(scene.resets).toHaveLength(1); });

    const going = router.navigateByUrl('/replays/b2');
    expect(await screen.findByText('Loading…')).toBeInTheDocument();
    // The page is not stable while the read is under way, so the frames are run by hand, not with `run`.
    const fed = scene.fed.length;
    frames.advance(10_000);
    expect(scene.fed).toHaveLength(fed);
    answer(null);
    await going;
    expect(await panel().findByText('No such replay.')).toBeInTheDocument();
    expect(game.reads).toEqual(['a9', 'b2']);
  });

  it('says there is no such replay for an id the hub answers none for', async () => {
    await renderReplay(fakeGame(() => Promise.resolve(null)));
    expect(await panel().findByText('No such replay.')).toBeInTheDocument();
    expect(panel().getByRole('link', { name: 'Back to Camp' })).toHaveAttribute('href', '/');
  });

  it("says there is no such replay for the player's own adventure still open, which has no timeline to play", async () => {
    await renderReplay(fakeGame(() => Promise.resolve({ ...settled(null), status: 'OPEN', settledAt: null, result: null })));
    expect(await panel().findByText('No such replay.')).toBeInTheDocument();
  });

  it('says so, as an alert, when the replay could not be read', async () => {
    await renderReplay(fakeGame(() => Promise.reject(new ApiError('the hub answered 502', null))));
    expect(await panel().findByText('The replay could not be read.')).toHaveRole('alert');
    expect(panel().getByRole('link', { name: 'Back to Camp' })).toBeInTheDocument();
  });
});
