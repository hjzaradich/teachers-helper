// Turns texts as they were typed into Markdown that reads well as plain text too. What was typed never turns
// into markup, apart from lists with "- ", which stay lists.
import { isWritten } from '../shared/labs/words';

/** A page from its blocks: headings, paragraphs, lists and tables. */
export function pageOf(blocks: string[]): string {
  const apart = blocks.flatMap((block, i) =>
    // Two lists with nothing between them would be read as one.
    block.startsWith('- ') && /^- /m.test(blocks[i - 1] ?? '') ? ['<!-- -->', block] : [block],
  );
  return `${apart.join('\n\n')}\n`;
}

/** A heading with what is under it, or nothing at all. */
export const part = (title: string, content: string[], level: 2 | 3 = 2): string[] =>
  content.length > 0 ? [`${'#'.repeat(level)} ${title}`, ...content] : [];

export const paragraphs = (...texts: string[]): string[] => texts.filter(isWritten).map(typed);

export const bullets = (texts: string[]): string[] => list(texts, () => '- ');

export const numbered = (texts: string[]): string[] => list(texts, (i) => `${i + 1}. `);

function list(texts: string[], marker: (i: number) => string): string[] {
  const items = texts.filter(isWritten).map((text, i) => {
    // Lines that are not as far in as the text of the item would end the list.
    const indent = ' '.repeat(marker(i).length);
    return marker(i) + typed(text).replace(/\n(?=[^\n])/g, `\n${indent}`);
  });
  return items.length > 0 ? [items.join('\n')] : [];
}

/** The first row holds the headings. The columns line up in plain text too. */
export function table(rows: string[][]): string {
  const cells = rows.map((row) =>
    row.map((cell) => linesOf(cell).map(escaped).join(' <br> ').replaceAll('|', '\\|')),
  );
  const widths = cells[0]!.map((_, column) => Math.max(3, ...cells.map((row) => row[column]!.length)));
  const [head, ...body] = cells.map((row) => `| ${row.map((cell, i) => cell.padEnd(widths[i]!)).join(' | ')} |`);
  return [head, `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`, ...body].join('\n');
}

/** On one line. A # at the end would be taken for the end of the heading. */
export const heading = (text: string): string => escaped(linesOf(text).join(' ')).replace(/(?<=^| )#+$/, '\\$&');

/** A line that is meant as an item of a list. One with nothing but marks is not. */
const LIST_ITEM = /^-\s+(.*[^-:|\s].*)$/;

/**
 * Keeps the lines, the empty lines between them, and lists with "- ", also one inside another.
 * Two spaces at the end of a line are a line break.
 */
export function typed(text: string): string {
  let out = '';
  // For each list item that the line before is part of, how far in it was typed. The outermost comes first.
  const items: number[] = [];
  let emptyBefore = false;
  for (const raw of rawLinesOf(text)) {
    const line = raw.trim();
    if (!line) {
      emptyBefore = true;
      continue;
    }
    const indent = /^\s*/.exec(raw)![0].replaceAll('\t', '    ').length;
    const depthBefore = items.length;
    while (items.length > 0 && items.at(-1)! >= indent) items.pop();
    const [, item] = LIST_ITEM.exec(line) ?? [];
    // Without an empty line, a line after a list would be read as part of its last item.
    const apart = emptyBefore || (item === undefined && items.length < depthBefore);
    if (out) out += apart ? '\n\n' : item === undefined ? '  \n' : '\n';
    out += '  '.repeat(items.length) + (item === undefined ? escapedLine(line) : `- ${escapedLine(item)}`);
    if (item !== undefined) items.push(indent);
    emptyBefore = false;
  }
  return out;
}

const rawLinesOf = (text: string): string[] =>
  text
    .replaceAll('\0', '')
    .trim()
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);

const linesOf = (text: string): string[] => rawLinesOf(text).map((line) => line.trim());

/** What only has a meaning at the start of a line: headings, lists, quotes, rules, and the line under a heading or in a table. */
const LINE_START = /^(?:#{1,6}(?=\s|$)|[-+*](?=\s|$)|>|=+$|[-:|\s]*-[-:|\s]*$|[*_][*_\s]*$)/;

const escapedLine = (line: string): string =>
  LINE_START.test(line) && !escaped(line).startsWith('\\')
    ? `\\${escaped(line)}`
    : escaped(line).replace(/^(\d{1,9})(?=[.)](?:\s|$))/, '$1\\');

/** Puts a backslash only where Markdown would see something else than was typed, to keep it readable as plain text. */
function escaped(line: string): string {
  return line
    .replace(/[\\`[]|<(?=[a-z/!?]|\S*@)|&(?=#?\w+;)|\*+|_+|~+/gi, (found, at: number) => {
      const before = line.slice(0, at);
      const after = line.slice(at + found.length);
      const asTyped =
        (/[*_]/.test(found) && /(?:^|\s)$/.test(before) && /^(?:\s|$)/.test(after)) ||
        (found.startsWith('_') && /[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(after)) ||
        // About, as in "~5 mL". Only one that ends a word can strike something out, and three start a block of code.
        (/^~~?$/.test(found) && /(?:^|\s)$/.test(before));
      return asTyped ? found : found.replace(/./g, '\\$&');
    });
}
