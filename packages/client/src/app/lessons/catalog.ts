import { buildRefusal, FACILITIES, type FacilityKind, type Job, jobsPostedBy, location, LOCATIONS, type Recruit, recruitCost, recruitRefusal } from '@heat/engine';

import type { Field } from '../adventure/field';
import { lockedWords } from '../camp/panels/job-words';
import { LAYOUTS } from '../camp/scene/layout';
import type { CampView, PlayerView } from '../game';
import type { LessonMarks } from './lesson-record';
import { TARGET, type TargetKey } from './target-key';

/**
 * The lessons (Issue-451; decision 0066): one closed list, in the order the
 * Handbook shows them, which is also the order of priority among those that
 * are relevant (Issue-452). A lesson is accomplished by doing the thing, so
 * each says which of the page's events does it, and how the player's own
 * data shows it was done before, in another browser or before the lessons
 * existed. Each also says when it prompts, and then what the page says and
 * where it points (`prompt`). Six are the camp's, and three the battle's,
 * which joined a catalog that players already had a record against
 * (Issue-453): a lesson's marks are kept by its id, so nobody's record
 * changed.
 */

/**
 * What the page saw succeed. A camp's action is reported as the hub answered
 * it and never at the click; a battle's control as the run took it, since
 * the run is the page's own and nothing of it reaches the hub until the end.
 */
export type LessonEvent =
  /** A hero was recruited, of this unit type. */
  | { readonly kind: 'recruit'; readonly unitType: string }
  /** An adventure started, on a job this facility of the camp posts, or the job board's where it names none. */
  | { readonly kind: 'start'; readonly facility: FacilityKind | undefined }
  /** A facility or its next level was built. */
  | { readonly kind: 'build' }
  /** A hero was retired. */
  | { readonly kind: 'retire' }
  /** A battle was paused, resumed or set to a speed, the run's or a replay's. */
  | { readonly kind: 'playback' }
  /** A hero's next action was forced. */
  | { readonly kind: 'force' }
  /** The party was ordered to retreat. */
  | { readonly kind: 'retreat' };

/** The player as the lessons' tests read them: what `Game` holds of the player's heroes, camps, unlocks and open adventure. */
type LessonPlayer = Pick<PlayerView, 'heroes' | 'camps' | 'unlocks' | 'openAdventure'>;

/** The battle as the lessons read it: the field of the run being played, as its controls show it (`field.ts`). */
export type LessonBattle = Pick<Field, 'stageKind' | 'timeLimitMs' | 'outcome' | 'order' | 'party'>;

/**
 * Where a lesson can prompt, which the page that shows the line provides
 * (Issue-453): the camp on screen at a camp, or the battle being played on
 * the adventure's page, and null for the one it is not. A camp's lesson
 * reads the camp and a battle's the battle, since that is where their
 * targets are, so on each page only its own lessons can be relevant.
 */
export interface LessonPlace {
  readonly camp: CampView | null;
  readonly battle: LessonBattle | null;
}

/** What a lesson's "relevant when" reads (Issue-452): the player, and the place the page provides. */
export interface LessonView extends LessonPlace {
  readonly player: LessonPlayer;
}

/**
 * How little of a hero's health is left when it is badly hurt, as a share
 * of its most (Issue-453): at a third or less the party is in trouble, and a
 * retreat is the right order. At a half the prompt would come in fights a
 * party wins, and a retreat costs the job's pay (`docs/design/battle.md`,
 * "Retreat").
 */
export const BADLY_HURT_SHARE = 1 / 3;

/** A view whose camp is read, which every lesson of the camp needs. */
type CampLessonView = Pick<LessonView, 'player'> & { readonly camp: CampView };

/**
 * What a lesson shows while it prompts: its one line, and its trail of
 * targets, the nearest first. The page marks the furthest of them that is on
 * it and can be pressed (`LessonPointer`).
 */
export interface LessonPrompt {
  readonly line: string;
  readonly trail: readonly TargetKey[];
}

