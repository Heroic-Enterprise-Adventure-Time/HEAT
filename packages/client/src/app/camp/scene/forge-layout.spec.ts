import { FORGE, gaugeBox } from './forge-layout';
import { CORE, workView } from './work-layout';

/** The stage's box at the page's two shapes, in CSS pixels: a phone's, and the wide page's at its largest. */
const PHONE = { width: 352, height: 225 };
const WIDE = { width: 1416, height: 1020 };

describe("Where the forge's working scene stands (Issue-499)", () => {
  it("stands the heat's scale beside the furnace at the scene's own scale, in the stage's CSS pixels", () => {
    expect(gaugeBox(workView(PHONE.width, PHONE.height))).toEqual({ left: 308, top: 36, width: 24, height: 136 });
    expect(gaugeBox(workView(WIDE.width, WIDE.height))).toEqual({ left: (30 + 154) * 6, top: (29 + 18) * 6, width: 72, height: 408 });
    // The scale is inside the core, right of the furnace, and ends at the line everything stands on or above it.
    const { x, y, width, height } = FORGE.gauge;
    expect(x + width).toBeLessThanOrEqual(CORE.width);
    expect(x).toBeGreaterThan(FORGE.furnaceX);
    expect(y + height).toBeLessThanOrEqual(CORE.height);
  });
});
