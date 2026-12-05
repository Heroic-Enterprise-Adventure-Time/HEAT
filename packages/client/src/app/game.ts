import { computed, inject, Service, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import { Apollo } from 'apollo-angular';
import { constantCase, kebabCase } from 'es-toolkit';
import { catchError, combineLatest, firstValueFrom, from, map, type Observable, of, startWith, switchMap } from 'rxjs';

import {
  ADVENTURE_OUTCOMES,
  type AdventureEvent,
  type AdventureLogEntry,
  type AdventureOutcome,
  type AdventureTimeline,
  bonusChance,
  buildRefusal,
  cartCapacity,
  CRAFT_TIERS,
  craftable,
  craftingLevel,
  type CraftingTrait,
  craftRefusal,
  type CraftTier,
  currentMaterial,
  FACILITY_KINDS,
  type FacilityKind,
  hallCapacity,
  jobFacilityLevel,
  jobsPostedBy,
  knowsRecipe,
  location,
  type Material,
  materialName,
  MATERIALS,
  type MiniGame,
  must,
  nextLevel,
  type Recipe,
  type RecipeId,
  recipesOfferedBy,
  recruitCost,
  recruitRefusal,
  STAGE_ENDINGS,
  STAGE_KINDS,
  STARTING_LOCATION,
  TRAITS,
  UNIT_TYPES,
  type UnitType,
  UNLOCK_IDS,
  warehouseCapacity,
} from '@heat/engine';

import {
  type AdventureFieldsFragment,
  BuildFacilityDocument,
  type BuildFacilityMutation,
  type CampFieldsFragment,
  CraftRecipeDocument,
  type CraftRecipeMutation,
  DiscardAdventureDocument,
  HeroesSeenAtDocument,
  type HeroFieldsFragment,
  JoinGameDocument,
  MeDocument,
  type MeQuery,
  type OverrideInput,
  type RecentAdventureFieldsFragment,
  RecentAdventuresAtDocument,
  RecruitHeroDocument,
  type RecruitHeroMutation,
  ReplayDocument,
  type ReplayFieldsFragment,
  type ReplayQuery,
  ReplaysOfDocument,
  type ResultFieldsFragment,
  RetireHeroDocument,
  type RetireHeroMutation,
  type SeenHeroFieldsFragment,
  StartAdventureDocument,
  type StartAdventureMutation,
  SubmitAdventureDocument,
  type AdventureOutcome as WireAdventureOutcome,
  type CraftTier as WireCraftTier,
  type FacilityKind as WireFacilityKind,
  type Material as WireMaterial,
  type StageEnding as WireStageEnding,
  type StageKind as WireStageKind,
  type Trait as WireTrait,
  type UnitType as WireUnitType,
  type Unlock as WireUnlock,
} from './graphql/generated/graphql';
import { apiError, PREVIOUS, Refusal, type RefusalOf, type Route } from './hub';
import { Session } from './session';

/**
 * A view as the pages read it, derived from the fragment the operation
 * selects (`packages/client/src/app/graphql/*.graphql`, generated into
 * `graphql/generated/`): the same shape, with the engine's closed sets read
 * back from the schema's UPPER_CASE enum values into the engine's own
 * (`VILLAGER` is `villager`; docs/standards/graphql.md, rule 4). A unit
 * type, a material, a trait, a stage's kind and its ending, an unlock and a craft's tier are `string`, because a
 * value this client's engine lacks passes through (`engineValues`); a
 * facility kind and an outcome keep the engine's type, which the pages
 * switch on. Nothing past this file sees a wire value.
 */
type Engine<T> = T extends WireUnitType | WireMaterial | WireTrait | WireStageKind | WireStageEnding | WireUnlock | WireCraftTier
  ? string
  : T extends WireFacilityKind
    ? FacilityKind
    : T extends WireAdventureOutcome
      ? AdventureOutcome
      : T extends readonly (infer U)[]
        ? readonly Engine<U>[]
        : T extends object
          ? { readonly [K in keyof T]: Engine<T[K]> }
          : T;

export type HeroView = Engine<HeroFieldsFragment>;
/** Another player's hero seen at the location: its public fields only, never whose it is (decision 0029). */
export type SeenHeroView = Engine<SeenHeroFieldsFragment>;
export type CampView = Engine<CampFieldsFragment>;
/**
 * The player's one open adventure: its job and its party (Issue-115), and
 * the seed and the snapshot the client plays it from (Issue-15).
 */
export type AdventureView = Engine<AdventureFieldsFragment>;
/** What the hub's replay found and settlement wrote (Issue-114). */
export type AdventureResultView = Engine<ResultFieldsFragment>;
/** An adventure settled at a location in the last week, as the job board lists it: its public line, never whose it was (decision 0050). */
export type RecentAdventureView = Engine<RecentAdventureFieldsFragment>;
/** A settled adventure as a job's replays list it, with no timeline, which a list never asks for (decision 0053). */
export type ReplayView = Engine<ReplayFieldsFragment>;
type ReplayAdventure = NonNullable<ReplayQuery['adventure']>;
/**
 * Any settled adventure as its replay page shows it (Issue-290): the line a
 * list shows, its status, its whole result, and the stored timeline, the
 * engine's own, which the page plays with no engine (decision 0030).
 */
export type ReplayedView = Engine<Omit<ReplayAdventure, 'timeline'>> & { readonly timeline: AdventureTimeline | null };

type MePlayer = NonNullable<MeQuery['me']>;
/** The signed-in player: `camps`, `heroes` and `unlocks` are nulled only for another caller (graphql.md, rule 11), never for the player's own read. */
export type PlayerView = Engine<
  Omit<MePlayer, 'camps' | 'heroes' | 'unlocks'> & {
    readonly camps: readonly CampFieldsFragment[];
    readonly heroes: readonly HeroFieldsFragment[];
    readonly unlocks: readonly NonNullable<MePlayer['unlocks']>[number][];
  }
>;

/** The refusals each mutation can answer, by type, which the tables of the player's words are keyed by (angular.md, rule 6). */
export type RecruitRefusal = RefusalOf<RecruitHeroMutation['recruitHero']>;
export type BuildRefusal = RefusalOf<BuildFacilityMutation['buildFacility']>;
export type RetireRefusal = RefusalOf<RetireHeroMutation['retireHero']>;
export type StartRefusal = RefusalOf<StartAdventureMutation['startAdventure']>;
export type CraftRefusal = RefusalOf<CraftRecipeMutation['craftRecipe']>;

/**
 * An adventure just ended, kept until the player leaves its result: the
 * result the hub answered, or null when no deploy could verify it any more
 * and it was discarded.
 */
export interface SettledView {
  readonly adventure: AdventureView;
  readonly result: AdventureResultView | null;
}

/**
 * The engine's value behind a schema enum name, `VILLAGER` for `villager`,
 * looked up in a map built once per list. A name this client's engine lacks,
 * sent by a newer deploy before the `outdated` reload (decision 0030), passes
 * through in the engine's spelling rather than failing the whole read, as a
 * string did before the enums: the page shows it as content it does not know
 * (angular.md, rule 6).
 */
function engineValues<T extends string>(values: readonly T[]): (name: string) => T {
  const byName = new Map(values.map((value) => [constantCase(value), value]));
  return (name) => byName.get(name) ?? (kebabCase(name) as T);
}

/** An engine value's spelling on the wire: `heroes-hall` is `HEROES_HALL` (graphql.md, rule 4). */
type ConstantCase<S extends string> = Uppercase<S extends `${infer Head}-${infer Tail}` ? `${Head}_${ConstantCase<Tail>}` : S>;

/**
 * The schema's enum name of each engine value, `villager` as `VILLAGER`,
 * looked up in a map built once per list. The enum is built from the same
 * list (graphql.md, rule 4), so the names are its members: the compiler
 * checks that where a name is sent, against the generated input type. The
 * cast says what `constantCase` does, in the type's own terms.
 */
function wireNames<E extends string>(values: readonly E[]): (value: E) => ConstantCase<E> {
  const byValue = new Map(values.map((value) => [value, constantCase(value) as ConstantCase<E>]));
  return (value) => must(byValue.get(value), `${value} on the wire`);
}

const unitType = engineValues(UNIT_TYPES);
const materialValue = engineValues(MATERIALS);
/**
 * A resource's wire name as today's id: the previous deploy's hub, which
 * settles an adventure started before the rename (decision 0030), answers
 * `ORE` and `TIMBER`, and those are read as `copper-ore` and `pine-logs`
 * (decision 0068, Issue-471).
 */
const material = (name: string): Material => currentMaterial(materialValue(name));
const trait = engineValues(TRAITS);
const facilityKind = engineValues(FACILITY_KINDS);
const outcome = engineValues(ADVENTURE_OUTCOMES);
const stageKind = engineValues(STAGE_KINDS);
const stageEnding = engineValues(STAGE_ENDINGS);
const unlock = engineValues(UNLOCK_IDS);
const craftTier = engineValues(CRAFT_TIERS);
const wireUnitType = wireNames(UNIT_TYPES);
const wireFacilityKind = wireNames(FACILITY_KINDS);
const wireMaterial = wireNames(MATERIALS);
const materials = <T extends { readonly material: string }>(items: readonly T[]) => items.map((item) => ({ ...item, material: material(item.material) }));

function heroFromWire(hero: HeroFieldsFragment): HeroView {
  return { ...hero, unitType: unitType(hero.unitType) };
}

function seenHeroFromWire(hero: SeenHeroFieldsFragment): SeenHeroView {
  return { ...hero, unitType: unitType(hero.unitType) };
}

function campFromWire(camp: CampFieldsFragment): CampView {
  return {
    ...camp,
    holdings: materials(camp.holdings),
    facilities: camp.facilities.map((f) => ({ ...f, kind: facilityKind(f.kind) })),
  };
}

function adventureFromWire(adventure: AdventureFieldsFragment): AdventureView {
  return {
    ...adventure,
    caravan: adventure.caravan ? { ...adventure.caravan, cargo: materials(adventure.caravan.cargo) } : null,
    snapshot: {
      ...adventure.snapshot,
      items: materials(adventure.snapshot.items),
      heroes: adventure.snapshot.heroes.map((h) => ({ ...h, unitType: unitType(h.unitType), stats: { ...h.stats, traits: h.stats.traits.map((t) => ({ ...t, trait: trait(t.trait) })) } })),
    },
  };
}

function resultFromWire(result: ResultFieldsFragment): AdventureResultView {
  return {
    ...result,
    outcome: outcome(result.outcome),
    stages: result.stages.map((s) => ({ ...s, kind: stageKind(s.kind), ended: stageEnding(s.ended) })),
    rewards: materials(result.rewards),
    credited: materials(result.credited),
    lost: materials(result.lost),
    delivered: materials(result.delivered),
    deliveryLost: materials(result.deliveryLost),
  };
}

function recentFromWire(recent: RecentAdventureFieldsFragment): RecentAdventureView {
  return { ...recent, outcome: outcome(recent.outcome), party: recent.party.map((h) => ({ ...h, unitType: unitType(h.unitType) })) };
}

function replaySnapshotFromWire(snapshot: ReplayFieldsFragment['snapshot']): ReplayView['snapshot'] {
  return { ...snapshot, items: materials(snapshot.items), heroes: snapshot.heroes.map((h) => ({ ...h, unitType: unitType(h.unitType) })) };
}

function replayFromWire(replay: ReplayFieldsFragment): ReplayView {
  return {
    ...replay,
    result: replay.result ? { ...replay.result, outcome: outcome(replay.result.outcome) } : null,
    snapshot: replaySnapshotFromWire(replay.snapshot),
  };
}

function replayedFromWire(replayed: ReplayAdventure): ReplayedView {
  return {
    ...replayed,
    snapshot: replaySnapshotFromWire(replayed.snapshot),
    // The page's whole result, mapped once: the fragment's part of it is in ResultFields too.
    result: replayed.result ? resultFromWire(replayed.result) : null,
    // The JSON scalar carries the engine's own AdventureTimeline, which the hub's replay wrote (decision 0030).
    timeline: renamedTimeline((replayed.timeline as AdventureTimeline | null | undefined) ?? null),
  };
}

/**
 * A stored timeline with each drop under today's id: one written before the
 * rename says `ore` and `timber` in its `drop` and `stage-end` events, and
 * is played as written but for those (decision 0068, Issue-471).
 */
function renamedTimeline(timeline: AdventureTimeline | null): AdventureTimeline | null {
  if (!timeline) return null;
  const renamed = (event: AdventureEvent): AdventureEvent => {
    switch (event.kind) {
      case 'drop':
        return { ...event, material: currentMaterial(event.material) };
      case 'stage-end':
        return { ...event, drops: event.drops.map((d) => ({ ...d, material: currentMaterial(d.material) })) };
      default:
        return event;
    }
  };
  return { ...timeline, events: timeline.events.map(renamed) };
}

function playerFromWire(player: MePlayer): PlayerView {
  return {
    ...player,
    camps: (player.camps ?? []).map(campFromWire),
    heroes: (player.heroes ?? []).map(heroFromWire),
    openAdventure: player.openAdventure ? adventureFromWire(player.openAdventure) : null,
    unlocks: (player.unlocks ?? []).map((held) => ({ ...held, unlock: unlock(held.unlock) })),
  };
}

/**
 * A mutation's result union as the client selects it: the type's name, the
 * success's fields when the mutation did its work, and the refusal's
 * message otherwise (graphql.md, rule 6).
 */
interface Answer {
  readonly __typename: string;
  readonly message?: string;
}

/** The success member, or the refusal thrown as a `Refusal` named by its type, for the panel that asked to show. */
function answered<A extends Answer, S extends A['__typename']>(answer: A, success: S): Extract<A, { readonly __typename: S }> {
  if (answer.__typename === success) return answer as Extract<A, { readonly __typename: S }>;
  throw new Refusal(answer.__typename, answer.message ?? answer.__typename);
}

/** The player's query as it last answered: what Apollo's result carries, or the join's failure in its place. */
interface Loaded {
  readonly data: MeQuery | undefined;
  readonly loading: boolean;
  readonly error: unknown;
}

/** What a caravan's start sends beside its party: what it carries, each resource once, and the heroes who stay at the destination: those of the party, and the riders, who are not of it (Issue-391). */
export interface CaravanStart {
  readonly cargo: readonly { readonly material: Material; readonly amount: number }[];
  readonly staying: readonly string[];
}

/** A unit type the hall recruits, its price to the camp, and why it cannot be had now, or null when it can. */
export interface RecruitOffer {
  readonly unitType: UnitType;
  /** Each resource of the price beside the camp's balance of it; empty for the free villager. */
  readonly cost: readonly { readonly material: string; readonly amount: number; readonly balance: number }[];
  readonly reason: string | null;
}

/**
 * The next level of a facility the camp can build, what it gives, its cost
 * beside the camp's balance, and why it cannot be built now, or null when it
 * can (Issue-93).
 */
export interface UpgradeOffer {
  readonly kind: FacilityKind;
  readonly level: number;
  /** What the level changes, in words, where it changes a number or posts a job; null for a facility's first level. */
  readonly gives: string | null;
  readonly cost: readonly { readonly material: string; readonly amount: number; readonly balance: number }[];
  readonly reason: string | null;
}

/**
 * What a level beyond the first gives, in the panel's words: the hall's and
 * the warehouse's room, the caravan hub's cart (decision 0059), and the jobs
 * the level posts (Issue-357); null for a first level, which the facility's
 * description tells.
 */
function levelGives(at: string, kind: FacilityKind, level: number): string | null {
  if (level <= 1) return null;
  if (kind === 'heroes-hall') return `Holds ${hallCapacity(level)} heroes.`;
  if (kind === 'warehouse') return `Holds ${warehouseCapacity(level)} of each resource.`;
  if (kind === 'caravan-hub') return `The cart carries ${cartCapacity(level)} in all.`;
  const posted = jobsPostedBy(at, kind).filter((job) => jobFacilityLevel(job) === level);
  return posted.length === 0 ? null : `Posts a new job: ${posted.map((job) => job.name).join(' and ')}.`;
}

/**
 * What a full hall says, every time and not by a lesson, which teaches once
 * (Issue-458): retiring a hero, dead or living, is what frees a slot. The
 * engine's reason below and the hall's words for the hub's refusal both say
 * it, so it is written once.
 */
export const HALL_FULL_WORDS = 'The hall is full. Retire a hero to free a slot.';

/** Why the hall cannot recruit a unit type now, in the player's words, or null when it can. */
function recruitReason(refusal: ReturnType<typeof recruitRefusal>): string | null {
  if (!refusal) return null;
  switch (refusal.code) {
    case 'HALL_LEVEL':
      return `Needs a level ${refusal.hallLevel} hall.`;
    case 'HALL_FULL':
      return HALL_FULL_WORDS;
    case 'INSUFFICIENT_RESOURCES':
      return `Not enough ${refusal.short.map((s) => materialName(s.material)).join(' or ')}.`;
  }
}

/**
 * The next level of one of a camp's own facilities, by the hub's rules
 * (`buildRefusal`, which the hub checks too), or null at its highest.
 */
export function upgradeOffer(camp: CampView, kind: FacilityKind): UpgradeOffer | null {
  const levels = Object.fromEntries(camp.facilities.map((f) => [f.kind, f.level]));
  const next = nextLevel(kind, levels[kind] ?? 0);
  if (!next) return null;
  const cost = next.cost.map(({ material, amount }) => ({
    material,
    amount,
    balance: camp.holdings.find((h) => h.material === material)?.balance ?? 0,
  }));
  const gives = levelGives(camp.location, kind, next.level);
  const refusal = buildRefusal({ levels, holdings: camp.holdings }, kind);
  const reason =
    refusal?.code === 'INSUFFICIENT_RESOURCES' ? `Not enough ${refusal.short.map((s) => materialName(s.material)).join(' or ')}.` : (refusal?.message ?? null);
  return { kind, level: next.level, gives, cost, reason };
}

/**
 * A hero at the camp who can craft a recipe, their level in its trait, and
 * what a tier of the recipe's mini game buys at that level: the rolls in 100
 * on which each one crafted wins one more (Issue-491), or is made as the
 * recipe's upgraded output where it has one (Issue-492).
 */
export interface Crafter {
  readonly hero: HeroView;
  readonly level: number;
  readonly odds: Readonly<Record<CraftTier, number>>;
}

/**
 * A recipe a facility of the camp offers (Issue-490): what one of it takes
 * beside the camp's balance, what it makes beside the room the warehouse has
 * left, who at the camp can craft it, the most the camp can craft at once
 * now, why it cannot craft even one, or null when it can, and the mini game
 * of its kind of craft (Issue-491).
 */
export interface RecipeOffer {
  readonly id: RecipeId;
  readonly name: string;
  readonly takes: readonly { readonly material: Material; readonly amount: number; readonly balance: number }[];
  readonly makes: { readonly material: Material; readonly amount: number; readonly room: number };
  /**
   * What one crafted is made as when its roll is won, in place of what the
   * recipe makes and in the same amount, beside the room the warehouse has
   * left for it; null for a recipe whose roll wins one more (Issue-492).
   */
  readonly upgraded: { readonly material: Material; readonly room: number } | null;
  /** The crafting trait the recipe needs of its hero, and at what level. */
  readonly trait: CraftingTrait;
  readonly traitLevel: number;
  /** The heroes at the camp who can craft it, the best at its trait first. */
  readonly crafters: readonly Crafter[];
  /** What the count stops at: the facility's batch, what the stock pays for and what the warehouse has room for (`craftable`). */
  readonly most: number;
  readonly reason: string | null;
  readonly game: MiniGame;
}

/**
 * A craft made, as the hub answered it: what went into the warehouse, the
 * tier the hub played the log to, how much of what was made its rolls added,
 * and how much more they won that the warehouse had no room for (Issue-491).
 * Of a recipe with an upgraded output, `made` is what was made as the recipe
 * names it, which may be none, `upgraded` what the rolls made the upgraded
 * output, null where they made none, `bonus` that same amount, and `lost`
 * what the rolls won that was made standard for want of room (Issue-492).
 */
export type CraftView = Engine<Extract<NonNullable<CraftRecipeMutation['craftRecipe']>, { readonly __typename: 'CraftRecipeSuccess' }>['craft']>;

/** The heroes who can craft the recipe, the best at its trait first; among equals, in the camp's order. */
function craftersOf(recipe: Recipe, heroes: readonly HeroView[]): Crafter[] {
  return heroes
    .map((hero) => ({ hero, level: craftingLevel(hero.unitType as UnitType, recipe) }))
    .filter((crafter) => crafter.level > 0)
    .map(({ hero, level }) => ({
      hero,
      level,
      odds: { standard: bonusChance(recipe, level, 'standard'), good: bonusChance(recipe, level, 'good'), perfect: bonusChance(recipe, level, 'perfect') },
    }))
    .sort((a, b) => b.level - a.level);
}

/**
 * The recipes one of a camp's facilities offers a player who holds these
 * unlocks, each as the panel shows it, by the hub's rules (`craftRefusal`
 * and `craftingLevel`, which the hub checks too). The heroes are the ones
 * free to craft: alive, at the camp and on no adventure. The reason is the
 * hub's order: the facility's level, then the hero, then the stock and the
 * room.
 */
export function recipeOffers(camp: CampView, kind: FacilityKind, heroes: readonly HeroView[], unlocks: ReadonlySet<string>): RecipeOffer[] {
  const building = { levels: Object.fromEntries(camp.facilities.map((f) => [f.kind, f.level])), holdings: camp.holdings };
  const balance = (material: Material) => camp.holdings.find((h) => h.material === material)?.balance ?? 0;
  const room = (material: Material) => Math.max(0, camp.resourceCapacity - balance(material));
  return recipesOfferedBy(kind)
    .filter((recipe) => knowsRecipe(unlocks, recipe))
    .map((recipe) => {
      const crafters = craftersOf(recipe, heroes);
      const refusal = craftRefusal(building, recipe, 1);
      const nobody = crafters.length === 0 ? `No hero here knows ${recipe.trait} at level ${recipe.traitLevel}.` : null;
      return {
        id: recipe.id,
        name: recipe.name,
        takes: recipe.takes.map(({ material, amount }) => ({ material, amount, balance: balance(material) })),
        makes: { ...recipe.makes, room: room(recipe.makes.material) },
        upgraded: recipe.upgraded === undefined ? null : { material: recipe.upgraded, room: room(recipe.upgraded) },
        trait: recipe.trait,
        traitLevel: recipe.traitLevel,
        crafters,
        most: craftable(building, recipe),
        reason: refusal?.code === 'REQUIRES' ? refusal.message : (nobody ?? refusal?.message ?? null),
        game: recipe.game,
      };
    });
}

/**
 * The signed-in player's game: their camps, their heroes and the open
 * adventure, watched through Apollo from the moment they sign in, and what
 * they can do yet: recruit a hero, retire one, build a facility, craft a
 * recipe and start a job from the job board. Joining comes first, because the profile is made
 * on first sign-in (joinGame, Issue-81), and the player's query follows it.
 * Beside them, a few of other players' heroes seen at the camp's location,
 * read again when the player signs in or changes camps, not after each
 * change of their own, so the passers-by do not shuffle on every recruit.
 *
 * Every mutation sends one input object and answers a result union; a
 * refusal is a member of the union, thrown here as a `Refusal` named by its
 * type for the panel to show in place (graphql.md, rules 5 and 6), and the
 * player's query is read again either way, since a refusal means the view
 * was stale. The in-flight state of an action belongs to the control that
 * started it, beside the refusal it shows (angular.md, rule 6).
 */
@Service()
export class Game {
  private readonly apollo = inject(Apollo);
  private readonly session = inject(Session);

  /** The player's query, run once signed in and joined, and read again after every mutation. */
  private readonly me = this.apollo.watchQuery({ query: MeDocument, fetchPolicy: 'network-only' });
  private readonly loaded = toSignal(
    toObservable(this.session.user).pipe(
      switchMap((user): Observable<Loaded | null> =>
        user
          ? from(this.join()).pipe(
              switchMap(() => this.me.valueChanges),
              map((result): Loaded => ({ data: result.dataState === 'complete' ? result.data : undefined, loading: result.loading, error: result.error })),
              catchError((e: unknown) => of<Loaded>({ data: undefined, loading: false, error: e })),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );

  /** The camp on screen; the header bar's select changes it. */
  readonly location = signal(STARTING_LOCATION);
  /** The player as the hub last answered, or null before the first read and while nobody is signed in. */
  readonly player = computed(() => {
    const me = this.loaded()?.data?.me;
    return me ? playerFromWire(me) : null;
  });
  /** Whether the player's query is in flight, at sign-in or after a mutation. */
  readonly loading = computed(() => this.loaded()?.loading ?? false);
  /** Why the player could not be read, in the hub's words, or null. */
  readonly error = computed(() => {
    const e = this.loaded()?.error;
    return e === undefined ? null : apiError(e).message;
  });

  readonly camp = computed(() => this.player()?.camps.find((c) => c.location === this.location()) ?? null);
  /** The heroes the camp shows: the living and the dead, not the retired. */
  readonly heroesHere = computed(() =>
    (this.player()?.heroes ?? []).filter((h) => h.location === this.location() && h.status !== 'RETIRED'),
  );
  /** The camp's living heroes, the ones a party is picked from. */
  readonly livingHere = computed(() => this.heroesHere().filter((h) => h.status === 'ALIVE'));
  /** The player's one open adventure, or null. */
  readonly adventure = computed(() => this.player()?.openAdventure ?? null);
  /**
   * The heroes on their way to the camp on screen, those of the open
   * caravan who stay there: each holds a slot in its hall from the start
   * until the caravan ends (game.md, "The heroes hall"), so the hall's count
   * includes them while its roster, which lists the heroes at the camp, does
   * not.
   */
  readonly onTheWay = computed(() => {
    const caravan = this.adventure()?.caravan;
    if (caravan?.destination !== this.location()) return [];
    const staying = new Set(caravan.staying);
    return (this.player()?.heroes ?? []).filter((h) => staying.has(h.id));
  });
  /** The adventure just ended, while its result is on screen; the page does not reload under it (`Updates`). */
  readonly settled = signal<SettledView | null>(null);
  /**
   * Whether a craft's mini game is being played or its result is on screen,
   * as its page says: the page does not reload under it (`Updates`), since a
   * play begun on one version is refused by the next (decision 0030).
   */
  readonly crafting = signal(false);
  /** The camp's retired heroes, who stay on the record (game.md, "The heroes hall"). */
  readonly retiredHere = computed(() =>
    (this.player()?.heroes ?? []).filter((h) => h.location === this.location() && h.status === 'RETIRED'),
  );
  /**
   * A few of other players' heroes seen at the camp's location, who walk
   * about it for flavor: read when the player signs in or changes camps,
   * and empty while the read is under way. The sample is flavor: if it
   * cannot be read, the camp shows no passers-by and says nothing.
   */
  private readonly seen = toSignal(
    combineLatest([toObservable(this.session.user), toObservable(this.location)]).pipe(
      switchMap(([user, at]) =>
        user
          ? this.apollo.query({ query: HeroesSeenAtDocument, variables: { location: at }, fetchPolicy: 'network-only' }).pipe(
              map((result) => result.data?.heroesSeenAt ?? []),
              catchError(() => of([])),
              startWith([]),
            )
          : of([]),
      ),
    ),
    { initialValue: [] },
  );
  readonly seenHere = computed(() => this.seen().map(seenHeroFromWire));
  /**
   * What the hall offers: each unit type on the location's list, its price
   * to this camp beside the camp's balance, and why it cannot be had now,
   * by the engine's rule (`recruitRefusal`, which the hub checks too).
   */
  readonly recruits = computed((): readonly RecruitOffer[] => {
    const camp = this.camp();
    const at = location(this.location());
    if (!camp || !at) return [];
    return at.recruits.map((recruit) => {
      const cost = recruitCost(recruit, camp.livingHeroes).map(({ material, amount }) => ({
        material,
        amount,
        balance: camp.holdings.find((h) => h.material === material)?.balance ?? 0,
      }));
      return { unitType: recruit.unitType, cost, reason: recruitReason(recruitRefusal(camp, recruit)) };
    });
  });

  /**
   * Whether the camp on screen, with nobody alive, is offered no hero for
   * nothing: true where the location recruits no villager, as at Highcrag,
   * whose first hero comes by caravan (decision 0059). The engine's own rule,
   * `recruitCost` with no hero alive, read over the location's list.
   */
  readonly noFreeRecruit = computed(() => {
    const at = location(this.location());
    return !!at && !at.recruits.some((recruit) => recruitCost(recruit, 0).length === 0);
  });

  /** The next level of one of the camp on screen's own facilities, or null at its highest (`upgradeOffer`). */
  upgrade(kind: FacilityKind): UpgradeOffer | null {
    const camp = this.camp();
    return camp && upgradeOffer(camp, kind);
  }

  /**
   * The camp's living heroes who are on no adventure, the ones a craft is
   * given to: the open adventure's party and its riders are away until it
   * ends, and the hub refuses them with HeroAdventuring.
   */
  readonly freeHere = computed(() => {
    const open = this.adventure();
    const away = new Set([...(open?.snapshot.heroes ?? []), ...(open?.caravan?.riders ?? [])].map((h) => h.heroId));
    return this.livingHere().filter((h) => !away.has(h.id));
  });

  /** The recipes one of the camp on screen's facilities offers the player, or none before the camp is read (`recipeOffers`). */
  recipes(kind: FacilityKind): readonly RecipeOffer[] {
    const camp = this.camp();
    return camp ? recipeOffers(camp, kind, this.freeHere(), new Set((this.player()?.unlocks ?? []).map((held) => held.unlock))) : [];
  }

  /**
   * Recruits a hero of the unit type at the camp on screen, with a fresh
   * request id; the hub draws its name and look, and debits its cost. Answers the new hero, or
   * throws the hub's refusal, a `Refusal` named by its type, for the hall to
   * show in place. The player is read again either way, since a refusal
   * such as `HallFull` means the view was stale.
   */
  async recruit(unitType: UnitType): Promise<HeroView> {
    try {
      const input = { location: this.location(), unitType: wireUnitType(unitType), requestId: crypto.randomUUID() };
      const data = await this.mutate(RecruitHeroDocument, { input });
      return heroFromWire(answered(must(data.recruitHero, 'recruitHero'), 'RecruitHeroSuccess').hero);
    } finally {
      await this.reload();
    }
  }

  /**
   * Builds the facility's next level at the camp on screen. Answers when it
   * is built, or throws the hub's refusal, a `Refusal` named by its type, for
   * the panel to show in place. The player is read again either way, since
   * a refusal means the view was stale.
   */
  async build(kind: FacilityKind, level: number): Promise<void> {
    try {
      const input = { location: this.location(), kind: wireFacilityKind(kind), level };
      const data = await this.mutate(BuildFacilityDocument, { input });
      answered(must(data.buildFacility, 'buildFacility'), 'BuildFacilitySuccess');
    } finally {
      await this.reload();
    }
  }

  /**
   * Crafts a batch of a recipe at the camp on screen, by one of its heroes.
   * The request's id is the caller's, a UUID in lower case, because it seeds
   * the recipe's mini game: the page plays the game the id seeds and sends
   * the log of what the player did, which the hub plays again to the tier;
   * an empty log is a craft nobody played. The same id and log sent again
   * are answered with the craft already made. Answers the craft, or throws
   * the hub's refusal, a `Refusal` named by its type, for the game's page to
   * show in place. The player is read again either way, since a refusal
   * means the view was stale.
   */
  async craft(recipe: RecipeId, heroId: string, count: number, requestId: string, inputLog: readonly number[]): Promise<CraftView> {
    try {
      const input = { requestId, location: this.location(), recipe, heroId, count, inputLog: [...inputLog] };
      const data = await this.mutate(CraftRecipeDocument, { input });
      const { craft } = answered(must(data.craftRecipe, 'craftRecipe'), 'CraftRecipeSuccess');
      const reward = (wire: typeof craft.made) => ({ ...wire, material: material(wire.material) });
      return { ...craft, made: reward(craft.made), upgraded: craft.upgraded && reward(craft.upgraded), tier: craftTier(craft.tier) };
    } finally {
      await this.reload();
    }
  }

  /**
   * Retires a hero, alive or dead: permanent. Answers the hero as retired,
   * or throws the hub's refusal, a `Refusal` named by its type, for the
   * card to show in place. The player is read again either way.
   */
  async retire(heroId: string): Promise<HeroView> {
    try {
      const data = await this.mutate(RetireHeroDocument, { input: { heroId } });
      return heroFromWire(answered(must(data.retireHero, 'retireHero'), 'RetireHeroSuccess').hero);
    } finally {
      await this.reload();
    }
  }

  /**
   * Starts a job the location posts with a party of the player's heroes
   * there, and for a caravan its cargo and who stays at the destination, of
   * the party or riding along (decision 0059, amended by Issue-391); a job
   * that delivers nothing sends neither. And the items the party takes, each
   * once with how many of it (decision 0070, Issue-493); none by default.
   * Answers the open adventure, or throws the hub's refusal, a `Refusal`
   * named by its type, for the job's page to show in place. The player is
   * read again either way, since a refusal such as `AdventureOpen` means the
   * view was stale.
   */
  async startAdventure(location: string, jobId: string, heroIds: readonly string[], caravan?: CaravanStart, items: CaravanStart['cargo'] = []): Promise<AdventureView> {
    try {
      // One request id per start, which becomes the adventure's id: a repeat of this request answers the adventure it started.
      const input = {
        requestId: crypto.randomUUID(),
        location,
        jobId,
        heroIds,
        cargo: (caravan?.cargo ?? []).map((c) => ({ material: wireMaterial(c.material), amount: c.amount })),
        staying: caravan?.staying ?? [],
        items: items.map((i) => ({ material: wireMaterial(i.material), amount: i.amount })),
      };
      const data = await this.mutate(StartAdventureDocument, { input });
      return adventureFromWire(answered(must(data.startAdventure, 'startAdventure'), 'StartAdventureSuccess').adventure);
    } finally {
      await this.reload();
    }
  }

  /**
   * Submits the adventure's override log and keeps what the hub answered in
   * `settled`, then reads the player again. An adventure another deploy
   * issued is refused with EngineUpdated, and goes to the deploy before,
   * `/previous/graphql`; refused there too, no deploy can verify it, so
   * it is discarded and the result is null (decision 0030). Refused with
   * AdventureDiscarded, it was discarded already, and it settles the same
   * way, so the page says so instead of leaving for the camp. Any other
   * refusal or failure is thrown, and the log stays saved for another try.
   * The player is read again either way, since a refusal means the view
   * was stale.
   */
  async submitAdventure(adventure: AdventureView, log: readonly AdventureLogEntry[]): Promise<void> {
    try {
      const input = { adventureId: adventure.id, overrides: log.map(overrideInput) };
      const submit = async (route: Route) => must((await this.mutate(SubmitAdventureDocument, { input }, route)).submitAdventure, 'submitAdventure');
      let result: AdventureResultView | null = null;
      let answer = await submit('current');
      if (answer.__typename === 'EngineUpdated') answer = await submit(PREVIOUS);
      if (answer.__typename === 'EngineUpdated') {
        const data = await this.mutate(DiscardAdventureDocument, { input: { adventureId: adventure.id } });
        answered(must(data.discardAdventure, 'discardAdventure'), 'DiscardAdventureSuccess');
      } else if (answer.__typename !== 'AdventureDiscarded') {
        result = resultFromWire(must(answered(answer, 'SubmitAdventureSuccess').adventure.result, 'the settled result'));
      }
      this.settled.set({ adventure, result });
    } finally {
      await this.reload();
    }
  }

  /**
   * The adventures most recently settled at the location, newest first, for
   * the job board (decision 0050). Read when the panel opens and not after
   * each mutation, so the list stays put while the player acts (Issue-290).
   */
  async recentAdventuresAt(at: string): Promise<readonly RecentAdventureView[]> {
    const data = await this.read(RecentAdventuresAtDocument, { location: at });
    return (data?.recentAdventuresAt ?? []).map(recentFromWire);
  }

  /** The job's most recent replays, newest first, every outcome, read when its page opens (decision 0053). */
  async replaysOf(jobId: string): Promise<readonly ReplayView[]> {
    const data = await this.read(ReplaysOfDocument, { job: jobId });
    return (data?.replaysOf ?? []).map(replayFromWire);
  }

  /** An adventure with its timeline, for its replay page; null when the hub answers none, an id unknown or another player's open one. */
  async replay(adventureId: string): Promise<ReplayedView | null> {
    // A settled timeline never changes and can be large, so it is neither kept in the cache nor normalized into it.
    const data = await this.read(ReplayDocument, { id: adventureId }, 'no-cache');
    return data?.adventure ? replayedFromWire(data.adventure) : null;
  }

  /** Makes the player's profile if they have none; called before the player is read, after every sign-in. */
  private async join(): Promise<void> {
    const data = await this.mutate(JoinGameDocument, {});
    answered(must(data.joinGame, 'joinGame'), 'JoinGameSuccess');
  }

  /**
   * One query read afresh from the hub, never from the cache, answering its
   * data or throwing what Apollo threw as an `ApiError`; `no-cache` also
   * keeps the answer out of the cache.
   */
  private async read<TData, TVariables extends OperationVariables>(
    query: TypedDocumentNode<TData, TVariables>,
    variables: TVariables,
    fetchPolicy: 'network-only' | 'no-cache' = 'network-only',
  ): Promise<TData | undefined> {
    try {
      return (await firstValueFrom(this.apollo.query({ query, variables, fetchPolicy }))).data;
    } catch (e) {
      throw apiError(e);
    }
  }

  /** One mutation, on the current deploy or the previous one, answering its data or throwing what Apollo threw as an `ApiError`. */
  private async mutate<TData, TVariables extends OperationVariables>(
    mutation: TypedDocumentNode<TData, TVariables>,
    variables: TVariables,
    route: Route = 'current',
  ): Promise<TData> {
    let data;
    try {
      ({ data } = await firstValueFrom(this.apollo.mutate({ mutation, variables, context: { route } })));
    } catch (e) {
      throw apiError(e);
    }
    return must(data, 'the mutation’s data');
  }

  /**
   * Reads the player again, after a mutation and where a page asks for it. A
   * failed read leaves the view as it was, since a mutation's own answer is
   * what matters, and `error` says why; the result of a run offers the read
   * again, because what the run unlocked is told from it (Issue-352).
   */
  async reload(): Promise<void> {
    await this.me.refetch().catch(() => undefined);
  }
}

/** The engine's log entry as the hub's flat `OverrideInput`. */
export function overrideInput(entry: AdventureLogEntry): OverrideInput {
  return entry.kind === 'unit'
    ? { kind: 'UNIT', acceptedAtSimTime: entry.acceptedAtSimTime, unitId: entry.unitId, abilityId: entry.override.abilityId }
    : { kind: 'PARTY', acceptedAtSimTime: entry.acceptedAtSimTime, order: entry.order === 'retreat' ? 'RETREAT' : 'PRESS_ON' };
}
