import { EMPTY_RECORD, type LessonRecord, LESSONS_PREFIX, loadLessonRecord, saveLessonRecord } from './lesson-record';

const kept: LessonRecord = {
  version: 1,
  tips: false,
  lessons: { 'recruit-a-hero': { seen: true, putAway: false, reset: false }, build: { seen: false, putAway: true, reset: true } },
};

describe("a player's lessons, as the browser keeps them (Issue-451)", () => {
  it('answers what was saved, for that player alone', () => {
    saveLessonRecord('p1', kept);
    expect(loadLessonRecord('p1')).toEqual(kept);
    expect(loadLessonRecord('p2')).toEqual(EMPTY_RECORD);
  });

  it('answers the empty record, with the tips on, where nothing was kept', () => {
    expect(loadLessonRecord('p1')).toEqual({ version: 1, tips: true, lessons: {} });
  });

  it('keeps a lesson this catalog does not list, which another deploy of the page may', () => {
    const newer = { ...kept, lessons: { ...kept.lessons, 'tame-a-dragon': { seen: true, putAway: false, reset: false } } };
    saveLessonRecord('p1', newer);
    expect(loadLessonRecord('p1')).toEqual(newer);
  });

  it('answers the empty record for what is not a record, or is one another version wrote', () => {
    const read = (text: string) => {
      localStorage.setItem(`${LESSONS_PREFIX}p1`, text);
      return loadLessonRecord('p1');
    };
    expect(read('{not json')).toEqual(EMPTY_RECORD);
    expect(read(JSON.stringify(['recruit-a-hero']))).toEqual(EMPTY_RECORD);
    expect(read(JSON.stringify({ ...kept, version: 2 }))).toEqual(EMPTY_RECORD);
    expect(read(JSON.stringify({ ...kept, tips: 'off' }))).toEqual(EMPTY_RECORD);
    expect(read(JSON.stringify({ ...kept, lessons: { build: { seen: true } } }))).toEqual(EMPTY_RECORD);
    expect(read(JSON.stringify(kept))).toEqual(kept);
  });
});
