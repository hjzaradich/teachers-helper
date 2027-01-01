// What a captured line means: which student, which tag, and what to keep.

import { plainName, withoutBrackets } from '../people/names';

export interface CaptureStudent {
  id: string;
  name: string;
  preferredName: string;
  className: string;
}

export type WhoReading =
  | { kind: 'one'; student: CaptureStudent }
  | { kind: 'choose'; options: CaptureStudent[] } // at most 3
  | { kind: 'none' };

export interface CaptureReading<T extends { name: string }> {
  who: WhoReading;
  tag: T | null;
  contact: boolean;
  text: string;
}

interface Word {
  /** Letters and digits only, so that O'Neil is oneil. */
  key: string;
  /** Where it begins in the line. */
  at: number;
  dotted: boolean;
  raw: string;
  /** Punctuation or the end of the line comes after it. */
  closed: boolean;
}

// A name is a list of units (first, middle, last), and a unit is a list of parts: Hart-Lee is hart, lee.
type Unit = string[];

const SUFFIX = /^(jr|sr|ii|iii|iv)$/;
const PUNCTUATION = /^[.,:;!?|/•…–—-]+$/;
// Words that are also last names, or the start of one.
const SHORT = new Set(
  'is in so an on as at am be he she her his do did was had has can may to the not no my we it if or of and but'.split(' '),
);

function keyOf(text: string): string {
  return plainName(text).replace(/[^\p{L}\p{N}]/gu, '');
}

function wordsOf(line: string): Word[] {
  const all = [...line.matchAll(/[^\s,:;]+|[,:;]+/g)];
  return all.flatMap((match, i) => {
    const raw = match[0];
    if (PUNCTUATION.test(raw)) return [];
    const next = all[i + 1]?.[0];
    const closed = /[^\p{L}\p{N}]$/u.test(raw) || !next || PUNCTUATION.test(next);
    return [{ key: keyOf(raw), at: match.index, dotted: raw.endsWith('.'), raw, closed }];
  });
}

