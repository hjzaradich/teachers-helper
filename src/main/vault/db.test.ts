import { describe, expect, it } from 'vitest';
import { Db } from './db';
import { migrate } from './migrations';

const taskCount = (db: Db) => db.get<{ n: number }>('SELECT count(*) AS n FROM task')!.n;
const addTask = (db: Db, id: string) =>
  db.run('INSERT INTO task(id,title,created_at) VALUES(?,?,?)', [id, 't', '2027-01-04']);

describe('Db', () => {
  it('rolls a transaction back on error', async () => {
    const db = await Db.create(); migrate(db);
    expect(() => db.transaction(() => { db.run("INSERT INTO task(id,title,created_at) VALUES('1','t','2027-01-04')"); throw new Error('stop'); })).toThrow('stop');
    expect(db.get<{ n: number }>('SELECT count(*) AS n FROM task')!.n).toBe(0);
  });

  it('survives export and reopen with foreign keys still on', async () => {
    const db = await Db.create(); migrate(db);
    db.run("INSERT INTO task(id,title,created_at) VALUES('1','Order yeast','2027-01-04')");
    const copy = await Db.open(db.export());
    expect(copy.get<{ title: string }>('SELECT title FROM task')!.title).toBe('Order yeast');
    for (const d of [db, copy]) expect(d.get<{ foreign_keys: number }>('PRAGMA foreign_keys')!.foreign_keys).toBe(1);
  });

  it('commits a transaction and returns what the function returns', async () => {
    const db = await Db.create(); migrate(db);
    expect(db.transaction(() => { addTask(db, '1'); return 'done'; })).toBe('done');
    expect(taskCount(db)).toBe(1);
  });

  it('refuses a transaction inside a transaction and rolls back the outer one', async () => {
    const db = await Db.create(); migrate(db);
    expect(() => db.transaction(() => { addTask(db, '1'); db.transaction(() => {}); })).toThrow('cannot be nested');
    expect(taskCount(db)).toBe(0);
    db.transaction(() => addTask(db, '2'));
    expect(taskCount(db)).toBe(1);
  });

  it.each([
    ['resolves', async () => {}],
    ['rejects', async () => { throw new Error('later'); }],
  ])('refuses a function whose promise %s, and rolls back', async (_name, work) => {
    const db = await Db.create(); migrate(db);
    expect(() => db.transaction(() => { addTask(db, '1'); return work(); })).toThrow('promise');
    expect(taskCount(db)).toBe(0);
    db.transaction(() => addTask(db, '2')); expect(taskCount(db)).toBe(1);
  });

  it('refuses to export inside a transaction', async () => {
    const db = await Db.create(); migrate(db);
    expect(() => db.transaction(() => db.export())).toThrow('Cannot export inside a transaction');
    expect(db.export().length).toBeGreaterThan(0);
  });

  it('keeps the original error when SQLite has already ended the transaction', async () => {
    const db = await Db.create(); migrate(db);
    addTask(db, '1');
    expect(() => db.transaction(() => db.run("INSERT OR ROLLBACK INTO task(id,title,created_at) VALUES('1','t','2027-01-04')"))).toThrow('UNIQUE');
    db.transaction(() => addTask(db, '2'));
    expect(taskCount(db)).toBe(2);
  });

  it('refuses bytes that are not a database', async () => {
    await expect(Db.open(new TextEncoder().encode('not a database '.repeat(100)))).rejects.toThrow('not a database');
    await expect(Db.open(new Uint8Array())).rejects.toThrow('not a database');
  });

  it('keeps nothing of a text that was deleted, also after an export', async () => {
    const db = await Db.create(); migrate(db);
    const addAndDelete = (marker: string) => {
      db.run("INSERT INTO task(id,title,notes,created_at) VALUES('1',?,?,'2027-01-04')", [marker, `${marker} `.repeat(2000)]);
      expect(Buffer.from(db.export()).includes(marker)).toBe(true);
      db.run('DELETE FROM task');
      expect(Buffer.from(db.export()).includes(marker)).toBe(false);
    };
    addAndDelete('first-marker');
    addAndDelete('second-marker');
  });

  it('does not write into the bytes it was opened from', async () => {
    const db = await Db.create(); migrate(db);
    addTask(db, '1');
    const bytes = db.export();
    const before = bytes.slice();
    const copy = await Db.open(bytes);
    copy.run("UPDATE task SET title = 'changed'");
    expect(bytes).toEqual(before);
  });
});
