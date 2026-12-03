import { uniq } from "es-toolkit";
import { describe, expect, it } from "vitest";

import {
  batchOf,
  bonusChance,
  type BuildingCamp,
  CRAFT_TIERS,
  craftable,
  CRAFTING_TRAITS,
  craftingLevel,
  craftLevel,
  craftMakes,
  craftRefusal,
  craftTakes,
  FACILITIES,
  FACILITY_KINDS,
  knowsRecipe,
  location,
  LOCATIONS,
  MATERIALS,
  MINI_GAMES,
  must,
  nextLevel,
  offersRecipe,
  type Recipe,
  RECIPE_IDS,
  recipeOf,
  RECIPES,
  recipesOfferedBy,
  STARTING_LOCATION,
  UNIT_PROFILES,
  UNIT_TYPES,
  UNLOCK_IDS,
  warehouseCapacity,
} from "../src/index.js";
import { HIGHCRAG } from "./adventure/helpers.js";

const SMELT = RECIPES["smelt-copper"];
const SWORD = RECIPES["forge-copper-sword"];
/** A forge with a second level that crafts more at once, which the content does not have yet. */
const TWO_LEVELS = [{ batch: 5 }, { batch: 20 }];

/** A camp with its crafting facility at a level, `{ forge: 1 }` or `{ smithy: 1 }`, a warehouse at a level and these balances. */
function camp(facility: BuildingCamp["levels"], balances: Partial<Record<(typeof MATERIALS)[number], number>> = {}, warehouse = 1): BuildingCamp {
  return { levels: { ...facility, warehouse }, holdings: Object.entries(balances).map(([material, balance]) => ({ material, balance })) };
}

/** The warehouse level a facility needs to be built at all: its first level's requirement, 1 where it names none. */
function warehouseNeededBy(recipe: Recipe): number {
  return must(FACILITIES[recipe.facility].levels[recipe.facilityLevel - 1], `level ${recipe.facilityLevel} of ${recipe.facility}`).requires.find((r) => r.kind === "warehouse")?.level ?? 1;
}

