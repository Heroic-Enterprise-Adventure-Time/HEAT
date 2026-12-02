import { must } from '@heat/engine';

import type { Crafter, CraftView, HeroView, RecipeOffer } from '../../game';
import { batchMakes, batchTakes, bonusWords, countOf, countSteps, crafterWords, craftOrder, madeWords, mostWords, oddsWords, orderWords, tierWords, upgradedWords } from './crafting-words';

const bram: HeroView = { id: 'h1', name: 'Bram', unitType: 'miner', spriteSet: 'miner-01', location: 'millbrook', recruitedAt: '2026-10-20T07:00:00.000Z', level: 2, xp: 30, status: 'ALIVE', retiredAt: null };

/** Smelt copper as a camp with 40 copper ore, an empty shelf of ingots and a level 1 forge is offered it. */
const smelt: RecipeOffer = {
  id: 'smelt-copper',
  name: 'Smelt copper',
  takes: [{ material: 'copper-ore', amount: 5, balance: 40 }],
  makes: { material: 'copper-ingots', amount: 1, room: 100 },
  upgraded: null,
  trait: 'smelting',
  traitLevel: 1,
  crafters: [{ hero: bram, level: 1, odds: { standard: 0, good: 10, perfect: 20 } }],
  most: 5,
  reason: null,
  game: 'smelting',
};

describe('A craft in words (Issue-490)', () => {
  it('holds the count between 1 and the most the camp can craft now, and at 1 where it can craft none', () => {
    expect(countOf(1, 5)).toBe(1);
    expect(countOf(3, 5)).toBe(3);
    // The stock was spent elsewhere since the count was set: the count comes down with it.
    expect(countOf(4, 2)).toBe(2);
    expect(countOf(4, 0)).toBe(1);
  });

  it('steps the count from 1 to the most, and steps nothing where the camp can craft one or none', () => {
    expect(countSteps(1, 5).down.map((s) => s.disabled)).toEqual([true, true, true]);
    expect(countSteps(1, 5).up.map((s) => s.to)).toEqual([2, 5, 5]);
    expect(countSteps(5, 5).down.map((s) => s.to)).toEqual([1, 1, 4]);
    for (const most of [0, 1]) {
      const { down, up } = countSteps(1, most);
      expect([...down, ...up].map((s) => s.disabled), `most ${most}`).toEqual([true, true, true, true, true, true]);
    }
  });

  it("multiplies what one takes and makes by the count, beside the camp's balance and the warehouse's room, which do not change", () => {
    expect(batchTakes(smelt, 1)).toEqual([{ material: 'copper-ore', amount: 5, balance: 40 }]);
    expect(batchTakes(smelt, 3)).toEqual([{ material: 'copper-ore', amount: 15, balance: 40 }]);
    expect(batchMakes(smelt, 3)).toEqual({ material: 'copper-ingots', amount: 3, room: 100 });
  });

  it('says what the count stops at, and nothing where the camp can craft none', () => {
    expect(mostWords(5)).toBe('The camp can craft 5 at once now.');
    expect(mostWords(0)).toBeNull();
  });

  it("says a hero's level in the recipe's trait, and what a craft made", () => {
    expect(crafterWords(smelt, { hero: bram, level: 2, odds: { standard: 10, good: 20, perfect: 35 } })).toBe('smelting 2');
    expect(madeWords({ made: { material: 'copper-ingots', amount: 3 }, upgraded: null })).toBe('Made 3 copper ingots.');
  });

  it('names one ingot as one (Issue-502)', () => {
    expect(madeWords({ made: { material: 'copper-ingots', amount: 1 }, upgraded: null })).toBe('Made 1 copper ingot.');
  });
});

