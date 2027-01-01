import { strFromU8, unzipSync } from 'fflate';
import { posix } from 'node:path';
import { expect, it } from 'vitest';
import { slideDeckSchema, type SlideDeck } from '../../../shared/draft-formats';
import { sampleAnswer } from '../samples';
import { buildSlides } from './build';

type Slide = SlideDeck['slides'][number];

const deckOf = (...slides: Partial<Slide>[]): SlideDeck => ({
  title: 'Osmosis',
  slides: slides.map((slide) => ({
    kind: 'content',
    title: 'Water moves',
    bullets: [],
    tables: [],
    pictureIdea: '',
    answer: '',
    notes: '',
    ...slide,
  })),
});
const open = (deck: SlideDeck) => {
  const files = unzipSync(buildSlides(deck));
  return (path: string) => strFromU8(files[path]);
};
const slideOf = (slide: Partial<Slide>) => open(deckOf(slide))('ppt/slides/slide1.xml');
const notesOf = (slide: Partial<Slide>) => open(deckOf(slide))('ppt/notesSlides/notesSlide1.xml');

const sample = () => {
  const [job] = sampleAnswer('slide-deck')!.jobs;
  if (job.status !== 'done') throw new Error('The sample failed');
  return slideDeckSchema.parse(job.output);
};
const words = (count: number) => Array(count).fill('membrane').join(' ');
const fill = (length: number) => 'membrane '.repeat(300).slice(0, length - 1) + 'x';
const table = (rows: number, cell: string) => ({
  columns: Array<string>(5).fill('Water on left'),
  rows: Array.from({ length: rows }, () => Array<string>(5).fill(cell)),
});
const largest = () =>
  slideDeckSchema.parse({
    title: fill(200),
    slides: Array.from({ length: 40 }, (_, i) => ({
      kind: (['content', 'question', 'title'] as const)[i % 3],
      title: fill(120),
      bullets: Array(6).fill(fill(200)),
      tables: [{ columns: Array(5).fill(fill(60)), rows: Array(7).fill(Array(5).fill(fill(120))) }],
      pictureIdea: fill(500),
      answer: fill(2000),
      notes: fill(3000),
    })),
  });

/** The text of each paragraph, with / for a line break inside one. */
const paragraphs = (xml: string) =>
  [...xml.matchAll(/<a:p>(.*?)<\/a:p>/gs)].map(([, inner]) =>
    [...inner.matchAll(/<a:t>([^<]*)<\/a:t>|<a:br>/g)].map(([, text]) => text ?? '/').join(''),
  );
const sizes = (xml: string) => [...new Set([...xml.matchAll(/ sz="(\d+)"/g)].map(([, size]) => Number(size) / 100))];
const box = (xml: string, element: string) => {
  const [, y, height] = new RegExp(`<${element}><a:off x="\\d+" y="(\\d+)"/><a:ext cx="\\d+" cy="(\\d+)"/>`).exec(xml)!;
  return { top: Number(y), bottom: Number(y) + Number(height) };
};
const layoutOf = (slide: Partial<Slide>) =>
  /slideLayout\d+/.exec(open(deckOf(slide))('ppt/slides/_rels/slide1.xml.rels'))![0];

it('puts answers and picture ideas in the notes and nowhere else', () => {
  const read = open(deckOf({ kind: 'question', title: 'Why?', answer: 'SECRET', pictureIdea: 'A SALAD', notes: 'Wait' }));
  expect(read('ppt/slides/slide1.xml')).not.toMatch(/SECRET|A SALAD|Wait/);
  expect(paragraphs(read('ppt/notesSlides/notesSlide1.xml'))).toEqual([
    'Answer: SECRET',
    '',
    'Wait',
    '',
    'Picture idea: A SALAD',
  ]);
});

it('leaves out of the notes what there is not', () => {
  expect(paragraphs(notesOf({ notes: 'Wait' }))).toEqual(['Wait']);
  expect(paragraphs(notesOf({}))).toEqual(['']);
});

it('makes a paragraph of each line in the notes', () => {
  expect(paragraphs(notesOf({ notes: 'One\nTwo\r\n\r\nThree' }))).toEqual(['One', 'Two', '', 'Three']);
});

