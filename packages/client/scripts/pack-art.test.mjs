// Run by `node --test`, from the client's `npm test`, before its specs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { range } from "es-toolkit";

import { SET_CLIPS } from "../src/app/sprite-sets.ts";
import { clipsOf, glyphFrames, opaqueRows, packSet, pictureName, portraitBox } from "./pack-art.mjs";

/** A picture of one colour per frame, opaque on the rows from `top` to `bottom` and transparent elsewhere. */
function picture(name, width, height, top, bottom, shade = 200) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = top; y <= bottom; y++) {
    for (let x = 0; x < width; x++) data.set([shade, shade, shade, 255], (y * width + x) * 4);
  }
  return { name, width, height, data };
}

const pixel = (image, x, y) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];

/** A figure's frames, every clip the scenes ask for: the four stills, a walk east of three, and one frame of each other animation, each frame its own shade. */
const figure = () => [
  ...["south", "east", "north", "west"].map((d, i) => picture(`still-${d}`, 8, 8, 1, 5, 10 + i)),
  picture("walk-east-0", 12, 12, 2, 9, 20),
  picture("walk-east-1", 12, 12, 2, 10, 30),
  picture("walk-east-2", 12, 12, 3, 11, 40),
  ...["walk-south", "walk-north", "stance-east", "act-east", "hit-east", "down-east"].map((clip, i) => picture(`${clip}-0`, 12, 12, 2, 8, 50 + i)),
];
const figureProvenance = { animations: { walk: { directions: ["east"], framesPerDirection: 3 }, act: { directions: [], holdFrame: 2 } } };

test("opaqueRows finds the highest and lowest rows that hold a pixel", () => {
  assert.deepEqual(opaqueRows(picture("a", 4, 8, 2, 5)), { top: 2, bottom: 5 });
});

test("opaqueRows answers the top row for an empty picture", () => {
  assert.deepEqual(opaqueRows({ name: "empty", width: 4, height: 8, data: Buffer.alloc(4 * 8 * 4) }), { top: 0, bottom: 0 });
});

test("clipsOf reads an animation from its numbered frames, in order, and a still as a clip of one", () => {
  const clips = clipsOf("heroes/test", figure().reverse());
  assert.equal(clips.size, 11);
  assert.deepEqual(clips.get("walk-east").map((f) => f.name), ["walk-east-0", "walk-east-1", "walk-east-2"]);
  assert.deepEqual(clips.get("still-south").map((f) => f.name), ["still-south"]);
});

test("clipsOf refuses an animation with a frame missing, naming the set", () => {
  const frames = figure().filter((f) => f.name !== "walk-east-1");
  assert.throws(() => clipsOf("heroes/test", frames), /^Error: heroes\/test: walk-east has no frame 1$/);
});

