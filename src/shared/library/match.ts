// Finds words in file names and in the text of files. Also runs in the page, so nothing from Node.

export interface Doc {
  key: string;
  name: string;
  text: string;
}

const SNIPPET = 120;
/** How much of a snippet comes before the match. */
const LEAD = 40;

// A hyphen at the end of a line, with the break and the spaces after it. A soft hyphen is only ever there for a
// break, so it goes wherever it is. Before a capital or a digit, as in Michaelis-Menten, the hyphen belongs to the word.
const SPACES = String.raw`[^\S\r\n\v\u2028\u2029]*`;
const LINE_BREAK = String.raw`${SPACES}(?:\r\n|[\r\n\v\u2028\u2029])${SPACES}`;
const HYPHEN = String.raw`(?<=[\p{L}\p{M}])([-\u2010])${LINE_BREAK}(?=(\p{Ll})|[\p{Lu}\p{N}])|\u00ad(?:${LINE_BREAK})?`;
const hyphenHere = new RegExp(HYPHEN, 'uy');
const everyHyphen = new RegExp(HYPHEN, 'gu');
const hyphenLeft = (hyphen: string | undefined, lowerCase: string | undefined): string =>
  hyphen === undefined || lowerCase !== undefined ? '' : '-';

const SAME: Record<string, string> = {
  ...fromEach("'", '\u2018\u2019\u201a\u201b\u02bc\u2032\u00b4'),
  ...fromEach('"', '\u201c\u201d\u201e\u201f\u2033'),
  ...fromEach('-', '\u2010\u2011\u2012\u2013\u2014\u2212'),
  ...fromEach('', '\u200b\u200c\u200d\u2060\ufeff'),
  ς: 'σ',
};

function fromEach(to: string, characters: string): Record<string, string> {
  return Object.fromEntries([...characters].map((c) => [c, to]));
}

// The same few hundred characters come again and again.
const folded = new Map<string, string>();

const same = (text: string): string => [...text].map((c) => SAME[c] ?? c).join('');

function foldCharacter(character: string): string {
  let to = folded.get(character);
  if (to === undefined) {
    // Once more afterwards: a raised minus sign becomes an ordinary minus sign first.
    to = same(same(character).normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[\s\p{Cc}]/gu, ' '));
    folded.set(character, to);
  }
  return to;
}

/** A place from which folding can start: how far it is in the plain text, and in the original. */
interface Checkpoint {
  plain: number;
  original: number;
}
const START: Checkpoint = { plain: 0, original: 0 };
const CHECKPOINT_EVERY = 4096;

interface FoldOptions {
  /** Filled with where in the original each character of the result came from. */
  places?: number[];
  /** Filled with a place to start from, about every 4,096 characters. */
  checkpoints?: Checkpoint[];
  from?: Checkpoint;
  /** Stops soon after this place in the plain text. */
  to?: number;
}

/** The plain form of a text, or of the part that starts at `from`. */
function fold(text: string, { places, checkpoints, from = START, to = Infinity }: FoldOptions = {}): string {
  let done = '';
  let codes: number[] = [];
  let length = from.plain;
  let nextCheckpoint = CHECKPOINT_EVERY;
  let spaceAt = -1; // a space that is written once something follows it
  const add = (code: number, at: number) => {
    if (spaceAt >= 0) {
      if (length > 0) {
        codes.push(32);
        places?.push(spaceAt);
        length++;
      }
      spaceAt = -1;
    }
    codes.push(code);
    places?.push(at);
    length++;
  };

  for (let i = from.original; i < text.length && length <= to; ) {
    // Not within a run of spaces. A split word is always passed in one step, so this is never within one.
    if (checkpoints && length >= nextCheckpoint && spaceAt < 0) {
      checkpoints.push({ plain: length, original: i });
      nextCheckpoint = length + CHECKPOINT_EVERY;
    }
    if (codes.length >= 4096) {
      done += String.fromCharCode(...codes);
      codes = [];
    }
    const code = text.charCodeAt(i);
    if (code === 0x2d || code === 0x2010 || code === 0xad) {
      hyphenHere.lastIndex = i;
      const hyphen = hyphenHere.exec(text);
      if (hyphen) {
        if (hyphenLeft(hyphen[1], hyphen[2])) add(0x2d, i);
        i += hyphen[0].length;
        continue;
      }
    }
    if (code <= 32 || code === 127) {
      if (spaceAt < 0) spaceAt = i;
      i++;
    } else if (code < 127) {
      add(code >= 65 && code <= 90 ? code + 32 : code, i);
      i++;
    } else {
      const character = String.fromCodePoint(text.codePointAt(i)!);
      const folds = foldCharacter(character);
      for (let j = 0; j < folds.length; j++) {
        if (folds[j] !== ' ') add(folds.charCodeAt(j), i);
        else if (spaceAt < 0) spaceAt = i;
      }
      i += character.length;
    }
  }
  return done + String.fromCharCode(...codes);
}

