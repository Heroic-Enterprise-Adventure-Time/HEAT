import { type StageBox, stageBox, type WorkView } from './work-layout';

/**
 * Where the smithy's working scene stands (decision 0070 as amended,
 * Issue-506; assets.md, rules 43 to 46): what stands in its room, and where
 * the page stands the smithing game's bar over it. The room itself is every
 * working scene's (`work-layout.ts`). The places are the art's own, the
 * room's `laidAs` (`art/minigames/smithy-room-01/provenance.json`), in art
 * pixels from the core's top left corner, but for the smith's line, which
 * the mock-ups laid for a piece drawn out to a blade and the scene lays for
 * the last shape it shows.
 */
export const SMITHY = {
  /** The row under the feet of the hearth, the anvil and the barrel. */
  line: 86,
  /** The columns their feet stand at. */
  hearthX: 30,
  anvilX: 103,
  barrelX: 160,
  /** The column the smith's feet stand at, facing east, */
  heroX: 80,
  /**
   * and the row under them: behind the fixtures' line, so that the anvil,
   * drawn after, hides the feet and the hammer's head comes down on the
   * piece. A hero's hold frame puts the row under the head 9 above the line
   * the hero stands on, and the top of the piece as worked as the scene
   * shows it is 21 above the fixtures' line, the anvil's face's 18 and the 3
   * rows of the piece's last shape shown (its provenance's `thickness`): 21
   * less 9 is 12 behind (assets.md, rule 44). The head is inside the thicker
   * shapes before it by the difference.
   */
  heroLine: 74,
  /** Where the piece lies, from the anvil's feet: on the middle of the top row of its face. */
  piece: { x: 4, y: -18 },
  /** The smithing game's bar, a page element the page stands between the anvil and the barrel (game.md, "Crafting"). */
  bar: { x: 134, y: 26, width: 9, height: 56 },
} as const;

/** Where the bar stands over a stage that shows `view`: between the anvil and the barrel, at the scene's own scale. */
export function barBox(view: WorkView): StageBox {
  return stageBox(view, SMITHY.bar);
}
