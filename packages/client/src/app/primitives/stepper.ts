import { Component, input, output } from '@angular/core';

import type { Steps } from './steps';

/**
 * A stepper (Issue-386, Issue-490): an amount set by steps in place of a
 * number field, `−100 −10 −1 [amount] +1 +10 +100`, as a caravan's cargo and
 * a craft's count are. It is a group named for what it counts, and each
 * button says its step and that name, "+10 pine logs", so that one stepper's
 * buttons are told from another's. The amount is the content given, a
 * resource chip or a number, and is a status, so a step is heard. The
 * buttons and where each lands are the caller's arithmetic (`stepsOf`): the
 * stepper holds no amount of its own.
 */
@Component({
  selector: 'heat-stepper',
  templateUrl: './stepper.html',
  styleUrl: './stepper.css',
})
export class Stepper {
  /** What is counted, in the player's words. */
  readonly name = input.required<string>();
  readonly steps = input.required<Steps>();
  /** The amount a button set, already clamped. */
  readonly stepped = output<number>();
}
