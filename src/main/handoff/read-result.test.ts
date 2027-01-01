import { describe, expect, it } from 'vitest';
import { sampleLab, sampleResult } from './fixtures';
import { RESULT_MAX_BYTES, type HandoffJob } from './formats';
import { labDraftJob } from './lab-draft';
import { pastedResult, readResult } from './read-result';
import { rubricDraftJob } from './rubric-draft';
import { sampleAnswer, sampleRequests } from './samples';
import { trialRequest } from './trial-request';

const labJob = labDraftJob('lab-1', 'Lab: enzymes', {
  unit: 'Enzymes',
  idea: 'Foam at three temperatures',
  classMinutes: 50,
  periods: 1,
  groupsPerSection: 8,
  studentsPerGroup: 4,
  equipment: [],
  budgetPerGroup: null,
  notes: '',
});
const rubricJob = rubricDraftJob('rubric-1', 'Rubric: model', {
  assignment: 'Model',
  directions: 'Build a model.',
  levelsPerCriterion: 4,
  totalPoints: null,
  notes: '',
});
const jobs = (id: string) => (id === 'b' ? [labJob, rubricJob] : null);
const done = (job: { id: string }, output: unknown) => ({ id: job.id, status: 'done', note: '', output });
const good = sampleResult('b', labJob.id);
const bytes = (value: unknown) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const withJobs = (...list: unknown[]) => bytes({ ...good, jobs: list });
/** The text of a result whose lab output is the given JSON text. */
const outputText = (output: string) =>
  `{"format":"teachers-helper/result","version":1,"batchId":"b","jobs":[{"id":"lab-1","status":"done","note":"","output":${output}}]}`;

describe('the answers', () => {
  it('reads a good answer through the schema of its job', () => {
    const output = { ...sampleLab(), title: '  Foam  ' };
    expect(readResult(withJobs({ ...done(labJob, output), note: ' Try it first. ' }), jobs)).toEqual({
      ok: true,
      batchId: 'b',
      answers: [{ jobId: labJob.id, state: 'done', note: 'Try it first.', content: { ...sampleLab(), title: 'Foam' } }],
      unanswered: [rubricJob.id],
    });
  });

  it('keeps the good answer when the other does not fit', () => {
    const read = readResult(withJobs(done(labJob, sampleLab()), done(rubricJob, { title: 'x' })), jobs);
    expect(read).toMatchObject({ ok: true, answers: [{ state: 'done' }, { jobId: rubricJob.id, state: 'unusable' }], unanswered: [] });
  });

  it('gives the reason of a job Claude could not do', () => {
    const failed = { id: rubricJob.id, status: 'failed', reason: 'The file is empty.' };
    expect(readResult(withJobs(failed), jobs)).toMatchObject({
      answers: [{ jobId: rubricJob.id, state: 'failed', reason: 'The file is empty.' }],
      unanswered: [labJob.id],
    });
  });

  it('leaves out a job that was never sent, and names one that is not answered', () => {
    const read = readResult(withJobs(done({ id: 'other' }, {})), jobs);
    expect(read).toMatchObject({ ok: true, answers: [], unanswered: [labJob.id, rubricJob.id] });
  });

  it('calls a job of a type this app does not have unusable', () => {
    const odd: HandoffJob[] = [{ ...labJob, type: 'constructor' }];
    expect(readResult(withJobs(done(labJob, sampleLab())), () => odd)).toMatchObject({ answers: [{ state: 'unusable' }] });
  });

  it.each(Object.entries(sampleRequests()))('reads what Claude answered for the %s sample', (name, request) => {
    const read = readResult(bytes(sampleAnswer(name)), () => request.jobs);
    expect(read).toMatchObject({ ok: true, answers: [{ state: 'done' }], unanswered: [] });
  });

  it('reads a lab for the trial request, which has no sample folder', () => {
    const result = sampleResult(trialRequest.batchId, trialRequest.jobs[0].id);
    expect(readResult(bytes(result), () => trialRequest.jobs)).toMatchObject({ ok: true, answers: [{ state: 'done' }] });
  });
});

