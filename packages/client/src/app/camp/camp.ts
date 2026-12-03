import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, InjectionToken, type Provider, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { type FacilityKind, STARTING_LOCATION } from '@heat/engine';

import { Game, type HeroView, type SeenHeroView } from '../game';
import { ICON_PX } from '../icon-names';
import { Icons } from '../icons';
import { LessonLine } from '../lessons/lesson-line';
import { LESSON_PLACE, LessonPointer } from '../lessons/lesson-pointer';
import { LessonTarget } from '../lessons/lesson-target';
import { Lessons } from '../lessons/lessons';
import { TARGET } from '../lessons/target-key';
import { REDUCED_MOTION } from '../reduced-motion';
import { CampState } from './camp-state';
import { LAYOUT_SIZES } from './layout-sizes';
import { iconScale, isSideBySide, menuLabels, stackedStageHeight } from './page-layout';
import type { CampSceneHandle, SceneCallbacks } from './scene/camp-scene';
import { type CampLayout, LAYOUTS } from './scene/layout';
import { AT_REST, type WorkScene, type WorkSceneCallbacks, type WorkSceneHandle, workSceneOf } from './scene/work-scenes';
import { WorkStage } from './work-stage';

export type CampSceneFactory = (
  host: HTMLElement,
  layout: CampLayout,
  levels: Readonly<Partial<Record<FacilityKind, number>>>,
  callbacks: SceneCallbacks,
) => Promise<CampSceneHandle>;

/** How the camp gets its scene; a test provides one that draws nothing, since jsdom has no WebGL. */
export const CAMP_SCENE_FACTORY = new InjectionToken<CampSceneFactory>('heat.camp.scene', {
  providedIn: 'root',
  // Loaded on first use, so PixiJS is a chunk of its own, not in the initial bundle.
  factory: () => async (host, layout, levels, callbacks) => (await import('./scene/camp-scene')).createCampScene(host, layout, levels, callbacks),
});

export type WorkSceneFactory = (scene: WorkScene, host: HTMLElement, callbacks: WorkSceneCallbacks) => Promise<WorkSceneHandle>;

/** Each working scene's module, loaded when its facility's panel is first opened, so the scene and its art's loader are a chunk of their own. */
const WORK_SCENE_MODULES: Readonly<Record<WorkScene, () => Promise<(host: HTMLElement, callbacks: WorkSceneCallbacks) => Promise<WorkSceneHandle>>>> = {
  forge: async () => (await import('./scene/forge-scene')).createForgeScene,
  smithy: async () => (await import('./scene/smithy-scene')).createSmithyScene,
};

/** How the camp gets a facility's working scene (Issue-499; the smithy's since Issue-506); a test provides one that draws nothing. */
export const WORK_SCENE_FACTORY = new InjectionToken<WorkSceneFactory>('heat.camp.work-scene', {
  providedIn: 'root',
  factory: () => async (scene, host, callbacks) => (await WORK_SCENE_MODULES[scene]())(host, callbacks),
});

/** The camp's lessons prompt at the camp on screen, and the battle's at none (Issue-453). */
const CAMP_PLACE: Provider = {
  provide: LESSON_PLACE,
  useFactory: () => {
    const game = inject(Game);
    return computed(() => ({ camp: game.camp(), battle: null }));
  },
};

/**
 * The camp, `/camp/<location>`, in the page's regions (Issue-89): the facility
 * menu, the scene, and the content area beside it, which always shows one
 * panel and never covers the scene. The panel is a child route: the heroes
 * hall by default, `/<facility>` for another, `/heroes-hall/heroes/<id>` for
 * a hero's card, so the address says where the player is, back returns to
 * the last panel, and the menu marks the hall while one of its heroes is open.
 * Other players' heroes seen at the location walk about beside the player's
 * own, and a click on one opens its read-only card, `/seen/<id>`.
 * Every facility the camp has or may build is listed and drawn; one not yet
 * built stands as an unfinished building. While an adventure is open, the
 * menu ends with an entry that leads to it, `/adventure` (Issue-115).
 * While a lesson prompts, its line stands at the top of the content area,
 * above whichever panel is open, and every facility's entry in the menu is a
 * target the lesson can point at (Issue-452; decision 0066).
 * While the panel open is that of a facility that crafts, the forge or the
 * blacksmith's, or one under it, and the camp has built the facility, the
 * stage shows the facility's working scene in place of the camp, and a
 * recipe's mini game plays in it: the game's controls stand over the stage,
 * the game's own template drawn here (`WorkStage`; Issue-499, and the
 * blacksmith's since Issue-506; decision 0070 as amended). The scene before
 * stays on the stage until the next is drawn, so the stage is never empty
 * between the two.
 */
