import { describe, expect, it } from 'vitest';
import { labDraftInputSchema } from '../../../../../main/handoff/lab-draft';
import { lessonOutlineInputSchema } from '../../../../../main/handoff/lesson-outline';
import { questionSetInputSchema } from '../../../../../main/handoff/question-set';
import { rubricDraftInputSchema } from '../../../../../main/handoff/rubric-draft';
import { slideDeckInputSchema } from '../../../../../main/handoff/slide-deck';
import {
  DIRECTIONS_FILE, EQUIPMENT_LIMITS, FILE_LIMITS, firstProblem, LAB_LIMITS, limitText, MAX_TOPICS, OUTLINE_LIMITS, problemWith, QUESTION_LIMITS,
  RUBRIC_LIMITS, SLIDE_LIMITS, type Limit,
} from './limits';

const input = {
  unit: 'Enzymes', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
  equipment: [] as string[], budgetPerGroup: null, notes: '',
};
const outline = { topic: 'Osmosis', unit: '', classMinutes: 50, days: 1, materials: [] as unknown[], misconceptions: [], notes: '' };
const fits = (patch: object) => labDraftInputSchema.safeParse({ ...input, ...patch }).success;
const fitsOutline = (patch: object) => lessonOutlineInputSchema.safeParse({ ...outline, ...patch }).success;
const questions = { unit: 'Transport', topic: 'Osmosis', hooks: 3, checkIns: 8, notes: '' };
const fitsQuestions = (patch: object) => questionSetInputSchema.safeParse({ ...questions, ...patch }).success;
const segment = { minutes: 5, kind: 'hook', title: 'Eggs', teacherDoes: 'Asks.', studentsDo: 'Talk.', uses: [], checkIns: [] };
const slides = {
  outline: { title: 'Osmosis', topic: 'Osmosis', summary: 'Eggs.', objectives: ['Predict'], days: [{ title: 'Eggs', segments: [segment] }] },
  day: null, maxSlides: null, notes: '',
};
const fitsSlides = (patch: object) => slideDeckInputSchema.safeParse({ ...slides, ...patch }).success;
const rubric = { assignment: 'Cell model', directions: 'Build it.', levelsPerCriterion: 4, totalPoints: null, notes: '' };
const fitsRubric = (patch: object) => rubricDraftInputSchema.safeParse({ ...rubric, ...patch }).success;
const long = (length: number) => 'x'.repeat(length);

describe.each([
  ['lab', LAB_LIMITS, fits],
  ['outline', OUTLINE_LIMITS, fitsOutline],
  ['questions', QUESTION_LIMITS, fitsQuestions],
  ['slides', SLIDE_LIMITS, fitsSlides],
  ['rubric', RUBRIC_LIMITS, fitsRubric],
] as [string, Record<string, Limit>, typeof fits][])('the limits of the %s form', (_, limits, fits) => {
  it.each(Object.entries(limits))('are those of the job: %s', (field, limit) => {
    const step = 'max' in limit || limit.whole ? 1 : 0.01;
    const [edges, beyond] = 'max' in limit
      ? [[long(limit.max)], [long(limit.max + 1)]]
      : [[limit.from, limit.to], [limit.from - step, limit.to + step]];
    for (const value of edges) expect([fits({ [field]: value }), problemWith(String(value), limit)]).toEqual([true, null]);
    for (const value of beyond) expect([fits({ [field]: value }), problemWith(String(value), limit)]).toEqual([false, expect.any(String)]);
    const empty = 'max' in limit ? '' : limit.optional ? null : undefined;
    expect(fits({ [field]: empty })).toBe(problemWith('', limit) === null);
  });
});

describe('the limits of the forms', () => {
  it('cover every field of an outline but the files and the topics, which have their own', () => {
    expect([...Object.keys(OUTLINE_LIMITS), 'materials', 'misconceptions'].sort()).toEqual(Object.keys(lessonOutlineInputSchema.shape).sort());
    const { files, each } = FILE_LIMITS;
    const file = (length = 1) => ({ title: 'Notes.txt', text: long(length), complete: true });
    expect([files, files + 1].map((count) => fitsOutline({ materials: Array(count).fill(file()) }))).toEqual([true, false]);
    expect([MAX_TOPICS, MAX_TOPICS + 1].map((count) => fitsOutline({ misconceptions: Array(count).fill('Osmosis') }))).toEqual([true, false]);
    expect([each, each + 1].map((length) => fitsOutline({ materials: [file(length)] }))).toEqual([true, false]);
  });

  it('cover every field of the questions, and of the slides but what is chosen from a menu', () => {
    expect(Object.keys(QUESTION_LIMITS).sort()).toEqual(Object.keys(questionSetInputSchema.shape).sort());
    expect([...Object.keys(SLIDE_LIMITS), 'outline', 'day'].sort()).toEqual(Object.keys(slideDeckInputSchema.shape).sort());
  });

  it('cover every field of a rubric, and as much of a file as the directions can hold', () => {
    expect(Object.keys(RUBRIC_LIMITS).sort()).toEqual(Object.keys(rubricDraftInputSchema.shape).sort());
    expect(DIRECTIONS_FILE.characters).toBe(RUBRIC_LIMITS.directions.max);
  });

  it('cover every field of a lab but the equipment, which has its own', () => {
    expect([...Object.keys(LAB_LIMITS), 'equipment'].sort()).toEqual(Object.keys(labDraftInputSchema.shape).sort());
    const { things, name } = EQUIPMENT_LIMITS;
    expect([fits({ equipment: Array(things).fill('Tray') }), fits({ equipment: Array(things + 1).fill('Tray') })]).toEqual([true, false]);
    expect([fits({ equipment: [long(name.max)] }), fits({ equipment: [long(name.max + 1)] })]).toEqual([true, false]);
  });
});

it('says the limits and what is wrong in words', () => {
  expect([LAB_LIMITS.idea, LAB_LIMITS.classMinutes, LAB_LIMITS.budgetPerGroup].map(limitText)).toEqual([
    'Up to 2,000 characters.', '10 to 300.', '0 to 1,000.',
  ]);
  expect(problemWith('  ', LAB_LIMITS.idea)).toBe('cannot be empty');
  expect(problemWith(long(2001), LAB_LIMITS.idea)).toBe('is too long. Keep it to 2,000 characters');
  for (const typed of ['', '9', '50.5', 'fifty', '1e2']) {
    expect(problemWith(typed, LAB_LIMITS.classMinutes)).toBe('needs to be a whole number from 10 to 300');
  }
  expect(problemWith('-1', LAB_LIMITS.budgetPerGroup)).toBe('needs to be a number from 0 to 1,000, or empty');
});

it('finds the first field that is not right', () => {
  const limits = { a: { max: 2, needed: true }, b: { from: 1, to: 3, whole: true } };
  expect(firstProblem({ a: 'x', b: '2' }, limits)).toBeNull();
  expect(firstProblem({ a: 'x', b: '4' }, limits)).toMatchObject({ field: 'b' });
  expect(firstProblem({ a: '', b: '4' }, limits)).toMatchObject({ field: 'a' });
});
