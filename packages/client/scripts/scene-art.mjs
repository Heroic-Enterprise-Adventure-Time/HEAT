// A working scene's parts (decision 0070 as amended, Issue-499;
// docs/process/assets.md, rules 43 to 46): the sets under art/minigames a
// scene draws, a room's tileset, a fixture's standing picture, the bellows'
// press and a fire's sheet. Each file a scene reads is published under a
// name that carries a hash of the file, the JSON beside a picture as well as
// the picture, and one index beside the sets, pictures.json, names them for
// each set with what the build read about the set: where a fixture stands,
// where the bellows' handle is on each frame. Everything under /art is
// published to be kept for a year but an index (scripts/publish-client.sh),
// so a part made again is a new name and the index, read again within a
// minute, always names files that belong together.
//
// Which sets are published, the kind of each and the files of a kind are the
// page's own list, src/app/work-sets.ts, which Node reads with its types
// stripped: a set named there that lacks a file, or whose provenance says
// another kind, fails the build here, not the scene
// (docs/standards/typescript.md, rule 23).
//
// Everything here is a function of the files it is handed, so that it is
// tested without one; copy-art.mjs reads the files and writes the result.
import { createHash } from "node:crypto";

import { range } from "es-toolkit";

import { PART_KINDS } from "../src/app/work-sets.ts";
import { opaqueRows } from "./pack-art.mjs";

/** A file's published name: `tileset.json` is `tileset.<hash>.json`, the hash of the file. */
export function hashedName(file, bytes) {
  const dot = file.lastIndexOf(".");
  return `${file.slice(0, dot)}.${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}${file.slice(dot)}`;
}

/** A set's provenance, read from its files; a set with none is refused by name, as a missing file of any other kind is. */
export function partProvenance(set, files) {
  const file = files.get("provenance.json");
  if (!file) throw new Error(`art/minigames/${set} lacks provenance.json, which says what kind of part the set is (src/app/work-sets.ts)`);
  return JSON.parse(file.bytes.toString("utf8"));
}

/** The files of the bellows' press, as many as its provenance says. */
function pressFiles(set, provenance) {
  const frames = provenance.animations?.press?.frames;
  if (!Number.isInteger(frames) || frames < 2) throw new Error(`${set}: its provenance gives the press no frames`);
  return range(frames).map((i) => `press-${i}.png`);
}

/** What the build read about a set of each kind, beside its files' names. */
const FACTS = {
  room: ({ name }) => ({ tileset: name("tileset.json"), image: name("tileset.png") }),
  fixture: ({ set, provenance, name, picture }) => {
    // Where the fixture stands, in its own canvas: a column, and the row under its lowest (rule 45).
    const feet = provenance.measured?.feet;
    const standing = picture("standing.png");
    if (!Array.isArray(feet) || feet.length !== 2 || !feet.every(Number.isInteger)) throw new Error(`${set}: its provenance measures no feet`);
    const under = opaqueRows(standing).bottom + 1;
    if (feet[1] !== under || feet[0] < 0 || feet[0] >= standing.width) {
      throw new Error(`${set}: its provenance says its feet are at ${feet.join(", ")}, and its picture is ${standing.width} wide and stands on the row above ${under}`);
    }
    return { image: name("standing.png"), feet };
  },
  bellows: ({ set, provenance, name, picture }) => {
    const files = pressFiles(set, provenance);
    const handles = provenance.animations.press.handles;
    if (!Array.isArray(handles) || handles.length !== files.length) throw new Error(`${set}: ${handles?.length ?? "no"} handles for ${files.length} frames of the press`);
    // Every frame stands on one row and is one canvas, so the bellows do not move as they are pressed (rule 46).
    const [first, ...rest] = files.map(picture);
    const base = opaqueRows(first).bottom;
    for (const [i, frame] of rest.entries()) {
      if (frame.width !== first.width || frame.height !== first.height || opaqueRows(frame).bottom !== base) {
        throw new Error(`${set}: press-${i + 1}.png is not press-0.png's canvas standing on its row`);
      }
    }
    return { frames: files.map(name), handles, base };
  },
  fire: ({ set, files, name }) => {
    // The page draws the manifest's whole clip from the one sheet published, so the manifest has to name it.
    const manifest = JSON.parse(files.get("manifest.json").bytes.toString("utf8"));
    const whole = manifest.clips?.find((clip) => clip.name === "whole");
    if (whole?.sheets?.length !== 1 || whole.sheets[0].file !== "whole.png") throw new Error(`${set}: its manifest's whole clip is not the one sheet whole.png`);
    return { manifest: name("manifest.json"), image: name("whole.png") };
  },
};

/**
 * One set's part: `entry`, what the index says of it, and `published`, each
 * file to write beside the index, by the name the entry gives it under the
 * set's directory. `files` are the set's files by name, each its `bytes`
 * and, for a picture, its `picture` as RGBA; `set` is the directory's name.
 */
export function scenePart({ set, kind, provenance, files }) {
  const where = `art/minigames/${set}`;
  const said = PART_KINDS[kind].provenance;
  if (provenance.kind !== said) throw new Error(`${where}: its provenance says it is a ${provenance.kind}, and the page asks it for a ${kind}, a ${said} (src/app/work-sets.ts)`);
  const wanted = kind === "bellows" ? pressFiles(where, provenance) : PART_KINDS[kind].files;
  const missing = wanted.filter((file) => !files.has(file));
  if (missing.length > 0) throw new Error(`${where} lacks ${missing.join(" and ")}, which the page asks a ${kind} for (src/app/work-sets.ts)`);
  const published = new Map();
  const name = (file) => {
    const as = `${set}/${hashedName(file, files.get(file).bytes)}`;
    published.set(as, files.get(file).bytes);
    return as;
  };
  const facts = FACTS[kind]({ set: where, provenance, files, name, picture: (file) => files.get(file).picture });
  return { entry: { kind, ...facts }, published };
}
