import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { addDays } from '../../../shared/dates';
import { addTask, deleteTask, setTaskDone } from '../../repos/tasks';
import { classViewState } from '../../class-view-state';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import type { FeatureContext } from '../context';
import { saveTemplate, setActive, setItemDone, startDueChecklists, startNow, listChecklists } from './checklists';
import { dueDates, dueOn, dueSource, notifier, Reminders, reminderText, unnamedInClassView } from './reminders';
import { setSchoolDates } from './school-dates';

// Electron's notifications, as far as the reminder uses them.
interface Made extends NodeJS.EventEmitter {
  options: { title: string; body: string };
  show: Mock;
  close: Mock;
}
const mac = vi.hoisted(() => ({ made: [] as unknown[], supported: true }));
const made = () => mac.made as Made[];
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  class Notification extends EventEmitter {
    static isSupported = () => mac.supported;
    show = vi.fn();
    close = vi.fn();
    constructor(readonly options: { title: string; body: string }) {
      super();
      mac.made.push(this);
    }
  }
  return { Notification, app: { getName: () => "Teacher's Helper", on: () => {} } };
});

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
});

it('counts a changed time that is still ahead anew that day, and one that has passed not', () => {
  at(7, 0); look(); at(7, 30); look(); expect(shown).toHaveLength(1);
  at(8, 0); look(); time = '07:45'; at(8, 1); look(); expect(shown).toHaveLength(1);
  time = '09:00'; at(8, 2); look(); expect(shown).toHaveLength(1);
  at(9, 1); look(); at(9, 2); look(); expect(shown).toHaveLength(2);
});

it('says nothing when opened after the time', () => {
  at(8, 0); look(); at(8, 1); look();
  expect(shown).toEqual([]);
});

it.each([null, { count: 0, first: null }])('says nothing when nothing is due: %j', (nothing) => {
  due = nothing;
  at(7, 0); look(); at(7, 30); look();
  expect(shown).toEqual([]);
  // That time is used up for the day, but not a later one.
  due = ONE;
  at(7, 31); look();
  expect(shown).toEqual([]);
  time = '09:00'; at(9, 1); look();
  expect(shown).toHaveLength(1);
});

it('names nothing in class view, and stays silent there when nothing is due', () => {
  const classView = classViewState();
  const inClassView = (found: typeof due) => unnamedInClassView(() => found, classView)('2027-01-06');
  for (const found of [ONE, null, 'locked'] as const) expect(inClassView(found)).toBe(found);
  classView.set(true);
  expect(inClassView(ONE)).toBe('locked');
  expect(inClassView('locked')).toBe('locked');
  expect(inClassView(null)).toBeNull();
  expect(inClassView({ count: 0, first: null })).toBeNull();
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

it('tries again at the next look when what is due cannot be read', () => {
  let broken = true;
  reminders = new Reminders({
    now: () => now,
    getTime: () => time,
    whatIsDue: () => {
      if (broken) throw new Error('disk');
      return ONE;
    },
    show: (text) => shown.push(text),
  });
  at(7, 0); look();
  at(7, 30); expect(look).toThrow('disk');
  broken = false;
  at(7, 31); look(); at(7, 32); look();
  expect(shown).toHaveLength(1);
});

describe('the notification', () => {
  let vault: EventEmitter;
  let classView: FeatureContext['classView'];
  let show: (text: string) => void;
  const open = vi.fn();
  const NAMED = reminderText(ONE);
  beforeEach(() => {
    mac.made.length = 0;
    mac.supported = true;
    vault = new EventEmitter();
    classView = classViewState();
    show = notifier(open, vault as unknown as FeatureContext['vault'], classView);
  });
  afterEach(() => vi.restoreAllMocks());

  it('opens the window when clicked', () => {
    show(NAMED);
    expect(made()[0]!.options).toEqual({ title: "Teacher's Helper", body: NAMED });
    expect(made()[0]!.show).toHaveBeenCalled();
    made()[0]!.emit('click');
    expect(open).toHaveBeenCalled();
  });

  it('takes away what names something at a lock, and leaves the generic line', () => {
    show(NAMED);
    show(LOCKED_LINE);
    show(NAMED);
    vault.emit('state', 'unlocked');
    expect(made()[0]!.close).not.toHaveBeenCalled();
    vault.emit('state', 'locked');
    expect(made().map((n) => n.close.mock.calls.length)).toEqual([1, 0, 1]);
    vault.emit('state', 'locked');
    expect(made()[0]!.close).toHaveBeenCalledTimes(1); // dropped
  });

  it('takes away what names something when class view begins, and not when it ends', () => {
    show(NAMED);
    show(LOCKED_LINE);
    classView.set(true);
    expect(made().map((n) => n.close.mock.calls.length)).toEqual([1, 0]);
    show(LOCKED_LINE);
    made()[2]!.emit('click');
    expect(open).toHaveBeenCalled();
    expect(classView.isOn()).toBe(true);
    classView.set(false);
    expect(made()[2]!.close).not.toHaveBeenCalled();
  });

  it('logs a refusal without the text', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    show(NAMED);
    made()[0]!.emit('failed', {}, 'not allowed');
    expect(log.mock.calls).toEqual([['The Mac did not show the reminder', 'not allowed']]);
  });

  it('logs once where notifications are not supported', () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mac.supported = false;
    show(NAMED);
    show(NAMED);
    expect(mac.made).toEqual([]);
    expect(log.mock.calls).toEqual([['Notifications are not supported here, so no reminder is shown']]);
  });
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

  it('does not count the Monday that a list begun on Sunday is for', () => {
    setActive(db, template('Mondays'), true, '2027-01-10', stamp);
    expect(dueOn(db, '2027-01-11')).toEqual({ count: 0, first: null });
    expect(dueOn(db, '2027-01-18')).toEqual({ count: 1, first: 'Mondays' });
    expect([...dueDates(db, '2027-01-10', 9)]).toEqual(['2027-01-10', '2027-01-18']);
  });

  it('holds the days with something due, and nothing else', () => {
    task('Order yeast', '2027-01-04');
    task('Copy handouts', '2027-03-04');
    task('too late', '2027-03-05');
    expect(dueDates(db, '2027-01-04', 60)).toEqual(new Set(['2027-01-04', '2027-03-04']));
  });

  it('holds just the days that dueOn counts, reading each table once', () => {
    setSchoolDates(db, { firstDay: '2027-02-01', lastDay: '2027-03-12', gradingPeriods: ['2027-01-11', '2027-02-22'] });
    task('Order yeast', '2027-01-20');
    setTaskDone(db, task('finished', '2027-01-21').id, true, stamp);
    startNow(db, template('Begun'), '2027-01-06', stamp);
    setActive(db, template('Fridays', 5), true, '2027-01-04', stamp);
    for (const repeat of [{ kind: 'monthly', day: 31 }, { kind: 'grading-period' }, { kind: 'year-start' }, { kind: 'year-end' }] as const) {
      const id = saveTemplate(db, { id: null, title: repeat.kind, repeat, items: ['a'] }, stamp);
      setActive(db, id, true, '2027-01-04', stamp);
    }
    const days = Array.from({ length: 60 }, (_, offset) => addDays('2027-01-04', offset));
    const counted = days.filter((day) => dueOn(db, day).count > 0);
    const reads = [vi.spyOn(db, 'all'), vi.spyOn(db, 'get')];
    expect([...dueDates(db, '2027-01-04', 60)]).toEqual(counted);
    expect(reads[0]!.mock.calls.length + reads[1]!.mock.calls.length).toBeLessThanOrEqual(5);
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
