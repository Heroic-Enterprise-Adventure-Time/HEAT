import { Component, computed, input } from '@angular/core';

import { type GaugeView, MARKS_WORDS, placeWords, shareWords, SMELTING_MARKS } from './smelting-play';

/**
 * The smelting mini game's gauge (Issue-491; game.md, "Crafting"): an
 * upright scale with the band the heat is to be kept in and the heat itself,
 * and beside it where the heat is in words, the seconds left, and a meter of
 * how much of the play the heat has spent in the band, marked where the good
 * and the perfect tiers begin. It draws what a play says of itself
 * (`SmeltingPlay.view`) and holds nothing: the page's frame loop moves it.
 * Where the heat is against the band is said in words too, so that it is not
 * read from colour alone (angular.md, rule 14).
 */
@Component({
  selector: 'heat-smelting-gauge',
  templateUrl: './smelting-gauge.html',
  styleUrl: './smelting-gauge.css',
})
export class SmeltingGauge {
  readonly view = input.required<GaugeView>();
  protected readonly marks = SMELTING_MARKS;
  protected readonly marksWords = MARKS_WORDS;
  protected readonly place = computed(() => placeWords(this.view().place));
  protected readonly share = computed(() => shareWords(this.view()));
  /** The heat as the meter's value: a whole number in 100. */
  protected readonly heat = computed(() => Math.round(this.view().heat));
}
