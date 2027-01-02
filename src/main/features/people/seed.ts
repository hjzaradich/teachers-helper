// What the student tools start with: tags, rubric templates, the comment bank, and student codes.
// The functions that write must run inside a transaction.
import { randomInt, randomUUID } from 'node:crypto';
import type { StarterRubric } from '../../../shared/content-formats';
import type { Tone } from '../../../shared/people/types';
import { starterComments, starterRubrics } from '../../content';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';

const CODE_CHARACTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** With a few thousand students, a code that is free is found at once. */
const CODE_TRIES = 1000;

export const STARTER_TAGS: { name: string; tone: Tone }[] = [
  { name: 'Lab skills', tone: 'neutral' },
  { name: 'Participation', tone: 'neutral' },
  { name: 'Praise', tone: 'positive' },
  { name: 'Concern', tone: 'corrective' },
];

export function newStudentCode(db: Db): string {
  for (let i = 0; i < CODE_TRIES; i++) {
    const code = Array.from({ length: 4 }, () => CODE_CHARACTERS[randomInt(CODE_CHARACTERS.length)]).join('');
    if (!db.get('SELECT 1 FROM student WHERE code = ?', [code])) return code;
  }
  throw new PlainError('No student code is free. Delete students who are no longer needed.');
}

const tagKey = ({ name }: { name: string }) => `tag:${name}`;
const rubricKey = ({ key }: { key: string }) => `rubric:${key}`;
const commentKey = ({ kind, topic }: { kind: string; topic: string }) => `comment:${kind}:${topic}`;

const seededKeys = (db: Db) => new Set(db.all<{ key: string }>('SELECT key FROM starter_seed').map(({ key }) => key));

/** Whether seedStarters has anything to add, so that an unlock need not write when it has not. */
export function isUnseeded(db: Db): boolean {
  const seeded = seededKeys(db);
  const keys = [...STARTER_TAGS.map(tagKey), ...starterRubrics.map(rubricKey), ...starterComments.map(commentKey)];
  return keys.some((key) => !seeded.has(key));
}

/** Adds each starter once, so that one she deletes does not come back. True if anything was new. */
export function seedStarters(db: Db, now: Date): boolean {
  const seeded = seededKeys(db);
  let added = false;
  const once = (key: string, add: () => void) => {
    if (seeded.has(key)) return;
    db.run('INSERT INTO starter_seed(key) VALUES(?)', [key]);
    add();
    added = true;
  };
  const time = now.toISOString();

  STARTER_TAGS.forEach(({ name, tone }, position) => {
    // A tag of hers with the same name stays as it is.
    once(tagKey({ name }), () =>
      db.run('INSERT OR IGNORE INTO tag(id, name, tone, position) VALUES(?, ?, ?, ?)', [randomUUID(), name, tone, position]),
    );
  });
  for (const rubric of starterRubrics) {
    once(rubricKey(rubric), () => {
      insertRubric(db, { ...rubric, draft: true, starterKey: rubric.key }, now);
    });
  }
  for (const { kind, topic, text, unit } of starterComments) {
    once(commentKey({ kind, topic }), () =>
      db.run('INSERT INTO comment(id, kind, topic, text, unit, draft, created_at) VALUES(?, ?, ?, ?, ?, 1, ?)', [
        randomUUID(), kind, topic, text, unit ?? '', time,
      ]),
    );
  }
  return added;
}

export interface InsertedCriterion {
  name: string;
  id: string;
  /** From points to the id of that level. */
  levels: Map<number, string>;
}

/** A template if no assignment is given, and otherwise the rubric that the assignment uses. */
export function insertRubric(
  db: Db,
  rubric: Pick<StarterRubric, 'title' | 'criteria'> & { draft: boolean; starterKey?: string; assignmentId?: string },
  now: Date,
): { id: string; criteria: InsertedCriterion[] } {
  const id = randomUUID();
  db.run('INSERT INTO rubric(id, starter_key, assignment_id, title, draft, updated_at) VALUES(?, ?, ?, ?, ?, ?)', [
    id, rubric.starterKey ?? null, rubric.assignmentId ?? null, rubric.title, rubric.draft ? 1 : 0, now.toISOString(),
  ]);
  const criteria = rubric.criteria.map(({ name, weight, levels }, position) => {
    const criterionId = randomUUID();
    db.run('INSERT INTO criterion(id, rubric_id, name, weight, position) VALUES(?, ?, ?, ?, ?)', [
      criterionId, id, name, weight, position,
    ]);
    const ids = levels.map(({ points, description }): [number, string] => {
      const levelId = randomUUID();
      db.run('INSERT INTO level(id, criterion_id, points, description) VALUES(?, ?, ?, ?)', [
        levelId, criterionId, points, description,
      ]);
      return [points, levelId];
    });
    return { name, id: criterionId, levels: new Map(ids) };
  });
  return { id, criteria };
}

/** Gives an assignment its own copy of a rubric, so that editing the template never changes its scores. */
export function copyRubric(db: Db, fromId: string, assignmentId: string, now: Date): string {
  const from = db.get<{ title: string; draft: number }>('SELECT title, draft FROM rubric WHERE id = ?', [fromId]);
  if (!from) throw new PlainError('That rubric is no longer there.');
  const criteria = db
    .all<{ id: string; name: string; weight: number }>(
      'SELECT id, name, weight FROM criterion WHERE rubric_id = ? ORDER BY position, rowid',
      [fromId],
    )
    .map(({ id, name, weight }) => ({
      name,
      weight,
      levels: db.all<{ points: number; description: string }>(
        'SELECT points, description FROM level WHERE criterion_id = ? ORDER BY rowid',
        [id],
      ),
    }));
  return insertRubric(db, { title: from.title, draft: from.draft !== 0, assignmentId, criteria }, now).id;
}
