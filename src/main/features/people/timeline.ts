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
    .all<Sample & { at: string }>(
      `SELECT id, student_id AS studentId, assignment_id AS assignmentId, title, type, day, at
       FROM sample WHERE student_id = ?`,
      [studentId],
    )
    .map(({ at, ...sample }) => ({ day: sample.day, at, entry: { kind: 'sample', sample } }));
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
  const rows = [SCORED_CLASSES, WORK_WITHOUT_CLASS]
    .flatMap((sql) => db.all<ScoredClass>(sql, [studentId]))
    .filter(({ assignmentId }) => !seen.has(assignmentId) && seen.add(assignmentId));
  const rubrics = rubricsOf(db, [...seen], studentId);
  const allComments = commentsOf(db, studentId);
  return rows.flatMap((row) => {
    const { criteria, chosen } = rubrics.get(row.assignmentId) ?? { criteria: [], chosen: {} };
    const comments = allComments.get(row.assignmentId) ?? [];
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

interface Rubric {
  criteria: Criterion[];
  /** The level this student has for each criterion that has one. */
  chosen: Record<string, string>;
}

// One row for each level, or one without a level for a criterion that has none.
const LEVELS = `
  SELECT rubric.assignment_id AS assignmentId, criterion.id AS criterionId, criterion.name, criterion.weight,
    level.id AS levelId, level.points, level.description, criterion_score.level_id AS chosenId
  FROM rubric
  JOIN criterion ON criterion.rubric_id = rubric.id
  LEFT JOIN level ON level.criterion_id = criterion.id
  LEFT JOIN criterion_score ON criterion_score.criterion_id = criterion.id AND criterion_score.student_id = ?
  WHERE rubric.assignment_id IN (SELECT value FROM json_each(?))
  ORDER BY criterion.position, criterion.rowid, level.points DESC`;

interface LevelRow {
  assignmentId: string;
  criterionId: string;
  name: string;
  weight: number;
  levelId: string | null;
  points: number;
  description: string;
  chosenId: string | null;
}

/** The rubrics of these assignments, read all at once. */
function rubricsOf(db: Db, assignmentIds: string[], studentId: string): Map<string, Rubric> {
  const rubrics = new Map<string, Rubric>();
  const criteria = new Map<string, Criterion>();
  for (const row of db.all<LevelRow>(LEVELS, [studentId, JSON.stringify(assignmentIds)])) {
    const rubric = rubrics.get(row.assignmentId) ?? { criteria: [], chosen: {} };
    rubrics.set(row.assignmentId, rubric);
    let criterion = criteria.get(row.criterionId);
    if (!criterion) {
      criterion = { id: row.criterionId, name: row.name, weight: row.weight, levels: [] };
      criteria.set(row.criterionId, criterion);
      rubric.criteria.push(criterion);
      if (row.chosenId !== null) rubric.chosen[row.criterionId] = row.chosenId;
    }
    if (row.levelId !== null) criterion.levels.push({ id: row.levelId, points: row.points, description: row.description });
  }
  return rubrics;
}

/** By assignment. In the order of the criteria, then those about the whole work. */
function commentsOf(db: Db, studentId: string): Map<string, Score['comments']> {
  const rows = db.all<Score['comments'][number] & { assignmentId: string }>(
    `SELECT comment_use.assignment_id AS assignmentId, criterion.name AS criterion, comment_use.text FROM comment_use
     LEFT JOIN criterion ON criterion.id = comment_use.criterion_id
     WHERE comment_use.student_id = ?
     ORDER BY criterion.position IS NULL, criterion.position, comment_use.rowid`,
    [studentId],
  );
  const comments = new Map<string, Score['comments']>();
  for (const { assignmentId, ...comment } of rows) {
    comments.set(assignmentId, [...(comments.get(assignmentId) ?? []), comment]);
  }
  return comments;
}
