// Rubric templates, and the copy that an assignment uses. The functions that write must run inside a transaction.
import { randomUUID } from 'node:crypto';
import type { Rubric, RubricInput } from '../../../shared/contract/grading';
import type { RubricDraft } from '../../../shared/draft-formats';
import { changesMoreThanWording, problemIn, WORDING_ONLY } from '../../../shared/grading/rubric';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import { dropEdit } from './edits';

const GONE = 'That rubric is no longer there.';
const CHANGED = 'This rubric has changed since you began. Discard your changes and make them again.';

interface RubricRow {
  id: string;
  title: string;
  draft: number;
  assignmentId: string | null;
}

export interface RubricDetails {
  rubric: Rubric;
  /** Null for a template. */
  assignment: { id: string; title: string } | null;
  wordingOnly: boolean;
}

const SELECT_RUBRIC = 'SELECT id, title, draft, assignment_id AS assignmentId FROM rubric';

const rowOf = (db: Db, id: string) => db.get<RubricRow>(`${SELECT_RUBRIC} WHERE id = ?`, [id]);

function requireRow(db: Db, id: string): RubricRow {
  const row = rowOf(db, id);
  if (!row) throw new PlainError(GONE);
  return row;
}

function read(db: Db, { id, title, draft }: RubricRow): Rubric {
  const criteria = db
    .all<{ id: string; name: string; weight: number }>(
      'SELECT id, name, weight FROM criterion WHERE rubric_id = ? ORDER BY position, rowid',
      [id],
    )
    .map((criterion) => ({
      ...criterion,
      levels: db.all<{ id: string; points: number; description: string }>(
        'SELECT id, points, description FROM level WHERE criterion_id = ? ORDER BY points DESC, rowid',
        [criterion.id],
      ),
    }));
  return { id, title, draft: draft !== 0, criteria };
}

/** The templates, by title. */
export function listRubrics(db: Db): Rubric[] {
  return db
    .all<RubricRow>(`${SELECT_RUBRIC} WHERE assignment_id IS NULL ORDER BY rowid`)
    .sort((a, b) => a.title.localeCompare(b.title, 'en'))
    .map((row) => read(db, row));
}

/** True once any student, in any class, has a level of this rubric. */
const hasScores = (db: Db, rubricId: string) =>
  db.get(
    'SELECT 1 FROM criterion_score s JOIN criterion c ON c.id = s.criterion_id WHERE c.rubric_id = ? LIMIT 1',
    [rubricId],
  ) !== undefined;

export function getRubric(db: Db, id: string): RubricDetails {
  const row = requireRow(db, id);
  const assignment =
    row.assignmentId === null
      ? null
      : db.get<{ id: string; title: string }>('SELECT id, title FROM assignment WHERE id = ?', [row.assignmentId])!;
  return { rubric: read(db, row), assignment, wordingOnly: hasScores(db, id) };
}

/** Each id that is given must be of this rubric, in its own place, and given once. */
function assertOwnIds(saved: Rubric | null, { criteria }: RubricInput): void {
  const used = new Set<string>();
  const claim = (id: string | null, own: { id: string }[]) => {
    if (id === null) return;
    if (used.has(id) || !own.some((one) => one.id === id)) throw new PlainError(CHANGED);
    used.add(id);
  };
  for (const criterion of criteria) {
    claim(criterion.id, saved?.criteria ?? []);
    const levels = saved?.criteria.find(({ id }) => id === criterion.id)?.levels ?? [];
    for (const level of criterion.levels) claim(level.id, levels);
  }
}

/**
 * Adds a template if there is no id. Keeps the ids of the criteria and levels that stay, so that
 * scores stay with them. Saving makes a starter her own.
 */
export function saveRubric(db: Db, input: RubricInput, now: Date): { id: string } {
  const problem = problemIn(input);
  if (problem) throw new PlainError(problem.text);
  const saved = input.id === null ? null : read(db, requireRow(db, input.id));
  assertOwnIds(saved, input);
  if (saved && hasScores(db, saved.id) && changesMoreThanWording(saved, input)) throw new PlainError(WORDING_ONLY);

  const id = saved?.id ?? randomUUID();
  const title = input.title.trim();
  if (saved) {
    db.run('UPDATE rubric SET title = ?, draft = 0, updated_at = ? WHERE id = ?', [title, now.toISOString(), id]);
  } else {
    db.run('INSERT INTO rubric(id, title, draft, updated_at) VALUES(?, ?, 0, ?)', [id, title, now.toISOString()]);
  }

  // What stays is updated where it is: deleting and adding it again would take its scores with it.
  const staying = new Set(input.criteria.flatMap((c) => [c.id, ...c.levels.map((l) => l.id)]));
  for (const criterion of saved?.criteria ?? []) {
    for (const level of criterion.levels) {
      if (!staying.has(level.id)) db.run('DELETE FROM level WHERE id = ?', [level.id]);
    }
    if (!staying.has(criterion.id)) db.run('DELETE FROM criterion WHERE id = ?', [criterion.id]);
  }
  input.criteria.forEach((criterion, position) => {
    const criterionId = criterion.id ?? randomUUID();
    const name = criterion.name.trim();
    if (criterion.id === null) {
      db.run('INSERT INTO criterion(id, rubric_id, name, weight, position) VALUES(?, ?, ?, ?, ?)', [
        criterionId, id, name, criterion.weight, position,
      ]);
    } else {
      db.run('UPDATE criterion SET name = ?, weight = ?, position = ? WHERE id = ?', [
        name, criterion.weight, position, criterionId,
      ]);
    }
    for (const level of criterion.levels) {
      const description = level.description.trim();
      if (level.id === null) {
        db.run('INSERT INTO level(id, criterion_id, points, description) VALUES(?, ?, ?, ?)', [
          randomUUID(), criterionId, level.points, description,
        ]);
      } else {
        db.run('UPDATE level SET points = ?, description = ? WHERE id = ?', [level.points, description, level.id]);
      }
    }
  });
  return { id };
}

/** Adds a rubric from Claude that she has looked at, as a template of her own. Gives its id. */
export function addClaudeRubric(db: Db, { title, criteria }: RubricDraft, now: Date): string {
  const input = criteria.map(({ name, weight, levels }) => {
    if (new Set(levels.map(({ points }) => points)).size < levels.length) {
      throw new PlainError(`Two levels of “${name}” are worth the same points. Change one first.`);
    }
    const sorted = [...levels].sort((a, b) => b.points - a.points);
    return { id: null, name, weight, levels: sorted.map(({ points, description }) => ({ id: null, points, description })) };
  });
  return saveRubric(db, { id: null, title, criteria: input }, now).id;
}

/** She has looked at a starter and it suits her as it is. */
export function acceptRubric(db: Db, id: string, now: Date): void {
  requireRow(db, id);
  db.run('UPDATE rubric SET draft = 0, updated_at = ? WHERE id = ?', [now.toISOString(), id]);
}

/** Deletes a template and what she had typed for it. An assignment's copy goes only with its assignment. */
export function deleteRubric(db: Db, id: string): void {
  const row = rowOf(db, id);
  if (row && row.assignmentId !== null) {
    throw new PlainError('That rubric belongs to an assignment. Delete the assignment instead.');
  }
  db.run('DELETE FROM rubric WHERE id = ?', [id]);
  dropEdit(db, id);
}
