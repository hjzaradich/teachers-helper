// What the slides' editor does to a deck. No React here, so that it can be tested by itself.
import type { LibraryView, Material, Unit } from '../../../../shared/contract/library';
import type { SlideDeck } from '../../../../shared/draft-formats';
import { fieldsOf, listOf, textOf } from './outline-edit';

/** A deck while she edits it. Anything can be empty. */
export type DeckEdit = SlideDeck;
export type SlideEdit = SlideDeck['slides'][number];
export type TableEdit = SlideEdit['tables'][number];

export const BLANK_SLIDE: SlideEdit = { kind: 'content', title: '', bullets: [], tables: [], pictureIdea: '', answer: '', notes: '' };

/** Content can be anything. What is not where a deck has it is left empty, and she can fill it in. */
export function asDeck(content: unknown): DeckEdit {
  const { title, slides } = fieldsOf(content);
  return {
    title: textOf(title),
    slides: listOf(slides).map(fieldsOf).map((slide) => ({
      kind: slide.kind === 'title' || slide.kind === 'question' ? slide.kind : 'content',
      title: textOf(slide.title),
      bullets: listOf(slide.bullets).map(textOf),
      tables: listOf(slide.tables).map(fieldsOf).map(({ columns, rows }) => ({
        columns: listOf(columns).map(textOf),
        rows: listOf(rows).map((row) => listOf(row).map(textOf)),
      })),
      pictureIdea: textOf(slide.pictureIdea),
      answer: textOf(slide.answer),
      notes: textOf(slide.notes),
    })),
  };
}

/** `row` is null for the headings of the columns. */
export function withCell({ columns, rows }: TableEdit, row: number | null, column: number, text: string): TableEdit {
  const changed = (cells: string[]) => cells.map((cell, i) => (i === column ? text : cell));
  return {
    columns: row === null ? changed(columns) : columns,
    rows: rows.map((cells, i) => (i === row ? changed(cells) : cells)),
  };
}

/** For a field with one point on each line, where a line break inside a point would make two of it. */
export const onOneLine = (point: string): string => point.replace(/\s*[\n\r\v\f\u0085\u2028\u2029]\s*/g, ' ');

export const isWritten = ({ title, bullets, tables, pictureIdea, answer, notes }: SlideEdit): boolean =>
  bullets.length + tables.length > 0 || [title, pictureIdea, answer, notes].some((text) => text.trim() !== '');

/** About as much as has room under the title there. An estimate: build.ts measures the text, and can decide otherwise. */
const MOST_UNDER_TITLE = 300;

/** The file gives its title layout only to a title slide with little else on it. */
export const hasTitleLayout = ({ kind, bullets, tables }: SlideEdit): boolean =>
  kind === 'title' && tables.length === 0 && bullets.join('').length <= MOST_UNDER_TITLE;

/** Where the library has the file that a deck became. `path` is where the app put it, inside the library folder. */
export function placeOfFile(
  library: LibraryView,
  unitId: string | null,
  path: string,
): { unit: Unit | undefined; file: Material | undefined } {
  const unit = library.courses.flatMap(({ units }) => units).find(({ id }) => id === unitId);
  // By its name in the unit: she may have given the unit's folder another name. A Mac can spell an accent in two ways.
  const name = nameOfFile(path).normalize('NFC');
  return { unit, file: unit?.materials.find((material) => material.path.normalize('NFC') === name) };
}

export const nameOfFile = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
