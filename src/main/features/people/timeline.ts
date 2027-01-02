// Everything about one student, in one list.
import type { TimelineEntry } from '../../../shared/contract/people';
import type { Sample } from '../../../shared/contract/samples';
import { total, type Criterion } from '../../../shared/grading/percent';
import type { ScoreStatus } from '../../../shared/people/types';
import type { Db } from '../../vault/db';
import { isScoreFinal } from './final';
import { listContacts, listNotes } from './notes';

type Score = Extract<TimelineEntry, { kind: 'score' }>;
/** With the moment, to order what happened on one day. */
type Dated = { day: string; at: string; entry: TimelineEntry };

/** Newest day first. */
export function timeline(db: Db, studentId: string): TimelineEntry[] {
  const dated: Dated[] = [
    ...listNotes(db, studentId).map((note) => ({ day: note.day, at: note.at, entry: { kind: 'note' as const, note } })),
    ...listContacts(db, studentId).map((contact) => ({
      day: contact.day,
      at: contact.at,
      entry: { kind: 'contact' as const, contact },
    })),
    ...samples(db, studentId),
    ...scores(db, studentId),
  ];
  return dated.sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at)).map(({ entry }) => entry);
}

function samples(db: Db, studentId: string): Dated[] {
  return db
    .all<Omit<Sample, 'hasThumb'> & { at: string }>(
      `SELECT id, student_id AS studentId, assignment_id AS assignmentId, title, type, day, at
       FROM sample WHERE student_id = ?`,
      [studentId],
    )
    // The list does not show pictures. Whether there is a small one is known only from the files.
    .map(({ at, ...sample }) => ({ day: sample.day, at, entry: { kind: 'sample', sample: { ...sample, hasThumb: false } } }));
}

// One row for each class through which an assignment is or was the student's: the classes they are in
// first, and of those the ones where it is final.
const SCORED_CLASSES = `
  SELECT assignment.id AS assignmentId, assignment.title, assignment.day, assignment.created_at AS at,
    assignment_class.class_id AS classId, coalesce(score.status, 'open') AS status, coalesce(score.late, 0) AS late
  FROM enrolment
  JOIN assignment_class ON assignment_class.class_id = enrolment.class_id
  JOIN assignment ON assignment.id = assignment_class.assignment_id
  JOIN class ON class.id = enrolment.class_id
  LEFT JOIN score ON score.assignment_id = assignment.id AND score.student_id = enrolment.student_id
  WHERE enrolment.student_id = ?
  ORDER BY enrolment.left_on IS NOT NULL, assignment_class.final_at IS NULL, class.position, class.rowid`;

// Work of theirs that no class of theirs has, because the class it was given to was deleted.
const WORK_WITHOUT_CLASS = `
  SELECT assignment.id AS assignmentId, assignment.title, assignment.day, assignment.created_at AS at,
    NULL AS classId, coalesce(score.status, 'open') AS status, coalesce(score.late, 0) AS late
  FROM assignment
  LEFT JOIN score ON score.assignment_id = assignment.id AND score.student_id = ?1
  WHERE assignment.id IN (
    SELECT assignment_id FROM score WHERE student_id = ?1
    UNION SELECT assignment_id FROM comment_use WHERE student_id = ?1
    UNION SELECT rubric.assignment_id FROM criterion_score
      JOIN criterion ON criterion.id = criterion_score.criterion_id
      JOIN rubric ON rubric.id = criterion.rubric_id
      WHERE criterion_score.student_id = ?1)`;

interface ScoredClass {
  assignmentId: string;
  title: string;
  day: string;
  at: string;
  classId: string | null;
  status: ScoreStatus;
  late: number;
}

function scores(db: Db, studentId: string): Dated[] {
  const seen = new Set<string>();
  const rows = [SCORED_CLASSES, WORK_WITHOUT_CLASS].flatMap((sql) => db.all<ScoredClass>(sql, [studentId]));
  return rows.flatMap((row) => {
    if (seen.has(row.assignmentId)) return [];
    seen.add(row.assignmentId);
    const { criteria, chosen } = rubricOf(db, row.assignmentId, studentId);
    const comments = commentsOf(db, row.assignmentId, studentId);
    const late = row.late !== 0;
    if (row.status === 'open' && !late && comments.length === 0 && Object.keys(chosen).length === 0) return [];
    const entry: Score = {
      kind: 'score',
      assignmentId: row.assignmentId,
      classId: row.classId,
      title: row.title,
      day: row.day,
      status: row.status,
      late,
      percent: row.status === 'scored' ? (total(criteria, chosen)?.percent ?? null) : null,
      final: isScoreFinal(db, row.assignmentId, studentId),
      comments,
    };
    return [{ day: row.day, at: row.at, entry }];
  });
}

/** The rubric of an assignment, and the level this student has for each criterion that has one. */
function rubricOf(db: Db, assignmentId: string, studentId: string) {
  const criteria: Criterion[] = db
    .all<Omit<Criterion, 'levels'>>(
      `SELECT criterion.id, criterion.name, weight FROM criterion JOIN rubric ON rubric.id = criterion.rubric_id
       WHERE rubric.assignment_id = ? ORDER BY criterion.position, criterion.rowid`,
      [assignmentId],
    )
    .map((criterion) => ({
      ...criterion,
      levels: db.all<Criterion['levels'][number]>(
        'SELECT id, points, description FROM level WHERE criterion_id = ? ORDER BY points DESC',
        [criterion.id],
      ),
    }));
  const chosen: Record<string, string> = {};
  for (const { id } of criteria) {
    const found = db.get<{ levelId: string }>(
      'SELECT level_id AS levelId FROM criterion_score WHERE student_id = ? AND criterion_id = ?',
      [studentId, id],
    );
    if (found) chosen[id] = found.levelId;
  }
  return { criteria, chosen };
}

/** In the order of the criteria, then those about the whole work. */
function commentsOf(db: Db, assignmentId: string, studentId: string): Score['comments'] {
  return db.all<Score['comments'][number]>(
    `SELECT criterion.name AS criterion, comment_use.text FROM comment_use
     LEFT JOIN criterion ON criterion.id = comment_use.criterion_id
     WHERE comment_use.student_id = ? AND comment_use.assignment_id = ?
     ORDER BY criterion.position IS NULL, criterion.position, comment_use.rowid`,
    [studentId, assignmentId],
  );
}
