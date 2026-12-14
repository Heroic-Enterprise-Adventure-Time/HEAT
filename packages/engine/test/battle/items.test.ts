/**
 * What the party's items add in a battle (decision 0070, Issue-493): a
 * hero's ability that carries the effect's tag lands with that much more,
 * at a monster and at a node, forced or not; a shot carries another tag and
 * takes none, and so does everything the other side does, a bandit's strike
 * included, which carries the same tag as a hero's.
 */

import { describe, expect, it } from "vitest";

import { type BattleEvent, CombatEngine, MONSTERS, must, type PartyAdds, UNIT_PROFILES } from "../../src/index.js";
import { hero, ofKind, opponent, runAll, setup } from "./helpers.js";

const SWORD: PartyAdds = { "melee-attack": 1 };

/** Every blow a unit landed: the ability, what it landed on and how much it took. */
function blowsOf(events: readonly BattleEvent[], unitId: string) {
  return ofKind(events, "action-resolved")
    .filter((e) => e.unitId === unitId)
    .flatMap((e) => e.effects.flatMap((f) => (f.kind === "damage" ? [{ abilityId: e.abilityId, targetId: f.targetId, amount: f.amount }] : [])));
}

const damageOf = (type: "villager" | "fighter" | "ranger") => must(UNIT_PROFILES[type], type).stats.damage;

describe("A party that took a sword", () => {
  const party = [hero("fighter-1", "fighter"), hero("villager-1", "villager")];
  const opponents = [opponent("wolf-1", "wolf"), opponent("tree-1", "tree")];
  const events = runAll(new CombatEngine({ ...setup(party, opponents), partyAdds: SWORD }));

  it("strikes for one more, each hero by its own damage, at the wolf and at the tree", () => {
    for (const type of ["fighter", "villager"] as const) {
      const blows = blowsOf(events, `${type}-1`);
      expect(blows.map((b) => b.abilityId)).toContain("strike");
      for (const blow of blows) expect(blow.amount, `${type} at ${blow.targetId}`).toBe(damageOf(type) + 1);
    }
    const struck = new Set(party.flatMap((p) => blowsOf(events, p.unitId)).map((b) => b.targetId));
    expect(struck).toEqual(new Set(["wolf-1", "tree-1"]));
  });

  it("takes the blow's amount off what it lands on", () => {
    const first = must(ofKind(events, "action-resolved").find((e) => e.unitId === "fighter-1" && e.effects.some((f) => f.kind === "damage")), "the fighter's first blow");
    const effect = must(first.effects.find((f) => f.kind === "damage"), "its damage");
    const target = must(ofKind(events, "battle-start")[0], "the start").participants.find((p) => p.unitId === effect.targetId);
    expect(effect.newHealth).toBe(must(target, "the target").maxHealth - damageOf("fighter") - 1);
  });

  it("strikes for one more when the strike is forced", () => {
    const engine = new CombatEngine({ ...setup([hero("fighter-1", "fighter")], [opponent("wolf-1", "wolf")]), partyAdds: SWORD });
    engine.submitOverride("fighter-1", { kind: "force-action", abilityId: "strike" });
    const forced = runAll(engine);
    const overridden = must(ofKind(forced, "action-overridden")[0], "the forced strike");
    const landed = must(ofKind(forced, "action-resolved").find((e) => e.unitId === "fighter-1" && e.timestamp > overridden.timestamp), "its landing");
    expect(landed.effects).toMatchObject([{ kind: "damage", amount: damageOf("fighter") + 1 }]);
  });

  it("shoots for no more: a shot carries another tag", () => {
    const shots = blowsOf(runAll(new CombatEngine({ ...setup([hero("ranger-1", "ranger"), hero("fighter-1", "fighter")], opponents), partyAdds: SWORD })), "ranger-1");
    expect(shots.length).toBeGreaterThan(0);
    for (const shot of shots) expect(shot).toMatchObject({ abilityId: "shoot", amount: damageOf("ranger") });
  });

  it("gives the other side nothing: a wolf's bite and a bandit's strike, of the sword's own tag, land as they did", () => {
    const fought = runAll(new CombatEngine({ ...setup(party, [opponent("wolf-1", "wolf"), opponent("bandit-1", "bandit")]), partyAdds: SWORD }));
    for (const type of ["wolf", "bandit"] as const) {
      const blows = blowsOf(fought, `${type}-1`);
      expect(blows.length, type).toBeGreaterThan(0);
      for (const blow of blows) expect(blow.amount, type).toBe(MONSTERS[type].stats.damage);
    }
  });
});

describe("A party that took nothing", () => {
  it("fights the battle it fought before items: no addition and an empty one give the same events", () => {
    const party = [hero("fighter-1", "fighter"), hero("villager-1", "villager")];
    const opponents = [opponent("wolf-1", "wolf"), opponent("tree-1", "tree")];
    expect(runAll(new CombatEngine({ ...setup(party, opponents), partyAdds: {} }))).toEqual(runAll(new CombatEngine(setup(party, opponents))));
  });
});
