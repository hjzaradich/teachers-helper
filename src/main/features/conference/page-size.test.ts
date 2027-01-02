import { expect, it } from 'vitest';
import { height, scoredColumns } from './page-size';

it('lists up to six scores in two columns, and more in three', () => {
  expect([1, 3, 5, 6, 7, 12].map(scoredColumns)).toEqual([2, 2, 2, 2, 3, 3]);
});

it('counts the rows that those columns make', () => {
  const page = { name: 'Ana', about: '', strengths: [], goal: '', listed: [], captions: [] };
  const of = (trend: number) => height({ ...page, trend }, { text: 11, picture: 150 });
  const row = of(5) - of(3); // three rows, and two
  expect(row).toBeCloseTo(8.5 * 1.3);
  expect([6, 7, 9].map(of)).toEqual([5, 5, 5].map(of));
  expect(of(10) - of(9)).toBeCloseTo(row);
});
