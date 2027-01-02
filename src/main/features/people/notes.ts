// Notes, finding them and who has none, their tags and drafts, and family contacts. The functions that write must run inside a transaction.
import { randomUUID } from 'node:crypto';
import type { Contact, Note, NoteFilter, PeopleInvoke } from '../../../shared/contract/people';
import { addDays, isRealDate, localDate, yearHint } from '../../../shared/dates';
import { plainName } from '../../../shared/people/names';
import type { ContactMethod, NoteSource, Tag, Tone } from '../../../shared/people/types';
import { UNDO_MS } from '../../../shared/people/undo';
import { PlainError } from '../../plain-error';
import type { Db, SqlValue } from '../../vault/db';
import { getClass } from './classes';

const NOTE_MAX = 5000;
const OUTCOME_MAX = 5000;
const TOPIC_MAX = 200;
const TAG_MAX = 40;
const NO_STUDENT = 'That student is not there any more. Go back to Classes.';
const NO_NOTE = 'That note is not there any more.';
const NO_CONTACT = 'That contact is not there any more.';
const NO_TAG = 'That tag is not there any more.';
const MOST_FOUND = 200;
const UNNOTICED_DAYS = 'unnoticed-days';
const DEFAULT_UNNOTICED_DAYS = 21;
const MOST_UNNOTICED_DAYS = 120;

// Counted in characters, so that one emoji does not count twice.
const isLonger = (text: string, max: number) => [...text].length > max;

const hasStudent = (db: Db, id: string) => !!db.get('SELECT 1 FROM student WHERE id = ?', [id]);
const hasTag = (db: Db, id: string) => !!db.get('SELECT 1 FROM tag WHERE id = ?', [id]);

/** The id, or null if there is no such tag, any more. */
const keptTag = (db: Db, id: string | null) => (id !== null && hasTag(db, id) ? id : null);

export const listTags = (db: Db): Tag[] => db.all<Tag>('SELECT id, name, tone FROM tag ORDER BY position, rowid');

/** Without an id, a new one. */
export function saveTag(db: Db, { id, name, tone }: { id: string | null; name: string; tone: Tone }): { id: string } {
  const trimmed = name.trim();
  if (!trimmed) throw new PlainError('Type a name for the tag.');
  if (isLonger(trimmed, TAG_MAX)) throw new PlainError(`Keep the name of a tag to ${TAG_MAX} characters.`);
  if (plainName(trimmed) === 'contact') throw new PlainError('A tag cannot be called “contact”. Type another name.');
  if (listTags(db).some((tag) => tag.id !== id && plainName(tag.name) === plainName(trimmed))) {
    throw new PlainError('You already have a tag with that name. Type another name.');
  }
  if (id !== null) {
    if (!hasTag(db, id)) throw new PlainError(NO_TAG);
    db.run('UPDATE tag SET name = ?, tone = ? WHERE id = ?', [trimmed, tone, id]);
    return { id };
  }
  const newId = randomUUID();
  db.run('INSERT INTO tag(id, name, tone, position) VALUES(?, ?, ?, (SELECT coalesce(max(position) + 1, 0) FROM tag))', [
    newId, trimmed, tone,
  ]);
  return { id: newId };
}

/** Its notes and drafts stay, without a tag. */
export function deleteTag(db: Db, id: string): void {
  db.run('DELETE FROM tag WHERE id = ?', [id]);
}

type NoteRow = Omit<Note, 'tag'> & { tagId: string | null; tagName: string | null; tone: Tone | null };

const SELECT_NOTES = `SELECT note.id, student_id AS studentId, text, source, day, at,
  tag.id AS tagId, tag.name AS tagName, tag.tone
  FROM note LEFT JOIN tag ON tag.id = note.tag_id`;

const toNote = ({ tagId, tagName, tone, ...note }: NoteRow): Note => ({
  ...note,
  tag: tagId === null ? null : { id: tagId, name: tagName!, tone: tone! },
});

export const listNotes = (db: Db, studentId: string): Note[] =>
  db.all<NoteRow>(`${SELECT_NOTES} WHERE student_id = ?`, [studentId]).map(toNote);

/**
 * The newest notes that have every word of `text`, in the note or in a name of the student. The words are
 * looked for here and not in SQL, which knows nothing of accents.
 */
