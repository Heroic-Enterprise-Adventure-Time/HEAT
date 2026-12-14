/**
 * Items on an adventure (decision 0070, Issue-493): the snapshot names what
 * the party took, the content says what each adds, and every fight and
 * gather of the run is fought with it. The cap on how many is the hub's to
 * hold; the engine plays what the snapshot names.
 */

import { describe, expect, it } from "vitest";

import {
  ABILITIES,
  ADVENTURE_CONTENT,
  type AdventureTimeline,
  FACILITY_KINDS,
  ITEM_CAP_ADDS,
  ITEM_EFFECTS,
  itemCap,
  itemEffect,
  JOBS,
  MATERIALS,
  must,
  partyAddsOf,
  replay,
  type Reward,
  UNIT_PROFILES,
} from "../../src/index.js";
import { meets, ofKind, party, seeds, snapshot, STICKS, WOLVES } from "./helpers.js";

const COPPER: Reward = { material: "copper-swords", amount: 1 };
const FINE: Reward = { material: "fine-copper-swords", amount: 1 };
const SEED = must(seeds[0], "a seed");

/** The amounts of every blow a hero of the party struck in a run. */
function strikes(timeline: AdventureTimeline, heroId: string): number[] {
  return ofKind(timeline.events, "action-resolved")
    .flatMap((e) => (e.unitId === heroId && e.abilityId === "strike" ? e.effects : []))
    .flatMap((f) => (f.kind === "damage" ? [f.amount] : []));
}

const villager = party("villager");
const villagerDamage = must(UNIT_PROFILES.villager, "the villager").stats.damage;
/** What one of an item adds, as the content says it. */
const addsOf = (item: Reward) => must(itemEffect(item.material), item.material).adds;

describe("The items of the content", () => {
  it("are resources, each adding a whole number from 1 to a tag some ability carries", () => {
    const tags = new Set(Object.values(ABILITIES).flatMap((a) => a.tags));
    const items = Object.entries(ITEM_EFFECTS);
    expect(items.length).toBeGreaterThan(0);
    for (const [material, effect] of items) {
      expect(MATERIALS, material).toContain(material);
      expect(Number.isInteger(effect.adds) && effect.adds >= 1, material).toBe(true);
      expect(tags, material).toContain(effect.tag);
      expect(itemEffect(material)).toBe(effect);
    }
    expect(ADVENTURE_CONTENT.items).toBe(ITEM_EFFECTS);
  });

  it("do not include a resource that is no item, or an id the content does not know", () => {
    expect(itemEffect("pine-logs")).toBeUndefined();
    expect(itemEffect("toString")).toBeUndefined();
  });

  it("give every job a cap that is a whole number from 0, which a camp with no facility that adds reads as it is", () => {
    for (const job of Object.values(JOBS)) {
      expect(Number.isInteger(job.items) && job.items >= 0, job.id).toBe(true);
      expect(itemCap(job, {}), job.id).toBe(job.items);
    }
  });

  it("add to a job's cap only at a level of a facility, by a whole number from 1", () => {
    for (const add of ITEM_CAP_ADDS) {
      expect(FACILITY_KINDS).toContain(add.kind);
      expect(Number.isInteger(add.level) && add.level >= 1 && Number.isInteger(add.adds) && add.adds >= 1, add.kind).toBe(true);
    }
  });
});

describe("What the items a snapshot names add", () => {
  it("is each item's effect once for each of it taken, effects of one tag together", () => {
    expect(partyAddsOf([], ITEM_EFFECTS)).toEqual({});
    expect(partyAddsOf([COPPER], ITEM_EFFECTS)).toEqual({ "melee-attack": addsOf(COPPER) });
    expect(partyAddsOf([FINE], ITEM_EFFECTS)).toEqual({ "melee-attack": addsOf(FINE) });
    expect(partyAddsOf([{ ...COPPER, amount: 2 }], ITEM_EFFECTS)).toEqual({ "melee-attack": 2 * addsOf(COPPER) });
    expect(partyAddsOf([COPPER, FINE], ITEM_EFFECTS)).toEqual({ "melee-attack": addsOf(COPPER) + addsOf(FINE) });
  });

  it("refuses a snapshot that names a resource that is no item, or an amount that is no whole number from 1", () => {
    expect(() => replay({ ...snapshot(STICKS, villager), items: [{ material: "pine-logs", amount: 1 }] }, SEED, [])).toThrow("Unknown item pine-logs");
    for (const amount of [0, -1, 1.5]) {
      expect(() => replay({ ...snapshot(STICKS, villager), items: [{ ...COPPER, amount }] }, SEED, []), String(amount)).toThrow("whole number of times");
    }
  });
});

describe("A run with an item", () => {
  it("has the sword in every strike of every stage, each sword adding what the content gives it", () => {
    const heroes = party("fighter", "villager", "villager");
    for (const item of [COPPER, FINE]) {
      const { timeline } = replay({ ...snapshot(WOLVES, heroes), items: [item] }, SEED, []);
      for (const hero of heroes) {
        const amounts = strikes(timeline, hero.heroId);
        expect(amounts.length, hero.heroId).toBeGreaterThan(0);
        expect(new Set(amounts), hero.heroId).toEqual(new Set([hero.stats.damage + addsOf(item)]));
      }
    }
  });

  it("fells the first job's tree in fewer blows", () => {
    const blows = (items: readonly Reward[]) => strikes(replay({ ...snapshot(STICKS, villager), items }, must(seeds.find((seed) => !meets(JOBS[STICKS], seed, "wolf")), "a seed with no wolf"), []).timeline, "villager-1").length;
    const { health } = ADVENTURE_CONTENT.battle.resources.tree;
    expect(blows([])).toBe(Math.ceil(health / villagerDamage));
    expect(blows([COPPER])).toBe(Math.ceil(health / (villagerDamage + addsOf(COPPER))));
  });

  it("is replayed to the same timeline and result from its own log, as the hub verifies it", () => {
    const snap = { ...snapshot(WOLVES, party("fighter", "villager")), items: [COPPER] };
    for (const seed of seeds.slice(0, 20)) {
      const first = replay(snap, seed, [{ kind: "unit", acceptedAtSimTime: 0, unitId: "fighter-1", override: { kind: "force-action", abilityId: "strike" } }]);
      expect(replay(snap, seed, first.timeline.overrideLog), seed).toEqual(first);
    }
  });
});

describe("A snapshot issued before items", () => {
  it("names none and plays as one that took nothing", () => {
    for (const seed of seeds.slice(0, 20)) {
      expect(replay(snapshot(WOLVES, party("fighter", "villager")), seed, []), seed).toEqual(replay({ ...snapshot(WOLVES, party("fighter", "villager")), items: [] }, seed, []));
    }
  });
});
