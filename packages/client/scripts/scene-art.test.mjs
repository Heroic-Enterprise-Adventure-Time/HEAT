// Run by `node --test`, from the client's `npm test`, before its specs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hashedName, partProvenance, scenePart } from "./scene-art.mjs";

/** A picture `width` by `height`, opaque on the rows from `top` to `bottom`, as the build reads one: its bytes, here its name's, and its pixels. */
function picture(name, width, height, top, bottom) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = top; y <= bottom; y++) for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = 255;
  return [name, { bytes: Buffer.from(name), picture: { width, height, data } }];
}

const json = (name, value) => [name, { bytes: Buffer.from(JSON.stringify(value)) }];
const HASHED = /^[a-z-]+\/[a-z0-9-]+\.[0-9a-f]{12}\.(png|json)$/;

const room = () => new Map([json("tileset.json", { tile_size: {} }), picture("tileset.png", 64, 64, 0, 63)]);
const furnace = () => new Map([picture("standing.png", 80, 80, 7, 66)]);
const bellows = (frames = 3) => new Map(Array.from({ length: frames }, (_, i) => picture(`press-${i}.png`, 48, 48, 10 + i, 40)));
const press = (frames = 3) => ({ kind: "scene fixture", animations: { press: { frames, handles: Array.from({ length: frames }, (_, i) => [2, 13 + i]) } } });
/** A piece of this many shapes, each thinner than the last and all lying on row 10. */
const piece = (frames) => new Map(Array.from({ length: frames }, (_, i) => picture(`shape-${i}.png`, 16, 16, 5 + i, 10)));
const shape = (frames, shown) => ({ kind: "scene fixture", animations: { shape: { frames, shown } }, measured: { feet: [8, 11] } });
const fire = (sheet = "whole.png") => new Map([json("manifest.json", { clips: [{ name: "whole", sheets: [{ file: sheet }] }] }), picture("whole.png", 8, 8, 0, 7)]);

test("hashedName carries a hash of the file before its extension, so a file made again is a new name", () => {
  const first = hashedName("tileset.json", Buffer.from("a"));
  assert.match(first, /^tileset\.[0-9a-f]{12}\.json$/);
  assert.equal(hashedName("tileset.json", Buffer.from("a")), first);
  assert.notEqual(hashedName("tileset.json", Buffer.from("b")), first);
});

test("a set's provenance is read from its files, and a set with none is refused by name", () => {
  assert.deepEqual(partProvenance("test-room", new Map([json("provenance.json", { kind: "scene ground tileset" })])), { kind: "scene ground tileset" });
  assert.throws(() => partProvenance("test-room", room()), /^Error: art\/minigames\/test-room lacks provenance\.json/);
});

test("a room is its tileset and its sheet, each published under the name the index gives it", () => {
  const files = room();
  const { entry, published } = scenePart({ set: "test-room", kind: "room", provenance: { kind: "scene ground tileset" }, files });
  assert.deepEqual(Object.keys(entry), ["kind", "tileset", "image"]);
  assert.equal(entry.kind, "room");
  assert.match(entry.tileset, HASHED);
  assert.match(entry.image, HASHED);
  assert.deepEqual([...published], [[entry.tileset, files.get("tileset.json").bytes], [entry.image, files.get("tileset.png").bytes]]);
});

test("a fixture is its standing picture and the feet its provenance measured", () => {
  const { entry, published } = scenePart({ set: "test-furnace", kind: "fixture", provenance: { kind: "scene fixture", measured: { feet: [40, 67] } }, files: furnace() });
  assert.deepEqual(entry, { kind: "fixture", image: entry.image, feet: [40, 67] });
  assert.deepEqual([...published.keys()], [entry.image]);
});

test("a fixture whose feet are not the row under its picture's lowest is refused", () => {
  const measured = (feet) => ({ kind: "scene fixture", measured: { feet } });
  assert.throws(() => scenePart({ set: "test-furnace", kind: "fixture", provenance: measured([40, 66]), files: furnace() }), /art\/minigames\/test-furnace: its provenance says its feet are at 40, 66, and its picture is 80 wide and stands on the row above 67/);
  assert.throws(() => scenePart({ set: "test-furnace", kind: "fixture", provenance: measured([80, 67]), files: furnace() }), /its feet are at 80, 67/);
  assert.throws(() => scenePart({ set: "test-furnace", kind: "fixture", provenance: { kind: "scene fixture" }, files: furnace() }), /its provenance measures no feet/);
});

test("the bellows are the frames of their press in order, a handle for each, and the row they stand on", () => {
  const { entry, published } = scenePart({ set: "test-bellows", kind: "bellows", provenance: press(), files: bellows() });
  assert.equal(entry.frames.length, 3);
  assert.match(entry.frames[0], /^test-bellows\/press-0\.[0-9a-f]{12}\.png$/);
  assert.match(entry.frames[2], /^test-bellows\/press-2\./);
  assert.deepEqual(entry.handles, [[2, 13], [2, 14], [2, 15]]);
  assert.equal(entry.base, 40);
  assert.deepEqual([...published.keys()], entry.frames);
});

