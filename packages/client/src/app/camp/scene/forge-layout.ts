import { type StageBox, stageBox, type WorkView } from './work-layout';

/**
 * Where the forge's working scene stands (decision 0070 as amended,
 * Issue-499; assets.md, rules 43 to 46): what stands in its room, and where
 * the page stands the heat's scale over it. The room itself, its core, its
 * scale and the window a stage shows of it, is every working scene's
 * (`work-layout.ts`). The places are the art's own, the room's `laidAs`
 * (`art/minigames/forge-room-01/provenance.json`), in art pixels from the
 * core's top left corner.
 */
export const FORGE = {
  /** The row under the feet of everything that stands on the floor. */
  line: 84,
  /** The column the furnace's feet stand at. */
  furnaceX: 116,
  /** The column the hero's feet stand at, facing east. */
  heroX: 38,
  /** The column of the end of the bellows' handle, where the hero's leading hand is. */
  handleX: 48,
  /** The heat's scale, a page element the page stands beside the furnace (game.md, "Crafting"). */
  gauge: { x: 154, y: 18, width: 12, height: 68 },
} as const;

/** Where the heat's scale stands over a stage that shows `view`: beside the furnace, at the scene's own scale. */
export function gaugeBox(view: WorkView): StageBox {
  return stageBox(view, FORGE.gauge);
}
