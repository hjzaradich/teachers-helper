import { describe, expect, it } from 'vitest';
import { Db } from './db';
import { latestVersion, migrate, MIGRATIONS, NewerVersionError, type Migration } from './migrations';

describe('migrate', () => {
  it('migrates a new database to the latest version, once', async () => {
    const db = await Db.create();
    expect(migrate(db)).toEqual({ from: 0, to: 5 });
    expect(migrate(db)).toEqual({ from: 5, to: 5 });
    expect(db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name)).toContain('task');
  });

  it('refuses a database from a newer app', async () => {
    const db = await Db.create(); db.run('PRAGMA user_version = 99');
    expect(() => migrate(db)).toThrow(NewerVersionError);
  });

  it('leaves nothing behind when a migration fails', async () => {
    const db = await Db.create();
    const broken: Migration[] = [{ version: 1, name: 'bad', up: (d) => { d.run('CREATE TABLE a(x)'); d.run('NOT SQL'); } }];
    expect(() => migrate(db, broken)).toThrow();
    expect(db.userVersion()).toBe(0);
    expect(db.all("SELECT name FROM sqlite_master WHERE name='a'")).toEqual([]);
  });

  it('clears out what was deleted before the upgrade', async () => {
    const db = await Db.create();
    migrate(db, MIGRATIONS.slice(0, 2));
    db.run('PRAGMA secure_delete = OFF'); // as it was then
    const add = (id: string, title: string) => db.run("INSERT INTO task(id,title,created_at) VALUES(?,?,'2027-01-04')", [id, title]);
    add('1', 'old-marker');
    add('2', 'Order yeast');
    db.run("DELETE FROM task WHERE id = '1'");
    const old = db.export();
    expect(Buffer.from(old).includes('old-marker')).toBe(true);

    const upgraded = await Db.open(old);
    migrate(upgraded);
    expect(Buffer.from(upgraded.export()).includes('old-marker')).toBe(false);
    expect(upgraded.all('SELECT title FROM task')).toEqual([{ title: 'Order yeast' }]);
    expect(upgraded.userVersion()).toBe(latestVersion());
  });

  it('rejects a list that is not in version order, before changing anything', async () => {
    const db = await Db.create();
    const step = (version: number): Migration => ({ version, name: `m${version}`, up: (d) => d.run(`CREATE TABLE t${version}(x)`) });
    for (const list of [[step(2), step(1)], [step(1), step(1)]]) {
      expect(() => migrate(db, list)).toThrow('in increasing order');
    }
    expect(db.userVersion()).toBe(0);
    expect(db.all('SELECT name FROM sqlite_master')).toEqual([]);
    expect(latestVersion([step(2), step(1)])).toBe(2);
  });

  it('adds the tables of the Claude hand-off to data in format 3, and keeps the unfinished edits', async () => {
    const db = await Db.create();
    migrate(db, MIGRATIONS.filter(({ version }) => version <= 3));
    db.run("INSERT INTO draft(key, content, updated_at) VALUES('lab:1', 'mine', '')");
    expect(migrate(db)).toEqual({ from: 3, to: 5 });
    expect(db.all('SELECT key, content FROM draft')).toEqual([{ key: 'lab:1', content: 'mine' }]);
    for (const table of ['handoff_batch', 'handoff_job', 'claude_draft', 'lesson_outline', 'question_set']) {
      expect(db.all(`SELECT * FROM ${table}`)).toEqual([]);
    }
  });

  it('takes along what belongs to a row that is deleted, and only unlinks the rest', async () => {
    const db = await Db.create();
    migrate(db);
    db.run(`
      INSERT INTO course(id, name, folder, position) VALUES('c', 'Biology', 'Biology', 0);
      INSERT INTO unit(id, course_id, name, folder, position) VALUES('u', 'c', 'Cells', 'Cells', 0);
      INSERT INTO material(id, unit_id, path, kind, bytes, modified_ms) VALUES('m', 'u', 'notes.pdf', 'reading', 1, 1);
      INSERT INTO lab(id, unit_id, title, content, source, created_at, updated_at) VALUES('l', 'u', 'Enzymes', '{}', 'own', '', '');
      INSERT INTO lab_safety(lab_id, step, confirmed_at) VALUES('l', 'sds', '');
      INSERT INTO lab_run(id, lab_id, date, sections, groups_per_section, spare_percent, created_at) VALUES('r', 'l', '2027-01-11', 1, 6, 10, '');
      INSERT INTO checklist_template(id, title, repeat, draft, created_at) VALUES('t', 'Mondays', '{}', 0, '');
      INSERT INTO checklist_template_item(id, template_id, text, position) VALUES('ti', 't', 'Feed the fish', 0);
      INSERT INTO checklist(id, template_id, title, started_on) VALUES('k', 't', 'Mondays', '2027-01-04');
      INSERT INTO checklist_item(id, checklist_id, text, position) VALUES('ki', 'k', 'Feed the fish', 0);
    `);
    const count = (table: string) => db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)!.n;

    db.run('DELETE FROM course');
    expect(['unit', 'material'].map(count)).toEqual([0, 0]);
    expect(db.all('SELECT id, unit_id FROM lab')).toEqual([{ id: 'l', unit_id: null }]);

    db.run('DELETE FROM lab');
    expect(['lab_safety', 'lab_run'].map(count)).toEqual([0, 0]);

    db.run('DELETE FROM checklist_template');
    expect(count('checklist_template_item')).toBe(0);
    expect(db.all('SELECT id, template_id FROM checklist')).toEqual([{ id: 'k', template_id: null }]);
    expect(count('checklist_item')).toBe(1);
  });

  it('takes everything about a student away with them, and nothing else', async () => {
    const db = await Db.create();
    migrate(db);
    seedOneOfEverything(db, 'student-1');
    seedOneOfEverything(db, 'student-2');
    const columns = columnsThatReferTo(db, 'student');
    const about = (table: string, column: string, id: string) =>
      count(db, `SELECT count(*) n FROM "${table}" WHERE "${column}" = '${id}'`);
    // A table added later has to be seeded here, or the checks below would say nothing about it.
    for (const { table, column } of columns) expect(about(table, column, 'student-1'), `${table}.${column} is not seeded`).toBeGreaterThan(0);
    const others = columns.map(({ table, column }) => about(table, column, 'student-2'));
    const before = countAll(db);

    db.run("DELETE FROM student WHERE id = 'student-1'");

    for (const { table, column } of columns) expect(about(table, column, 'student-1'), table).toBe(0);
    expect(columns.map(({ table, column }) => about(table, column, 'student-2'))).toEqual(others);
    expect(count(db, "SELECT count(*) n FROM note WHERE student_id = 'student-2'")).toBe(1);
    const after = countAll(db);
    for (const kept of ['class', 'assignment', 'assignment_class', 'rubric', 'criterion', 'level', 'tag', 'comment']) {
      expect(after[kept], kept).toBe(before[kept]);
    }
  });

  it('has a cascade or a set-null on every reference, and a set-null only where the row outlives what it names', async () => {
    const db = await Db.create();
    migrate(db);
    const references = allReferences(db);
    for (const ref of references) expect(ref.on_delete, `${ref.table}.${ref.from}`).toMatch(/^(CASCADE|SET NULL)$/);
    const setNull = references.filter((ref) => ref.on_delete === 'SET NULL').map((ref) => `${ref.table}.${ref.from}`);
    expect(setNull.sort()).toEqual([
      'checklist.template_id',
      'claude_draft.unit_id',
      'comment_use.comment_id',
      'comment_use.criterion_id',
      'handoff_job.batch_id',
      'handoff_job.unit_id',
      'lab.unit_id',
      'lesson_outline.unit_id',
      'note.tag_id',
      'note_draft.tag_id',
      'question_set.unit_id',
      'sample.assignment_id',
      'task.lab_id',
      'task.unit_id',
    ]);
  });

  it('refuses a score with the level of another criterion', async () => {
    const db = await Db.create();
    migrate(db);
    seedOneOfEverything(db, 'student-1');
    db.run(`
      INSERT INTO criterion(id, rubric_id, name, weight, position) VALUES('cr2', 'r', 'Results', 1, 1);
      INSERT INTO level(id, criterion_id, points, description) VALUES('lv2', 'cr2', 4, 'Clear');
    `);
    expect(() => db.run("INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES('student-1', 'cr2', 'lv')")).toThrow('FOREIGN KEY');
    expect(() => db.run("UPDATE criterion_score SET level_id = 'lv2' WHERE criterion_id = 'cr'")).toThrow('FOREIGN KEY');
    db.run("INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES('student-1', 'cr2', 'lv2')");
    expect(count(db, 'SELECT count(*) n FROM criterion_score')).toBe(2);
  });

  it('clears the scores of a criterion that is deleted, and no others', async () => {
    const db = await Db.create();
    migrate(db);
    seedOneOfEverything(db, 'student-1');
    db.run(`
      INSERT INTO criterion(id, rubric_id, name, weight, position) VALUES('cr2', 'r', 'Results', 1, 1);
      INSERT INTO level(id, criterion_id, points, description) VALUES('lv2', 'cr2', 4, 'Clear');
      INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES('student-1', 'cr2', 'lv2');
    `);
    db.run("DELETE FROM criterion WHERE id = 'cr'");
    expect(db.all('SELECT criterion_id, level_id FROM criterion_score')).toEqual([{ criterion_id: 'cr2', level_id: 'lv2' }]);
  });
});

