import { clamp, range } from 'es-toolkit';

import type { Terrain } from './ground';
import { TILE } from './layout';

/**
 * What every working scene's room has in common (decision 0070 as amended,
 * Issue-499, and widened to two scenes by Issue-506; assets.md, rules 43 to
 * 46): the room's core, the scale it is drawn at, the window of the room a
 * stage shows, how its wall and floor are laid, and where a page element
 * stands over it. Plain functions of the sizes, so they are tested without a
 * browser (angular.md, rule 9). What stands in a room, and where, is the
 * scene's own: `forge-layout.ts`, `smithy-layout.ts`.
 */

/** The part of a room every stage shows whole: the wall, the fixtures and the hero stand inside it. */
export const CORE = { width: 176, height: 112 } as const;

/** The most CSS pixels an art pixel is drawn at, so that a wide stage shows more room and not a fixture the size of the window. */
export const MAX_CSS_SCALE = 6;

/** The rows of corners, from the core's top, that are wall; the tile row under the last is half wall, so the wall's foot is at y 40. */
export const WALL_CORNERS = 3;

export interface WorkView {
  /** Device pixels per art pixel. */
  readonly scale: number;
  /** CSS pixels per art pixel: the scale, by the box's CSS width over its width in device pixels. */
  readonly cssScale: number;
  /** The window of the room the canvas shows, in art pixels. */
  readonly width: number;
  readonly height: number;
  /** Where the core's top left corner falls in that window; negative where a box smaller than the core crops it. */
  readonly x: number;
  readonly y: number;
}

/**
 * What a scene shows in a box of the given size in device pixels, at the
 * given device pixel ratio: the core at the largest whole number of device
 * pixels at which it fits, and at no more than `MAX_CSS_SCALE` CSS pixels,
 * centred, with the wall running on above it and the floor below and to the
 * sides. What stands over the canvas is placed by `cssScale`, which is counted
 * from the box's own CSS width and not from the ratio: the canvas is drawn that
 * wide with that many pixels whatever the ratio says, and the two disagree in
 * a browser that emulates a ratio without drawing at it.
 */
export function workView(boxWidth: number, boxHeight: number, ratio = 1, cssWidth = boxWidth / ratio): WorkView {
  const fits = Math.floor(Math.min(boxWidth / CORE.width, boxHeight / CORE.height));
  const scale = clamp(fits, 1, Math.max(1, Math.floor(MAX_CSS_SCALE * ratio)));
  const width = Math.max(1, Math.ceil(boxWidth / scale));
  const height = Math.max(1, Math.ceil(boxHeight / scale));
  const cssScale = boxWidth > 0 && cssWidth > 0 ? (scale * cssWidth) / boxWidth : scale / ratio;
  return { scale, cssScale, width, height, x: Math.floor((width - CORE.width) / 2), y: Math.floor((height - CORE.height) / 2) };
}

/**
 * A room's terrain at every corner of a grid of tiles, `cols` by `rows`
 * from the tile at `col0`, `row0`, counted from the core's top left corner:
 * the wall on the rows of corners down to the wall's last and on every row
 * above the core, the floor on every row below.
 */
export function roomCorners(col0: number, row0: number, cols: number, rows: number): Terrain[][] {
  return range(rows + 1).map((r): Terrain[] => {
    const terrain: Terrain = row0 + r < WALL_CORNERS ? 'upper' : 'lower';
    return range(cols + 1).map(() => terrain);
  });
}

/** The tiles that cover a window of a room, `width` by `height` art pixels from `x`, `y` in the core's pixels. */
export function roomTiles(x: number, y: number, width: number, height: number): { col0: number; row0: number; cols: number; rows: number } {
  const col0 = Math.floor(x / TILE);
  const row0 = Math.floor(y / TILE);
  return { col0, row0, cols: Math.ceil((x + width) / TILE) - col0, rows: Math.ceil((y + height) / TILE) - row0 };
}

/** A box in a room, in art pixels from the core's top left corner. */
export interface CoreBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A box on the stage, in CSS pixels from the stage's top left corner. */
export interface StageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Where a box of the room falls on a stage that shows `view`, at the scene's own scale: how a page element stands beside what the scene drew (angular.md, rule 11). */
export function stageBox(view: WorkView, box: CoreBox): StageBox {
  return { left: (view.x + box.x) * view.cssScale, top: (view.y + box.y) * view.cssScale, width: box.width * view.cssScale, height: box.height * view.cssScale };
}
