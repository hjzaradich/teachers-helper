// Approved outlines and question sets: the same rules for both, each in a table of its own.
// Beside the last whole version there can be an unfinished one, which is in the table `draft`.
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Plan, PlanInfo, PlanSaved } from '../../../shared/contract/plans';
import { PlainError } from '../../plain-error';
import { dropDraft, keepDraft, readDraft } from '../../repos/drafts';
import type { Db } from '../../vault/db';
import type { Vault } from '../../vault/vault';

/** Where one kind is kept. */
export interface PlanTable {
  table: 'lesson_outline' | 'question_set';
  /** What the keys of its unfinished versions begin with. */
  key: 'outline' | 'questions';
  /** What to say when one is not there. */
  gone: string;
}

export interface PlanKind<Content extends { title: string }> extends PlanTable {
  schema: z.ZodType<Content>;
  /** Says in a sentence what content needs that does not fit the schema. Null if it fits. */
  missing(content: unknown): string | null;
}

const INFO = 'id, unit_id AS unitId, title, updated_at AS updatedAt';
const keyOf = ({ key }: PlanTable, id: string) => `${key}:${id}`;

export const listPlans = (db: Db, { table }: PlanTable): PlanInfo[] =>
  db.all<PlanInfo>(`SELECT ${INFO} FROM ${table} ORDER BY title COLLATE NOCASE, created_at, rowid`);

export function getPlan<Content extends { title: string }>(db: Db, kind: PlanKind<Content>, id: string): Plan<Content> {
  const row = findPlan(db, kind, id);
  const unfinished = getUnfinished(db, kind, id);
  // Checked before it was stored.
  const content = JSON.parse(row.content) as Content;
  return { ...row, content, unfinished, missing: unfinished === null ? null : kind.missing(unfinished) };
}

function findPlan(db: Db, { table, gone }: PlanTable, id: string): PlanInfo & { content: string } {
  const row = db.get<PlanInfo & { content: string }>(`SELECT ${INFO}, content FROM ${table} WHERE id = ?`, [id]);
  if (!row) throw new PlainError(gone);
  return row;
}

// An error from JSON.parse quotes the text, so it must not get as far as the log.
function getUnfinished(db: Db, kind: PlanTable, id: string): unknown {
  const kept = readDraft(db, keyOf(kind, id));
  try {
    return kept && JSON.parse(kept.content);
  } catch {
    return null;
  }
}

/** Gives the id of the new one. To be called inside a transaction, with content that has been through the schema. */
export function addPlan(db: Db, { table }: PlanTable, o: { unitId: string | null; content: { title: string } }, now: Date): string {
  const id = randomUUID();
  const time = now.toISOString();
  db.run(`INSERT INTO ${table}(id, unit_id, title, content, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)`, [
    id,
    o.unitId,
    o.content.title,
    JSON.stringify(o.content),
    time,
    time,
  ]);
  return id;
}

/** Saves what she types. A unit that is gone by now counts as none, because nothing she types may be lost over it. */
export function savePlan<Content extends { title: string }>(
  vault: Pick<Vault, 'read' | 'write'>,
  kind: PlanKind<Content>,
  { id, unitId, content }: { id: string; unitId: string | null; content: unknown },
  now: Date,
): PlanSaved {
  const whole = kind.schema.safeParse(content);
  const unit = vault.read((db) => (db.get('SELECT 1 FROM unit WHERE id = ?', [unitId]) ? unitId : null));
  const moved = vault.read((db) => findPlan(db, kind, id).unitId !== unit);
  vault.write(
    (db) => {
      if (moved) db.run(`UPDATE ${kind.table} SET unit_id = ? WHERE id = ?`, [unit, id]);
      if (!whole.success) return keepDraft(db, keyOf(kind, id), JSON.stringify(content) ?? 'null', now);
      db.run(`UPDATE ${kind.table} SET title = ?, content = ?, updated_at = ? WHERE id = ?`, [
        whole.data.title,
        JSON.stringify(whole.data),
        now.toISOString(),
        id,
      ]);
      dropDraft(db, keyOf(kind, id));
    },
    // An unfinished one changes nothing that a list or a page shows, so nothing is read again for it while she types.
    whole.success || moved ? [kind.table, 'draft'] : ['draft'],
  );
  return { missing: whole.success ? null : kind.missing(content) };
}

export function deletePlan(db: Db, kind: PlanTable, id: string): void {
  findPlan(db, kind, id);
  db.run(`DELETE FROM ${kind.table} WHERE id = ?`, [id]);
  dropDraft(db, keyOf(kind, id));
}
