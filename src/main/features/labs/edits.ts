import type { KeptLabEdit, LabEdit } from '../../../shared/contract/labs';
import { labEditSchema } from '../../../shared/labs/edit';
import { dropDraft, keepDraft, readDraft } from '../../repos/drafts';
import type { Db } from '../../vault/db';

// What she has typed in the lab editor and not saved. Null stands for a new lab.

const keyOf = (labId: string | null) => `lab:${labId ?? 'new'}`;

/** Null also for one that no longer has the right shape, such as after an update. */
export function getEdit(db: Db, labId: string | null): KeptLabEdit | null {
  const kept = readDraft(db, keyOf(labId));
  const edit = kept && labEditSchema.safeParse(parsed(kept.content)).data;
  return edit ? { ...edit, keptAt: kept.updatedAt } : null;
}

/** Keeps nothing for a lab that is gone. */
export function keepEdit(db: Db, labId: string | null, edit: LabEdit, now: Date): void {
  if (labId !== null && !db.get('SELECT 1 FROM lab WHERE id = ?', [labId])) return;
  keepDraft(db, keyOf(labId), JSON.stringify(edit), now);
}

export const dropEdit = (db: Db, labId: string | null): void => dropDraft(db, keyOf(labId));

// An error from JSON.parse quotes the text, so it must not get as far as the log.
function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
