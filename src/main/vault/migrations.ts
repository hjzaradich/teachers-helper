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
  // Version 4 is kept for classes and grading.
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
        CREATE TABLE claude_draft(id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES handoff_job(id), type TEXT NOT NULL, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL,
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
