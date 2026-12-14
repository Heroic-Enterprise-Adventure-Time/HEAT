#!/usr/bin/env node
// Writes an effect from PixelLab's game pack of a vfx_workbench effect, its
// sheet and manifest, and its provenance: an action's effect (docs/process/assets.md,
// rules 32 to 35), or a scene's, which stands on a fixture of a mini game's
// scene and loops there or plays once (rule 45).
//
//   node scripts/effect-set.mjs --out art/effects/<set> --record <file> [--zip <file>]
//   node scripts/effect-set.mjs --out art/minigames/<set> --record <file> [--zip <file>]
//
// The game pack is downloaded from the export's link (the record's `imageId`
// and `file`) unless --zip names a copy already on disk. Of its pieces these
// are kept: `whole.png`, the whole effect without the sprite; the sheet of
// every clip the manifest gives a role, a projectile's `part-projectile.png`
// and its impact's `part-<impact>.png` (rule 35); and the `manifest.json`
// that says where each stands. Every file written is the pack's own bytes,
// checked by SHA-256, and a file in the set that this pack did not write is
// a failure. Prints a JSON report; if a check fails it exits 1 and writes no
// provenance.
//
// The record is the agent's note of what the pack does not hold:
//   { "name": "HEAT slash 01", "abilities": ["strike"], "effectId": "...", "imageId": "...",
//     "file": "heat-slash-01-game.zip", "createdAt": "...", "madeAround": "...",
//     "parts": [{ "name": "slash_trail", "size": 0.7, "colour": [...], ... }], "edits": ["..."] }
// "madeFor" says what a set is for while its "abilities" are still empty, before the engine has the ability.
// An action's effect that a blow draws on a resource node names the node types in "nodes", in place of
// "abilities" or beside them, since a node's look goes by the node and not by the blow (decision 0072).
// A scene's effect names its "scene" in place of "abilities", what it "shows" there, and how it "plays":
// "loop", for as long as the scene is in a state, or "once", on something that happens in it:
//   { "name": "HEAT forge fire right 01", "scene": "forge", "shows": "the fire at the right heat", "plays": "loop", "madeFor": "...", ... }
// An action's plays once. A pack that plays the other way is refused, and so is a scene's record with no
// "shows", with no "plays" or with "abilities", an action's that names no ability or node with no
// "madeFor" (rule 48), and a set written outside its kind's directory.
// "chosenBy" says who chose a set that was judged in a mock-up, when, and in which file (rule 19).

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { inflateRawSync } from "node:zlib";

const { values } = parseArgs({ options: { out: { type: "string" }, record: { type: "string" }, zip: { type: "string" } } });
if (!values.out || !values.record) {
  console.error("usage: effect-set.mjs --out <dir> --record <file> [--zip file]");
  process.exit(2);
}
const record = JSON.parse(readFileSync(values.record, "utf8"));
// The record says which kind the effect is, and each kind has its directory, whose tests read a set as that
// kind: one written to the other's would be held to neither's. Refused before anything is downloaded or written.
const [area, set] = values.out.split(/[\\/]/).filter(Boolean).slice(-2);
const scene = record.scene !== undefined;
const refused = [];
if (scene && area !== "minigames") refused.push(`a scene's effect is written under art/minigames, not ${area}`);
if (!scene && area !== "effects") refused.push(`an action's effect is written under art/effects, not ${area}`);
if (scene && [record.scene, record.shows].some((said) => typeof said !== "string" || !said)) refused.push("a scene's effect names its scene and says what it shows");
if (scene && !["loop", "once"].includes(record.plays)) refused.push(`a scene's effect says how it plays: "loop" or "once"`);
if (!scene && record.plays !== undefined) refused.push("an action's effect plays once; its record does not say how it plays");
if (scene && (record.abilities !== undefined || record.nodes !== undefined)) refused.push("the record names a scene and abilities or nodes; an effect is a scene's or an action's");
// An action's effect names what it draws for, its abilities, its nodes or both, each a list; a set made
// before the engine has what it draws leaves its lists empty and says in madeFor what it is for (rules 5 and 48).
const drawsFor = [record.abilities, record.nodes].filter((list) => list !== undefined);
if (!scene && (drawsFor.length === 0 || drawsFor.some((list) => !Array.isArray(list)))) refused.push(`an action's effect names the "abilities" or the "nodes" it draws for, each a list`);
else if (!scene && drawsFor.every((list) => list.length === 0) && !record.madeFor) refused.push("an action's effect names an ability or a node it draws for, or says in madeFor what it is for");
if (refused.length) {
  console.log(JSON.stringify({ set, failures: refused }, null, 2));
  process.exit(1);
}

