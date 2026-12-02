import { Component, computed, DestroyRef, effect, type ElementRef, inject, signal, type TemplateRef, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';

import type { MiniGame } from '@heat/engine';

import { FRAME_LOOP } from '../../frame-loop';
import { type CraftRefusal, type CraftView, Game } from '../../game';
import { Refusal, refusalWords } from '../../hub';
import { BackLink } from '../../primitives/back-link';
import { REDUCED_MOTION } from '../../reduced-motion';
import { CampState } from '../camp-state';
import { gaugeBox } from '../scene/forge-layout';
import { atWork, OPEN, stepPump } from '../scene/forge-work';
import { type StagedPlay, WorkStage } from '../work-stage';
import { bonusWords, type CraftOrder, craftOrder, madeWords, oddsWords, orderWords, tierWords } from './crafting-words';
import { SmeltingGauge } from './smelting-gauge';
import { MARKS_WORDS, SMELTING_SECONDS, SmeltingPlay } from './smelting-play';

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
 * The mini games this page plays in the stage. A recipe of any other is
 * crafted here without playing, at the standard tier: smithing's play is
 * Issue-506's.
 */
const PLAYED: ReadonlySet<MiniGame> = new Set<MiniGame>(['smelting']);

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
 * decision 0070): the page a recipe's Craft button opens, where the craft
 * is made. The player holds one button to raise the heat and lets go to let
 * it fall, keeping it in a band that drifts; the play starts at the first
 * press and runs its length, and the page then sends the log of presses to
 * the hub, which plays it again to a tier and rolls. "Craft without playing"
 * sends an empty log, the standard tier, so nobody has to play. Smelting is
 * the one mini game the page plays (`PLAYED`). A recipe of the smithing game
 * opens the same page with no gauge, no Heat and nothing handed to the stage
 * but the craft's words: it is crafted without playing, which the page says
 * and leads with, until the smithing game is played in the stage
 * (Issue-506; the engine's core of it is Issue-492's).
 *
 * The game plays in the stage (Issue-499; decision 0070 as amended). The
 * panel keeps the craft's words, "Craft without playing", the result and a
 * refusal; the gauge and Heat are the template `controls`, which the camp
 * draws over its stage (`WorkStage`), where the forge's working scene
 * follows the same play: the fire burns as the heat stands against the band,
 * the bellows pump while Heat is held, and the hero the craft names stands
 * at them. A press anywhere on the stage is a press of Heat, the one control
 * a keyboard and a screen reader meet, so the page moves the focus to Heat
 * as it opens and keeps it there through a press on the stage. Sending the
 * craft takes away the control that sent it, so the focus goes on to the
 * way back, and to Try again where a refusal offers it (Issue-502).
 *
 * The request's id is made when the page opens, because it seeds the play
 * and the hub's replay of it; a craft sent again after a failure is the same
 * request, so it is made once. The craft is the one the address asks for as
 * the camp stands, and is taken as it is when the play begins or the craft
 * is sent: the camp is read again after a craft, and may then offer none.
 * Leaving the page before the play ends crafts nothing, since nothing is
 * sent before then. The play is stepped by the page's frame loop, so it
 * stands still in a hidden tab. For a player who asked for less motion the
 * gauge still moves when played, since the motion is the game, the scene
 * steps between still pictures, and the page leads with the craft that needs
 * none, which is where its focus goes (angular.md, rule 23).
 */
