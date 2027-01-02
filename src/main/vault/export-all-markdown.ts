// What the pages of students and rubrics in the export have in common. Each function takes texts as they
// were typed, and what it gives reads back as typed: nothing in them is taken for Markdown. Unlike the
// pages of labs (`features/labs/markdown.ts`), a line that she began with a dash stays that line.

const HARD_SPACE = '\u00a0';

export const page = (blocks: string[]): string => `${blocks.join('\n\n')}\n`;

/** On one line. A # at the end would be taken for the end of the heading. */
export const heading = (text: string): string => escaped(linesOf(text).map((line) => line.trim()).join(' ')).replace(/(?<=^| )#+$/, '\\$&');

/**
 * Keeps the lines, how far in they begin, and the empty ones between them. Two spaces at the end of a line
 * are a line break. Spaces that Markdown would drop, or take for code, become ones that it shows.
 */
export const typed = (text: string): string =>
  linesOf(text)
    .map((line, i, lines) => {
      if (!line) return i > 0 && !lines[i - 1] ? HARD_SPACE : ''; // the first empty line begins a paragraph
      const indent = /^\s*/.exec(line)![0];
      return HARD_SPACE.repeat(indent.replaceAll('\t', '    ').length) + escapedLine(line.slice(indent.length));
    })
    .join('\n')
    .replace(/(?<=[^\n])\n(?=[^\n])/g, '  \n');

/** One list. Lines that are not as far in as the text of their item would end it. */
export const bullets = (texts: string[]): string =>
  texts.map((text) => `- ${typed(text).replace(/\n(?=[^\n])/g, '\n  ')}`).join('\n');

const linesOf = (text: string): string[] =>
  text
    .replaceAll('\0', '')
    .trim()
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)
    .map((line) => line.trimEnd());

/** What only has a meaning at the start of a line: headings, lists, quotes, rules, and the line under a heading or in a table. */
const LINE_START = /^(?:#{1,6}(?=\s|$)|[-+](?=\s|$)|>|=+$|[-:|\s]*-[-:|\s]*$)/;

const escapedLine = (line: string): string =>
  LINE_START.test(line)
    ? `\\${escaped(line)}`
    : escaped(line).replace(/^(\d{1,9})(?=[.)](?:\s|$))/, '$1\\');

/** Puts a backslash only where Markdown could see something else than she typed, to keep it readable as plain text. */
const escaped = (line: string): string =>
  line.replace(/[\\`[*~]|<(?=[a-z/!?]|\S*@)|&(?=#?\w+;)|_+/gi, (found, at: number) => {
    const insideWord = /[\p{L}\p{N}]$/u.test(line.slice(0, at)) && /^[\p{L}\p{N}]/u.test(line.slice(at + found.length));
    // About, as in "~5 mL", strikes nothing out.
    const about = found === '~' && /^\d/.test(line.slice(at + 1)) && /(?:^|\s)$/.test(line.slice(0, at));
    return about || (found.startsWith('_') && insideWord) ? found : found.replace(/./g, '\\$&');
  });
