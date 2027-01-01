import type { HandoffParts } from '../handoff';
import type { Approvers } from '../handoff/approve';
import { NOT_READY } from '../handoff/not-ready';

/** What a draft of each of these kinds becomes once she approves it. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const planApprovers = (_parts: HandoffParts): Pick<Approvers, 'lesson-outline' | 'question-set' | 'slide-deck'> => ({
  'lesson-outline': NOT_READY,
  'question-set': NOT_READY,
  'slide-deck': NOT_READY,
});
