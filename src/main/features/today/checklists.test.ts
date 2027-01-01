import { beforeEach, expect, it } from 'vitest';
import type { SchoolDates } from '../../../shared/contract/today';
import type { RepeatRule } from '../../../shared/content-formats';
import { starterChecklists as starters } from '../../content';
import { listTasks } from '../../repos/tasks';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import {
  deleteTemplate,
  history as historyOf,
  listChecklists,
  makeTask,
  saveTemplate,
  seedChecklists,
  setActive,
  setItemDone,
  startDueChecklists,
  startNow,
  startOfDay,
} from './checklists';
import { getSchoolDates, setSchoolDates } from './school-dates';

const now = new Date('2027-01-06T08:00:00Z');
const weekly = { id: null, title: 'Mondays', repeat: { kind: 'weekly', weekday: 1 }, items: ['one', 'two'] } as const;
let db: Db;
let weeklyOnMonday: string;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  weeklyOnMonday = save({ ...weekly });
});

type Input = Parameters<typeof saveTemplate>[1];
const save = (input: Omit<Input, 'items'> & { items: readonly string[] }) =>
  saveTemplate(db, { ...input, items: [...input.items] }, now);
const activate = (id: string, today: string) => setActive(db, id, true, today, now);
const all = (today = '2027-01-06') => listChecklists(db, today);
const open = () => all().open;
const templates = (d: Db) => listChecklists(d, '2027-01-06').templates;
const first = (d: Db) => templates(d).find((t) => t.draft)!.id;
const history = (_: Db, id = weeklyOnMonday) => historyOf(db, id);
const tickFirstItem = () => setItemDone(db, open()[0]!.items[0]!.id, true, now);
/** Both steps of saving the school dates, as the handler takes them. */
const setDates = (dates: Partial<SchoolDates>, today: string) => {
  setSchoolDates(db, { firstDay: null, lastDay: null, gradingPeriods: [], ...dates });
  startDueChecklists(db, today, now);
};
const saveAs = (repeat: RepeatRule) => save({ ...weekly, repeat });
const startedOn = () => open().map((c) => c.startedOn);
const ticked = () => open()[0]!.items.map((i) => i.done);
const waitingOf = (id: string, today: string) => all(today).templates.find((t) => t.id === id)!.waiting;

it('starts one checklist after weeks away, and keeps the old one', () => {
  activate(weeklyOnMonday, '2027-01-06'); tickFirstItem();
  expect(startDueChecklists(db, '2027-01-10', now)).toBe(0);
  expect(startDueChecklists(db, '2027-02-03', now)).toBe(1); expect(startDueChecklists(db, '2027-02-03', now)).toBe(0);
  expect(open().map((c) => c.startedOn)).toEqual(['2027-02-01']);
  expect(history(db)[0]).toMatchObject({ startedOn: '2027-01-06', closed: true });
  expect(history(db)[0]!.items.map((i) => i.done)).toEqual([true, false]);
  expect(open()[0]!.items.map((i) => i.done)).toEqual([false, false]);
});

it('does not bring back a starter she deleted', () => {
  seedChecklists(db, starters, now); deleteTemplate(db, first(db), now); seedChecklists(db, starters, now);
  expect(templates(db).filter((t) => t.title !== 'Mondays')).toHaveLength(starters.length - 1);
});

it('adds starters turned off and marked as drafts, once', () => {
  expect(seedChecklists(db, starters, now)).toBe(starters.length);
  expect(seedChecklists(db, starters, now)).toBe(0);
  const added = templates(db).slice(1);
  expect(added.map((t) => t.title)).toEqual(starters.map((s) => s.title));
  expect(added.every((t) => t.draft && !t.active)).toBe(true);
  expect(added[0]).toMatchObject({ items: starters[0]!.items, repeat: starters[0]!.repeat });
  expect(open()).toEqual([]);
});

it('saves her own turned off and without the draft mark, and an edit takes the mark off a starter', () => {
  expect(templates(db)[0]).toMatchObject({ draft: false, active: false, items: ['one', 'two'] });
  seedChecklists(db, starters, now);
  const id = first(db);
  save({ id, title: '  Mine now ', repeat: { kind: 'manual' }, items: [' a ', '', 'b'] });
  expect(templates(db).find((t) => t.id === id)).toMatchObject({ title: 'Mine now', draft: false, items: ['a', 'b'] });
});

