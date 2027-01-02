import type { Db } from '../../vault/db';

/**
 * The topics of the wrong ideas in her comment bank, for her to choose those that Claude sees. Labels and nothing else:
 * no texts, no counts and no classes. Those of the unit come first, by the word that she wrote at the comment.
 */
export function topicLabels(db: Db, unitId: string | null): string[] {
  const rows = db.all<{ topic: string; unit: string }>("SELECT DISTINCT topic, unit FROM comment WHERE kind = 'misconception'");
  const unit = db.get<{ name: string }>('SELECT name FROM unit WHERE id = ?', [unitId]);
  const plain = (name: string) => name.trim().toLowerCase();
  const ofUnit = unit ? rows.filter((row) => plain(row.unit) === plain(unit.name)) : [];
  const sorted = (some: typeof rows) => some.map(({ topic }) => topic).sort((a, b) => a.localeCompare(b, 'en'));
  return [...new Set([...sorted(ofUnit), ...sorted(rows)])];
}
