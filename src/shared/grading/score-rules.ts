// What a score's status is after a change. Used where it is stored and where it is shown before that.
import type { ScoreStatus } from '../people/types';

/** Of a student who has no mark, or whose mark is taken away. */
export const unmarked = (complete: boolean): ScoreStatus => (complete ? 'scored' : 'open');

/** Choosing a level takes away missing or excused, since she is plainly scoring. Clearing one does not. */
export function statusAfterLevel(status: ScoreStatus, chose: boolean, complete: boolean): ScoreStatus {
  return !chose && (status === 'missing' || status === 'excused') ? status : unmarked(complete);
}
