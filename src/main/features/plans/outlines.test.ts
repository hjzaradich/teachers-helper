// Saved outlines, with a real database behind a vault that is stood in for.
import { beforeEach, expect, it } from 'vitest';
import type { LessonOutline } from '../../../shared/draft-formats';
import { sampleAnswer, sampleRequests } from '../../handoff/samples';
import { keepDraft, readDraft } from '../../repos/drafts';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import type { HandoffParts } from '../handoff';
import { planApprovers } from './approve';
import { getOutline, missingInOutline, OUTLINES } from './outlines';
import { deletePlan, listPlans, savePlan } from './saved-plans';

const now = new Date('2027-01-06T08:00:00Z');
const later = new Date('2027-01-06T09:00:00Z');
const GONE = 'That outline is no longer there.';

let db: Db;
/** The tables of each write, as the screens hear of them. */
let changed: string[][];
const vault = {
  read: <T>(fn: (db: Db) => T) => fn(db),
  write: <T>(fn: (db: Db) => T, tables: string[]) => {
    const result = db.transaction(() => fn(db));
    changed.push(tables);
    return result;
  },
};

const [job] = sampleAnswer('lesson-outline')!.jobs;
const sample = (): LessonOutline => structuredClone(job.status === 'done' ? job.output : null) as LessonOutline;
const input = sampleRequests()['lesson-outline']!.jobs[0]!.input;
const approver = planApprovers({} as HandoffParts)['lesson-outline'];
const approve = (over: { unitId?: string | null; input?: unknown } = {}) =>
  approver.approve({ db, content: sample(), input, leftOut: [], unitId: 'u1', prepared: undefined, now, ...over });
const save = (id: string, content: unknown, unitId: string | null = 'u1') =>
  savePlan(vault, OUTLINES, { id, unitId, content }, later);

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  changed = [];
  db.run("INSERT INTO course(id, name, folder, position) VALUES('c1', 'Biology', 'Biology', 0)");
  for (const id of ['u1', 'u2']) db.run("INSERT INTO unit(id, course_id, name, folder, position) VALUES(?, 'c1', ?, ?, 0)", [id, id, id]);
});

it('makes an approved draft an outline in its unit, with the length of the class', () => {
  const id = approve();
  expect(approver.tables).toEqual(['lesson_outline']);
  expect(getOutline(db, id)).toEqual({
    id, unitId: 'u1', title: sample().title, updatedAt: now.toISOString(), content: sample(), unfinished: null, missing: null, classMinutes: 50,
  });
  expect(getOutline(db, approve({ input: { classMinutes: 'fifty' }, unitId: null }))).toMatchObject({ classMinutes: null, unitId: null });
});

it('still finds an outline whose unit was deleted, without a unit, and keeps what is typed in it', () => {
  const id = approve();
  db.run("DELETE FROM unit WHERE id = 'u1'");
  expect(listPlans(db, OUTLINES)).toMatchObject([{ id, unitId: null }]);
  expect(save(id, { ...sample(), title: 'Water' }, 'u1')).toEqual({ missing: null });
  expect(getOutline(db, id)).toMatchObject({ unitId: null, title: 'Water' });
});

it('makes what fits the whole version, and drops the unfinished one', () => {
  const id = approve();
  save(id, { ...sample(), title: '' });
  const content = { ...sample(), title: '  Water on the move ' };
  expect(save(id, content)).toEqual({ missing: null });
  expect(getOutline(db, id)).toMatchObject({
    title: 'Water on the move', content: { title: 'Water on the move' }, unfinished: null, updatedAt: later.toISOString(),
  });
  expect(readDraft(db, `outline:${id}`)).toBeNull();
});

