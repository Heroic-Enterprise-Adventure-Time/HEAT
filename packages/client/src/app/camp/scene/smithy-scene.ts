import { AnimatedSprite, type Application, Sprite, Texture } from 'pixi.js';

import { BLOW_RESULTS, type BlowResult, must } from '@heat/engine';

import { HAND, loadWeaponArt } from '../../adventure/battle/battle-art';
import type { WorkSet } from '../../work-sets';
import type { Hammer } from '../panels/smithing-play';
import { sceneApp } from './scene-app';
import { SMITHY } from './smithy-layout';
import { atRest, pieceFrame, type SmithyWork, STILL_FRAME } from './smithy-work';
import { type EffectArt, type FixtureArt, loadEffect, loadFixture, loadPiece, loadRoom, loadWorkIndex } from './work-art';
import { heroOnDemand, heroPose, type HeroPose, loadHeroSheet, standCanvas, standPose, workRoom } from './work-room';
import type { WorkSceneCallbacks, WorkSceneHandle } from './work-scenes';

/**
 * The smithy's working scene, drawn with PixiJS (decision 0070 as amended,
 * Issue-506, on the art of Issue-505; decision 0028): the room seen from
 * inside, its hearth with the fire on its coals, the anvil, the quenching
 * barrel and, while a craft's page is open, the piece on the anvil and the
 * hero who crafts at it, hammer in hand, all at one whole number of device
 * pixels to an art pixel, with the wall and the floor running on to fill the
 * box (`work-room.ts`). The stage shows it in place of the camp while the
 * blacksmith's panel is open, and the smithing game plays in it: the scene
 * is handed what to show (`smithy-work.ts`) and keeps no clock of the play,
 * only the fire's loop and each burst of sparks, thrown once. It reports the
 * view it drew, so that the page can stand the game's bar beside the anvil.
 */

/** The smithy's parts, each by its set under `art/minigames` (`work-sets.ts`). */
const ROOM: WorkSet<'room'> = 'smithy-room-01';
const HEARTH: WorkSet<'fixture'> = 'smithy-hearth-01';
const ANVIL: WorkSet<'fixture'> = 'smithy-anvil-01';
const BARREL: WorkSet<'fixture'> = 'smithy-barrel-01';
const PIECE: WorkSet<'piece'> = 'smithy-piece-01';
const FIRE: WorkSet<'effect'> = 'smithy-fire-01';
/** The sparks a blow throws, by how it landed (assets.md, rule 44): the most on the mark, a few off it. One for each of the engine's `BLOW_RESULTS`, the list the scene loads them by. */
const SPARK_SETS: Readonly<Record<BlowResult, WorkSet<'effect'>>> = {
  true: 'smithy-sparks-mark-01',
  near: 'smithy-sparks-near-01',
  miss: 'smithy-sparks-far-01',
};

/** The hammer the smith works with, whatever the hero carries on an adventure: a weapon's set under `art/weapons`. */
const HAMMER = 'hammer-01';

/** What the canvas is called, to a screen reader and to the browser test. */
const SCENE_LABEL = "The blacksmith's";

/** How the smith stands: at ease, or with the hammer lifted or down. */
type Stand = Hammer | 'ease';

/** A hero set's poses at the anvil, facing east: its still, its act's first frame, the hammer lifted, and the frame its act holds, the blow (assets.md, rule 11). */
async function loadHeroArt(set: string): Promise<Readonly<Record<Stand, HeroPose>>> {
  const sheet = await loadHeroSheet(set);
  return { ease: heroPose(sheet, 'still-east', 0), lifted: heroPose(sheet, 'act-east', 0), down: heroPose(sheet, 'act-east', sheet.set.actHold) };
}

/** An effect's frames as an animated sprite plays them. */
const clipOf = (effect: EffectArt) => effect.frames.map((texture) => ({ texture, time: effect.frameMs }));

