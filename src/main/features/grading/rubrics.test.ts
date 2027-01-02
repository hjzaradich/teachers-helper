import { beforeEach, describe, expect, it } from 'vitest';
import type { Rubric, RubricInput } from '../../../shared/contract/grading';
import { total } from '../../../shared/grading/percent';
import { keepDraft, readDraft } from '../../repos/drafts';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { copyRubric, seedStarters } from '../people/seed';
import { acceptRubric, addClaudeRubric, deleteRubric, getRubric, listRubrics, saveRubric } from './rubrics';

const now = new Date('2027-01-08T15:00:00Z');
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

const count = (sql: string) => db.get<{ n: number }>(sql)!.n;

/** Two criteria of three levels, the second with twice the weight. */
const input = (): RubricInput => ({
  id: null,
  title: 'Posters',
  criteria: ['Claim', 'Evidence'].map((name, i) => ({
    id: null,
    name,
    weight: i + 1,
    levels: [4, 2, 1].map((points) => ({ id: null, points, description: `${name} ${points}` })),
  })),
});

/** What the screen sends back for a rubric it was given. */
const asInput = ({ id, title, criteria }: Rubric): RubricInput => structuredClone({ id, title, criteria });

const added = () => getRubric(db, saveRubric(db, input(), now).id).rubric;

/** An assignment with its own copy of the rubric, and one student scored 4 and 2. */
function attach(templateId: string, { score = true, final = false } = {}): Rubric {
  db.run("INSERT INTO class(id, name, position, created_at) VALUES('c1', 'Period 1', 0, '')");
  db.run("INSERT INTO student(id, code, name, sort_name, created_at) VALUES('s1', 'AAAA', 'Ada Test', 'Test, Ada', '')");
  db.run("INSERT INTO assignment(id, title, day, created_at) VALUES('a1', 'Osmosis poster', '2027-01-08', '')");
  db.run("INSERT INTO assignment_class(assignment_id, class_id, final_at) VALUES('a1', 'c1', ?)", [final ? 'then' : null]);
  const copy = getRubric(db, copyRubric(db, templateId, 'a1', now)).rubric;
  if (score) {
    copy.criteria.forEach((criterion, i) => {
      db.run('INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES(?, ?, ?)', [
        's1', criterion.id, criterion.levels[i]!.id,
      ]);
    });
  }
  return copy;
}

const chosen = () =>
  Object.fromEntries(
    db
      .all<{ criterion_id: string; level_id: string }>('SELECT criterion_id, level_id FROM criterion_score')
      .map((row) => [row.criterion_id, row.level_id]),
  );
const percent = (id: string) => total(getRubric(db, id).rubric.criteria, chosen())?.percent;