it('keeps what does not fit beside the whole version, and has no list read again for it', () => {
  const id = approve();
  const content = { ...sample(), title: ' ' };
  expect(save(id, content)).toEqual({ missing: 'The outline needs a title.' });
  expect(getOutline(db, id)).toMatchObject({ title: sample().title, content: sample(), unfinished: content, missing: 'The outline needs a title.', updatedAt: now.toISOString() });
  expect(changed).toEqual([['draft']]);

  // The unit is saved all the same, and the lists show that.
  save(id, content, 'u2');
  expect(getOutline(db, id)).toMatchObject({ unitId: 'u2', unfinished: content });
  expect(changed[1]).toContain('lesson_outline');
  save(id, sample(), null);
  expect(getOutline(db, id)).toMatchObject({ unitId: null, unfinished: null });
  expect(changed[2]).toEqual(['lesson_outline', 'draft']);
});

it('takes an unfinished one that cannot be read for none', () => {
  const id = approve();
  keepDraft(db, `outline:${id}`, '{"title": "Osm', now);
  expect(getOutline(db, id)).toMatchObject({ unfinished: null, missing: null });
});

it('deletes the unfinished one too, and keeps nothing for an outline that is gone', () => {
  const id = approve();
  save(id, {});
  deletePlan(db, OUTLINES, id);
  expect(listPlans(db, OUTLINES)).toEqual([]);
  for (const content of [{}, sample()]) expect(() => save(id, content)).toThrow(GONE);
  expect(readDraft(db, `outline:${id}`)).toBeNull();
  expect(() => getOutline(db, id)).toThrow(GONE);
  expect(() => deletePlan(db, OUTLINES, id)).toThrow(GONE);
});

it.each<[string, (outline: LessonOutline) => unknown, string]>([
  ['a title', (o) => (o.days[0]!.segments[2]!.title = ''), 'Day 1, part 3 needs a title.'],
  ['the title of a day', (o) => (o.days[1]!.title = ' '), 'Day 2 needs a title.'],
  ['minutes that are not a number', (o) => Object.assign(o.days[0]!.segments[0]!, { minutes: '1o' }), 'Day 1, part 1 needs its minutes, as a whole number from 1 to 300.'],
  ['too many minutes', (o) => (o.days[0]!.segments[0]!.minutes = 301), 'Day 1, part 1 needs its minutes, as a whole number from 1 to 300.'],
  ['an answer', (o) => (o.days[1]!.segments[1]!.checkIns[1]!.answer = ''), 'Day 2, part 2, check-in 2 needs an answer.'],
  ['a goal', (o) => (o.objectives[1] = ''), 'Goal 2 needs text.'],
  ['every goal', (o) => (o.objectives = []), 'The outline needs at least one goal.'],
  ['every day', (o) => (o.days = []), 'The outline needs at least one day.'],
  ['every part', (o) => (o.days[1]!.segments = []), 'Day 2 needs at least one part.'],
  ['a long text', (o) => (o.days[0]!.segments[0]!.teacherDoes = 'x'.repeat(2001)), 'Day 1, part 1 has text under “You do” that is too long.'],
  ['a long list', (o) => (o.days[0]!.segments[0]!.uses = Array(16).fill('Pens')), 'Day 1, part 1 has too many things under “Needed”. There can be 15 at most.'],
  ['a field that no outline has', (o) => Object.assign(o.days[0]!, { mood: 'good' }), 'Something in this outline is missing or too long.'],
])('says where something is wrong: %s', (_, change, sentence) => {
  const outline = sample();
  change(outline);
  expect(missingInOutline(outline)).toBe(sentence);
  expect(approver.missing!(outline)).toBe(sentence);
});

it('has a sentence for any content, and none for an outline that fits', () => {
  expect(missingInOutline(sample())).toBeNull();
  const days = (...of: unknown[]) => ({ ...sample(), days: of });
  for (const content of [null, undefined, 7, 'text', [], {}, days(null), days({ title: 'Day', segments: [null] }), days({ title: 'Day', segments: 3 }), { ...sample(), __proto__: null, objectives: { 0: 'a' } }]) {
    expect(missingInOutline(content)).toMatch(/^[A-Z].*\.$/);
  }
});
