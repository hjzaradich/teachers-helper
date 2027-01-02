// Reads content that can be anything. What is not of the kind that is asked for is empty.

export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** One for each line that has something on it. */
export const linesOf = (text: string): string[] => text.split('\n').filter((line) => line.trim() !== '');

/** For a field with one point on each line, where a line break inside a point would make two of it. */
export const onOneLine = (point: string): string => point.replace(/\s*[\n\r\v\f\u0085\u2028\u2029]\s*/g, ' ');

/**
 * What such a field holds after an edit. `lines` is what was there before. She changes one stretch of it at a time, so
 * the lines before and after that are still the old ones, and keep the line breaks that the field does not show.
 */
export function withLines(lines: string[], text: string): string[] {
  const shown = lines.map(onOneLine);
  const next = linesOf(text);
  const most = Math.min(shown.length, next.length);
  let before = 0;
  while (before < most && next[before] === shown[before]) before += 1;
  let after = 0;
  while (after < most - before && next.at(-1 - after) === shown.at(-1 - after)) after += 1;
  return [...lines.slice(0, before), ...next.slice(before, next.length - after), ...lines.slice(lines.length - after)];
}
