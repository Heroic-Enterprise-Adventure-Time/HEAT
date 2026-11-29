import * as z from 'zod/mini';

/**
 * A player's lessons as the browser keeps them (Issue-451; decision 0066):
 * the tips switch, and for each lesson whether its event was seen, whether
 * its prompt was put away and whether it was reset. It is this browser's and
 * nothing the hub knows: it does not follow the player to another device,
 * and it goes with the browser's data.
 */

/** The storage key's prefix; the player's id follows it, because a lesson's id is every player's and two players may share a browser. */
export const LESSONS_PREFIX = 'heat.lessons.';

/** What the record holds of one lesson. */
const LessonMarksSchema = z.object({
  /** The lesson's event was seen: the player did the thing, prompted or not. */
  seen: z.boolean(),
  /** The lesson's prompt was put away by hand, which is not having done it. */
  putAway: z.boolean(),
  /** The lesson was reset, so the player's data no longer credits it and it waits for its event. */
  reset: z.boolean(),
});

/**
 * The record as it is stored, which is also its type. The version is the
 * shape's: a record another shape wrote fails the check and reads as empty.
 * The lessons are keyed by id as text, not by this catalog's ids, so a
 * lesson another deploy of the page knows is kept and not dropped.
 */
const LessonRecordSchema = z.object({
  version: z.literal(1),
  /** The switch: whether the lessons prompt. It changes nothing of what was accomplished. */
  tips: z.boolean(),
  lessons: z.record(z.string(), LessonMarksSchema),
});

export type LessonMarks = z.infer<typeof LessonMarksSchema>;
export type LessonRecord = z.infer<typeof LessonRecordSchema>;

/** A lesson nothing is known of. */
export const NO_MARKS: LessonMarks = { seen: false, putAway: false, reset: false };

/** A player's record before anything was kept: the tips on, and no lesson marked. */
export const EMPTY_RECORD: LessonRecord = { version: 1, tips: true, lessons: {} };

/** The player's record, or the empty one where nothing was kept, it cannot be read, or it is not a record of this shape. The storage is the player's to edit, so what comes back is checked. */
export function loadLessonRecord(playerId: string): LessonRecord {
  try {
    const text = localStorage.getItem(`${LESSONS_PREFIX}${playerId}`);
    if (!text) return EMPTY_RECORD;
    const parsed = LessonRecordSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : EMPTY_RECORD;
  } catch {
    return EMPTY_RECORD;
  }
}

export function saveLessonRecord(playerId: string, record: LessonRecord): void {
  try {
    localStorage.setItem(`${LESSONS_PREFIX}${playerId}`, JSON.stringify(record));
  } catch {
    // Without storage, the record lasts as long as the page, and the player's data still credits what it shows.
  }
}
