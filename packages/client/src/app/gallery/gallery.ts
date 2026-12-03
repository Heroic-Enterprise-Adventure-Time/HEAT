import { NgOptimizedImage } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { noop } from 'es-toolkit';

import { MATERIALS } from '@heat/engine';

import { MAP_HEIGHT, MAP_WIDTH } from '../camp/scene/layout';
import { LessonLine } from '../lessons/lesson-line';
import { LessonPointer } from '../lessons/lesson-pointer';
import { TARGET, type TargetKey } from '../lessons/target-key';
import { BackLink } from '../primitives/back-link';
import { Dialog } from '../primitives/dialog';
import { type GainedHero, type GainedResource, Gains } from '../primitives/gains';
import { HeroTile, type TileHero } from '../primitives/hero-tile';
import { Icon } from '../primitives/icon';
import { type MoreItem, MoreMenu } from '../primitives/more-menu';
import { ResourceChip } from '../primitives/resource-chip';
import { Slots } from '../primitives/slots';
import { Stepper } from '../primitives/stepper';
import { stepsOf } from '../primitives/steps';

/** The frame of the scene the gallery shows the primitives beside (docs/runbooks/capture-scene.md), served by angular.json from gallery/. */
const SCENE_FRAME = '/gallery/camp-millbrook-3x.png';
/** The frame is the whole map at scale 3. */
const SCENE_SCALE = 3;

/** The sample heroes; the first stands beside the scene. */
const WREN: TileHero = { name: 'Wren', unitType: 'ranger', level: 3, spriteSet: 'ranger-01' };
const BRAM: TileHero = { name: 'Bram', unitType: 'knight', level: 1, spriteSet: 'knight-06' };
/** A third, for the gains block's hero who died. */
const TANSY: TileHero = { name: 'Tansy', unitType: 'villager', level: 2, spriteSet: 'villager-01' };

/** The sample lesson: its line, and the key of the one tile it points at. */
const LESSON_LINE = 'You can build the mine now.';
const MARKED_TILE = TARGET.hero('gallery');
/**
 * The gallery's own pointer, where the camp provides the one that follows
 * the player's lessons: it always points at the sample tile, so the gallery
 * shows the mark on a tile with no player, no record and no hub.
 */
const SAMPLE_POINTER: Pick<LessonPointer, 'enter' | 'leave' | 'marked'> = {
  marked: signal<TargetKey | null>(MARKED_TILE).asReadonly(),
  enter: noop,
  leave: noop,
};

/** The most the sample stepper counts to: past two of its largest step, so every button is seen to clamp. */
const STEPPER_MOST = 250;

/** A button's kind, with the classes each of its states takes. */
interface ButtonKind {
  readonly name: string;
  readonly classes: string;
  readonly focusClasses: string;
}

/**
 * The gallery (Issue-384): every shared primitive in every state, on the
 * page and on a panel, beside a real frame of the scene, so that the theme
 * and the art are reviewed on one page at the stack's URL. It reads nothing
 * from the hub and needs no sign-in. The heroes and the amounts are samples.
 * A dialog cannot stand open on the page, being modal, so a button opens
 * it, and each opening counts its gains again (Issue-441).
 */