it('changes the next one started, not the one in use', () => {
  activate(weeklyOnMonday, '2027-01-06');
  save({ ...weekly, id: weeklyOnMonday, title: 'New title', items: ['three'] });
  expect(open()[0]).toMatchObject({ title: 'Mondays' });
  expect(open()[0]!.items.map((i) => i.text)).toEqual(['one', 'two']);
  startDueChecklists(db, '2027-01-11', now);
  expect(open()[0]).toMatchObject({ title: 'New title' });
});

it.each([
  [{ title: ' ' }, 'Give the checklist a title.'],
  [{ title: 'x'.repeat(201) }, 'That title is too long. Keep it to 200 characters.'],
  [{ items: [' '] }, 'Add at least one item.'],
  [{ items: Array(101).fill('x') }, 'A checklist can have up to 100 items.'],
  [{ items: ['x'.repeat(501)] }, 'One of the items is too long. Keep each to 500 characters.'],
])('refuses %#', (change, sentence) => {
  expect(() => save({ ...weekly, ...change })).toThrow(sentence);
  expect(templates(db)).toHaveLength(1);
});

it('keeps the ticks when turned off and on again, and starts nothing for the time it was off', () => {
  activate(weeklyOnMonday, '2027-01-06'); tickFirstItem();
  setActive(db, weeklyOnMonday, false, '2027-01-07', now);
  expect(startDueChecklists(db, '2027-01-11', now)).toBe(0);
  activate(weeklyOnMonday, '2027-01-08');
  expect(open()).toHaveLength(1);
  expect(open()[0]!.items[0]!.done).toBe(true);
  expect(history(db)).toEqual([]);
  // Turned on again in a later week, it starts at once.
  setActive(db, weeklyOnMonday, false, '2027-01-08', now);
  activate(weeklyOnMonday, '2027-01-20');
  expect(open().map((c) => c.startedOn)).toEqual(['2027-01-20']);
  expect(history(db)).toHaveLength(1);
});

it('waits for its date, and says when that is', () => {
  const id = save({ ...weekly, repeat: { kind: 'year-end' } });
  const waiting = () => all().templates.find((t) => t.id === id)!.waiting;
  expect(waiting()).toBeNull(); // turned off
  activate(id, '2027-01-06');
  expect(open()).toEqual([]);
  expect(waiting()).toEqual({ next: null, passed: false });
  setDates({ lastDay: '2027-06-11' }, '2027-01-06');
  expect(waiting()).toEqual({ next: '2027-05-28', passed: false });
  setDates({ lastDay: '2027-01-08' }, '2027-01-06');
  expect(waiting()).toEqual({ next: null, passed: true });
});

it('starts what is due as soon as the school dates say so', () => {
  const id = save({ ...weekly, repeat: { kind: 'year-end' } });
  activate(id, '2027-01-06');
  setDates({ lastDay: '2027-01-20' }, '2027-01-07');
  expect(open().map((c) => c.startedOn)).toEqual(['2027-01-06']);
});

it('starts a manual one only by hand, with no switch', () => {
  const id = save({ ...weekly, repeat: { kind: 'manual' } });
  expect(() => activate(id, '2027-01-06')).toThrow('Use Start now');
  startNow(db, id, '2027-01-06', now);
  startNow(db, id, '2027-01-07', now);
  expect(open().map((c) => c.startedOn)).toEqual(['2027-01-07']);
  expect(history(db, id)).toHaveLength(1);
});

it('closes the checklist in use when its template is deleted', () => {
  activate(weeklyOnMonday, '2027-01-06');
  deleteTemplate(db, weeklyOnMonday, now);
  expect(open()).toEqual([]);
  expect(db.get('SELECT count(*) AS n FROM checklist_item')).toEqual({ n: 2 }); // still in the data
});

