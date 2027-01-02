import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../../vault/db';
import { createAssignment } from './assignments';
import { cameUp } from './came-up';
import { saveComment as saveBank } from './comments';
import { saveComment } from './scores';
import { gradingDb, now } from './testing';

let db: Db;
let a: string;
beforeEach(async () => {
  let templateId: string;
  ({ db, templateId } = await gradingDb());
  a = createAssignment(db, { title: 'Enzyme lab', day: '2027-01-08', rubricId: templateId, classIds: ['c1', 'c2'] }, now).id;
});

let minute = 0;
const say = (studentId: string, topic: string | null, kind: 'misconception' | 'next-step' = 'misconception') => {
  const commentId =
    topic === null ? null : saveBank(db, { id: null, kind, topic, text: `About ${topic}.`, unit: '' }, now).id;
  const at = new Date(now.getTime() + ++minute * 60_000);
  saveComment(db, { id: null, assignmentId: a, studentId, criterionId: null, commentId, text: 'Words.' }, at);
};
const topics = () => cameUp(db, a, 'c1').map(({ topic, students }) => [topic, students.map((s) => s.id)]);

it('counts a student once for a topic, in class order, with the most first', () => {
  say('ben', 'Denaturing');
  say('ben', 'Diffusion');
  say('ben', 'Diffusion');
  say('ada', 'diffusion ');
  expect(topics()).toEqual([
    ['Diffusion', ['ada', 'ben']],
    ['Denaturing', ['ben']],
  ]);
});

it('counts only misconceptions with a topic, of students now in the class', () => {
  say('ada', 'Controls', 'next-step');
  say('ada', null);
  say('cam', 'Osmosis');
  say('ben', 'Osmosis');
  db.run("UPDATE enrolment SET left_on = '2027-01-09' WHERE student_id = 'ben'");
  expect(topics()).toEqual([]);
});

it('refuses a class that does not have the assignment', () => {
  expect(() => cameUp(db, a, 'p1')).toThrow('That assignment is no longer there.');
});
