import type { Db } from '../vault/db';

// What she has typed in an editor and not saved yet. Kept in the encrypted data, so that a lock, a
// quit or a crash does not cost her the work. A feature picks its own keys, such as `lab:<id>`.

export interface Draft {
  content: string;
  updatedAt: string;
}

export function readDraft(db: Db, key: string): Draft | null {
  return db.get<Draft>('SELECT content, updated_at AS updatedAt FROM draft WHERE key = ?', [key]) ?? null;
}

export function keepDraft(db: Db, key: string, content: string, now: Date): void {
  db.run(
    `INSERT INTO draft(key, content, updated_at) VALUES(?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`,
    [key, content, now.toISOString()],
  );
}

export function dropDraft(db: Db, key: string): void {
  db.run('DELETE FROM draft WHERE key = ?', [key]);
}
