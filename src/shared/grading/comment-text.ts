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

/** Where the student is named in `text`. What already stands for the name is not looked into. */
function ownSpans(text: string, student: Named): Span[] {
  const forms = formsOf(student);
  let from = 0;
  return text.split(PLACE).flatMap((part) => {
    const spans = spansOf(part, forms).map(([start, end]): Span => [start + from, end + from]);
    from += part.length + PLACE.length;
    return spans;
  });
}

/** The other way from `fillName`, whole words only. A possessive 's stays. */
export function takeNameOut(text: string, student: Named): string {
  let out = '';
  let from = 0;
  for (const [start, end] of ownSpans(text, student)) {
    out += text.slice(from, start) + PLACE;
    from = end;
  }
  return out + text.slice(from);
}

/**
 * What to store when she typed over `takeNameOut(original)`, and `typed` is what is there now. What she left
 * as it was stays as it was in `original`, and `{name}` in what she typed becomes the name.
 */
export function retype(original: string, typed: string, student: Named): string {
  const shown = takeNameOut(original, student);
  if (typed === shown) return original;
  const most = Math.min(shown.length, typed.length);
  let head = 0;
  while (head < most && shown[head] === typed[head]) head++;
  let tail = 0;
  while (tail < most - head && shown[shown.length - 1 - tail] === typed[typed.length - 1 - tail]) tail++;

  // Where each name that was taken out stands in `shown`, and how much longer it is in `original`.
  let shorter = 0;
  const names = ownSpans(original, student).map(([start, end]) => {
    const at = start - shorter;
    shorter += end - start - PLACE.length;
    return { at, longer: end - start - PLACE.length };
  });
  // A change inside one takes all of it.
  for (const { at } of names) {
    if (at < head && head < at + PLACE.length) head = at;
    const back = shown.length - tail;
    if (at < back && back < at + PLACE.length) tail = shown.length - at - PLACE.length;
  }
  const there = (place: number) =>
    names.reduce((sum, { at, longer }) => (at + PLACE.length <= place ? sum + longer : sum), place);

  return (
    original.slice(0, there(head)) +
    fillName(typed.slice(head, typed.length - tail), student) +
    original.slice(there(shown.length - tail))
  );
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

/** Words within a name that say nothing alone: de la Cruz, van der Berg. */
const PARTICLE = /^(al|bin|da|das|de|del|della|der|den|di|dos|du|el|la|le|st\.?|van|von|y)$/i;

/** Every middle and last name, and each half of a hyphenated one. */
const laterNames = (student: Named): string[] =>
  plainFullName(student)
    .split(/\s+/)
    .slice(1)
    .flatMap((word) => [word, ...word.split('-')])
    .filter((word) => word && !PARTICLE.test(word));

/** How a refusal to put a comment in the bank begins, when it names another student. */
export const ALSO_NAMES = 'This comment also names ';

export const NAMES_CLASSMATE = 'This comment names a classmate. Show names to read it.';
const HOLDS_SURNAME = 'This comment holds a last name. Show names to read it.';

/**
 * With names hidden, why a comment cannot be shown even with this student's name taken out, or null. A
 * middle or last name alone is not found by `takeNameOut`, which has `{name}` stand for the first.
 */
export function withheld(text: string, student: Named, others: Named[]): string | null {
  if (otherNameIn(text, student, others) !== null) return NAMES_CLASSMATE;
  const forms = [student, ...others].flatMap(laterNames);
  const rest = takeNameOut(text, student).split(PLACE).join(' ');
  return spansOf(rest, forms).length > 0 ? HOLDS_SURNAME : null;
}

/** Whether one of these students is named, by any part of the name. One part alone must match in case, as above. */
export const namesAnyone = (text: string, students: Named[]): boolean =>
  spansOf(text, students.flatMap((student) => [...formsOf(student), ...laterNames(student)])).length > 0;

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
