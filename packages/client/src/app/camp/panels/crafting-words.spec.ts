import type { HeroView, RecipeOffer } from '../../game';
import { batchMakes, batchTakes, countOf, countSteps, crafterWords, madeWords, mostWords } from './crafting-words';

const bram: HeroView = { id: 'h1', name: 'Bram', unitType: 'miner', spriteSet: 'miner-01', location: 'millbrook', recruitedAt: '2026-10-20T07:00:00.000Z', level: 2, xp: 30, status: 'ALIVE', retiredAt: null };

/** Smelt copper as a camp with 40 copper ore, an empty shelf of ingots and a level 1 forge is offered it. */
const smelt: RecipeOffer = {
  id: 'smelt-copper',
  name: 'Smelt copper',
  takes: [{ material: 'copper-ore', amount: 5, balance: 40 }],
  makes: { material: 'copper-ingots', amount: 1, room: 100 },
  trait: 'smelting',
  traitLevel: 1,
  crafters: [{ hero: bram, level: 1 }],
  most: 5,
  reason: null,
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
    expect(crafterWords(smelt, { hero: bram, level: 2 })).toBe('smelting 2');
    expect(madeWords({ material: 'copper-ingots', amount: 3 })).toBe('Made 3 copper ingots.');
  });
});
