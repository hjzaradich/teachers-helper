import type { KeptRubricEdit, RubricEdit } from '../../../shared/contract/grading';
import { rubricEditSchema } from '../../../shared/grading/rubric-draft';
import { dropDraft, keepDraft, readDraft } from '../../repos/drafts';
import type { Db } from '../../vault/db';

// What she has typed in the rubric editor and not saved. Null stands for a new rubric.

const keyOf = (rubricId: string | null) => `rubric:${rubricId ?? 'new'}`;

/** Null also for one that no longer has the right shape, such as after an update. */
export function getEdit(db: Db, rubricId: string | null): KeptRubricEdit | null {
  const kept = readDraft(db, keyOf(rubricId));
  const edit = kept && rubricEditSchema.safeParse(parsed(kept.content)).data;
  return edit ? { ...edit, keptAt: kept.updatedAt } : null;
}

/** Keeps nothing for a rubric that is gone. */
export function keepEdit(db: Db, rubricId: string | null, edit: RubricEdit, now: Date): void {
  if (rubricId !== null && !db.get('SELECT 1 FROM rubric WHERE id = ?', [rubricId])) return;
  keepDraft(db, keyOf(rubricId), JSON.stringify(edit), now);
}

export const dropEdit = (db: Db, rubricId: string | null): void => dropDraft(db, keyOf(rubricId));

/** To be called once rubrics have gone with their assignments. */
export function dropRubricDrafts(db: Db): void {
  db.run("DELETE FROM draft WHERE key LIKE 'rubric:%' AND key <> ? AND substr(key, 8) NOT IN (SELECT id FROM rubric)", [keyOf(null)]);
}

// An error from JSON.parse quotes the text, so it must not get as far as the log.
function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
