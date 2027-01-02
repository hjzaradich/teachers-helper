import type { LabContent } from '../../../shared/content-formats';
import type { Approver } from './approve';
import type { HandoffParts } from '.';

const MAX_TITLE = 200;

/** It arrives in the lab kit unverified and with its safety check not done. `addClaudeLab` sees to that. */
export const labApprover = ({ addClaudeLab }: HandoffParts): Approver => ({
  tables: ['lab'],
  // The title is all of a lab that she can change before it is in the lab kit.
  missing: (content) => {
    const title = (content as { title?: unknown } | null)?.title;
    if (typeof title !== 'string' || title.trim() === '') return 'The title is missing. Type one, then add the lab again.';
    if (title.trim().length > MAX_TITLE) return `The title is too long. Use at most ${MAX_TITLE} characters, then add the lab again.`;
    return null;
  },
  approve: ({ db, content, unitId, now }) => addClaudeLab(db, content as LabContent, unitId, now),
});