describe("the recipes", () => {
  it("names every recipe once, by its own id", () => {
    expect(Object.keys(RECIPES)).toEqual([...RECIPE_IDS]);
    for (const id of RECIPE_IDS) expect(RECIPES[id].id).toBe(id);
  });

  it("answers every recipe by its id, and nothing for an id the content does not know, an inherited property's name included", () => {
    for (const id of RECIPE_IDS) expect(recipeOf(id)).toBe(RECIPES[id]);
    expect(recipeOf("smelt-gold")).toBeUndefined();
    expect(recipeOf("toString")).toBeUndefined();
  });

  it("offers each at a level its facility has, a level that crafts at least one at once", () => {
    for (const recipe of Object.values(RECIPES)) {
      expect(FACILITIES[recipe.facility].levels.length, recipe.id).toBeGreaterThanOrEqual(recipe.facilityLevel);
      expect(recipe.facilityLevel, recipe.id).toBeGreaterThanOrEqual(1);
      expect(batchOf(recipe.facility, recipe.facilityLevel), recipe.id).toBeGreaterThanOrEqual(1);
    }
  });

  it("gives a batch to the levels of the facilities that offer a recipe, and to no other", () => {
    const offering = uniq(Object.values(RECIPES).map((r) => r.facility));
    for (const kind of FACILITY_KINDS) {
      const batches = FACILITIES[kind].levels.map((level) => level.batch);
      if (!offering.includes(kind)) expect(batches.filter((b) => b !== undefined), kind).toEqual([]);
      // A higher level never crafts fewer at once.
      else expect(batches, kind).toEqual([...batches].sort((a, b) => (a ?? 0) - (b ?? 0)));
    }
  });

  it("takes and makes whole amounts of resources the game has", () => {
    for (const recipe of Object.values(RECIPES)) {
      expect(recipe.takes.length, recipe.id).toBeGreaterThan(0);
      for (const { material, amount } of [...recipe.takes, recipe.makes]) {
        expect(MATERIALS, recipe.id).toContain(material);
        expect(Number.isInteger(amount) && amount > 0, recipe.id).toBe(true);
      }
      if (recipe.upgraded !== undefined) expect(MATERIALS, recipe.id).toContain(recipe.upgraded);
    }
  });

  // A DynamoDB transaction touches an item once (decision 0070), and a craft debits each input's holding and credits
  // the output's, and the upgraded output's where a roll was won: every resource a recipe names is a different one.
  it("never takes what it makes or what a roll won makes of it, names each resource it takes once, and upgrades to something other than what it makes", () => {
    for (const recipe of Object.values(RECIPES)) {
      const taken = recipe.takes.map((t) => t.material);
      expect(taken, recipe.id).not.toContain(recipe.makes.material);
      expect(uniq(taken), recipe.id).toEqual(taken);
      if (recipe.upgraded === undefined) continue;
      expect(taken, recipe.id).not.toContain(recipe.upgraded);
      expect(recipe.upgraded, recipe.id).not.toBe(recipe.makes.material);
    }
  });

  // An upgraded output is the same thing made better, one for one, and nothing takes it or makes it but its roll.
  it("makes an upgraded output by a roll won alone: no recipe makes one as its standard result", () => {
    const upgraded = Object.values(RECIPES).flatMap((r) => (r.upgraded === undefined ? [] : [r.upgraded]));
    expect(uniq(upgraded)).toEqual(upgraded);
    for (const recipe of Object.values(RECIPES)) expect(upgraded, recipe.id).not.toContain(recipe.makes.material);
  });

  it("fits one craft's cost and what it makes in the warehouse its facility needs", () => {
    for (const recipe of Object.values(RECIPES)) {
      const cap = warehouseCapacity(warehouseNeededBy(recipe));
      for (const { amount } of [...recipe.takes, recipe.makes]) expect(amount, recipe.id).toBeLessThanOrEqual(cap);
    }
  });

  it("needs a crafting trait at a level some unit type a location recruits carries", () => {
    const recruited = uniq(LOCATIONS.flatMap((l) => l.recruits.map((r) => r.unitType)));
    for (const recipe of Object.values(RECIPES)) {
      expect(CRAFTING_TRAITS, recipe.id).toContain(recipe.trait);
      expect(recipe.traitLevel, recipe.id).toBeGreaterThanOrEqual(1);
      expect(recruited.filter((unitType) => craftingLevel(unitType, recipe) > 0).length, recipe.id).toBeGreaterThan(0);
    }
  });

  it("names a mini game, and gives every tier a whole chance in 100 at every level of its trait, never less for a better play or a higher level", () => {
    for (const recipe of Object.values(RECIPES)) {
      expect(MINI_GAMES, recipe.id).toContain(recipe.game);
      expect(recipe.bonus.length, recipe.id).toBeGreaterThanOrEqual(recipe.traitLevel);
      for (const [at, row] of recipe.bonus.entries()) {
        const chances = CRAFT_TIERS.map((tier) => row[tier]);
        for (const chance of chances) expect(Number.isInteger(chance) && chance >= 0 && chance <= 100, `${recipe.id} level ${at + 1}: ${chance}`).toBe(true);
        expect(chances, `${recipe.id} level ${at + 1}`).toEqual([...chances].sort((a, b) => a - b));
        const below = recipe.bonus[at - 1];
        if (below) for (const tier of CRAFT_TIERS) expect(row[tier], `${recipe.id} level ${at + 1} ${tier}`).toBeGreaterThanOrEqual(below[tier]);
      }
    }
  });

  it("names a known unlock where it needs a discovery, and the first ones need none", () => {
    for (const recipe of Object.values(RECIPES)) {
      if (recipe.unlock !== undefined) expect(UNLOCK_IDS, recipe.id).toContain(recipe.unlock);
    }
    expect(SMELT.unlock).toBeUndefined();
    expect(SWORD.unlock).toBeUndefined();
  });

  it("is offered at a location where a camp has or may build its facility", () => {
    for (const recipe of Object.values(RECIPES)) expect(LOCATIONS.some((l) => offersRecipe(l, recipe)), recipe.id).toBe(true);
    expect(offersRecipe(must(location(STARTING_LOCATION), "the starting location"), SMELT)).toBe(true);
    expect(offersRecipe(must(location(HIGHCRAG), "Highcrag"), SMELT)).toBe(false);
  });
});

