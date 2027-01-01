import { expect, it } from 'vitest';
import { latestStart, nextStart } from './repeat';

const none = { firstDay: null, lastDay: null, gradingPeriods: [] };
const dates = { firstDay: '2026-08-17', lastDay: '2027-06-11', gradingPeriods: ['2027-01-25', '2026-11-02'] };

it.each([
  [{ kind: 'weekly', weekday: 1 }, '2027-01-06', '2027-01-04'], [{ kind: 'weekly', weekday: 1 }, '2027-01-04', '2027-01-04'],
  [{ kind: 'monthly', day: 31 }, '2027-02-28', '2027-02-28'], [{ kind: 'monthly', day: 31 }, '2027-02-27', '2027-01-31'],
  [{ kind: 'manual' }, '2027-01-06', null], [{ kind: 'year-end' }, '2027-05-28', null],
] as const)('%j on %s starts %s', (rule, today, start) => expect(latestStart(rule, today, none)).toBe(start));

it('uses the dates she typed', () => {
  expect(latestStart({ kind: 'year-end' }, '2027-05-28', dates)).toBe('2027-05-28');
  expect(latestStart({ kind: 'year-end' }, '2027-05-27', dates)).toBeNull();
  expect(latestStart({ kind: 'grading-period' }, '2027-01-06', dates)).toBe('2026-11-02');
});

it.each([
  [{ kind: 'weekly', weekday: 1 }, '2027-01-04', '2027-01-11'],
  [{ kind: 'monthly', day: 31 }, '2027-01-31', '2027-02-28'],
  [{ kind: 'monthly', day: 15 }, '2026-12-20', '2027-01-15'],
  [{ kind: 'grading-period' }, '2027-01-06', '2027-01-25'],
  [{ kind: 'year-end' }, '2027-01-06', '2027-05-28'],
  [{ kind: 'year-start' }, '2027-01-06', null],
  [{ kind: 'manual' }, '2027-01-06', null],
] as const)('%j after %s starts next on %s', (rule, today, next) => expect(nextStart(rule, today, dates)).toBe(next));

it('knows no next date without the school dates', () => {
  expect(nextStart({ kind: 'year-start' }, '2027-01-06', none)).toBeNull();
  expect(nextStart({ kind: 'grading-period' }, '2027-01-06', none)).toBeNull();
});