test("packSet writes every frame's pixels where the atlas says, with a pixel between any two", () => {
  const frames = figure();
  const { image, json } = packSet({ set: "heroes/test", kind: "figure", frames, provenance: figureProvenance });
  assert.match(image.name, /^sheet\.[0-9a-f]{12}\.png$/);
  assert.deepEqual(json.meta, { image: image.name, format: "RGBA8888", size: { w: image.width, h: image.height }, scale: "1" });
  assert.equal(image.data.length, image.width * image.height * 4);
  for (const frame of frames) {
    const at = json.frames[frame.name].frame;
    assert.deepEqual([at.w, at.h], [frame.width, frame.height]);
    assert.deepEqual(json.frames[frame.name].sourceSize, { w: frame.width, h: frame.height });
    for (const [x, y] of [[0, 0], [frame.width - 1, frame.height - 1], [3, 4]]) {
      assert.deepEqual(pixel(image, at.x + x, at.y + y), pixel(frame, x, y), `${frame.name} at ${x},${y}`);
    }
  }
  const boxes = Object.values(json.frames).map((f) => f.frame);
  for (const a of boxes) {
    for (const b of boxes) {
      if (a === b) continue;
      const apart = a.x + a.w + 1 <= b.x || b.x + b.w + 1 <= a.x || a.y + a.h + 1 <= b.y || b.y + b.h + 1 <= a.y;
      assert.ok(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)} touch`);
    }
  }
});

test("packSet names each clip's frames in order, and the row each clip's first frame stands on", () => {
  const { json } = packSet({ set: "heroes/test", kind: "figure", frames: figure(), provenance: figureProvenance });
  assert.deepEqual(json.animations["still-south"], ["still-south"]);
  assert.deepEqual(json.animations["walk-east"], ["walk-east-0", "walk-east-1", "walk-east-2"]);
  assert.deepEqual(Object.keys(json.set), ["kind", "feet", "actHold"]);
  assert.deepEqual([json.set.kind, json.set.actHold], ["figure", 2]);
  assert.deepEqual([json.set.feet["still-south"], json.set.feet["walk-east"], json.set.feet["act-east"]], [5, 9, 8]);
});

test("packSet makes the same sheet whatever order the frames come in", () => {
  const one = packSet({ set: "heroes/test", kind: "figure", frames: figure(), provenance: figureProvenance });
  const other = packSet({ set: "heroes/test", kind: "figure", frames: figure().reverse(), provenance: figureProvenance });
  assert.equal(JSON.stringify(other.json), JSON.stringify(one.json));
  assert.ok(other.image.data.equals(one.image.data));
});

test("packSet names the image for its pixels, so a changed frame is a new name and the atlas names it", () => {
  const one = packSet({ set: "heroes/test", kind: "figure", frames: figure(), provenance: figureProvenance });
  const frames = figure();
  frames[0].data[3] = 254;
  const other = packSet({ set: "heroes/test", kind: "figure", frames, provenance: figureProvenance });
  assert.notEqual(other.image.name, one.image.name);
  assert.equal(other.json.meta.image, other.image.name);
});

test("packSet holds a figure's act on its first frame where the provenance names none", () => {
  const { json } = packSet({ set: "heroes/test", kind: "figure", frames: figure(), provenance: { animations: {} } });
  assert.equal(json.set.actHold, 0);
});

test("packSet refuses a set with fewer frames than its provenance says, naming the set and the clip", () => {
  const provenance = { animations: { walk: { directions: ["east", "north"], framesPerDirection: 3 } } };
  assert.throws(
    () => packSet({ set: "heroes/test", kind: "figure", frames: figure(), provenance }),
    /^Error: heroes\/test: walk-north has 1 frames, and its provenance says 3$/,
  );
});

test("packSet takes a monster's east-facing clips alone, holds its act and counts its frames by direction", () => {
  const frames = figure().filter((f) => !/^still-|^walk-(south|north)-/.test(f.name));
  const { json } = packSet({ set: "monsters/test", kind: "monster", frames, provenance: figureProvenance });
  assert.deepEqual([json.set.kind, json.set.actHold], ["monster", 2]);
  assert.deepEqual(Object.keys(json.animations).sort(), [...SET_CLIPS.monster].sort());
  const short = { animations: { walk: { directions: ["east"], framesPerDirection: 4 } } };
  assert.throws(() => packSet({ set: "monsters/test", kind: "monster", frames, provenance: short }), /^Error: monsters\/test: walk-east has 3 frames, and its provenance says 4$/);
});

test("packSet refuses a set without a clip the scenes ask for, naming the set and the clip", () => {
  const frames = figure().filter((f) => f.name !== "act-east-0" && f.name !== "still-west");
  assert.throws(
    () => packSet({ set: "heroes/test", kind: "figure", frames, provenance: figureProvenance }),
    /^Error: heroes\/test: no still-west, act-east$/,
  );
});

test("packSet refuses a set with no frames", () => {
  assert.throws(() => packSet({ set: "props/none", kind: "prop", frames: [], provenance: {} }), /^Error: props\/none: no frames$/);
});

test("packSet gives a prop the top row of its last down frame where its down fades, and none where it does not", () => {
  const frames = [picture("standing", 8, 12, 1, 10), picture("hit-0", 8, 12, 1, 10), picture("down-0", 8, 12, 1, 10), picture("down-1", 8, 12, 7, 10)];
  const fading = { animations: { hit: { frames: 1 }, down: { frames: 2, fadeAboveEnd: true } } };
  assert.deepEqual(packSet({ set: "props/test", kind: "prop", frames, provenance: fading }).json.set, {
    kind: "prop",
    feet: { down: 10, hit: 10, standing: 10 },
    fadeAbove: 7,
  });
  const plain = { animations: { hit: { frames: 1 }, down: { frames: 2 } } };
  assert.equal(packSet({ set: "props/test", kind: "prop", frames, provenance: plain }).json.set.fadeAbove, null);
});

test("packSet carries a weapon's swing as its provenance plays it", () => {
  const frames = [picture("icon", 8, 8, 1, 6), picture("swing-0", 8, 8, 1, 6), picture("swing-1", 8, 8, 1, 6)];
  const swing = { frames: 2, holdFrame: 1, grips: [[3, 4], [4, 4]] };
  assert.deepEqual(packSet({ set: "weapons/test", kind: "weapon", frames, provenance: { animations: { swing } } }).json.set.swing, {
    holdFrame: 1,
    grips: [[3, 4], [4, 4]],
    frameMs: [],
    nocks: null,
  });
  const bow = { ...swing, frameMs: [90], nocks: [[1, 4], [0, 4]] };
  assert.deepEqual(packSet({ set: "weapons/test", kind: "weapon", frames, provenance: { animations: { swing: bow } } }).json.set.swing, {
    holdFrame: 1,
    grips: [[3, 4], [4, 4]],
    frameMs: [90],
    nocks: [[1, 4], [0, 4]],
  });
});

test("packSet refuses a weapon whose grips are not one a frame, or whose provenance gives none", () => {
  const frames = [picture("swing-0", 8, 8, 1, 6), picture("swing-1", 8, 8, 1, 6)];
  assert.throws(
    () => packSet({ set: "weapons/test", kind: "weapon", frames, provenance: { animations: { swing: { frames: 2, holdFrame: 1, grips: [[3, 4]] } } } }),
    /^Error: weapons\/test: 1 grips for 2 frames of the swing$/,
  );
  assert.throws(
    () => packSet({ set: "weapons/test", kind: "weapon", frames, provenance: { animations: {} } }),
    /^Error: weapons\/test: its provenance gives the swing no holdFrame and grips$/,
  );
});

test("pictureName carries a hash of the file, so a picture made again is a new name", () => {
  const first = pictureName("level-1", Buffer.from([1, 2, 3]));
  assert.match(first, /^level-1\.[0-9a-f]{12}\.png$/);
  assert.equal(pictureName("level-1", Buffer.from([1, 2, 3])), first);
  assert.notEqual(pictureName("level-1", Buffer.from([1, 2, 4])), first);
});

/** A font's atlas of 4 px cells, two a row, for the characters "ab01": black where a cell's rows say `#`, as the service draws one. */
const fontLayout = { glyphPx: 4, columns: 2, characters: "ab01" };
function atlas(cells) {
  const image = { name: "atlas", width: 8, height: 8, data: Buffer.alloc(8 * 8 * 4) };
  cells.forEach((rows, cell) => {
    rows.forEach((row, y) => {
      [...row].forEach((mark, x) => {
        if (mark === "#") image.data.set([0, 0, 0, 255], (((cell >> 1) * 4 + y) * 8 + (cell % 2) * 4 + x) * 4);
      });
    });
  });
  return image;
}
const INK = [230, 214, 184, 255];
const OUTLINE = [20, 13, 8, 255];
const fontAtlas = () => atlas([["####"], ["#"], [".##.", ".#.#", ".##."], ["..#.", "..#.", "..#."]]);
/** A glyph frame as text: `#` its ink, `o` its outline, `.` nothing. */
const drawn = (frame) =>
  range(frame.height).map((y) =>
    range(frame.width).map((x) => {
      const at = pixel(frame, x, y);
      return at[3] === 0 ? "." : at[0] === INK[0] ? "#" : "o";
    }).join(""),
  );

test("glyphFrames cuts each glyph asked for to the columns it fills, in the ink, with a pixel of outline around it", () => {
  const [zero, one] = glyphFrames({ set: "fonts/test", atlas: fontAtlas(), layout: fontLayout, glyphs: ["0", "1"], ink: INK, outline: OUTLINE });
  assert.equal(zero.name, "0");
  assert.deepEqual(drawn(zero), ["oooo.", "o##oo", "o#o#o", "o##oo", "oooo.", "....."]);
  assert.equal(one.name, "1");
  assert.deepEqual(drawn(one), ["ooo", "o#o", "o#o", "o#o", "ooo", "..."]);
  assert.deepEqual(pixel(zero, 1, 1), INK);
  assert.deepEqual(pixel(zero, 0, 0), OUTLINE);
});

test("glyphFrames makes every glyph as tall as a cell and its outline, so a row of them shares its rows", () => {
  const frames = glyphFrames({ set: "fonts/test", atlas: fontAtlas(), layout: fontLayout, glyphs: ["a", "b", "0", "1"], ink: INK, outline: OUTLINE });
  assert.deepEqual(frames.map((frame) => frame.height), [6, 6, 6, 6]);
  assert.deepEqual(frames.map((frame) => frame.width), [6, 3, 5, 3]);
});

test("glyphFrames never reaches into the cell beside a glyph", () => {
  // The cell left of "b" is full to its edge, and none of it is in b's frame or its outline.
  const [b] = glyphFrames({ set: "fonts/test", atlas: fontAtlas(), layout: fontLayout, glyphs: ["b"], ink: INK, outline: OUTLINE });
  assert.deepEqual(drawn(b), ["ooo", "o#o", "ooo", "...", "...", "..."]);
});

test("glyphFrames refuses a glyph the atlas does not hold, or holds empty, naming the set", () => {
  const given = { set: "fonts/test", atlas: fontAtlas(), layout: fontLayout, ink: INK, outline: OUTLINE };
  assert.throws(() => glyphFrames({ ...given, glyphs: ["7"] }), /^Error: fonts\/test: its atlas has no 7$/);
  assert.throws(() => glyphFrames({ ...given, atlas: atlas([["#"], ["#"], [], ["#"]]), glyphs: ["0"] }), /^Error: fonts\/test: its 0 is empty$/);
});

test("glyphFrames refuses an atlas that is not the size its provenance says, or a provenance that says none", () => {
  const given = { set: "fonts/test", atlas: fontAtlas(), glyphs: ["0"], ink: INK, outline: OUTLINE };
  assert.throws(() => glyphFrames({ ...given, layout: { ...fontLayout, columns: 4 } }), /^Error: fonts\/test: its atlas is 8 by 8, and its provenance says 16 by 4$/);
  assert.throws(() => glyphFrames({ ...given, layout: undefined }), /^Error: fonts\/test: its provenance gives the atlas no glyphPx, columns and characters$/);
});

test("packSet packs a font's glyphs, each a clip of one frame named for its character", () => {
  const layout = { glyphPx: 4, columns: 4, characters: SET_CLIPS.font.join("") };
  const image = { name: "atlas", width: 16, height: 12, data: Buffer.alloc(16 * 12 * 4) };
  // One pixel in every cell is enough of a glyph.
  SET_CLIPS.font.forEach((_, cell) => image.data.set([0, 0, 0, 255], (((cell >> 2) * 4 + 1) * 16 + (cell % 4) * 4 + 1) * 4));
  const frames = glyphFrames({ set: "fonts/test", atlas: image, layout, glyphs: SET_CLIPS.font, ink: INK, outline: OUTLINE });
  const { json } = packSet({ set: "fonts/test", kind: "font", frames, provenance: { atlas: layout } });
  assert.deepEqual(Object.keys(json.animations), [...SET_CLIPS.font]);
  assert.deepEqual(json.animations["7"], ["7"]);
  assert.deepEqual(json.frames["7"].sourceSize, { w: 3, h: 6 });
  assert.deepEqual(json.set, { kind: "font", feet: Object.fromEntries(SET_CLIPS.font.map((glyph) => [glyph, 3])) });
});

test("packSet asks a set for the clips the page's own list names for its kind", () => {
  // Every clip of the list but the last: the one left out is the one refused.
  const clips = SET_CLIPS.prop;
  const frames = clips.slice(0, -1).map((clip) => picture(clip, 8, 8, 1, 6));
  assert.throws(() => packSet({ set: "props/test", kind: "prop", frames, provenance: {} }), new RegExp(`^Error: props/test: no ${clips.at(-1)}$`));
});

test("a portrait is a square from the figure's top row, centred on the columns those rows fill", () => {
  // A figure 6 columns wide, columns 10 to 15, from row 4 down.
  const figure = { width: 32, height: 32, data: Buffer.alloc(32 * 32 * 4) };
  for (let y = 4; y < 30; y++) for (let x = 10; x < 16; x++) figure.data[(y * 32 + x) * 4 + 3] = 255;
  assert.deepEqual(portraitBox(figure, 8, "a"), { left: 9, top: 4, width: 8, height: 8 });
});

test("a portrait stays inside its picture", () => {
  const figure = { width: 16, height: 16, data: Buffer.alloc(16 * 16 * 4) };
  for (let y = 12; y < 16; y++) for (let x = 0; x < 2; x++) figure.data[(y * 16 + x) * 4 + 3] = 255;
  assert.deepEqual(portraitBox(figure, 8, "a"), { left: 0, top: 8, width: 8, height: 8 });
});

test("a picture with nothing drawn, or too small, gives no portrait, by its name", () => {
  assert.throws(() => portraitBox({ width: 16, height: 16, data: Buffer.alloc(16 * 16 * 4) }, 8, "art/heroes/x/still-south.png"), /art\/heroes\/x\/still-south.png: nothing is drawn/);
  assert.throws(() => portraitBox({ width: 6, height: 16, data: Buffer.alloc(6 * 16 * 4) }, 8, "art/heroes/x/still-south.png"), /6 by 16 pixels hold no portrait 8 pixels square/);
});
