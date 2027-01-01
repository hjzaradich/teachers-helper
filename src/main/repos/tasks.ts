import { randomUUID } from 'node:crypto';
import type { Task } from '../../shared/types';
import { PlainError } from '../plain-error';
import type { Db } from '../vault/db';

const MAX_TITLE_LENGTH = 500;

interface TaskRow {
  id: string;
  title: string;
  due_date: string | null;
  done: number;
  created_at: string;
}

/** Not done first, then by due date with no date last, then in the order they were added. */
export function listTasks(db: Db): Task[] {
  return db
    .all<TaskRow>('SELECT * FROM task ORDER BY done, due_date IS NULL, due_date, created_at, rowid')
    .map((row) => ({
      id: row.id,
      title: row.title,
      dueDate: row.due_date,
      done: row.done !== 0,
      createdAt: row.created_at,
    }));
}

export function addTask(db: Db, input: { title: string; dueDate?: string | null }, now: Date): Task {
  const title = input.title.trim();
  const dueDate = input.dueDate ?? null;
  if (title === '') throw new PlainError('Type what the task is first.');
  // Counted in characters, so that one emoji does not count twice.
  if ([...title].length > MAX_TITLE_LENGTH) {
    throw new PlainError(`That task is too long. Keep it to ${MAX_TITLE_LENGTH} characters.`);
  }
  if (dueDate !== null && !isRealDate(dueDate)) throw new PlainError('That due date is not a real date.');

  const task: Task = { id: randomUUID(), title, dueDate, done: false, createdAt: now.toISOString() };
  db.run('INSERT INTO task(id, title, due_date, done, created_at) VALUES(?, ?, ?, 0, ?)', [
    task.id,
    task.title,
    task.dueDate,
    task.createdAt,
  ]);
  return task;
}

export function setTaskDone(db: Db, id: string, done: boolean): void {
  db.run('UPDATE task SET done = ? WHERE id = ?', [done ? 1 : 0, id]);
}

export function deleteTask(db: Db, id: string): void {
  db.run('DELETE FROM task WHERE id = ?', [id]);
}

/** True for a day that exists, written as YYYY-MM-DD. */
function isRealDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  // February 30 becomes March 2, so it does not come back the same.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}
