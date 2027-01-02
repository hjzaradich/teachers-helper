import { expect, it } from 'vitest';
import type { Tone } from '../people/types';
import { draftSheet, type SheetEvidence } from './draft';

type Note = SheetEvidence['notes'][number];
type Comment = SheetEvidence['comments'][number];
type Result = SheetEvidence['results'][number];

const nothing: SheetEvidence = { notes: [], comments: [], results: [], samples: [] };

const tags: Record<Tone, string> = { positive: 'Praise', neutral: 'Participation', corrective: 'Concern' };
const note = (text: string, tone: Tone | null, day = '2027-01-08'): Note => ({ text, day, tagName: tone && tags[tone], tone });
const pos = (text: string, day = '2027-01-08') => note(text, 'positive', day);
const comment = (text: string, more: Partial<Comment> = {}): Comment => ({
  text,
  topic: null,
  kind: 'praise',
  assignment: 'Enzyme lab report',
  day: '2027-01-08',
  final: true,
  ...more,
});
const praise = comment;
const next = (topic: string | null, text: string, day = '2027-01-08', more: Partial<Comment> = {}) =>
  comment(text, { topic, day, kind: 'next-step', ...more });
const result = (assignment: string, percent: number | null, more: Partial<Result> = {}): Result => ({
  assignmentId: `id ${assignment}`,
  assignment,
  day: '2026-12-01',
  final: true,
  status: 'scored',
  percent,
  ...more,
});
const missing = (assignment: string, more: Partial<Result> = {}) => result(assignment, null, { status: 'missing', ...more });

const strengths = (evidence: Partial<SheetEvidence>) => draftSheet({ ...nothing, ...evidence }).strengths.map((line) => line.text);

it('never uses a Concern note, an untagged one or a draft', () => {
  const sheet = draftSheet({ ...nothing, notes: [note('Off task again', 'corrective'), note('Sat by the window', null), note('Wrote a lab', 'neutral')], comments: [praise('Clear graph', { final: false })] });
  expect(sheet).toEqual({ strengths: [], trend: [], missing: [], sampleIds: [], goal: null });
});

it('mixes notes and comments, newest first, and says where each came from', () => {
  const sheet = draftSheet({ ...nothing, notes: [pos('Helped a table', '2027-01-08'), pos('Asked why', '2027-01-07'), pos('Cleaned up', '2027-01-06')], comments: [praise('Clear graph', { topic: 'Graph', day: '2026-12-01' })] });
  expect(sheet.strengths).toEqual([{ text: 'Helped a table', sources: ['Praise note, Jan 8'] }, { text: 'Asked why', sources: ['Praise note, Jan 7'] }, { text: 'Clear graph', sources: ['Comment on Enzyme lab report, Dec 1'] }]);
});

it('keeps a note when the comments are all newer', () => {
  const comments = ['A', 'B', 'C'].map((text) => praise(text, { day: '2027-01-08' }));
  expect(strengths({ comments, notes: [pos('Older note', '2026-09-01'), pos('Oldest note', '2026-08-01')] })).toEqual(['A', 'B', 'Older note']);
});

it('sorts by day, whatever order the evidence comes in', () =>
  expect(strengths({ notes: [pos('Oct', '2026-10-01'), pos('Jan', '2027-01-02'), pos('Nov', '2026-11-01'), pos('Dec', '2026-12-01')] })).toEqual(['Jan', 'Dec', 'Nov']));

it('says no topic or text twice', () => {
  const comments = [
    praise('Neat axes', { topic: 'Graph', day: '2027-01-05' }),
    praise('Labels on the graph', { topic: 'Graph', day: '2027-01-04' }),
    praise('helped a table ', { day: '2027-01-03' }),
    praise('Good question', { day: '2027-01-02' }),
    praise('Careful work', { day: '2027-01-01' }),
  ];
  expect(strengths({ comments, notes: [pos('Helped a table', '2027-01-08')] })).toEqual(['Helped a table', 'Neat axes', 'Good question']);
});

it('finds another comment when the newest one repeats the note', () =>
  expect(strengths({ notes: [pos('Clear graph', '2027-01-08'), pos('B', '2027-01-07'), pos('C', '2027-01-06')], comments: [praise('Clear graph', { day: '2027-01-05' }), praise('D', { day: '2027-01-01' })] })).toEqual(['Clear graph', 'B', 'D']));

it('takes praise only as a strength, and no empty text', () =>
  expect(strengths({ notes: [pos('  ')], comments: [next('Units', 'Add units'), comment('Mixed up', { kind: 'misconception' }), comment('No kind', { kind: null })] })).toEqual([]));

it('names the note by its tag', () =>
  expect(draftSheet({ ...nothing, notes: [{ text: 'Set up the scope', day: '2026-09-30', tagName: 'Lab skills', tone: 'positive' }] }).strengths[0]!.sources).toEqual(['Lab skills note, Sep 30']));

it('cuts a long text after a sentence', () => {
  const first = `${'a'.repeat(200)}.`;
  expect(strengths({ notes: [pos(`${first} ${'b'.repeat(200)}.`)] })).toEqual([first]);
});

