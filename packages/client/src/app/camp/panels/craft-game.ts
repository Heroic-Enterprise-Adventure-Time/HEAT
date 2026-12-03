import { Component, computed, DestroyRef, effect, type ElementRef, inject, signal, type TemplateRef, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';

import { type MiniGame, SMITHING } from '@heat/engine';

import { FRAME_LOOP } from '../../frame-loop';
import { type CraftRefusal, type CraftView, Game } from '../../game';
import { Refusal, refusalWords } from '../../hub';
import { BackLink } from '../../primitives/back-link';
import { REDUCED_MOTION } from '../../reduced-motion';
import { CampState } from '../camp-state';
import { gaugeBox } from '../scene/forge-layout';
import { atWork as forgeAtWork, OPEN, stepPump } from '../scene/forge-work';
import { barBox } from '../scene/smithy-layout';
import { atWork as smithyAtWork } from '../scene/smithy-work';
import type { StageBox, WorkView } from '../scene/work-layout';
import { type StagedPlay, WorkStage } from '../work-stage';
import { bonusWords, type CraftOrder, craftOrder, madeWords, oddsWords, orderWords, tierWords } from './crafting-words';
import { SmeltingGauge } from './smelting-gauge';
import { MARKS_WORDS, SMELTING_SECONDS, SmeltingPlay } from './smelting-play';
import { SmithingGauge } from './smithing-gauge';
import { SMITHING_MARKS_WORDS, SMITHING_POINTS, SmithingPlay } from './smithing-play';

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

/** A play as the page steps it, whichever game it is of (`SmeltingPlay`, `SmithingPlay`). */
interface Play {
  /** Steps the play with the button as it is; whether any tick was stepped, and so whether the button was read. */
  advance(elapsedMs: number, pressed: boolean): boolean;
  /** Whether the play has ended: its log is whole, and the craft can be sent. */
  readonly over: boolean;
  /** Whether the scene has nothing more of the play to show, at its end or a moment after. */
  readonly settled: boolean;
  readonly log: readonly number[];
}

/** What the page says of a mini game, and where its gauge stands. */
interface GameWords {
  /** The game's name, which labels its controls. */
  readonly name: string;
  /** The one button's name. */
  readonly button: string;
  /** Whether the button is held, as Heat is, and so says whether it is down; one that is struck, as Strike is, says nothing of it, and a tap of it shorter than a frame is still a press. */
  readonly held: boolean;
  /** How to play, before the first press. */
  readonly ready: string;
  /** What the page says while the play runs. */
  readonly playing: string;
  /** What a player who asked for less motion is told before they choose to play. */
  readonly lessMotion: string;
  /** Where the tiers begin, under the craft's words while the gauge shows their marks. */
  readonly marks: string;
  /** Where the game's gauge stands on the stage, in the scene of the facility that crafts with it. */
  readonly box: (view: WorkView) => StageBox;
}

/** Every mini game the page plays: each of the engine's, so that a game added there is refused here until it is played (typescript.md, rule 18). */
const GAMES: Readonly<Record<MiniGame, GameWords>> = {
  smelting: {
    name: 'Smelting',
    button: 'Heat',
    held: true,
    ready: `Hold Heat, or press and hold anywhere on the forge, to raise the heat, and let go to let it fall. Keep it in the band: the smelt starts at the first press and lasts ${SMELTING_SECONDS} seconds.`,
    playing: 'The smelt is under way, and is crafted when its time runs out.',
    lessMotion: 'The forge moves while the smelt is played. Crafting without playing makes the same batch at the standard tier.',
    marks: MARKS_WORDS,
    box: gaugeBox,
  },
  smithing: {
    name: 'Smithing',
    button: 'Strike',
    held: false,
    ready: `Press Strike, or anywhere on the smithy, as the marker crosses the mark: a blow on the mark scores ${SMITHING_POINTS.true}, and one near it ${SMITHING_POINTS.near}. The work starts at the first press and is ${SMITHING.blows} blows, each struck once the hammer has lifted.`,
    playing: 'The work is under way, and is crafted when its last blow is spent.',
    lessMotion: 'The smithy moves while the work is played. Crafting without playing makes the same batch at the standard tier.',
    marks: SMITHING_MARKS_WORDS,
    box: barBox,
  },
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
 * decision 0070): the page a recipe's Craft button opens, where the craft
 * is made, by the recipe's own mini game, each played with one button
 * (`GAMES`). Smelting: the player holds Heat to raise the heat and lets go
 * to let it fall, keeping it in a band that drifts. Smithing (Issue-506; the
 * engine's core of it is Issue-492's): a marker runs along a bar, and the
 * player presses Strike as it crosses the mark, eight blows to a play. A
 * play starts at the first press and runs to its end, and the page then
 * sends the log of presses to the hub, which plays it again to a tier and
 * rolls. "Craft without playing" sends an empty log, the standard tier, so
 * nobody has to play.
 *
 * The game plays in the stage (Issue-499; decision 0070 as amended). The
 * panel keeps the craft's words, "Craft without playing", the result and a
 * refusal; the gauge and the button are the template `controls`, which the
 * camp draws over its stage (`WorkStage`), where the working scene of the
 * facility that crafts follows the same play: in the forge the fire burns as
 * the heat stands against the band, the bellows pump while Heat is held, and
 * the hero the craft names stands at them; in the smithy that hero brings
 * the hammer down on the piece at each blow, and sparks fly by how true it
 * was. A press anywhere on the stage is a press of the button, the one
 * control a keyboard and a screen reader meet, so the page moves the focus
 * to the button as it opens and keeps it there through a press on the stage.
 * Sending the craft takes away the control that sent it, so the focus goes
 * on to the way back, and to Try again where a refusal offers it
 * (Issue-502).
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
  imports: [BackLink, SmeltingGauge, SmithingGauge],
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

  /** The recipe's mini game, which is the one the page plays; null while there is no craft. */
  protected readonly miniGame = computed(() => this.order()?.offer.game ?? null);
  /** What the page says of that game. */
  protected readonly words = computed(() => {
    const game = this.miniGame();
    return game && GAMES[game];
  });

  /** The craft's request id, which seeds the play: a UUID in lower case, as the hub reads it. */
  private readonly requestId = crypto.randomUUID();
  private readonly smelting = new SmeltingPlay(this.requestId);
  private readonly smithing = new SmithingPlay(this.requestId);
  /** What each game's gauge shows of its play. */
  protected readonly heat = signal(this.smelting.view());
  protected readonly blows = signal(this.smithing.view());
  private readonly place = computed(() => this.heat().place);
  /** The bellows, stepped with a smelt. */
  private readonly pump = signal(OPEN);
  /** Each game's play, and what the page reads of it once a frame has stepped it. */
  private readonly plays: Readonly<Record<MiniGame, { readonly play: Play; readonly read: (elapsedMs: number) => void }>> = {
    smelting: {
      play: this.smelting,
      read: (elapsedMs) => {
        this.heat.set(this.smelting.view());
        this.pump.set(this.smelting.over ? OPEN : stepPump(this.pump(), this.held(), elapsedMs));
      },
    },
    smithing: {
      play: this.smithing,
      read: () => {
        this.blows.set(this.smithing.view());
      },
    },
  };
  protected readonly stage = signal<Stage>('ready');
  /** Whether the button is held down now. */
  protected readonly held = signal(false);
  /**
   * Whether the button went down since a frame last read it. A tap can go
   * down and up between two frames, and where the button is struck a blow
   * is a press, so the frame that follows reads the button as down once,
   * whatever it is by then. A button that is held is read as it stands: a
   * press let go before a frame came held nothing (Issue-491).
   */
  private tapped = false;
  /** The log last sent, for sending the same request again; null until a craft is sent. */
  private readonly sent = signal<readonly number[] | null>(null);
  private stop: () => void = () => undefined;

  protected readonly made = signal<CraftView | null>(null);
  protected readonly refused = signal<Refused | null>(null);
  /** Whether the craft was sent unplayed. */
  private readonly sentUnplayed = signal(false);
  /**
   * The gauge is shown until a craft is sent unplayed: a play's last reading
   * stays beside its result, whatever its log holds, since a press shorter
   * than a tick is a play with an empty log.
   */
  protected readonly gaugeShown = computed(() => this.order() !== null && !this.sentUnplayed());
  protected readonly playable = computed(() => this.stage() === 'ready' || this.stage() === 'playing');

  /** The play's controls, which the camp draws over its stage; the stage may ask before this page has drawn, when there is none yet. */
  private readonly controls = viewChild<TemplateRef<unknown>>('controls');
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');
  private readonly unplayed = viewChild<ElementRef<HTMLButtonElement>>('unplayed');
  private readonly tryAgain = viewChild<ElementRef<HTMLButtonElement>>('tryAgain');
  private readonly back = viewChild.required(BackLink);
  /** Where the game's gauge stands on the stage, beside the furnace or the anvil; null until the working scene has drawn. */
  protected readonly box = computed(() => {
    const [view, words] = [this.workStage.view(), this.words()];
    return view && words ? words.box(view) : null;
  });
  /** CSS pixels to one of the scene's art pixels, which the controls size their words from; null until the scene has drawn. */
  protected readonly artPx = computed(() => this.workStage.view()?.cssScale ?? null);
  /** What the stage shows of this craft: its controls while there is a gauge to show, and the scene of the game's facility following the play. */
  private readonly staged: StagedPlay = {
    controls: computed(() => (this.gaugeShown() ? (this.controls() ?? null) : null)),
    work: computed(() => {
      const order = this.order();
      if (!order) return null;
      const hero = order.crafter.hero.spriteSet;
      switch (order.offer.game) {
        case 'smelting':
          return forgeAtWork({ playing: this.stage() === 'playing', place: this.place(), held: this.held(), pump: this.pump() }, hero, this.still);
        case 'smithing':
          return smithyAtWork(this.blows(), hero, this.still);
      }
    }),
  };
  /** Whether the page has moved the focus to its leading control, which it does once. */
  private focused = false;
  /** Whether the page moved the focus to the way back as it sent the craft, and so moves it on to Try again if a refusal offers it. */
  private refocus = false;
  /** What the page says under its controls, by where the craft stands. */
  protected readonly line = computed(() => {
    const [stage, words] = [this.stage(), this.words()];
    if (stage === 'sending') return 'Crafting…';
    return words && (stage === 'ready' || stage === 'playing') ? words[stage] : null;
  });
  /** What the craft made, a line for each thing to say; empty until it is made. */
  protected readonly result = computed(() => {
    const [made, order] = [this.made(), this.taken()];
    return made && order ? [tierWords(made.tier), madeWords(made), ...bonusWords(made, order)] : [];
  });

  constructor() {
    this.workStage.open(this.staged);
    // Craft opened this page, and the play is in the stage: the focus goes to the game's button, or to the craft that needs no play where the page leads with it.
    effect(() => {
      const leading = (this.still ? this.unplayed() : this.button())?.nativeElement;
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
   * A press on the stage is a press of the game's button, so it does not
   * take the focus from the button, whose blur lets it go: the focus stays
   * there, or goes there, without the page scrolling under the finger.
   */
  protected keepFocus(event: MouseEvent): void {
    if (!this.playable() || event.button !== 0) return;
    event.preventDefault();
    this.button()?.nativeElement.focus({ preventScroll: true });
  }

  /**
   * A press on the stage, its button included: the primary button, a finger or a
   * pen's tip, and no other. A right-click opens its menu and a middle
   * click scrolls, and neither begins a play that cannot be begun again
   * (the review of PR-501).
   */
  protected pressStage(event: PointerEvent): void {
    if (event.button === 0) this.press();
  }

  /** The button goes down: the first press begins the play. */
  protected press(): void {
    if (this.stage() === 'ready' && this.take()) {
      this.stage.set('playing');
      this.stop = this.frames((elapsedMs) => { this.frame(elapsedMs); });
    }
    const playing = this.stage() === 'playing';
    this.held.set(playing);
    this.tapped ||= playing;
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
   * Sending a craft takes away the control that sent it, the game's button at the play's
   * end, "Craft without playing" or Try again, and the focus would fall to
   * the page's body: where it is on one of them, it goes to the way back,
   * which is still there (angular.md, rule 23; Issue-502). The result is told
   * by its live region, and a refusal by its alert.
   */
  private keepFocusOnPage(): void {
    const taken = [this.button(), this.unplayed(), this.tryAgain()].some((control) => control && control.nativeElement === control.nativeElement.ownerDocument.activeElement);
    this.refocus = taken;
    if (taken) this.back().focus();
  }

  /**
   * A frame of the play: stepped with the button as it is, or, where the
   * button is struck, as down if it went down since the last frame read it;
   * sent the moment it is over, while the frames run on until the scene has
   * shown the last of it.
   */
  private frame(elapsedMs: number): void {
    const game = this.taken()?.offer.game;
    if (!game) return;
    const { play, read } = this.plays[game];
    const struck = this.tapped && !GAMES[game].held;
    if (play.advance(elapsedMs, this.held() || struck)) this.tapped = false;
    read(elapsedMs);
    if (play.settled) this.stop();
    if (!play.over || this.stage() !== 'playing') return;
    this.held.set(false);
    void this.send(play.log);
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

