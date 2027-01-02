import { describe, expect, it } from 'vitest';
import { bullets, heading, numbered, pageOf, paragraphs, part, table, typed } from './typed-markdown';

describe('a text as it was typed', () => {
  it.each([
    ['# Not a heading', '\\# Not a heading'],
    ['-', '\\-'],
    ['- - -', '\\- - -'],
    ['+ 5 mL', '\\+ 5 mL'],
    ['* see below', '\\* see below'],
    ['1. Not a step', '1\\. Not a step'],
    ['2) Not a step', '2\\) Not a step'],
    ['> 5 g', '\\> 5 g'],
    ['---', '\\---'],
    ['***', '\\***'],
    ['===', '\\==='],
    ['~~~', '\\~\\~\\~'],
    ['--- | ---', '\\--- | ---'],
    ['a *b* c', 'a \\*b\\* c'],
    ['_b_', '\\_b\\_'],
    ['<b>x</b>', '\\<b>x\\</b>'],
    ['[a]: b', '\\[a]: b'],
    ['`x`', '\\`x\\`'],
    ['&amp;', '\\&amp;'],
    ['a\\*b', 'a\\\\\\*b'],
    ['~~gone~~', '~~gone\\~\\~'],
  ])('%s does not turn into markup', (text, written) => {
    expect(typed(text)).toBe(written);
    expect(typed(`first\n${text}`)).toBe(`first  \n${written}`);
  });

  it.each(['2 * 3 = 6', 'snake_case', 'Name: ____', 'pH < 7 and > 2', '~5 mL to ~10 mL', 'salt & water', '1.5 g', '-5 °C', '#3', 'H+'])(
    '%s is left as it is',
    (text) => expect(typed(text)).toBe(text),
  );

  it('keeps its lines and paragraphs', () => {
    expect(typed('one\r\ntwo\n\n\nthree')).toBe('one  \ntwo\n\nthree');
  });

  it.each([
    ['a list under a line', 'Tips\n- Cold.\n- Dry.', 'Tips\n- Cold.\n- Dry.'],
    ['a list in a list', '- a\n  - b\n      - c\n  - d\n- e', '- a\n  - b\n    - c\n  - d\n- e'],
    ['one space or a tab further in', '- a\n - b\n\t- c', '- a\n  - b\n    - c'],
    ['a line after the list, which is not in it', '- a\n  - b\nAfter.', '- a\n  - b\n\nAfter.'],
    ['a line of an item', '- a\n  more\n- b', '- a  \n  more\n- b'],
    ['a line of the outer item', '- a\n  - b\n  more', '- a\n  - b\n\n  more'],
    ['empty lines', '- a\n\n  more\n\n\n- b\n\nAfter.', '- a\n\n  more\n\n- b\n\nAfter.'],
    ['what an item holds', '- # a\n- - b\n- 1. c\n- *d*\n  > e', '- \\# a\n- \\- b\n- 1\\. c\n- \\*d\\*  \n  \\> e'],
    ['a line that is further in, without a list', 'a\n      b', 'a  \nb'],
  ])('keeps her lists: %s', (_, text, written) => expect(typed(text)).toBe(written));
});

describe('the parts of a page', () => {
  it('keeps a heading on one line, with the # at its end', () => {
    expect(heading('Lab\n- # #')).toBe('Lab - # \\#');
    expect(heading('# Cells *and* <b>more</b> #')).toBe('# Cells \\*and\\* \\<b>more\\</b> \\#');
  });

  it('keeps the lines of an item inside it, as far in as its marker is wide', () => {
    expect(bullets(['one\ntwo', ' ', 'three'])).toEqual(['- one  \n  two\n- three']);
    const steps = [...Array.from({ length: 9 }, () => 'Stir.'), 'Wait.\n\nPour.'];
    expect(numbered(steps)[0]).toContain('\n10. Wait.\n\n    Pour.');
  });

  it('keeps a text inside its table cell', () => {
    expect(table([['a|b', 'c'], ['x\ny', '']])).toBe('| a\\|b     | c   |\n| -------- | --- |\n| x <br> y |     |');
  });

  it('leaves out what is empty, with its heading', () => {
    expect([bullets(['', ' ']), paragraphs('', ' '), part('Notes', [])]).toEqual([[], [], []]);
    expect(part('Notes', ['x'], 3)).toEqual(['### Notes', 'x']);
  });

  it('keeps two lists in a row apart', () => {
    expect(pageOf(['- a', '- b', 'c'])).toBe('- a\n\n<!-- -->\n\n- b\n\nc\n');
  });
});
