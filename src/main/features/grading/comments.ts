// The comment bank. A comment that was given keeps its own words, so nothing here changes it.
// The functions that write must run inside a transaction.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { BankComment } from '../../../shared/contract/grading';
import { ALSO_NAMES, COMMENT_KINDS, COMMENT_LIMITS, namesAnyone, otherNameIn, takeNameOut, type Named } from '../../../shared/grading/comment-text';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';

const GONE = 'That comment is no longer there.';

const kind = z.enum(COMMENT_KINDS);
const topic = z.string().trim().max(COMMENT_LIMITS.topic);

export const commentInputSchema = z.strictObject({
  id: z.string().nullable(),
  kind,
  topic,
  text: z.string().trim().max(COMMENT_LIMITS.text),
  unit: z.string().trim().max(COMMENT_LIMITS.unit),
});

export const fromUseSchema = z.strictObject({ useId: z.string(), kind, topic });

type Input = z.infer<typeof commentInputSchema>;

/** By topic. */
export function listComments(db: Db): BankComment[] {
  return db
    .all<Omit<BankComment, 'draft'> & { draft: number }>(
      'SELECT id, kind, topic, text, unit, draft FROM comment ORDER BY rowid',
    )
    .map((row) => ({ ...row, draft: row.draft !== 0 }))
    .sort((a, b) => a.topic.localeCompare(b.topic, 'en'));
}

function requireComment(db: Db, id: string): { topic: string } {
  const comment = db.get<{ topic: string }>('SELECT topic FROM comment WHERE id = ?', [id]);
  if (!comment) throw new PlainError(GONE);
  return comment;
}

/**
 * Topics are shown while names are hidden, and she can send them to Claude. So a new one names no student of any class.
 * One that was there before the student came is not found: that is why none is ever ticked for her.
 */
function refuseNames(db: Db, topic: string): void {
  const students = db.all<Named>('SELECT name, preferred_name AS preferredName FROM student');
  if (namesAnyone(topic, students)) throw new PlainError('The topic holds a student’s name. Write a topic without it.');
}

/** Adds an entry if there is no id. Saving makes a starter her own. A topic that she leaves as it was is not looked at. */
export function saveComment(db: Db, input: Input, now: Date): { id: string } {
  const [topic, text, unit] = [input.topic.trim(), input.text.trim(), input.unit.trim()];
  if (!topic) throw new PlainError('Give the comment a topic.');
  if (!text) throw new PlainError('Write the comment.');
  const before = input.id === null ? null : requireComment(db, input.id);
  if (topic !== before?.topic) refuseNames(db, topic);
  if (input.id === null) {
    const id = randomUUID();
    db.run('INSERT INTO comment(id, kind, topic, text, unit, draft, created_at) VALUES(?, ?, ?, ?, ?, 0, ?)', [
      id, input.kind, topic, text, unit, now.toISOString(),
    ]);
    return { id };
  }
  db.run('UPDATE comment SET kind = ?, topic = ?, text = ?, unit = ?, draft = 0 WHERE id = ?', [
    input.kind, topic, text, unit, input.id,
  ]);
  return { id: input.id };
}

export function deleteComment(db: Db, id: string): void {
  db.run('DELETE FROM comment WHERE id = ?', [id]);
}

/** She has looked at a starter and it suits her as it is. */
export function acceptComment(db: Db, id: string): void {
  requireComment(db, id);
  db.run('UPDATE comment SET draft = 0 WHERE id = ?', [id]);
}

interface Given extends Named {
  studentId: string;
  assignmentId: string;
  text: string;
}

/**
 * Adds a comment she gave to the bank, with {name} for the student. Refused if it names a classmate, or if the topic names anyone. The
 * comment then counts as one from the new entry, in What came up too. Its words stay as they are.
 */
export function commentFromUse(db: Db, input: z.infer<typeof fromUseSchema>, now: Date): { id: string } {
  const given = db.get<Given>(
    `SELECT u.student_id AS studentId, u.assignment_id AS assignmentId, u.text, s.name, s.preferred_name AS preferredName
     FROM comment_use u JOIN student s ON s.id = u.student_id WHERE u.id = ?`,
    [input.useId],
  );
  if (!given) throw new PlainError(GONE);
  // Also those who have left: the bank outlives them.
  const others = db.all<{ name: string; preferredName: string }>(
    `SELECT DISTINCT s.id, s.name, s.preferred_name AS preferredName FROM student s
     JOIN enrolment e ON e.student_id = s.id JOIN assignment_class a ON a.class_id = e.class_id
     WHERE a.assignment_id = ? AND s.id <> ?`,
    [given.assignmentId, given.studentId],
  );
  const other = otherNameIn(given.text, given, others);
  if (other !== null) throw new PlainError(`${ALSO_NAMES}${other}. Take the name out first.`);
  const text = takeNameOut(given.text, given);
  if (text.length > COMMENT_LIMITS.text) throw new PlainError('This comment is too long for the bank. Shorten it first.');
  const saved = saveComment(db, { id: null, kind: input.kind, topic: input.topic, text, unit: '' }, now);
  db.run('UPDATE comment_use SET comment_id = ?, kind = ?, topic = ? WHERE id = ?', [
    saved.id, input.kind, input.topic.trim(), input.useId,
  ]);
  return saved;
}
