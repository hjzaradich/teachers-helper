import type { LessonOutline } from '../../../shared/draft-formats';
import type { HandoffParts } from '../handoff';
import type { Approvers } from '../handoff/approve';
import { addOutline, missingInOutline, OUTLINES } from './outlines';
import { questionsApprover } from './questions';
import { slidesApprover } from './slides';

/** What a draft of each of these kinds becomes once she approves it. */
export const planApprovers = (parts: HandoffParts): Pick<Approvers, 'lesson-outline' | 'question-set' | 'slide-deck'> => ({
  'lesson-outline': {
    tables: [OUTLINES.table],
    missing: missingInOutline,
    approve: ({ db, unitId, content, input, now }) =>
      addOutline(db, { unitId, content: content as LessonOutline, input }, now),
  },
  'question-set': questionsApprover,
  'slide-deck': slidesApprover(parts),
});
