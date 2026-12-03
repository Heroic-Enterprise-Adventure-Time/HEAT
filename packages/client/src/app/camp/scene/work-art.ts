import { Assets, Rectangle, Texture } from 'pixi.js';
import * as z from 'zod/mini';

import { effectLayout, EffectManifestSchema } from '../../adventure/battle/action-sprites';
import { checkJson, fetchJson } from '../../static-json';
import type { PartKind, WorkSet } from '../../work-sets';
import { type TilesetJson, TilesetJsonSchema } from './ground';

/**
 * A working scene's art as a scene loads it (decision 0070 as amended,
 * Issue-499, Issue-506): the parts the build published from `art/minigames`, each file
 * under a name that carries its hash, found through the one index beside
 * them, `/art/minigames/pictures.json`, which also says what the build read
 * about a part (`packages/client/scripts/scene-art.mjs`). The sets a scene
 * may ask for, and the kind of each, are `work-sets.ts`'s, which the build
 * publishes from. Imported only by a scene, so it loads with PixiJS.
 */

const BASE = '/art/minigames';
const INDEX = `${BASE}/pictures.json`;

const Pixel = z.tuple([z.number(), z.number()]);

/** What the index says of a part of each kind, checked where it is read (angular.md, rule 4). */
const PART_SCHEMAS = {
  /** A room: PixelLab's tileset and its sheet (assets.md, rule 14). */
  room: z.object({ kind: z.literal('room'), tileset: z.string(), image: z.string() }),
  /** A fixture: its standing picture, and where it stands in that picture's canvas, a column and the row under its lowest (rule 45). */
  fixture: z.object({ kind: z.literal('fixture'), image: z.string(), feet: Pixel }),
  /** The bellows: the frames of their press from open to shut, the end of the handle on each, and the row they stand on (rule 46). */
  bellows: z.object({ kind: z.literal('bellows'), frames: z.array(z.string()), handles: z.array(Pixel), base: z.number() }),
  /** The piece being worked: the shapes a scene shows of it, from the first to the last, and where it lies in their canvas (rule 46). */
  piece: z.object({ kind: z.literal('piece'), frames: z.array(z.string()), feet: Pixel }),
  /** An effect, a fire or a burst of sparks: the effects tool's manifest and the sheet of its whole clip (rule 44). */
  effect: z.object({ kind: z.literal('effect'), manifest: z.string(), image: z.string() }),
} satisfies { readonly [Kind in PartKind]: z.ZodMiniType<{ kind: Kind }> };

type PartFacts = { readonly [Kind in PartKind]: z.output<(typeof PART_SCHEMAS)[Kind]> };
const SCHEMA_OF: { readonly [Kind in PartKind]: z.ZodMiniType<PartFacts[Kind]> } = PART_SCHEMAS;

/** The index: each set's part, read as its kind when a scene asks for it. */
export type WorkIndex = Readonly<Record<string, unknown>>;

/** The index of the working scenes' art, fetched anew by each scene: it is small and is the one file of the art a browser keeps only for a minute. */
export function loadWorkIndex(): Promise<WorkIndex> {
  return fetchJson(INDEX, z.record(z.string(), z.unknown()));
}

function part<Kind extends PartKind>(index: WorkIndex, set: WorkSet<Kind>, kind: Kind): PartFacts[Kind] {
  return checkJson(`${INDEX}, ${set}`, index[set], SCHEMA_OF[kind]);
}

const picture = (name: string) => Assets.load<Texture>(`${BASE}/${name}`);

export interface RoomArt {
  readonly tileset: TilesetJson;
  readonly sheet: Texture;
}

export async function loadRoom(index: WorkIndex, set: WorkSet<'room'>): Promise<RoomArt> {
  const { tileset, image } = part(index, set, 'room');
  return { tileset: await fetchJson(`${BASE}/${tileset}`, TilesetJsonSchema), sheet: await picture(image) };
}

export interface FixtureArt {
  readonly texture: Texture;
  /** Where the fixture stands in its picture: a column, and the row under its lowest. */
  readonly feet: readonly [number, number];
}

export async function loadFixture(index: WorkIndex, set: WorkSet<'fixture'>): Promise<FixtureArt> {
  const { image, feet } = part(index, set, 'fixture');
  return { texture: await picture(image), feet };
}

export interface BellowsArt {
  /** The press, from open to shut. */
  readonly frames: readonly Texture[];
  /** The end of the handle on each frame, in the frame's canvas. */
  readonly handles: readonly (readonly [number, number])[];
  /** The row the bellows stand on, the same on every frame. */
  readonly base: number;
}

export async function loadBellows(index: WorkIndex, set: WorkSet<'bellows'>): Promise<BellowsArt> {
  const { frames, handles, base } = part(index, set, 'bellows');
  return { frames: await Promise.all(frames.map(picture)), handles, base };
}

export interface PieceArt {
  /** The shapes the scene shows, from the piece as it is laid down to the last the work brings it to. */
  readonly frames: readonly Texture[];
  /** Where the piece lies in its canvas, the same on every shape: a column, and the row under its lowest. */
  readonly feet: readonly [number, number];
}

export async function loadPiece(index: WorkIndex, set: WorkSet<'piece'>): Promise<PieceArt> {
  const { frames, feet } = part(index, set, 'piece');
  return { frames: await Promise.all(frames.map(picture)), feet };
}

export interface EffectArt {
  readonly frames: readonly Texture[];
  /** The top left of a frame from the feet of the fixture the effect plays at: the fire's furnace or hearth, the sparks' anvil. */
  readonly offset: { readonly x: number; readonly y: number };
  readonly frameMs: number;
}

export async function loadEffect(index: WorkIndex, set: WorkSet<'effect'>): Promise<EffectArt> {
  const { manifest, image } = part(index, set, 'effect');
  // The build publishes the one sheet of the manifest's whole clip, and refuses a manifest that names another for it.
  const layout = effectLayout(await fetchJson(`${BASE}/${manifest}`, EffectManifestSchema));
  const sheet = await picture(image);
  return {
    frames: layout.frames.map((r) => new Texture({ source: sheet.source, frame: new Rectangle(r.x, r.y, r.width, r.height) })),
    offset: layout.offset,
    frameMs: layout.frameMs,
  };
}
