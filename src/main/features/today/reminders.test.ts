import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addTask, deleteTask, setTaskDone } from '../../repos/tasks';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import type { FeatureContext } from '../context';
import { saveTemplate, setActive, setItemDone, startDueChecklists, startNow, listChecklists } from './checklists';
import { dueDates, dueOn, dueSource, Reminders, reminderText } from './reminders';
import { setSchoolDates } from './school-dates';

const ONE = { count: 1, first: 'Order yeast' };
const LOCKED_LINE = "Something is due today. Open Teacher's Helper to see it.";

let now: Date;
let time: string | null;
let due: ReturnType<ConstructorParameters<typeof Reminders>[0]['whatIsDue']>;
let shown: string[];
let reminders: Reminders;

const at = (hour: number, minute: number, day = 6) => (now = new Date(2027, 0, day, hour, minute));
const look = () => reminders.look();
const fresh = () =>
  (reminders = new Reminders({
    now: () => now,
    getTime: () => time,
    whatIsDue: () => due,
    show: (text) => shown.push(text),
  }));

beforeEach(() => {
  time = '07:30';
  due = ONE;
  shown = [];
  fresh();
});

it('reminds once, also after sleeping through the time', () => {
  at(7, 0); look(); expect(shown).toEqual([]); at(8, 10); look(); look(); expect(shown).toHaveLength(1);
  time = '09:00'; at(9, 1); look(); expect(shown).toHaveLength(1);
});

it('says nothing when opened after the time', () => {
  at(8, 0); look(); at(8, 1); look();
  expect(shown).toEqual([]);
});

it.each([null, { count: 0, first: null }])('says nothing when nothing is due: %j', (nothing) => {
  due = nothing;
  at(7, 0); look(); at(7, 30); look();
  expect(shown).toEqual([]);
  // That day's reminder is used up, also for a later time.
  due = ONE;
  time = '09:00'; at(9, 1); look();
  expect(shown).toEqual([]);
});

it('says nothing when off', () => {
  time = null;
  at(7, 0); look(); at(8, 0); look();
  expect(shown).toEqual([]);
  // Turned on again after the time, it waits for the next day.
  time = '07:30'; at(8, 1); look();
  expect(shown).toEqual([]);
});

it('names nothing while locked', () => {
  due = 'locked'; at(7, 0); look(); at(7, 30); look(); expect(shown).toEqual([LOCKED_LINE]);
});

it('reminds on each new day, also after a night asleep', () => {
  at(7, 0); look(); at(7, 30); look();
  at(22, 0); look(); at(8, 0, 7); look();
  expect(shown).toHaveLength(2);
  // Yesterday's time, slept through, is not made up before today's has come.
  at(6, 0, 8); look(); at(6, 0, 9); look();
  expect(shown).toHaveLength(2);
});

it('looks by itself until stopped', () => {
  vi.useFakeTimers();
  reminders = new Reminders({ now: () => now, getTime: () => time, whatIsDue: () => due, show: (t) => shown.push(t), pollMs: 100 });
  at(7, 0);
  reminders.start();
  at(7, 31); vi.advanceTimersByTime(100);
  expect(shown).toHaveLength(1);
  reminders.stop();
  at(8, 0, 7); vi.advanceTimersByTime(1000);
  expect(shown).toHaveLength(1);
});
afterEach(() => vi.useRealTimers());

it('words the count and the first thing', () => {
  expect(reminderText(ONE)).toBe('1 thing is due today: Order yeast');
  expect(reminderText({ count: 3, first: 'Order yeast' })).toBe('3 things are due today. First: Order yeast');
  expect(reminderText('locked')).toBe(LOCKED_LINE);
});

