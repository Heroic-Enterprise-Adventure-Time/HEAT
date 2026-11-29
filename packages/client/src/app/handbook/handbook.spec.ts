import { signal } from '@angular/core';
import { screen, within } from '@testing-library/angular/zoneless';

import { must } from '@heat/engine';

import { routes } from '../app.routes';
import { Game, type PlayerView } from '../game';
import { loadLessonRecord, saveLessonRecord } from '../lessons/lesson-record';
import { Session } from '../session';
import { fakeIcons } from '../testing/fake-icons';
import { fakeSession, PLAYER } from '../testing/fake-session';
import { NEW_PLAYER, newHero } from '../testing/new-player';
import { pageItems } from '../testing/page';
import { renderAt } from '../testing/render-at';
import { wordsOf } from '../testing/texts-of';

/** The Handbook as the application reaches it, for a signed-in player whose data is the one given. */
async function renderHandbook(player: PlayerView | null, url = '/handbook', error: string | null = null) {
  const view = await renderAt(url, routes, [
    { provide: Session, useValue: fakeSession(PLAYER) },
    { provide: Game, useValue: { player: signal(player), location: signal('highcrag'), error: signal(error) } },
    fakeIcons,
  ]);
  await screen.findByRole('heading', { name: 'Lessons' });
  return view;
}

/** A player with one villager, who has done nothing else: the first lesson is theirs by their data alone. */
const withWren: PlayerView = { ...NEW_PLAYER, heroes: [newHero()] };

const lessons = () => pageItems('Lessons');
const lesson = (title: string) => within(must(lessons().find((item) => within(item).queryAllByText(title).length > 0), 'the lesson ' + title));
const reset = (title: string) => screen.getByRole('button', { name: `Reset ${title}` });
const tips = () => screen.getByRole('button', { name: 'Tips' });

describe('the Handbook (Issue-451)', () => {
  it('opens on its lessons, with the way back to the camp the player was at', async () => {
    const { router } = await renderHandbook(withWren);
    expect(router.url).toBe('/handbook/lessons');
    expect(screen.getByRole('heading', { name: 'Handbook', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Camp' })).toHaveAttribute('href', '/camp/highcrag');
  });

  it('says it is loading until the player is read, and shows no switch that the record could contradict', async () => {
    saveLessonRecord('p1', { version: 1, tips: false, lessons: {} });
    await renderHandbook(null);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tips' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Lessons' })).not.toBeInTheDocument();
  });

  it('says why the player could not be read, in place of loading', async () => {
    await renderHandbook(null, '/handbook', 'The hub did not answer.');
    expect(screen.getByRole('alert')).toHaveTextContent('The hub did not answer.');
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tips' })).not.toBeInTheDocument();
  });

  it('lists every lesson with its state in words and its Reset', async () => {
    await renderHandbook(withWren);
    expect(wordsOf(lessons())).toEqual([
      'Recruit a hero Done Reset Recruit a hero',
      'Send a party Not yet Reset Send a party',
      'Retreat Not yet Reset Retreat',
      'Watch a battle Not yet Reset Watch a battle',
      'Recruit a specialist Not yet Reset Recruit a specialist',
      'Build Not yet Reset Build',
      "A facility's jobs Not yet Reset A facility's jobs",
      'Force an action Not yet Reset Force an action',
      'Retire a hero Not yet Reset Retire a hero',
    ]);
    // A lesson not yet done has nothing to reset.
    expect(reset('Recruit a hero')).toBeEnabled();
    expect(reset('Send a party')).toBeDisabled();
  });

  it('shows a lesson put away as put away, which a reset returns to not yet', async () => {
    saveLessonRecord('p1', { version: 1, tips: true, lessons: { build: { seen: false, putAway: true, reset: false } } });
    const { user } = await renderHandbook(withWren);
    expect(lesson('Build').getByText('Put away')).toBeInTheDocument();
    await user.click(reset('Build'));
    expect(lesson('Build').getByText('Not yet')).toBeInTheDocument();
  });

  it('resets a lesson to not yet, and keeps that under the player, so that their data no longer answers for it', async () => {
    const { user } = await renderHandbook(withWren);
    await user.click(reset('Recruit a hero'));
    expect(lesson('Recruit a hero').getByText('Not yet')).toBeInTheDocument();
    expect(reset('Recruit a hero')).toBeDisabled();
    expect(loadLessonRecord('p1').lessons).toEqual({ 'recruit-a-hero': { seen: false, putAway: false, reset: true } });
  });

  it('turns the tips off and on with its switch, and keeps the choice under the player', async () => {
    const { user } = await renderHandbook(withWren);
    expect(tips()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('On')).toBeInTheDocument();
    await user.click(tips());
    expect(tips()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(loadLessonRecord('p1').tips).toBe(false);
    // The switch changes nothing of what was accomplished.
    expect(lesson('Recruit a hero').getByText('Done')).toBeInTheDocument();
    await user.click(tips());
    expect(loadLessonRecord('p1').tips).toBe(true);
  });

  it('shows the switch as the browser kept it', async () => {
    saveLessonRecord('p1', { version: 1, tips: false, lessons: {} });
    await renderHandbook(withWren, '/handbook/lessons');
    expect(tips()).toHaveAttribute('aria-pressed', 'false');
  });
});