describe("the forge and smelting, by the first numbers (decision 0070)", () => {
  it("lets a Millbrook camp build the forge for 60 pine logs and 40 copper ore, one level, with nothing first, five of a recipe at once", () => {
    expect(nextLevel("forge", 0)).toEqual({ level: 1, cost: [{ material: "pine-logs", amount: 60 }, { material: "copper-ore", amount: 40 }], requires: [], batch: 5 });
    expect(nextLevel("forge", 1)).toBeUndefined();
    expect(LOCATIONS.filter((l) => l.buildableFacilities.includes("forge")).map((l) => l.id)).toEqual([STARTING_LOCATION]);
  });

  it("smelts 5 copper ore into 1 copper ingot at the forge's first level, by a hero who smelts at level 1", () => {
    expect(recipesOfferedBy("forge")).toEqual([SMELT]);
    expect(SMELT).toMatchObject({ name: "Smelt copper", facilityLevel: 1, takes: [{ material: "copper-ore", amount: 5 }], makes: { material: "copper-ingots", amount: 1 }, trait: "smelting", traitLevel: 1 });
    expect(craftTakes(SMELT, 4)).toEqual([{ material: "copper-ore", amount: 20 }]);
    expect(craftMakes(SMELT, 4)).toEqual({ material: "copper-ingots", amount: 4 });
  });

  it("is crafted by the miner at level 1 and the blacksmith at level 2, and by no other", () => {
    expect(UNIT_TYPES.filter((unitType) => craftingLevel(unitType, SMELT) > 0)).toEqual(["miner", "blacksmith"]);
    expect(craftingLevel("miner", SMELT)).toBe(1);
    expect(craftingLevel("blacksmith", SMELT)).toBe(2);
    // A unit type with no profile carries no trait, and one below the recipe's level cannot craft it.
    expect(craftingLevel("wizard", SMELT)).toBe(0);
    expect(craftingLevel("miner", { ...SMELT, traitLevel: 2 })).toBe(0);
    expect(UNIT_PROFILES.miner?.stats.traits).toContainEqual({ trait: "smelting", level: 1 });
  });
});

describe("the blacksmith's and the copper sword, by the first numbers (Issue-492)", () => {
  it("lets a Millbrook camp build the blacksmith's for 80 pine logs and 10 copper ingots, one level, with a forge first, five of a recipe at once", () => {
    expect(nextLevel("smithy", 0)).toEqual({
      level: 1,
      cost: [{ material: "pine-logs", amount: 80 }, { material: "copper-ingots", amount: 10 }],
      requires: [{ kind: "forge", level: 1 }],
      batch: 5,
    });
    expect(nextLevel("smithy", 1)).toBeUndefined();
    expect(FACILITIES.smithy.name).toBe("Blacksmith's");
    expect(LOCATIONS.filter((l) => l.buildableFacilities.includes("smithy")).map((l) => l.id)).toEqual([STARTING_LOCATION]);
  });

  it("forges 5 copper ingots and 10 pine logs into 1 copper sword at the blacksmith's first level, by a hero who smiths at level 1, a fine one on a roll won", () => {
    expect(recipesOfferedBy("smithy")).toEqual([SWORD]);
    expect(SWORD).toMatchObject({
      name: "Forge a copper sword",
      facilityLevel: 1,
      takes: [{ material: "copper-ingots", amount: 5 }, { material: "pine-logs", amount: 10 }],
      makes: { material: "copper-swords", amount: 1 },
      upgraded: "fine-copper-swords",
      trait: "smithing",
      traitLevel: 1,
      game: "smithing",
    });
    expect(craftTakes(SWORD, 3)).toEqual([{ material: "copper-ingots", amount: 15 }, { material: "pine-logs", amount: 30 }]);
    expect(craftMakes(SWORD, 3)).toEqual({ material: "copper-swords", amount: 3 });
    // Smelting has no upgraded output: its roll won is one more ingot.
    expect(SMELT.upgraded).toBeUndefined();
  });

  it("is crafted by the blacksmith alone, at level 2", () => {
    expect(UNIT_TYPES.filter((unitType) => craftingLevel(unitType, SWORD) > 0)).toEqual(["blacksmith"]);
    expect(craftingLevel("blacksmith", SWORD)).toBe(2);
    expect(craftingLevel("miner", SWORD)).toBe(0);
  });

  it("says each resource a batch is short of, and reads the warehouse's room for the standard sword alone", () => {
    expect(craftRefusal(camp({ smithy: 1 }, { "copper-ingots": 9, "pine-logs": 5 }), SWORD, 2)?.message).toBe(
      "2 of Forge a copper sword takes 10 copper ingots, and the camp has 9; 20 pine logs, and the camp has 5.",
    );
    const stocked = { "copper-ingots": 25, "pine-logs": 50 };
    expect(craftRefusal(camp({ smithy: 1 }, stocked), SWORD, 5)).toBeNull();
    // No room for a fine sword refuses nothing: a roll won there makes the sword a standard one.
    expect(craftRefusal(camp({ smithy: 1 }, { ...stocked, "fine-copper-swords": 100 }), SWORD, 5)).toBeNull();
    expect(craftable(camp({ smithy: 1 }, { ...stocked, "fine-copper-swords": 100 }), SWORD)).toBe(5);
    expect(craftRefusal(camp({ smithy: 1 }, { ...stocked, "copper-swords": 98 }), SWORD, 3)).toMatchObject({ code: "WAREHOUSE_FULL", material: "copper-swords", amount: 3, room: 2 });
    expect(craftable(camp({ smithy: 1 }, { ...stocked, "copper-swords": 98 }), SWORD)).toBe(2);
  });
});

