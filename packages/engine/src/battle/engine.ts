/**
 * The battle engine: a charge-time loop that its caller steps to the next
 * event.
 *
 * Adapted from BattleScript Online, bso-game-shared/src/combat/engine.ts.
 * Kept: `CombatEngine` and its stepping API (`step()`, `isComplete()`,
 * `getNextEventTime()`, `getCurrentSimTime()`, `submitOverride()`,
 * `getOutcome()`), charge timers with the same-tick ordering by id, the
 * declare, warmup and resolve lifecycle, the pending override consumed at the
 * unit's next turn and logged in simulated time, and the headless entry
 * point. Left behind (decision 0030): behavior sets and their swaps, status
 * effects, resource pools, traits, equipment, skill trees, presentation cues,
 * the grid's rows and the outcome's wall-clock `createdAt`. Changed: the time
 * limit is the caller's and ends the battle as `timeout`, not a draw; when a
 * side's front line empties every unit on it moves up one line as one event,
 * also at the start; a guard redirects hits; resource nodes are units that
 * never act and are hit like any other (decision 0051); an enemy that goes
 * down gives its XP and drops what the heroes standing can gather, rolled by
 * a generator of its own (decision 0058); and the adventure can end a battle
 * as a retreat (Issue-112); and a caravan's cart stands with the party, hit
 * and guarded like a hero, while the battle is lost when the heroes are down
 * whether it stands or not (decision 0059).
 *
 * Nothing here reads a clock. The caller decides when to step: a live client
 * paced by wall-clock time, or the hub replaying an override log as fast as it
 * can. Both get the same timeline.
 */

import { sumBy } from "es-toolkit";

import { BATTLE_CONTENT } from "../content.js";
import type { Material } from "../index.js";
import type { AbilityDefinition } from "./ability.js";
import { rollDrops } from "./drops.js";
import {
  BATTLE_TIMELINE_SCHEMA_VERSION,
  type BattleEvent,
  type BattleOutcome,
  type BattleResult,
  type ResolvedEffect,
} from "./events.js";
import type { OverrideLogEntry, PlayerOverride } from "./override.js";
import { selectAction, selectForced } from "./resolution.js";
import { SeededRng } from "./rng.js";
import type { ActionContext, ActionSelection, DeclaredAction, UnitState } from "./state.js";
import {
  type BattleContent,
  type BattleSetup,
  type GatheringTrait,
  lineAhead,
  type ParticipantSnapshot,
  type Side,
  traitLevel,
} from "./unit.js";

/** The charge time of a unit, in whole milliseconds: speed is turns per ten seconds. */
export function chargeMs(speed: number): number {
  return Math.max(1, Math.round(10_000 / speed));
}

/**
 * The next unit to act: the living, acting unit with the smallest charge
 * timer, an exact tie going to the unit whose id sorts first. Within one
 * tick, one unit's turn completes before the next begins, in this order.
 */
export function findNextUnit(states: readonly UnitState[]): UnitState | undefined {
  let best: UnitState | undefined;
  for (const s of states) {
    if (!s.alive || !s.acts) continue;
    if (!best || s.chargeTimer < best.chargeTimer || (s.chargeTimer === best.chargeTimer && s.unitId < best.unitId)) {
      best = s;
    }
  }
  return best;
}

/** A record read by a key the caller has checked with `Object.hasOwn`. */
function lookup<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return record[key];
}

function resolveAbilities(ids: readonly string[], content: BattleContent): AbilityDefinition[] {
  return ids.map((id) => {
    const ability = content.abilities[id];
    if (!ability) throw new Error(`Unknown ability ${id}`);
    return ability;
  });
}

