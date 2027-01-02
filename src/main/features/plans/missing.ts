import type { z } from 'zod';

/** How to name the places of a draft as its editor does. */
export interface PlaceWords {
  /** For what belongs to all of it, as in "The outline". */
  whole: string;
  /** What one row of a list is called, by the name of the list. Rows of a list that is not here are not named. */
  rows: Record<string, string>;
  /** The lists whose rows have letters in place of numbers. */
  lettered?: string[];
  /** What is needed, by the name of the field, as in "a title". For a row that is a text itself, the list's name and `[]`. */
  needs: Record<string, string>;
  /** What a list that is too long has too many of. */
  many: Record<string, string>;
  /** A sentence of its own for what is wrong with a field, if the usual one does not say what to do. `row` is what the field is in. */
  instead?(place: string, field: string, row: Record<string, unknown>): string | null;
  /** For a fault that has no place on the screen. */
  otherwise: string;
}

/** Says where the first thing is that does not fit the schema, in a sentence. Null if all of it fits. */
export function firstMissing(schema: z.ZodType, content: unknown, words: PlaceWords): string | null {
  const issue = schema.safeParse(content).error?.issues[0];
  if (!issue) return null;
  const { path } = issue;
  const last = path.findLastIndex((step) => typeof step === 'string');
  const list = String(path[last]);
  const field = last === path.length - 1 ? list : `${list}[]`;
  const needs = words.needs[field];
  if (needs === undefined || issue.code === 'unrecognized_keys') return words.otherwise;

  const places = path.flatMap((step, i) => {
    const name = String(path[i - 1]);
    const row = words.rows[name];
    if (typeof step !== 'number' || !row) return [];
    return [`${row} ${words.lettered?.includes(name) ? String.fromCharCode(65 + step) : step + 1}`];
  });
  const place = places.length > 0 ? capitalized(places.join(', ')) : words.whole;
  const instead = words.instead?.(place, field, at(content, path.slice(0, last)));
  if (instead) return instead;
  if (issue.code === 'too_big' && issue.origin === 'array') {
    return `${place} has too many ${words.many[field]}. There can be ${issue.maximum} at most.`;
  }
  if (issue.code === 'too_big' && issue.origin === 'string') {
    return `${place} has ${needs.replace(/^the /, 'a ')} that is too long.`;
  }
  return `${place} needs ${needs}.`;
}

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What is at the place of something the schema found fault with. All on the way there is of the right kind. */
const at = (content: unknown, path: PropertyKey[]) =>
  path.reduce((value, step) => (value as Record<PropertyKey, unknown>)[step], content) as Record<string, unknown>;