// The same reader as scripts/hero-sprite-set.mjs: PixelLab's zips are stored or deflated, nothing else.
function unzip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad central directory");
    const method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + compressed);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
    if (!data || data.length !== size) throw new Error(`cannot read ${name}`);
    entries.set(name, data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
const sha = (b) => createHash("sha256").update(b).digest("hex");

const zip = unzip(
  values.zip
    ? readFileSync(values.zip)
    : Buffer.from(await (await fetch(`https://api.pixellab.ai/mcp/pixel-tools/${record.imageId}/${record.file}`)).arrayBuffer()),
);
const failures = [];
const written = new Set();
mkdirSync(values.out, { recursive: true });
// Writes one of the pack's files into the set and says whether it is there, byte for byte. A name is the pack's
// own, read from a download, so one that would leave the set's directory is refused.
function keep(file) {
  if (typeof file !== "string" || file !== basename(file) || file.startsWith(".")) {
    failures.push(`the pack names a file outside the set: ${JSON.stringify(file)}`);
    return false;
  }
  const bytes = zip.get(file);
  if (!bytes) {
    failures.push(`the pack has no ${file}`);
    return false;
  }
  writeFileSync(join(values.out, file), bytes);
  written.add(file);
  if (sha(readFileSync(join(values.out, file))) === sha(bytes)) return true;
  failures.push(`${file} differs from the pack's`);
  return false;
}
keep("whole.png");
keep("manifest.json");
const manifest = JSON.parse(zip.get("manifest.json")?.toString("utf8") ?? "{}");
// A projectile's pieces (rule 35): the clips the manifest gives a role, the projectile in place and its impact,
// each a sheet of its own for the game to move and to play on resolve.
const roleFiles = {};
for (const clip of manifest.clips?.filter((c) => c.role) ?? []) {
  if (!Array.isArray(clip.sheets) || !clip.sheets.length) {
    failures.push(`the ${clip.role} clip ${clip.name} has no sheets`);
    continue;
  }
  for (const { file } of clip.sheets) if (keep(file)) roleFiles[file] = `the game pack's ${clip.role} clip, ${clip.frames} frames`;
}
// A sheet an earlier export left behind, a part since renamed or dropped, is not this effect's.
for (const file of readdirSync(values.out)) {
  if (!written.has(file) && file !== "provenance.json") failures.push(`${file} is in the set and was not written from this pack`);
}
const whole = manifest.clips?.find((c) => c.name === "whole");
if (!whole) failures.push("the manifest has no whole clip");
// A scene's effect plays as its record says, in a loop or once; an action's is one blow.
const feet = scene ? "the feet of what it stands on" : "the target's feet";
if (scene && Boolean(manifest.loop) !== (record.plays === "loop"))
  failures.push(`the record says the effect plays ${record.plays === "loop" ? "in a loop" : "once"}, and the pack ${manifest.loop ? "loops" : "plays once"}`);
if (!scene && manifest.loop) failures.push("the effect loops; an action's effect plays once");
if (manifest.anchor?.kind !== "feet") failures.push(`the anchor is the ${manifest.anchor?.kind}, not ${feet}`);

// The plan and terms, as in scripts/hero-sprite-set.mjs (decision 0025).
const SERVICE = {
  name: "PixelLab",
  plan: "Tier 1: Pixel Apprentice",
  terms: "https://www.pixellab.ai/termsofservice",
  termsLastUpdated: "2025-11-23",
  rights: "Owned by the creator; commercial use for any purpose except training other models (terms 1.2, 3.3). No indemnity.",
};
// The provenance says every file is the pack's own, so it is written only when every check passed.
if (failures.length) {
  console.log(JSON.stringify({ set, frames: whole?.frames, fps: manifest.fps, failures }, null, 2));
  process.exit(1);
}
const provenance = {
  set,
  kind: scene ? "scene effect" : "action effect",
  ...(scene ? { scene: record.scene, shows: record.shows, plays: record.plays } : { abilities: record.abilities, nodes: record.nodes }),
  ...(record.madeFor ? { madeFor: record.madeFor } : {}),
  service: SERVICE,
  pixellab: { effectId: record.effectId, name: record.name, imageId: record.imageId },
  effect: {
    tool: "vfx_workbench",
    via: "MCP",
    createdAt: record.createdAt,
    madeAround: record.madeAround,
    parts: record.parts,
    ...(record.edits ? { edits: record.edits } : {}),
    export: ["export", "--name", record.name, "--game-pack"],
    generations: 0,
  },
  files: {
    "whole.png": "the game pack's whole clip: the effect without the sprite, a sheet of frames",
    "manifest.json": `the game pack's manifest: the frame size, the sheet's layout, the fps and the offset from ${feet}`,
    ...roleFiles,
  },
  frames: whole?.frames,
  fps: manifest.fps,
  ...(record.chosenBy ? { chosenBy: record.chosenBy } : {}),
  verified: `${["whole.png", ...Object.keys(roleFiles)].join(", ")} and manifest.json are byte-identical to the same files in PixelLab's game pack of the effect, downloaded ${new Date().toISOString().slice(0, 10)}.`,
};
const json = JSON.stringify(provenance, null, 2).replace(/\[\s+([^[\]{}]*?)\s+\]/g, (_, items) => `[${items.split(/,\s+/).join(", ")}]`);
writeFileSync(join(values.out, "provenance.json"), json + "\n");

console.log(JSON.stringify({ set, frames: whole?.frames, fps: manifest.fps, failures }, null, 2));
