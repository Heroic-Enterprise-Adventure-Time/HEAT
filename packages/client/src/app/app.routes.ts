import { inject } from '@angular/core';
import { type CanActivateFn, Router, type Routes } from '@angular/router';

import { Camp } from './camp/camp';
import { HallPanel } from './camp/panels/hall-panel';
import { Home } from './home/home';
import { Session } from './session';

/**
 * A camp is for a signed-in player; anyone else is sent to the home page and
 * its sign-in, and the session keeps the path refused, so that sign-in
 * returns to it (Issue-96).
 */
export const signedIn: CanActivateFn = (_route, state) => {
  const session = inject(Session);
  if (session.user()) return true;
  session.keep(state.url);
  return inject(Router).createUrlTree(['/']);
};

/**
 * The addresses (Issue-89): the home page, and a camp with its panel as a
 * path, `/camp/<location>/<facility>` or `/camp/<location>/heroes-hall/heroes/<id>`,
 * so a hero's card sits under the hall; another player's hero seen about the
 * camp is `/camp/<location>/seen/<id>`, under no facility. A job's detail
 * sits under the job board, `/camp/<location>/job-board/jobs/<id>`, or under
 * the facility that posts it, `/camp/<location>/mine/jobs/<id>` (Issue-133); the
 * secondary views behind a panel's "more" menu are its children, the board's
 * `job-board/recent` and a job's `<job>/replays` (decision 0061); a
 * recipe's mini game sits under the facility that offers it,
 * `/camp/<location>/forge/recipes/<recipe>`, with the hero and the count in
 * the query (Issue-491), and is played in the stage, which shows the
 * forge's working scene while the forge's panel or a page under it is open
 * (Issue-499); and the
 * open adventure is `/adventure`, outside any camp (Issue-115), and any settled
 * adventure's replay is `/replays/<id>`, beside it (Issue-290). The Handbook
 * is `/handbook`, outside any camp too, with its sections under it, the
 * lessons at `/handbook/lessons`, where it opens (Issue-451; decision 0066).
 * Anything else goes home, which sends a signed-in player on to their camp.
 * Every panel but the hall, where a camp opens, is loaded on first use, so
 * the first load carries only the hall (Issue-491; angular.md, rule 8).
 */
export const routes: Routes = [
  { path: '', component: Home, pathMatch: 'full' },
  {
    path: 'camp/:location',
    component: Camp,
    canActivate: [signedIn],
    children: [
      { path: '', redirectTo: 'heroes-hall', pathMatch: 'full' },
      { path: 'heroes-hall', component: HallPanel },
      { path: 'heroes-hall/heroes/:hero', loadComponent: () => import('./camp/panels/hero-card').then((m) => m.HeroCard) },
      { path: 'job-board', loadComponent: () => import('./camp/panels/job-board-panel').then((m) => m.JobBoardPanel) },
      { path: 'job-board/recent', loadComponent: () => import('./camp/panels/recent-panel').then((m) => m.RecentPanel) },
      { path: 'job-board/jobs/:job', loadComponent: () => import('./camp/panels/job-panel').then((m) => m.JobPanel) },
      { path: 'job-board/jobs/:job/replays', loadComponent: () => import('./camp/panels/job-replays-panel').then((m) => m.JobReplaysPanel) },
      { path: 'seen/:hero', loadComponent: () => import('./camp/panels/seen-hero-card').then((m) => m.SeenHeroCard) },
      { path: ':facility', loadComponent: () => import('./camp/panels/facility-panel').then((m) => m.FacilityPanel) },
      { path: ':facility/jobs/:job', loadComponent: () => import('./camp/panels/job-panel').then((m) => m.JobPanel) },
      { path: ':facility/jobs/:job/replays', loadComponent: () => import('./camp/panels/job-replays-panel').then((m) => m.JobReplaysPanel) },
      { path: ':facility/recipes/:recipe', loadComponent: () => import('./camp/panels/craft-game').then((m) => m.CraftGame) },
    ],
  },
  // Loaded on first use, so the engine that plays it is a chunk of its own (Issue-15).
  { path: 'adventure', loadComponent: () => import('./adventure/adventure').then((m) => m.Adventure), canActivate: [signedIn] },
  // The replay plays in the same scene, so it shares the battle's chunks.
  { path: 'replays/:id', loadComponent: () => import('./adventure/replay').then((m) => m.Replay), canActivate: [signedIn] },
  // A place to read, not needed at first load: the page and its sections are loaded on first use (Issue-451).
  {
    path: 'handbook',
    loadComponent: () => import('./handbook/handbook').then((m) => m.Handbook),
    canActivate: [signedIn],
    children: [
      { path: '', redirectTo: 'lessons', pathMatch: 'full' },
      { path: 'lessons', loadComponent: () => import('./handbook/lessons-section').then((m) => m.LessonsSection) },
    ],
  },
  // The shared primitives in every state, for review at the stack's URL (Issue-384): samples only, so no sign-in.
  { path: 'gallery', loadComponent: () => import('./gallery/gallery').then((m) => m.Gallery) },
  { path: '**', redirectTo: '' },
];
