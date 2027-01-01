import { expect, it } from 'vitest';
import { isLongEnough } from './passcode';

it('counts characters after composing accents, not code units', () => {
  expect(isLongEnough('abcde')).toBe(false);
  expect(isLongEnough('abcdef')).toBe(true);
  expect(isLongEnough('🧪🧪🧪')).toBe(false);
  expect(isLongEnough('🧪🧪🧪🧪🧪🧪')).toBe(true);
  expect(isLongEnough('e\u0301e\u0301e\u0301')).toBe(false);
});