export function searchNotes(db: Db, filter: NoteFilter): PeopleInvoke['notes:search'][1] {
  const { text, tagId, classId, from, to } = filter;
  const wanted: string[] = [];
  const params: SqlValue[] = [];
  const want = (condition: string, value: string | null) => {
    if (value === null) return;
    wanted.push(condition);
    params.push(value);
  };
  want('tag.id = ?', tagId);
  // Those who have left the class too.
  want('student_id IN (SELECT student_id FROM enrolment WHERE class_id = ?)', classId);
  want('day >= ?', from);
  want('day <= ?', to);

  const words = plainName(text).split(' ').filter(Boolean);
  const names = new Map(
    db
      .all<{ id: string; name: string; preferredName: string }>(
        'SELECT id, name, preferred_name AS preferredName FROM student',
      )
      .map((student) => [student.id, student]),
  );
  const rows = db.all<NoteRow>(
    `${SELECT_NOTES} ${wanted.length ? `WHERE ${wanted.join(' AND ')}` : ''}
     ORDER BY day DESC, at DESC, note.rowid DESC ${words.length ? '' : `LIMIT ${MOST_FOUND + 1}`}`,
    params,
  );
  const matching = words.length
    ? rows.filter((row) => {
        const { name, preferredName } = names.get(row.studentId)!;
        const haystack = plainName(`${row.text} ${name} ${preferredName}`);
        return words.every((word) => haystack.includes(word));
      })
    : rows;
  return {
    notes: matching.slice(0, MOST_FOUND).map((row) => ({ ...toNote(row), studentName: names.get(row.studentId)!.name })),
    more: matching.length > MOST_FOUND,
  };
}

export function getUnnoticedDays(db: Db): number {
  const kept = db.get<{ value: string }>('SELECT value FROM app_value WHERE key = ?', [UNNOTICED_DAYS]);
  return kept ? Number(kept.value) : DEFAULT_UNNOTICED_DAYS;
}

export function setUnnoticedDays(db: Db, days: number): void {
  if (!Number.isInteger(days) || days < 1 || days > MOST_UNNOTICED_DAYS) {
    throw new PlainError(`Choose from 1 to ${MOST_UNNOTICED_DAYS} days.`);
  }
  db.run(
    'INSERT INTO app_value(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [UNNOTICED_DAYS, String(days)],
  );
}

/**
 * The students of a class with no note since the chosen number of days before `today`: first those who
 * never had one, then by the longest gap.
 */
export function unnoticed(db: Db, classId: string, today: string): PeopleInvoke['notes:unnoticed'][1]['students'] {
  const since = addDays(today, -getUnnoticedDays(db));
  // By last name already, which stays the order of those with the same day.
  return getClass(db, classId)
    .students.filter(({ lastNoteDay }) => lastNoteDay === null || lastNoteDay < since)
    .sort((a, b) => (a.lastNoteDay ?? '').localeCompare(b.lastNoteDay ?? ''))
    .map(({ id, code, name, preferredName, practice, lastNoteDay }) => ({
      student: { id, code, name, preferredName, practice },
      lastNoteDay,
    }));
}

function checkNote(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) throw new PlainError('Type the note first.');
  if (isLonger(trimmed, NOTE_MAX)) throw new PlainError('That note is too long. Keep it to 5,000 characters.');
  return trimmed;
}

export function addNote(
  db: Db,
  input: { studentId: string; tagId: string | null; text: string; source: NoteSource },
  now: Date,
): Note {
  const text = checkNote(input.text);
  if (!hasStudent(db, input.studentId)) throw new PlainError(NO_STUDENT);
  const id = randomUUID();
  db.run('INSERT INTO note(id, student_id, tag_id, text, source, day, at) VALUES(?, ?, ?, ?, ?, ?, ?)', [
    id, input.studentId, keptTag(db, input.tagId), text, input.source, localDate(now), now.toISOString(),
  ]);
  return toNote(db.get<NoteRow>(`${SELECT_NOTES} WHERE note.id = ?`, [id])!);
}

export function updateNote(db: Db, input: { id: string; tagId: string | null; text: string }): void {
  const text = checkNote(input.text);
  if (!db.get('SELECT 1 FROM note WHERE id = ?', [input.id])) throw new PlainError(NO_NOTE);
  db.run('UPDATE note SET text = ?, tag_id = ? WHERE id = ?', [text, keptTag(db, input.tagId), input.id]);
}

export function getNoteDraft(db: Db, studentId: string): { text: string; tagId: string | null } | null {
  return (
    db.get<{ text: string; tagId: string | null }>('SELECT text, tag_id AS tagId FROM note_draft WHERE student_id = ?', [
      studentId,
    ]) ?? null
  );
}

/** An empty one is dropped. Nothing is kept for a student who is gone. */
export function setNoteDraft(
  db: Db,
  { studentId, text, tagId }: { studentId: string; text: string; tagId: string | null },
): void {
  const tag = keptTag(db, tagId);
  if ((!text && tag === null) || !hasStudent(db, studentId)) return dropNoteDraft(db, studentId);
  db.run(
    `INSERT INTO note_draft(student_id, tag_id, text) VALUES(?, ?, ?)
     ON CONFLICT(student_id) DO UPDATE SET tag_id = excluded.tag_id, text = excluded.text`,
    [studentId, tag, text],
  );
}

export function dropNoteDraft(db: Db, studentId: string): void {
  db.run('DELETE FROM note_draft WHERE student_id = ?', [studentId]);
}