function buildStates(setup: BattleSetup, content: BattleContent, rng: SeededRng): UnitState[] {
  const states: UnitState[] = [];
  const firstCharge = (speed: number): number => {
    const full = chargeMs(speed);
    return rng.nextInt(Math.ceil(full / 2), full);
  };

  for (const member of setup.party) {
    const profile = content.heroes[member.unitType];
    if (!profile) throw new Error(`Unit type ${member.unitType} has no combat profile`);
    if (member.health <= 0 || member.health > member.stats.maxHealth) {
      throw new Error(`Hero ${member.unitId} has health ${String(member.health)} of ${String(member.stats.maxHealth)}`);
    }
    states.push({
      unitId: member.unitId,
      kind: "hero",
      type: member.unitType,
      side: "party",
      stats: member.stats,
      actions: resolveAbilities(profile.actions, content),
      acts: true,
      health: member.health,
      line: profile.homeLine,
      chargeTimer: firstCharge(member.stats.speed),
      currentAction: null,
      guard: null,
      drops: [],
      xp: 0,
      alive: true,
    });
  }

  // A caravan's cart stands with the party and never acts, so it draws no first charge (decision 0059).
  if (setup.cart) {
    const { unitId, health } = setup.cart;
    if (health <= 0 || health > content.cart.health) {
      throw new Error(`The cart ${unitId} has health ${String(health)} of ${String(content.cart.health)}`);
    }
    states.push({
      unitId,
      kind: "cart",
      type: "cart",
      side: "party",
      stats: { maxHealth: content.cart.health, speed: 0, damage: 0, traits: [] },
      actions: [],
      acts: false,
      health,
      line: content.cart.homeLine,
      chargeTimer: 0,
      currentAction: null,
      guard: null,
      drops: [],
      xp: 0,
      alive: true,
    });
  }

  for (const opponent of setup.opponents) {
    const monster = Object.hasOwn(content.monsters, opponent.type) ? lookup(content.monsters, opponent.type) : undefined;
    const node = Object.hasOwn(content.resources, opponent.type) ? lookup(content.resources, opponent.type) : undefined;
    if (monster) {
      states.push({
        unitId: opponent.unitId,
        kind: "monster",
        type: opponent.type,
        side: "opponents",
        stats: monster.stats,
        actions: resolveAbilities(monster.actions, content),
        acts: true,
        health: monster.stats.maxHealth,
        line: monster.homeLine,
        chargeTimer: firstCharge(monster.stats.speed),
        currentAction: null,
        guard: null,
        drops: monster.drops,
        xp: monster.xp,
        alive: true,
      });
    } else if (node) {
      states.push({
        unitId: opponent.unitId,
        kind: "resource",
        type: opponent.type,
        side: "opponents",
        stats: { maxHealth: node.health, speed: 0, damage: 0, traits: [] },
        actions: [],
        acts: false,
        health: node.health,
        line: node.homeLine,
        chargeTimer: 0,
        currentAction: null,
        guard: null,
        drops: node.drops,
        xp: node.xp,
        alive: true,
      });
    } else {
      throw new Error(`Unknown opponent type ${opponent.type}`);
    }
  }

  const ids = new Set(states.map((s) => s.unitId));
  if (ids.size !== states.length) throw new Error("Unit ids must be unique within a battle");
  return states;
}

/**
 * The battle engine. Units take turns as their charge timers fill, until one
 * side is down, the resource nodes among the opponents included, or the time
 * limit is reached.
 *
 * Actions follow a declare, warmup, resolve lifecycle. During warmup, other
 * units keep acting.
 */
export class CombatEngine {
  private readonly rng: SeededRng;
  private readonly content: BattleContent;
  private readonly events: BattleEvent[] = [];
  private readonly states: UnitState[];
  private readonly byId: ReadonlyMap<string, UnitState>;
  private readonly participants: readonly ParticipantSnapshot[];
  private readonly dropped: Partial<Record<Material, number>> = {};
  private xp = 0;
  private clock = 0;

  // Lifecycle flags for the stepping API.
  private started = false;
  private completed = false;
  private finalResult: BattleResult | null = null;

  // Per-unit pending override. A new submission replaces any prior pending entry.
  // The engine consumes the pending override at the unit's next turn start.
  private readonly pendingOverrides = new Map<string, PlayerOverride>();

  // Every override the engine has used, in the order it used them.
  private readonly overrideLog: OverrideLogEntry[] = [];

  constructor(
    private readonly setup: BattleSetup,
    content: BattleContent = BATTLE_CONTENT,
  ) {
    if (setup.party.length === 0 || setup.opponents.length === 0) {
      throw new Error("A battle needs a party and at least one opponent");
    }
    if (!Number.isInteger(setup.timeLimitMs) || setup.timeLimitMs <= 0) {
      throw new Error("The time limit is a positive whole number of milliseconds");
    }
    this.content = content;
    this.rng = new SeededRng(setup.seed);
    this.states = buildStates(setup, content, this.rng);
    this.byId = new Map(this.states.map((s) => [s.unitId, s]));
    this.participants = this.states.map((s) => ({
      unitId: s.unitId,
      kind: s.kind,
      type: s.type,
      side: s.side,
      line: s.line,
      health: s.health,
      maxHealth: s.stats.maxHealth,
    }));
  }

