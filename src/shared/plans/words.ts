// What the screens, the printed page and the Markdown call the parts of a lesson.
import type { SEGMENT_KINDS } from '../draft-formats';

export const SEGMENT_WORDS: Record<(typeof SEGMENT_KINDS)[number], string> = {
  hook: 'Hook',
  teach: 'Teach',
  activity: 'Activity',
  discussion: 'Discussion',
  practice: 'Practice',
  'check-in': 'Check-in',
  'wrap-up': 'Wrap-up',
};

/** When each segment starts, in minutes from the start of class. */
export function startTimes(segments: { minutes: number }[]): number[] {
  let next = 0;
  return segments.map(({ minutes }) => {
    const start = next;
    next += minutes;
    return start;
  });
}
