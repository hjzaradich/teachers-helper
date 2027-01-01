import { describe, expect, it } from 'vitest';
import { breakLongRuns, html, lines, styles, type SafeHtml } from './html';

describe('html', () => {
  it('escapes what people type, and keeps markup of its own', () => {
    const rows = ['<b>', `"A" & 'B'`].map((t) => html`<li>${t}</li>`);
    expect(html`<ul>${rows}</ul>${null}`.text).toBe('<ul><li>&lt;b&gt;</li><li>&quot;A&quot; &amp; &#39;B&#39;</li></ul>');
  });

  it('prints numbers, zero too', () => {
    expect(html`<td>${0}</td><td>${2.5}</td>`.text).toBe('<td>0</td><td>2.5</td>');
  });

  it('escapes what only looks like markup of its own', () => {
    const fake = { text: '<script>' } as unknown as SafeHtml;
    expect(html`${fake}${[fake]}`.text).not.toContain('<');
    expect(breakLongRuns(fake).text).not.toContain('<');
  });
});

describe('breakLongRuns', () => {
  const inCell = (text: string) => breakLongRuns(html`<td class="${'a'.repeat(40)}">${text}</td>`).text;
  const tag = `<td class="${'a'.repeat(40)}">`;

  it('leaves ordinary words, and tags, as they are', () => {
    expect(inCell('phenolphthalein & water')).toBe(`${tag}phenolphthalein &amp; water</td>`);
  });

  it('gives a long address places to break, but not inside an escaped character', () => {
    expect(inCell(`${'a'.repeat(9)}&&${'b'.repeat(25)}`)).toBe(
      `${tag}aaaaaaaaa&amp;<wbr>&amp;bbbbbbbbb<wbr>bbbbbbbbbb<wbr>bbbbbb</td>`,
    );
  });
});

it('makes as many lines to write on as asked', () => {
  expect(lines(3).text.match(/class="line"/g)).toHaveLength(3);
});

it('sets the paper', () => {
  expect(styles(false).text).toContain('size: 8.5in 11in');
  expect(styles(true).text).toContain('size: 11in 8.5in');
});
