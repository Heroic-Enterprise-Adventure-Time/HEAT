import { Assets, Rectangle, Texture } from 'pixi.js';

import { must } from '@heat/engine';

import { fetchIconNames, iconAddress, type IconNames } from '../../icon-names';
import { SET_CLIPS } from '../../sprite-sets';
import { isSetOf, loadSpriteSet, type SetPath, type SpriteSet } from '../../sprite-sheet';
import { fetchJson } from '../../static-json';
import { effectLayout, type EffectLayout, EffectManifestSchema, type ProjectileLayout, projectileLayout, type Rect } from './action-sprites';

/**
 * A battle unit's pictures, from its sprite set's sheet (`sprite-sheet.ts`;
 * docs/process/assets.md, rules 11, 28 and 30): a hero or a monster by its
 * east-facing animations, drawn mirrored for the other side, and a prop such
 * as a tree by its standing picture, its hit and its down. Each animation
 * stands on the foot row of its first frame, so a figure keeps its ground
 * whatever the canvas. Beside them, an action's two sprites: a weapon's
 * swing and an ability's effect (rules 32 to 35), and a drop's: a
 * resource's icon and the digits of its amount (rules 27 and 37).
 */

export interface Frames {
  readonly textures: readonly Texture[];
  /** The row of the first frame's lowest opaque pixel. */
  readonly foot: number;
}

export interface UnitArt {
  readonly stance: Frames;
  readonly walk: Frames;
  readonly act: Frames;
  /** The act's frame held until the action resolves (rule 11; the wolf's provenance). */
  readonly actHold: number;
  readonly hit: Frames;
  readonly down: Frames;
  /**
   * For a down marked `fadeAboveEnd`, the top row of its last frame's
   * picture: the rows above it fade evenly from the first frame to the last
   * (rule 30); null for any other.
   */
  readonly fadeAbove: number | null;
}

/** Where a unit's set is under `/art`: a hero's, a monster's or a prop's. */
export type UnitArtPath = SetPath<'figure' | 'monster' | 'prop'>;

/** A hero's set or a monster's: the battle draws both by the east-facing clips they share. */
async function figureArt(path: SetPath<'figure' | 'monster'>): Promise<UnitArt> {
  const sheet: SpriteSet<'figure'> | SpriteSet<'monster'> = isSetOf(path, 'monster') ? await loadSpriteSet(path, 'monster') : await loadSpriteSet(path, 'figure');
  const east = (animation: 'stance' | 'walk' | 'act' | 'hit' | 'down'): Frames => ({ textures: sheet.clip(`${animation}-east`), foot: sheet.foot(`${animation}-east`) });
  return { stance: east('stance'), walk: east('walk'), act: east('act'), actHold: sheet.set.actHold, hit: east('hit'), down: east('down'), fadeAbove: null };
}

async function propArt(path: SetPath<'prop'>): Promise<UnitArt> {
  const sheet = await loadSpriteSet(path, 'prop');
  // A prop keeps the ground its standing picture has, through its hit and its down (rule 31).
  const foot = sheet.foot('standing');
  const still: Frames = { textures: sheet.clip('standing'), foot };
  return { stance: still, walk: still, act: still, actHold: 0, hit: { textures: sheet.clip('hit'), foot }, down: { textures: sheet.clip('down'), foot }, fadeAbove: sheet.set.fadeAbove };
}

/** A weapon's swing, drawn beside its wielder while it acts (rules 32 and 33). */
export interface WeaponArt {
  readonly swing: readonly Texture[];
  /** The swing's hold frame, in step with the act's own: the blow, or for a bow the string at rest after the release, which is when its arrow leaves. */
  readonly holdFrame: number;
  /** Each frame's grip, the pixel in the wielder's hand, from the provenance: PixelLab draws the swing turning about the canvas, not the hand. */
  readonly grips: readonly { readonly x: number; readonly y: number }[];
  /** How long each frame before the hold lasts, where the provenance says; a frame it does not name lasts as long as the act's. */
  readonly frameMs: readonly number[];
  /** A bow's nock on each frame, the middle of its string, where an arrow's tail sits while it is drawn; none for a weapon that shoots nothing. */
  readonly nocks: readonly { readonly x: number; readonly y: number }[] | null;
}