describe("what a play buys, by the first numbers (decision 0070)", () => {
  it("gives smelting 1 an extra ingot on no roll at standard, 10 in 100 at good and 20 at perfect, and smelting 2 on 10, 20 and 35", () => {
    expect(CRAFT_TIERS.map((tier) => bonusChance(SMELT, 1, tier))).toEqual([0, 10, 20]);
    expect(CRAFT_TIERS.map((tier) => bonusChance(SMELT, 2, tier))).toEqual([10, 20, 35]);
  });

  it("gives smithing 1 a fine sword on no roll at standard, 5 in 100 at good and 10 at perfect, and smithing 2 on 5, 15 and 25", () => {
    expect(CRAFT_TIERS.map((tier) => bonusChance(SWORD, 1, tier))).toEqual([0, 5, 10]);
    expect(CRAFT_TIERS.map((tier) => bonusChance(SWORD, 2, tier))).toEqual([5, 15, 25]);
  });

  it("reads the last row for a level above it, and no chance for a hero who does not carry the trait", () => {
    for (const tier of CRAFT_TIERS) {
      expect(bonusChance(SMELT, SMELT.bonus.length + 3, tier), tier).toBe(bonusChance(SMELT, SMELT.bonus.length, tier));
      expect(bonusChance(SMELT, 0, tier), tier).toBe(0);
    }
  });
});

describe("a facility's batch", () => {
  it("is nothing below level 1 or at a facility that offers no recipe, and the highest level's above it", () => {
    expect(batchOf("forge", 0)).toBe(0);
    expect(batchOf("forge", 1)).toBe(5);
    expect(batchOf("forge", 4)).toBe(5);
    expect(batchOf("mine", 1)).toBe(0);
  });

  it("is crafted at the least level that covers the count, the recipe's own or above, and at none where no level does", () => {
    expect(craftLevel(SMELT, 1)).toBe(1);
    expect(craftLevel(SMELT, 5)).toBe(1);
    expect(craftLevel(SMELT, 6)).toBeUndefined();
  });

  // The forge has one level yet, so a batch that needs an upgrade is asked of a forge with two (Issue-490).
  it("is crafted at a higher level where the recipe's own level crafts fewer at once", () => {
    expect(craftLevel(SMELT, 5, TWO_LEVELS)).toBe(1);
    expect(craftLevel(SMELT, 6, TWO_LEVELS)).toBe(2);
    expect(craftLevel(SMELT, 20, TWO_LEVELS)).toBe(2);
    expect(craftLevel(SMELT, 21, TWO_LEVELS)).toBeUndefined();
    // A recipe of the second level is crafted at no level below it, whatever the batch.
    expect(craftLevel({ ...SMELT, facilityLevel: 2 }, 1, TWO_LEVELS)).toBe(2);
  });
});