@Component({
  selector: 'heat-camp',
  imports: [LessonLine, LessonTarget, NgOptimizedImage, NgTemplateOutlet, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './camp.html',
  styleUrl: './camp.css',
  providers: [CampState, WorkStage, CAMP_PLACE, LessonPointer],
  host: {
    '(window:resize)': 'measure()',
  },
})
export class Camp {
  protected readonly game = inject(Game);
  protected readonly state = inject(CampState);
  protected readonly icons = inject(Icons);
  protected readonly lessons = inject(Lessons);
  private readonly pointer = inject(LessonPointer);
  private readonly router = inject(Router);
  private readonly createScene = inject(CAMP_SCENE_FACTORY);
  private readonly createWorkScene = inject(WORK_SCENE_FACTORY);
  protected readonly workStage = inject(WorkStage);
  private readonly readSizes = inject(LAYOUT_SIZES);
  private readonly route = inject(ActivatedRoute);
  /** Whether the player asked for less motion, read as the page opens. */
  private readonly still = inject(REDUCED_MOTION)();
  private readonly params = toSignal(this.route.paramMap);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');

  protected readonly location = computed(() => this.params()?.get('location') ?? STARTING_LOCATION);
  /** The keys the menu's entries answer to when a lesson points at one. */
  protected readonly target = TARGET;
  /** What the prompting lesson says, or null while none prompts. */
  protected readonly lessonLine = computed(() => this.pointer.prompt()?.line ?? null);

  /** The window and the regions' sizes, measured together, since a font-size change moves both. */
  private readonly viewport = signal(this.measured());
  protected readonly side = computed(() => isSideBySide(this.viewport().width, this.viewport().height, this.viewport().sizes));
  protected readonly labels = computed(() => menuLabels(this.viewport().width, this.viewport().height, this.viewport().sizes));
  protected readonly iconPx = computed(() => ICON_PX * iconScale(this.viewport().width, this.viewport().height, this.viewport().sizes));
  /** Stacked, the scene's box is the page's width, less its frame, by the map's height at the scale that fits; side by side the grid sizes it. */
  protected readonly stageHeight = computed(() =>
    this.side() ? null : stackedStageHeight(this.viewport().width, this.viewport().height, this.viewport().sizes, this.viewport().ratio),
  );

  /** The heroes about the camp: not those away on the open adventure (Issue-15). */
  private readonly campHeroes = computed(() => {
    const away = new Set(this.game.adventure()?.snapshot.heroes.map((h) => h.heroId));
    return this.game.heroesHere().filter((h) => !away.has(h.id));
  });

  /** Each facility's level, which picks its picture in the scene. */
  private readonly levels = computed(() => Object.fromEntries(this.state.facilities().map((f) => [f.kind, f.level])));
  /**
   * The working scene the stage shows, or null while it shows the camp: the
   * scene of the facility whose panel is open, or a page under it, where the
   * facility has one and the camp has built it. The panel is this route's
   * child, read again after each navigation.
   */
  private readonly working = computed(() => {
    this.router.lastSuccessfulNavigation();
    const scene = workSceneOf(this.route.firstChild?.snapshot.paramMap.get('facility'));
    return scene !== null && (this.state.facility(scene)?.level ?? 0) > 0 ? scene : null;
  });
  /** What the working scene shows: the open game's play where it is this scene's, or the scene at rest; null while the stage shows the camp. */
  private readonly work = computed(() => {
    const scene = this.working();
    if (scene === null) return null;
    const staged = this.workStage.work();
    return staged?.scene === scene ? staged : AT_REST[scene](this.still);
  });
  private readonly ratioWatch = new AbortController();
  private scene: CampSceneHandle | null = null;
  private workScene: WorkSceneHandle | null = null;
  private rendered = false;
  /** Counts the scenes asked for, so one that finishes loading after a newer one was asked for is thrown away. */
  private mounts = 0;

  constructor() {
    // The address names the camp and the game follows it. A camp with no layout goes to the starting one, and so,
    // once the player is read, does a location the player has no camp at: one whose unlock they do not hold (decision 0059).
    // The starting location needs no unlock, so its address is never sent away.
    effect(() => {
      const location = this.location();
      const camps = this.game.player()?.camps;
      untracked(() => {
        const has = location === STARTING_LOCATION || (camps?.some((camp) => camp.location === location) ?? true);
        if (LAYOUTS[location] && has) this.game.location.set(location);
        else void this.router.navigate(['/camp', STARTING_LOCATION], { replaceUrl: true });
      });
    });
    afterNextRender(() => {
      this.rendered = true;
      void this.mount();
    });
    // Another camp is another scene, and so is each facility at work.
    effect(() => {
      this.state.layout();
      this.working();
      untracked(() => {
        if (this.rendered) void this.mount();
      });
    });
    effect(() => { this.showHeroes(this.campHeroes(), this.game.seenHere(), this.state.arriving(), this.state.leaving()); });
    // A build changes a facility's picture in place (Issue-93).
    effect(() => {
      // Read first, so the effect follows the levels even before the scene exists.
      const levels = this.levels();
      this.scene?.setLevels(levels);
    });
    effect(() => {
      // Read first, so the effect follows the work even before the scene exists.
      const work = this.work();
      if (work) this.workScene?.show(work);
    });
    this.watchRatio();
    inject(DestroyRef).onDestroy(() => {
      this.ratioWatch.abort();
      this.mounts++;
      this.scene?.destroy();
      this.workScene?.destroy();
    });
  }

  /** Puts away the lesson whose line is showing. */
  protected putAway(): void {
    const prompt = this.pointer.prompt();
    if (prompt) this.lessons.putAway(prompt.id);
  }

  protected measure(): void {
    this.viewport.set(this.measured());
  }

  private measured() {
    return { width: window.innerWidth, height: window.innerHeight, ratio: window.devicePixelRatio, sizes: this.readSizes() };
  }

  /** Measures again when the device pixel ratio changes, browser zoom or another screen, which a resize alone may not report. */
  private watchRatio(): void {
    // jsdom, where the tests run, has the name matchMedia but no function behind it, though the DOM types say every window has one.
    if (typeof window.matchMedia !== 'function') return;
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
      'change',
      () => {
        this.measure();
        this.watchRatio();
      },
      { once: true, signal: this.ratioWatch.signal },
    );
  }

  private async mount(): Promise<void> {
    const mount = ++this.mounts;
    const host = this.stage().nativeElement;
    const layout = this.state.layout();
    let camp: CampSceneHandle | null = null;
    let work: WorkSceneHandle | null = null;
    try {
      const working = untracked(this.working);
      if (working) {
        work = await this.createWorkScene(working, host, {
          onView: (view) => {
            if (mount === this.mounts) this.workStage.view.set(view);
          },
        });
      } else if (layout) {
        camp = await this.createScene(host, layout, untracked(this.levels), {
          onFacility: (kind) => void this.router.navigate(['/camp', this.location(), kind]),
          onHero: (id) =>
            void this.router.navigate(
              this.game.seenHere().some((h) => h.id === id)
                ? ['/camp', this.location(), 'seen', id]
                : ['/camp', this.location(), 'heroes-hall', 'heroes', id],
            ),
        });
      }
    } catch (error) {
      // The scene's art did not load. The scene made nothing it left behind, the one before stays on the stage, and the
      // failure is the page's own uncaught error, reported as one (the review of PR-501).
      reportError(error);
      return;
    }
    if (mount !== this.mounts) {
      camp?.destroy();
      work?.destroy();
      return;
    }
    // The scene before stood on the stage until now, so the stage was never empty while this one loaded.
    this.scene?.destroy();
    this.workScene?.destroy();
    this.scene = camp;
    this.workScene = work;
    if (!work) this.workStage.view.set(null);
    // What the stage shows now; a scene that another has since been asked to replace is handed that one's work, and leaves it aside.
    const shown = untracked(this.work);
    if (shown) work?.show(shown);
    camp?.setLevels(untracked(this.levels));
    this.showHeroes(this.campHeroes(), this.game.seenHere(), this.state.arriving(), this.state.leaving());
  }

  /** The living heroes at home walk about, with the few of other players' seen here; the dead and the retired are on the roster, not in the camp. */
  private showHeroes(
    heroes: readonly HeroView[],
    seen: readonly SeenHeroView[],
    arriving: string | undefined,
    leaving: string | undefined,
  ): void {
    this.scene?.setHeroes(
      [...heroes.filter((h) => h.status === 'ALIVE'), ...seen].map((h) => ({ id: h.id, spriteSet: h.spriteSet })),
      arriving,
      leaving,
    );
  }
}
