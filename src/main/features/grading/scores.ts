// The score sheet of one class, and every write to a score. The functions that write must run inside a transaction.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CommentUse, ScoreEntry, ScoreSheet } from '../../../shared/contract/grading';
import { COMMENT_LIMITS } from '../../../shared/grading/comment-text';
import { isComplete, total } from '../../../shared/grading/percent';
import { statusAfterLevel, unmarked } from '../../../shared/grading/score-rules';
import type { CommentKind, ScoreStatus } from '../../../shared/people/types';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import { getRubric } from './rubrics';

const GONE = 'That assignment is no longer there.';
const NOT_THERE = 'That student is no longer in a class of this assignment.';
const CHANGED = 'The rubric has changed. Open the assignment again.';
const COMMENT_GONE = 'That comment is no longer there.';

export const saveCommentSchema = z.strictObject({
  id: z.string().nullable(),
  assignmentId: z.string(),
  studentId: z.string(),
  criterionId: z.string().nullable(),
  commentId: z.string().nullable(),
  text: z.string().trim().max(COMMENT_LIMITS.text),
});

type CommentInput = z.infer<typeof saveCommentSchema>;

function copyOfAssignment(db: Db, assignmentId: string): string {
  const row = db.get<{ id: string }>('SELECT id FROM rubric WHERE assignment_id = ?', [assignmentId]);
  if (!row) throw new PlainError(GONE);
  return row.id;
}

/**
 * The one check before anything about a student's score changes: the assignment is there, the student is
 * now in a class of it, and none of those classes is final. Returns the id of the assignment's rubric.
 */
export function requireWritable(db: Db, assignmentId: string, studentId: string): string {
  const rubricId = copyOfAssignment(db, assignmentId);
  const classes = db.all<{ name: string; finalAt: string | null }>(
    `SELECT c.name, a.final_at AS finalAt FROM assignment_class a
     JOIN enrolment e ON e.class_id = a.class_id JOIN class c ON c.id = a.class_id
     WHERE a.assignment_id = ? AND e.student_id = ? AND e.left_on IS NULL ORDER BY c.position, c.rowid`,
    [assignmentId, studentId],
  );
  if (classes.length === 0) throw new PlainError(NOT_THERE);
  const final = classes.find((c) => c.finalAt !== null);
  if (final) throw new PlainError(`${final.name} is marked as final. Reopen it to make changes.`);
  return rubricId;
}

/** Final needs at least one student, and nobody who is in the class now still open. Taking it off needs nothing. */
export function setFinal(db: Db, assignmentId: string, classId: string, final: boolean, now: Date): void {
  const ids = [assignmentId, classId];
  if (!db.get('SELECT 1 FROM assignment_class WHERE assignment_id = ? AND class_id = ?', ids)) {
    throw new PlainError(GONE);
  }
  if (final) {
    const { students, open } = db.get<{ students: number; open: number }>(
      `SELECT count(*) AS students, count(*) FILTER (WHERE coalesce(s.status, 'open') = 'open') AS open
       FROM enrolment e LEFT JOIN score s ON s.assignment_id = ? AND s.student_id = e.student_id
       WHERE e.class_id = ? AND e.left_on IS NULL`,
      ids,
    )!;
    if (students === 0) throw new PlainError('No students are in this class.');
    if (open > 0) {
      throw new PlainError(open === 1 ? '1 student is still to score.' : `${open} students are still to score.`);
    }
  }
  db.run('UPDATE assignment_class SET final_at = ? WHERE assignment_id = ? AND class_id = ?', [
    final ? now.toISOString() : null,
    ...ids,
  ]);
}

function requireCriterion(db: Db, rubricId: string, criterionId: string): void {
  if (!db.get('SELECT 1 FROM criterion WHERE id = ? AND rubric_id = ?', [criterionId, rubricId])) {
    throw new PlainError(CHANGED);
  }
}