/**
 * The form in which texts are compared: lower case, accents off, curly quotes straight, soft hyphens out, words
 * split over a line joined, spaces single.
 */
export const plain = (text: string): string => fold(text);

// Kept as long as the document itself is, so that only the first search after a change has to work it out.
const prepared = new WeakMap<Doc, Prepared>();

interface Prepared {
  of: Doc;
  name: string;
  text: string;
  checkpoints: Checkpoint[];
}

/** Does ahead of time the slow part of `find` for one document. */
export function prepare(doc: Doc): Readonly<Prepared> {
  const before = prepared.get(doc);
  if (before && before.of.name === doc.name && before.of.text === doc.text) return before;
  let now: Prepared;
  if (before && before.of.text === doc.text) {
    now = { ...before, of: { ...doc }, name: plain(doc.name) };
  } else {
    const checkpoints: Checkpoint[] = [];
    now = { of: { ...doc }, name: plain(doc.name), text: fold(doc.text, { checkpoints }), checkpoints };
  }
  prepared.set(doc, now);
  return now;
}

/**
 * The documents with every word of the query in the name or the text. Those with the whole phrase in the name come
 * first, then those with it in the text, then the rest; within each, in the order given.
 */
export function find(docs: Doc[], query: string, limit: number): { key: string; snippet: string | null }[] {
  const phrase = plain(query);
  if (phrase === '') return [];
  const words = wordsOf(phrase);
  const ranks: { doc: Doc; at: number; length: number }[][] = [[], [], []];
  for (const doc of docs) {
    const { name, text } = prepare(doc);
    const at = text.indexOf(phrase);
    if (name.includes(phrase)) ranks[0].push({ doc, at, length: phrase.length });
    else if (at >= 0) ranks[1].push({ doc, at, length: phrase.length });
    else if (words.every((word) => name.includes(word) || text.includes(word))) {
      const word = words.find((w) => text.includes(w));
      ranks[2].push({ doc, at: word === undefined ? -1 : text.indexOf(word), length: word?.length ?? 0 });
    }
  }
  return ranks
    .flat()
    .slice(0, Math.max(0, limit))
    .map(({ doc, at, length }) => ({ key: doc.key, snippet: at < 0 ? null : snippet(doc, at, length) }));
}

/** The longest first: it says more than "the". */
const wordsOf = (phrase: string): string[] => [...new Set(phrase.split(' '))].sort((a, b) => b.length - a.length);

/** The original text around a match, which is given by its place in the plain text. */
function snippet(doc: Doc, at: number, length: number): string {
  const { text } = doc;
  const { text: plainText, checkpoints } = prepare(doc);
  let from = Math.max(0, at - LEAD);
  let to = Math.max(from + SNIPPET, at + Math.min(length, SNIPPET));
  // Cut between words, unless that would cut into the match.
  if (from > 0) {
    const space = plainText.indexOf(' ', from);
    if (space >= 0 && space < at) from = space + 1;
  }
  const more = plainText.length > to;
  if (more) {
    const space = plainText.lastIndexOf(' ', to);
    if (space >= at + length) to = space;
  } else {
    to = plainText.length;
  }
  const nearest = checkpoints.findLast(({ plain }) => plain <= from) ?? START;
  const places: number[] = [];
  fold(text, { places, from: nearest, to });
  const original = text
    .slice(places[from - nearest.plain], endOf(text, places[to - 1 - nearest.plain]))
    .replace(everyHyphen, (_, hyphen, lowerCase) => hyphenLeft(hyphen, lowerCase))
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
  return `${from > 0 ? '…' : ''}${original}${more ? '…' : ''}`;
}

/** Where the character at `at` ends, with the accents that are stored after it. */
function endOf(text: string, at: number): number {
  const accents = /\p{M}*/uy;
  accents.lastIndex = at + String.fromCodePoint(text.codePointAt(at)!).length;
  accents.exec(text);
  return accents.lastIndex;
}

/** Where in a snippet the query is: the whole phrase, or else each of its words. In order, and never overlapping. */
export function marks(snippet: string, query: string): { start: number; end: number }[] {
  const phrase = plain(query);
  if (phrase === '') return [];
  const places: number[] = [];
  const text = fold(snippet, { places });
  const found = (text.includes(phrase) ? [phrase] : wordsOf(phrase))
    .flatMap((wanted) => {
      const all: { start: number; end: number }[] = [];
      for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
        all.push({ start: places[at], end: endOf(snippet, places[at + wanted.length - 1]) });
      }
      return all;
    })
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const mark of found) {
    const last = merged.at(-1);
    if (last && mark.start < last.end) last.end = Math.max(last.end, mark.end);
    else merged.push(mark);
  }
  return merged;
}