test("the bellows with a frame missing, a handle missing or a frame that stands on another row are refused", () => {
  assert.throws(() => scenePart({ set: "test-bellows", kind: "bellows", provenance: press(4), files: bellows(3) }), /art\/minigames\/test-bellows lacks press-3\.png, which the page asks a bellows for/);
  const short = press();
  short.animations.press.handles.pop();
  assert.throws(() => scenePart({ set: "test-bellows", kind: "bellows", provenance: short, files: bellows() }), /2 handles for 3 frames of the press/);
  const moved = bellows();
  moved.set(...picture("press-1.png", 48, 48, 10, 41));
  assert.throws(() => scenePart({ set: "test-bellows", kind: "bellows", provenance: press(), files: moved }), /press-1\.png is not press-0\.png's canvas standing on its row/);
  assert.throws(() => scenePart({ set: "test-bellows", kind: "bellows", provenance: { kind: "scene fixture" }, files: bellows() }), /its provenance gives the press no frames/);
});

test("a piece is the shapes its provenance says the scene shows, in order, and where it lies; a shape drawn past them is not published", () => {
  const { entry, published } = scenePart({ set: "test-piece", kind: "piece", provenance: shape(5, 4), files: piece(5) });
  assert.equal(entry.kind, "piece");
  assert.equal(entry.frames.length, 4);
  assert.match(entry.frames[0], /^test-piece\/shape-0\.[0-9a-f]{12}\.png$/);
  assert.match(entry.frames[3], /^test-piece\/shape-3\./);
  assert.deepEqual(entry.feet, [8, 11]);
  assert.deepEqual([...published.keys()], entry.frames);
});

test("a piece whose provenance does not say how many shapes are shown, with a shape missing, lying on another row or measured off its row is refused", () => {
  const unsaid = shape(5, 4);
  delete unsaid.animations.shape.shown;
  assert.throws(() => scenePart({ set: "test-piece", kind: "piece", provenance: unsaid, files: piece(5) }), /art\/minigames\/test-piece: its provenance does not say how many of its shapes the scene shows/);
  assert.throws(() => scenePart({ set: "test-piece", kind: "piece", provenance: shape(5, 6), files: piece(5) }), /does not say how many of its shapes the scene shows/);
  assert.throws(() => scenePart({ set: "test-piece", kind: "piece", provenance: shape(5, 4), files: piece(3) }), /art\/minigames\/test-piece lacks shape-3\.png, which the page asks a piece for/);
  const lifted = piece(5);
  lifted.set(...picture("shape-2.png", 16, 16, 6, 9));
  assert.throws(() => scenePart({ set: "test-piece", kind: "piece", provenance: shape(5, 4), files: lifted }), /shape-2\.png is not shape-0\.png's canvas lying on its row/);
  // A shape the scene does not show may lie anywhere: it is not read.
  const blade = piece(5);
  blade.set(...picture("shape-4.png", 16, 16, 7, 8));
  assert.doesNotThrow(() => scenePart({ set: "test-piece", kind: "piece", provenance: shape(5, 4), files: blade }));
  assert.throws(() => scenePart({ set: "test-piece", kind: "piece", provenance: { ...shape(5, 4), measured: { feet: [8, 10] } }, files: piece(5) }), /its feet are at 8, 10/);
});

test("an effect is its manifest and the one sheet its whole clip names", () => {
  const { entry, published } = scenePart({ set: "test-fire", kind: "effect", provenance: { kind: "scene effect" }, files: fire() });
  assert.deepEqual(Object.keys(entry), ["kind", "manifest", "image"]);
  assert.equal(entry.kind, "effect");
  assert.deepEqual([...published.keys()], [entry.manifest, entry.image]);
  assert.throws(() => scenePart({ set: "test-fire", kind: "effect", provenance: { kind: "scene effect" }, files: fire("front.png") }), /its manifest's whole clip is not the one sheet whole\.png/);
});

test("a set whose provenance says another kind, or that lacks a file, is refused by its name", () => {
  assert.throws(
    () => scenePart({ set: "test-room", kind: "room", provenance: { kind: "scene effect" }, files: room() }),
    /art\/minigames\/test-room: its provenance says it is a scene effect, and the page asks it for a room, a scene ground tileset/,
  );
  const files = room();
  files.delete("tileset.png");
  assert.throws(() => scenePart({ set: "test-room", kind: "room", provenance: { kind: "scene ground tileset" }, files }), /art\/minigames\/test-room lacks tileset\.png, which the page asks a room for/);
});
