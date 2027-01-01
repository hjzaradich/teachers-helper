import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { LessonOutline, QuestionSet, RubricDraft, SlideDeck } from '../../shared/draft-formats';
import { requestSchema, resultSchema, type HandoffRequest } from './formats';
import { JOB_TYPES, type JobTypeName } from './job-types';
import { lessonOutlineJob } from './lesson-outline';
import { questionSetInputSchema } from './question-set';
import { rubricDraftJob } from './rubric-draft';
import { SAMPLES_DIR, sampleAnswer, sampleRequests } from './samples';
import { slideDeckInputSchema } from './slide-deck';

const requests = sampleRequests();
const names = Object.keys(requests);

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'th-samples-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function output<T>(name: string): T {
  const [job] = sampleAnswer(name)!.jobs;
  if (job.status !== 'done') throw new Error(`${name} failed`);
  return structuredClone(job.output) as T;
}

const read = (name: string, value: unknown) => JOB_TYPES[name as JobTypeName].read(requests[name].jobs[0], value);

/** What the skill's checker says: 0 is fine, 1 is a problem, 2 is that it could not check. */
function checker(request: HandoffRequest, value: unknown) {
  const files = { request, result: { ...sampleAnswer('rubric-draft')!, batchId: request.batchId } };
  files.result.jobs = [{ id: request.jobs[0].id, status: 'done', note: '', output: value as string }];
  const paths = Object.entries(files).map(([name, content]) => {
    const path = join(dir, `${name}.json`);
    writeFileSync(path, JSON.stringify(content));
    return path;
  });
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
  return spawnSync('python3', ['skill/teachers-helper/scripts/check_result.py', ...paths], { env }).status;
}

test('there is a tried sample of every job type but the lab, which is in the trial kit', () => {
  expect(['lab-draft', ...names].sort()).toEqual(Object.keys(JOB_TYPES).sort());
});

test.each(names)('the sample request for %s is the one this code makes', async (name) => {
  expect(requestSchema.parse(requests[name])).toEqual(requests[name]);
  expect(requests[name].jobs[0].type).toBe(name);
  // After a wanted change, `npx vitest run src/main/handoff -u` rewrites the file.
  await expect(`${JSON.stringify(requests[name], null, 2)}\n`).toMatchFileSnapshot(`${SAMPLES_DIR}/${name}/request.json`);
});

test.each(names)('the app and the checker take what Claude answered for %s', (name) => {
  expect(resultSchema.safeParse(sampleAnswer(name)).success).toBe(true);
  expect(read(name, output(name)).lookAt).toEqual([]);
  expect(checker(requests[name], output(name))).toBe(0);
});

// The app imports with zod and the skill checks in Python. They must agree.
const rubric = () => output<RubricDraft>('rubric-draft');
const outline = () => output<LessonOutline>('lesson-outline');
const deck = () => output<SlideDeck>('slide-deck');
const questions = () => output<QuestionSet>('question-set');
function changed<T>(value: T, change: (value: T) => void): T {
  change(value);
  return value;
}
const broken: [string, string, () => unknown][] = [
  ['rubric-draft', 'no criteria', () => ({ ...rubric(), criteria: [] })],
  ['rubric-draft', 'half a point', () => changed(rubric(), (r) => (r.criteria[0].levels[0].points = 7.5))],
  ['rubric-draft', 'a weight of 0', () => changed(rubric(), (r) => (r.criteria[0].weight = 0))],
  ['rubric-draft', 'one level', () => changed(rubric(), (r) => r.criteria[0].levels.splice(1))],
  ['rubric-draft', 'an unknown field', () => ({ ...rubric(), approved: true })],
  ['lesson-outline', 'an unknown kind', () => changed(outline(), (o) => (o.days[0].segments[0].kind = 'lab' as 'hook'))],
  ['lesson-outline', 'a segment of no minutes', () => changed(outline(), (o) => (o.days[0].segments[0].minutes = 0))],
  ['lesson-outline', 'no objectives', () => ({ ...outline(), objectives: [] })],
  ['slide-deck', 'a cell missing', () => changed(deck(), (d) => d.slides[3].tables[0].rows[1].pop())],
  ['slide-deck', 'two tables', () => changed(deck(), (d) => d.slides[3].tables.push(d.slides[3].tables[0]))],
  ['slide-deck', 'too many bullets', () => changed(deck(), (d) => (d.slides[0].bullets = Array(7).fill('x')))],
  ['slide-deck', 'no answer field', () => changed(deck(), (d) => delete (d.slides[0] as { answer?: string }).answer)],
  ['question-set', 'a blank choice', () => changed(questions(), (q) => (q.checkIns[0].choices[0] = ' '))],
  ['question-set', 'no hooks field', () => ({ ...questions(), hooks: undefined })],
];
test.each(broken)('the app and the checker both refuse a %s with %s', (name, _what, make) => {
  const value = JSON.parse(JSON.stringify(make()));
  expect(() => read(name, value)).toThrow();
  expect(checker(requests[name], value)).toBe(1);
});

// A number she asked for is in the request's schema, so Claude fixes it. The app only mentions it.
const wrongNumber: [string, () => unknown, string][] = [
  ['lesson-outline', () => changed(outline(), (o) => o.days.pop()), 'Days: you asked for 2, and the outline has 1.'],
  [
    'slide-deck',
    () => changed(deck(), (d) => d.slides.push(d.slides[0])),
    'There are 13 slides, and you asked for at most 12.',
  ],
  [
    'question-set',
    () => changed(questions(), (q) => q.hooks.pop()),
    'Opening questions: you asked for 3, and there are 2.',
  ],
];
test.each(wrongNumber)('a wrong number in a %s goes back to Claude, and the app still takes it', (name, make, says) => {
  expect(checker(requests[name], make())).toBe(1);
  expect(read(name, make()).lookAt).toContain(says);
});

