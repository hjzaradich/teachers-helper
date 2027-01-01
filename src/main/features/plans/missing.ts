import type { z } from 'zod';

/** How to name the places of a draft as its editor does. */
export interface PlaceWords {
  /** For what belongs to all of it, as in "The outline". */
  whole: string;
  /** What one row of a list is called, by the name of the list. Rows of a list that is not here are not named. */
  rows: Record<string, string>;
  /** What is needed, by the name of the field, as in "a title". For a row that is a text itself, the list's name and `[]`. */
  needs: Record<string, string>;
  /** What a list that is too long has too many of. */
  many: Record<string, string>;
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
    const row = words.rows[String(path[i - 1])];
    return typeof step === 'number' && row ? [`${row} ${step + 1}`] : [];
  });
  const place = places.length > 0 ? capitalized(places.join(', ')) : words.whole;
  if (issue.code === 'too_big' && issue.origin === 'array') {
    return `${place} has too many ${words.many[field]}. There can be ${issue.maximum} at most.`;
  }
  if (issue.code === 'too_big' && issue.origin === 'string') return `${place} has ${needs} that is too long.`;
  return `${place} needs ${needs}.`;
}

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
