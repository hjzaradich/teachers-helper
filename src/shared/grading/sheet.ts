// A change to a score as it is shown before the main process has stored it. The same rules as there.
import type { ScoreEntry, ScoreSheet } from '../contract/grading';
import { isComplete, total } from './percent';
import { statusAfterLevel, unmarked } from './score-rules';

export type ScoreChange =
  | { kind: 'level'; studentId: string; criterionId: string; levelId: string | null }
  | { kind: 'status'; studentId: string; status: 'open' | 'missing' | 'excused' }
  | { kind: 'late'; studentId: string; late: boolean };

function changed(sheet: ScoreSheet, entry: ScoreEntry, change: ScoreChange): ScoreEntry {
  const { criteria } = sheet.rubric;
  if (change.kind === 'late') return { ...entry, late: change.late };
  let { levels, status } = entry;
  if (change.kind === 'level') {
    levels = { ...levels };
    if (change.levelId === null) delete levels[change.criterionId];
    else levels[change.criterionId] = change.levelId;
    status = statusAfterLevel(status, change.levelId !== null, isComplete(criteria, levels));
  } else {
    status = change.status === 'open' ? unmarked(isComplete(criteria, levels)) : change.status;
  }
  const percent = status === 'scored' ? (total(criteria, levels)?.percent ?? null) : null;
  return { ...entry, levels, status, percent };
}

/** Making the same change again changes nothing more. */
export const applyChange = (sheet: ScoreSheet, change: ScoreChange): ScoreSheet => ({
  ...sheet,
  entries: sheet.entries.map((entry) => (entry.student.id === change.studentId ? changed(sheet, entry, change) : entry)),
});
