import { readFileSync } from 'node:fs';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { IntegrityError } from '../crypto/errors';

export type SqlValue = string | number | null | Uint8Array;

let sqlJs: Promise<SqlJsStatic> | undefined;

function loadSqlJs(): Promise<SqlJsStatic> {
  // Handing over the bytes keeps sql.js from looking for its .wasm file itself,
  // so it also loads from inside the packaged app.
  sqlJs ??= initSqlJs({
    wasmBinary: new Uint8Array(readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))).buffer,
  });
  return sqlJs;
}

const isPromise = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null | undefined)?.then === 'function';

/** An SQLite database held in memory. */
export class Db {
  private inTransaction = false;

  private constructor(private readonly database: Database) {
    this.configure();
  }

  static async create(): Promise<Db> {
    const SQL = await loadSqlJs();
    return new Db(new SQL.Database());
  }

  /** Throws IntegrityError if the bytes are not a database. */
  static async open(bytes: Uint8Array): Promise<Db> {
    const SQL = await loadSqlJs();
    // SQLite would take no bytes at all for a new, empty database.
    if (bytes.length === 0) throw new IntegrityError('file is not a database');
    // sql.js writes into the array it is given, so give it a copy.
    const database = new SQL.Database(new Uint8Array(bytes));
    try {
      // Nothing is read until the first query, so ask one now.
      database.exec('SELECT count(*) FROM sqlite_master');
      return new Db(database);
    } catch (error) {
      database.close();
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
    // sql.js closes and reopens the database to export it, which would end the transaction.
    if (this.inTransaction) throw new Error('Cannot export inside a transaction');
    const bytes = this.database.export();
    this.configure();
    return bytes;
  }

  close(): void {
    this.database.close();
  }

  /** To be called each time the database has been opened, because it remembers neither. */
  private configure(): void {
    this.database.run('PRAGMA foreign_keys = ON');
    // Without this, deleted text stays in the file until something else takes its place.
    this.database.run('PRAGMA secure_delete = ON');
  }
}
