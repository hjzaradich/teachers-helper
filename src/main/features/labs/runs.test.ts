import { beforeEach, expect, it } from 'vitest';
import type { LabContent } from '../../../shared/content-formats';
import { blankLab } from '../../../shared/lab-record';
import { addTask, listTasks, setTaskDone } from '../../repos/tasks';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { getLab, saveLab } from './labs';
import { deleteRun, moveRun, planRun } from './runs';

const now = new Date('2027-01-08T15:00:00Z');
const today = '2027-01-08';
const size = { sections: 1, groupsPerSection: 8, sparePercent: 10 };
const PAST = 'That day has passed. Choose today or a later day.';
const NOT_A_DATE = 'That is not a real date.';
const GONE = 'That planned run is no longer there.';

let db: Db;
let labId: string;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  labId = addLab([[7, 'Check supplies'], [1, 'Set out trays'], [0, 'Fill ice baths']]);
});

function addLab(steps: [daysBefore: number, text: string][]): string {
  const content: LabContent = { ...blankLab('Enzymes'), prepSteps: steps.map(([daysBefore, text]) => ({ daysBefore, text })) };
  return saveLab(db, { id: null, content, unitId: null }, now).id;
}
const plan = (date: string, lab = labId) => planRun(db, { labId: lab, date, ...size }, today, now);
const prepTasks = (from: Db) => listTasks(from).filter(({ source }) => source === 'lab-prep');
const prepDates = (from: Db) => prepTasks(from).map(({ dueDate }) => dueDate).sort();
const finish = (into: Db, date: string) => {
  for (const task of prepTasks(into)) if (task.dueDate === date) setTaskDone(into, task.id, true, now);
};

it('dates prep back from the lab, never in the past, and moves what is not done', () => {
  const r = planRun(db, { labId, date: '2027-01-14', sections: 1, groupsPerSection: 8, sparePercent: 10 }, '2027-01-08', now);   // steps 7, 1 and 0 days before
  expect(prepDates(db)).toEqual(['2027-01-08', '2027-01-13', '2027-01-14']);
  finish(db, '2027-01-08'); moveRun(db, r.id, '2027-01-21', '2027-01-08'); expect(prepDates(db)).toEqual(['2027-01-08', '2027-01-20', '2027-01-21']);
  deleteRun(db, r.id); expect(prepDates(db)).toEqual([]);
});

it('keeps the run with its lab, and links each task to the lab', () => {
  const run = plan('2027-01-14');
  expect(run).toEqual({ id: run.id, labId, date: '2027-01-14', ...size });
  expect(getLab(db, labId).runs).toEqual([run]);
  expect(prepTasks(db).map(({ title }) => title)).toEqual(['Check supplies', 'Set out trays', 'Fill ice baths']);
  for (const task of prepTasks(db)) expect(task.link).toEqual({ kind: 'lab', id: labId, title: 'Enzymes' });
});

it('makes no task of a step that is not written yet, and takes one of 500 characters', () => {
  plan('2027-01-14', addLab([[1, ' '], [0, ''], [0, 'x'.repeat(500)]]));
  expect(prepTasks(db).map(({ title }) => title)).toEqual(['x'.repeat(500)]);
});

it('moves tasks to their own days, never before today, and keeps what she wrote', () => {
  const run = plan('2027-01-14');
  db.run('UPDATE task SET title = ? WHERE title = ?', ['Trays and tubes', 'Set out trays']);
  moveRun(db, run.id, '2027-01-28', '2027-01-20');
  expect(prepDates(db)).toEqual(['2027-01-21', '2027-01-27', '2027-01-28']);
  moveRun(db, run.id, '2027-01-20', '2027-01-20');
  expect(prepDates(db)).toEqual(['2027-01-20', '2027-01-20', '2027-01-20']);
  expect(getLab(db, labId).runs[0]!.date).toBe('2027-01-20');
  expect(prepTasks(db).map(({ title }) => title)).toContain('Trays and tubes');
});

it('leaves other runs and other tasks alone', () => {
  const first = plan('2027-01-14');
  const second = plan('2027-02-15');
  addTask(db, { title: 'Mine', dueDate: '2027-01-10', link: { kind: 'lab', id: labId } }, now);
  const others = ['2027-02-08', '2027-02-14', '2027-02-15'];
  moveRun(db, first.id, '2027-01-21', today);
  expect(prepDates(db)).toEqual(['2027-01-14', '2027-01-20', '2027-01-21', ...others]);
  deleteRun(db, first.id);
  expect(prepDates(db)).toEqual(others);
  expect(getLab(db, labId).runs).toEqual([second]);
  expect(listTasks(db).find(({ title }) => title === 'Mine')!.dueDate).toBe('2027-01-10');
});

it('refuses a day that has passed or does not exist, and changes nothing', () => {
  const run = plan(today);
  const before = prepTasks(db);
  for (const [date, message] of [['2027-01-07', PAST], ['0027-01-08', `${NOT_A_DATE} Type the year with four digits.`], ['2027-02-30', NOT_A_DATE], ['', NOT_A_DATE], ['tomorrow', NOT_A_DATE]] as const) {
    expect(() => plan(date), date).toThrow(message);
    expect(() => moveRun(db, run.id, date, today), date).toThrow(message);
  }
  expect(getLab(db, labId).runs).toEqual([run]);
  expect(prepTasks(db)).toEqual(before);
});

it('says so when the lab or the run is gone', () => {
  expect(() => plan('2027-01-14', 'x')).toThrow('That lab is no longer there.');
  expect(() => moveRun(db, 'x', '2027-01-14', today)).toThrow(GONE);
  expect(() => deleteRun(db, 'x')).toThrow(GONE);
});
