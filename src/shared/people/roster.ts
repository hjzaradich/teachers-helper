// The names she is about to add to a class: what was pasted, what she corrected, and which of them are
// students she already has. It all fits in `RosterForm`, which is what would be kept through a lock.
import type { StudentRef } from './types';
import { plainName, readPastedNames, sortNameOf, type TypedName } from './names';

/** With an id, a student she already has is enrolled, or comes back, and no new one is made. */
export interface RosterEntry extends TypedName {
  studentId?: string;
}

export type Known = StudentRef & { classNames: string[] };

interface LineEdit {
  name?: string;
  /** Her answer for the name as it was then. `id` is null for someone else. */
  same?: { name: string; id: string | null };
}

export interface RosterForm {
  pasted: string;
  /** By the name as read and which of its kind it is, so that a correction stays with its line. */
  edits: Record<string, LineEdit>;
}

export const EMPTY_ROSTER: RosterForm = { pasted: '', edits: {} };

export interface RosterLine extends TypedName {
  key: string;
  /** Students she already has who have this name. */
  matches: Known[];
  /** One of `matches`, null for someone else, or undefined while she has not said. */
  same: string | null | undefined;
}

/** `practice` is the kind of the class: practice and real students never mix. */
export function readRoster(
  form: RosterForm,
  known: Known[],
  practice: boolean,
): { lines: RosterLine[]; repeated: string[] } {
  const seen = new Map<string, number>();
  const lines = readPastedNames(form.pasted).names.map((read): RosterLine => {
    const n = seen.get(read.name) ?? 0;
    seen.set(read.name, n + 1);
    const key = `${read.name}#${n}`;
    const edit = form.edits[key];
    const name = edit?.name ?? read.name;
    const plain = plainName(name);
    const matches = known.filter((student) => student.practice === practice && plainName(student.name) === plain);
    const answer = edit?.same?.name === plain ? edit.same.id : undefined;
    const gone = typeof answer === 'string' && matches.every(({ id }) => id !== answer);
    const same = matches.length === 0 || gone ? undefined : answer;
    return { key, name, sortName: name === read.name ? read.sortName : sortNameOf(name), matches, same };
  });

  const counts = new Map<string, { name: string; count: number }>();
  for (const { name } of lines) {
    const plain = plainName(name);
    if (!plain) continue;
    const entry = counts.get(plain) ?? { name, count: 0 };
    entry.count += 1;
    counts.set(plain, entry);
  }
  return { lines, repeated: [...counts.values()].filter(({ count }) => count > 1).map(({ name }) => name) };
}

/** What to send, or a sentence about what she still has to do. */
export function rosterEntries(lines: RosterLine[]): RosterEntry[] | string {
  if (lines.some(({ name }) => !name.trim())) return 'A name is empty. Type it, or take its line out of the box.';
  if (lines.some(({ matches, same }) => matches.length > 0 && same === undefined)) {
    return 'Say for each student you already have whether it is the same one.';
  }
  const ids = lines.flatMap(({ same }) => same ?? []);
  if (new Set(ids).size < ids.length) {
    return 'Two lines are marked as the same student. Choose “Someone else” for one, or take one out of the box.';
  }
  return lines.map(({ name, sortName, same }) => ({ name: name.trim(), sortName, ...(same ? { studentId: same } : {}) }));
}
