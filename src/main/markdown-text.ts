// What the pages of labs and those of students and rubrics do alike with texts as they were typed. How they
// escape them differs, and stays with each.

export const rawLinesOf = (text: string): string[] =>
  text
    .replaceAll('\0', '')
    .trim()
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);

/** On one line. A # at the end would be taken for the end of the heading. */
export const headingText = (text: string, escaped: (line: string) => string): string =>
  escaped(
    rawLinesOf(text)
      .map((line) => line.trim())
      .join(' '),
  ).replace(/(?<=^| )#+$/, '\\$&');

/** So that a line that begins with a number and a dot or bracket is not taken for an item of a list. */
export const notNumbered = (line: string): string => line.replace(/^(\d{1,9})(?=[.)](?:\s|$))/, '$1\\');
