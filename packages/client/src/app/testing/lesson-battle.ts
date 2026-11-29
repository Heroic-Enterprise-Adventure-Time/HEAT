import type { FieldUnit } from '../adventure/field';
import type { LessonBattle } from '../lessons/catalog';

/** A hero of the party as the field holds it: a villager with 30 health, at full health unless told. */
export const partyHero = (unitId: string, health = 30): FieldUnit => ({ unitId, side: 'party', kind: 'hero', type: 'villager', name: unitId, line: null, health, maxHealth: 30 });

/** A fight under way, its clock running and the party pressing on, with these heroes, and these changes. */
export const fightUnderWay = (party: readonly FieldUnit[] = [partyHero('h1')], changes: Partial<LessonBattle> = {}): LessonBattle => ({
  stageKind: 'fight',
  timeLimitMs: 60_000,
  outcome: null,
  order: 'press-on',
  party,
  ...changes,
});
