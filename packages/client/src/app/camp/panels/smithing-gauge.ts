import { Component, computed, input } from '@angular/core';
import { range } from 'es-toolkit';

import type { StageBox } from '../scene/work-layout';
import {
  type BlowMark,
  blowWords,
  markWords,
  placeWords,
  SCORE_LINE_WIDEST,
  scoreLine,
  scoreShare,
  scoreWords,
  SMITHING_BLOWS,
  SMITHING_MARKS,
  SMITHING_ZONES,
  type SmithingView,
} from './smithing-play';

/** What a pip is drawn as: a blow as it landed, or one not yet spent. Exported for the spec, which reads a pip by it (angular-detail.md, "Rule 15"). */
export type Pip = BlowMark | 'left';

/** A pip's class, by what it shows: a blow struck off the mark and one not struck are drawn alike, and told apart by their words. */
export const PIP_CLASS: Readonly<Record<Pip, string>> = { true: 'pip-true', near: 'pip-near', miss: 'pip-miss', unstruck: 'pip-miss', left: 'pip-left' };

/** What a pip says of a blow not yet spent. */
const LEFT_WORDS = 'To come';

/**
 * The smithing mini game's gauge (Issue-506; game.md, "Crafting"): an
 * upright bar with the mark the blow asks for, the stretch near it and the
 * marker that runs along it, and, apart from it, the readings: which blow
 * the play is at, a pip for each blow, how the last landed in words, and a
 * meter of the score against the best, marked where the good and the
 * perfect tiers begin. It draws what a play says of itself
 * (`SmithingPlay.view`) and holds nothing: the page's frame loop moves it.
 * How a blow landed is said in words, the last blow's in a line of its own
 * and every blow's in its pip, a list a screen reader reads, and in the
 * pip's shape, full, half, struck through or empty, so that it is not read
 * from colour alone (angular.md, rule 14).
 *
 * It stands over the stage, as the smelting gauge does (Issue-499): it has
 * no box of its own, and its two parts are placed against the stage, the
 * readings in the top corner and the bar in `box`, beside the anvil of the
 * scene under it. The bar is drawn once the scene has said where that is,
 * and not before. The readings keep one width through a play, the width of
 * the longest their score line can say (Issue-502).
 */
@Component({
  selector: 'heat-smithing-gauge',
  templateUrl: './smithing-gauge.html',
  styleUrl: './smithing-gauge.css',
})
export class SmithingGauge {
  readonly view = input.required<SmithingView>();
  /** Where the bar stands, in the stage's CSS pixels; null until the scene has said, and the bar is not drawn until then. */
  readonly box = input<StageBox | null>(null);
  protected readonly marks = SMITHING_MARKS;
  /** The mark and the stretch near it, each by its height on the bar and its foot, in 100; null once every blow is spent. */
  protected readonly zones = computed(() => {
    const { mark } = this.view();
    if (mark === null) return null;
    return { true: { size: SMITHING_ZONES.true, foot: mark - SMITHING_ZONES.true / 2 }, near: { size: SMITHING_ZONES.near, foot: mark - SMITHING_ZONES.near / 2 } };
  });
  protected readonly place = computed(() => placeWords(this.view()));
  /** The marker as the meter's value: a whole number in 100. */
  protected readonly marker = computed(() => Math.round(this.view().marker));
  protected readonly blow = computed(() => blowWords(this.view()));
  /** A pip for each blow of a play, by its shape and in words: those spent as they landed, and the rest left. */
  protected readonly pips = computed(() => {
    const { blows } = this.view();
    return range(SMITHING_BLOWS).map((i) => {
      const pip: Pip = blows[i] ?? 'left';
      return { shape: PIP_CLASS[pip], words: pip === 'left' ? LEFT_WORDS : markWords(pip) };
    });
  });
  /** How the last blow landed; nothing before the first is spent. */
  protected readonly last = computed(() => {
    const last = this.view().blows.at(-1);
    return last === undefined ? '' : markWords(last);
  });
  protected readonly score = computed(() => scoreShare(this.view().score));
  protected readonly scoreWords = computed(() => scoreWords(this.view()));
  protected readonly scoreLine = computed(() => scoreLine(this.view()));
  /** The longest the score line can say, held under it unseen, which the readings take their width from. */
  protected readonly widest = SCORE_LINE_WIDEST;
}
