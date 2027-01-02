// Assignments: their classes, and the copy of a rubric each one uses. The functions that write must run inside
// a transaction.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AssignmentSummary } from '../../../shared/contract/grading';
import { ASSIGNMENT_TITLE_LENGTH } from '../../../shared/grading/rubric';
import { isRealDate, yearHint } from '../../../shared/dates';
import type { ScoreStatus } from '../../../shared/people/types';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import { copyRubric } from '../people/seed';
import { dropEdit } from './edits';

const GONE = 'That assignment is no longer there.';
const MIXED = 'Practice classes and real classes cannot share an assignment.';

export const createSchema = z.strictObject({
  title: z.string().trim().max(ASSIGNMENT_TITLE_LENGTH),
  day: z.string().max(20),
  rubricId: z.string(),
  classIds: z.array(z.string()),
});

export const updateSchema = createSchema.omit({ rubricId: true }).extend({ id: z.string() });

interface Details {
  title: string;
  day: string;
  classIds: string[];
}

/** Throws unless the title, date and classes will do. Says whether the classes are practice ones. */
function check(db: Db, { title, day, classIds }: Details): { title: string; classIds: string[]; practice: number } {
  if (!title.trim()) throw new PlainError('Give the assignment a title.');
  if (!isRealDate(day)) throw new PlainError(`Choose a date.${yearHint(day)}`);
  const ids = [...new Set(classIds)];
  if (ids.length === 0) throw new PlainError('Choose a class.');
  const kinds = new Set(
    ids.map((id) => {
      const row = db.get<{ practice: number }>('SELECT practice FROM class WHERE id = ?', [id]);
      if (!row) throw new PlainError('That class is no longer there.');
      return row.practice;
    }),
  );
  if (kinds.size > 1) throw new PlainError(MIXED);
  return { title: title.trim(), classIds: ids, practice: [...kinds][0]! };
}

const addClass = (db: Db, assignmentId: string, classId: string) =>
  db.run('INSERT INTO assignment_class(assignment_id, class_id) VALUES(?, ?)', [assignmentId, classId]);

export function createAssignment(db: Db, input: z.infer<typeof createSchema>, now: Date): { id: string } {
  const { title, classIds, practice } = check(db, input);
  if (!db.get('SELECT 1 FROM rubric WHERE id = ? AND assignment_id IS NULL', [input.rubricId])) {
    throw new PlainError('Choose a rubric.');
  }
  const id = randomUUID();
  db.run('INSERT INTO assignment(id, title, day, practice, created_at) VALUES(?, ?, ?, ?, ?)', [
    id, title, input.day, practice, now.toISOString(),
  ]);
  for (const classId of classIds) addClass(db, id, classId);
  copyRubric(db, input.rubricId, id, now);
  return { id };
}

const classIdsOf = (db: Db, assignmentId: string) =>
  db.all<{ id: string }>('SELECT class_id AS id FROM assignment_class WHERE assignment_id = ?', [assignmentId]).map((c) => c.id);

/**
 * True if a student of this class has a level, a mark, late or a comment on the assignment, and is in none of
 * the classes that stay.
 */
function holdsWork(db: Db, assignmentId: string, classId: string, staying: string[]): boolean {
  return !!db.get(
    `SELECT 1 FROM enrolment e WHERE e.class_id = ?2
       AND NOT EXISTS (SELECT 1 FROM enrolment o WHERE o.student_id = e.student_id AND o.left_on IS NULL
         AND o.class_id IN (SELECT value FROM json_each(?3)))
       AND (EXISTS (SELECT 1 FROM score s WHERE s.assignment_id = ?1 AND s.student_id = e.student_id
              AND (s.status <> 'open' OR s.late))
         OR EXISTS (SELECT 1 FROM criterion_score s JOIN criterion c ON c.id = s.criterion_id
              JOIN rubric r ON r.id = c.rubric_id WHERE r.assignment_id = ?1 AND s.student_id = e.student_id)
         OR EXISTS (SELECT 1 FROM comment_use u WHERE u.assignment_id = ?1 AND u.student_id = e.student_id))
     LIMIT 1`,
    [assignmentId, classId, JSON.stringify(staying)],
  );
}

/** Classes of the same kind, practice or not, can be added. One with work stored in it cannot be taken off. */
export function updateAssignment(db: Db, input: z.infer<typeof updateSchema>): void {
  const row = db.get<{ practice: number }>('SELECT practice FROM assignment WHERE id = ?', [input.id]);
  if (!row) throw new PlainError(GONE);
  const { title, classIds, practice } = check(db, input);
  if (practice !== row.practice) throw new PlainError(MIXED);

  const before = classIdsOf(db, input.id);
  for (const classId of before.filter((id) => !classIds.includes(id))) {
    if (holdsWork(db, input.id, classId, classIds)) {
      const { name } = db.get<{ name: string }>('SELECT name FROM class WHERE id = ?', [classId])!;
      throw new PlainError(`${name} has work on this assignment, so it cannot be taken off.`);
    }
    db.run('DELETE FROM assignment_class WHERE assignment_id = ? AND class_id = ?', [input.id, classId]);
  }
  for (const classId of classIds) {
    if (!before.includes(classId)) addClass(db, input.id, classId);
  }
  db.run('UPDATE assignment SET title = ?, day = ? WHERE id = ?', [title, input.day, input.id]);
}

/** Its scores and comments go with it, and the copy of the rubric with what she had typed for it. */
export function deleteAssignment(db: Db, id: string): void {
  const copy = db.get<{ id: string }>('SELECT id FROM rubric WHERE assignment_id = ?', [id]);
  if (copy) dropEdit(db, copy.id);
  db.run('DELETE FROM assignment WHERE id = ?', [id]);
}

/** The newest first, each with its classes in her order and how many students now in each have which status. */
export function listAssignments(db: Db): AssignmentSummary[] {
  const counts = db.all<{ assignmentId: string; classId: string; status: ScoreStatus; n: number }>(
    `SELECT ac.assignment_id AS assignmentId, ac.class_id AS classId, coalesce(s.status, 'open') AS status, count(*) AS n
     FROM assignment_class ac
     JOIN enrolment e ON e.class_id = ac.class_id AND e.left_on IS NULL
     LEFT JOIN score s ON s.assignment_id = ac.assignment_id AND s.student_id = e.student_id
     GROUP BY 1, 2, 3`,
  );
  const classes = db.all<{ assignmentId: string; id: string; name: string; finalAt: string | null }>(
    `SELECT ac.assignment_id AS assignmentId, c.id, c.name, ac.final_at AS finalAt
     FROM assignment_class ac JOIN class c ON c.id = ac.class_id ORDER BY c.position, c.rowid`,
  );
  return db
    .all<{ id: string; title: string; day: string; practice: number }>(
      'SELECT id, title, day, practice FROM assignment ORDER BY day DESC, created_at DESC, rowid DESC',
    )
    .map(({ id, title, day, practice }) => ({
      id,
      title,
      day,
      practice: practice !== 0,
      classes: classes
        .filter((c) => c.assignmentId === id)
        .map((c) => {
          const of: Record<ScoreStatus, number> = { open: 0, scored: 0, missing: 0, excused: 0 };
          for (const row of counts) {
            if (row.assignmentId === id && row.classId === c.id) of[row.status] = row.n;
          }
          return { id: c.id, name: c.name, final: c.finalAt !== null, counts: of };
        }),
    }));
}