  // ── Public stepping API ──────────────────────────────────────────

  /** True once `battle-end` has been emitted. */
  isComplete(): boolean {
    return this.completed;
  }

  /** Current simulation clock in milliseconds. 0 before the first step. */
  getCurrentSimTime(): number {
    return this.clock;
  }

  /**
   * The simulated time at which the next step's events happen: the next
   * unit's turn, or the time limit if that comes first.
   *
   * Before the first `step()`: 0 (the next step emits `battle-start`).
   * After `battle-end`: the current clock.
   */
  getNextEventTime(): number {
    if (!this.started) return 0;
    if (this.completed) return this.clock;
    const next = findNextUnit(this.states);
    return next ? Math.min(this.clock + next.chargeTimer, this.setup.timeLimitMs) : this.setup.timeLimitMs;
  }

  /**
   * Advance the simulation to the next moment something happens and return
   * the events emitted by this step (only the new ones).
   *
   * The first call emits `battle-start` at clock 0, with any line collapse
   * the starting lines need. Once `isComplete()` returns true, further calls
   * return an empty array.
   */
  step(): readonly BattleEvent[] {
    if (this.completed) return [];
    const startIdx = this.events.length;

    if (!this.started) {
      this.events.push({ kind: "battle-start", timestamp: 0, participants: this.participants, timeLimitMs: this.setup.timeLimitMs });
      this.started = true;
      this.collapseLines();
      return this.events.slice(startIdx);
    }

    const next = findNextUnit(this.states);
    if (!next || this.clock + next.chargeTimer >= this.setup.timeLimitMs) {
      this.clock = this.setup.timeLimitMs;
      this.finishAs("timeout");
      return this.events.slice(startIdx);
    }

    this.advanceClock(next.chargeTimer);
    this.resolveTurn(next);
    const result = this.checkTermination();
    if (result) this.finishAs(result);

    return this.events.slice(startIdx);
  }

  /** The battle's outcome. Call after `isComplete()` returns true. */
  getOutcome(): BattleOutcome {
    if (!this.completed || this.finalResult === null) {
      throw new Error("CombatEngine.getOutcome() called before the battle completed");
    }
    return {
      result: this.finalResult,
      endedAtMs: this.clock,
      units: this.states.map((s) => ({ unitId: s.unitId, health: s.health, alive: s.alive })),
      drops: { ...this.dropped },
      xp: this.xp,
      timeline: {
        schemaVersion: BATTLE_TIMELINE_SCHEMA_VERSION,
        seed: this.setup.seed,
        timeLimitMs: this.setup.timeLimitMs,
        participants: this.participants,
        overrideLog: [...this.overrideLog],
        events: [...this.events],
      },
    };
  }

  /**
   * End the battle as a retreat at `atSimTime`, between the current clock
   * and the next event: the adventure's retreat attempt succeeded. Returns
   * the `battle-end` event.
   */
  retreat(atSimTime: number): readonly BattleEvent[] {
    if (!this.started || this.completed) throw new Error("Only a battle in progress can be retreated from");
    if (!Number.isInteger(atSimTime) || atSimTime < this.clock || atSimTime > this.getNextEventTime()) {
      throw new Error(`A retreat at ${String(atSimTime)} is outside ${String(this.clock)} to ${String(this.getNextEventTime())}`);
    }
    const startIdx = this.events.length;
    this.advanceClock(atSimTime - this.clock);
    this.finishAs("retreat");
    return this.events.slice(startIdx);
  }

  // ── Player override input ────────────────────────────────────────

  /**
   * Queue an override for a party unit's next turn, replacing any pending
   * one. Submitted between steps, at any simulated time; consumed at the
   * unit's next turn start. A force-action whose ability is not in the unit's
   * list, or not usable then, is dropped silently and the list drives.
   */
  submitOverride(unitId: string, override: PlayerOverride): void {
    if (this.byId.get(unitId)?.kind !== "hero") {
      throw new Error(`Overrides are for heroes; ${unitId} is not one`);
    }
    this.pendingOverrides.set(unitId, override);
  }

