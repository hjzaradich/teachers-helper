import { expect, it } from 'vitest';
import { cut } from './cut';

it('leaves a text alone that fits, but for what is blank around it', () => {
  expect(cut('\n\u00c9lan\n\n  vital\t1\n', 100)).toEqual({ text: '\u00c9lan\n\n  vital\t1', complete: true });
  expect(cut('12345', 5)).toEqual({ text: '12345', complete: true });
});

it('gives null for a text with nothing to read in it', () => {
  for (const text of ['', ' \n\n\t']) expect(cut(text, 10)).toBeNull();
});

it('cuts at a paragraph, or else at a word', () => {
  expect(cut('one two\nthree four', 12)).toEqual({ text: 'one two', complete: false });
  expect(cut('one two\nthree four', 7)).toEqual({ text: 'one two', complete: false });
  expect(cut('one two three', 9)).toEqual({ text: 'one two', complete: false });
});

it('does not give up most of the text for the sake of a paragraph or a word', () => {
  expect(cut(`Title\n${'word '.repeat(100)}`, 98)!.text).toHaveLength(95);
  expect(cut(`a ${'x'.repeat(100)}`, 50)).toEqual({ text: `a ${'x'.repeat(48)}`, complete: false });
});

it('never cuts a character in two', () => {
  expect(cut('\u{1f9ec}'.repeat(10), 5)).toEqual({ text: '\u{1f9ec}'.repeat(2), complete: false });
});
