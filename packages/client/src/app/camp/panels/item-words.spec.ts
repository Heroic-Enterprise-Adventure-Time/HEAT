import { FACILITIES, ITEM_EFFECTS, MATERIALS } from '@heat/engine';

import type { CampView } from '../../game';
import { CARAVAN_ORIGIN } from '../../testing/caravan-camps';
import { capWords, effectWords, itemLines, itemRows, itemsReason, noItemsWords, spentWords, tookWords } from './item-words';

// Millbrook holding both swords, pine logs, which are no item, and a resource a newer deploy holds that this client's engine does not know.
const millbrook: CampView = {
  ...CARAVAN_ORIGIN,
  holdings: [
    { material: 'pine-logs', balance: 90 },
    { material: 'copper-swords', balance: 3 },
    { material: 'fine-copper-swords', balance: 1 },
    { material: 'marble', balance: 5 },
  ],
};

describe('item words', () => {
  it('says what every item of the content adds in words of its own, never the tag as the content names it', () => {
    const items = Object.entries(ITEM_EFFECTS);
    expect(items.length).toBeGreaterThan(0);
    for (const [material, effect] of items) {
      expect(effectWords(effect), material).toMatch(new RegExp(`^\\+${String(effect.adds)} to every `));
      expect(effectWords(effect), material).not.toContain(effect.tag);
    }
    expect(effectWords({ tag: 'melee-attack', adds: 1 })).toBe('+1 to every melee strike');
  });

  it('offers each item the camp holds beside what it adds, and no resource that is no item, none it holds none of, and none the engine does not know', () => {
    expect(itemLines(millbrook)).toEqual([
      { material: 'copper-swords', balance: 3, adds: '+1 to every melee strike' },
      { material: 'fine-copper-swords', balance: 1, adds: '+2 to every melee strike' },
    ]);
    expect(itemLines({ ...millbrook, holdings: [{ material: 'copper-swords', balance: 0 }] })).toEqual([]);
    // Every resource of the content is offered exactly when the content gives it an effect.
    const all: CampView = { ...millbrook, holdings: MATERIALS.map((material) => ({ material, balance: 1 })) };
    expect(itemLines(all).map((line) => line.material)).toEqual(MATERIALS.filter((material) => material in ITEM_EFFECTS));
  });

  it("clamps each item's stepper to the camp's balance and to what the job's cap has left", () => {
    const lines = itemLines(millbrook);
    const none = itemRows(lines, new Map(), 1);
    expect(none.map((row) => [row.name, row.amount])).toEqual([['copper swords', 0], ['fine copper swords', 0]]);
    expect(none[0]?.up.map((step) => step.to)).toEqual([1, 1, 1]);
    expect(none[0]?.down.every((step) => step.disabled)).toBe(true);
    // With one taken under a cap of 1, the other item has nothing left to step up to.
    const one = itemRows(lines, new Map([['copper-swords', 1]]), 1);
    expect(one[0]?.up.every((step) => step.disabled)).toBe(true);
    expect(one[1]?.up.every((step) => step.disabled)).toBe(true);
    expect(one[0]?.down.map((step) => step.to)).toEqual([0, 0, 0]);
    // Under a cap of 5, the balance is the limit: three copper swords, one fine one.
    const roomy = itemRows(lines, new Map(), 5);
    expect(roomy[0]?.up.map((step) => step.to)).toEqual([1, 3, 3]);
    expect(roomy[1]?.up.map((step) => step.to)).toEqual([1, 1, 1]);
  });

  it("says what is taken against the job's cap", () => {
    expect(capWords(0, 1)).toBe("Items: 0 of the 1 this job's party takes.");
  });

  it('says a camp with no item holds none, and names the facility whose recipes make them', () => {
    expect(noItemsWords(millbrook)).toBe(`Millbrook holds no items. They are made at the ${FACILITIES.smithy.name.toLowerCase()}.`);
  });

  it("says why the party cannot set out: more than the cap, more than the camp holds, or more than it holds beside a cargo of the same resource", () => {
    const sword = (amount: number) => [{ material: 'copper-swords', amount }];
    expect(itemsReason(millbrook, [], [], 1)).toBeNull();
    expect(itemsReason(millbrook, sword(1), [], 1)).toBeNull();
    expect(itemsReason(millbrook, sword(2), [], 1)).toBe("This job's party takes 1 item at most.");
    expect(itemsReason(millbrook, sword(3), [], 2)).toBe("This job's party takes 2 items at most.");
    expect(itemsReason(millbrook, sword(4), [], 5)).toBe('Millbrook holds only 3 copper swords.');
    expect(itemsReason(millbrook, sword(1), sword(2), 1)).toBeNull();
    expect(itemsReason(millbrook, sword(1), sword(3), 1)).toBe('Millbrook holds only 3 copper swords, for the cargo and the party together.');
  });

  it('says what the party took with what it adds in all, and nothing for a party that took none', () => {
    expect(tookWords([])).toBeNull();
    expect(tookWords([{ material: 'copper-swords', amount: 1 }])).toBe('The party took 1 copper sword (+1 to every melee strike).');
    expect(tookWords([{ material: 'copper-swords', amount: 2 }, { material: 'fine-copper-swords', amount: 1 }])).toBe(
      'The party took 2 copper swords (+2 to every melee strike) and 1 fine copper sword (+2 to every melee strike).',
    );
    // An item a newer deploy holds, which this client's engine gives no effect.
    expect(tookWords([{ material: 'iron-swords', amount: 1 }])).toBe('The party took 1 iron swords.');
  });

  it('says the items were used up when the adventure ended, and went back to the camp when it was discarded', () => {
    const took = [{ material: 'copper-swords', amount: 1 }];
    expect(spentWords([], true, 'Millbrook')).toBeNull();
    expect(spentWords(took, true, 'Millbrook')).toBe('Used up: 1 copper sword.');
    expect(spentWords(took, false, 'Millbrook')).toBe("Back in Millbrook's warehouse: 1 copper sword.");
  });
});
