import { expect, it } from 'vitest';
import { linesOf, onOneLine, withLines } from './any-content';

it('takes one thing from each line', () => {
  expect(linesOf('Board\n\n  \nRed, blue pens\n')).toEqual(['Board', 'Red, blue pens']);
  expect(linesOf('')).toEqual([]);
});

it('shows a point with line breaks on one line, so that it stays one point', () => {
  const breaks = ['Left side:\nplain water', 'a \r\n\r\n b', 'a\u2028b'];
  expect(breaks.map(onOneLine)).toEqual(['Left side: plain water', 'a b', 'a b']);
  // As typed, with the space after the last word.
  expect(onOneLine('Two  spaces ')).toBe('Two  spaces ');
});

it('leaves the points she did not change as they were, line breaks and all', () => {
  const lines = ['Left:\nwater', 'Right', 'Left:\nwater', 'Both:\nsalt'];
  expect(withLines(lines, 'Left: water\nRight side\nLeft: water\nBoth: salt')).toEqual(['Left:\nwater', 'Right side', 'Left:\nwater', 'Both:\nsalt']);
  expect(withLines(lines, 'Left: water\nRight\n\nLeft: water\nBoth: salt')).toEqual(lines);
  expect(withLines(lines, 'Right\nLeft: water\nBoth: salt')).toEqual(lines.slice(1));
  expect(withLines(lines, 'Left: water\nRight\nNew\nLeft: water\nBoth: salt')).toEqual([...lines.slice(0, 2), 'New', ...lines.slice(2)]);
  expect(withLines(['a', 'a'], 'a')).toEqual(['a']);
  expect(withLines(lines, '')).toEqual([]);
});
