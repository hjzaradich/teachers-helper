import { beforeEach, expect, it } from 'vitest';
import type { Task } from '../../../shared/types';
import { schoolQuestions } from '../../content';
import { addTask, setTaskDone, setTaskStarred, type NewTask } from '../../repos/tasks';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { buildToday } from './today';

const now = new Date('2027-01-08T08:00:00Z');
let db: Db;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

const add = (title: string, dueDate: string | null, more: Partial<NewTask> = {}) =>
  addTask(db, { title, dueDate, ...more }, now).id;
const addPrep = (title: string, dueDate: string) => add(title, dueDate, { source: 'lab-prep' });
const star = (id: string) => setTaskStarred(db, id, true);
const titles = (tasks: Task[]) => tasks.map((task) => task.title);
const view = (today = '2027-01-08') => buildToday(db, { today, now, lastBackupOkAt: now.toISOString() });

it('puts each task in one place', () => {
  const today = '2027-01-08';
  add('overdue', '2027-01-06'); add('today', today); add('tomorrow', '2027-01-09'); add('undated', null);
  star(add('starred', null)); add('due too', today); addPrep('mix peroxide', '2027-01-09');
  const v = buildToday(db, { today, now, lastBackupOkAt: now.toISOString() });
  expect(titles(v.topThree)).toEqual(['starred', 'overdue', 'today']);
  expect(titles(v.due)).toEqual(['due too']); expect(titles(v.prep)).toEqual(['mix peroxide']);
  expect(titles(v.later)).toEqual(['tomorrow', 'undated']); expect(v.backup).toBeNull();
});

it('warns about a backup only after three full days', () => {
  const at = (hours: number) => buildToday(db, { today: '2027-01-08', now, lastBackupOkAt: new Date(now.getTime() - hours * 3_600_000).toISOString() }).backup;
  expect(at(72)).toBeNull(); expect(at(73)).not.toBeNull();
});

it('warns when there has been no backup at all', () => {
  expect(buildToday(db, { today: '2027-01-08', now, lastBackupOkAt: null }).backup).toEqual({ lastOkAt: null });
});

it('puts starred tasks first by date, and fills the rest oldest first, prep too', () => {
  star(add('starred undated', null));
  star(add('starred later', '2027-02-01'));
  add('newer', '2027-01-08');
  addPrep('old prep', '2027-01-02');
  const v = view();
  expect(titles(v.topThree)).toEqual(['starred later', 'starred undated', 'old prep']);
  expect(titles(v.due)).toEqual(['newer']);
  expect(v.prep).toEqual([]);
});

it('shows five prep tasks, and keeps those past them in one of the other lists', () => {
  for (const title of ['top 1', 'top 2', 'top 3']) add(title, '2027-01-01');
  for (let day = 2; day <= 8; day++) addPrep(`prep ${day}`, `2027-01-0${day}`);
  addPrep('prep far', '2027-03-01');
  const v = view();
  expect(titles(v.prep)).toEqual(['prep 2', 'prep 3', 'prep 4', 'prep 5', 'prep 6']);
  expect(titles(v.due)).toEqual(['prep 7', 'prep 8']);
  expect(titles(v.later)).toEqual(['prep far']);
});

it('lists the twenty finished last, those without a time at the end', () => {
  for (let i = 1; i <= 22; i++) {
    setTaskDone(db, add(`done ${i}`, null), true, new Date(now.getTime() + i * 1000));
  }
  db.run("UPDATE task SET done_at = NULL WHERE title = 'done 22'");
  const done = titles(view().done);
  expect(done).toHaveLength(20);
  expect(done.slice(0, 2)).toEqual(['done 21', 'done 20']);
  expect(done).not.toContain('done 22');
  expect(view().later).toEqual([]);
});

it('lists open checklists that have something left to do', () => {
  db.run("INSERT INTO checklist_template(id, title, repeat, draft, created_at) VALUES('t', 'Mondays', '{}', 0, '')");
  const list = (id: string, closedAt: string | null, doneAt: (string | null)[], templateId: string | null = null) => {
    db.run('INSERT INTO checklist(id, template_id, title, started_on, closed_at) VALUES(?, ?, ?, ?, ?)', [id, templateId, `List ${id}`, '2027-01-04', closedAt]);
    doneAt.forEach((done, i) =>
      db.run('INSERT INTO checklist_item(id, checklist_id, text, position, done_at) VALUES(?, ?, ?, ?, ?)', [`${id}${i}`, id, 'x', i, done]),
    );
  };
  list('open', null, ['then', null, null], 't');
  list('left over', null, [null]);
  list('finished', null, ['then']);
  list('closed', 'then', [null]);
  list('empty', null, []);
  expect(view().checklists).toEqual([
    { id: 'open', templateId: 't', title: 'List open', done: 1, total: 3 },
    { id: 'left over', templateId: null, title: 'List left over', done: 0, total: 1 },
  ]);
});

it('counts the school questions that have an answer', () => {
  const answer = (key: string, text: string) =>
    db.run('INSERT INTO school_answer(key, answer, updated_at) VALUES(?, ?, ?)', [key, text, 'then']);
  answer(schoolQuestions[0].key, 'Yes');
  answer(schoolQuestions[1].key, ' \n ');
  answer('a question that is no longer asked', 'Yes');
  expect(view().school).toEqual({ answered: 1, total: schoolQuestions.length });
});

it('counts the drafts from Claude that wait, and not those she has decided', () => {
  db.run("INSERT INTO handoff_job(id, type, title, ask, job, state, created_at) VALUES('j', 'lab-draft', 'Foam', '{}', '{}', 'answered', '')");
  for (const [id, state] of [['a', 'waiting'], ['b', 'waiting'], ['c', 'approved'], ['d', 'discarded'], ['e', 'replaced']]) {
    db.run(
      "INSERT INTO claude_draft(id, job_id, type, title, received, content, note, state, received_at) VALUES(?, 'j', 'lab-draft', 'Foam', '{}', '{}', '', ?, '')",
      [id, state],
    );
  }
  expect(view().drafts).toBe(2);
});
