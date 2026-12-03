import type { HeatPlace } from '../panels/smelting-play';

/**
 * What the forge's working scene shows of a play (decision 0070 as amended,
 * Issue-499; game.md, "Crafting"): which fire burns in the furnace, how far
 * the bellows are pressed, and how the hero at them stands. Plain functions
 * of the play's state, the one the gauge reads, so the scene and the gauge
 * cannot disagree and a spec steps them by hand (angular.md, rules 9 and
 * 23). The scene draws what it is handed and keeps no clock of the play.
 */

/** The furnace's fires (assets.md, rule 44): banked at rest, and one for each place the heat can be against the band. */
export const FIRES = ['banked', 'cool', 'right', 'hot'] as const;
export type Fire = (typeof FIRES)[number];

const FIRE_OF: Readonly<Record<HeatPlace, Fire>> = { below: 'cool', in: 'right', above: 'hot' };

/** The fire a play shows: banked until its first press and after its end, and otherwise where the heat is against the band. */
export function fireOf(playing: boolean, place: HeatPlace): Fire {
  return playing ? FIRE_OF[place] : 'banked';
}

/**
 * The frame of each fire a player who asked for less motion is shown, in
 * place of its loop, counted from 0. Each was picked by eye from the set's
 * twelve or eight frames, as the one that reads most plainly as that fire
 * and not as a flicker caught between two: the embers glowing, a low flame
 * with no spark over it, a full one, and one at its tallest, out of the
 * furnace's mouth (`docs/process/assets.md`, rule 45). A fire made again is
 * picked again.
 */
export const STILL_FRAME: Readonly<Record<Fire, number>> = { banked: 8, cool: 0, right: 2, hot: 4 };

/** How the hero at the bellows stands: at ease, ready between presses, or pressing. */
export type Pose = 'still' | 'stance' | 'act';

/** At ease before the first press and after the end; in a play, pressing while the button is held and ready while it is let go. */
export function poseOf(playing: boolean, held: boolean): Pose {
  if (!playing) return 'still';
  return held ? 'act' : 'stance';
}

/** How long one pump of the bellows lasts, shut and open again: the press's five frames there and back at 12 a second. */
export const PUMP_MS = 8000 / 12;

/** The bellows in a play: how far shut they are, from 0, open, to 1, and which way they are going. */
export interface Pump {
  readonly shut: number;
  readonly closing: boolean;
  /** The button as the bellows were last stepped with it. */
  readonly held: boolean;
}

/** The bellows as they stand: open. */
export const OPEN: Pump = { shut: 0, closing: false, held: false };

/**
 * The bellows a little later. While the button is held they pump, shut and
 * open again, over and over, a press beginning by closing from wherever they
 * are; let go, they open from where they are and stand.
 */
export function stepPump(pump: Pump, held: boolean, elapsedMs: number): Pump {
  // There and back is twice the way shut.
  const moved = (2 * elapsedMs) / PUMP_MS;
  if (!held) return { shut: Math.max(0, pump.shut - moved), closing: false, held };
  const closing = pump.closing || !pump.held;
  // Along the way there and back: 0 open, 1 shut, 2 open again.
  const along = ((closing ? pump.shut : 2 - pump.shut) + moved) % 2;
  return along <= 1 ? { shut: along, closing: true, held } : { shut: 2 - along, closing: false, held };
}

/** The frame of a press of `frames` frames, the first open and the last shut, that shows bellows this far shut. */
export function pressFrame(shut: number, frames: number): number {
  return Math.round(shut * (frames - 1));
}

/** What the scene shows. */
export interface ForgeWork {
  /** The scene this is for, since the stage has more than one (`work-scenes.ts`). */
  readonly scene: 'forge';
  readonly fire: Fire;
  /** For a player who asked for less motion: each fire is its still frame. */
  readonly still: boolean;
  /** How far the bellows are shut, from 0 to 1. */
  readonly shut: number;
  /** The hero at the bellows, by sprite set, and how they stand; null while nobody crafts. */
  readonly hero: { readonly set: string; readonly pose: Pose } | null;
}

/** The forge with nobody at it: the fire banked and the bellows open. */
export function atRest(still: boolean): ForgeWork {
  return { scene: 'forge', fire: 'banked', still, shut: 0, hero: null };
}

/**
 * The forge while a craft's page is open: the hero the craft names at the
 * bellows, and the fire, the bellows and the hero's pose following the play.
 * For a player who asked for less motion the bellows are open or shut with
 * the button and nothing between.
 */
export function atWork(play: { readonly playing: boolean; readonly place: HeatPlace; readonly held: boolean; readonly pump: Pump }, heroSet: string, still: boolean): ForgeWork {
  const shut = still ? Number(play.held) : play.pump.shut;
  return {
    scene: 'forge',
    fire: fireOf(play.playing, play.place),
    still,
    shut: play.playing ? shut : 0,
    hero: { set: heroSet, pose: poseOf(play.playing, play.held) },
  };
}
