import { expect, it } from 'vitest';
import { kept } from './choose';

const a = { assignmentId: 'a', title: 'A', day: '2026-12-01', percent: 80 };
const b = { assignmentId: 'b', title: 'B', day: '2026-12-02', percent: 90 };

it('says which of the list are still there', () => {
  expect(kept([a, b], [a, b])).toEqual([true, true]);
  expect(kept([a, b], [b])).toEqual([false, true]);
  expect(kept([a, b], [])).toEqual([false, false]);
  // The order of the fields makes no difference.
  expect(kept([a], [{ percent: 80, day: '2026-12-01', title: 'A', assignmentId: 'a' }])).toEqual([true]);
});

it('is null for what was not in the list, was changed, is there twice or is out of order', () => {
  expect(kept([a], [b])).toBeNull();
  expect(kept([a, b], [{ ...a, percent: 81 }])).toBeNull();
  expect(kept([a, b], [a, a])).toBeNull();
  expect(kept([a, b], [b, a])).toBeNull();
});

it('tells two assignments apart that look the same', () => {
  const twin = { ...a, assignmentId: 'c' };
  expect(kept([a, twin], [twin])).toEqual([false, true]);
  expect(kept([a], [twin])).toBeNull();
});
