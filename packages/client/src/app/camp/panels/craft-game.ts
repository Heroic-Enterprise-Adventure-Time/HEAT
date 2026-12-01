import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';

import { FRAME_LOOP } from '../../frame-loop';
import { type CraftRefusal, type CraftView, Game } from '../../game';
import { Refusal, refusalWords } from '../../hub';
import { BackLink } from '../../primitives/back-link';
import { REDUCED_MOTION } from '../../reduced-motion';
import { CampState } from '../camp-state';
import { bonusWords, type CraftOrder, craftOrder, madeWords, oddsWords, orderWords, tierWords } from './crafting-words';
import { SmeltingGauge } from './smelting-gauge';
import { SMELTING_SECONDS, SmeltingPlay } from './smelting-play';

/** The hub's refusals of a craft, by type, in the player's words; any other is shown as the hub put it. */
const REFUSALS: Readonly<Record<CraftRefusal, string>> = {
  EngineUpdated: 'The game was updated while this was played, so nothing was crafted. Go back, and the page loads the new game.',
  Requires: 'The camp needs a higher level of this facility first.',
  HeroDead: 'The hero picked is dead.',
  HeroRetired: 'The hero picked has retired.',
  HeroNotHere: 'The hero picked is not at this camp.',
  HeroAdventuring: 'The hero picked is on an adventure.',
  InsufficientResources: 'The camp cannot pay for this now.',
  WarehouseFull: 'The warehouse has no room for what this makes.',
  Conflict: 'The camp changed while crafting, and nothing was crafted. Try again.',
};

/**
 * Where a craft stands on its page: not begun; being played; sent, while the
 * hub answers; made; or refused, by the hub or by a failure to reach it.
 */
type Stage = 'ready' | 'playing' | 'sending' | 'made' | 'refused';

/** A craft the hub did not make: why, in the player's words, and whether sending it again can help. */
interface Refused {
  readonly words: string;
  readonly again: boolean;
}

/**
 * A recipe's mini game, `/camp/<location>/<facility>/recipes/<recipe>` with
 * the hero and the count in the query (Issue-491; game.md, "Crafting";
 * decision 0070): the panel a recipe's Craft button opens, where the craft
 * is made. The player holds one button to raise the heat and lets go to let
 * it fall, keeping it in a band that drifts; the play starts at the first
 * press and runs its length, and the page then sends the log of presses to
 * the hub, which plays it again to a tier and rolls. "Craft without playing"
 * sends an empty log, the standard tier, so nobody has to play. Smelting is
 * the one mini game there is, so the page plays that; smithing's is
 * Issue-492's.
 *
 * The request's id is made when the page opens, because it seeds the play
 * and the hub's replay of it; a craft sent again after a failure is the same
 * request, so it is made once. The craft is the one the address asks for as
 * the camp stands, and is taken as it is when the play begins or the craft
 * is sent: the camp is read again after a craft, and may then offer none.
 * Leaving the page before the play ends crafts nothing, since nothing is
 * sent before then. The play is stepped by the page's frame loop, so it
 * stands still in a hidden tab. For a player who asked for less motion the
 * gauge still moves when played, since the motion is the game, and the page
 * leads with the craft that needs none (angular.md, rule 23).
 */
@Component({
  selector: 'heat-craft-game',
  imports: [BackLink, SmeltingGauge],
  templateUrl: './craft-game.html',
  styleUrl: './panel.css',
  host: {
    // The button is let go wherever the pointer is when it lifts, and when the window loses the keyboard.
    '(document:pointerup)': 'release()',
    '(document:pointercancel)': 'release()',
    '(window:blur)': 'release()',
  },
})
export class CraftGame {
  private readonly camp = inject(CampState);
  private readonly game = inject(Game);
  private readonly route = inject(ActivatedRoute);
  private readonly frames = inject(FRAME_LOOP);
  /** Whether the player asked for less motion, read as the page opens. */
  protected readonly still = inject(REDUCED_MOTION)();

  private readonly params = toSignal(this.route.paramMap);
  private readonly query = toSignal(this.route.queryParamMap);
  private readonly facility = computed(() => this.camp.facility(this.params()?.get('facility')));
  /** Where the way back goes, by name. */
  protected readonly facilityName = computed(() => this.facility()?.name ?? 'the camp');

