import { describe, expect, it } from 'vitest';
import type { Criterion } from './percent';
import { keyOfLevel, levelForKey } from './score-keys';

const criterion = (...points: number[]): Criterion => ({
  id: 'c',
  name: 'C',
  weight: 1,
  levels: points.map((p) => ({ id: `l${p}`, points: p, description: '' })),
});
const pick = (c: Criterion, key: string) => levelForKey(c, key)?.points;

it('takes a digit for the level worth that many points', () => {
  const four = criterion(4, 3, 2, 1);
  expect(['1', '4', '5', '0', 'a', '12'].map((key) => pick(four, key))).toEqual([1, 4, undefined, undefined, undefined, undefined]);
  expect(four.levels.map((l) => keyOfLevel(four, l))).toEqual(['4', '3', '2', '1']);
  expect(pick(criterion(9, 5), '5')).toBe(5);
});

describe.each([
  ['a level worth nothing', criterion(4, 3, 2, 1, 0)],
  ['half points', criterion(2, 1.5, 1)],
  ['ten points', criterion(10, 5, 0)],
])('with %s', (_, c) => {
  it('takes a digit for the place counted from the fewest', () => {
    const fewestFirst = [...c.levels].reverse();
    fewestFirst.forEach((level, i) => {
      expect(levelForKey(c, String(i + 1))).toBe(level);
      expect(keyOfLevel(c, level)).toBe(String(i + 1));
    });
    expect(levelForKey(c, String(c.levels.length + 1))).toBeUndefined();
  });
});
