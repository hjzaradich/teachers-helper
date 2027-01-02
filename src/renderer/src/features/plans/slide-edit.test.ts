import { expect, it } from 'vitest';
import type { LibraryView, Material } from '../../../../shared/contract/library';
import { asDeck, hasTitleLayout, isWritten, onOneLine, placeOfFile, withCell, type SlideEdit } from './slide-edit';

const slide = (change: Partial<SlideEdit> = {}): SlideEdit => ({
  kind: 'content', title: 'Water moves', bullets: ['One', 'Two'], tables: [], pictureIdea: 'A cell', answer: '', notes: 'Say it.', ...change,
});
const table = { columns: ['Round', 'Left'], rows: [['Start', '32'], ['1', '']] };

it('leaves a deck that fits as it is', () => {
  const deck = { title: 'Osmosis', slides: [slide({ kind: 'title' }), slide({ kind: 'question', answer: 'Yes.', tables: [table] })] };
  expect(asDeck(deck)).toEqual(deck);
});

it('makes something to show of any content, and keeps what can be read of it', () => {
  for (const content of [null, undefined, 7, 'text', [], {}, { title: 3, slides: { 0: 'x' } }]) {
    expect(asDeck(content)).toEqual({ title: '', slides: [] });
  }
  const { slides } = asDeck({ title: 'Osmosis', slides: [null, { ...slide(), kind: 'toString', bullets: ['One', 7], tables: [null, { columns: 'x', rows: [7, ['a', null]] }] }] });
  expect(slides[0]).toEqual(slide({ title: '', bullets: [], pictureIdea: '', notes: '' }));
  expect(slides[1]).toEqual(slide({ bullets: ['One', ''], tables: [{ columns: [], rows: [] }, { columns: [], rows: [[], ['a', '']] }] }));
});

it('changes one cell of a table, or the heading of a column', () => {
  expect(withCell(table, 1, 1, '24')).toEqual({ columns: ['Round', 'Left'], rows: [['Start', '32'], ['1', '24']] });
  expect(withCell(table, null, 0, 'Turn')).toEqual({ columns: ['Turn', 'Left'], rows: table.rows });
  expect(table.rows[1]).toEqual(['1', '']);
});

it('shows a point with line breaks on one line, so that it stays one point', () => {
  const breaks = ['Left side:\nplain water', 'a \r\n\r\n b', 'a\u2028b'];
  expect(breaks.map(onOneLine)).toEqual(['Left side: plain water', 'a b', 'a b']);
  // As typed, with the space after the last word.
  expect(onOneLine('Two  spaces ')).toBe('Two  spaces ');
});

it('asks before a slide goes that has anything in it', () => {
  const empty = slide({ title: ' ', bullets: [], pictureIdea: '', notes: '' });
  expect(isWritten(empty)).toBe(false);
  for (const change of [{ title: 'a' }, { bullets: ['a'] }, { tables: [table] }, { pictureIdea: 'a' }, { answer: 'a' }, { notes: 'a' }]) {
    expect(isWritten({ ...empty, ...change })).toBe(true);
  }
});

it('gives the layout of a title slide only to one with little else on it', () => {
  expect(hasTitleLayout(slide({ kind: 'title' }))).toBe(true);
  expect(hasTitleLayout(slide())).toBe(false);
  expect(hasTitleLayout(slide({ kind: 'title', tables: [table] }))).toBe(false);
  expect(hasTitleLayout(slide({ kind: 'title', bullets: Array(6).fill('membrane '.repeat(20)) }))).toBe(false);
});

it('finds the file that the slides became, however the Mac spells its name', () => {
  const material = (id: string, path: string): Material => ({ id, path, name: path, folders: [], kind: 'slides', bytes: 1, modifiedMs: 1 });
  const unit = (id: string, ...materials: Material[]) => ({ id, courseId: 'c', name: id, missing: false, materials });
  const library: LibraryView = {
    available: true, looseFiles: 0,
    courses: [
      { id: 'c', name: 'Biology', units: [unit('Cells', material('other', 'E\u0301nergie.pptx')), unit('Enzymes', material('old', 'Old/E\u0301nergie.pptx'), material('it', 'E\u0301nergie.pptx'))] },
    ],
  };
  const find = (unitId: string | null, name = '\u00c9nergie.pptx') => placeOfFile(library, unitId, `Biology/Enzymes/${name}`);
  expect(find('Enzymes')).toMatchObject({ unit: { name: 'Enzymes' }, file: { id: 'it' } });
  expect(find('Enzymes', 'Osmosis.pptx')).toMatchObject({ unit: { name: 'Enzymes' }, file: undefined });
  expect(find(null)).toEqual({ unit: undefined, file: undefined });
});
