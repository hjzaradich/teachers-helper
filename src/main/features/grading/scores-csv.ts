// The scores of one class as a file for a spreadsheet.
import type { ScoreEntry, ScoreSheet } from '../../../shared/contract/grading';
import { distinctLabels } from '../../../shared/distinct-labels';
import { total, type Criterion } from '../../../shared/grading/percent';
import { toCsv } from '../../vault/csv';

// So that a spreadsheet reads the file as UTF-8.
const BOM = '\ufeff';
const STATUS: Record<ScoreEntry['status'], string> = {
  open: 'not scored',
  scored: 'scored',
  missing: 'missing',
  excused: 'excused',
};
const BEFORE = ['Code', 'Name', 'Status', 'Late'];
const AFTER = ['Points', 'Out of', 'Percent'];

// The column has the level's own points, so a weight is said with the name.
const heading = ({ name, weight }: Criterion) => (weight === 1 ? name : `${name} (weight ${weight})`);

/** The sheet must be a final one: see `finalSheet`. */
export function scoresCsv(sheet: ScoreSheet): string {
  const { criteria } = sheet.rubric;
  // The fixed columns come first here, so that it is a criterion of the same name that gets the number.
  const fixed = [...BEFORE, ...AFTER];
  const names = distinctLabels([...fixed, ...criteria.map(heading)]).slice(fixed.length);
  const rows = sheet.entries.map(({ student, status, late, levels }) => {
    const scored = status === 'scored';
    const points = criteria.map((c) => (scored ? (c.levels.find((l) => l.id === levels[c.id])?.points ?? null) : null));
    const sum = scored ? total(criteria, levels) : null;
    return [
      student.code,
      student.name,
      STATUS[status],
      late ? 'yes' : null,
      ...points,
      sum?.points ?? null,
      sum?.outOf ?? null,
      sum?.percent ?? null,
    ];
  });
  return BOM + toCsv([...BEFORE, ...names, ...AFTER], rows);
}