@Component({
  selector: 'heat-gallery',
  imports: [BackLink, Dialog, Gains, HeroTile, Icon, LessonLine, MoreMenu, NgOptimizedImage, ResourceChip, RouterLink, Slots, Stepper],
  templateUrl: './gallery.html',
  styleUrl: './gallery.css',
  providers: [{ provide: LessonPointer, useValue: SAMPLE_POINTER }],
})
export class Gallery {
  /** The action icons (Issue-385), each on a button with its word. */
  protected readonly actions = [
    { icon: 'depart', label: 'Depart', classes: 'button primary' },
    { icon: 'recruit', label: 'Recruit', classes: 'button primary' },
    { icon: 'build', label: 'Build', classes: 'button primary' },
    { icon: 'replays', label: 'Replays', classes: 'button secondary' },
    { icon: 'settings', label: 'Settings', classes: 'button secondary' },
    { icon: 'back', label: 'Back', classes: 'button secondary' },
  ] as const;
  /** The icons a button may show alone, its word its accessible name. */
  protected readonly iconOnly = [
    { icon: 'close', label: 'Close' },
    { icon: 'more', label: 'More' },
  ] as const;
  protected readonly sceneFrame = SCENE_FRAME;
  protected readonly sceneWidth = MAP_WIDTH * SCENE_SCALE;
  protected readonly sceneHeight = MAP_HEIGHT * SCENE_SCALE;
  /** The buttons are shown on the page and on a panel. */
  protected readonly surfaces = [
    { name: 'page', panel: false },
    { name: 'panel', panel: true },
  ] as const;
  protected readonly kinds: readonly ButtonKind[] = ['primary', 'secondary'].map((name) => ({
    name,
    classes: `button ${name}`,
    focusClasses: `button ${name} focus`,
  }));
  /** Every material, each with a sample amount. */
  protected readonly chips = MATERIALS.map((material, index) => ({ material, amount: index * 25 + 4 }));
  /** A cost the camp can meet, and one it cannot. */
  protected readonly costs = [
    { material: 'pine-logs', amount: 40, have: 52 },
    { material: 'copper-ore', amount: 30, have: 12 },
  ] as const;
  /** A hall empty, part full and full. */
  protected readonly slotCounts = [
    { filled: 0, total: 4 },
    { filled: 2, total: 4 },
    { filled: 4, total: 4 },
  ] as const;
  /** The amount the sample stepper holds, which its buttons set. */
  protected readonly stepped = signal(40);
  protected readonly steps = computed(() => stepsOf(this.stepped(), 0, STEPPER_MOST));
  /** A stepper held at each bound, and one with nowhere to go, whose every button is disabled. */
  protected readonly heldSteppers = [
    { name: 'count at its least', amount: 0, steps: stepsOf(0, 0, STEPPER_MOST) },
    { name: 'count at its most', amount: STEPPER_MOST, steps: stepsOf(STEPPER_MOST, 0, STEPPER_MOST) },
    { name: 'count of nothing', amount: 0, steps: stepsOf(0, 0, 0) },
  ] as const;
  protected readonly heroes: readonly TileHero[] = [WREN, BRAM];
  /** A panel's more menu holds links to its secondary views; here, back to the gallery. */
  protected readonly more: readonly MoreItem[] = [{ label: 'Recently here', to: '/gallery' }];
  protected readonly sceneHero = WREN;
  /** The hero the disabled and still tiles show. */
  protected readonly spareHero = BRAM;
  /** What a gains block counts up: two resources, a hero who gains a level, one who gains none, and one who died. */
  protected readonly gainedResources: readonly GainedResource[] = [
    { material: 'pine-logs', amount: 60 },
    { material: 'copper-ore', amount: 24 },
  ];
  protected readonly gainedHeroes: readonly GainedHero[] = [
    { id: 'wren', hero: WREN, xp: 40, level: WREN.level + 1, died: false },
    { id: 'bram', hero: BRAM, xp: 25, level: BRAM.level, died: false },
    { id: 'tansy', hero: TANSY, xp: 0, level: TANSY.level, died: true },
  ];
  /** The sample lesson's line, and the tile its mark is on; the other marks are the class alone. */
  protected readonly lessonLine = LESSON_LINE;
  protected readonly markedTile = MARKED_TILE;
  /** Whether the sample dialog is open. */
  protected readonly dialogOpen = signal(false);
  /** The first sample hero starts picked; a tile toggles as it would in a party pick. */
  protected readonly picked = signal<ReadonlySet<string>>(new Set(['Wren']));
  protected toggle(name: string): void {
    this.picked.update((picked) => {
      const next = new Set(picked);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  }
}
