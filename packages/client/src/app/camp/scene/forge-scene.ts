import { AnimatedSprite, type Application, Sprite, Texture } from 'pixi.js';

import { must } from '@heat/engine';

import type { WorkSet } from '../../work-sets';
import { FORGE } from './forge-layout';
import { atRest, type Fire, FIRES, type ForgeWork, type Pose, pressFrame, STILL_FRAME } from './forge-work';
import { sceneApp } from './scene-app';
import { type EffectArt, loadBellows, loadEffect, loadFixture, loadRoom, loadWorkIndex } from './work-art';
import { heroOnDemand, heroPose, type HeroPose, loadHeroSheet, standCanvas, standPose, workRoom } from './work-room';
import type { WorkSceneCallbacks, WorkSceneHandle } from './work-scenes';

/**
 * The forge's working scene, drawn with PixiJS (decision 0070 as amended,
 * Issue-499; decision 0028): the room seen from inside, its furnace with the
 * fire in its mouth, the bellows beside it and, while a craft's page is
 * open, the hero who crafts at the bellows, all at one whole number of
 * device pixels to an art pixel, with the wall and the floor running on to
 * fill the box (`work-room.ts`). The stage shows it in place of the camp
 * while the forge's panel is open, and a mini game plays in it: the scene is
 * handed what to show (`forge-work.ts`) and keeps no clock of the play, only
 * the fire's own loop. It reports the view it drew, so that the page can
 * stand the heat's scale beside the furnace.
 */

/** The forge's parts, each by its set under `art/minigames` (`work-sets.ts`). */
const ROOM: WorkSet<'room'> = 'forge-room-01';
const FURNACE: WorkSet<'fixture'> = 'forge-furnace-01';
const BELLOWS: WorkSet<'bellows'> = 'forge-bellows-01';
const FIRE_SETS: Readonly<Record<Fire, WorkSet<'effect'>>> = {
  banked: 'forge-fire-banked-01',
  cool: 'forge-fire-cool-01',
  right: 'forge-fire-right-01',
  hot: 'forge-fire-hot-01',
};

/** What the canvas is called, to a screen reader and to the browser test. */
const SCENE_LABEL = 'The forge';

/** A hero set's poses at the bellows, facing east: its still, its stance's first frame, and the frame its act holds (assets.md, rule 11). */
async function loadHeroArt(set: string): Promise<Readonly<Record<Pose, HeroPose>>> {
  const sheet = await loadHeroSheet(set);
  return { still: heroPose(sheet, 'still-east', 0), stance: heroPose(sheet, 'stance-east', 0), act: heroPose(sheet, 'act-east', sheet.set.actHold) };
}

/** Builds the forge on its application's canvas, in the host element. */
async function buildForgeScene(app: Application, host: HTMLElement, callbacks: WorkSceneCallbacks): Promise<WorkSceneHandle> {
  standCanvas(app, host, SCENE_LABEL);

  const index = await loadWorkIndex();
  const [art, furnace, bellows, ...burning] = await Promise.all([
    loadRoom(index, ROOM),
    loadFixture(index, FURNACE),
    loadBellows(index, BELLOWS),
    ...FIRES.map((fire) => loadEffect(index, FIRE_SETS[fire])),
  ]);
  const fires = new Map<Fire, EffectArt>(FIRES.map((fire, i) => [fire, must(burning[i], `the fire ${fire}`)]));

  // The room, and then what stands in it, back to front.
  const room = workRoom(app, host, art, callbacks);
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
  room.world.addChild(furnaceSprite, fireSprite, bellowsSprite, heroSprite);

  let work: ForgeWork = atRest(false);
  /** The fire the sprite holds, and whether as its still frame, so that it is handed its frames only when they change. */
  let burns: { readonly fire: Fire; readonly still: boolean } | null = null;

  const showFire = () => {
    if (burns?.fire === work.fire && burns.still === work.still) return;
    burns = { fire: work.fire, still: work.still };
    const fire = must(fires.get(work.fire), `the fire ${work.fire}`);
    fireSprite.textures = fire.frames.map((texture) => ({ texture, time: fire.frameMs }));
    fireSprite.position.set(FORGE.furnaceX + fire.offset.x, FORGE.line + fire.offset.y);
    if (work.still) fireSprite.gotoAndStop(STILL_FRAME[work.fire]);
    else fireSprite.gotoAndPlay(0);
  };

  const showHero = () => {
    const poses = work.hero && heroes.of(work.hero.set);
    heroSprite.visible = Boolean(poses);
    if (work.hero && poses) standPose(heroSprite, poses[work.hero.pose]);
  };
  const heroes = heroOnDemand(loadHeroArt, showHero);

  const draw = () => {
    showFire();
    bellowsSprite.texture = must(bellows.frames[pressFrame(work.shut, bellows.frames.length)], 'a frame of the press');
    showHero();
  };
  draw();

  // The fire's loop runs on this scene's ticker, which stands still with the page in a hidden tab.
  app.ticker.add((ticker) => { fireSprite.update(ticker); });
  room.watch();

  return {
    show(next) {
      if (next.scene !== 'forge') return;
      work = next;
      draw();
    },
    destroy() {
      heroes.stop();
      room.destroy();
    },
  };
}

/** Draws the forge at work in the host element; a scene whose art does not load leaves nothing there (`sceneApp`). */
export function createForgeScene(host: HTMLElement, callbacks: WorkSceneCallbacks): Promise<WorkSceneHandle> {
  // Nothing behind the room: it covers the box, and until it is loaded the stage's own surface shows.
  return sceneApp({ width: 1, height: 1, backgroundAlpha: 0, antialias: false, resolution: 1, roundPixels: true }, (app) => buildForgeScene(app, host, callbacks));
}