describe('saving', () => {
  it('adds a template of her own, which is no draft', () => {
    const rubric = added();
    expect(rubric).toMatchObject({ title: 'Posters', draft: false });
    expect(rubric.criteria.map(({ name, weight }) => [name, weight])).toEqual([['Claim', 1], ['Evidence', 2]]);
    expect(listRubrics(db)).toEqual([rubric]);
  });

  it('returns levels from most to fewest points, and keeps ids when points are swapped', () => {
    const rubric = added();
    const edit = asInput(rubric);
    const [top, middle, low] = edit.criteria[0]!.levels;
    top!.points = 1;
    low!.points = 4;
    saveRubric(db, edit, now);
    const after = getRubric(db, rubric.id).rubric.criteria[0]!;
    expect(after.id).toBe(rubric.criteria[0]!.id);
    expect(after.levels.map((l) => [l.id, l.points])).toEqual([[low!.id, 4], [middle!.id, 2], [top!.id, 1]]);
  });

  it('keeps the ids that stay, adds and removes the others, and keeps the order of criteria', () => {
    const rubric = added();
    const edit = asInput(rubric);
    const [claim, evidence] = edit.criteria;
    const removed = claim!.levels.pop()!;
    claim!.levels.push({ id: null, points: 3, description: 'New' });
    edit.criteria = [evidence!, { ...input().criteria[0]!, name: 'Reasoning' }, claim!];
    saveRubric(db, edit, now);
    const after = getRubric(db, rubric.id).rubric.criteria;
    expect(after.map((c) => c.name)).toEqual(['Evidence', 'Reasoning', 'Claim']);
    expect([after[0]!.id, after[2]!.id]).toEqual([evidence!.id, claim!.id]);
    expect(after[2]!.levels.map((l) => l.points)).toEqual([4, 3, 2]);
    expect(after[2]!.levels.map((l) => l.id)).not.toContain(removed.id);
    expect(count('SELECT count(*) n FROM criterion')).toBe(3);
    expect(count('SELECT count(*) n FROM level')).toBe(9);
  });

  it('refuses ids that are not of this rubric, and changes nothing', () => {
    const rubric = added();
    const other = added();
    const ofAnother = [
      (edit: RubricInput) => (edit.criteria[0]!.id = other.criteria[0]!.id),
      (edit: RubricInput) => (edit.criteria[0]!.levels[0]!.id = other.criteria[0]!.levels[0]!.id),
      // A level of the other criterion of the same rubric.
      (edit: RubricInput) => (edit.criteria[0]!.levels[0]!.id = rubric.criteria[1]!.levels[0]!.id),
      (edit: RubricInput) => (edit.criteria[1]!.id = edit.criteria[0]!.id),
      (edit: RubricInput) => (edit.criteria[0]!.levels[1]!.id = edit.criteria[0]!.levels[0]!.id),
    ];
    for (const change of ofAnother) {
      const edit = asInput(rubric);
      edit.title = 'Changed';
      change(edit);
      expect(() => db.transaction(() => saveRubric(db, edit, now))).toThrow('This rubric has changed');
    }
    expect(getRubric(db, rubric.id).rubric).toEqual(rubric);
    const fresh = input();
    fresh.criteria[0]!.id = rubric.criteria[0]!.id;
    expect(() => saveRubric(db, fresh, now)).toThrow('This rubric has changed');
    expect(() => saveRubric(db, { ...input(), id: 'gone' }, now)).toThrow('That rubric is no longer there.');
  });

  it.each<[string, (edit: RubricInput) => unknown, string]>([
    ['no title', (r) => (r.title = ''), 'Give the rubric a title.'],
    ['no criteria', (r) => (r.criteria = []), 'A rubric needs 1 to 12 criteria.'],
    ['13 criteria', (r) => (r.criteria = Array.from({ length: 13 }, () => input().criteria[0]!)), '1 to 12 criteria'],
    ['a criterion without a name', (r) => (r.criteria[1]!.name = ''), 'Name criterion 2.'],
    ['weight 0', (r) => (r.criteria[0]!.weight = 0), 'above 0, up to 10'],
    ['weight 11', (r) => (r.criteria[0]!.weight = 11), 'above 0, up to 10'],
    ['one level', (r) => r.criteria[0]!.levels.splice(1), '2 to 6 levels'],
    ['seven levels', (r) => (r.criteria[0]!.levels = [1, 2, 3, 4, 5, 6, 7].map((points) => ({ id: null, points, description: '' }))), '2 to 6 levels'],
    ['points below 0', (r) => (r.criteria[0]!.levels[0]!.points = -1), 'from 0 to 100'],
    ['points above 100', (r) => (r.criteria[0]!.levels[0]!.points = 101), 'from 0 to 100'],
    ['two levels with equal points', (r) => (r.criteria[0]!.levels[0]!.points = 2), 'have the same points'],
  ])('refuses %s', (_, change, message) => {
    const edit = input();
    change(edit);
    expect(() => saveRubric(db, edit, now)).toThrow(message);
    expect(count('SELECT count(*) n FROM rubric')).toBe(0);
  });
});

