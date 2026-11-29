import type { FacilityKind, UnitType } from '@heat/engine';

/**
 * What an element of the page answers to when a lesson points at it
 * (Issue-452; decision 0066): a kind of control and which one of them, such
 * as the mine's entry in the menu or the fighter's Recruit. A lesson's trail
 * is a list of these, and the element that carries one says so with the
 * `heatLessonTarget` directive (`lesson-target.ts`). A target is always an
 * element of the page and never a spot in the scene. Each part of a key is
 * its union where the engine declares one, so that a misspelled facility or
 * unit type does not compile; a job's id and a hero's are strings where they
 * are read (`docs/standards/typescript-detail.md`, "Rule 30").
 */
export type TargetKey =
  | `${'menu' | 'build'}:${FacilityKind}`
  | `recruit:${UnitType}`
  | `${'party' | 'depart'}:${FacilityKind}:${string}`
  | `${'job' | 'hero' | 'retire' | 'abilities'}:${string}`
  | 'playback'
  | 'retreat';

/**
 * Each kind of target, spelled once: a lesson's trail and the element it
 * points at both make their key here, so neither can drift from the other.
 * A job's page is named by its poster, the job board or the facility, and by
 * the job: by the poster, since a lesson that teaches a facility's jobs is
 * not done by a job of the board, and by the job, since the lesson names
 * one, the first its poster lists that can be started, and the page of
 * another is not where it points (the review of PR-457).
 */
export const TARGET = {
  /** A facility's entry in the menu, which is the bottom nav's on a phone. */
  menu: (kind: FacilityKind): TargetKey => `menu:${kind}`,
  /** The hall's Recruit of a unit type. */
  recruit: (unitType: UnitType): TargetKey => `recruit:${unitType}`,
  /** A job's link in its poster's list. */
  job: (jobId: string): TargetKey => `job:${jobId}`,
  /** The party's heroes, all of them and no one tile, on the page of that job of the poster's. */
  party: (poster: FacilityKind, jobId: string): TargetKey => `party:${poster}:${jobId}`,
  /** Depart, on the page of that job of the poster's. */
  depart: (poster: FacilityKind, jobId: string): TargetKey => `depart:${poster}:${jobId}`,
  /** A facility's Build, or its Upgrade. */
  build: (kind: FacilityKind): TargetKey => `build:${kind}`,
  /** A hero's tile in the hall's roster. */
  hero: (heroId: string): TargetKey => `hero:${heroId}`,
  /** A hero's Retire on its card, and the button that confirms it. */
  retire: (heroId: string): TargetKey => `retire:${heroId}`,
  /** A battle's pause and speeds, the playback group, on the adventure's page (Issue-453). */
  playback: (): TargetKey => 'playback',
  /** A hero's ability buttons in a battle, the group that forces its next action. */
  abilities: (heroId: string): TargetKey => `abilities:${heroId}`,
  /** The party's order to retreat. */
  retreat: (): TargetKey => 'retreat',
} as const;
