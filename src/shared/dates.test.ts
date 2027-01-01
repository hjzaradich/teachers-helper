import { expect, it } from 'vitest';
import { addDays, isRealDate, localDate, yearHint } from './dates';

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

it('refuses a year nobody means, such as the 0027 a date field makes of 27', () => {
  for (const text of ['0027-01-08', '0000-01-01', '1999-12-31', '2101-01-01']) expect(isRealDate(text), text).toBe(false);
  for (const text of ['2000-01-01', '2100-12-31']) expect(isRealDate(text), text).toBe(true);
});

it('asks for four digits only when the year is what is wrong', () => {
  expect(yearHint('0027-01-08')).toBe(' Type the year with four digits.');
  for (const text of ['2027-02-30', '', '27-1-8']) expect(yearHint(text), text).toBe('');
});
