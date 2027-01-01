import type { Approver } from './approve';
import { NOT_READY } from './not-ready';
import type { HandoffParts } from '.';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const rubricApprover = (_parts: HandoffParts): Approver => NOT_READY;