function unitOf(text: string): Unit {
  return text.split(/[\s'’ʼ-]+/).map(keyOf).filter(Boolean);
}

/** The ways a student may be named: as units in order, and which of them is the last name. */
function formsOf(student: CaptureStudent): { units: Unit[]; lastAt: number }[] {
  const name = withoutBrackets(student.name);
  const all = name.split(/\s+/).filter(Boolean);
  const suffix = all.length > 2 && SUFFIX.test(keyOf(all[all.length - 1]!)) ? [unitOf(all.pop()!)] : [];
  const [first = '', ...rest] = all;
  const givens = [first, student.preferredName].map(unitOf).filter((unit) => unit.length);
  // "Mary Jane" may be typed as one word, whether Jane is a middle or a last name.
  if (all.length > 2) givens.push([keyOf(all.slice(0, -1).join(''))]);
  const last = unitOf(rest[rest.length - 1] ?? '');
  const middle = unitOf(rest.slice(0, -1).join(' '));

  const forms: { units: Unit[]; lastAt: number }[] = [{ units: [[keyOf(name)]], lastAt: 0 }];
  for (const given of givens) {
    if (!last.length) {
      forms.push({ units: [given], lastAt: -1 });
      continue;
    }
    forms.push({ units: [given, last, ...suffix], lastAt: 1 });
    forms.push({ units: [last, given], lastAt: 0 });
    if (middle.length) {
      const surname = unitOf(rest.join(' '));
      forms.push({ units: [given, middle, last, ...suffix], lastAt: 2 });
      forms.push({ units: [surname, given], lastAt: 0 });
    }
  }
  return forms;
}

/** How many words from the start spell whole units, and how many units that is. */
function match(words: Word[], units: Unit[]): { length: number; units: number } {
  let taken = 0;
  let length = 0;
  let whole = 0;
  for (const unit of units) {
    let part = 0;
    while (part < unit.length) {
      const key = words[taken]?.key;
      if (!key) return { length, units: whole };
      // One word may spell several parts: "hartlee".
      let joined = '';
      let end = part;
      while (end < unit.length && joined.length < key.length) joined += unit[end++];
      if (joined !== key) return { length, units: whole };
      part = end;
      taken += 1;
    }
    length = taken;
    whole += 1;
  }
  return { length, units: whole };
}

/** One letter added, dropped, changed, or two neighbours swapped. */
function oneSlip(a: string, b: string): boolean {
  if (a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const x = a.slice(i);
  const y = b.slice(i);
  return (
    x.slice(1) === y ||
    y.slice(1) === x ||
    x.slice(1) === y.slice(1) ||
    (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
  );
}

/** "a" and "i" are words too, so they need their dot to be initials. */
function bareWord(word: Word): boolean {
  return (word.key === 'a' || word.key === 'i') && !word.dotted;
}

/** An ordinary short word, which is not taken for a name unless dotted. */
function shortWord(word: Word): boolean {
  return SHORT.has(word.key) && !word.dotted;
}

/** Whether the word at i is the start of a last name, as "k" or "ki" is of Kim. */
function startsLast(words: Word[], i: number, last: string, reserved: Set<string>): boolean {
  const word = words[i];
  if (!word?.key || reserved.has(word.key) || bareWord(word)) return false;
  if (word.key === last || !last.startsWith(word.key)) return false;
  // One letter or a dot says initial. Longer bare words must be followed by what ends a name.
  if (word.key.length === 1 || word.dotted) return true;
  const next = words[i + 1];
  return !SHORT.has(word.key) && (word.closed || (next !== undefined && reserved.has(next.key)));
}

/** After a misheard first name: those whose last name, or its start, comes next. */
function narrowByLast(words: Word[], students: CaptureStudent[], reserved: Set<string>) {
  const rest = words.slice(1);
  const spelled = students.map((student) => {
    let whole = 0;
    let part = 0;
    for (const { units, lastAt } of formsOf(student)) {
      if (lastAt < 1) continue;
      const all = match(rest, units.slice(1));
      if (all.units >= lastAt && !(students.length > 1 && shortWord(rest[all.length - 1]!))) {
        whole = Math.max(whole, all.length);
      }
      const before = match(rest, units.slice(1, lastAt));
      if (before.units === lastAt - 1 && startsLast(rest, before.length, units[lastAt]!.join(''), reserved)) {
        part = Math.max(part, before.length + 1);
      }
    }
    return { student, whole, part };
  });

  // A whole last name counts before the start of one.
  for (const kind of ['whole', 'part'] as const) {
    const length = Math.max(0, ...spelled.map((entry) => entry[kind]));
    if (length) {
      const narrowed = spelled.filter((entry) => entry[kind] === length).map((entry) => entry.student);
      return { students: narrowed, length: length + 1 };
    }
  }
  return { students, length: 1 };
}

/** A single letter, with or without its dot, that can stand for a last name. */
function isInitial(word: Word | undefined, reserved: Set<string>): boolean {
  return word !== undefined && /^\p{L}\.*$/u.test(word.raw) && !bareWord(word) && !reserved.has(word.key);
}

function byName(students: CaptureStudent[]): CaptureStudent[] {
  return [...students].sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether a typed first word is this student's first or preferred name, or near it. */
function nearFirst(student: CaptureStudent, typed: string): boolean {
  return [student.name.split(/\s+/).find(Boolean) ?? '', student.preferredName]
    .map(keyOf)
    .some((name) => name && (name === typed || (typed.length >= 4 && (name.startsWith(typed) || oneSlip(typed, name)))));
}

/** Everyone whose name starts the line, and how many words of it each one takes. */
function matchStudents(words: Word[], students: CaptureStudent[]) {
  const matched = students.map((student) => {
    const forms = formsOf(student);
    return { student, forms, length: Math.max(0, ...forms.map((form) => match(words, form.units).length)) };
  });

  // With several of one first name, "so" in "jordan so happy" is not taken for the last name So.
  return matched.map((entry) => {
    const lengths = entry.forms.map(({ units, lastAt }) => {
      const all = match(words, units);
      if (lastAt < 1 || all.units <= lastAt) return all.length;
      const end = match(words, units.slice(0, lastAt + 1)).length;
      if (!shortWord(words[end - 1]!)) return all.length;
      const before = match(words, units.slice(0, lastAt)).length;
      const several = matched.some(
        (other) => other.length >= before && keyOf(other.student.name) !== keyOf(entry.student.name),
      );
      return several ? before : all.length;
    });
    return { ...entry, length: Math.max(0, ...lengths) };
  });
}

/**
 * One student fits the first name, and the next word may say more. Their own initial is part of the name.
 * Another initial, or the last name of someone whose first name is as near, gives everyone it could be.
 */
function afterFirstName(
  words: Word[],
  length: number,
  found: ReturnType<typeof matchStudents>[number],
  students: CaptureStudent[],
  reserved: Set<string>,
) {
  const word = words[length];
  const givenOnly = found.forms.some(({ units, lastAt }) => {
    if (lastAt === 0) return false;
    const before = match(words, lastAt < 0 ? units : units.slice(0, lastAt));
    return before.length === length && before.units === (lastAt < 0 ? units.length : lastAt);
  });
  if (!word || !givenOnly || reserved.has(word.key) || bareWord(word)) return null;

  const initial = isInitial(word, reserved);
  const lasts = (forms: { units: Unit[]; lastAt: number }[]) =>
    forms.filter((form) => form.lastAt > 0).map((form) => form.units.slice(form.lastAt));
  const fits = (forms: { units: Unit[]; lastAt: number }[]) =>
    initial && lasts(forms).some((last) => last[0]!.join('').startsWith(word.key));

  let taken = 1;
  const others = students.filter((student) => {
    if (student === found.student || !nearFirst(student, words[0]!.key)) return false;
    const forms = formsOf(student);
    let whole = 0;
    for (const last of lasts(forms)) {
      const spelled = match(words.slice(length), last);
      if (spelled.units > 0 && !shortWord(words[length + spelled.length - 1]!)) whole = Math.max(whole, spelled.length);
    }
    taken = Math.max(taken, whole);
    return whole > 0 || fits(forms);
  });

  if (!others.length) {
    if (!initial) return null;
    if (fits(found.forms)) return { students: [found.student], length: length + 1, sure: true };
  }
  return { students: [found.student, ...byName(others)], length: length + taken, sure: false };
}

function findStudents(words: Word[], students: CaptureStudent[], reserved: Set<string>) {
  const matched = matchStudents(words, students);

  let length = Math.max(0, ...matched.map((entry) => entry.length));
  if (length) {
    let found = matched.filter((entry) => entry.length === length);
    if (found.length === 1) {
      const further = afterFirstName(words, length, found[0]!, students, reserved);
      if (further) return further;
    }
    // Part of a last name, "k" or "ki", only helps to choose between several. A tag is never one.
    if (found.length > 1) {
      const narrowed = found.filter((entry) =>
        entry.forms.some(({ units, lastAt }) => {
          if (lastAt < 1) return false;
          const before = match(words, units.slice(0, lastAt));
          const last = units[lastAt]!.join('');
          return before.units === lastAt && before.length === length && startsLast(words, length, last, reserved);
        }),
      );
      if (narrowed.length) {
        found = narrowed;
        length += 1;
      }
    }
    return { students: byName(found.map((entry) => entry.student)), length, sure: true };
  }

  // A near miss on a first name is asked about, never taken.
  const first = words[0]?.key ?? '';
  if (first.length < 4) return { students: [], length: 0, sure: false };
  const near = students.filter((student) => nearFirst(student, first));
  const narrowed = narrowByLast(words, near, reserved);
  // An initial that is nobody's is still part of the name she meant, not of the note.
  const stray = near.length > 0 && narrowed.length === 1 && isInitial(words[1], reserved);
  return { students: byName(narrowed.students), length: stray ? 2 : narrowed.length, sure: false };
}

/** A whole tag name, or else its first word, if that fits one tag only. */
function findTag<T extends { name: string }>(words: Word[], tags: T[]): { tag: T; length: number } | null {
  const named = tags.map((tag) => ({ tag, keys: tag.name.split(/\s+/).map(keyOf).filter(Boolean) }));
  const whole = named
    .filter(({ keys }) => keys.length && keys.every((key, i) => words[i]?.key === key))
    .sort((a, b) => b.keys.length - a.keys.length)[0];
  if (whole) return { tag: whole.tag, length: whole.keys.length };
  const started = named.filter(({ keys }) => keys[0] && keys[0] === words[0]?.key);
  return started.length === 1 ? { tag: started[0]!.tag, length: 1 } : null;
}

export function readCapture<T extends { name: string }>(
  line: string,
  students: CaptureStudent[],
  tags: T[],
): CaptureReading<T> {
  const words = wordsOf(line);
  const reserved = new Set(['contact', ...tags.map((tag) => keyOf(tag.name.split(/\s+/)[0] ?? ''))]);
  const found = findStudents(words, students, reserved);

  const [student] = found.students;
  if (!student) return { who: { kind: 'none' }, tag: null, contact: false, text: line };
  const who: WhoReading =
    found.sure && found.students.length === 1
      ? { kind: 'one', student }
      : { kind: 'choose', options: found.students.slice(0, 3) };

  let rest = words.slice(found.length);
  const contact = rest[0]?.key === 'contact';
  const tagged = contact ? null : findTag(rest, tags);
  rest = rest.slice(contact ? 1 : (tagged?.length ?? 0));

  const kept = rest[0] ? line.slice(rest[0].at).trimEnd() : '';
  const [initial = '', ...others] = kept;
  return { who, tag: tagged?.tag ?? null, contact, text: initial.toUpperCase() + others.join('') };
}
