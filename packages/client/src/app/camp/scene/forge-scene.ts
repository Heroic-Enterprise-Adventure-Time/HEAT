import { AnimatedSprite, type Application, Container, Rectangle, Sprite, Texture } from 'pixi.js';

import { must } from '@heat/engine';

import { loadSpriteSet } from '../../sprite-sheet';
import type { WorkSet } from '../../work-sets';
import { FORGE, roomCorners, roomTiles, workView, type WorkView } from './forge-layout';
import { atRest, type Fire, FIRES, type ForgeWork, type Pose, pressFrame, STILL_FRAME } from './forge-work';
import { layGround } from './ground';
import { TILE } from './layout';
import { sceneApp } from './scene-app';
import { watchSceneBox } from './scene-box';
import { type FireArt, loadBellows, loadFire, loadFixture, loadRoom, loadWorkIndex } from './work-art';

/**
 * The forge's working scene, drawn with PixiJS (decision 0070 as amended,
 * Issue-499; decision 0028): the room seen from inside, its furnace with the
 * fire in its mouth, the bellows beside it and, while a craft's page is
 * open, the hero who crafts at the bellows, all at one whole number of
 * device pixels to an art pixel, with the wall and the floor running on to
 * fill the box. The stage shows it in place of the camp while the forge's
 * panel is open, and a mini game plays in it: the scene is handed what to
 * show (`forge-work.ts`) and keeps no clock of the play, only the fire's own
 * loop. It reports the view it drew, so that the page can stand the heat's
 * scale beside the furnace.
 */

export interface ForgeSceneCallbacks {
  /** The view the scene now draws, when its box or the device pixel ratio changed it. */
  readonly onView: (view: WorkView) => void;
}

export interface ForgeSceneHandle {
  show(work: ForgeWork): void;
  destroy(): void;
}

/** The forge's parts, each by its set under `art/minigames` (`work-sets.ts`). */
const ROOM: WorkSet<'room'> = 'forge-room-01';
const FURNACE: WorkSet<'fixture'> = 'forge-furnace-01';
const BELLOWS: WorkSet<'bellows'> = 'forge-bellows-01';
const FIRE_SETS: Readonly<Record<Fire, WorkSet<'fire'>>> = {
  banked: 'forge-fire-banked-01',
  cool: 'forge-fire-cool-01',
  right: 'forge-fire-right-01',
  hot: 'forge-fire-hot-01',
};

/** What the canvas is called, to a screen reader and to the browser test. */
const SCENE_LABEL = 'The forge';

/** A hero's picture in each pose, and the row it stands on. */
interface HeroArt {
  readonly set: string;
  readonly poses: Readonly<Record<Pose, { readonly texture: Texture; readonly foot: number }>>;
}

/** A hero set's poses at the bellows, facing east: its still, its stance's first frame, and the frame its act holds (assets.md, rule 11). */
async function loadHeroArt(set: string): Promise<HeroArt> {
  const sheet = await loadSpriteSet(`heroes/${set}`, 'figure');
  const pose = (clip: 'still-east' | 'stance-east' | 'act-east', frame: number) => ({
    texture: must(sheet.clip(clip)[frame], `frame ${String(frame)} of ${clip} of ${set}`),
    foot: sheet.foot(clip),
  });
  return { set, poses: { still: pose('still-east', 0), stance: pose('stance-east', 0), act: pose('act-east', sheet.set.actHold) } };
}

