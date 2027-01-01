import { expect, it } from 'vitest';
import { cleanName, shortened, withoutEnd } from './file-name';

it('takes out what a disk refuses, and puts a space there if asked to', () => {
  expect(cleanName(' ..a/b: \ud83d c\n', ' ')).toBe('a b c ');
  expect(cleanName(' ..a/b: \ud83d c\n', '')).toBe('ab c');
  expect(cleanName('Gel\u0378run', ' ')).toBe('Gel run'); // a character that does not exist
  expect(cleanName('Gel\u0378run', '')).toBe('Gelrun');
  expect(withoutEnd('Notes. .')).toBe('Notes');
});

it('shortens by whole characters', () => {
  expect(shortened('e\u0301e\u0301', 5)).toBe('e\u0301');
  expect(shortened('👩🏽‍🔬', 10)).toBe('');
});
