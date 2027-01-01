import type { LabContent } from '../../../shared/content-formats';
import type { Approver } from './approve';
import type { HandoffParts } from '.';

/** It arrives in the lab kit unverified and with its safety check not done. `addClaudeLab` sees to that. */
export const labApprover = ({ addClaudeLab }: HandoffParts): Approver => ({
  tables: ['lab'],
  approve: ({ db, content, unitId, now }) => addClaudeLab(db, content as LabContent, unitId, now),
});
