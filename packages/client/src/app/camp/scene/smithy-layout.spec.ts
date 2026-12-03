import { TILE } from './layout';
import { barBox, SMITHY } from './smithy-layout';
import { CORE, WALL_CORNERS, workView } from './work-layout';

/** The stage's box at the page's two shapes, in CSS pixels: a phone's, and the wide page's at its largest. */
const PHONE = { width: 352, height: 225 };
const WIDE = { width: 1416, height: 1020 };

describe("Where the smithy's working scene stands (Issue-506)", () => {
  it("stands the smithing game's bar between the anvil and the barrel at the scene's own scale, in the stage's CSS pixels", () => {
    expect(barBox(workView(PHONE.width, PHONE.height))).toEqual({ left: 268, top: 52, width: 18, height: 112 });
    expect(barBox(workView(WIDE.width, WIDE.height))).toEqual({ left: (30 + 134) * 6, top: (29 + 26) * 6, width: 54, height: 336 });
    // The bar is inside the core, right of the anvil and left of the barrel, and ends above the line everything stands on.
    const { x, y, width, height } = SMITHY.bar;
    expect(x).toBeGreaterThan(SMITHY.anvilX);
    expect(x + width).toBeLessThan(SMITHY.barrelX);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + height).toBeLessThanOrEqual(SMITHY.line);
  });

  it('stands the fixtures on one line on the floor, inside the core, and the smith behind it, west of the anvil', () => {
    // The wall's foot is half a tile under its last row of corners.
    const wallFoot = (WALL_CORNERS - 0.5) * TILE;
    expect(SMITHY.line).toBeGreaterThan(wallFoot);
    expect(SMITHY.line).toBeLessThanOrEqual(CORE.height);
    expect([SMITHY.hearthX, SMITHY.anvilX, SMITHY.barrelX].every((x) => x > 0 && x < CORE.width)).toBe(true);
    expect(SMITHY.heroX).toBeGreaterThan(SMITHY.hearthX);
    expect(SMITHY.heroX).toBeLessThan(SMITHY.anvilX);
    // The smith stands behind the fixtures' line, so the anvil, drawn after, hides the feet.
    expect(SMITHY.heroLine).toBeLessThan(SMITHY.line);
    expect(SMITHY.heroLine).toBeGreaterThan(wallFoot);
  });
});
