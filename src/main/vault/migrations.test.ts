import { describe, expect, it } from 'vitest';
import { Db } from './db';
import { latestVersion, migrate, NewerVersionError, type Migration } from './migrations';

describe('migrate', () => {
  it('migrates a new database to the latest version, once', async () => {
    const db = await Db.create();
    expect(migrate(db)).toEqual({ from: 0, to: 2 });
    expect(migrate(db)).toEqual({ from: 2, to: 2 });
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
});
