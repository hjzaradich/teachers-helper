import { beforeEach, expect, it } from 'vitest';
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
} from './checklists';
import { getSchoolDates, setSchoolDates } from './school';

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
  setSchoolDates(db, { firstDay: null, lastDay: '2027-06-11', gradingPeriods: [] }, '2027-01-06', now);
  expect(waiting()).toEqual({ next: '2027-05-28', passed: false });
  setSchoolDates(db, { firstDay: null, lastDay: '2027-01-08', gradingPeriods: [] }, '2027-01-06', now);
  expect(waiting()).toEqual({ next: null, passed: true });
});

it('starts what is due as soon as the school dates say so', () => {
  const id = save({ ...weekly, repeat: { kind: 'year-end' } });
  activate(id, '2027-01-06');
  setSchoolDates(db, { firstDay: null, lastDay: '2027-01-20', gradingPeriods: [] }, '2027-01-07', now);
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
  setSchoolDates(db, dates, '2027-01-06', now);
  expect(getSchoolDates(db)).toEqual({ ...dates, gradingPeriods: ['2026-11-02', '2027-01-25'] });
  const refuse = (change: object, sentence: string) =>
    expect(() => setSchoolDates(db, { ...dates, ...change }, '2027-01-06', now)).toThrow(sentence);
  refuse({ lastDay: '2026-08-16' }, 'The last day of school cannot be before the first day.');
  refuse({ gradingPeriods: ['2027-01-25', '2027-01-25'] }, 'Two grading periods start on the same day.');
  refuse({ firstDay: '2027-02-30' }, 'One of those dates is not a real date.');
  expect(getSchoolDates(db).firstDay).toBe('2026-08-17');
});
