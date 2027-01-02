// Reading a captured line, saving it, and undoing that. The functions that write must run inside a transaction.
import { createHash, randomUUID } from 'node:crypto';
import { readCapture, type CaptureReading, type CaptureStudent } from '../../../shared/capture/read';
import type { IpcInvoke } from '../../../shared/ipc-contract';
import { paletteLabels } from '../../../shared/people/labels';
import { plainName } from '../../../shared/people/names';
import type { Tag } from '../../../shared/people/types';
import { PlainError } from '../../plain-error';
import { addTask, deleteTask } from '../../repos/tasks';
import type { Db } from '../../vault/db';
import { listStudents } from '../people/classes';
import { addContact, addNote, deleteContact, deleteNote, listTags } from '../people/notes';

const LINE_MAX = 5000; // as long as a note
const TOPIC_MAX = 200;
const TITLE_MAX = 500;

type SavedAs = 'note' | 'contact' | 'task';
type Saved = { as: SavedAs; id: string; print: string };

const remove: Record<SavedAs, (db: Db, id: string) => unknown> = {
  note: deleteNote,
  contact: deleteContact,
  task: deleteTask,
};

// What can still be undone. Only a fingerprint of each row, so that no text or name is kept here.
const saved = new Map<string, Saved>();

/** Everyone who is in a class now. Those with one name differ in `className`. */
function captureStudents(db: Db): CaptureStudent[] {
  const students = listStudents(db).filter(({ classNames }) => classNames.length > 0);
  const labels = paletteLabels([], [], students).students;
  return students.map(({ id, name, preferredName, practice }, i) => ({
    id,
    name,
    preferredName,
    className: labels[i]!.slice(`${name}, `.length),
    practice,
  }));
}

export const readLine = (db: Db, line: string): CaptureReading<Tag> => readCapture(line, captureStudents(db), listTags(db));

/** Null once the row is gone. The name of the table is one of three, never anything from a window. */
function fingerprint(db: Db, as: SavedAs, id: string): string | null {
  const row = db.get(`SELECT * FROM ${as} WHERE id = ?`, [id]);
  return row ? createHash('sha256').update(JSON.stringify(row)).digest('hex') : null;
}

function checkLine(line: string): string {
  const text = line.trim();
  if (!text) throw new PlainError('Type something to save first.');
  // Counted in characters, so that one emoji does not count twice.
  if ([...text].length > LINE_MAX) throw new PlainError('That line is too long. Keep it to 5,000 characters.');
  return text;
}

/** A line longer than a title may be is cut there, and all of it goes into `rest`. */
function titled(text: string, max: number): { title: string; rest: string } {
  const characters = [...text];
  if (characters.length <= max) return { title: text, rest: '' };
  return { title: `${characters.slice(0, max - 1).join('').trimEnd()}…`, rest: text };
}

/** The student's name, with the class if another has the same one. */
function whose(db: Db, studentId: string, whatNow: string): string {
  const all = listStudents(db);
  const student = all.find(({ id }) => id === studentId);
  if (!student) throw new PlainError(`That student is not there any more. ${whatNow}`);
  const { name } = student;
  if (all.filter((other) => plainName(other.name) === plainName(name)).length === 1) return name;
  const className = captureStudents(db).find(({ id }) => id === studentId)?.className;
  return className ? `${name}, ${className}` : name;
}

export function saveCapture(
  db: Db,
  input: IpcInvoke['capture:save'][0],
  now: Date,
): { undoId: string; savedFor: string } {
  const text = checkLine(input.text);
  let id: string;
  let savedFor = '';
  if (input.as === 'task') {
    const { studentId } = input;
    if (studentId !== null) savedFor = whose(db, studentId, 'Check the line and save it again.');
    const { title, rest } = titled(text, TITLE_MAX);
    const link = studentId === null ? null : { kind: 'student' as const, id: studentId };
    id = addTask(db, { title, notes: rest, link }, now).id;
  } else {
    const { studentId, tagId } = input;
    savedFor = whose(db, studentId, 'Choose another one, or press ⌥T to save this as a task.');
    if (input.as === 'note') {
      id = addNote(db, { studentId, tagId, text, source: 'capture' }, now).id;
    } else {
      const { title, rest } = titled(text, TOPIC_MAX);
      id = addContact(db, { studentId, method: null, topic: title, outcome: rest, day: '' }, now).id;
    }
  }
  const undoId = randomUUID();
  saved.set(undoId, { as: input.as, id, print: fingerprint(db, input.as, id)! });
  return { undoId, savedFor };
}

/** What an undo will delete. */
export function findSaved(undoId: string): Saved {
  const found = saved.get(undoId);
  if (!found) throw new PlainError("It is too late to undo that here. Open Teacher's Helper to delete it.");
  return found;
}

/** Once it is undone or refused. */
export const dropSaved = (undoId: string): void => void saved.delete(undoId);

export function undoCapture(db: Db, { as, id, print }: Saved): void {
  const current = fingerprint(db, as, id);
  if (current === null) throw new PlainError('That was deleted already.');
  if (current !== print) {
    throw new PlainError("This was changed after it was saved, so it stays. Open Teacher's Helper to delete it.");
  }
  remove[as](db, id);
}

/** For a lock. */
export const forgetSaved = (): void => saved.clear();