describe('what is due', () => {
  const stamp = new Date(2027, 0, 4, 9); // a Monday
  let db: Db;
  beforeEach(async () => {
    db = await Db.create();
    migrate(db);
  });
  const task = (title: string, dueDate: string | null) => addTask(db, { title, dueDate }, stamp);
  const template = (title: string, weekday = 1) =>
    saveTemplate(db, { id: null, title, repeat: { kind: 'weekly', weekday }, items: ['a'] }, stamp);

  it('counts open tasks due that day, not overdue, later, undated or done ones', () => {
    task('old', '2027-01-03');
    task('Order yeast', '2027-01-04');
    setTaskDone(db, task('finished', '2027-01-04').id, true, stamp);
    task('Copy handouts', '2027-01-04');
    task('later', '2027-01-05');
    task('some day', null);
    expect(dueOn(db, '2027-01-04')).toEqual({ count: 2, first: 'Order yeast' });
    expect(dueOn(db, '2027-01-06')).toEqual({ count: 0, first: null });
  });

  it('counts a checklist that started that day while something is left, after the tasks', () => {
    const id = template('Mondays');
    startNow(db, id, '2027-01-04', stamp);
    expect(dueOn(db, '2027-01-04')).toEqual({ count: 1, first: 'Mondays' });
    expect(dueOn(db, '2027-01-05')).toEqual({ count: 0, first: null });
    task('Order yeast', '2027-01-04');
    expect(dueOn(db, '2027-01-04')).toEqual({ count: 2, first: 'Order yeast' });
    setItemDone(db, listChecklists(db, '2027-01-04').open[0]!.items[0]!.id, true, stamp);
    expect(dueOn(db, '2027-01-04')).toEqual({ count: 1, first: 'Order yeast' });
  });

  it('counts a checklist on the day it would start, and not the days after', () => {
    setActive(db, template('Fridays', 5), true, '2027-01-04', stamp);
    expect(dueOn(db, '2027-01-08')).toEqual({ count: 1, first: 'Fridays' });
    expect(dueOn(db, '2027-01-09')).toEqual({ count: 0, first: null });
    startDueChecklists(db, '2027-01-08', stamp);
    expect(dueOn(db, '2027-01-08')).toEqual({ count: 1, first: 'Fridays' });
  });

  it('does not count a start that a corrected date would not make', () => {
    setSchoolDates(db, { firstDay: null, lastDay: null, gradingPeriods: ['2027-01-04'] });
    const id = saveTemplate(db, { id: null, title: 'Grades', repeat: { kind: 'grading-period' }, items: ['a'] }, stamp);
    setActive(db, id, true, '2027-01-04', stamp);
    setSchoolDates(db, { firstDay: null, lastDay: null, gradingPeriods: ['2027-01-07'] });
    expect(dueOn(db, '2027-01-07')).toEqual({ count: 0, first: null });
  });

  it('holds the days with something due, and nothing else', () => {
    task('Order yeast', '2027-01-04');
    task('Copy handouts', '2027-03-04');
    task('too late', '2027-03-05');
    expect(dueDates(db, '2027-01-04', 60)).toEqual(new Set(['2027-01-04', '2027-03-04']));
  });

  it('knows the days at every change, and only them once locked', () => {
    let state = 'none';
    const vault = Object.assign(new EventEmitter(), {
      state: () => state,
      read: (fn: (d: Db) => unknown) => {
        if (state !== 'unlocked') throw new Error('locked');
        return fn(db);
      },
    });
    const whatIsDue = dueSource(vault as unknown as FeatureContext['vault'], { now: () => stamp });
    const becomes = (next: string) => {
      state = next;
      vault.emit('state', next);
    };
    becomes('locked');
    expect(whatIsDue('2027-01-04')).toBeNull(); // never unlocked

    becomes('unlocked');
    expect(whatIsDue('2027-01-04')).toEqual({ count: 0, first: null });
    const { id } = task('Order yeast', '2027-01-04');
    task('Copy handouts', '2027-01-05');
    vault.emit('changed', ['task']);
    expect(whatIsDue('2027-01-04')).toEqual(ONE);

    becomes('locked');
    expect(whatIsDue('2027-01-04')).toBe('locked');
    expect(whatIsDue('2027-01-05')).toBe('locked');
    expect(whatIsDue('2027-01-06')).toBeNull();

    becomes('unlocked');
    deleteTask(db, id);
    vault.emit('changed', ['task']);
    becomes('locked');
    expect(whatIsDue('2027-01-04')).toBeNull();
  });
});
