import { expect, it } from 'vitest';
import { addDays, isRealDate, localDate } from './dates';

it('counts days across a clock change and a leap day', () => {
  expect(addDays('2027-03-13', 2)).toBe('2027-03-15');
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  expect(localDate(new Date(2027, 0, 4, 23, 59))).toBe('2027-01-04');
});

it('counts backwards and into another year', () => {
  expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  expect(addDays('2027-11-06', 2)).toBe('2027-11-08');
  expect(addDays('2027-01-04', 0)).toBe('2027-01-04');
});

it('knows a day that exists', () => {
  expect(isRealDate('2028-02-29')).toBe(true);
  for (const text of ['2027-02-29', '2027-1-5', '', '2027-01-05T00:00:00Z']) expect(isRealDate(text), text).toBe(false);
});