export interface ContactInput {
  studentId: string;
  method: ContactMethod | null;
  topic: string;
  outcome: string;
  /** '' : today for a new one, and the day it has for one that is there. */
  day: string;
}

const SELECT_CONTACTS = 'SELECT id, student_id AS studentId, method, topic, outcome, day, at FROM contact';

export const listContacts = (db: Db, studentId: string): Contact[] =>
  db.all<Contact>(`${SELECT_CONTACTS} WHERE student_id = ?`, [studentId]);

function checkContact({ topic, outcome, day }: ContactInput): { topic: string; outcome: string } {
  const checked = { topic: topic.trim(), outcome: outcome.trim() };
  if (!checked.topic) throw new PlainError('Say what it was about.');
  if (isLonger(checked.topic, TOPIC_MAX)) {
    throw new PlainError(`Keep what it was about to ${TOPIC_MAX} characters.`);
  }
  if (isLonger(checked.outcome, OUTCOME_MAX)) throw new PlainError('Keep the outcome to 5,000 characters.');
  if (day && !isRealDate(day)) throw new PlainError(`That day is not a real date.${yearHint(day)}`);
  return checked;
}

export function addContact(db: Db, input: ContactInput, now: Date): Contact {
  const { topic, outcome } = checkContact(input);
  if (!hasStudent(db, input.studentId)) throw new PlainError(NO_STUDENT);
  const id = randomUUID();
  db.run('INSERT INTO contact(id, student_id, method, topic, outcome, day, at) VALUES(?, ?, ?, ?, ?, ?, ?)', [
    id, input.studentId, input.method, topic, outcome, input.day || localDate(now), now.toISOString(),
  ]);
  return db.get<Contact>(`${SELECT_CONTACTS} WHERE id = ?`, [id])!;
}

/** Without an id, a new one. The student of one that is there never changes. */
export function saveContact(db: Db, input: ContactInput & { id: string | null }, now: Date): { id: string } {
  if (input.id === null) return { id: addContact(db, input, now).id };
  const { topic, outcome } = checkContact(input);
  if (!db.get('SELECT 1 FROM contact WHERE id = ?', [input.id])) throw new PlainError(NO_CONTACT);
  db.run('UPDATE contact SET method = ?, topic = ?, outcome = ?, day = coalesce(nullif(?, \'\'), day) WHERE id = ?', [
    input.method, topic, outcome, input.day, input.id,
  ]);
  return { id: input.id };
}

/** What was deleted, and how to bring it back. */
export interface Deleted {
  studentId: string;
  restore(db: Db): void;
}

export function deleteNote(db: Db, id: string): Deleted | undefined {
  const row = db.get<Omit<Note, 'tag'> & { tagId: string | null }>(
    'SELECT id, student_id AS studentId, tag_id AS tagId, text, source, day, at FROM note WHERE id = ?',
    [id],
  );
  if (!row) return undefined;
  db.run('DELETE FROM note WHERE id = ?', [id]);
  return {
    studentId: row.studentId,
    restore: (into) =>
      into.run('INSERT INTO note(id, student_id, tag_id, text, source, day, at) VALUES(?, ?, ?, ?, ?, ?, ?)', [
        row.id, row.studentId, keptTag(into, row.tagId), row.text, row.source, row.day, row.at,
      ]),
  };
}

export function deleteContact(db: Db, id: string): Deleted | undefined {
  const row = db.get<Contact>(`${SELECT_CONTACTS} WHERE id = ?`, [id]);
  if (!row) return undefined;
  db.run('DELETE FROM contact WHERE id = ?', [id]);
  return {
    studentId: row.studentId,
    restore: (into) =>
      into.run('INSERT INTO contact(id, student_id, method, topic, outcome, day, at) VALUES(?, ?, ?, ?, ?, ?, ?)', [
        row.id, row.studentId, row.method, row.topic, row.outcome, row.day, row.at,
      ]),
  };
}

/** Holds what was just deleted, in memory only, for as long as Undo is offered. */
export class JustDeleted {
  private held = new Map<string, Deleted & { timer: NodeJS.Timeout }>();

  keep(id: string, deleted: Deleted | undefined): void {
    if (!deleted) return;
    this.take(id);
    const timer = setTimeout(() => this.held.delete(id), UNDO_MS);
    this.held.set(id, { ...deleted, timer });
  }

  /** It is given out once. */
  take(id: string): Deleted | undefined {
    const found = this.held.get(id);
    clearTimeout(found?.timer);
    this.held.delete(id);
    return found;
  }

  /** Drops what belongs to students who are gone. */
  keepOnly(isThere: (studentId: string) => boolean): void {
    for (const [id, { studentId }] of this.held) if (!isThere(studentId)) this.take(id);
  }

  clear(): void {
    this.keepOnly(() => false);
  }
}
