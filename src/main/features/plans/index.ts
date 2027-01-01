import { z } from 'zod';
import type { PlanInfo } from '../../../shared/contract/plans';
import { lessonOutlineSchema, questionSetSchema, type LessonOutline, type QuestionSet } from '../../../shared/draft-formats';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import type { FeatureContext } from '../context';

const UNLOCKED = { requiresUnlocked: true };

const planSchema = z.strictObject({ id: z.string().min(1).max(100) });
const unitId = z.string().min(1).max(100).nullable();
const to = z.enum(['printer', 'file']);

const OUTLINES = { table: 'lesson_outline', gone: 'That outline is no longer there.' } as const;
const QUESTIONS = { table: 'question_set', gone: 'That question set is no longer there.' } as const;
type Kind = typeof OUTLINES | typeof QUESTIONS;

/** Called once, at start-up. */
export function registerPlans({ vault }: FeatureContext): void {
  handle('outlines:list', z.void(), () => vault.read((db) => listPlans(db, OUTLINES)), UNLOCKED);
  handle('outlines:get', planSchema, ({ id }) => vault.read((db) => getPlan<LessonOutline>(db, OUTLINES, id)), UNLOCKED);
  handle('questions:list', z.void(), () => vault.read((db) => listPlans(db, QUESTIONS)), UNLOCKED);
  handle('questions:get', planSchema, ({ id }) => vault.read((db) => getPlan<QuestionSet>(db, QUESTIONS, id)), UNLOCKED);

  // Nothing stands behind these yet. What they take is checked all the same.
  handle('outlines:save', planSchema.extend({ unitId, content: lessonOutlineSchema }), notReady, UNLOCKED);
  handle('outlines:delete', planSchema, notReady, UNLOCKED);
  handle('outlines:print', planSchema.extend({ to }), notReady, UNLOCKED);
  handle('questions:save', planSchema.extend({ unitId, content: questionSetSchema }), notReady, UNLOCKED);
  handle('questions:delete', planSchema, notReady, UNLOCKED);
  handle('questions:print', planSchema.extend({ answers: z.boolean(), to }), notReady, UNLOCKED);
}

function notReady(): never {
  throw new PlainError('This is not ready yet.');
}

const INFO = 'id, unit_id AS unitId, title, updated_at AS updatedAt';

const listPlans = (db: Db, { table }: Kind): PlanInfo[] =>
  db.all<PlanInfo>(`SELECT ${INFO} FROM ${table} ORDER BY title COLLATE NOCASE, created_at, rowid`);

function getPlan<T>(db: Db, { table, gone }: Kind, id: string): PlanInfo & { content: T } {
  const row = db.get<PlanInfo & { content: string }>(`SELECT ${INFO}, content FROM ${table} WHERE id = ?`, [id]);
  if (!row) throw new PlainError(gone);
  // Checked before it was stored.
  return { ...row, content: JSON.parse(row.content) as T };
}
