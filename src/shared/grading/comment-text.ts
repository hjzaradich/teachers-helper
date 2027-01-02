// The student's name in a comment, and finding a comment in the bank.
import type { BankComment } from '../contract/grading';
import { withoutBrackets } from '../people/names';
import type { CommentKind } from '../people/types';

export const COMMENT_LIMITS = { topic: 100, text: 2000, unit: 100 } as const;

export const KIND_LABELS: Record<CommentKind, string> = {
  praise: 'Praise',
  'next-step': 'Next step',
  misconception: 'Misconception',
};

export const COMMENT_KINDS = Object.keys(KIND_LABELS) as [CommentKind, ...CommentKind[]];

export interface Named {
  name: string;
  /** '' : none. */
  preferredName: string;
}

const PLACE = '{name}';

const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;

/** The name without a note in brackets or a suffix such as "Jr.", as in people/names.ts. */
function plainFullName({ name }: Named): string {
  const words = withoutBrackets(name.trim()).split(/\s+/);
  if (words.length > 2 && SUFFIX.test(words[words.length - 1]!)) words.pop();
  return words.join(' ').replace(/,$/, '');
}

const firstName = (student: Named) => plainFullName(student).split(' ')[0]!;

/** `{name}` becomes the preferred or first name. Split and join, because replace would read a "$" in a name. */
export const fillName = (text: string, student: Named): string =>
  text.split(PLACE).join(student.preferredName.trim() || firstName(student));

/** The ways of naming the student that hold a surname. The preferred name with it counts. */
function fullFormsOf(student: Named): string[] {
  const plain = plainFullName(student);
  const preferred = student.preferredName.trim();
  const surname = plain.split(' ').slice(1).join(' ');
  return [student.name.trim(), plain, preferred && surname && `${preferred} ${surname}`].filter((form) => /\s/.test(form));
}

/** Every way the student may be named, longest first. */
const formsOf = (student: Named): string[] =>
  [...fullFormsOf(student), student.preferredName.trim(), firstName(student)].filter(Boolean);

/** One text for matching: accents apart, apostrophes straight. `at` leads from a place in it back to the original. */
function comparable(text: string): { flat: string; at: number[] } {
  let flat = '';
  const at: number[] = [];
  for (const { 0: cluster, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    for (const unit of cluster.normalize('NFD').replace(/’/g, "'")) {
      for (let i = 0; i < unit.length; i++) at.push(index);
      flat += unit;
    }
  }
  at.push(text.length);
  return { flat, at };
}

const WORD = String.raw`[\p{L}\p{M}\p{N}]`;

type Span = [start: number, end: number];

/**
 * Where these names stand as whole words, as places in `text`. A hyphen or apostrophe between letters
 * is part of a word, except in a possessive. A single name must match in case, because many are
 * ordinary words too.
 */
function spansOf(text: string, forms: string[]): Span[] {
  const { flat, at } = comparable(text);
  const found: Span[] = [];
  for (const form of forms) {
    const words = comparable(form).flat.split(/\s+/);
    const name = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const pattern = new RegExp(
      `(?<!${WORD}|${WORD}['-])${name}(?!${WORD}|-${WORD}|'(?!s(?!${WORD}))${WORD})`,
      words.length > 1 ? 'giu' : 'gu',
    );
    for (const match of flat.matchAll(pattern)) {
      const span: Span = [at[match.index]!, at[match.index + match[0].length]!];
      if (!found.some(([start, end]) => span[0] < end && start < span[1])) found.push(span);
    }
  }
  return found.sort((a, b) => a[0] - b[0]);
}

/** The other way from `fillName`, whole words only. A possessive 's stays. */
export function takeNameOut(text: string, student: Named): string {
  const forms = formsOf(student);
  // What already stands for the name is left as it is.
  return text
    .split(PLACE)
    .map((part) => {
      let out = '';
      let from = 0;
      for (const [start, end] of spansOf(part, forms)) {
        out += part.slice(from, start) + PLACE;
        from = end;
      }
      return out + part.slice(from);
    })
    .join(PLACE);
}

/** A name of one of `others` that would stay in the text once this student's is out, or null. */
export function otherNameIn(text: string, student: Named, others: Named[]): string | null {
  // Full names first, in the text as it is: taking out a shared first name would break one up.
  const own = spansOf(text, formsOf(student));
  const full = spansOf(text, others.flatMap(fullFormsOf)).find(([start, end]) => !own.some(([s, e]) => s <= start && end <= e));
  if (full) return text.slice(...full);
  const rest = takeNameOut(text, student).split(PLACE).join(' ');
  const [left] = spansOf(rest, others.flatMap(formsOf));
  return left ? rest.slice(...left) : null;
}

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Every word of the query in the text, topic, kind or unit. Those with more of them in the topic come first. */
export function findComments(bank: BankComment[], query: string): BankComment[] {
  const words = folded(query).split(/\s+/).filter(Boolean);
  return bank
    .map((comment) => {
      const topic = folded(comment.topic);
      const rest = folded(`${comment.text} ${comment.kind} ${KIND_LABELS[comment.kind]} ${comment.unit}`);
      return {
        comment,
        matches: words.every((word) => topic.includes(word) || rest.includes(word)),
        inTopic: words.filter((word) => topic.includes(word)).length,
      };
    })
    .filter(({ matches }) => matches)
    .sort((a, b) => b.inTopic - a.inTopic)
    .map(({ comment }) => comment);
}
