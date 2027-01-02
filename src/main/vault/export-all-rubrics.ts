// The pages of rubrics in the export.
import type { Rubric } from '../../shared/contract/grading';
import { DRAFT_NOTE } from '../../shared/labs/words';
import { getRubric, listRubrics } from '../features/grading/rubrics';
import { bullets, heading, page } from './export-all-markdown';
import { safeName, uniqueNames } from './export-all-names';
import type { Db } from './db';

/**
 * One page for each rubric. An assignment uses a copy of its own, which gets a page only if it differs from
 * every rubric that has one: she changed one of the two since, or deleted the rubric.
 */
export function rubricPages(db: Db): { name: string; text: string }[] {
  const templates = listRubrics(db);
  const known = new Set(templates.map(wordsOf));
  const copies = new Map<string, { rubric: Rubric; usedFor: string[] }>();
  const ids = db.all<{ id: string }>(
    `SELECT rubric.id FROM rubric JOIN assignment ON assignment.id = rubric.assignment_id
     ORDER BY assignment.day, assignment.created_at, assignment.rowid`,
  );
  for (const { id } of ids) {
    const { rubric, assignment } = getRubric(db, id);
    const words = wordsOf(rubric);
    if (known.has(words)) continue;
    const copy = copies.get(words) ?? { rubric, usedFor: [] };
    copy.usedFor.push(assignment!.title);
    copies.set(words, copy);
  }
  const unique = uniqueNames();
  return [...templates.map((rubric) => ({ rubric, usedFor: [] })), ...copies.values()].map(({ rubric, usedFor }) => ({
    name: `${unique(safeName(rubric.title, 'Rubric'))}.md`,
    text: rubricMarkdown(rubric, usedFor),
  }));
}

/** Equal for two rubrics that say the same. */
const wordsOf = ({ title, criteria }: Rubric): string =>
  JSON.stringify([
    title,
    criteria.map(({ name, weight, levels }) => [name, weight, levels.map(({ points, description }) => [points, description])]),
  ]);

const rubricMarkdown = ({ title, draft, criteria }: Rubric, usedFor: string[]): string =>
  page([
    ...(draft ? [DRAFT_NOTE] : []),
    `# ${heading(title)}`,
    ...(usedFor.length > 0 ? [bullets(usedFor.map((assignment) => `Used for: ${assignment}`))] : []),
    ...criteria.flatMap(({ name, weight, levels }) => [
      `## ${heading(weight === 1 ? name : `${name} (weight ${weight})`)}`,
      ...(levels.length > 0
        ? [bullets(levels.map(({ points, description }) => `${points} ${points === 1 ? 'point' : 'points'}: ${description}`))]
        : []),
    ]),
  ]);