it('cuts a long text with no sentence end after a word', () => {
  const [text] = strengths({ notes: [pos('word '.repeat(80))] });
  // 60 words are 299 characters, and the mark makes 300.
  expect(text).toBe(`${'word '.repeat(60).trim()}…`);
  expect(text).toHaveLength(300);
});

it('cuts one very long word where it must', () => expect(strengths({ notes: [pos('x'.repeat(400))] })).toEqual([`${'x'.repeat(299)}…`]));

it('leaves 300 characters alone, and does not take a decimal for a sentence end', () => {
  const full = 'y'.repeat(300);
  expect(strengths({ notes: [pos(full)] })).toEqual([full]);
  const [text] = strengths({ notes: [pos(`Measured 3.5 mL ${'and again '.repeat(40)}`)] });
  expect(text!.startsWith('Measured 3.5 mL and')).toBe(true);
  expect(text!.endsWith('…')).toBe(true);
});

it('takes the goal from what comes up most', () => expect(draftSheet({ ...nothing, comments: [next('Units', 'Add units', '2027-01-08'), next('Evidence', 'Quote a number', '2026-11-02'), next('Evidence', 'Use your data', '2026-12-01')] }).goal).toEqual({ text: 'Use your data', sources: ['Comment on Enzyme lab report, Dec 1', 'Comment on Enzyme lab report, Nov 2'] }));

it('gives a tie to the newest topic', () => {
  const comments = [next('Units', 'Add units', '2026-11-01'), next('Evidence', 'Use your data', '2026-12-01')];
  expect(draftSheet({ ...nothing, comments }).goal!.text).toBe('Use your data');
  expect(draftSheet({ ...nothing, comments: [...comments].reverse() }).goal!.text).toBe('Use your data');
});

it('counts misconceptions with next steps, and no praise, draft or comment without a topic', () => {
  const comments = [
    next('Osmosis', 'Water moves, not salt', '2026-10-01', { kind: 'misconception' }),
    next('Osmosis', 'Say which side', '2026-10-02'),
    next('Units', 'Add units', '2027-01-08'),
    next('Units', 'Units again', '2027-01-08', { final: false }),
    praise('Good units', { topic: 'Units' }),
    next(null, 'See me'),
    next(null, 'See me again'),
  ];
  expect(draftSheet({ ...nothing, comments }).goal!.text).toBe('Say which side');
  expect(draftSheet({ ...nothing, comments: [next(null, 'See me')] }).goal).toBeNull();
});

it('cuts a goal to the 400 characters she may write', () => {
  const [goal, strength] = ['g', 's'].map((letter) => letter.repeat(500));
  expect(draftSheet({ ...nothing, comments: [next('Units', goal!)], notes: [pos(strength!)] }).goal!.text).toBe(`${'g'.repeat(399)}…`);
});

it('leaves a gap for missing work and lists it', () => { const sheet = draftSheet({ ...nothing, results: [result('A', 80), missing('B'), result('C', 90)] }); expect(sheet.trend.map((t) => t.percent)).toEqual([80, 90]); expect(sheet.missing.map((m) => m.title)).toEqual(['B']); });

it('charts the last 12 final scores, oldest first', () => {
  const results = Array.from({ length: 14 }, (_, i) => result(`A${i}`, i, { day: `2026-09-${String(i + 1).padStart(2, '0')}` })).reverse();
  const { trend } = draftSheet({ ...nothing, results });
  expect(trend.map((t) => t.percent)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  expect(trend[0]).toEqual({ assignmentId: 'id A2', title: 'A2', day: '2026-09-03', percent: 2 });
});

it('charts a zero, and nothing excused, open or not final', () => {
  const results = [
    result('Zero', 0),
    result('Excused', 70, { status: 'excused' }),
    result('Open', 70, { status: 'open' }),
    result('Draft', 70, { final: false }),
    result('No percent', null),
    missing('Draft missing', { final: false }),
    missing('Later', { day: '2027-01-05' }),
    missing('Earlier', { day: '2026-10-05' }),
  ];
  const sheet = draftSheet({ ...nothing, results });
  expect(sheet.trend.map((t) => t.title)).toEqual(['Zero']);
  expect(sheet.missing).toEqual([{ assignmentId: 'id Earlier', title: 'Earlier', day: '2026-10-05' }, { assignmentId: 'id Later', title: 'Later', day: '2027-01-05' }]);
});

it('takes the newest two samples', () => {
  const samples = [{ id: 'old', day: '2026-09-01' }, { id: 'new', day: '2027-01-02' }, { id: 'mid', day: '2026-12-01' }];
  expect(draftSheet({ ...nothing, samples }).sampleIds).toEqual(['new', 'mid']);
});

it('does not reorder what it was given', () => {
  const samples = [{ id: 'old', day: '2026-09-01' }, { id: 'new', day: '2027-01-02' }];
  draftSheet({ ...nothing, samples });
  expect(samples.map((s) => s.id)).toEqual(['old', 'new']);
});

it('puts a note of several lines on one', () =>
  expect(strengths({ notes: [pos('Asked why.\n\nThen tried it.')] })).toEqual(['Asked why. Then tried it.']));
