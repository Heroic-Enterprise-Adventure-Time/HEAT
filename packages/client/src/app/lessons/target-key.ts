import type { FacilityKind } from '@heat/engine';

/**
 * What an element of the page answers to when a lesson points at it
 * (Issue-452; decision 0066): a kind of control and which one of them, such
 * as the mine's entry in the menu or the fighter's Recruit. A lesson's trail
 * is a list of these, and the element that carries one says so with the
 * `heatLessonTarget` directive (`lesson-target.ts`). A target is always an
 * element of the page and never a spot in the scene.
 */
export type TargetKey =
  | `${'menu' | 'build' | 'party' | 'depart'}:${FacilityKind}`
  | `${'recruit' | 'job' | 'hero' | 'retire'}:${string}`;

/**
 * Each kind of target, spelled once: a lesson's trail and the element it
 * points at both make their key here, so neither can drift from the other.
 * A job's page is named by its poster, the job board or the facility, since
 * a lesson that teaches a facility's jobs is not done by a job of the board.
 */
export const TARGET = {
  /** A facility's entry in the menu, which is the bottom nav's on a phone. */
  menu: (kind: FacilityKind): TargetKey => `menu:${kind}`,
  /** The hall's Recruit of a unit type. */
  recruit: (unitType: string): TargetKey => `recruit:${unitType}`,
  /** A job's link in its poster's list. */
  job: (jobId: string): TargetKey => `job:${jobId}`,
  /** The party's heroes, all of them and no one tile, on the page of a job the poster lists. */
  party: (poster: FacilityKind): TargetKey => `party:${poster}`,
  /** Depart, on the page of a job the poster lists. */
  depart: (poster: FacilityKind): TargetKey => `depart:${poster}`,
  /** A facility's Build, or its Upgrade. */
  build: (kind: FacilityKind): TargetKey => `build:${kind}`,
  /** A hero's tile in the hall's roster. */
  hero: (heroId: string): TargetKey => `hero:${heroId}`,
  /** A hero's Retire on its card, and the button that confirms it. */
  retire: (heroId: string): TargetKey => `retire:${heroId}`,
} as const;
