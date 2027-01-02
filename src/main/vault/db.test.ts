import { describe, expect, it, vi } from 'vitest';
import { Db } from './db';
import { migrate } from './migrations';
import { startSqlite, type Sqlite } from './sqlite';

// The real program throughout; the tests can look at the memory of the last one that was started.
vi.mock('./sqlite', async (original) => {
  const actual = await original<typeof import('./sqlite')>();
  return { ...actual, startSqlite: vi.fn(actual.startSqlite) };
});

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

describe('The memory of a Db', () => {
  const MARKER = 'zq-marker-zq';
  // Made by SQLite itself, so that no test has to look for what JavaScript wrote.
  const addMarkers = (db: Db, n = 1) => db.transaction(() => {
    for (let i = 0; i < n; i++) db.run("INSERT INTO task(id,title,created_at) VALUES(?,'zq-' || lower('MARKER') || '-zq' || hex(zeroblob(200)),'')", [`m${i}`]);
  });
  const lastSqlite = () => vi.mocked(startSqlite).mock.results.at(-1)!.value as Promise<Sqlite>;
  const holdsMarker = (buffers: ArrayBufferLike[]) => buffers.map((buffer) => Buffer.from(buffer).includes(MARKER));

  it('holds nothing of a row after it is closed: not in the program, the file or what the file outgrew', async () => {
    const db = await Db.create(); migrate(db);
    const { memory } = await lastSqlite();
    addMarkers(db, 3000);
    const own = db.export();                                  // is the caller's, and stays
    const before = memory();
    expect(before.length).toBeGreaterThan(2); expect(holdsMarker(before).filter(Boolean).length).toBeGreaterThan(1);
    db.close();
    expect(holdsMarker(before)).toEqual(before.map(() => false));
    expect(before.every((buffer) => new Uint8Array(buffer).every((byte) => byte === 0))).toBe(true);
    expect(memory()).toEqual([]);
    expect(Buffer.from(own).includes(MARKER)).toBe(true);
  });

  it('is cleared too for one that was opened from bytes, and a deleted or changed row is gone as well', async () => {
    const first = await Db.create(); migrate(first); addMarkers(first);
    const db = await Db.open(first.export());
    const { memory } = await lastSqlite();
    db.all('SELECT title FROM task'); expect(holdsMarker(memory())).toContain(true);
    // secure_delete may have cleared it by now, in the file and in the program.
    db.run("UPDATE task SET title = 'changed'"); db.run('DELETE FROM task');
    const before = memory();
    db.close(); expect(holdsMarker(before)).not.toContain(true);
  });

  it('includes the file of one that was opened, as it is after a change', async () => {
    const first = await Db.create(); migrate(first); addTask(first, '1');
    const db = await Db.open(first.export());
    const { memory } = await lastSqlite();
    db.run("UPDATE task SET title = 'zq-' || lower('MARKER') || '-zq'"); // in place, so the file does not grow
    const [, ...files] = memory(); expect(holdsMarker(files)).toContain(true);
    db.close(); expect(holdsMarker(files)).not.toContain(true);
  });

  it('is cleared when the bytes are not a database', async () => {
    await expect(Db.open(Buffer.from(`${MARKER} `.repeat(500)))).rejects.toThrow('not a database');
    expect((await lastSqlite()).memory()).toEqual([]);
  });

  it('is its own, so that two open at once do not disturb each other', async () => {
    const one = await Db.create(); const two = await Db.create();
    for (const db of [one, two]) migrate(db);
    one.transaction(() => { addTask(one, '1'); addTask(two, '1'); addTask(two, '2'); });
    expect([taskCount(one), taskCount(two)]).toEqual([1, 2]);
    one.close();
    addTask(two, '3'); expect(taskCount(two)).toBe(3);
    const copy = await Db.open(two.export()); two.close(); expect(taskCount(copy)).toBe(3);
  });

  it('keeps what it gave away: a blob outlives it', async () => {
    const db = await Db.create();
    const { blob } = db.get<{ blob: Uint8Array }>("SELECT x'010203' AS blob")!;
    db.close(); expect([...blob]).toEqual([1, 2, 3]);
  });

  it('a closed one refuses everything, and can be closed again', async () => {
    const db = await Db.create(); db.close(); db.close();
    for (const use of [() => db.all('SELECT 1'), () => db.run('SELECT 1'), () => db.export(), () => db.transaction(() => 1)]) expect(use).toThrow('closed');
  });
});
