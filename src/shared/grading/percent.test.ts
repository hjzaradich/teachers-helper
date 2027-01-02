import { expect, it } from 'vitest';
import { isComplete, total, type Criterion } from './percent';

// A criterion whose level ids are their points.
const c = (id: string, weight: number, points = [4, 3, 2, 1]): Criterion => ({
  id,
  name: id,
  weight,
  levels: points.map((p) => ({ id: String(p), points: p, description: '' })),
});

it('weighs criteria', () =>
  expect(total([c('a', 1), c('b', 2), c('c', 0.5)], { a: '4', b: '3', c: '2' })).toEqual({ points: 11, outOf: 14, percent: 78.6 }));

it('has no total until every criterion has a level', () => {
  expect(total([c('a', 1), c('b', 1)], { a: '4' })).toBeNull();
  expect(total([c('a', 1)], { a: 'gone' })).toBeNull();
});

it('is not fooled by how computers add', () =>
  expect(total([c('a', 0.1), c('b', 0.2)], { a: '4', b: '4' })).toMatchObject({ outOf: 1.2, percent: 100 }));

it('rounds a half up, even one that is stored just below it', () => {
  // 201 of 400 is 50.25 percent, which dividing gives as 50.24999999999999.
  expect(total([c('a', 1, [400, 201])], { a: '201' })!.percent).toBe(50.3);
});

it('is complete only with a level the criterion has', () => {
  const both = [c('a', 1), c('b', 1)];
  expect(isComplete(both, { a: '4', b: '1' })).toBe(true);
  expect(isComplete(both, { a: '4' })).toBe(false);
  expect(isComplete(both, { a: '4', b: 'gone' })).toBe(false);
});

it('ignores a choice for a criterion that is gone', () =>
  expect(total([c('a', 1)], { a: '3', old: '4' })).toEqual({ points: 3, outOf: 4, percent: 75 }));

it('takes the most points as the top, in any order of levels', () =>
  expect(total([c('a', 1, [1, 4, 2])], { a: '4' })).toEqual({ points: 4, outOf: 4, percent: 100 }));

it('has no percent when nothing can be earned', () => {
  expect(total([c('a', 1, [0])], { a: '0' })).toBeNull();
  expect(total([], {})).toBeNull();
});

it('can be zero percent', () => expect(total([c('a', 1, [4, 0])], { a: '0' })).toEqual({ points: 0, outOf: 4, percent: 0 }));
