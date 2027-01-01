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
  return { from, to: latest };
}
