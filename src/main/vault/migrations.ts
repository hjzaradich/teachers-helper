import type { Db } from './db';

/** The data was last saved by a later version of the app than this one. */
export class NewerVersionError extends Error {
  override name = 'NewerVersionError';
}

export interface Migration {
  version: number;
  name: string;
  up(db: Db): void;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'init',
    up(db) {
      db.run(`CREATE TABLE task(
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        due_date TEXT,
        done INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`);
    },
  },
  {
    version: 2,
    name: 'day-one tools',
    up(db) {
      // starter_seed remembers which starters have been added, so that one she deletes does not come back.
      db.run(`
        CREATE TABLE course(id TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT NOT NULL UNIQUE, position INTEGER NOT NULL);
        CREATE TABLE unit(id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES course(id) ON DELETE CASCADE, name TEXT NOT NULL,
          folder TEXT NOT NULL, position INTEGER NOT NULL, missing INTEGER NOT NULL DEFAULT 0, UNIQUE(course_id, folder));
        CREATE TABLE material(id TEXT PRIMARY KEY, unit_id TEXT NOT NULL REFERENCES unit(id) ON DELETE CASCADE, path TEXT NOT NULL,
          kind TEXT NOT NULL, bytes INTEGER NOT NULL, modified_ms INTEGER NOT NULL, UNIQUE(unit_id, path));
        CREATE TABLE lab(id TEXT PRIMARY KEY, starter_key TEXT UNIQUE, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, title TEXT NOT NULL,
          content TEXT NOT NULL, source TEXT NOT NULL, verified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE lab_safety(lab_id TEXT NOT NULL REFERENCES lab(id) ON DELETE CASCADE, step TEXT NOT NULL, confirmed_at TEXT NOT NULL, PRIMARY KEY(lab_id, step));
        CREATE TABLE lab_run(id TEXT PRIMARY KEY, lab_id TEXT NOT NULL REFERENCES lab(id) ON DELETE CASCADE, date TEXT NOT NULL, sections INTEGER NOT NULL,
          groups_per_section INTEGER NOT NULL, spare_percent REAL NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE owned_equipment(name TEXT PRIMARY KEY COLLATE NOCASE);
        CREATE TABLE checklist_template(id TEXT PRIMARY KEY, starter_key TEXT UNIQUE, title TEXT NOT NULL, repeat TEXT NOT NULL,
          draft INTEGER NOT NULL, active_since TEXT, created_at TEXT NOT NULL);
        CREATE TABLE checklist_template_item(id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES checklist_template(id) ON DELETE CASCADE, text TEXT NOT NULL, position INTEGER NOT NULL);
        CREATE TABLE checklist(id TEXT PRIMARY KEY, template_id TEXT REFERENCES checklist_template(id) ON DELETE SET NULL, title TEXT NOT NULL, started_on TEXT NOT NULL, closed_at TEXT);
        CREATE TABLE checklist_item(id TEXT PRIMARY KEY, checklist_id TEXT NOT NULL REFERENCES checklist(id) ON DELETE CASCADE, text TEXT NOT NULL, position INTEGER NOT NULL, done_at TEXT);
        CREATE TABLE school_date(id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, date TEXT NOT NULL);
        CREATE TABLE school_answer(key TEXT PRIMARY KEY, answer TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE starter_seed(key TEXT PRIMARY KEY);
        ALTER TABLE task ADD COLUMN notes TEXT NOT NULL DEFAULT '';
        ALTER TABLE task ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE task ADD COLUMN source TEXT NOT NULL DEFAULT 'own';
        ALTER TABLE task ADD COLUMN unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL;
        ALTER TABLE task ADD COLUMN lab_id TEXT REFERENCES lab(id) ON DELETE SET NULL;
        ALTER TABLE task ADD COLUMN lab_run_id TEXT REFERENCES lab_run(id) ON DELETE CASCADE;
        ALTER TABLE task ADD COLUMN prep_days_before INTEGER;
        ALTER TABLE task ADD COLUMN done_at TEXT;
      `);
    },
  },
  {
    version: 3,
    name: 'unfinished edits',
    up(db) {
      db.run('CREATE TABLE draft(key TEXT PRIMARY KEY, content TEXT NOT NULL, updated_at TEXT NOT NULL)');
    },
  },
  {
    version: 4,
    name: 'students',
    up(db) {
      // A student who leaves a class gets enrolment.left_on and keeps everything; coming back clears it.
      // comment_use keeps its own kind, topic and text, so that changing the bank never changes what a student was told.
      // rubric.assignment_id is null for a template and set for the copy that an assignment uses.
      // A score names its level together with the criterion, so that a level of another criterion is refused.
      // comment.unit is a plain word, not a link to a unit folder.
      // A task about a student goes with them, because its title can hold their name.
      // sample.key opens the sample's files, which are outside this database, and nobody else's.
      // app_value holds 'school-ok', 'unnoticed-days' and 'group-roles'.
      db.run(`
        CREATE TABLE class(id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL, seat_rows INTEGER NOT NULL DEFAULT 6, seat_cols INTEGER NOT NULL DEFAULT 6,
          practice INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        CREATE TABLE student(id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, sort_name TEXT NOT NULL, preferred_name TEXT NOT NULL DEFAULT '',
          pronunciation TEXT NOT NULL DEFAULT '', practice INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        CREATE TABLE enrolment(class_id TEXT NOT NULL REFERENCES class(id) ON DELETE CASCADE, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE,
          left_on TEXT, PRIMARY KEY(class_id, student_id));
        CREATE TABLE seat(class_id TEXT NOT NULL, student_id TEXT NOT NULL, row INTEGER NOT NULL, col INTEGER NOT NULL, PRIMARY KEY(class_id, student_id), UNIQUE(class_id, row, col),
          FOREIGN KEY(class_id, student_id) REFERENCES enrolment(class_id, student_id) ON DELETE CASCADE);
        CREATE TABLE tag(id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, tone TEXT NOT NULL, position INTEGER NOT NULL);
        CREATE TABLE note(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE, tag_id TEXT REFERENCES tag(id) ON DELETE SET NULL,
          text TEXT NOT NULL, source TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL);
        CREATE INDEX note_student ON note(student_id, day);
        CREATE TABLE note_draft(student_id TEXT PRIMARY KEY REFERENCES student(id) ON DELETE CASCADE, tag_id TEXT REFERENCES tag(id) ON DELETE SET NULL, text TEXT NOT NULL);
        CREATE TABLE contact(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE, method TEXT, topic TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT '',
          day TEXT NOT NULL, at TEXT NOT NULL);
        CREATE TABLE assignment(id TEXT PRIMARY KEY, title TEXT NOT NULL, day TEXT NOT NULL, practice INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        CREATE TABLE assignment_class(assignment_id TEXT NOT NULL REFERENCES assignment(id) ON DELETE CASCADE, class_id TEXT NOT NULL REFERENCES class(id) ON DELETE CASCADE,
          final_at TEXT, PRIMARY KEY(assignment_id, class_id));
        CREATE TABLE rubric(id TEXT PRIMARY KEY, starter_key TEXT UNIQUE, assignment_id TEXT UNIQUE REFERENCES assignment(id) ON DELETE CASCADE, title TEXT NOT NULL,
          draft INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
        CREATE TABLE criterion(id TEXT PRIMARY KEY, rubric_id TEXT NOT NULL REFERENCES rubric(id) ON DELETE CASCADE, name TEXT NOT NULL, weight REAL NOT NULL, position INTEGER NOT NULL);
        CREATE TABLE level(id TEXT PRIMARY KEY, criterion_id TEXT NOT NULL REFERENCES criterion(id) ON DELETE CASCADE, points REAL NOT NULL, description TEXT NOT NULL,
          UNIQUE(criterion_id, id));
        CREATE TABLE score(assignment_id TEXT NOT NULL REFERENCES assignment(id) ON DELETE CASCADE, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE,
          status TEXT NOT NULL, late INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY(assignment_id, student_id));
        CREATE TABLE criterion_score(student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE, criterion_id TEXT NOT NULL,
          level_id TEXT NOT NULL, PRIMARY KEY(student_id, criterion_id), FOREIGN KEY(criterion_id, level_id) REFERENCES level(criterion_id, id) ON DELETE CASCADE);
        CREATE TABLE comment(id TEXT PRIMARY KEY, kind TEXT NOT NULL, topic TEXT NOT NULL, text TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '', draft INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        CREATE TABLE comment_use(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE, assignment_id TEXT NOT NULL REFERENCES assignment(id) ON DELETE CASCADE,
          criterion_id TEXT REFERENCES criterion(id) ON DELETE SET NULL, comment_id TEXT REFERENCES comment(id) ON DELETE SET NULL, kind TEXT, topic TEXT, text TEXT NOT NULL, at TEXT NOT NULL);
        CREATE INDEX comment_use_student ON comment_use(student_id, assignment_id);
        CREATE TABLE sample(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE, assignment_id TEXT REFERENCES assignment(id) ON DELETE SET NULL,
          title TEXT NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL, key BLOB NOT NULL);
        CREATE TABLE conference_sheet(student_id TEXT PRIMARY KEY REFERENCES student(id) ON DELETE CASCADE, content TEXT NOT NULL, approved_at TEXT, updated_at TEXT NOT NULL);
        CREATE TABLE keep_apart(class_id TEXT NOT NULL REFERENCES class(id) ON DELETE CASCADE, student_a TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE,
          student_b TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE, PRIMARY KEY(class_id, student_a, student_b), CHECK(student_a < student_b));
        CREATE TABLE picked(class_id TEXT NOT NULL REFERENCES class(id) ON DELETE CASCADE, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE, position INTEGER NOT NULL, PRIMARY KEY(class_id, student_id));
        CREATE TABLE group_member(class_id TEXT NOT NULL REFERENCES class(id) ON DELETE CASCADE, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE,
          group_no INTEGER NOT NULL, role TEXT, PRIMARY KEY(class_id, student_id));
        CREATE TABLE app_value(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        ALTER TABLE task ADD COLUMN student_id TEXT REFERENCES student(id) ON DELETE CASCADE;
      `);
    },
  },
  {
    version: 5,
    name: 'claude-handoff',
    up(db) {
      // A draft from Claude is a claude_draft, because draft holds unfinished edits.
      db.run(`
        CREATE TABLE handoff_batch(id TEXT PRIMARY KEY, dir TEXT NOT NULL, sent_at TEXT NOT NULL, written_at TEXT, read_sha TEXT, cleared_at TEXT);
        CREATE TABLE handoff_job(id TEXT PRIMARY KEY, batch_id TEXT REFERENCES handoff_batch(id) ON DELETE SET NULL, type TEXT NOT NULL, title TEXT NOT NULL,
          unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, ask TEXT NOT NULL, job TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]',
          state TEXT NOT NULL CHECK(state IN ('outbox','sent','answered','failed','closed')), reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, closed_at TEXT);
        CREATE TABLE claude_draft(id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES handoff_job(id) ON DELETE CASCADE, type TEXT NOT NULL, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL,
          title TEXT NOT NULL, received TEXT NOT NULL, content TEXT NOT NULL, note TEXT NOT NULL, left_out TEXT NOT NULL DEFAULT '[]',
          state TEXT NOT NULL CHECK(state IN ('waiting','approved','discarded','replaced')), received_at TEXT NOT NULL, decided_at TEXT, became_id TEXT);
        CREATE TABLE lesson_outline(id TEXT PRIMARY KEY, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, title TEXT NOT NULL, class_minutes INTEGER, content TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE question_set(id TEXT PRIMARY KEY, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, title TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      `);
    },
  },
];

export function latestVersion(migrations: Migration[] = MIGRATIONS): number {
  return Math.max(0, ...migrations.map((m) => m.version));
}

export function migrate(db: Db, migrations: Migration[] = MIGRATIONS): { from: number; to: number } {
  // Out of order, a later version number would make an earlier migration look already done.
  if (migrations.some((m, i) => m.version <= (migrations[i - 1]?.version ?? 0))) {
    throw new Error('Migration versions must be positive and in increasing order');
  }
  const from = db.userVersion();
  const latest = latestVersion(migrations);
  if (from > latest) {
    throw new NewerVersionError(`The data is in format ${from}, and this version reads up to ${latest}`);
  }
  for (const migration of migrations) {
    if (migration.version <= from) continue;
    db.transaction(() => {
      migration.up(db);
      db.run(`PRAGMA user_version = ${migration.version}`);
    });
  }
  // Before version 3, deleted text stayed in the file. This cannot run inside the transaction of a migration.
  if (from > 0 && from < latest) db.run('VACUUM');
  return { from, to: latest };
}