/** Builds the forge on its application's canvas, in the host element. */
async function buildForgeScene(app: Application, host: HTMLElement, callbacks: ForgeSceneCallbacks): Promise<ForgeSceneHandle> {
  app.canvas.style.imageRendering = 'pixelated';
  app.canvas.style.display = 'block';
  app.canvas.setAttribute('role', 'img');
  app.canvas.setAttribute('aria-label', SCENE_LABEL);
  host.appendChild(app.canvas);

  const index = await loadWorkIndex();
  const [room, furnace, bellows, ...burning] = await Promise.all([
    loadRoom(index, ROOM),
    loadFixture(index, FURNACE),
    loadBellows(index, BELLOWS),
    ...FIRES.map((fire) => loadFire(index, FIRE_SETS[fire])),
  ]);
  const fires = new Map<Fire, FireArt>(FIRES.map((fire, i) => [fire, must(burning[i], `the fire ${fire}`)]));

  // The world, in the core's pixels: the room, then what stands in it, back to front.
  const world = new Container();
  const ground = new Container();
  world.addChild(ground);
  app.stage.addChild(world);

  const furnaceSprite = new Sprite(furnace.texture);
  furnaceSprite.position.set(FORGE.furnaceX - furnace.feet[0], FORGE.line - furnace.feet[1]);
  // The fire burns in the furnace's mouth, drawn over it: each of its frames stands from the furnace's feet (rule 45).
  const fireSprite = new AnimatedSprite({ textures: [Texture.EMPTY], autoUpdate: false });
  const bellowsSprite = new Sprite(must(bellows.frames[0], 'the bellows open'));
  // The end of the handle, open, is at the hero's hand, and the stand's feet are on the line.
  bellowsSprite.position.set(FORGE.handleX - must(bellows.handles[0], 'the handle of the bellows open')[0], FORGE.line - (bellows.base + 1));
  const heroSprite = new Sprite(Texture.EMPTY);
  heroSprite.position.set(FORGE.heroX, FORGE.line);
  heroSprite.visible = false;
  world.addChild(furnaceSprite, fireSprite, bellowsSprite, heroSprite);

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

  let destroyed = false;
  let work: ForgeWork = atRest(false);
  /** The fire the sprite holds, and whether as its still frame, so that it is handed its frames only when they change. */
  let burns: { readonly fire: Fire; readonly still: boolean } | null = null;
  let heroArt: HeroArt | null = null;
  /** The hero set last asked for, so that it is asked for once. */
  let asked: string | null = null;

  const showFire = () => {
    if (burns?.fire === work.fire && burns.still === work.still) return;
    burns = { fire: work.fire, still: work.still };
    const art = must(fires.get(work.fire), `the fire ${work.fire}`);
    fireSprite.textures = art.frames.map((texture) => ({ texture, time: art.frameMs }));
    fireSprite.position.set(FORGE.furnaceX + art.offset.x, FORGE.line + art.offset.y);
    if (work.still) fireSprite.gotoAndStop(STILL_FRAME[work.fire]);
    else fireSprite.gotoAndPlay(0);
  };

  const showHero = () => {
    const wanted = work.hero;
    if (!wanted || heroArt?.set !== wanted.set) {
      heroSprite.visible = false;
      if (!wanted || asked === wanted.set) return;
      asked = wanted.set;
      const { set } = wanted;
      void loadHeroArt(set).then(
        (art) => {
          if (destroyed || asked !== set) return;
          heroArt = art;
          showHero();
        },
        (error: unknown) => {
          // The scene plays on without its hero; the failure is the page's own uncaught error, and the next hero asked for is loaded.
          if (asked === set) asked = null;
          reportError(error);
        },
      );
      return;
    }
    const pose = heroArt.poses[wanted.pose];
    heroSprite.texture = pose.texture;
    heroSprite.pivot.set(pose.texture.width / 2, pose.foot + 1);
    heroSprite.visible = true;
  };

  const draw = () => {
    showFire();
    bellowsSprite.texture = must(bellows.frames[pressFrame(work.shut, bellows.frames.length)], 'a frame of the press');
    showHero();
  };
  draw();

  // The fire's loop runs on this scene's ticker, which stands still with the page in a hidden tab.
  app.ticker.add((ticker) => { fireSprite.update(ticker); });

  let shown = '';
  const stopWatching = watchSceneBox(host, (box) => {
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

  return {
    show(next) {
      work = next;
      draw();
    },
    destroy() {
      destroyed = true;
      stopWatching();
      clearRoom();
      app.destroy(true, { children: true });
    },
  };
}

/** Draws the forge at work in the host element; a scene whose art does not load leaves nothing there (`sceneApp`). */
export function createForgeScene(host: HTMLElement, callbacks: ForgeSceneCallbacks): Promise<ForgeSceneHandle> {
  // Nothing behind the room: it covers the box, and until it is loaded the stage's own surface shows.
  return sceneApp({ width: 1, height: 1, backgroundAlpha: 0, antialias: false, resolution: 1, roundPixels: true }, (app) => buildForgeScene(app, host, callbacks));
}