it('makes a task from an item and leaves the item alone', () => {
  activate(weeklyOnMonday, '2027-01-06');
  const item = open()[0]!.items[1]!;
  expect(makeTask(db, item.id, '2027-01-08', now)).toMatchObject({ title: 'two', dueDate: '2027-01-08', source: 'checklist' });
  expect(listTasks(db)).toHaveLength(1);
  expect(open()[0]!.items[1]).toEqual(item);
});

it('refuses to tick what has been replaced', () => {
  activate(weeklyOnMonday, '2027-01-06');
  const old = open()[0]!.items[0]!.id;
  startNow(db, weeklyOnMonday, '2027-01-06', now);
  expect(() => setItemDone(db, old, true, now)).toThrow('A newer one has taken its place.');
});

it('keeps school dates in order, and refuses ones that cannot be', () => {
  const dates = { firstDay: '2026-08-17', lastDay: '2027-06-11', gradingPeriods: ['2027-01-25', '2026-11-02'] };
  setSchoolDates(db, dates);
  expect(getSchoolDates(db)).toEqual({ ...dates, gradingPeriods: ['2026-11-02', '2027-01-25'] });
  const refuse = (change: object, sentence: string) =>
    expect(() => setSchoolDates(db, { ...dates, ...change })).toThrow(sentence);
  refuse({ lastDay: '2026-08-16' }, 'The last day of school cannot be before the first day.');
  refuse({ gradingPeriods: ['2027-01-25', '2027-01-25'] }, 'Two grading periods start on the same day.');
  refuse({ firstDay: '2027-02-30' }, 'One of those dates is not a real date.');
  const year = 'One of those dates is not a real date. Type the year with four digits.';
  refuse({ lastDay: '0027-06-11' }, year);
  refuse({ firstDay: '2027-02-30', gradingPeriods: ['0027-01-25'] }, year); // also when it is not the first wrong one
  expect(getSchoolDates(db).firstDay).toBe('2026-08-17');
});

it.each<['grading-period' | 'year-start' | 'year-end', Partial<SchoolDates>, string]>([
  ['grading-period', { gradingPeriods: ['2027-01-25'] }, '2027-01-25'],
  ['year-start', { firstDay: '2027-02-08' }, '2027-01-25'],
  ['year-end', { lastDay: '2027-02-08' }, '2027-01-25'],
])('starts a %s one turned on on the day it is due', (kind, dates, today) => {
  setDates(dates, '2027-01-06');
  const id = saveAs({ kind });
  activate(id, today);
  expect(startedOn()).toEqual([today]);
  expect(waitingOf(id, today)).toBeNull();
});

it('starts one as if just turned on, when the repeat changes and none is in use', () => {
  const id = saveAs({ kind: 'year-end' });
  activate(id, '2027-01-06');
  saveTemplate(db, { ...weekly, id, items: ['one', 'two'] }, new Date(2027, 0, 12, 9));
  expect(startedOn()).toEqual(['2027-01-12']);
  expect(waitingOf(id, '2027-01-12')).toBeNull();
  expect(startDueChecklists(db, '2027-01-12', now)).toBe(0);
});

const activeSince = (id: string) =>
  db.get<{ active_since: string | null }>('SELECT active_since FROM checklist_template WHERE id = ?', [id])!.active_since;

it('leaves the one in use open when the repeat changes, until the next date of the new one', () => {
  activate(weeklyOnMonday, '2027-01-04'); tickFirstItem();
  const before = open();
  // On a Wednesday, to Tuesdays: yesterday's Tuesday does not count.
  const tuesday = { kind: 'weekly', weekday: 2 } as const;
  saveTemplate(db, { id: weeklyOnMonday, title: 'Tuesdays', repeat: tuesday, items: ['three'] }, new Date(2027, 0, 6, 9));
  expect(open()).toEqual(before);
  expect(startDueChecklists(db, '2027-01-06', now)).toBe(0);
  expect(startDueChecklists(db, '2027-01-11', now)).toBe(0);
  expect(open()).toEqual(before);
  expect(startDueChecklists(db, '2027-01-12', now)).toBe(1);
  expect(startedOn()).toEqual(['2027-01-12']);
});

