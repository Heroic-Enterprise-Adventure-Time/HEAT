import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { Game } from '../game';
import { BackLink } from '../primitives/back-link';

/**
 * The Handbook's page, `/handbook`, outside any camp (Issue-451; decision
 * 0066; game.md, "The Handbook and its lessons"): below the header bar, one
 * region in the region frame at a width that reads well, with a link back to
 * the camp last on screen, and no scene, no facility menu and no bottom nav,
 * because it is a place to read and nothing on it is done in a camp. Each of
 * its sections is a child route shown in its outlet; the lessons are the
 * first and, for now, the only one, so the page has no list of sections yet.
 */
@Component({
  selector: 'heat-handbook',
  imports: [BackLink, RouterOutlet],
  templateUrl: './handbook.html',
  styleUrl: './handbook.css',
})
export class Handbook {
  protected readonly game = inject(Game);
}
