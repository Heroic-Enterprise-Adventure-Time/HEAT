import { Component, computed, inject, input, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import type { RecipeOffer } from '../../game';
import { HeroTile } from '../../primitives/hero-tile';
import { Icon } from '../../primitives/icon';
import { ResourceChip } from '../../primitives/resource-chip';
import { Stepper } from '../../primitives/stepper';
import { batchMakes, batchTakes, countOf, countSteps, crafterWords, mostWords, upgradedWords } from './crafting-words';

/** Numbers each recipe's ids, unique on the page. */
let recipes = 0;

/**
 * One recipe of a facility, inside the facility's panel (Issue-490; game.md,
 * "Crafting"): what a batch takes beside the camp's balance, what it makes
 * beside the room the warehouse has left, what one of it is made as on a
 * roll won where the recipe has an upgraded output (Issue-492), the heroes
 * here who can craft it,
 * the best at its trait first and picked until the player picks another, the
 * count, set by steps as a caravan's cargo is, and the control, disabled with
 * the reason when the camp cannot craft even one. The control crafts nothing
 * itself: it opens the recipe's mini game, a panel under this one, with the
 * hero and the count in the address, where the craft is made, played or not
 * (Issue-491).
 */
@Component({
  selector: 'heat-recipe-craft',
  imports: [HeroTile, Icon, ResourceChip, Stepper],
  templateUrl: './recipe-craft.html',
  styleUrl: './panel.css',
})
export class RecipeCraft {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly offer = input.required<RecipeOffer>();
  protected readonly titleId = `recipe-${++recipes}-title`;
  protected readonly crafterWords = crafterWords;

  /** The count the player set; what is shown and sent is held to what the camp can craft now (`countOf`). */
  private readonly asked = signal(1);
  protected readonly count = computed(() => countOf(this.asked(), this.offer().most));
  protected readonly steps = computed(() => countSteps(this.count(), this.offer().most));
  protected readonly takes = computed(() => batchTakes(this.offer(), this.count()));
  protected readonly makes = computed(() => batchMakes(this.offer(), this.count()));
  protected readonly most = computed(() => mostWords(this.offer().most));
  protected readonly upgradedWords = computed(() => upgradedWords(this.offer()));

  /** The hero the player picked, by id; null until they pick. */
  private readonly picked = signal<string | null>(null);
  /** Who crafts: the hero picked while they still can, and otherwise the best at the trait; null where nobody here can. */
  protected readonly crafter = computed(() => {
    const crafters = this.offer().crafters;
    return crafters.find((c) => c.hero.id === this.picked()) ?? crafters[0] ?? null;
  });

  protected pick(heroId: string): void {
    this.picked.set(heroId);
  }

  /** A count as the stepper set it, already clamped (`countSteps`). */
  protected setCount(count: number): void {
    this.asked.set(count);
  }

  /** Opens the recipe's mini game for this hero and this count: `recipes/<id>` under the facility's panel. */
  protected async craft(heroId: string): Promise<void> {
    await this.router.navigate(['recipes', this.offer().id], { relativeTo: this.route, queryParams: { hero: heroId, count: this.count() } });
  }
}