  /** Discard the pending override, if any, for the unit. */
  cancelOverride(unitId: string): void {
    this.pendingOverrides.delete(unitId);
  }

  /** The pending override for a unit, if any. */
  getPendingOverride(unitId: string): PlayerOverride | undefined {
    return this.pendingOverrides.get(unitId);
  }

  // ── Internal lifecycle helpers ───────────────────────────────────

  private finishAs(result: BattleResult): void {
    this.events.push({ kind: "battle-end", timestamp: this.clock, result });
    this.completed = true;
    this.finalResult = result;
  }

  private advanceClock(delta: number): void {
    this.clock += delta;
    for (const s of this.states) {
      if (s.alive && s.acts) s.chargeTimer -= delta;
    }
  }

  private context(actor: UnitState): ActionContext {
    return {
      actor,
      allies: this.states.filter((s) => s.side === actor.side),
      opponents: this.states.filter((s) => s.side !== actor.side),
      clock: this.clock,
    };
  }

  private resolveTurn(state: UnitState): void {
    // A declared action at the end of its warmup resolves; the timer resets.
    if (state.currentAction !== null) {
      const action = state.currentAction;
      state.currentAction = null;
      this.resolveAction(state, action);
      state.chargeTimer = chargeMs(state.stats.speed);
      return;
    }

    this.events.push({ kind: "turn-start", timestamp: this.clock, unitId: state.unitId });
    const context = this.context(state);

    // A pending override is consumed before the list is consulted. If its
    // ability is usable it fires; otherwise it is dropped and the list drives.
    const pending = this.pendingOverrides.get(state.unitId);
    if (pending !== undefined) {
      this.pendingOverrides.delete(state.unitId);
      const forced = state.actions.find((a) => a.abilityId === pending.abilityId);
      const selection = forced ? selectForced(forced, context, this.rng) : undefined;
      if (selection) {
        this.overrideLog.push({ acceptedAtSimTime: this.clock, unitId: state.unitId, override: pending });
        this.events.push({ kind: "action-overridden", timestamp: this.clock, unitId: state.unitId, abilityId: selection.ability.abilityId });
        this.declareAction(state, selection);
        return;
      }
    }

    const selection = selectAction(state.actions, context, this.rng);
    if (!selection) {
      state.chargeTimer = chargeMs(state.stats.speed);
      return;
    }
    this.declareAction(state, selection);
  }

  /** Emit `action-declared`, then either start the warmup or resolve at once. */
  private declareAction(state: UnitState, { ability, target }: ActionSelection): void {
    const action: DeclaredAction = {
      abilityId: ability.abilityId,
      targetIds: [target.unitId],
      resolvesAt: this.clock + ability.warmupMs,
    };
    this.events.push({
      kind: "action-declared",
      timestamp: this.clock,
      unitId: state.unitId,
      abilityId: ability.abilityId,
      targetIds: action.targetIds,
      resolveTimestamp: action.resolvesAt,
    });

    if (ability.warmupMs > 0) {
      state.currentAction = action;
      state.chargeTimer = ability.warmupMs;
    } else {
      this.resolveAction(state, action);
      state.chargeTimer = chargeMs(state.stats.speed);
    }
  }

  /**
   * What the party's items add to this unit's blow with this ability
   * (decision 0070): for a hero, the addition of each tag the ability
   * carries, so a sword's is in a strike, forced or not, at a monster or at a
   * node, and in no shot. A monster's attack and a cart take none.
   */
  private partyAdds(state: UnitState, ability: AbilityDefinition): number {
    if (state.kind !== "hero") return 0;
    const adds = this.setup.partyAdds ?? {};
    return sumBy(ability.tags, (tag) => adds[tag] ?? 0);
  }

