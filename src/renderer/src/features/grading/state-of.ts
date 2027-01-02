// How far one student's score is, in words and a sign.
import type { ScoreEntry } from '../../../../shared/contract/grading';

const STATES = { scored: '✓ Scored', missing: '✗ Missing', excused: '– Excused' };

export function stateOf({ status, levels, late }: ScoreEntry): string {
  const state = status === 'open' ? (Object.keys(levels).length > 0 ? '◐ Part scored' : '○ Not scored') : STATES[status];
  return late ? `${state} · Late` : state;
}