it('does not move the day it was turned on when only the words change', () => {
  activate(weeklyOnMonday, '2027-01-04');
  saveTemplate(db, { ...weekly, id: weeklyOnMonday, title: 'Renamed', items: ['three'] }, new Date(2027, 0, 6, 9));
  expect(activeSince(weeklyOnMonday)).toBe('2027-01-04');
});

it('leaves the one in use alone when an edit makes nothing due', () => {
  activate(weeklyOnMonday, '2027-01-06'); tickFirstItem();
  const before = open();
  // Other words and the same repeat, then a repeat with no start since the one in use.
  save({ ...weekly, id: weeklyOnMonday, title: 'Renamed', items: ['three'] });
  save({ ...weekly, id: weeklyOnMonday, repeat: { kind: 'monthly', day: 1 } });
  expect(open()).toEqual(before);
});

it('keeps the ticks when the first day of a grading period is corrected, and starts the next period', () => {
  setDates({ gradingPeriods: ['2027-01-25', '2027-03-29'] }, '2027-01-06');
  const id = saveAs({ kind: 'grading-period' });
  activate(id, '2027-01-06');
  expect(startDueChecklists(db, '2027-01-25', now)).toBe(1);
  tickFirstItem();
  setDates({ gradingPeriods: ['2027-01-26', '2027-03-29'] }, '2027-01-26');
  expect(startDueChecklists(db, '2027-01-27', now)).toBe(0);
  expect(startedOn()).toEqual(['2027-01-25']);
  expect(ticked()).toEqual([true, false]);
  expect(startDueChecklists(db, '2027-03-29', now)).toBe(1);
  expect(startedOn()).toEqual(['2027-03-29']);
});

it('keeps the end-of-year one when the last day moves, and starts the next school year', () => {
  setDates({ lastDay: '2027-06-11' }, '2027-01-06');
  const id = saveAs({ kind: 'year-end' });
  activate(id, '2027-01-06');
  expect(startDueChecklists(db, '2027-05-28', now)).toBe(1);
  tickFirstItem();
  setDates({ lastDay: '2027-06-18' }, '2027-06-07');
  expect(startDueChecklists(db, '2027-06-08', now)).toBe(0);
  expect(ticked()).toEqual([true, false]);
  setDates({ lastDay: '2028-06-09' }, '2027-08-20');
  expect(startDueChecklists(db, '2028-05-26', now)).toBe(1);
  expect(startedOn()).toEqual(['2028-05-26']);
});

it('keeps a start-of-year one begun early by hand when its date comes', () => {
  setDates({ firstDay: '2027-08-16' }, '2027-01-06');
  const id = saveAs({ kind: 'year-start' });
  activate(id, '2027-01-06');
  startNow(db, id, '2027-07-20', now); tickFirstItem();
  expect(startDueChecklists(db, '2027-08-02', now)).toBe(0);
  expect(ticked()).toEqual([true, false]);
});

it('has something to do at a first unlock and in a new week, and otherwise nothing', () => {
  const needed = (day: number) => startOfDay(new Date(2027, 0, day, 9), starters).needed(db);
  expect(needed(6)).toBe(true);
  startOfDay(new Date(2027, 0, 6, 9), starters).run(db);
  expect(needed(6)).toBe(false);
  activate(weeklyOnMonday, '2027-01-06');
  expect(needed(10)).toBe(false);
  expect(needed(11)).toBe(true);
});

const againOf = (id: string, today: string) => all(today).templates.find((t) => t.id === id)!.again;
const nextOn = (next: string) => ({ next, atNextUnlock: false });
const NEEDS_DATES = { next: null, atNextUnlock: false };

it('keeps a weekly one begun on Sunday when Monday comes, and starts the Monday after', () => {
  activate(weeklyOnMonday, '2027-01-10'); tickFirstItem();
  expect(againOf(weeklyOnMonday, '2027-01-10')).toEqual(nextOn('2027-01-18'));
  expect(startDueChecklists(db, '2027-01-11', now)).toBe(0);
  expect(startDueChecklists(db, '2027-01-17', now)).toBe(0);
  expect(ticked()).toEqual([true, false]);
  expect(startDueChecklists(db, '2027-01-18', now)).toBe(1);
  expect(startedOn()).toEqual(['2027-01-18']);
});

