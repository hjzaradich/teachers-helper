export interface Beginning {
  text: string;
  /** False if there is more in the file. */
  complete: boolean;
}

/**
 * A text within `max` characters, without the blank lines around it, or null if there is nothing to read in it.
 * It is cut at a paragraph, or else at a word, unless that would give up more than half of what fits.
 */
export function cut(whole: string, max: number): Beginning | null {
  const text = whole.trim();
  if (text === '') return null;
  if (text.length <= max) return { text, complete: true };
  // One more, because the break itself need not fit.
  const start = text.slice(0, max + 1);
  const paragraph = start.lastIndexOf('\n');
  const word = start.search(/\s\S*$/);
  const end = [paragraph, word].find((place) => place >= max / 2) ?? beforeCharacter(text, max);
  return { text: text.slice(0, end).trimEnd(), complete: false };
}

/** One place earlier if a character that takes two places, such as an emoji, would be cut in two. */
const beforeCharacter = (text: string, at: number): number => (/^[\ud800-\udbff][\udc00-\udfff]/.test(text.slice(at - 1, at + 1)) ? at - 1 : at);
