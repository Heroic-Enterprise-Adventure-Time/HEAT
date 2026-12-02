import { Component, computed, input } from '@angular/core';

import type { StageBox } from '../scene/forge-layout';
import { type GaugeView, placeWords, secondsWords, SHARE_LINE_WIDEST, shareLine, shareWords, SMELTING_MARKS } from './smelting-play';

/**
 * The smelting mini game's gauge (Issue-491; game.md, "Crafting"): an
 * upright scale with the band the heat is to be kept in and the heat itself,
 * and, apart from it, the readings: where the heat is in words, the seconds
 * left, and a meter of how much of the play the heat has spent in the band,
 * marked where the good and the perfect tiers begin. It draws what a play
 * says of itself (`SmeltingPlay.view`) and holds nothing: the page's frame
 * loop moves it. Where the heat is against the band is said in words too, so
 * that it is not read from colour alone (angular.md, rule 14).
 *
 * It stands over the stage (Issue-499): it has no box of its own, and its
 * two parts are placed against the stage, the readings in the top corner and
 * the scale in `box`, beside the furnace of the scene under it. The scale
 * is drawn once the scene has said where that is, and not before: the
 * readings say where the heat is in the meantime. The readings keep one
 * width through a play, the width of the longest their share line can say
 * (Issue-502).
 */
@Component({
  selector: 'heat-smelting-gauge',
  templateUrl: './smelting-gauge.html',
  styleUrl: './smelting-gauge.css',
})
export class SmeltingGauge {
  readonly view = input.required<GaugeView>();
  /** Where the scale stands, in the stage's CSS pixels; null until the scene has said, and the scale is not drawn until then. */
  readonly box = input<StageBox | null>(null);
  protected readonly marks = SMELTING_MARKS;
  protected readonly place = computed(() => placeWords(this.view().place));
  protected readonly seconds = computed(() => secondsWords(this.view().secondsLeft));
  protected readonly share = computed(() => shareWords(this.view()));
  protected readonly shareLine = computed(() => shareLine(this.view()));
  /** The longest the share line can say, held under it unseen, which the readings take their width from. */
  protected readonly widest = SHARE_LINE_WIDEST;
  /** The heat as the meter's value: a whole number in 100. */
  protected readonly heat = computed(() => Math.round(this.view().heat));
}