const secondLooks: [string, string, () => unknown, string][] = [
  [
    'rubric-draft',
    'another total',
    () => changed(rubric(), (r) => (r.criteria[0].weight = 2)),
    'The rubric adds up to 48 points, and you asked for 40.',
  ],
  [
    'rubric-draft',
    'equal levels',
    () => changed(rubric(), (r) => (r.criteria[0].levels[1].points = 8)),
    'Two levels of “Model: membrane parts” are worth the same points.',
  ],
  [
    'rubric-draft',
    'a level left out',
    () => changed(rubric(), (r) => r.criteria[0].levels.pop()),
    '“Model: membrane parts” has 3 levels, and you asked for 4.',
  ],
  [
    'rubric-draft',
    'a criterion of Claude’s own',
    () => changed(rubric(), (r) => (r.criteria[0].basis = '')),
    '“Model: membrane parts” is not in your directions. Claude added it.',
  ],
  [
    'lesson-outline',
    'a day that is too long',
    () => changed(outline(), (o) => (o.days[1].segments[0].minutes += 5)),
    'Day 2 adds up to 55 minutes, and your class is 50.',
  ],
  [
    'lesson-outline',
    'a day without questions',
    () => changed(outline(), (o) => o.days[0].segments.forEach((s) => (s.checkIns = []))),
    'Day 1 has no check-in question.',
  ],
  [
    'lesson-outline',
    'a topic she ticked left out',
    () =>
      changed(outline(), (o) =>
        o.days.flatMap((d) => d.segments).forEach((s) => s.checkIns.forEach((c) => (c.misconception = ''))),
      ),
    'No check-in question is about “Direction of osmosis”.',
  ],
  [
    'slide-deck',
    'a question without an answer',
    () => changed(deck(), (d) => (d.slides[1].answer = '')),
    'The question on slide 2 has no answer.',
  ],
  [
    'slide-deck',
    'an answer on another kind of slide',
    () => changed(deck(), (d) => (d.slides[1].kind = 'content')),
    'Slide 2 has an answer but is not marked as a question.',
  ],
  [
    'slide-deck',
    'a crowded slide',
    () => changed(deck(), (d) => (d.slides[0].bullets = Array(6).fill(Array(20).fill('word').join(' ')))),
    'Slide 1 has a lot of text for a slide.',
  ],
  [
    'question-set',
    'an answer that is not a choice',
    () => changed(questions(), (q) => (q.checkIns[0].answer = 'The second one')),
    'The answer to check-in 1 is not one of its choices.',
  ],
  [
    'question-set',
    'the same choice twice',
    () => changed(questions(), (q) => (q.checkIns[0].choices[0] = q.checkIns[0].choices[1])),
    'The choices of check-in 1 need fixing.',
  ],
];
test.each(secondLooks)('a %s with %s is taken, and the teacher is told', (name, _what, make, says) => {
  expect(read(name, make()).lookAt).toContain(says);
});

test('a part worth 2 points may have fewer levels than she asked for', () => {
  const small = changed(rubric(), (r) => {
    r.criteria[2].levels = [2, 1, 0].map((points) => ({ points, description: 'x' }));
  });
  expect(read('rubric-draft', small).lookAt).toEqual(['The rubric adds up to 38 points, and you asked for 40.']);
});

test('a request that could not be answered is not made', () => {
  const rubricInput = { assignment: 'A', directions: ' ', levelsPerCriterion: 4, totalPoints: null, notes: '' };
  expect(() => rubricDraftJob('r', 'R', rubricInput)).toThrow();
  expect(rubricDraftJob('r', 'R', rubricInput, ['files/a.pdf']).attachments).toEqual(['files/a.pdf']);
  const slides = { outline: outline(), day: 3, maxSlides: null, notes: '' };
  expect(slideDeckInputSchema.safeParse(slides).success).toBe(false);
  expect(slideDeckInputSchema.safeParse({ ...slides, day: null }).success).toBe(true);
  const set = { unit: 'DNA', topic: '', hooks: 1, checkIns: 0, notes: '' };
  expect(questionSetInputSchema.safeParse(set).success).toBe(true);
  expect(questionSetInputSchema.safeParse({ ...set, unit: '' }).success).toBe(false);
  expect(questionSetInputSchema.safeParse({ ...set, hooks: 0 }).success).toBe(false);
});

test('a misconception goes out as a label and nothing more', () => {
  const input = requests['lesson-outline'].jobs[0].input as Parameters<typeof lessonOutlineJob>[2];
  const withCount = { ...input, misconceptions: [{ label: 'Equilibrium', count: 7 }] as unknown as string[] };
  expect(() => lessonOutlineJob('o', 'O', withCount)).toThrow();
});

test('the code that builds requests can reach nothing but formats', () => {
  const testOnly = ['fixtures.ts', 'samples.ts'];
  const files = readdirSync(__dirname).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !testOnly.includes(file),
  );
  expect(files).toContain('lesson-outline.ts');
  for (const file of files) {
    const code = readFileSync(join(__dirname, file), 'utf8');
    for (const [, from] of code.matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      expect(['./fixtures', './samples'], file).not.toContain(from);
      expect(from, file).toMatch(/^(zod|\.\/[a-z-]+|\.\.\/\.\.\/shared\/(content|draft)-formats)$/);
    }
  }
});