/**
 * Where a weapon's grip goes, from an actor's feet facing east: its
 * leading hand at the act's hold frame, the same on every set, all made on
 * one skeleton (measured on every hero set, Issue-130: the fist 10 to 13 px
 * ahead of the canvas's centre and 20 px above the feet). The battle's
 * scene holds a weapon there, and the smithy's the smith's hammer
 * (Issue-506).
 */
export const HAND = { x: 10, y: -20 } as const;

/** An ability's effect, cut from its game pack's sheet (rule 34), and its projectile where it has one (rule 35). */
export interface EffectArt {
  readonly layout: EffectLayout;
  readonly frames: readonly Texture[];
  readonly projectile: { readonly layout: ProjectileLayout; readonly frames: readonly Texture[] } | null;
}

/** A weapon's art: `<set>` under `/art/weapons`. */
export async function loadWeaponArt(set: string): Promise<WeaponArt> {
  const sheet = await loadSpriteSet(`weapons/${set}`, 'weapon');
  const { holdFrame, grips, frameMs, nocks } = sheet.set.swing;
  const pixels = (list: readonly (readonly [number, number])[]) => list.map(([x, y]) => ({ x, y }));
  return { swing: sheet.clip('swing'), holdFrame, grips: pixels(grips), frameMs, nocks: nocks ? pixels(nocks) : null };
}

/**
 * The effects cut so far, by set. An effect is its game pack's own sheet
 * and manifest, not a set the build packs, so its frames are cut here, once:
 * PixiJS keeps the sheet's picture by its address, and this keeps the
 * textures cut from it. A load that fails is dropped, so the next battle
 * tries again rather than failing until a reload.
 */
const effects = new Map<string, Promise<EffectArt>>();

/** An effect's art, loaded once: `<set>` under `/art/effects`. */
export function loadEffectArt(set: string): Promise<EffectArt> {
  const base = `/art/effects/${set}`;
  let art = effects.get(set);
  if (!art) {
    art = (async () => {
      const manifest = await fetchJson(`${base}/manifest.json`, EffectManifestSchema);
      const cut = async (clip: { readonly sheet: string; readonly frames: readonly Rect[] }) => {
        const sheet = await Assets.load<Texture>(`${base}/${clip.sheet}`);
        return clip.frames.map((r) => new Texture({ source: sheet.source, frame: new Rectangle(r.x, r.y, r.width, r.height) }));
      };
      const layout = effectLayout(manifest);
      const flying = projectileLayout(manifest);
      return { layout, frames: await cut(layout), projectile: flying && { layout: flying, frames: await cut(flying) } };
    })();
    effects.set(set, art);
    art.catch(() => { effects.delete(set); });
  }
  return art;
}

/** The icons' index, read once for the scene: a load that fails is dropped, so the next battle asks again. */
let iconNames: Promise<IconNames> | null = null;

/**
 * A resource's icon, which the scene draws where an enemy dropped some
 * (assets.md, rules 25 to 27): the icon named for the resource as the
 * engine names it, at the address the icons' index gives it (`icon-names.ts`).
 */
export async function loadIconArt(material: string): Promise<Texture> {
  if (!iconNames) {
    const names = fetchIconNames();
    iconNames = names;
    names.catch(() => { if (iconNames === names) iconNames = null; });
  }
  const address = iconAddress(await iconNames, material);
  if (!address) throw new Error(`the icons' index has no ${material}`);
  return Assets.load<Texture>(address);
}

/** A font's glyphs, each by its character: `<set>` under `/art/fonts` (rule 37). */
export async function loadGlyphArt(set: string): Promise<ReadonlyMap<string, Texture>> {
  const sheet = await loadSpriteSet(`fonts/${set}`, 'font');
  return new Map(SET_CLIPS.font.map((glyph) => [glyph, must(sheet.clip(glyph)[0], `the glyph ${glyph} of ${set}`)]));
}

/** A set's art: `heroes/<set>`, `monsters/<set>` or `props/<set>` under `/art`. */
export function loadUnitArt(path: UnitArtPath): Promise<UnitArt> {
  return isSetOf(path, 'prop') ? propArt(path) : figureArt(path);
}
