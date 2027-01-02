import { expect, it } from 'vitest';
import { agoText, isLate } from './waiting';

const NOW = new Date('2027-01-06T12:00:00Z').getTime();
const before = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

it.each([
  [0, 'just now'],
  [0.9, 'just now'],
  [1, '1 minute ago'],
  [59.9, '59 minutes ago'],
  [60, '1 hour ago'],
  [23 * 60 + 59, '23 hours ago'],
  [24 * 60, '1 day ago'],
  [50 * 60, '2 days ago'],
  [-90, 'just now'], // the clock was set back
])('%s minutes before is "%s"', (minutes, text) => expect(agoText(before(minutes), NOW)).toBe(text));

it('is late after three times as long as its kind takes', () => {
  expect(isLate('lab-draft', before(29.9), NOW)).toBe(false);
  expect(isLate('lab-draft', before(30), NOW)).toBe(true);
  expect(isLate('question-set', before(14.9), NOW)).toBe(false);
  expect(isLate('question-set', before(15), NOW)).toBe(true);
});
