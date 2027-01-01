import { randomUUID } from 'node:crypto';
import type { SchoolDates } from '../../../shared/contract/today';
import { isRealDate, yearHint } from '../../../shared/dates';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';

export function getSchoolDates(db: Db): SchoolDates {
  const rows = db.all<{ kind: string; date: string }>('SELECT kind, date FROM school_date ORDER BY date');
  const dayOf = (kind: string) => rows.find((row) => row.kind === kind)?.date ?? null;
  return {
    firstDay: dayOf('first-day'),
    lastDay: dayOf('last-day'),
    gradingPeriods: rows.filter((row) => row.kind === 'grading-period').map((row) => row.date),
  };
}

/** Takes the place of all the dates. The caller starts whatever is due by them. */
export function setSchoolDates(db: Db, dates: SchoolDates): void {
  const { firstDay, lastDay, gradingPeriods } = dates;
  const wrong = [firstDay, lastDay, ...gradingPeriods].filter(
    (date): date is string => date !== null && !isRealDate(date),
  );
  if (wrong.length > 0) {
    const hint = wrong.map(yearHint).find((text) => text !== '') ?? '';
    throw new PlainError(`One of those dates is not a real date.${hint}`);
  }
  if (firstDay && lastDay && lastDay < firstDay) {
    throw new PlainError('The last day of school cannot be before the first day.');
  }
  if (new Set(gradingPeriods).size < gradingPeriods.length) {
    throw new PlainError('Two grading periods start on the same day. Take one out.');
  }
  db.run('DELETE FROM school_date');
  const add = (kind: string, date: string | null) => {
    if (date) db.run("INSERT INTO school_date(id, kind, label, date) VALUES(?, ?, '', ?)", [randomUUID(), kind, date]);
  };
  add('first-day', firstDay);
  add('last-day', lastDay);
  for (const date of gradingPeriods) add('grading-period', date);
}
