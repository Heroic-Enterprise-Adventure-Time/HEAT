import { type Application, Container, Rectangle, Sprite, Texture } from 'pixi.js';

import { must } from '@heat/engine';

import { loadSpriteSet, type SpriteSet } from '../../sprite-sheet';
import { layGround } from './ground';
import { TILE } from './layout';
import { watchSceneBox } from './scene-box';
import type { RoomArt } from './work-art';
import { roomCorners, roomTiles, workView } from './work-layout';
import type { WorkSceneCallbacks } from './work-scenes';

/**
 * What every working scene builds alike (decision 0070 as amended,
 * Issue-499; shared by the two scenes since Issue-506): its canvas in the
 * stage, its room laid over whatever window of it the stage shows, at one
 * whole number of device pixels to an art pixel, with the wall and the
 * floor running on to fill the box, and the hero who crafts, whose art is
 * loaded when a scene first shows them. What stands in the room is the
 * scene's own.
 */

/** Stands a scene's canvas in the host, named for a screen reader and for the browser test. */
export function standCanvas(app: Application, host: HTMLElement, label: string): void {
  app.canvas.style.imageRendering = 'pixelated';
  app.canvas.style.display = 'block';
  app.canvas.setAttribute('role', 'img');
  app.canvas.setAttribute('aria-label', label);
  host.appendChild(app.canvas);
}

export interface WorkRoom {
  /** The room, in the core's pixels: a scene adds what stands in it, back to front, over the wall and the floor. */
  readonly world: Container;
  /** Begins following the stage's box, which sizes the canvas, lays the room and says the view: the last thing a scene's building does. */
  watch(): void;
  destroy(): void;
}

/** A scene's room on its application's canvas, in the host element. */
export function workRoom(app: Application, host: HTMLElement, room: RoomArt, callbacks: WorkSceneCallbacks): WorkRoom {
  const world = new Container();
  const ground = new Container();
  world.addChild(ground);
  app.stage.addChild(world);

  /**
   * Takes the room's tiles away, each with the texture made for it: a
   * texture listens to the sheet it is cut from, so one left alive is held
   * by the sheet, which the art's cache keeps. The sheet itself stays.
   */
  const clearRoom = () => {
    for (const child of ground.removeChildren()) child.destroy({ texture: true });
  };

  /** Lays the room over the window: the wall above its foot and the floor below, as far as the box shows. */
  const layRoom = (x: number, y: number, width: number, height: number) => {
    clearRoom();
    const { col0, row0, cols, rows } = roomTiles(x, y, width, height);
    for (const tile of layGround(room.tileset, roomCorners(col0, row0, cols, rows))) {
      const sprite = new Sprite(new Texture({ source: room.sheet.source, frame: new Rectangle(tile.box.x, tile.box.y, tile.box.width, tile.box.height) }));
      sprite.position.set((col0 + tile.col) * TILE, (row0 + tile.row) * TILE);
      ground.addChild(sprite);
    }
  };

  let shown = '';
  let stopWatching: () => void = () => undefined;
  return {
    world,
    watch() {
      stopWatching = watchSceneBox(host, (box) => {
        const view = workView(box.width, box.height, box.ratio, box.cssWidth);
        app.canvas.style.width = `${String(box.cssWidth)}px`;
        app.canvas.style.height = `${String(box.cssHeight)}px`;
        const key = `${String(box.width)}x${String(box.height)}@${String(box.ratio)}`;
        if (key === shown) return;
        shown = key;
        // One canvas pixel per device pixel, the canvas exactly the box, so the browser draws it unscaled (Issue-95).
        app.renderer.resize(box.width / view.scale, box.height / view.scale, view.scale);
        world.position.set(view.x, view.y);
        layRoom(-view.x, -view.y, view.width, view.height);
        callbacks.onView(view);
      });
    },
    destroy() {
      stopWatching();
      clearRoom();
      app.destroy(true, { children: true });
    },
  };
}

/** A hero's picture in one pose, and the row it stands on in that picture. */
export interface HeroPose {
  readonly texture: Texture;
  readonly foot: number;
}

/** A hero set's sheet, which a scene cuts its poses from. */
export function loadHeroSheet(set: string): Promise<SpriteSet<'figure'>> {
  return loadSpriteSet(`heroes/${set}`, 'figure');
}

/** One frame of an east-facing clip of a hero's sheet, as a pose (assets.md, rule 11). */
export function heroPose(sheet: SpriteSet<'figure'>, clip: 'still-east' | 'stance-east' | 'act-east', frame: number): HeroPose {
  return { texture: must(sheet.clip(clip)[frame], `frame ${String(frame)} of ${clip}`), foot: sheet.foot(clip) };
}

/** Stands a hero's pose on a sprite whose place is the hero's feet: the middle of the picture's width, on the row under its lowest. */
export function standPose(sprite: Sprite, pose: HeroPose): void {
  sprite.texture = pose.texture;
  sprite.pivot.set(pose.texture.width / 2, pose.foot + 1);
}

/**
 * A hero's art in a scene, loaded when the scene is first shown a hero of
 * that set and not before: a scene at rest has nobody in it. `of` answers
 * the art of the set asked for once it is loaded, and until then nothing,
 * asking for the set once and calling `loaded` when it arrives, for the
 * scene to draw again. A set that does not load leaves the scene playing on
 * without its hero; the failure is the page's own uncaught error, reported
 * once: a play asks for its hero on every frame, so the set that failed
 * stays the one asked for and is not loaded again until another set has
 * been (the review of PR-512).
 */
export function heroOnDemand<Art>(load: (set: string) => Promise<Art>, loaded: () => void): { of(set: string): Art | null; stop(): void } {
  let held: { readonly set: string; readonly art: Art } | null = null;
  /** The set last asked for, so that it is asked for once. */
  let asked: string | null = null;
  let stopped = false;
  return {
    of(set) {
      if (held?.set === set) return held.art;
      if (asked !== set) {
        asked = set;
        void load(set).then(
          (art) => {
            if (stopped || asked !== set) return;
            held = { set, art };
            loaded();
          },
          (error: unknown) => {
            reportError(error);
          },
        );
      }
      return null;
    },
    stop() {
      stopped = true;
    },
  };
}
