import { CORE, FORGE, gaugeBox, MAX_CSS_SCALE, roomCorners, roomTiles, workView } from './forge-layout';

/** The stage's box at the page's two shapes, in CSS pixels: a phone's, and the wide page's at its largest. */
const PHONE = { width: 352, height: 225 };
const WIDE = { width: 1416, height: 1020 };

describe("Where the forge's working scene stands (Issue-499)", () => {
  it("draws the core at 2 on a phone's stage and at the most it may on the wide page's, the core whole and centred in each", () => {
    expect(workView(PHONE.width, PHONE.height)).toEqual({ scale: 2, cssScale: 2, width: 176, height: 113, x: 0, y: 0 });
    // 1416 by 1020 would fit the core at 8: the scene stops at 6, and shows more of the room around it.
    expect(workView(WIDE.width, WIDE.height)).toEqual({ scale: MAX_CSS_SCALE, cssScale: MAX_CSS_SCALE, width: 236, height: 170, x: 30, y: 29 });
  });

  it('counts the scale in device pixels, so that a dense screen draws the same room sharper and no larger', () => {
    // A phone at a ratio of 3: the box is three times the device pixels, and an art pixel is still 2 CSS pixels.
    expect(workView(PHONE.width * 3, PHONE.height * 3, 3)).toEqual({ scale: 6, cssScale: 2, width: 176, height: 113, x: 0, y: 0 });
    // A ratio that is no whole number gives the nearest whole scale under the fit: 1.5 by 352 is 528, which fits the core at 3.
    expect(workView(528, 338, 1.5)).toMatchObject({ scale: 3, cssScale: 2 });
    // The wide page at a ratio of 2: no more than 6 CSS pixels, which is 12 of the device's.
    expect(workView(WIDE.width * 2, WIDE.height * 2, 2)).toMatchObject({ scale: 12, cssScale: 6, x: 30, y: 29 });
  });

  it('draws a box smaller than the core at 1 and crops the core evenly, and never divides by a box that has no size yet', () => {
    expect(workView(100, 80)).toEqual({ scale: 1, cssScale: 1, width: 100, height: 80, x: -38, y: -16 });
    expect(workView(0, 0)).toMatchObject({ scale: 1, width: 1, height: 1 });
  });

  it("lays the wall on the corners down to the wall's last row, above the core as well, and the floor on every row below", () => {
    // Two rows of tiles above the core's top and four from it: seven rows of corners, from row -2.
    const corners = roomCorners(-1, -2, 2, 6);
    expect(corners.map((row) => row[0])).toEqual(['upper', 'upper', 'upper', 'upper', 'upper', 'lower', 'lower']);
    expect(corners.every((row) => row.length === 3 && new Set(row).size === 1)).toBe(true);
    expect(FORGE.wallCorners).toBe(3);
  });

  it('covers the window a stage shows with whole tiles, out past the core on every side', () => {
    // The phone's window is the core: 11 tiles by 8, the last row a pixel deep.
    expect(roomTiles(0, 0, 176, 113)).toEqual({ col0: 0, row0: 0, cols: 11, rows: 8 });
    // The wide page's begins 30 art pixels left of the core and 29 above it.
    expect(roomTiles(-30, -29, 236, 170)).toEqual({ col0: -2, row0: -2, cols: 15, rows: 11 });
  });

  it("stands the heat's scale beside the furnace at the scene's own scale, in the stage's CSS pixels", () => {
    expect(gaugeBox(workView(PHONE.width, PHONE.height))).toEqual({ left: 308, top: 36, width: 24, height: 136 });
    // The same on a dense phone, since the page is laid out in CSS pixels.
    expect(gaugeBox(workView(PHONE.width * 3, PHONE.height * 3, 3))).toEqual({ left: 308, top: 36, width: 24, height: 136 });
    expect(gaugeBox(workView(WIDE.width, WIDE.height))).toEqual({ left: (30 + 154) * 6, top: (29 + 18) * 6, width: 72, height: 408 });
    // A browser that says the ratio is 2 and draws the box at 1: the canvas is 352 pixels in 352 CSS pixels, and the scale follows the canvas.
    expect(gaugeBox(workView(PHONE.width, PHONE.height, 2, PHONE.width))).toEqual({ left: 308, top: 36, width: 24, height: 136 });
    // A box with no size yet has no width to count from, and falls back to the ratio.
    expect(workView(0, 0, 2, 0).cssScale).toBe(0.5);
    // The scale is inside the core, right of the furnace, and ends at the line everything stands on or above it.
    const { x, y, width, height } = FORGE.gauge;
    expect(x + width).toBeLessThanOrEqual(CORE.width);
    expect(x).toBeGreaterThan(FORGE.furnaceX);
    expect(y + height).toBeLessThanOrEqual(CORE.height);
  });
});
