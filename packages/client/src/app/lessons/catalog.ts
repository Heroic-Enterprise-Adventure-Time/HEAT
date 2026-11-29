import { FACILITIES, type FacilityKind, LOCATIONS, recruitCost } from '@heat/engine';

import type { PlayerView } from '../game';
import type { LessonMarks } from './lesson-record';

/**
 * The lessons (Issue-451; decision 0066): one closed list, in the order the
 * Handbook shows them and, from Issue-452, the order of priority among those
 * that are relevant. A lesson is accomplished by doing the thing, so each
 * says which of the page's events does it, and how the player's own data
 * shows it was done before, in another browser or before the lessons
 * existed. These are the six of the camp; the battle's three join them in
 * Issue-453, so that nothing is listed that cannot yet be done.
 */

/** What the page saw succeed, as the hub answered it and never at the click. */
export type LessonEvent =
  /** A hero was recruited, of this unit type. */
  | { readonly kind: 'recruit'; readonly unitType: string }
  /** An adventure started, on a job this facility of the camp posts, or the job board's where it names none. */
  | { readonly kind: 'start'; readonly facility: FacilityKind | undefined }
  /** A facility or its next level was built. */
  | { readonly kind: 'build' }
  /** A hero was retired. */
  | { readonly kind: 'retire' };

/** The player as the lessons' tests read them: what `Game` holds of the player's heroes, camps, unlocks and open adventure. */
type LessonPlayer = Pick<PlayerView, 'heroes' | 'camps' | 'unlocks' | 'openAdventure'>;

interface Lesson {
  readonly id: string;
  /** Its name in the Handbook's list. */
  readonly title: string;
  /** Whether this event accomplishes it. */
  readonly doneBy: (event: LessonEvent) => boolean;
  /** Whether the player's data shows it was done already, with no event; null where their data cannot say. */
  readonly alreadyTrue: ((player: LessonPlayer) => boolean) | null;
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

export const LESSONS = [
  {
    id: 'recruit-a-hero',
    title: 'Recruit a hero',
    doneBy: (event) => event.kind === 'recruit',
    // A hero stays in the player's data when it dies and when it retires, so any hero is one ever had.
    alreadyTrue: (player) => player.heroes.length > 0,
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
  },
  {
    id: 'recruit-a-specialist',
    title: 'Recruit a specialist',
    doneBy: (event) => event.kind === 'recruit' && isSpecialist(event.unitType),
    alreadyTrue: (player) => player.heroes.some((hero) => isSpecialist(hero.unitType)),
  },
  {
    id: 'build',
    title: 'Build',
    doneBy: (event) => event.kind === 'build',
    alreadyTrue: (player) => player.camps.some((camp) => camp.facilities.some(wasBuilt)),
  },
  {
    id: 'a-facilitys-jobs',
    title: "A facility's jobs",
    doneBy: (event) => event.kind === 'start' && event.facility !== undefined,
    // The player's data holds nothing that says which facility posted a job (decision 0066, "Facts checked").
    alreadyTrue: null,
  },
  {
    id: 'retire-a-hero',
    title: 'Retire a hero',
    doneBy: (event) => event.kind === 'retire',
    alreadyTrue: (player) => player.heroes.some((hero) => hero.status === 'RETIRED'),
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