const chosenLevels = (db: Db, rubricId: string, studentId: string): Record<string, string> =>
  Object.fromEntries(
    db
      .all<{ criterionId: string; levelId: string }>(
        `SELECT s.criterion_id AS criterionId, s.level_id AS levelId FROM criterion_score s
         JOIN criterion c ON c.id = s.criterion_id WHERE c.rubric_id = ? AND s.student_id = ?`,
        [rubricId, studentId],
      )
      .map((row) => [row.criterionId, row.levelId]),
  );

const storedScore = (db: Db, assignmentId: string, studentId: string) =>
  db.get<{ status: ScoreStatus; late: number }>('SELECT status, late FROM score WHERE assignment_id = ? AND student_id = ?', [
    assignmentId,
    studentId,
  ]) ?? { status: 'open' as const, late: 0 };

function putScore(db: Db, assignmentId: string, studentId: string, status: ScoreStatus, late: number, now: Date): void {
  db.run(
    `INSERT INTO score(assignment_id, student_id, status, late, updated_at) VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(assignment_id, student_id) DO UPDATE SET status = excluded.status, late = excluded.late, updated_at = excluded.updated_at`,
    [assignmentId, studentId, status, late, now.toISOString()],
  );
}

const complete = (db: Db, rubricId: string, studentId: string) =>
  isComplete(getRubric(db, rubricId).rubric.criteria, chosenLevels(db, rubricId, studentId));

/** A level of null clears the criterion. */
export function setLevel(
  db: Db,
  assignmentId: string,
  studentId: string,
  criterionId: string,
  levelId: string | null,
  now: Date,
): void {
  const rubricId = requireWritable(db, assignmentId, studentId);
  requireCriterion(db, rubricId, criterionId);
  if (levelId === null) {
    db.run('DELETE FROM criterion_score WHERE student_id = ? AND criterion_id = ?', [studentId, criterionId]);
  } else {
    if (!db.get('SELECT 1 FROM level WHERE id = ? AND criterion_id = ?', [levelId, criterionId])) {
      throw new PlainError(CHANGED);
    }
    db.run(
      `INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES(?, ?, ?)
       ON CONFLICT(student_id, criterion_id) DO UPDATE SET level_id = excluded.level_id`,
      [studentId, criterionId, levelId],
    );
  }
  const { status, late } = storedScore(db, assignmentId, studentId);
  const next = statusAfterLevel(status, levelId !== null, complete(db, rubricId, studentId));
  putScore(db, assignmentId, studentId, next, late, now);
}

/** 'open' takes a mark away, and the levels underneath say if the student is then scored. */
export function setStatus(
  db: Db,
  assignmentId: string,
  studentId: string,
  status: 'open' | 'missing' | 'excused',
  now: Date,
): void {
  const rubricId = requireWritable(db, assignmentId, studentId);
  const { late } = storedScore(db, assignmentId, studentId);
  const next = status === 'open' ? unmarked(complete(db, rubricId, studentId)) : status;
  putScore(db, assignmentId, studentId, next, late, now);
}

export function setLate(db: Db, assignmentId: string, studentId: string, late: boolean, now: Date): void {
  requireWritable(db, assignmentId, studentId);
  putScore(db, assignmentId, studentId, storedScore(db, assignmentId, studentId).status, late ? 1 : 0, now);
}

/** The comment with this id, if it is this student's on this assignment. */
function requireUse(db: Db, { id, assignmentId, studentId }: { id: string; assignmentId: string; studentId: string }): void {
  const own = db.get('SELECT 1 FROM comment_use WHERE id = ? AND assignment_id = ? AND student_id = ?', [
    id,
    assignmentId,
    studentId,
  ]);
  if (!own) throw new PlainError(COMMENT_GONE);
}

/**
 * Adds a comment if there is no id, and otherwise changes its words. One that is emptied is deleted. A new
 * one from the bank keeps the entry's kind and topic.
 */