describe('a file that cannot be used', () => {
  it.each([
    ['', 'not-json'],
    ['[', 'not-json'],
    ['null', 'not-a-result'],
    ['[]', 'not-a-result'],
    ['{}', 'not-a-result'],
    ['{"format":"other","version":2}', 'not-a-result'],
    ['{"format":"teachers-helper/result","version":"2"}', 'not-a-result'],
    ['{"format":"teachers-helper/result","version":2}', 'newer'],
  ])('%s', (text, why) => expect(readResult(bytes(text), jobs)).toEqual({ ok: false, why }));

  it('is from a batch this app did not send', () => {
    expect(readResult(bytes({ ...good, batchId: 'other' }), jobs)).toEqual({ ok: false, why: 'unknown-batch' });
  });

  it('never looks up a batch id that could lead to another folder', () => {
    const asked: string[] = [];
    const read = readResult(bytes({ ...good, batchId: '../b' }), (id) => (asked.push(id), null));
    expect(read).toEqual({ ok: false, why: 'not-a-result' });
    expect(asked).toEqual([]);
  });

  it('answers one job twice, so neither answer is picked', () => {
    const twice = withJobs(done(labJob, sampleLab()), done(labJob, sampleLab()));
    expect(readResult(twice, jobs)).toEqual({ ok: false, why: 'not-a-result' });
  });

  it('is not UTF-8', () => {
    const latin1 = Uint8Array.from(Buffer.from(JSON.stringify({ ...good, jobs: [done(labJob, 'é')] }), 'latin1'));
    expect(readResult(latin1, jobs)).toEqual({ ok: false, why: 'not-json' });
  });

  it('is read up to the size limit and not one byte past it', () => {
    const text = JSON.stringify(good);
    const padded = (length: number) => bytes(text + ' '.repeat(length - bytes(text).length));
    expect(readResult(padded(RESULT_MAX_BYTES), jobs)).toMatchObject({ ok: true });
    expect(readResult(padded(RESULT_MAX_BYTES + 1), jobs)).toEqual({ ok: false, why: 'too-big' });
    // The size is looked at first, so bytes that are not text at all are only "too big".
    expect(readResult(new Uint8Array(RESULT_MAX_BYTES + 1).fill(0xff), jobs)).toEqual({ ok: false, why: 'too-big' });
  });

  it('starts with a byte order mark, and is read all the same', () => {
    expect(readResult(bytes('\ufeff' + JSON.stringify(good)), jobs)).toMatchObject({ ok: true });
  });
});

describe('a hostile file', () => {
  const deep = (open: string, close: string) => open.repeat(200_000) + close.repeat(200_000);

  it.each([
    ['lists', deep('[', ']')],
    ['objects', '{"a":'.repeat(100_000) + '1' + '}'.repeat(100_000)],
  ])('spoils only its own answer with very deep %s in an output', (_name, output) => {
    const other = `,{"id":"rubric-1","status":"failed","reason":"No."}]}`;
    const text = outputText(output).replace(/\]\}$/, other);
    expect(readResult(bytes(text), jobs)).toMatchObject({
      answers: [{ state: 'unusable' }, { state: 'failed' }],
    });
  });

  it('does not throw for deep nesting anywhere else, or a huge list', () => {
    for (const text of [
      deep('[', ']'),
      `{"format":"teachers-helper/result","version":1,"batchId":"b","jobs":${deep('[', ']')}}`,
      `{"format":"teachers-helper/result","version":1,"batchId":"b","jobs":[${'{},'.repeat(300_000)}{}]}`,
    ]) {
      expect(readResult(bytes(text), jobs)).toEqual({ ok: false, why: 'not-a-result' });
    }
  });

  it('cannot put a __proto__ key in the envelope', () => {
    const text = JSON.stringify(good).replace('{', '{"__proto__":{"x":1},');
    expect(readResult(bytes(text), jobs)).toEqual({ ok: false, why: 'not-a-result' });
    const inJob = JSON.stringify(good).replace('"jobs":[{', '"jobs":[{"__proto__":{"x":1},');
    expect(readResult(bytes(inJob), jobs)).toEqual({ ok: false, why: 'not-a-result' });
  });

  it('cannot put a __proto__ key in a draft', () => {
    const output = JSON.stringify(sampleLab()).replace('{', '{"__proto__":{"verified":true},');
    const read = readResult(bytes(outputText(output)), jobs);
    expect(read).toMatchObject({ answers: [{ state: 'done' }] });
    const [answer] = read.ok ? read.answers : [];
    const content = (answer as { content: object }).content;
    expect(Object.keys(content)).not.toContain('__proto__');
    expect(Object.getPrototypeOf(content)).toBe(Object.prototype);
    expect('verified' in content).toBe(false);
  });
});

describe('what she pasted from a chat', () => {
  const json = JSON.stringify(good, null, 2);
  const read = (text: string) => readResult(pastedResult(text), jobs);

  it.each([
    ['the text alone', json],
    ['a code block with words around it', 'Here it is:\n```json\n' + json + '\n```\nEnjoy!'],
    ['a block with no language, and Windows line ends', 'Here:\r\n```\r\n' + json.replaceAll('\n', '\r\n') + '\r\n```'],
    ['an indented block of four backticks', '  ````json\n' + json + '\n  ````'],
  ])('reads %s', (_name, text) => expect(read(text)).toMatchObject({ ok: true }));

  it('keeps backticks inside a bare result', () => {
    const text = JSON.stringify({ ...good, jobs: [{ ...good.jobs[0], note: 'Use ```code``` marks.' }] });
    expect(read(text)).toMatchObject({ answers: [{ note: 'Use ```code``` marks.' }] });
  });

  it.each([
    ['nothing', ''],
    ['words and no block', 'I could not do it.'],
    ['two blocks', '```json\n' + json + '\n```\nor\n```json\n' + json + '\n```'],
    ['a block that is not closed', 'Here:\n```json\n' + json],
    ['a second block that is not closed', '```json\n' + json + '\n```\n```'],
  ])('does not guess from %s', (_name, text) => expect(read(text)).toEqual({ ok: false, why: 'not-json' }));
});