it('keeps a line break inside a title, a bullet and a cell, and never as a raw new line', () => {
  const broken = 'a\nb\r\nc\u2028d\u000be';
  const xml = slideOf({ title: broken, bullets: [broken], tables: [{ columns: [broken, 'x'], rows: [[broken, 'x']] }] });
  expect(paragraphs(xml)).toEqual(['a/b/c/d/e', 'a/b/c/d/e', 'a/b/c/d/e', 'x', 'a/b/c/d/e', 'x']);
  expect(xml.split('\n')).toHaveLength(2);
});

it('survives what people and Claude type', () => {
  expect(slideOf({ title: 'a < b & "c" \u0001 🧪' })).toContain('a &lt; b &amp; "c"  🧪');
  expect(slideOf({ title: '</a:t>]]>' })).toContain('<a:t>&lt;/a:t&gt;]]&gt;</a:t>');
  // Half of an emoji, and two characters that are never text.
  expect(slideOf({ title: 'x\ud83ey\ufffe\uffffz' })).toContain('<a:t>xyz</a:t>');
  expect(paragraphs(slideOf({ title: '\u0001' }))).toEqual(['']);
});

it('puts the title of the deck in the file as it is, and no author or date', () => {
  const core = open({ ...deckOf({}), title: "Cells $& $' & <more>" })('docProps/core.xml');
  expect(core).toContain("<dc:title>Cells $&amp; $' &amp; &lt;more&gt;</dc:title>");
  expect(core).not.toMatch(/creator|lastModifiedBy|created|modified|python/);
});

it('gives every slide the layout that has places for what is on it', () => {
  expect(layoutOf({ kind: 'title', bullets: ['Day 1'] })).toBe('slideLayout1');
  expect(layoutOf({ kind: 'question', bullets: ['Think'] })).toBe('slideLayout2');
  expect(layoutOf({ kind: 'content', tables: [table(2, '')] })).toBe('slideLayout6');
  // A title slide has no room under its title for a table or for much text.
  expect(layoutOf({ kind: 'title', tables: [table(2, '')] })).toBe('slideLayout6');
  expect(layoutOf({ kind: 'title', bullets: Array(5).fill(words(15)) })).toBe('slideLayout2');
});

it('leaves the sizes of a short slide to the design', () => {
  expect(sizes(slideOf({ bullets: ['Short', 'Also short'] }))).toEqual([]);
  expect(sizes(slideOf({ kind: 'title', bullets: ['Short'] }))).toEqual([]);
});

it('makes the text smaller as there is more of it, down to 18 points', () => {
  const size = (bullets: string[]) => sizes(slideOf({ bullets }));
  expect(size(Array(5).fill(fill(100)))).toEqual([24]);
  expect(size(Array(5).fill(fill(140)))).toEqual([20]);
  expect(size(Array(6).fill(fill(200)))).toEqual([18]);
  expect(Math.min(...sizes(slideOf({ title: fill(120) })))).toBeGreaterThanOrEqual(24);
});

it('makes the text of a table 20 points, and 16 with more than 5 rows', () => {
  expect(sizes(slideOf({ tables: [table(5, 'more')] }))).toEqual([20]);
  expect(sizes(slideOf({ tables: [table(6, 'more')] }))).toEqual([16]);
});

it('leaves an empty cell empty and shares the width between the columns', () => {
  const xml = slideOf({ tables: [{ columns: ['A', 'B'], rows: [['', 'x']] }] });
  expect(paragraphs(xml)).toEqual(['Water moves', 'A', 'B', '', 'x']);
  expect([...xml.matchAll(/<a:gridCol w="(\d+)"/g)].map(([, width]) => width)).toEqual(['5486400', '5486400']);
});

it('keeps bullets and the largest table it was asked for apart and on the slide', () => {
  const xml = slideOf({ bullets: [fill(90), fill(90)], tables: [table(7, 'toward the sugar side')] });
  const [bullets, grid] = [box(xml, 'a:xfrm'), box(xml, 'p:xfrm')];
  expect(grid.top).toBeGreaterThanOrEqual(bullets.bottom);
  expect(grid.bottom).toBeLessThan(6858000);
});

it('never makes bullets smaller than the text of the table', () => {
  for (const cell of ['', 'more', 'homozygous dominant', 'heterozygous chromosome combination']) {
    for (let rows = 1; rows <= 7; rows += 1) {
      for (const length of [20, 60, 80, 90, 100, 110, 130, 200]) {
        const xml = slideOf({ bullets: Array(3).fill(fill(length)), tables: [table(rows, cell)] });
        const [bullets, grid] = xml.split('<p:graphicFrame>').map(sizes);
        expect(bullets[0] ?? 28).toBeGreaterThanOrEqual(grid[0]);
      }
    }
  }
});

