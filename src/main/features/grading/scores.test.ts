import { beforeEach, describe, expect, it } from 'vitest';
import { COMMENT_LIMITS } from '../../../shared/grading/comment-text';
import type { Db } from '../../vault/db';
import { createAssignment } from './assignments';
import { saveComment as saveBank } from './comments';
import { deleteComment, saveComment, saveCommentSchema, scoreSheet, setLate, setLevel, setStatus } from './scores';
import { gradingDb, now } from './testing';

let db: Db;
let templateId: string;
let a: string;
const s = 'ada';
beforeEach(async () => {
  ({ db, templateId } = await gradingDb());
  a = createAssignment(db, { title: 'Enzyme lab', day: '2027-01-08', rubricId: templateId, classIds: ['c1'] }, now).id;
});

const sheet = () => scoreSheet(db, a, 'c1');
const entry = (id = s) => sheet().entries.find((e) => e.student.id === id)!;
const criteria = () => sheet().rubric.criteria;
/** The level of 3 points, or 4. */
const choose = (i: number, level = 0) => setLevel(db, a, s, criteria()[i]!.id, criteria()[i]!.levels[level]!.id, now);
const all = (n: number) => Array.from({ length: n }, (_, i) => i);
const clear = (i: number) => setLevel(db, a, s, criteria()[i]!.id, null, now);

it('lists the students now enrolled, by their sort names', () => {
  expect(sheet().entries.map((e) => e.student.id)).toEqual(['ada', 'ben']);
  db.run("UPDATE enrolment SET left_on = '2027-01-09' WHERE student_id = 'ben'");
  expect(sheet().entries.map((e) => e.student.id)).toEqual(['ada']);
  expect(entry()).toMatchObject({ status: 'open', late: false, levels: {}, comments: [], percent: null });
  expect(sheet()).toMatchObject({ title: 'Enzyme lab', className: 'c1', practice: false, final: false });
  expect(() => scoreSheet(db, a, 'c2')).toThrow();
});

it('is scored when the last criterion has a level, and open again without it', () => {
  all(4).forEach((i) => choose(i));
  expect(entry().status).toBe('scored');
  expect(entry().percent).toBe(100);
  clear(0);
  expect(entry()).toMatchObject({ status: 'open', percent: null });
});

it('remembers the levels under a mistaken M', () => {
  all(4).forEach((i) => choose(i, 1));
  setStatus(db, a, s, 'missing', now);
  expect(entry().percent).toBeNull();
  expect(Object.keys(entry().levels)).toHaveLength(4);
  setStatus(db, a, s, 'open', now);
  expect(entry()).toMatchObject({ status: 'scored', percent: 75 });
});

it('takes the mark away when a level is chosen, but not when one is cleared', () => {
  choose(0);
  setStatus(db, a, s, 'excused', now);
  clear(0);
  expect(entry().status).toBe('excused');
  choose(1);
  expect(entry().status).toBe('open');
});

it('marks late apart from the status', () => {
  setLate(db, a, s, true, now);
  setStatus(db, a, s, 'missing', now);
  expect(entry()).toMatchObject({ status: 'missing', late: true });
  setLate(db, a, s, false, now);
  expect(entry()).toMatchObject({ status: 'missing', late: false });
});

it('refuses a level of another rubric or criterion, and a student of another class', () => {
  const other = createAssignment(db, { title: 'B', day: '2027-01-08', rubricId: templateId, classIds: ['c1'] }, now).id;
  const theirs = scoreSheet(db, other, 'c1').rubric.criteria[0]!;
  const [first, second] = criteria();
  expect(() => setLevel(db, a, s, first!.id, theirs.levels[0]!.id, now)).toThrow();
  expect(() => setLevel(db, a, s, theirs.id, theirs.levels[0]!.id, now)).toThrow();
  expect(() => setLevel(db, a, s, first!.id, second!.levels[0]!.id, now)).toThrow();
  expect(() => setLevel(db, a, 'cam', first!.id, first!.levels[0]!.id, now)).toThrow();
  expect(() => setStatus(db, a, 'cam', 'missing', now)).toThrow();
  expect(() => setLate(db, a, 'cam', true, now)).toThrow();
  expect(() => comment('x', { studentId: 'cam' })).toThrow();
  expect(() => comment('x', { criterionId: theirs.id })).toThrow();
  expect(db.get('SELECT 1 FROM score')).toBeUndefined();
});

const comment = (text: string, over: Partial<Parameters<typeof saveComment>[1]> = {}) =>
  saveComment(db, { id: null, assignmentId: a, studentId: s, criterionId: null, commentId: null, text, ...over }, now);
const bankEntry = () => saveBank(db, { id: null, kind: 'next-step', topic: 'Controls', text: '{name}, add a control.', unit: '' }, now).id;

describe('comments', () => {
  it('takes kind and topic from the bank entry, and keeps them when the words are changed', () => {
    const commentId = bankEntry();
    const { id } = comment('Ada, add a control.', { commentId, criterionId: criteria()[2]!.id });
    comment('Ada, add a second control.', { id });
    expect(entry().comments).toEqual([
      { id, criterionId: criteria()[2]!.id, commentId, kind: 'next-step', topic: 'Controls', text: 'Ada, add a second control.' },
    ]);
  });

  it('deletes one that is emptied, and adds none that is empty', () => {
    const { id } = comment('Good');
    comment('  ', { id });
    expect(entry().comments).toEqual([]);
    expect(() => comment(' ')).toThrow('Write the comment.');
  });

  it('refuses the id of another student’s or assignment’s comment, and one that is gone', () => {
    const { id } = comment('Good');
    expect(() => comment('No', { id, studentId: 'ben' })).toThrow();
    const other = createAssignment(db, { title: 'B', day: '2027-01-08', rubricId: templateId, classIds: ['c1'] }, now).id;
    expect(() => comment('No', { id, assignmentId: other })).toThrow();
    expect(entry().comments[0]!.text).toBe('Good');
    deleteComment(db, id);
    expect(entry().comments).toEqual([]);
    expect(() => comment('Again', { id })).toThrow('That comment is no longer there.');
    deleteComment(db, id);
  });

  it('has the limit of the bank', () => {
    const request = { id: null, assignmentId: a, studentId: s, criterionId: null, commentId: null };
    expect(saveCommentSchema.safeParse({ ...request, text: 'x'.repeat(COMMENT_LIMITS.text) }).success).toBe(true);
    expect(saveCommentSchema.safeParse({ ...request, text: 'x'.repeat(COMMENT_LIMITS.text + 1) }).success).toBe(false);
  });
});