@Component({
  selector: 'heat-craft-game',
  imports: [BackLink, SmeltingGauge],
  templateUrl: './craft-game.html',
  styleUrls: ['./panel.css', './craft-game.css'],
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
  private readonly workStage = inject(WorkStage);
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
    return order ? oddsWords(order) : '';
  });

  /** The craft's request id, which seeds the play: a UUID in lower case, as the hub reads it. */
  private readonly requestId = crypto.randomUUID();
  private readonly play = new SmeltingPlay(this.requestId);
  protected readonly gauge = signal(this.play.view());
  private readonly place = computed(() => this.gauge().place);
  /** The bellows, stepped with the play. */
  private readonly pump = signal(OPEN);
  protected readonly stage = signal<Stage>('ready');
  /** Whether the button is held down now. */
  protected readonly held = signal(false);
  /** The log last sent, for sending the same request again; null until a craft is sent. */
  private readonly sent = signal<readonly number[] | null>(null);
  private stop: () => void = () => undefined;

  protected readonly made = signal<CraftView | null>(null);
  protected readonly refused = signal<Refused | null>(null);
  /** Whether the page plays the recipe's mini game; false while there is no craft, and for a game it does not play yet. */
  protected readonly played = computed(() => {
    const order = this.order();
    return order !== null && PLAYED.has(order.offer.game);
  });
  /** Whether the page leads with the craft that needs no play: for a player who asked for less motion, and where it has no play to offer. */
  protected readonly leadsUnplayed = computed(() => this.still || !this.played());
  /** Whether the craft was sent unplayed. */
  private readonly sentUnplayed = signal(false);
  /**
   * The gauge is shown until a craft is sent unplayed: a play's last reading
   * stays beside its result, whatever its log holds, since a press shorter
   * than a tick is a play with an empty log.
   */
  protected readonly gaugeShown = computed(() => this.played() && !this.sentUnplayed());
  protected readonly playable = computed(() => this.stage() === 'ready' || this.stage() === 'playing');
  /** Where the tiers begin, under the craft's words while the gauge shows their marks. */
  protected readonly marksWords = MARKS_WORDS;

  /** The play's controls, which the camp draws over its stage; the stage may ask before this page has drawn, when there is none yet. */
  private readonly controls = viewChild<TemplateRef<unknown>>('controls');
  private readonly heat = viewChild<ElementRef<HTMLButtonElement>>('heat');
  private readonly unplayed = viewChild<ElementRef<HTMLButtonElement>>('unplayed');
  private readonly tryAgain = viewChild<ElementRef<HTMLButtonElement>>('tryAgain');
  private readonly back = viewChild.required(BackLink);
  /** Where the heat's scale stands on the stage, beside the furnace; null until the working scene has drawn. */
  protected readonly box = computed(() => {
    const view = this.workStage.view();
    return view ? gaugeBox(view) : null;
  });
  /** CSS pixels to one of the scene's art pixels, which the controls size their words from; null until the scene has drawn. */
  protected readonly artPx = computed(() => this.workStage.view()?.cssScale ?? null);
  /** What the stage shows of this craft: its controls while there is a gauge to show, and the forge following the play. */
  private readonly staged: StagedPlay = {
    controls: computed(() => (this.order() && this.gaugeShown() ? (this.controls() ?? null) : null)),
    work: computed(() => {
      const order = this.order();
      return order && this.played()
        ? atWork({ playing: this.stage() === 'playing', place: this.place(), held: this.held(), pump: this.pump() }, order.crafter.hero.spriteSet, this.still)
        : null;
    }),
  };
  /** Whether the page has moved the focus to its leading control, which it does once. */
  private focused = false;
  /** Whether the page moved the focus to the way back as it sent the craft, and so moves it on to Try again if a refusal offers it. */
  private refocus = false;
  /** What the page says under its controls, by where the craft stands. */
  protected readonly line = computed(() => (this.stage() === 'ready' && !this.played() ? NO_PLAY : LINES[this.stage()]));
  /** What the craft made, a line for each thing to say; empty until it is made. */
  protected readonly result = computed(() => {
    const [made, order] = [this.made(), this.taken()];
    return made && order ? [tierWords(made.tier), madeWords(made), ...bonusWords(made, order)] : [];
  });

  constructor() {
    this.workStage.open(this.staged);
    // Craft opened this page, and the play is in the stage: the focus goes to Heat, or to the craft that needs no play where the page leads with it.
    effect(() => {
      const leading = (this.leadsUnplayed() ? this.unplayed() : this.heat())?.nativeElement;
      if (!leading || this.focused) return;
      this.focused = true;
      leading.focus();
    });
    // A refusal that offers to send the craft again: the focus the page moved as it sent goes on to Try again, while it is
    // still where the page put it, so a player who moved it while the craft was out keeps it there (the review of PR-503).
    // It follows the refusal as well as the button, since a refusal that comes before the page draws keeps the button there was.
    effect(() => {
      const [refused, again] = [this.refused(), this.tryAgain()?.nativeElement];
      if (!refused?.again || !again || !this.refocus) return;
      this.refocus = false;
      if (this.back().hasFocus()) again.focus({ preventScroll: true });
    });
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.game.crafting.set(false);
      this.workStage.close(this.staged);
    });
  }

  /**
   * A press on the stage is a press of Heat, so it does not take the focus
   * from Heat, whose blur lets the button go: the focus stays there, or goes
   * there, without the page scrolling under the finger.
   */
  protected keepFocus(event: MouseEvent): void {
    if (!this.playable() || event.button !== 0) return;
    event.preventDefault();
    this.heat()?.nativeElement.focus({ preventScroll: true });
  }

  /**
   * A press on the stage, Heat included: the primary button, a finger or a
   * pen's tip, and no other. A right-click opens its menu and a middle
   * click scrolls, and neither begins a play that cannot be begun again
   * (the review of PR-501).
   */
  protected pressStage(event: PointerEvent): void {
    if (event.button === 0) this.press();
  }

  /** The button goes down: the first press begins the play. */
  protected press(): void {
    if (this.stage() === 'ready' && this.played() && this.take()) {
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
    this.sentUnplayed.set(true);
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

  /**
   * Sending a craft takes away the control that sent it, Heat at the play's
   * end, "Craft without playing" or Try again, and the focus would fall to
   * the page's body: where it is on one of them, it goes to the way back,
   * which is still there (angular.md, rule 23; Issue-502). The result is told
   * by its live region, and a refusal by its alert.
   */
  private keepFocusOnPage(): void {
    const taken = [this.heat(), this.unplayed(), this.tryAgain()].some((control) => control && control.nativeElement === control.nativeElement.ownerDocument.activeElement);
    this.refocus = taken;
    if (taken) this.back().focus();
  }

  private frame(elapsedMs: number): void {
    this.play.advance(elapsedMs, this.held());
    this.gauge.set(this.play.view());
    this.pump.set(stepPump(this.pump(), this.held(), elapsedMs));
    if (!this.play.over) return;
    this.stop();
    this.held.set(false);
    this.pump.set(OPEN);
    void this.send(this.play.log);
  }

  private async send(log: readonly number[]): Promise<void> {
    const order = this.taken();
    if (!order) return;
    this.keepFocusOnPage();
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
  ready: `Hold Heat, or press and hold anywhere on the forge, to raise the heat, and let go to let it fall. Keep it in the band: the smelt starts at the first press and lasts ${SMELTING_SECONDS} seconds.`,
  playing: 'The smelt is under way, and is crafted when its time runs out.',
  sending: 'Crafting…',
  made: null,
  refused: null,
};

/** What the page says before a craft whose mini game it does not play yet. */
const NO_PLAY = 'This craft has no game to play yet, so it is made at the standard tier.';
