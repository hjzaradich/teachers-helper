import { randomUUID } from 'node:crypto';
import type { Lab, LabRun } from '../../../shared/contract/labs';
import { addDays, isRealDate } from '../../../shared/dates';
import { writtenPrepSteps } from '../../../shared/labs/words';
import { PlainError } from '../../plain-error';
import { addTask } from '../../repos/tasks';
import type { Db } from '../../vault/db';
import { getLab } from './labs';

const GONE = 'That planned run is no longer there.';

/** Makes a task of each prep step too. Must run inside a transaction. */
export function planRun(db: Db, input: Omit<LabRun, 'id'>, today: string, now: Date): LabRun {
  const { labId, date, sections, groupsPerSection, sparePercent } = input;
  checkDate(date, today);
  const { content } = getLab(db, labId);
  const id = randomUUID();
  db.run(
    `INSERT INTO lab_run(id, lab_id, date, sections, groups_per_section, spare_percent, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?)`,
    [id, labId, date, sections, groupsPerSection, sparePercent, now.toISOString()],
  );
  for (const { text, daysBefore } of writtenPrepSteps(content)) {
    addTask(
      db,
      {
        title: text,
        dueDate: prepDate(date, daysBefore, today),
        link: { kind: 'lab', id: labId },
        source: 'lab-prep',
        labRunId: id,
        prepDaysBefore: daysBefore,
      },
      now,
    );
  }
  return { id, labId, date, sections, groupsPerSection, sparePercent };
}

/** Prep that is done stays on its day. Must run inside a transaction. */
export function moveRun(db: Db, runId: string, date: string, today: string): void {
  checkDate(date, today);
  assertExists(db, runId);
  db.run('UPDATE lab_run SET date = ? WHERE id = ?', [date, runId]);
  const open = db.all<{ id: string; prep_days_before: number }>(
    'SELECT id, prep_days_before FROM task WHERE lab_run_id = ? AND NOT done',
    [runId],
  );
  for (const task of open) {
    db.run('UPDATE task SET due_date = ? WHERE id = ?', [prepDate(date, task.prep_days_before, today), task.id]);
  }
}

/** The database removes its prep tasks with it. */
export function deleteRun(db: Db, runId: string): void {
  assertExists(db, runId);
  db.run('DELETE FROM lab_run WHERE id = ?', [runId]);
}

/** A planned run with its lab. */
export function getRun(db: Db, runId: string): { lab: Lab; run: LabRun } {
  const row = db.get<{ lab_id: string }>('SELECT lab_id FROM lab_run WHERE id = ?', [runId]);
  const lab = row && getLab(db, row.lab_id);
  const run = lab?.runs.find(({ id }) => id === runId);
  if (!lab || !run) throw new PlainError(GONE);
  return { lab, run };
}

/** Dates are compared as texts, which puts them in order. */
function prepDate(date: string, daysBefore: number, today: string): string {
  const due = addDays(date, -daysBefore);
  return due < today ? today : due;
}

function checkDate(date: string, today: string): void {
  if (!isRealDate(date)) throw new PlainError('That is not a real date.');
  if (date < today) throw new PlainError('That day has passed. Choose today or a later day.');
}

function assertExists(db: Db, runId: string): void {
  if (!db.get('SELECT 1 FROM lab_run WHERE id = ?', [runId])) {
    throw new PlainError(GONE);
  }
}