const count = (db: Db, sql: string) => db.get<{ n: number }>(sql)!.n;

const tables = (db: Db) =>
  db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);

const countAll = (db: Db): Record<string, number> =>
  Object.fromEntries(tables(db).map((table) => [table, count(db, `SELECT count(*) n FROM "${table}"`)]));

interface Reference {
  /** The table that holds the reference, and its column. */
  table: string;
  from: string;
  /** The table and column referred to. */
  target: string;
  to: string;
  on_delete: string;
}

const allReferences = (db: Db): Reference[] =>
  tables(db).flatMap((table) =>
    db.all<Reference>(
      'SELECT ? AS "table", "from", "table" AS target, "to", on_delete FROM pragma_foreign_key_list(?)',
      [table, table],
    ),
  );

/** Every column that holds the id of a row of `root`, directly or by way of another table, as a seat does. */
function columnsThatReferTo(db: Db, root: string): { table: string; column: string }[] {
  const references = allReferences(db);
  const found = [{ table: root, column: 'id' }];
  // `found` grows while it is walked, so references to references are followed too.
  for (const target of found) {
    for (const ref of references) {
      const points = ref.target === target.table && ref.to === target.column;
      if (points && !found.some((f) => f.table === ref.table && f.column === ref.from)) {
        found.push({ table: ref.table, column: ref.from });
      }
    }
  }
  return found.slice(1);
}