/** Builds the smithy on its application's canvas, in the host element. */
async function buildSmithyScene(app: Application, host: HTMLElement, callbacks: WorkSceneCallbacks): Promise<WorkSceneHandle> {
  standCanvas(app, host, SCENE_LABEL);

  const index = await loadWorkIndex();
  const [art, hearth, anvil, barrel, piece, fire, hammer, ...thrown] = await Promise.all([
    loadRoom(index, ROOM),
    loadFixture(index, HEARTH),
    loadFixture(index, ANVIL),
    loadFixture(index, BARREL),
    loadPiece(index, PIECE),
    loadEffect(index, FIRE),
    loadWeaponArt(HAMMER),
    ...BLOW_RESULTS.map((result) => loadEffect(index, SPARK_SETS[result])),
  ]);
  const bursts = new Map<BlowResult, EffectArt>(BLOW_RESULTS.map((result, i) => [result, must(thrown[i], `the sparks of a blow that is ${result}`)]));

  /** A fixture standing with its feet on the fixtures' line, at its column. */
  const standing = (fixture: FixtureArt, x: number) => {
    const sprite = new Sprite(fixture.texture);
    sprite.position.set(x - fixture.feet[0], SMITHY.line - fixture.feet[1]);
    return sprite;
  };

  // The room, and then what stands in it, back to front (the room's `laidAs`).
  const room = workRoom(app, host, art, callbacks);
  // The fire burns on the hearth's coals, drawn over the hearth: each of its frames stands from the hearth's feet (rule 45).
  const fireSprite = new AnimatedSprite({ textures: clipOf(fire), autoUpdate: false });
  fireSprite.position.set(SMITHY.hearthX + fire.offset.x, SMITHY.line + fire.offset.y);
  // The smith stands behind the fixtures' line and is drawn before the anvil, which hides their feet.
  const heroSprite = new Sprite(Texture.EMPTY);
  heroSprite.position.set(SMITHY.heroX, SMITHY.heroLine);
  heroSprite.visible = false;
  // The piece lies on the anvil's face, every shape of it on the same row.
  const pieceSprite = new Sprite(Texture.EMPTY);
  pieceSprite.position.set(SMITHY.anvilX + SMITHY.piece.x - piece.feet[0], SMITHY.line + SMITHY.piece.y - piece.feet[1]);
  pieceSprite.visible = false;
  const hammerSprite = new Sprite(Texture.EMPTY);
  hammerSprite.visible = false;
  // The sparks fly from the anvil, drawn over everything: each burst's frames stand from the anvil's feet.
  const sparksSprite = new AnimatedSprite({ textures: [Texture.EMPTY], autoUpdate: false, loop: false });
  sparksSprite.visible = false;
  sparksSprite.onComplete = () => { sparksSprite.visible = false; };
  room.world.addChild(standing(hearth, SMITHY.hearthX), fireSprite, standing(barrel, SMITHY.barrelX), heroSprite, standing(anvil, SMITHY.anvilX), pieceSprite, hammerSprite, sparksSprite);

  let work: SmithyWork = atRest(false);
  /** Whether the fire is held as its still frame, so that it is set going or stopped only when that changes. */
  let fireStill: boolean | null = null;
  /** The blow whose sparks the sprite last threw, so that each blow's are thrown once; null while there are none to show. */
  let threw: number | null = null;

  const showFire = () => {
    if (fireStill === work.still) return;
    fireStill = work.still;
    if (work.still) fireSprite.gotoAndStop(STILL_FRAME.fire);
    else fireSprite.gotoAndPlay(0);
  };

  /** The hammer of each stand that holds one, by the frame of its swing: lifted is the swing's first, and down the one it holds, the blow. */
  const swingFrame: Readonly<Record<Hammer, number>> = { lifted: 0, down: hammer.holdFrame };

  const showHero = () => {
    const poses = work.hero && heroes.of(work.hero.set);
    const held = work.hero?.hammer ?? null;
    heroSprite.visible = Boolean(poses);
    hammerSprite.visible = Boolean(poses) && held !== null;
    if (!poses) return;
    standPose(heroSprite, poses[held ?? 'ease']);
    if (held === null) return;
    // The hammer's grip is in the smith's leading hand, as a weapon's is in a battle, on each frame of its swing.
    const frame = swingFrame[held];
    const grip = must(hammer.grips[frame], `grip ${String(frame)} of the hammer`);
    hammerSprite.texture = must(hammer.swing[frame], `frame ${String(frame)} of the hammer`);
    hammerSprite.position.set(SMITHY.heroX + HAND.x - grip.x, SMITHY.heroLine + HAND.y - grip.y);
  };
  const heroes = heroOnDemand(loadHeroArt, showHero);

  const showPiece = () => {
    pieceSprite.visible = work.piece !== null;
    if (work.piece !== null) pieceSprite.texture = must(piece.frames[pieceFrame(work.piece, piece.frames.length)], 'a shape of the piece');
  };

  const showSparks = () => {
    const { sparks } = work;
    if (!sparks) {
      threw = null;
      sparksSprite.visible = false;
      return;
    }
    if (threw === sparks.blow) return;
    threw = sparks.blow;
    const burst = must(bursts.get(sparks.result), `the sparks of a blow that is ${sparks.result}`);
    sparksSprite.textures = clipOf(burst);
    sparksSprite.position.set(SMITHY.anvilX + burst.offset.x, SMITHY.line + burst.offset.y);
    sparksSprite.visible = true;
    if (work.still) sparksSprite.gotoAndStop(STILL_FRAME.sparks[sparks.result]);
    else sparksSprite.gotoAndPlay(0);
  };

  const draw = () => {
    showFire();
    showHero();
    showPiece();
    showSparks();
  };
  draw();

  // The fire's loop and the sparks run on this scene's ticker, which stands still with the page in a hidden tab.
  app.ticker.add((ticker) => {
    fireSprite.update(ticker);
    sparksSprite.update(ticker);
  });
  room.watch();

  return {
    show(next) {
      if (next.scene !== 'smithy') return;
      work = next;
      draw();
    },
    destroy() {
      heroes.stop();
      room.destroy();
    },
  };
}

/** Draws the smithy at work in the host element; a scene whose art does not load leaves nothing there (`sceneApp`). */
export function createSmithyScene(host: HTMLElement, callbacks: WorkSceneCallbacks): Promise<WorkSceneHandle> {
  // Nothing behind the room: it covers the box, and until it is loaded the stage's own surface shows.
  return sceneApp({ width: 1, height: 1, backgroundAlpha: 0, antialias: false, resolution: 1, roundPixels: true }, (app) => buildSmithyScene(app, host, callbacks));
}
