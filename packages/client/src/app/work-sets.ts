/**
 * What the art build and the page agree on about a facility's working scene,
 * the scene a mini game plays in (decision 0070 as amended, Issue-499;
 * typescript.md, rule 23): the sets under `art/minigames` the page draws,
 * the kind of part each is, and the files of a part of each kind. The build
 * (`packages/client/scripts/scene-art.mjs`) publishes these sets and no
 * other, refuses one whose provenance says another kind or that lacks a
 * file, and names each in `/art/minigames/pictures.json`; a scene asks that
 * index for a set by a name from here (`work-art.ts`). A set under
 * `art/minigames` that is not named here is art no scene draws yet, and is
 * not published.
 *
 * Node runs this file as it is for the build, with its types stripped, so it
 * holds only what stripping leaves working: no enum, no namespace, no
 * import that is not a type's.
 */

/**
 * The kinds of part, each with the kind its provenance says (assets.md,
 * rule 43) and the files the build publishes of it. A fixture is one
 * standing picture. The bellows are a fixture that is pressed: their frames
 * are `press-<i>.png`, as many as the provenance says.
 */
export const PART_KINDS = {
  room: { provenance: 'scene ground tileset', files: ['tileset.json', 'tileset.png'] },
  fixture: { provenance: 'scene fixture', files: ['standing.png'] },
  bellows: { provenance: 'scene fixture', files: [] },
  fire: { provenance: 'scene effect', files: ['manifest.json', 'whole.png'] },
} as const;

export type PartKind = keyof typeof PART_KINDS;

/** The sets the page draws, each by its directory under `art/minigames`, and the kind of part it is. */
export const WORK_SETS = {
  'forge-room-01': 'room',
  'forge-furnace-01': 'fixture',
  'forge-bellows-01': 'bellows',
  'forge-fire-banked-01': 'fire',
  'forge-fire-cool-01': 'fire',
  'forge-fire-right-01': 'fire',
  'forge-fire-hot-01': 'fire',
} as const satisfies Record<string, PartKind>;

/** A set of this kind that a scene may ask the index for. */
export type WorkSet<Kind extends PartKind> = { [Set in keyof typeof WORK_SETS]: (typeof WORK_SETS)[Set] extends Kind ? Set : never }[keyof typeof WORK_SETS];