  private resolveAction(state: UnitState, action: DeclaredAction): void {
    const ability = this.content.abilities[action.abilityId];
    if (!ability) return;
    const effects: ResolvedEffect[] = [];

    for (const targetId of action.targetIds) {
      const target = this.byId.get(targetId);
      if (!target) continue;
      const effect = ability.effect;
      switch (effect.kind) {
        case "damage": {
          if (!target.alive) break;
          const guardian = this.guardianOf(target);
          const hit = guardian ?? target;
          const amount = state.stats.damage + this.partyAdds(state, ability);
          hit.health = Math.max(0, hit.health - amount);
          effects.push({
            kind: "damage",
            targetId: hit.unitId,
            amount,
            newHealth: hit.health,
            ...(guardian ? { guarding: target.unitId } : {}),
          });
          break;
        }
        case "guard":
          if (target.alive) {
            state.guard = { allyId: target.unitId, until: this.clock + effect.durationMs };
            effects.push({ kind: "guard", targetId: target.unitId, until: state.guard.until });
          }
          break;
        case "move-up": {
          const to = lineAhead(state.line);
          if (to) {
            effects.push({ kind: "move", unitId: state.unitId, from: state.line, to });
            state.line = to;
          }
          break;
        }
      }
    }

    this.events.push({
      kind: "action-resolved",
      timestamp: this.clock,
      unitId: state.unitId,
      abilityId: action.abilityId,
      targetIds: action.targetIds,
      effects,
    });

    this.checkDowns();
    this.collapseLines();
  }

  /** The living unit holding an unexpired guard over this one, the first by id if several do. */
  private guardianOf(unit: UnitState): UnitState | undefined {
    let best: UnitState | undefined;
    for (const s of this.states) {
      if (!s.alive || s === unit || s.side !== unit.side) continue;
      if (s.guard?.allyId !== unit.unitId || s.guard.until <= this.clock) continue;
      if (!best || s.unitId < best.unitId) best = s;
    }
    return best;
  }

  private checkDowns(): void {
    const fallen = this.states.filter((s) => s.alive && s.health <= 0);
    // Everyone who fell is down before anything drops, so a hero that fell with an enemy does not gather from it.
    for (const s of fallen) s.alive = false;
    for (const s of fallen) {
      this.events.push({ kind: "unit-down", timestamp: this.clock, unitId: s.unitId });
      if (s.side === "opponents") this.yieldOf(s);
    }
  }

  /**
   * What an enemy that just went down gives: its XP, and its drops, each
   * read at the highest level of its trait among the heroes standing. Who
   * hit it does not matter, a hero that is down does not count, and a trait
   * nobody standing carries drops nothing (decision 0058).
   */
  private yieldOf(enemy: UnitState): void {
    this.xp += enemy.xp;
    const standing = this.states.filter((s) => s.kind === "hero" && s.alive);
    const levelOf = (trait: GatheringTrait): number => Math.max(0, ...standing.map((s) => traitLevel(s.stats, trait)));
    for (const { material, amount } of rollDrops(this.setup.seed, enemy.unitId, enemy.drops, levelOf)) {
      this.dropped[material] = (this.dropped[material] ?? 0) + amount;
      this.events.push({ kind: "drop", timestamp: this.clock, unitId: enemy.unitId, material, amount });
    }
  }

  /** While a side has living units and none on its front line, all of them move up one line, as one event. */
  private collapseLines(): void {
    for (const side of ["party", "opponents"] as const satisfies readonly Side[]) {
      const living = this.states.filter((s) => s.side === side && s.alive);
      while (living.length > 0 && !living.some((s) => s.line === "front")) {
        const moves = living.map((s) => {
          const from = s.line;
          // Nobody is on the front line, so every living unit has a line ahead.
          s.line = lineAhead(from) ?? from;
          return { unitId: s.unitId, from, to: s.line };
        });
        this.events.push({ kind: "line-collapsed", timestamp: this.clock, side, moves });
      }
    }
  }

  private checkTermination(): BattleResult | null {
    // A cart standing does not keep a party whose heroes are all down (decision 0059).
    if (!this.states.some((s) => s.kind === "hero" && s.alive)) return "loss";
    if (!this.states.some((s) => s.side === "opponents" && s.alive)) return "win";
    return null;
  }
}

/**
 * Headless entry point: drives a battle to completion with no overrides. For
 * tests and any caller that wants the outcome without playback.
 *
 * Interactive play constructs `CombatEngine` directly and calls `step()`
 * paced by wall-clock time, with `submitOverride()` between steps.
 */
export function resolveBattle(setup: BattleSetup, content: BattleContent = BATTLE_CONTENT): BattleOutcome {
  const engine = new CombatEngine(setup, content);
  while (!engine.isComplete()) engine.step();
  return engine.getOutcome();
}
