import { describe, expect, it } from "vitest";

import { ABILITIES, ABILITY_EFFECTS, effectOf, MONSTER_TYPES, NODE_EFFECTS, RESOURCE_TYPES, UNIT_TYPES, WEAPON_SPRITES } from "../src/index.js";
import { type ArtSet, artSets, listed } from "./art.js";

/** What each set under art/<kind>/ serves, by its provenance: the set for each wielder, ability or node. */
function setByProvenance(kind: "weapons" | "effects", field: "wielders" | "abilities" | "nodes"): Record<string, string> {
  const sets: Record<string, string> = {};
  for (const set of artSets(kind)) {
    for (const key of listedIfAny(set, field)) {
      expect(sets[key], `${key} is served by two sets`).toBeUndefined();
      sets[key] = set.set;
    }
  }
  return sets;
}

/** An effect draws for abilities, for nodes or for both, so either list may be missing. */
function listedIfAny(set: ArtSet, field: string): string[] {
  return set.provenance[field] === undefined ? [] : listed(set, field);
}

describe("action art", () => {
  it("gives each wielder the weapon whose provenance names it", () => {
    expect(WEAPON_SPRITES).toEqual(setByProvenance("weapons", "wielders"));
  });

  it("gives each ability the effect whose provenance names it", () => {
    expect(ABILITY_EFFECTS).toEqual(setByProvenance("effects", "abilities"));
  });

  it("gives each resource node the effect whose provenance names it", () => {
    expect(NODE_EFFECTS).toEqual(setByProvenance("effects", "nodes"));
  });

  it("names only unit types, monsters, abilities and nodes that exist", () => {
    for (const wielder of Object.keys(WEAPON_SPRITES)) expect([...UNIT_TYPES, ...MONSTER_TYPES]).toContain(wielder);
    for (const ability of Object.keys(ABILITY_EFFECTS)) expect(Object.keys(ABILITIES)).toContain(ability);
    expect(Object.keys(NODE_EFFECTS).sort()).toEqual([...RESOURCE_TYPES].sort());
  });

  describe("the look of an action, by what it lands on (decision 0072)", () => {
    it("draws the chop's on a tree, the mine's on a vein or an outcrop, and the slash on a unit, for the same strike", () => {
      expect(effectOf("strike", "tree")).toBe("chop-01");
      expect(effectOf("strike", "ore-vein")).toBe("mine-01");
      expect(effectOf("strike", "stone-outcrop")).toBe("mine-01");
      expect(effectOf("strike", "wolf")).toBe("slash-01");
      expect(effectOf("strike", "cart")).toBe("slash-01");
    });

    it("keeps a projectile's own impact on a node", () => {
      expect(effectOf("shoot", "tree")).toBe("arrow-01");
      expect(effectOf("shoot", "wolf")).toBe("arrow-01");
    });

    it("draws a stored timeline's chop and mine as they were drawn, and nothing on a unit", () => {
      expect(effectOf("chop", "tree")).toBe("chop-01");
      expect(effectOf("mine", "ore-vein")).toBe("mine-01");
      expect(effectOf("mine", "stone-outcrop")).toBe("mine-01");
      expect(effectOf("chop", "wolf")).toBeUndefined();
    });

    it("draws nothing for moving up", () => {
      expect(effectOf("move-up", "villager")).toBeUndefined();
    });
  });
});
