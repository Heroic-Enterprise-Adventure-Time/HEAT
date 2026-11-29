import { Component, input, output } from '@angular/core';

/** What the two buttons say, and what the line and the pair of buttons are called for a screen reader. */
const PUT_AWAY = 'Put away';
const TIPS_OFF = 'Turn off tips';
const GROUP_LABEL = 'This tip';
const LINE_LABEL = 'Tip';

/**
 * The line a prompting lesson says (Issue-452; decision 0066): one short
 * sentence at the top of the content area's panel, with "Put away", which
 * puts that one lesson away, and "Turn off tips", which is the Handbook's
 * switch. It stands in the panel's own flow and over nothing (decision 0065).
 * The sentence arrives with no action of the player's and is news to them,
 * so it is in a live region that is in the page before it has words and
 * empty until then (angular.md, rule 14); the buttons are beside the region
 * and not in it, so they are not read out with every line. It shows what it
 * is given and decides nothing: the page that shows it, the camp or the
 * adventure's, says which lesson prompts (Issue-453). The region is named,
 * so that it is told apart from another live region on the same page, as
 * the adventure's carrying line is.
 */
@Component({
  selector: 'heat-lesson-line',
  templateUrl: './lesson-line.html',
  styleUrl: './lesson-line.css',
})
export class LessonLine {
  /** The sentence, or null while no lesson prompts. */
  readonly line = input.required<string | null>();
  /** The player put this lesson away. */
  readonly putAway = output();
  /** The player turned the tips off. */
  readonly tipsOff = output();

  protected readonly putAwayLabel = PUT_AWAY;
  protected readonly tipsOffLabel = TIPS_OFF;
  protected readonly groupLabel = GROUP_LABEL;
  protected readonly lineLabel = LINE_LABEL;
}