it.each([['2027-01-08', 0], ['2027-01-07', 1]])('counts one begun by hand on %s as the one for Monday or not', (day, started) => {
  activate(weeklyOnMonday, '2027-01-04');
  startNow(db, weeklyOnMonday, day, now);
  expect(againOf(weeklyOnMonday, day)).toEqual(nextOn(started ? '2027-01-11' : '2027-01-18'));
  expect(startDueChecklists(db, '2027-01-11', now)).toBe(started);
});

it('keeps a monthly one begun on January 31 when February comes', () => {
  const id = saveAs({ kind: 'monthly', day: 1 });
  activate(id, '2027-01-31'); tickFirstItem();
  expect(againOf(id, '2027-01-31')).toEqual(nextOn('2027-03-01'));
  expect(startDueChecklists(db, '2027-02-01', now)).toBe(0);
  expect(ticked()).toEqual([true, false]);
  expect(startDueChecklists(db, '2027-03-01', now)).toBe(1);
});

it('keeps the ticks of a Sunday list when it is turned off and on again on Monday', () => {
  activate(weeklyOnMonday, '2027-01-10'); tickFirstItem();
  setActive(db, weeklyOnMonday, false, '2027-01-11', now);
  activate(weeklyOnMonday, '2027-01-11');
  expect(startDueChecklists(db, '2027-01-11', now)).toBe(0);
  expect(ticked()).toEqual([true, false]);
  expect(startDueChecklists(db, '2027-01-18', now)).toBe(1);
});

it('starts on its date after the repeat changes from weekly to the end of the year', () => {
  setDates({ lastDay: '2027-02-05' }, '2027-01-04');
  activate(weeklyOnMonday, '2027-01-04');
  const yearEnd = { ...weekly, id: weeklyOnMonday, repeat: { kind: 'year-end' as const }, items: ['one'] };
  saveTemplate(db, yearEnd, new Date(2027, 0, 6, 9));
  expect(againOf(weeklyOnMonday, '2027-01-06')).toEqual(nextOn('2027-01-22'));
  expect(startDueChecklists(db, '2027-01-21', now)).toBe(0);
  expect(startDueChecklists(db, '2027-01-22', now)).toBe(1);
  expect(againOf(weeklyOnMonday, '2027-01-22')).toEqual(NEEDS_DATES);
});

it('says when one in use starts again only while it is on and in use', () => {
  expect(againOf(weeklyOnMonday, '2027-01-06')).toBeNull(); // off
  activate(weeklyOnMonday, '2027-01-06');
  expect(againOf(weeklyOnMonday, '2027-01-06')).toEqual(nextOn('2027-01-11'));
  setActive(db, weeklyOnMonday, false, '2027-01-06', now);
  expect(againOf(weeklyOnMonday, '2027-01-06')).toBeNull();
  const waits = saveAs({ kind: 'year-end' });
  activate(waits, '2027-01-06');
  expect(againOf(waits, '2027-01-06')).toBeNull();
});

it('passes over a date that the one in use counts for', () => {
  setDates({ gradingPeriods: ['2027-01-25', '2027-03-29'] }, '2027-01-06');
  const id = saveAs({ kind: 'grading-period' });
  activate(id, '2027-01-06');
  startNow(db, id, '2027-01-20', now);
  expect(againOf(id, '2027-01-20')).toEqual(nextOn('2027-03-29'));
  setDates({ gradingPeriods: ['2027-01-25'] }, '2027-01-20');
  expect(againOf(id, '2027-01-20')).toEqual(NEEDS_DATES);
});

it('says so when the next one comes at the next unlock', () => {
  activate(weeklyOnMonday, '2027-01-04');
  // On a Wednesday, to Wednesdays.
  const wednesday = { ...weekly, id: weeklyOnMonday, repeat: { kind: 'weekly' as const, weekday: 3 }, items: ['one'] };
  saveTemplate(db, wednesday, new Date(2027, 0, 6, 9));
  expect(againOf(weeklyOnMonday, '2027-01-06')).toEqual({ next: null, atNextUnlock: true });
  expect(startDueChecklists(db, '2027-01-06', now)).toBe(1);
});