it('leaves room for cells of long terms', () => {
  const xml = slideOf({ tables: [table(1, 'homozygous dominant')] });
  // Two lines of 20 points: in bold, or with a few more wide letters, the two words do not fit on one.
  expect(Number([...xml.matchAll(/<a:tr h="(\d+)"/g)][1][1])).toBeGreaterThan(50 * 12700);
  const three = 'heterozygous chromosome combination';
  const full = slideOf({ bullets: [fill(100), fill(100)], tables: [table(5, three)] });
  expect(box(full, 'p:xfrm').bottom).toBeLessThan(6858000 - 12 * 12700);
});

it('leaves room for emoji in cells', () => {
  const xml = slideOf({ tables: [table(1, '🟢🟢🔵🔵🔵🔵 left')] });
  // Two lines of 20 points.
  expect(Number([...xml.matchAll(/<a:tr h="(\d+)"/g)][1][1])).toBeGreaterThan(50 * 12700);
});

it('has a picture of the slide on the notes page in the shape of the slide', () => {
  const master = open(deckOf({}))('ppt/notesMasters/notesMaster1.xml');
  const [, width, height] = /type="sldImg".*?<a:ext cx="(\d+)" cy="(\d+)"/s.exec(master)!;
  expect(Number(width) / Number(height)).toBeCloseTo(16 / 9);
});

it('never puts a table where she would not see that there is one', () => {
  const grid = box(slideOf({ bullets: Array(6).fill(fill(200)), tables: [table(7, fill(120))] }), 'p:xfrm');
  expect(grid.top).toBeLessThan(6858000 * 0.9);
});

it('makes 12 slides and 12 notes of the sample', () => {
  const files = Object.keys(unzipSync(buildSlides(sample())));
  expect(files.filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))).toHaveLength(12);
  expect(files.filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name))).toHaveLength(12);
});

// What PowerPoint offers to repair a file for.
it.each([
  ['sample', sample],
  ['largest deck', largest],
])('the parts of the %s belong together', (_name, make) => {
  const deck = make();
  const files = unzipSync(buildSlides(deck));
  const names = Object.keys(files);
  const read = (name: string) => strFromU8(files[name]);

  const used = new Set(['[Content_Types].xml']);
  for (const name of names.filter((name) => name.endsWith('.rels'))) {
    used.add(name);
    const from = posix.dirname(posix.dirname(name));
    const tags = [...read(name).matchAll(/<Relationship [^>]*>/g)].map(([tag]) => tag);
    const ids = tags.map((tag) => / Id="([^"]+)"/.exec(tag)![1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const tag of tags) {
      const part = posix.join(from, / Target="([^"]+)"/.exec(tag)![1]);
      expect(names).toContain(part);
      used.add(part);
    }
    const owner = posix.join(from, posix.basename(name, '.rels'));
    if (name !== '_rels/.rels') {
      for (const [, id] of read(owner).matchAll(/ r:(?:id|embed)="([^"]+)"/g)) expect(ids).toContain(id);
    }
  }
  expect([...used].sort()).toEqual([...names].sort());

  const types = read('[Content_Types].xml');
  const typed = [...types.matchAll(/<Override PartName="\/([^"]+)"/g)].map(([, part]) => part);
  const parts = names.filter((name) => name !== '[Content_Types].xml' && !name.endsWith('.rels'));
  expect(typed.sort()).toEqual(parts.sort());

  const ids = [...read('ppt/presentation.xml').matchAll(/<p:sldId id="(\d+)"/g)].map(([, id]) => Number(id));
  expect(ids).toEqual(deck.slides.map((_, i) => 256 + i));

  deck.slides.forEach((_, i) => {
    const slide = `slide${i + 1}.xml`;
    const notes = `notesSlide${i + 1}.xml`;
    expect(read(`ppt/slides/_rels/${slide}.rels`)).toContain(`../notesSlides/${notes}`);
    expect(read(`ppt/notesSlides/_rels/${notes}.rels`)).toContain(`../slides/${slide}`);
    expect(read(`ppt/notesSlides/_rels/${notes}.rels`)).toContain('../notesMasters/notesMaster1.xml');
    for (const part of [`ppt/slides/${slide}`, `ppt/notesSlides/${notes}`]) {
      const shapes = [...read(part).matchAll(/<p:cNvPr id="(\d+)"/g)].map(([, id]) => id);
      expect(new Set(shapes).size).toBe(shapes.length);
    }
  });
});
