import { PlainError } from '../../plain-error';
import type { Approver } from './approve';

// Stands in for what the tracks of the milestone are building. Goes when nothing uses it any more.

export function notReady(): never {
  throw new PlainError('This is not ready yet.');
}

/** Refuses before anything is written. */
export const NOT_READY: Approver = { tables: [], prepare: async () => notReady(), approve: notReady };
