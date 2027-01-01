import { beforeEach, expect, it } from 'vitest';
import { schoolQuestions } from '../../content';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { getSchoolAnswers, setSchoolAnswer } from './school';
import { buildToday } from './today';

const now = new Date('2027-01-08T08:00:00Z');
let db: Db;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

const answerOf = (key: string) => getSchoolAnswers(db).find((question) => question.key === key)?.answer;
const rows = () => db.all('SELECT key FROM school_answer');
const answered = () => buildToday(db, { today: '2027-01-08', now, lastBackupOkAt: null }).school.answered;

it('lists every question in order, with an empty answer to start', () => {
  expect(getSchoolAnswers(db)).toEqual(schoolQuestions.map((question) => ({ ...question, answer: '' })));
});

it('keeps an answer as typed, and the newest one', () => {
  setSchoolAnswer(db, 'gradebook', 'One', now);
  setSchoolAnswer(db, 'gradebook', '  Two\nlines ', now);
  expect(answerOf('gradebook')).toBe('  Two\nlines ');
  expect(rows()).toHaveLength(1);
});

it('refuses an unknown key', () => {
  expect(() => setSchoolAnswer(db, 'lunch' as never, 'Noon', now)).toThrow('That question is not on the list.');
  expect(rows()).toEqual([]);
});

it('removes the row when an answer is cleared', () => {
  setSchoolAnswer(db, 'gradebook', 'Something', now);
  setSchoolAnswer(db, 'gradebook', '', now);
  expect(rows()).toEqual([]);
});

it('does not count spaces as an answer', () => {
  setSchoolAnswer(db, 'calendar', 'August', now);
  setSchoolAnswer(db, 'gradebook', ' \n\t ', now);
  expect(answered()).toBe(1);
  setSchoolAnswer(db, 'calendar', '   ', now);
  expect(answered()).toBe(0);
  expect(rows()).toEqual([]);
});

it('takes 5,000 characters and refuses more, keeping what was saved', () => {
  setSchoolAnswer(db, 'gradebook', 'a'.repeat(5000), now);
  expect(() => setSchoolAnswer(db, 'gradebook', 'b'.repeat(5001), now)).toThrow('over 5,000 characters');
  expect(answerOf('gradebook')).toBe('a'.repeat(5000));
});