export function saveComment(db: Db, input: CommentInput, now: Date): { id: string } {
  const { id, assignmentId, studentId, criterionId } = input;
  const rubricId = requireWritable(db, assignmentId, studentId);
  const text = input.text.trim();
  if (id !== null) {
    requireUse(db, { id, assignmentId, studentId });
    if (text) db.run('UPDATE comment_use SET text = ? WHERE id = ?', [text, id]);
    else db.run('DELETE FROM comment_use WHERE id = ?', [id]);
    return { id };
  }
  if (!text) throw new PlainError('Write the comment.');
  if (criterionId !== null) requireCriterion(db, rubricId, criterionId);
  const entry =
    input.commentId === null
      ? undefined
      : db.get<{ id: string; kind: CommentKind; topic: string }>('SELECT id, kind, topic FROM comment WHERE id = ?', [
          input.commentId,
        ]);
  const added = randomUUID();
  db.run(
    `INSERT INTO comment_use(id, student_id, assignment_id, criterion_id, comment_id, kind, topic, text, at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      added, studentId, assignmentId, criterionId, entry?.id ?? null, entry?.kind ?? null, entry?.topic ?? null, text,
      now.toISOString(),
    ],
  );
  return { id: added };
}

/** One that is already gone is left at that. */
export function deleteComment(db: Db, id: string): void {
  const use = db.get<{ assignmentId: string; studentId: string }>(
    'SELECT assignment_id AS assignmentId, student_id AS studentId FROM comment_use WHERE id = ?',
    [id],
  );
  if (!use) return;
  requireWritable(db, use.assignmentId, use.studentId);
  db.run('DELETE FROM comment_use WHERE id = ?', [id]);
}

const commentsOf = (db: Db, assignmentId: string, studentId: string): CommentUse[] =>
  db.all<CommentUse>(
    `SELECT id, criterion_id AS criterionId, comment_id AS commentId, kind, topic, text FROM comment_use
     WHERE assignment_id = ? AND student_id = ? ORDER BY at, rowid`,
    [assignmentId, studentId],
  );

/** The students now in the class, in class order, with what each has on the assignment. */
export function scoreSheet(db: Db, assignmentId: string, classId: string): ScoreSheet {
  const of = db.get<{ title: string; practice: number; className: string; finalAt: string | null }>(
    `SELECT a.title, a.practice, c.name AS className, ac.final_at AS finalAt FROM assignment_class ac
     JOIN assignment a ON a.id = ac.assignment_id JOIN class c ON c.id = ac.class_id
     WHERE ac.assignment_id = ? AND ac.class_id = ?`,
    [assignmentId, classId],
  );
  if (!of) throw new PlainError(GONE);
  const { rubric } = getRubric(db, copyOfAssignment(db, assignmentId));
  const students = db.all<{ id: string; code: string; name: string; preferredName: string; practice: number; sortName: string }>(
    `SELECT s.id, s.code, s.name, s.preferred_name AS preferredName, s.practice, s.sort_name AS sortName
     FROM enrolment e JOIN student s ON s.id = e.student_id WHERE e.class_id = ? AND e.left_on IS NULL`,
    [classId],
  );
  students.sort((a, b) => a.sortName.localeCompare(b.sortName, 'en'));
  const entries = students.map(({ id, code, name, preferredName, practice }): ScoreEntry => {
    const { status, late } = storedScore(db, assignmentId, id);
    const levels = chosenLevels(db, rubric.id, id);
    return {
      student: { id, code, name, preferredName, practice: practice !== 0 },
      status,
      late: late !== 0,
      levels,
      comments: commentsOf(db, assignmentId, id),
      percent: status === 'scored' ? (total(rubric.criteria, levels)?.percent ?? null) : null,
    };
  });
  return {
    assignmentId,
    classId,
    title: of.title,
    className: of.className,
    practice: of.practice !== 0,
    final: of.finalAt !== null,
    rubric,
    entries,
  };
}

/** For slips and the scores file, which need Final. Read and check in one go, and with the day. */
export function finalSheet(db: Db, assignmentId: string, classId: string): ScoreSheet & { day: string } {
  const sheet = scoreSheet(db, assignmentId, classId);
  if (!sheet.final) {
    throw new PlainError(`${sheet.className} is not marked as final. Mark it as final first.`);
  }
  const { day } = db.get<{ day: string }>('SELECT day FROM assignment WHERE id = ?', [assignmentId])!;
  return { ...sheet, day };
}
