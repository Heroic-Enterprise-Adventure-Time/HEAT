import { ApplicationInitStatus, importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Routes } from '@angular/router';
import { screen } from '@testing-library/angular/zoneless';
import { ApolloTestingModule } from 'apollo-angular/testing';

import { appConfig } from './app.config';
import { routes, signedIn } from './app.routes';
import { Config } from './config';
import { Session, type SessionUser } from './session';
import { Blank } from './testing/blank';
import { renderAt } from './testing/render-at';

describe('App', () => {
  it('routes the empty path to the home page', async () => {
    // The game needs a client of the hub; signed out, it sends nothing.
    await renderAt('/', routes, [importProvidersFrom(ApolloTestingModule)]);
    expect(screen.getByRole('heading', { name: 'HEAT', level: 1 })).toBeInTheDocument();
  });

  // The application's own providers, initializers included: the test runner
  // serves no config.json, so the configuration records its failure and the
  // session reports sign-in unavailable, which is the page's third state.
  // What this guards is the initializer itself running to the end in an
  // injection context (NG0203 was found in the browser, not by a test).
  it('runs the configuration and the session before the first render', async () => {
    TestBed.configureTestingModule({ providers: appConfig.providers });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    expect(TestBed.inject(Config).value()).toBeNull();
    expect(TestBed.inject(Config).error()).toBeTruthy();
    expect(TestBed.inject(Session).error()).toContain('configuration did not load');
  });
});

describe('signedIn', () => {
  // The guard on a path of its own, reached through the router as the
  // application reaches it, so that it is given the router's own snapshots.
  const guarded: Routes = [
    { path: '', component: Blank },
    { path: 'camp', canActivate: [signedIn], children: [{ path: '**', component: Blank }] },
  ];

  /** Navigates to a URL behind the guard, with a session that is or is not signed in: where the router ended, and what the session kept. */
  async function guard(user: SessionUser | null, url: string) {
    const kept: string[] = [];
    const session = { user: signal(user), keep: (path: string) => void kept.push(path) };
    const { router } = await renderAt(url, guarded, [{ provide: Session, useValue: session }]);
    return { at: router.url, kept };
  }

  it('lets a signed-in player into the camp and keeps nothing', async () => {
    const { at, kept } = await guard({ email: null, name: null, accessToken: 'access' }, '/camp/millbrook/mine');
    expect(at).toBe('/camp/millbrook/mine');
    expect(kept).toEqual([]);
  });

  it('sends a signed-out player home and keeps the path refused', async () => {
    const { at, kept } = await guard(null, '/camp/millbrook/heroes-hall/heroes/h1');
    expect(at).toBe('/');
    expect(kept).toEqual(['/camp/millbrook/heroes-hall/heroes/h1']);
  });
});
