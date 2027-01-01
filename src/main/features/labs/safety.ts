import type { Lab } from '../../../shared/contract/labs';
import { SAFETY_STEPS } from '../../../shared/labs/words';
import type { SafetyStep } from '../../../shared/types';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import { getLab } from './labs';

/** A step that is confirmed already keeps its time. */
export function confirmSafety(db: Db, labId: string, step: SafetyStep, confirmed: boolean, now: Date): void {
  getLab(db, labId); // says so if it is gone
  if (confirmed) {
    db.run('INSERT INTO lab_safety(lab_id, step, confirmed_at) VALUES(?, ?, ?) ON CONFLICT DO NOTHING', [
      labId,
      step,
      now.toISOString(),
    ]);
  } else {
    db.run('DELETE FROM lab_safety WHERE lab_id = ? AND step = ?', [labId, step]);
  }
}

/** Must pass before anything of a lab is printed that students or the prep room work from. */
export function assertPrintable(lab: Lab): void {
  if (!lab.verified || !SAFETY_STEPS.every((step) => lab.safety[step])) {
    throw new PlainError('Finish the steps under Before you print first.');
  }
}
