// Puts the made-up practice classes into the data and takes them out again.
// Loading and removing must run inside a transaction.
import { randomBytes, randomUUID } from 'node:crypto';
import { sortNameOf } from '../../../shared/people/names';
import type { Tone } from '../../../shared/people/types';
import { starterComments, starterRubrics } from '../../content';
import { practiceTime, readSample, type PracticeClass } from '../../content/practice';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import { dropRubricDrafts } from '../grading/edits';
import { insertRubric, newStudentCode, STARTER_TAGS, type InsertedCriterion } from './seed';

type PracticeStudent = PracticeClass['students'][number];
type PracticeAssignment = PracticeClass['assignments'][number];
type Entry = PracticeAssignment['entries'][number];

/** One sample of one student: the student's key and the place in their list. */
export interface PlannedSample {
  student: string;
  index: number;
  id: string;
  file: string;
  /** The picture as it is kept, a JPEG. */
  bytes: Buffer;
  /** What its file is encrypted with. Every sample has its own, which is kept in its row. */
  key: Buffer;
}

interface Assignment {
  id: string;
  day: string;
  at: string;
  criteria: InsertedCriterion[];
}

/** What to write for each sample before its row. `toJpeg` is passed in, because it needs Electron. */
export function planSamples(content: PracticeClass[], toJpeg: (png: Buffer) => Buffer): PlannedSample[] {
  return content.flatMap((c) =>
    c.students.flatMap((s) =>
      s.samples.map(({ file }, index) => ({
        student: s.key,
        index,
        id: randomUUID(),
        file,
        bytes: toJpeg(readSample(file)),
        key: randomBytes(32),
      })),
    ),
  );
}

/** Whoever is added to a practice class, and whatever is given to one, is marked as practice too. */
export function isPracticeClass(db: Db, classId: string): boolean {
  return !!db.get('SELECT 1 FROM class WHERE id = ? AND practice', [classId]);
}

export function hasPractice(db: Db): boolean {
  return !!db.get(
    `SELECT 1 FROM class WHERE practice UNION ALL SELECT 1 FROM student WHERE practice
     UNION ALL SELECT 1 FROM assignment WHERE practice`,
  );
}

