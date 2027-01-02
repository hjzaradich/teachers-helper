import type { Database } from 'sql.js';
import { IntegrityError } from '../crypto/errors';
import { startSqlite, type Sqlite } from './sqlite';

export type SqlValue = string | number | null | Uint8Array;

const isPromise = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null | undefined)?.then === 'function';

/** An SQLite database held in memory, in a program of its own that ends with it. */
export class Db {
  private inTransaction = false;

  private constructor(private open: { database: Database; sqlite: Sqlite } | undefined) {
    this.configure();
  }

  static async create(): Promise<Db> {
    const sqlite = await startSqlite();
    return new Db({ database: new sqlite.SQL.Database(), sqlite });
  }

  /** Throws IntegrityError if the bytes are not a database. */
  static async open(bytes: Uint8Array): Promise<Db> {
    // SQLite would take no bytes at all for a new, empty database.
    if (bytes.length === 0) throw new IntegrityError('file is not a database');
    const sqlite = await startSqlite();
    const database = new sqlite.SQL.Database(sqlite.fileOf(bytes));
    try {
      // Nothing is read until the first query, so ask one now.
      database.exec('SELECT count(*) FROM sqlite_master');
      return new Db({ database, sqlite });
    } catch (error) {
      end(database, sqlite);
      throw new IntegrityError('file is not a database', { cause: error });
    }
  }

  /** Bound parameters allow one statement only. */
  run(sql: string, params?: SqlValue[]): void {
    this.database.run(sql, params);
  }

  all<T extends object>(sql: string, params?: SqlValue[]): T[] {
    const statement = this.database.prepare(sql);
    try {
      statement.bind(params);
      const rows: T[] = [];
      while (statement.step()) rows.push(statement.getAsObject() as T);
      for (const row of rows) {
        for (const value of Object.values(row)) if (value instanceof Uint8Array) this.opened.sqlite.giveAway(value);
      }
      return rows;
    } finally {
      statement.free();
    }
  }

  get<T extends object>(sql: string, params?: SqlValue[]): T | undefined {
    return this.all<T>(sql, params)[0];
  }

  /**
   * Rolls back and rethrows if `fn` throws. `fn` must be synchronous; transactions do not nest.
   * A promise is refused: the commit would come before the work behind it was done.
   */
  transaction<T>(fn: () => T): T {
    if (this.inTransaction) throw new Error('Transactions cannot be nested');
    this.database.run('BEGIN');
    this.inTransaction = true;
    try {
      const result = fn();
      if (isPromise(result)) {
        result.then(undefined, () => {}); // the error below is the one to report
        throw new Error('A transaction cannot wait for a promise');
      }
      this.database.run('COMMIT');
      return result;
    } catch (error) {
      try {
        this.database.run('ROLLBACK');
      } catch {
        // SQLite had already rolled back; the first error is the one that matters.
      }
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  userVersion(): number {
    return this.get<{ user_version: number }>('PRAGMA user_version')!.user_version;
  }

  export(): Uint8Array {
    // It would hold changes that may still be rolled back.
    if (this.inTransaction) throw new Error('Cannot export inside a transaction');
    const bytes = this.database.export();
    this.opened.sqlite.giveAway(bytes);
    this.configure();
    return bytes;
  }

  /**
   * Overwrites the memory that the database was in, and lets go of it. What `all`, `get` and `export`
   * gave away belongs to whoever asked for it.
   */
  close(): void {
    if (!this.open) return;
    const { database, sqlite } = this.open;
    this.open = undefined;
    end(database, sqlite);
  }

  /** To be called each time the database has been opened, because it need not remember any of it. */
  private configure(): void {
    this.run('PRAGMA foreign_keys = ON');
    // Without this, deleted text stays in the file until something else takes its place.
    this.run('PRAGMA secure_delete = ON');
    // Otherwise every change copies what was there before into a file of its own.
    this.run('PRAGMA journal_mode = MEMORY');
    this.run('PRAGMA temp_store = MEMORY');
  }

  private get opened() {
    if (!this.open) throw new Error('The database is closed');
    return this.open;
  }

  private get database(): Database {
    return this.opened.database;
  }
}

function end(database: Database, sqlite: Sqlite): void {
  try {
    database.close();
  } finally {
    sqlite.wipe();
  }
}
