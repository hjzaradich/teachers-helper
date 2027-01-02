// What she has typed in a short form about students and not saved yet. Kept with the other drafts, under
// keys that name the student, so that deleting the student takes them too.
import { z } from 'zod';
import type { DraftForm } from '../../../shared/contract/people';
import { dropDraft, keepDraft, readDraft } from '../../repos/drafts';
import type { Db } from '../../vault/db';

const PREFIX = 'people:';
const keyOf = (form: DraftForm, studentId: string | null) => `${PREFIX}${form}:${studentId ?? ''}`;

// More than any form has, and more than any of its fields lets in.
export const fieldsSchema = z
  .record(z.string().max(40), z.string().max(10_000))
  .refine((fields) => Object.keys(fields).length <= 8);

export function getFormDraft(db: Db, form: DraftForm, studentId: string | null): Record<string, string> | null {
  const kept = readDraft(db, keyOf(form, studentId));
  return (kept && fieldsSchema.safeParse(parsed(kept.content)).data) ?? null;
}

// An error from JSON.parse quotes the text, so it must not get as far as the log.
function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

/** Fields of null drop it. Nothing is kept for a student who is gone. */
export function setFormDraft(
  db: Db,
  { form, studentId, fields }: { form: DraftForm; studentId: string | null; fields: Record<string, string> | null },
  now: Date,
): void {
  const key = keyOf(form, studentId);
  if (!fields) dropDraft(db, key);
  else if (studentId === null || db.get('SELECT 1 FROM student WHERE id = ?', [studentId])) {
    keepDraft(db, key, JSON.stringify(fields), now);
  }
}

/** All of them, those that name no student too, for when all student data is deleted. */
export function dropFormDrafts(db: Db): void {
  db.run('DELETE FROM draft WHERE instr(key, ?) = 1', [PREFIX]);
}
