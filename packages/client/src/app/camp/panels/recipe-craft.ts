import { Component, computed, inject, input, signal } from '@angular/core';

import { type CraftRefusal, Game, type RecipeOffer } from '../../game';
import { refusalWords } from '../../hub';
import { HeroTile } from '../../primitives/hero-tile';
import { Icon } from '../../primitives/icon';
import { ResourceChip } from '../../primitives/resource-chip';
import { Stepper } from '../../primitives/stepper';
import { batchMakes, batchTakes, countOf, countSteps, crafterWords, madeWords, mostWords } from './crafting-words';

/** The hub's refusals of a craft, by type, in the player's words; any other is shown as the hub put it. */
const REFUSALS: Readonly<Record<CraftRefusal, string>> = {
  Requires: 'The camp needs a higher level of this facility first.',
  HeroDead: 'The hero picked is dead.',
  HeroRetired: 'The hero picked has retired.',
  HeroNotHere: 'The hero picked is not at this camp.',
  HeroAdventuring: 'The hero picked is on an adventure.',
  InsufficientResources: 'The camp cannot pay for this now.',
  WarehouseFull: 'The warehouse has no room for what this makes.',
  Conflict: 'The camp changed while crafting, and nothing was crafted. Try again.',
};

/** Numbers each recipe's ids, unique on the page. */
let recipes = 0;

/**
 * One recipe of a facility, inside the facility's panel (Issue-490; game.md,
 * "Crafting"): what a batch takes beside the camp's balance, what it makes
 * beside the room the warehouse has left, the heroes here who can craft it,
 * the best at its trait first and picked until the player picks another, the
 * count, set by steps as a caravan's cargo is, and the control, disabled with
 * the reason when the camp cannot craft even one. A refusal from the hub is
 * shown in place, and a craft done says what it made.
 */
@Component({
  selector: 'heat-recipe-craft',
  imports: [HeroTile, Icon, ResourceChip, Stepper],
  templateUrl: './recipe-craft.html',
  styleUrl: './panel.css',
})
export class RecipeCraft {
  private readonly game = inject(Game);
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

  /** The hero the player picked, by id; null until they pick. */
  private readonly picked = signal<string | null>(null);
  /** Who crafts: the hero picked while they still can, and otherwise the best at the trait; null where nobody here can. */
  protected readonly crafter = computed(() => {
    const crafters = this.offer().crafters;
    return crafters.find((c) => c.hero.id === this.picked()) ?? crafters[0] ?? null;
  });

  /** Whether a craft is under way, while the hub answers. */
  protected readonly pending = signal(false);
  /** The hub's last refusal; cleared by the next try. */
  protected readonly refused = signal<string | null>(null);
  /** What the last craft made, in words; cleared by the next try. */
  protected readonly made = signal<string | null>(null);

  protected pick(heroId: string): void {
    this.picked.set(heroId);
  }

  /** A count as the stepper set it, already clamped (`countSteps`). */
  protected setCount(count: number): void {
    this.asked.set(count);
  }

  protected async craft(heroId: string): Promise<void> {
    this.refused.set(null);
    this.made.set(null);
    this.pending.set(true);
    try {
      this.made.set(madeWords(await this.game.craft(this.offer().id, heroId, this.count())));
    } catch (e) {
      this.refused.set(refusalWords(e, REFUSALS));
    } finally {
      this.pending.set(false);
    }
  }
}