interface Lesson {
  readonly id: string;
  /** Its name in the Handbook's list. */
  readonly title: string;
  /** Whether this event accomplishes it. */
  readonly doneBy: (event: LessonEvent) => boolean;
  /** Whether the player's data shows it was done already, with no event; null where their data cannot say. */
  readonly alreadyTrue: ((player: LessonPlayer) => boolean) | null;
  /**
   * The lesson's "relevant when", its line and its trail in one, because one
   * fact answers all three: the facility the stock can pay for is why the
   * lesson is relevant, the name in its line and the entry it points at.
   * Null while the lesson is not relevant.
   */
  readonly prompt: (view: LessonView) => LessonPrompt | null;
}

/**
 * The unit types some hall gives for nothing when nobody is alive at its
 * camp, by the engine's own rule (`recruitCost`): the villager. A hero of any
 * other is a specialist, which is always paid for.
 */
const FREE_UNIT_TYPES: ReadonlySet<string> = new Set(
  LOCATIONS.flatMap((at) => at.recruits)
    .filter((recruit) => recruitCost(recruit, 0).length === 0)
    .map((recruit) => recruit.unitType),
);

/** Whether a unit type is never free, so that a hero of it was certainly paid for. One a newer deploy sends and this page does not know is taken for one. */
export function isSpecialist(unitType: string): boolean {
  return !FREE_UNIT_TYPES.has(unitType);
}

/** Whether a facility stands at a level the camp paid for: above the level every camp is given it at, which is none for a facility a camp builds. */
function wasBuilt(facility: { readonly kind: FacilityKind; readonly level: number }): boolean {
  return (FACILITIES[facility.kind].levels[facility.level - 1]?.cost.length ?? 0) > 0;
}

/** A facility's name inside a sentence, as the page's other sentences spell it: "the mine". */
function named(kind: FacilityKind): string {
  return FACILITIES[kind].name.toLowerCase();
}

/** The first unit type the camp's hall offers that the lesson wants and the camp can recruit now, by the engine's rule (`recruitRefusal`), in the hall's order. */
function recruitable(camp: CampView, wanted: (recruit: Recruit) => boolean): Recruit | undefined {
  return location(camp.location)?.recruits.find((recruit) => wanted(recruit) && recruitRefusal(camp, recruit) === null);
}

/** Whether a recruit is free at this camp now, as the villager is where nobody is alive. */
function isFree(camp: CampView, recruit: Recruit): boolean {
  return recruitCost(recruit, camp.livingHeroes).length === 0;
}

/** The camp's own facilities in the menu's order, which is the layout's; in the hub's order where this page has no layout for the location. */
function facilitiesInMenuOrder(camp: CampView): CampView['facilities'] {
  const order = LAYOUTS[camp.location]?.facilities.map((spot) => spot.kind) ?? [];
  const listed = order.flatMap((kind) => camp.facilities.filter((facility) => facility.kind === kind));
  return [...listed, ...camp.facilities.filter((facility) => !order.includes(facility.kind))];
}

/** The first job a poster at the camp lists that can be started now: not one its facility's level does not post yet, nor a caravan to a location the player has no camp at. */
function firstJob({ player, camp }: CampLessonView, poster: FacilityKind): Job | undefined {
  const campsAt = player.camps.map((c) => c.location);
  return jobsPostedBy(camp.location, poster).find((job) => lockedWords(job, campsAt, camp.facilities) === null);
}

/** Whether a party could set out from the camp now: somebody is alive there and no adventure is open. */
function canSetOut({ player, camp }: CampLessonView): boolean {
  return player.openAdventure === null && player.heroes.some((hero) => hero.location === camp.location && hero.status === 'ALIVE');
}

/**
 * The trail to a job's Depart: its poster's entry, the job in the poster's
 * list, and on that job's page the party's heroes to pick from and Depart.
 * On the page of another job the poster lists, the mark is back on the
 * poster's entry, which leads to the list: the lesson names the first job
 * that can be started, and the board also lists the wolves, which a villager
 * sent alone does not come back from (the review of PR-457).
 */
function trailToDepart(poster: FacilityKind, job: Job): readonly TargetKey[] {
  return [TARGET.menu(poster), TARGET.job(job.id), TARGET.party(poster, job.id), TARGET.depart(poster, job.id)];
}

