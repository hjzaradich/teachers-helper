import { beforeEach, describe, expect, it } from 'vitest';
import { readDraft, keepDraft } from '../../repos/drafts';
import type { Db } from '../../vault/db';
import { createAssignment, deleteAssignment, listAssignments, updateAssignment } from './assignments';
import { getRubric } from './rubrics';
import { saveComment, scoreSheet, setLate, setLevel, setStatus } from './scores';
import { gradingDb, now } from './testing';

let db: Db;
let templateId: string;
beforeEach(async () => ({ db, templateId } = await gradingDb()));

const count = (sql: string) => db.get<{ n: number }>(sql)!.n;
const create = (classIds = ['c1'], title = 'Enzyme lab') =>
  createAssignment(db, { title, day: '2027-01-08', rubricId: templateId, classIds }, now).id;
const update = (id: string, classIds: string[]) => updateAssignment(db, { id, title: 'Enzyme lab', day: '2027-01-08', classIds });
const copyId = (id: string) => db.get<{ id: string }>('SELECT id FROM rubric WHERE assignment_id = ?', [id])!.id;
const levelOf = (id: string, criterion = 0, level = 0) => {
  const one = getRubric(db, copyId(id)).rubric.criteria[criterion]!;
  return [one.id, one.levels[level]!.id] as const;
};

describe('creating', () => {
  it('gives the assignment its own copy of the rubric and lists it with counts', () => {
    const id = create(['c1', 'c2']);
    expect(copyId(id)).not.toBe(templateId);
    expect(listAssignments(db)).toEqual([
      {
        id,
        title: 'Enzyme lab',
        day: '2027-01-08',
        practice: false,
        classes: [
          { id: 'c1', name: 'c1', final: false, counts: { open: 2, scored: 0, missing: 0, excused: 0 } },
          { id: 'c2', name: 'c2', final: false, counts: { open: 1, scored: 0, missing: 0, excused: 0 } },
        ],
      },
    ]);
  });

  it('is practice if its classes are, and refuses a mix', () => {
    create(['p1']);
    expect(listAssignments(db)[0]!.practice).toBe(true);
    expect(() => create(['c1', 'p1'])).toThrow(/cannot share/);
  });

  it('refuses no title, no date, no class, and a rubric that is an assignment’s copy', () => {
    const input = { title: 'A', day: '2027-01-08', rubricId: templateId, classIds: ['c1'] };
    expect(() => createAssignment(db, { ...input, title: '  ' }, now)).toThrow('Give the assignment a title.');
    expect(() => createAssignment(db, { ...input, day: '2027-02-30' }, now)).toThrow('Choose a date.');
    expect(() => createAssignment(db, { ...input, classIds: [] }, now)).toThrow('Choose a class.');
    expect(() => createAssignment(db, { ...input, classIds: ['nothing'] }, now)).toThrow();
    const id = create();
    expect(() => createAssignment(db, { ...input, rubricId: copyId(id) }, now)).toThrow();
    expect(count('SELECT count(*) AS n FROM assignment')).toBe(1);
  });
});

describe('changing', () => {
  it('adds a class of the same kind and takes off one with nothing stored', () => {
    const id = create();
    update(id, ['c1', 'c2']);
    expect(() => update(id, ['c1', 'p1'])).toThrow(/cannot share/);
    update(id, ['c2']);
    expect(listAssignments(db)[0]!.classes.map((c) => c.id)).toEqual(['c2']);
  });

  it.each([
    ['a level', (id: string) => setLevel(db, id, 'ada', ...levelOf(id), now)],
    ['a status', (id: string) => setStatus(db, id, 'ada', 'missing', now)],
    ['late', (id: string) => setLate(db, id, 'ada', true, now)],
    ['a comment', (id: string) => saveComment(db, { id: null, assignmentId: id, studentId: 'ada', criterionId: null, commentId: null, text: 'Good' }, now)],
  ])('does not take off a class with %s stored', (_, store) => {
    const id = create(['c1', 'c2']);
    store(id);
    expect(() => update(id, ['c2'])).toThrow(/cannot be taken off/);
    expect(listAssignments(db)[0]!.classes).toHaveLength(2);
  });

  it('takes it off if the student is also in a class that stays, or nothing is left stored', () => {
    db.run("INSERT INTO enrolment(class_id, student_id) VALUES('c2', 'ada')");
    const id = create(['c1', 'c2']);
    setLevel(db, id, 'ada', ...levelOf(id), now);
    const [criterion] = levelOf(id);
    setLevel(db, id, 'ben', ...levelOf(id), now);
    setLevel(db, id, 'ben', criterion, null, now);
    update(id, ['c2']);
    expect(listAssignments(db)[0]!.classes.map((c) => c.id)).toEqual(['c2']);
  });

  it('does not count a class that the student has left as one that stays', () => {
    db.run("INSERT INTO enrolment(class_id, student_id, left_on) VALUES('c2', 'ada', '2027-01-07')");
    const id = create(['c1', 'c2']);
    setLevel(db, id, 'ada', ...levelOf(id), now);
    expect(() => update(id, ['c2'])).toThrow(/cannot be taken off/);
  });

  it('keeps an assignment whose class was deleted, and gives it another', () => {
    const id = create();
    db.run("DELETE FROM class WHERE id = 'c1'");
    expect(listAssignments(db)[0]!.classes).toEqual([]);
    expect(() => update(id, ['p1'])).toThrow(/cannot share/);
    update(id, ['c2']);
    expect(scoreSheet(db, id, 'c2').entries).toHaveLength(1);
  });
});

it('deletes the scores, the copy and what she had typed for it', () => {
  const id = create();
  setLevel(db, id, 'ada', ...levelOf(id), now);
  saveComment(db, { id: null, assignmentId: id, studentId: 'ada', criterionId: null, commentId: null, text: 'Good' }, now);
  const key = `rubric:${copyId(id)}`;
  keepDraft(db, key, '{}', now);
  deleteAssignment(db, id);
  expect(readDraft(db, key)).toBeNull();
  for (const table of ['assignment', 'assignment_class', 'score', 'criterion_score', 'comment_use']) {
    expect(count(`SELECT count(*) AS n FROM ${table}`)).toBe(0);
  }
  expect(count('SELECT count(*) AS n FROM rubric')).toBe(1);
});