/** A made-up student with a row in every table that can hold something about them. */
function seedOneOfEverything(db: Db, student: string): void {
  const column = student.endsWith('1') ? 1 : 2;
  // What the class shares. The second call leaves it as it is.
  db.run(`
    INSERT OR IGNORE INTO class(id, name, position, created_at) VALUES('c', 'Period 1', 0, '');
    INSERT OR IGNORE INTO tag(id, name, tone, position) VALUES('tag', 'Praise', 'positive', 0);
    INSERT OR IGNORE INTO assignment(id, title, day, created_at) VALUES('a', 'Osmosis report', '2027-01-04', '');
    INSERT OR IGNORE INTO assignment_class(assignment_id, class_id) VALUES('a', 'c');
    INSERT OR IGNORE INTO rubric(id, assignment_id, title, updated_at) VALUES('r', 'a', 'Lab report', '');
    INSERT OR IGNORE INTO criterion(id, rubric_id, name, weight, position) VALUES('cr', 'r', 'Method', 1, 0);
    INSERT OR IGNORE INTO level(id, criterion_id, points, description) VALUES('lv', 'cr', 4, 'Clear');
    INSERT OR IGNORE INTO comment(id, kind, topic, text, created_at) VALUES('cm', 'praise', 'Method', 'Clear steps.', '');
    INSERT OR IGNORE INTO student(id, code, name, sort_name, created_at) VALUES('student-0', 'S0', 'Bo Lane', 'Lane, Bo', '');
    INSERT OR IGNORE INTO student(id, code, name, sort_name, created_at) VALUES('student-9', 'S9', 'Cy Moss', 'Moss, Cy', '');
    INSERT OR IGNORE INTO enrolment(class_id, student_id) VALUES('c', 'student-0');
  `);
  // keep_apart wants its pair in order, so the student takes each side of one.
  db.run(`
    INSERT INTO student(id, code, name, sort_name, created_at) VALUES('${student}', '${student}', 'Ana Ruiz', 'Ruiz, Ana', '');
    INSERT INTO enrolment(class_id, student_id) VALUES('c', '${student}');
    INSERT INTO seat(class_id, student_id, row, col) VALUES('c', '${student}', 0, ${column});
    INSERT INTO note(id, student_id, tag_id, text, source, day, at) VALUES('n-${student}', '${student}', 'tag', 'Helped a partner', 'page', '2027-01-04', '');
    INSERT INTO note_draft(student_id, tag_id, text) VALUES('${student}', 'tag', 'Half a');
    INSERT INTO contact(id, student_id, topic, day, at) VALUES('co-${student}', '${student}', 'Field trip', '2027-01-04', '');
    INSERT INTO score(assignment_id, student_id, status, updated_at) VALUES('a', '${student}', 'scored', '');
    INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES('${student}', 'cr', 'lv');
    INSERT INTO comment_use(id, student_id, assignment_id, criterion_id, comment_id, text, at) VALUES('u-${student}', '${student}', 'a', 'cr', 'cm', 'Clear steps.', '');
    INSERT INTO sample(id, student_id, assignment_id, title, type, bytes, day, at, key) VALUES('s-${student}', '${student}', 'a', 'Poster', 'image/jpeg', 1, '2027-01-04', '', x'00');
    INSERT INTO conference_sheet(student_id, content, updated_at) VALUES('${student}', '{}', '');
    INSERT INTO keep_apart(class_id, student_a, student_b) VALUES('c', 'student-0', '${student}');
    INSERT INTO keep_apart(class_id, student_a, student_b) VALUES('c', '${student}', 'student-9');
    INSERT INTO picked(class_id, student_id, position) VALUES('c', '${student}', ${column});
    INSERT INTO group_member(class_id, student_id, group_no) VALUES('c', '${student}', 1);
    INSERT INTO task(id, title, created_at, student_id) VALUES('t-${student}', 'Call home', '', '${student}');
  `);
}
