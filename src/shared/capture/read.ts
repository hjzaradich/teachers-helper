// What a captured line means: which student, which tag, and what to keep.

import { plainName } from '../people/names';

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
}

// A name is a list of units (first, middle, last), and a unit is a list of parts: Hart-Lee is hart, lee.
type Unit = string[];

const SUFFIX = /^(jr|sr|ii|iii|iv)$/;

function keyOf(text: string): string {
  return plainName(text).replace(/[^\p{L}\p{N}]/gu, '');
}

function wordsOf(line: string): Word[] {
  return [...line.matchAll(/[^\s,:;]+|[,:;]+/g)]
    .filter((match) => !/^[.,:;!?|/•…–—-]+$/.test(match[0]))
    .map((match) => ({ key: keyOf(match[0]), at: match.index }));
}

function unitOf(text: string): Unit {
  return text.split(/[\s'’ʼ-]+/).map(keyOf).filter(Boolean);
}

/** The ways a student may be named: as units in order, and which of them is the last name. */
function formsOf(student: CaptureStudent): { units: Unit[]; lastAt: number }[] {
  const all = student.name.split(/\s+/).filter(Boolean);
  const suffix = all.length > 2 && SUFFIX.test(keyOf(all[all.length - 1]!)) ? [unitOf(all.pop()!)] : [];
  const [first = '', ...rest] = all;
  const givens = [first, student.preferredName].map(unitOf).filter((unit) => unit.length);
  const last = unitOf(rest[rest.length - 1] ?? '');
  const middle = unitOf(rest.slice(0, -1).join(' '));

  const forms: { units: Unit[]; lastAt: number }[] = [];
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

function findStudents(words: Word[], students: CaptureStudent[], reserved: Set<string>) {
  const matched = students.map((student) => {
    const forms = formsOf(student);
    return { student, forms, length: Math.max(0, ...forms.map((form) => match(words, form.units).length)) };
  });

  let length = Math.max(0, ...matched.map((entry) => entry.length));
  if (length) {
    let found = matched.filter((entry) => entry.length === length);
    // Part of a last name, "k" or "ki", only helps to choose between several. A tag is never one.
    const next = words[length]?.key;
    if (found.length > 1 && next && !reserved.has(next)) {
      const narrowed = found.filter((entry) =>
        entry.forms.some(({ units, lastAt }) => {
          if (lastAt < 1) return false;
          const before = match(words, units.slice(0, lastAt));
          const last = units[lastAt]!.join('');
          return before.units === lastAt && before.length === length && last !== next && last.startsWith(next);
        }),
      );
      if (narrowed.length) {
        found = narrowed;
        length += 1;
      }
    }
    return { students: found.map((entry) => entry.student), length, sure: true };
  }

  // A near miss on a first name is asked about, never taken.
  const first = words[0]?.key ?? '';
  if (first.length < 4) return { students: [], length: 0, sure: false };
  const near = students.filter((student) =>
    [student.name.split(/\s+/).find(Boolean) ?? '', student.preferredName]
      .map(keyOf)
      .some((name) => name && (name.startsWith(first) || oneSlip(first, name))),
  );
  return { students: near, length: near.length ? 1 : 0, sure: false };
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
      : { kind: 'choose', options: [...found.students].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 3) };

  let rest = words.slice(found.length);
  const contact = rest[0]?.key === 'contact';
  const tagged = contact ? null : findTag(rest, tags);
  rest = rest.slice(contact ? 1 : (tagged?.length ?? 0));

  const kept = rest[0] ? line.slice(rest[0].at).trimEnd() : '';
  const [initial = '', ...others] = kept;
  return { who, tag: tagged?.tag ?? null, contact, text: initial.toUpperCase() + others.join('') };
}