  /** The craft the address asks for, as the camp stands now; null while the camp is not read, and where it cannot make it. */
  private readonly asked = computed(() => {
    const [facility, params, query] = [this.facility(), this.params(), this.query()];
    return facility && params && query ? craftOrder(this.game.recipes(facility.kind), params.get('recipe'), query.get('hero'), query.get('count')) : null;
  });
  /** The craft as it was when the play began or it was sent. */
  private readonly taken = signal<CraftOrder | null>(null);
  protected readonly order = computed(() => this.taken() ?? this.asked());
  protected readonly summary = computed(() => {
    const order = this.order();
    return order ? orderWords(order) : '';
  });
  protected readonly odds = computed(() => {
    const order = this.order();
    return order ? oddsWords(order.crafter) : '';
  });

  /** The craft's request id, which seeds the play: a UUID in lower case, as the hub reads it. */
  private readonly requestId = crypto.randomUUID();
  private readonly play = new SmeltingPlay(this.requestId);
  protected readonly gauge = signal(this.play.view());
  protected readonly stage = signal<Stage>('ready');
  /** Whether the button is held down now. */
  protected readonly held = signal(false);
  /** The log last sent, for sending the same request again; null until a craft is sent. */
  private readonly sent = signal<readonly number[] | null>(null);
  private stop: () => void = () => undefined;

  protected readonly made = signal<CraftView | null>(null);
  protected readonly refused = signal<Refused | null>(null);
  /**
   * The gauge is shown until a craft is sent unplayed: a play's last reading
   * stays beside its result, whatever its log holds, since a press shorter
   * than a tick is a play with an empty log.
   */
  protected readonly gaugeShown = signal(true);
  protected readonly playable = computed(() => this.stage() === 'ready' || this.stage() === 'playing');
  /** What the page says under its controls, by where the craft stands. */
  protected readonly line = computed(() => LINES[this.stage()]);
  /** What the craft made, a line for each thing to say; empty until it is made. */
  protected readonly result = computed(() => {
    const [made, order] = [this.made(), this.taken()];
    return made && order ? [tierWords(made.tier), madeWords(made.made), ...bonusWords(made, order.crafter)] : [];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.game.crafting.set(false);
    });
  }

  /** The button goes down: the first press begins the play. */
  protected press(): void {
    if (this.stage() === 'ready' && this.take()) {
      this.stage.set('playing');
      this.stop = this.frames((elapsedMs) => { this.frame(elapsedMs); });
    }
    this.held.set(this.stage() === 'playing');
  }

  protected release(): void {
    this.held.set(false);
  }

  /** Crafts at the standard tier, with no play: an empty log. */
  protected async craftUnplayed(): Promise<void> {
    if (this.stage() !== 'ready' || !this.take()) return;
    this.gaugeShown.set(false);
    await this.send([]);
  }

  /** Sends the same request again, after a refusal that may not stand: the hub makes a craft once for a request id. */
  protected async again(): Promise<void> {
    await this.send(this.sent() ?? []);
  }

  /** Takes the craft as the camp offers it now, and holds the page's reload from here on (`Updates`); false where there is none to take. */
  private take(): boolean {
    const order = this.asked();
    if (!order) return false;
    this.taken.set(order);
    this.game.crafting.set(true);
    return true;
  }

  private frame(elapsedMs: number): void {
    this.play.advance(elapsedMs, this.held());
    this.gauge.set(this.play.view());
    if (!this.play.over) return;
    this.stop();
    this.held.set(false);
    void this.send(this.play.log);
  }

  private async send(log: readonly number[]): Promise<void> {
    const order = this.taken();
    if (!order) return;
    this.sent.set(log);
    this.refused.set(null);
    this.stage.set('sending');
    try {
      this.made.set(await this.game.craft(order.offer.id, order.crafter.hero.id, order.count, this.requestId, log));
      this.stage.set('made');
    } catch (e) {
      // A play is a play only under the engine that ran it, so the same log sent again is refused again.
      this.refused.set({ words: refusalWords(e, REFUSALS), again: !(e instanceof Refusal && e.kind === 'EngineUpdated') });
      this.stage.set('refused');
    }
  }
}

const LINES: Readonly<Record<Stage, string | null>> = {
  ready: `Hold Heat to raise the heat, and let go to let it fall. Keep it in the band: the smelt starts at the first press and lasts ${SMELTING_SECONDS} seconds.`,
  playing: 'The smelt is under way, and is crafted when its time runs out.',
  sending: 'Crafting…',
  made: null,
  refused: null,
};
