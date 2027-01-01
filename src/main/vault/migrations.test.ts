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
});