describe("craftRefusal", () => {
  it("lets a camp with the forge, the ore and the room craft", () => {
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 25 }), SMELT, 5)).toBeNull();
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 5, "copper-ingots": 99 }), SMELT, 1)).toBeNull();
  });

  it("refuses for the facility's level, then for the cost, then for the warehouse's room", () => {
    expect(craftRefusal(camp({ forge: 0 }), SMELT, 1)).toEqual({ code: "REQUIRES", message: "Smelt copper needs a level 1 forge first.", missing: [{ kind: "forge", level: 1 }] });
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 12, "copper-ingots": 100 }), SMELT, 3)).toEqual({
      code: "INSUFFICIENT_RESOURCES",
      message: "3 of Smelt copper takes 15 copper ore, and the camp has 12.",
      short: [{ material: "copper-ore", amount: 15, balance: 12 }],
    });
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 4 }), SMELT, 1)?.message).toBe("Smelt copper takes 5 copper ore, and the camp has 4.");
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 25, "copper-ingots": 98 }), SMELT, 3)).toEqual({
      code: "WAREHOUSE_FULL",
      message: "The warehouse is short of room for copper ingots: this makes 3, and it has room for 2.",
      material: "copper-ingots",
      amount: 3,
      room: 2,
    });
  });

  it("refuses a batch that needs a higher level than the camp has built, naming that level, and lets it through there", () => {
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 100 }), SMELT, 6, TWO_LEVELS)).toEqual({
      code: "REQUIRES",
      message: "A batch of 6 needs a level 2 forge first.",
      missing: [{ kind: "forge", level: 2 }],
    });
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 100 }), SMELT, 5, TWO_LEVELS)).toBeNull();
    expect(craftRefusal(camp({ forge: 2 }, { "copper-ore": 100 }), SMELT, 6, TWO_LEVELS)).toBeNull();
    expect(craftRefusal(camp({ forge: 0 }, { "copper-ore": 100 }), SMELT, 6, TWO_LEVELS)?.message).toBe("A batch of 6 needs a level 2 forge first.");
  });

  it("reads the room from the warehouse's own level", () => {
    expect(craftRefusal(camp({ forge: 1 }, { "copper-ore": 25, "copper-ingots": 98 }, 2), SMELT, 3)).toBeNull();
  });

  it("fails on a count no level of the facility crafts, which the caller refuses first", () => {
    expect(() => craftRefusal(camp({ forge: 1 }, { "copper-ore": 100 }), SMELT, 6)).toThrow(/crafts 6 of smelt-copper/);
  });
});

describe("craftable", () => {
  it("is the least of the facility's batch, what the stock pays for and what the warehouse has room for", () => {
    expect(craftable(camp({ forge: 0 }, { "copper-ore": 100 }), SMELT)).toBe(0);
    expect(craftable(camp({ forge: 1 }, { "copper-ore": 100 }), SMELT)).toBe(5);
    expect(craftable(camp({ forge: 1 }, { "copper-ore": 14 }), SMELT)).toBe(2);
    expect(craftable(camp({ forge: 1 }), SMELT)).toBe(0);
    expect(craftable(camp({ forge: 1 }, { "copper-ore": 100, "copper-ingots": 97 }), SMELT)).toBe(3);
    expect(craftable(camp({ forge: 1 }, { "copper-ore": 100, "copper-ingots": 100 }), SMELT)).toBe(0);
  });

  it("is always a count the camp is not refused", () => {
    for (const ore of [0, 4, 5, 26, 100]) {
      for (const ingots of [0, 96, 99, 100]) {
        const at = camp({ forge: 1 }, { "copper-ore": ore, "copper-ingots": ingots });
        const most = craftable(at, SMELT);
        if (most > 0) expect(craftRefusal(at, SMELT, most), `${ore} ore, ${ingots} ingots`).toBeNull();
        if (most < batchOf("forge", 1)) expect(craftRefusal(at, SMELT, most + 1), `${ore} ore, ${ingots} ingots`).not.toBeNull();
      }
    }
  });
});

describe("knowsRecipe", () => {
  it("knows a recipe that needs no discovery, and one that does only with its unlock held", () => {
    const discovered: Recipe = { ...SMELT, unlock: "road-to-highcrag" };
    expect(knowsRecipe(new Set(), SMELT)).toBe(true);
    expect(knowsRecipe(new Set(), discovered)).toBe(false);
    expect(knowsRecipe(new Set(["road-to-highcrag"]), discovered)).toBe(true);
  });
});
