import type { LessonOutline } from '../../../shared/draft-formats';
import type { HandoffParts } from '../handoff';
import type { Approvers } from '../handoff/approve';
import { NOT_READY } from '../handoff/not-ready';
import { addOutline, missingInOutline, OUTLINES } from './outlines';
import { slidesApprover } from './slides';

/** What a draft of each of these kinds becomes once she approves it. */
export const planApprovers = (parts: HandoffParts): Pick<Approvers, 'lesson-outline' | 'question-set' | 'slide-deck'> => ({
  'lesson-outline': {
    tables: [OUTLINES.table],
    missing: missingInOutline,
    approve: ({ db, unitId, content, input, now }) =>
      addOutline(db, { unitId, content: content as LessonOutline, input }, now),
  },
  'question-set': NOT_READY,
  'slide-deck': slidesApprover(parts),
});
