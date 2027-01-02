import { randomUUID } from 'node:crypto';
import { isRealDate, yearHint } from '../../shared/dates';
import type { Task, TaskLink, TaskSource } from '../../shared/types';
import { PlainError } from '../plain-error';
import type { Db, SqlValue } from '../vault/db';

const MAX_TITLE_LENGTH = 500;
const MAX_NOTES_LENGTH = 5000;
const MAX_STARRED = 3;
const LINK_TABLES: Record<TaskLink['kind'], string> = { unit: 'unit', lab: 'lab', student: 'student' };

type LinkTarget = Pick<TaskLink, 'kind' | 'id'>;

export interface NewTask {
  title: string;
  dueDate?: string | null;
  notes?: string;
  link?: LinkTarget | null;
  source?: TaskSource;
  /** The planned lab run that a prep task belongs to, and how many days before it the task is due. */
  labRunId?: string;
  prepDaysBefore?: number;
}

interface TaskRow {
  id: string;
  title: string;
  due_date: string | null;
  done: number;
  done_at: string | null;
  created_at: string;
  notes: string;
  starred: number;
  source: TaskSource;
  unit_id: string | null;
  lab_id: string | null;
  student_id: string | null;
  unit_name: string | null;
  lab_title: string | null;
  student_name: string | null;
  practice: number | null;
}

const SELECT_TASKS = `SELECT task.*, unit.name AS unit_name, lab.title AS lab_title, student.name AS student_name, student.practice
  FROM task LEFT JOIN unit ON unit.id = task.unit_id LEFT JOIN lab ON lab.id = task.lab_id
  LEFT JOIN student ON student.id = task.student_id`;

/** Not done first, then by due date with no date last, then in the order they were added. */
export function listTasks(db: Db): Task[] {
  return db
    .all<TaskRow>(`${SELECT_TASKS} ORDER BY done, due_date IS NULL, due_date, task.created_at, task.rowid`)
    .map(toTask);
}

export function addTask(db: Db, input: NewTask, now: Date): Task {
  const id = randomUUID();
  const title = checkTitle(input.title);
  const dueDate = checkDueDate(input.dueDate ?? null);
  const notes = checkNotes(input.notes ?? '');
  const { unitId, labId, studentId } = checkLink(db, input.link ?? null);
  db.run(
    `INSERT INTO task(id, title, due_date, created_at, notes, source, unit_id, lab_id, student_id, lab_run_id, prep_days_before)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, title, dueDate, now.toISOString(), notes, input.source ?? 'own',
      unitId, labId, studentId, input.labRunId ?? null, input.prepDaysBefore ?? null,
    ],
  );
  return toTask(db.get<TaskRow>(`${SELECT_TASKS} WHERE task.id = ?`, [id])!);
}

/** A field that is left out stays as it is. */
export function updateTask(
  db: Db,
  id: string,
  patch: { title?: string; dueDate?: string | null; notes?: string; link?: LinkTarget | null },
): void {
  assertExists(db, id);
  // Everything is checked before anything is written.
  const changes: [column: string, value: SqlValue][] = [];
  if (patch.title !== undefined) changes.push(['title', checkTitle(patch.title)]);
  if (patch.dueDate !== undefined) changes.push(['due_date', checkDueDate(patch.dueDate)]);
  if (patch.notes !== undefined) changes.push(['notes', checkNotes(patch.notes)]);
  if (patch.link !== undefined) {
    const { unitId, labId, studentId } = checkLink(db, patch.link);
    changes.push(['unit_id', unitId], ['lab_id', labId], ['student_id', studentId]);
  }
  if (changes.length === 0) return;
  db.run(`UPDATE task SET ${changes.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ?`, [
    ...changes.map(([, value]) => value),
    id,
  ]);
}

export function setTaskDone(db: Db, id: string, done: boolean, now: Date): void {
  // A finished task gives up its star, so that another can have it. One that was done already keeps its time.
  db.run(
    `UPDATE task SET done = ?1, starred = CASE WHEN ?1 THEN 0 ELSE starred END,
       done_at = CASE WHEN NOT ?1 THEN NULL WHEN done THEN done_at ELSE ?3 END
     WHERE id = ?2`,
    [done ? 1 : 0, id, now.toISOString()],
  );
}

export function setTaskStarred(db: Db, id: string, starred: boolean): void {
  assertExists(db, id);
  if (starred) {
    if (db.get('SELECT 1 FROM task WHERE id = ? AND done', [id])) throw new PlainError('A finished task cannot have a star.');
    const { others } = db.get<{ others: number }>('SELECT count(*) AS others FROM task WHERE starred AND id <> ?', [id])!;
    if (others >= MAX_STARRED) {
      throw new PlainError('You have three starred tasks already. Take a star off one first.');
    }
  }
  db.run('UPDATE task SET starred = ? WHERE id = ?', [starred ? 1 : 0, id]);
}

export function deleteTask(db: Db, id: string): void {
  db.run('DELETE FROM task WHERE id = ?', [id]);
}

function assertExists(db: Db, id: string): void {
  if (!db.get('SELECT 1 FROM task WHERE id = ?', [id])) throw new PlainError('That task is no longer there.');
}

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    dueDate: row.due_date,
    done: row.done !== 0,
    doneAt: row.done_at,
    createdAt: row.created_at,
    notes: row.notes,
    starred: row.starred !== 0,
    source: row.source,
    link: linkOf(row),
  };
}

// An id here always has its name: the database clears the id of a removed unit or lab, and a removed student takes the task.
function linkOf(row: TaskRow): TaskLink | null {
  if (row.unit_id !== null) return { kind: 'unit', id: row.unit_id, title: row.unit_name! };
  if (row.lab_id !== null) return { kind: 'lab', id: row.lab_id, title: row.lab_title! };
  if (row.student_id !== null) {
    return { kind: 'student', id: row.student_id, title: row.student_name!, ...(row.practice && { practice: true }) };
  }
  return null;
}

function checkTitle(text: string): string {
  const title = text.trim();
  if (title === '') throw new PlainError('Type what the task is first.');
  // Counted in characters, so that one emoji does not count twice.
  if ([...title].length > MAX_TITLE_LENGTH) {
    throw new PlainError(`That task is too long. Keep it to ${MAX_TITLE_LENGTH} characters.`);
  }
  return title;
}

function checkNotes(notes: string): string {
  if ([...notes].length > MAX_NOTES_LENGTH) {
    throw new PlainError(`Those notes are too long. Keep them to ${MAX_NOTES_LENGTH} characters.`);
  }
  return notes;
}

function checkDueDate(dueDate: string | null): string | null {
  if (dueDate !== null && !isRealDate(dueDate)) {
    throw new PlainError(`That due date is not a real date.${yearHint(dueDate)}`);
  }
  return dueDate;
}

/** The three columns that hold a link. At most one of them is filled. */
function checkLink(
  db: Db,
  link: LinkTarget | null,
): { unitId: string | null; labId: string | null; studentId: string | null } {
  if (link && !db.get(`SELECT 1 FROM ${LINK_TABLES[link.kind]} WHERE id = ?`, [link.id])) {
    const what = link.kind === 'student' ? 'student' : 'unit or lab';
    throw new PlainError(`The ${what} for this task is no longer there.`);
  }
  return {
    unitId: link?.kind === 'unit' ? link.id : null,
    labId: link?.kind === 'lab' ? link.id : null,
    studentId: link?.kind === 'student' ? link.id : null,
  };
}