describe('a copy on an assignment', () => {
  it('stays as it was when the template is edited, and so does the percent', () => {
    const template = added();
    const copy = attach(template.id);
    // 4 of 4 with weight 1, and 2 of 4 with weight 2.
    expect(percent(copy.id)).toBe(66.7);
    const edit = asInput(template);
    edit.title = 'Posters, harder';
    edit.criteria[0]!.weight = 5;
    edit.criteria[1]!.levels[0]!.points = 10;
    saveRubric(db, edit, now);
    expect(getRubric(db, copy.id).rubric).toEqual(copy);
    expect(percent(copy.id)).toBe(66.7);
  });

  it('is named with its assignment and is not in the list of templates', () => {
    const template = added();
    const copy = attach(template.id, { score: false });
    expect(getRubric(db, copy.id)).toMatchObject({ assignment: { id: 'a1', title: 'Osmosis poster' }, wordingOnly: false });
    expect(getRubric(db, template.id)).toMatchObject({ assignment: null, wordingOnly: false });
    expect(listRubrics(db).map((r) => r.id)).toEqual([template.id]);
    expect(() => deleteRubric(db, copy.id)).toThrow('belongs to an assignment');
  });

  it('can be changed freely until a level is chosen', () => {
    const copy = attach(added().id, { score: false });
    const edit = asInput(copy);
    edit.criteria.pop();
    edit.criteria[0]!.weight = 3;
    saveRubric(db, edit, now);
    expect(getRubric(db, copy.id).rubric.criteria).toMatchObject([{ id: copy.criteria[0]!.id, weight: 3 }]);
  });

  it.each<[string, (edit: RubricInput) => unknown]>([
    ['a weight', (r) => (r.criteria[0]!.weight = 3)],
    ['points', (r) => (r.criteria[0]!.levels[0]!.points = 5)],
    ['a criterion added', (r) => r.criteria.push(input().criteria[0]!)],
    ['a criterion removed', (r) => r.criteria.pop()],
    ['a level added', (r) => r.criteria[0]!.levels.push({ id: null, points: 3, description: '' })],
    ['a level removed', (r) => r.criteria[0]!.levels.pop()],
    ['the order of criteria', (r) => r.criteria.reverse()],
    ['a level replaced', (r) => (r.criteria[0]!.levels[2]!.id = null)],
  ])('with scores refuses a change of %s', (_, change) => {
    const copy = attach(added().id);
    const edit = asInput(copy);
    change(edit);
    expect(() => saveRubric(db, edit, now)).toThrow('Scores exist, so only the wording can change.');
    expect(getRubric(db, copy.id).rubric).toEqual(copy);
    expect(count('SELECT count(*) n FROM criterion_score')).toBe(2);
  });

  it('with scores takes new wording, also when the class is Final, and keeps the scores', () => {
    const copy = attach(added().id, { final: true });
    expect(getRubric(db, copy.id).wordingOnly).toBe(true);
    const before = chosen();
    const edit = asInput(copy);
    edit.title = 'Posters, reworded';
    edit.criteria[0]!.name = 'The claim';
    edit.criteria[0]!.levels[0]!.description = 'Clear and correct.';
    saveRubric(db, edit, now);
    expect(getRubric(db, copy.id).rubric).toMatchObject({
      title: 'Posters, reworded',
      criteria: [{ name: 'The claim', levels: [{ description: 'Clear and correct.' }, {}, {}] }, {}],
    });
    expect(chosen()).toEqual(before);
    expect(percent(copy.id)).toBe(66.7);
  });
});

describe('starters', () => {
  beforeEach(() => {
    seedStarters(db, now);
  });

  it('are drafts until she saves one or says it suits her class', () => {
    const [first, second, third] = listRubrics(db);
    expect([first, second, third].map((r) => r!.draft)).toEqual([true, true, true]);
    saveRubric(db, { ...asInput(first!), title: 'Mine' }, now);
    acceptRubric(db, second!.id, now);
    expect([first, second, third].map((r) => getRubric(db, r!.id).rubric.draft)).toEqual([false, false, true]);
    expect(() => acceptRubric(db, 'gone', now)).toThrow('That rubric is no longer there.');
  });

  it('are listed by title', () => {
    const titles = listRubrics(db).map((r) => r.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it('stay deleted, and their kept edit goes with them', () => {
    const [first] = listRubrics(db);
    keepDraft(db, `rubric:${first!.id}`, '{}', now);
    deleteRubric(db, first!.id);
    seedStarters(db, now);
    expect(listRubrics(db).map((r) => r.title)).not.toContain(first!.title);
    expect(readDraft(db, `rubric:${first!.id}`)).toBeNull();
    expect(count(`SELECT count(*) n FROM criterion WHERE rubric_id = '${first!.id}'`)).toBe(0);
  });
});

describe('a rubric from Claude', () => {
  const draft = () => ({
    title: 'Cell model',
    criteria: [
      { name: 'Proteins', weight: 2, basis: 'two proteins', levels: [1, 4, 2].map((points) => ({ points, description: `Shows ${points}` })) },
    ],
  });

  it('becomes a template of her own, with the levels from most to fewest points', () => {
    const id = addClaudeRubric(db, draft(), now);
    const { rubric, assignment } = getRubric(db, id);
    expect(assignment).toBeNull();
    expect(rubric).toMatchObject({ title: 'Cell model', draft: false, criteria: [{ name: 'Proteins', weight: 2 }] });
    expect(rubric.criteria[0]!.levels.map(({ points, description }) => [points, description])).toEqual([[4, 'Shows 4'], [2, 'Shows 2'], [1, 'Shows 1']]);
    expect(db.all<{ points: number }>('SELECT points FROM level ORDER BY rowid').map(({ points }) => points)).toEqual([4, 2, 1]);
  });

  it('is refused while two levels are worth the same', () => {
    const content = draft();
    content.criteria[0]!.levels[1]!.points = 2;
    expect(() => addClaudeRubric(db, content, now)).toThrow('Two levels of “Proteins” are worth the same points. Change one first.');
    expect(count('SELECT COUNT(*) AS n FROM rubric')).toBe(0);
  });
});