export function loadPractice(
  db: Db,
  content: PracticeClass[],
  samples: PlannedSample[],
  today: string,
  now: Date,
): void {
  if (hasPractice(db)) throw new PlainError('The practice class is already loaded.');
  const time = now.toISOString();
  const planned = new Map(samples.map((s) => [`${s.student}:${s.index}`, s]));
  const tags = db.all<{ id: string; name: string; tone: Tone }>('SELECT id, name, tone FROM tag ORDER BY position, rowid');
  // The first of each kind and topic, which is the starter if she has saved others like it since.
  const bankIds = new Map(
    db
      .all<{ id: string; kind: string; topic: string }>('SELECT id, kind, topic FROM comment ORDER BY rowid DESC')
      .map((c) => [`${c.kind}:${c.topic}`, c.id]),
  );
  const bankTexts = new Map(starterComments.map((c) => [`${c.kind}:${c.topic}`, c.text]));
  // By key, because one assignment can be given to several classes.
  const assignments = new Map<string, Assignment>();
  // Where a sample that belongs to no assignment is dated.
  const lastWeek = practiceTime({ weeksAgo: 1, weekday: 1 }, today);

  const { next } = db.get<{ next: number }>('SELECT coalesce(max(position) + 1, 0) AS next FROM class')!;

  // No two classes have one name, and hers may have it already.
  const taken = new Set(db.all<{ name: string }>('SELECT name FROM class').map((c) => c.name.trim().toLowerCase()));
  const freeName = (title: string): string => (taken.has(title.toLowerCase()) ? freeName(`${title} (practice)`) : title);

  content.forEach((c, position) => {
    const classId = randomUUID();
    db.run('INSERT INTO class(id, name, position, seat_rows, seat_cols, practice, created_at) VALUES(?, ?, ?, ?, ?, 1, ?)', [
      classId, freeName(c.title), next + position, c.grid.rows, c.grid.columns, time,
    ]);

    const studentIds = new Map<string, string>();
    for (const s of c.students) studentIds.set(s.key, addStudent(s, classId));

    for (const pair of c.keepApart) {
      const [a, b] = pair.map((key) => studentIds.get(key)!).sort();
      db.run('INSERT INTO keep_apart(class_id, student_a, student_b) VALUES(?, ?, ?)', [classId, a!, b!]);
    }

    for (const a of c.assignments) {
      const assignment = assignments.get(a.key) ?? addAssignment(a);
      db.run('INSERT INTO assignment_class(assignment_id, class_id, final_at) VALUES(?, ?, ?)', [
        assignment.id, classId, a.state === 'final' ? assignment.at : null,
      ]);
      for (const entry of a.entries) {
        const student = c.students.find((s) => s.key === entry.student)!;
        addEntry(assignment, studentIds.get(entry.student)!, student.preferredName, entry);
      }
    }

    for (const s of c.students) {
      s.samples.forEach((sample, index) => {
        const file = planned.get(`${s.key}:${index}`);
        if (!file) throw new Error('A practice sample was not planned');
        const assignment = sample.assignment ? assignments.get(sample.assignment) : undefined;
        const { day, at } = assignment ?? lastWeek;
        db.run(
          `INSERT INTO sample(id, student_id, assignment_id, title, type, bytes, day, at, key)
           VALUES(?, ?, ?, ?, 'image/jpeg', ?, ?, ?, ?)`,
          [file.id, studentIds.get(s.key)!, assignment?.id ?? null, sample.title, file.bytes.length, day, at, file.key],
        );
      });
    }
  });

  function addStudent(s: PracticeStudent, classId: string): string {
    const id = randomUUID();
    const words = s.name.split(' ');
    db.run(
      `INSERT INTO student(id, code, name, sort_name, preferred_name, pronunciation, practice, created_at)
       VALUES(?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        id, newStudentCode(db), s.name, s.sortName ?? sortNameOf(s.name), s.preferredName === words[0] ? '' : s.preferredName,
        s.pronunciation ?? '', time,
      ],
    );
    db.run('INSERT INTO enrolment(class_id, student_id) VALUES(?, ?)', [classId, id]);
    if (s.seat) {
      db.run('INSERT INTO seat(class_id, student_id, row, col) VALUES(?, ?, ?, ?)', [classId, id, s.seat.row, s.seat.column]);
    }
    for (const note of s.notes) {
      const tagId = tagFor(note.tag);
      if (tagId === undefined) continue;
      const { day, at } = practiceTime(note.when, today);
      db.run('INSERT INTO note(id, student_id, tag_id, text, source, day, at) VALUES(?, ?, ?, ?, ?, ?, ?)', [
        randomUUID(), id, tagId, note.text, note.source, day, at,
      ]);
    }
    for (const contact of s.contacts) {
      const { day, at } = practiceTime(contact.when, today);
      db.run('INSERT INTO contact(id, student_id, method, topic, outcome, day, at) VALUES(?, ?, ?, ?, ?, ?, ?)', [
        randomUUID(), id, contact.method, contact.topic, contact.outcome, day, at,
      ]);
    }
    return id;
  }

  /**
   * The starter tag of that name, or else, if she has renamed or deleted it, one of the same tone. A
   * tag of another tone would change what the note says. Undefined: leave the note out, which is for a
   * Concern note only, because that one must never be taken for anything else.
   */
  function tagFor(name: string): string | null | undefined {
    const { tone } = STARTER_TAGS.find((t) => t.name === name)!;
    const named = tags.find((t) => t.name.toLowerCase() === name.toLowerCase() && t.tone === tone);
    const found = named ?? tags.find((t) => t.tone === tone);
    if (found) return found.id;
    return tone === 'corrective' ? undefined : null;
  }

  function addAssignment(a: PracticeAssignment): Assignment {
    const id = randomUUID();
    const { day, at } = practiceTime(a.when, today);
    db.run('INSERT INTO assignment(id, title, day, practice, created_at) VALUES(?, ?, ?, 1, ?)', [id, a.title, day, at]);
    // From the content and not from her template, which she may have changed, so that the points always fit.
    const rubric = starterRubrics.find((r) => r.key === a.rubric)!;
    const { criteria } = insertRubric(db, { ...rubric, draft: true, assignmentId: id }, now);
    const assignment = { id, day, at, criteria };
    assignments.set(a.key, assignment);
    return assignment;
  }

  function addEntry({ id, at, criteria }: Assignment, studentId: string, preferredName: string, entry: Entry): void {
    // Nothing done yet has no row, which means the same as open.
    if (entry.status === 'not-scored' && entry.points.every((points) => points === null)) return;
    db.run('INSERT INTO score(assignment_id, student_id, status, late, updated_at) VALUES(?, ?, ?, ?, ?)', [
      id, studentId, entry.status === 'not-scored' ? 'open' : entry.status, entry.late ? 1 : 0, at,
    ]);
    entry.points.forEach((points, i) => {
      if (points === null) return;
      const criterion = criteria[i]!;
      db.run('INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES(?, ?, ?)', [
        studentId, criterion.id, criterion.levels.get(points)!,
      ]);
    });
    for (const use of entry.comments) {
      const bankKey = use.kind === null ? null : `${use.kind}:${use.topic}`;
      // split and join, because replace would read a "$" in a name as an instruction.
      const text = use.text ?? bankTexts.get(bankKey!)!.split('{name}').join(preferredName);
      db.run(
        `INSERT INTO comment_use(id, student_id, assignment_id, criterion_id, comment_id, kind, topic, text, at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(), studentId, id, criteria.find((c) => c.name === use.criterion)?.id ?? null,
          bankKey === null ? null : (bankIds.get(bankKey) ?? null), use.kind, use.topic, text, at,
        ],
      );
    }
  }
}

/** Takes out what is marked as practice, and everything that hangs on it. Returns the sample files to delete. */
export function removePractice(db: Db): { sampleIds: string[] } {
  const sampleIds = db
    .all<{ id: string }>('SELECT sample.id FROM sample JOIN student ON student.id = sample.student_id WHERE student.practice')
    .map(({ id }) => id);
  db.run('DELETE FROM assignment WHERE practice');
  db.run('DELETE FROM class WHERE practice');
  db.run('DELETE FROM student WHERE practice');
  dropRubricDrafts(db);
  return { sampleIds };
}