describe("A craft's mini game in words (Issue-491)", () => {
  /** Bram, at smelting 1, and Cora as a hero of the trait's second level would be offered. */
  const first = must(smelt.crafters[0], 'Bram');
  const second: Crafter = { hero: { ...bram, id: 'h3', name: 'Cora' }, level: 2, odds: { standard: 10, good: 20, perfect: 35 } };
  const offer: RecipeOffer = { ...smelt, crafters: [second, first] };

  it('reads the craft an address asks for against what the facility offers now, and one where it gives no count', () => {
    expect(craftOrder([offer], 'smelt-copper', 'h1', '3')).toEqual({ offer, crafter: first, count: 3 });
    expect(craftOrder([offer], 'smelt-copper', 'h3', null)).toEqual({ offer, crafter: second, count: 1 });
    // The most the camp can craft at once is still a craft.
    expect(craftOrder([offer], 'smelt-copper', 'h1', '5')?.count).toBe(5);
  });

  it.each<[string, string | null, string | null, string | null]>([
    ['a recipe the facility does not offer', 'forge-sword', 'h1', '1'],
    ['no recipe', null, 'h1', '1'],
    ['a hero who cannot craft it here', 'smelt-copper', 'h2', '1'],
    ['no hero', 'smelt-copper', null, '1'],
    ['a count past the most the camp can craft at once', 'smelt-copper', 'h1', '6'],
    ['a count of none', 'smelt-copper', 'h1', '0'],
    ['a count below none', 'smelt-copper', 'h1', '-1'],
    ['a count that is no whole number', 'smelt-copper', 'h1', '2.5'],
    ['a count that is no number', 'smelt-copper', 'h1', 'two'],
    ['an empty count', 'smelt-copper', 'h1', ''],
  ])('answers no craft for %s', (_what, recipeId, heroId, count) => {
    expect(craftOrder([offer], recipeId, heroId, count)).toBeNull();
  });

  it('answers no craft where the camp cannot craft even one of the recipe', () => {
    const short: RecipeOffer = { ...offer, most: 0, reason: 'Smelt copper takes 5 copper ore, and the camp has 3.' };
    expect(craftOrder([short], 'smelt-copper', 'h1', '1')).toBeNull();
    expect(craftOrder([], 'smelt-copper', 'h1', '1')).toBeNull();
  });

  it('says who crafts how many, and with what level of the trait', () => {
    expect(orderWords({ offer, crafter: first, count: 3 })).toBe('Bram crafts 3, with smelting 1.');
  });

  it("says what each tier wins at the hero's level, leaving out a tier that wins nothing", () => {
    const odds = (crafter: Crafter) => oddsWords({ offer, crafter });
    expect(odds(first)).toBe('Each one crafted wins one more on 10 rolls in 100 at good and 20 at perfect.');
    expect(odds(second)).toBe('Each one crafted wins one more on 10 rolls in 100 at standard, 20 at good and 35 at perfect.');
    expect(odds({ ...first, odds: { standard: 0, good: 0, perfect: 20 } })).toBe('Each one crafted wins one more on 20 rolls in 100 at perfect.');
    expect(odds({ ...first, odds: { standard: 0, good: 0, perfect: 0 } })).toBe('At this level of the trait the play wins nothing more.');
  });

  it('names the tier the hub played a craft to, and a tier it does not know as the hub named it', () => {
    expect([tierWords('standard'), tierWords('good'), tierWords('perfect')]).toEqual(['A standard craft.', 'A good craft.', 'A perfect craft.']);
    expect(tierWords('masterwork')).toBe('A craft of the tier masterwork.');
  });

  it("says what the hub's rolls added and what the warehouse turned away, and nothing of rolls the tier gave no chance", () => {
    const words = (tier: string, bonus: number, lost: number) =>
      bonusWords({ id: 'r1', made: { material: 'copper-ingots', amount: 2 + bonus }, upgraded: null, tier, bonus, lost }, { offer, crafter: first });
    expect(words('good', 1, 0)).toEqual(['The rolls won 1 of them.']);
    expect(words('perfect', 1, 2)).toEqual(['The rolls won 1 of them.', 'The rolls won 2 more that the warehouse had no room for.']);
    expect(words('perfect', 0, 2)).toEqual(['The rolls won 2 more that the warehouse had no room for.']);
    expect(words('good', 0, 0)).toEqual(['The rolls won nothing more this time.']);
    // Standard wins nothing at smelting 1, which the page said before the craft; and a tier this client does not know has no chance it can name.
    expect(words('standard', 0, 0)).toEqual([]);
    expect(words('masterwork', 0, 0)).toEqual([]);
  });
});

describe('A craft whose roll makes the upgraded output, in words (Issue-492)', () => {
  /** Forge a copper sword as a camp with a level 1 blacksmith's and a blacksmith is offered it, with room for 3 fine copper swords. */
  const sword: RecipeOffer = {
    id: 'forge-copper-sword',
    name: 'Forge a copper sword',
    takes: [
      { material: 'copper-ingots', amount: 5, balance: 20 },
      { material: 'pine-logs', amount: 10, balance: 90 },
    ],
    makes: { material: 'copper-swords', amount: 1, room: 100 },
    upgraded: { material: 'fine-copper-swords', room: 3 },
    trait: 'smithing',
    traitLevel: 1,
    crafters: [{ hero: { ...bram, unitType: 'blacksmith', spriteSet: 'blacksmith-01' }, level: 2, odds: { standard: 5, good: 15, perfect: 25 } }],
    most: 4,
    reason: null,
    game: 'smithing',
  };
  const order = { offer: sword, crafter: must(sword.crafters[0], 'Bram') };
  /** A craft of three: how many the rolls made fine, and how many more they won that there was no room for as fine. */
  const craft = (tier: string, fine: number, lost = 0): CraftView => ({
    id: 'r1',
    made: { material: 'copper-swords', amount: 3 - fine },
    upgraded: fine > 0 ? { material: 'fine-copper-swords', amount: fine } : null,
    tier,
    bonus: fine,
    lost,
  });

  it('says what a roll won makes of one crafted, and the room the warehouse has for it; nothing for a recipe whose roll wins one more', () => {
    expect(upgradedWords(sword)).toBe('in place of 1 copper sword, with room for 3 more');
    expect(upgradedWords(smelt)).toBeNull();
  });

  it('says the odds as what each one crafted is made as', () => {
    expect(oddsWords(order)).toBe('Each one crafted is made as 1 fine copper sword on 5 rolls in 100 at standard, 15 at good and 25 at perfect.');
  });

  it('says what was made of each, leaving out one the craft made none of', () => {
    expect(madeWords(craft('standard', 0))).toBe('Made 3 copper swords.');
    expect(madeWords(craft('good', 1))).toBe('Made 2 copper swords and 1 fine copper sword.');
    expect(madeWords(craft('perfect', 3))).toBe('Made 3 fine copper swords.');
  });

  it('says of the rolls only what the made line does not: none won, and what the warehouse had no room for as the upgraded output', () => {
    expect(bonusWords(craft('good', 1), order)).toEqual([]);
    expect(bonusWords(craft('standard', 0), order)).toEqual(['The rolls made none of them fine copper swords this time.']);
    expect(bonusWords(craft('perfect', 1, 2), order)).toEqual(['The rolls won 2 more as fine copper swords that the warehouse had no room for, so they were made as copper swords.']);
    expect(bonusWords(craft('perfect', 0, 1), order)).toEqual(['The rolls won 1 more as fine copper swords that the warehouse had no room for, so they were made as copper swords.']);
    // A tier this client does not know has no chance it can name.
    expect(bonusWords(craft('masterwork', 0), order)).toEqual([]);
  });
});