/** Whether a fight is under way: its clock running and the run not over. A gather has a clock too, and is not a fight. */
function inFight(battle: LessonBattle): boolean {
  return battle.outcome === null && battle.stageKind === 'fight' && battle.timeLimitMs !== null;
}

/** Whether the party is in a beat between two fights or gathers, where a retreat is certain (decision 0069), the run not over. */
function inBeat(battle: LessonBattle): boolean {
  return battle.outcome === null && battle.stageKind === 'beat';
}

/** Whether a hero of the party is down or badly hurt (`BADLY_HURT_SHARE`). */
function inTrouble(battle: LessonBattle): boolean {
  return battle.party.some((hero) => hero.health <= hero.maxHealth * BADLY_HURT_SHARE);
}

export const LESSONS = [
  {
    id: 'recruit-a-hero',
    title: 'Recruit a hero',
    doneBy: (event) => event.kind === 'recruit',
    // A hero stays in the player's data when it dies and when it retires, so any hero is one ever had.
    alreadyTrue: (player) => player.heroes.length > 0,
    // Only where the hall gives a hero for nothing and has a slot for it: Highcrag recruits no villager (decision 0059).
    prompt: ({ camp }) => {
      const free = camp && recruitable(camp, (recruit) => isFree(camp, recruit));
      if (!free) return null;
      return {
        line: `Recruit your first hero. A ${free.unitType} joins for nothing.`,
        trail: [TARGET.menu('heroes-hall'), TARGET.recruit(free.unitType)],
      };
    },
  },
  {
    id: 'send-a-party',
    title: 'Send a party',
    doneBy: (event) => event.kind === 'start',
    // One-sided: where it is true a job was certainly started, since a camp is given no resource and a hero no XP; a player it misses is prompted until their next job.
    alreadyTrue: (player) =>
      player.openAdventure !== null ||
      player.unlocks.length > 0 ||
      player.heroes.some((hero) => hero.xp > 0 || hero.level > 1) ||
      player.camps.some((camp) => camp.holdings.some((holding) => holding.balance > 0)),
    prompt: ({ player, camp }) => {
      if (!camp || !canSetOut({ player, camp })) return null;
      const job = firstJob({ player, camp }, 'job-board');
      return job ? { line: 'Send a hero on a job.', trail: trailToDepart('job-board', job) } : null;
    },
  },
  {
    // Before the battle's other two, which the owner chose on Issue-453: it is relevant only when the party is in
    // trouble, and then it is the one to say, so it costs nothing anywhere else.
    id: 'retreat',
    title: 'Retreat',
    doneBy: (event) => event.kind === 'retreat',
    // Nothing in the player's data says a retreat was ordered.
    alreadyTrue: null,
    // Only while a retreat is the right order, since it costs the job's pay and cannot be practised (decision 0066):
    // in a fight, and in the beat after one, where it is certain (decision 0069).
    prompt: ({ battle }) =>
      battle && (inFight(battle) || inBeat(battle)) && battle.order === 'press-on' && inTrouble(battle)
        ? { line: 'The party is in trouble. A retreat keeps what dropped.', trail: [TARGET.retreat()] }
        : null,
  },
  {
    id: 'watch-a-battle',
    title: 'Watch a battle',
    doneBy: (event) => event.kind === 'playback',
    // Nothing in the player's data says a battle was paused or sped up.
    alreadyTrue: null,
    prompt: ({ battle }) =>
      battle?.outcome === null ? { line: 'The battle plays itself. Pause it or speed it up.', trail: [TARGET.playback()] } : null,
  },
  {
    id: 'recruit-a-specialist',
    title: 'Recruit a specialist',
    doneBy: (event) => event.kind === 'recruit' && isSpecialist(event.unitType),
    alreadyTrue: (player) => player.heroes.some((hero) => isSpecialist(hero.unitType)),
    prompt: ({ camp }) => {
      const specialist = camp && recruitable(camp, (recruit) => isSpecialist(recruit.unitType));
      if (!specialist) return null;
      return {
        line: `You can recruit a ${specialist.unitType} now.`,
        trail: [TARGET.menu('heroes-hall'), TARGET.recruit(specialist.unitType)],
      };
    },
  },
  {
    id: 'build',
    title: 'Build',
    doneBy: (event) => event.kind === 'build',
    alreadyTrue: (player) => player.camps.some((camp) => camp.facilities.some(wasBuilt)),
    // The first facility, in the menu's order, whose next level the camp can build now, by the engine's rule (`buildRefusal`).
    prompt: ({ camp }) => {
      if (!camp) return null;
      const building = { levels: Object.fromEntries(camp.facilities.map((f) => [f.kind, f.level])), holdings: camp.holdings };
      const facility = facilitiesInMenuOrder(camp).find((f) => buildRefusal(building, f.kind) === null);
      if (!facility) return null;
      return {
        line: `You can ${facility.level === 0 ? 'build' : 'upgrade'} the ${named(facility.kind)} now.`,
        trail: [TARGET.menu(facility.kind), TARGET.build(facility.kind)],
      };
    },
  },
  {
    id: 'a-facilitys-jobs',
    title: "A facility's jobs",
    doneBy: (event) => event.kind === 'start' && event.facility !== undefined,
    // The player's data holds nothing that says which facility posted a job (decision 0066, "Facts checked").
    alreadyTrue: null,
    // The first facility standing at the camp, in the menu's order, that posts a job a party could start now.
    prompt: ({ player, camp }) => {
      if (!camp || !canSetOut({ player, camp })) return null;
      for (const facility of facilitiesInMenuOrder(camp)) {
        const job = facility.level > 0 ? firstJob({ player, camp }, facility.kind) : undefined;
        if (job) return { line: `The ${named(facility.kind)} posts jobs of its own.`, trail: trailToDepart(facility.kind, job) };
      }
      return null;
    },
  },
  {
    id: 'force-an-action',
    title: 'Force an action',
    doneBy: (event) => event.kind === 'force',
    // Nothing in the player's data says an action was forced.
    alreadyTrue: null,
    // The first hero standing, in the party's order: any hero's ability does it, and one group is marked and brought into view, where every
    // hero's would each scroll to itself. A hero is not picked for a job here, so marking one says nothing decision 0058 keeps from the page.
    prompt: ({ battle }) => {
      const hero = battle && inFight(battle) ? battle.party.find((h) => h.health > 0) : undefined;
      return hero ? { line: "Pick a hero's next action.", trail: [TARGET.abilities(hero.unitId)] } : null;
    },
  },
  {
    id: 'retire-a-hero',
    title: 'Retire a hero',
    doneBy: (event) => event.kind === 'retire',
    alreadyTrue: (player) => player.heroes.some((hero) => hero.status === 'RETIRED'),
    // Where the next hero would be free and the hall has no slot for it, and one of the dead is there to retire.
    prompt: ({ player, camp }) => {
      if (!camp || camp.livingHeroes > 0 || camp.activeHeroes < camp.heroCapacity) return null;
      if (!location(camp.location)?.recruits.some((recruit) => isFree(camp, recruit))) return null;
      const dead = player.heroes.find((hero) => hero.location === camp.location && hero.status === 'DEAD');
      if (!dead) return null;
      return {
        line: 'Nobody is alive and the hall is full. Retire a hero to free a slot.',
        trail: [TARGET.menu('heroes-hall'), TARGET.hero(dead.id), TARGET.retire(dead.id)],
      };
    },
  },
] as const satisfies readonly Lesson[];

export type LessonId = (typeof LESSONS)[number]['id'];

/** A lesson's state in the Handbook's list, one of three (decision 0066). */
export const LESSON_STATES = ['done', 'put-away', 'not-yet'] as const;
export type LessonState = (typeof LESSON_STATES)[number];

/**
 * A lesson's state: done when its event was seen, or when the player's data
 * shows it already and the lesson was not reset; put away when its prompt
 * was dismissed by hand, which the list never calls done; and not yet
 * otherwise. `marks` is what the record holds of the lesson, or undefined
 * where it holds nothing.
 */
export function lessonState(lesson: Lesson, marks: LessonMarks | undefined, player: LessonPlayer): LessonState {
  if (marks?.seen) return 'done';
  if (!marks?.reset && lesson.alreadyTrue?.(player)) return 'done';
  return marks?.putAway ? 'put-away' : 'not-yet';
}
