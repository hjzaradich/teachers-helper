import { expect, it } from 'vitest';
import { linesOf } from './any-content';

it('takes one thing from each line', () => {
  expect(linesOf('Board\n\n  \nRed, blue pens\n')).toEqual(['Board', 'Red, blue pens']);
  expect(linesOf('')).toEqual([]);
});
