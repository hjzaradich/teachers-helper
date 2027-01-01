import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { labContentSchema } from '../../shared/content-formats';
import { sampleLab, sampleResult } from './fixtures';
import { RESULT_MAX_BYTES, resultSchema } from './formats';
import { trialRequest } from './trial-request';

const CHECKER = 'skill/teachers-helper/scripts/check_result.py';
const batchId = trialRequest.batchId;
const jobId = trialRequest.jobs[0].id;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'th-check-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function check(result: unknown, request: unknown = trialRequest) {
  const write = (name: string, value: unknown) => {
    const path = join(dir, name);
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
    return path;
  };
  const args = [CHECKER, write('request.json', request), write('result.json', result)];
  const run = spawnSync('python3', args, { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  return { code: run.status, out: run.stdout + run.stderr };
}

/** A request whose one job must return what the given schema says. */
const requestFor = (outputSchema: unknown, outputRules: unknown[] = []) => ({
  ...trialRequest,
  jobs: [{ ...trialRequest.jobs[0], outputSchema, outputRules }],
});

test('a good result passes', () => {
  expect(check(sampleResult(batchId, jobId))).toMatchObject({ code: 0 });
});

test('a job that failed with a reason passes', () => {
  const jobs = [{ id: jobId, status: 'failed', reason: 'The idea is missing.' }];
  expect(check({ ...sampleResult(batchId, jobId), jobs }).code).toBe(0);
});

const good = () => sampleResult(batchId, jobId);
const job = () => ({ id: jobId, status: 'done', note: '', output: sampleLab() });
const envelopes: [string, unknown, string][] = [
  ['another batch', { ...good(), batchId: 'other' }, 'batchId'],
  ['a missing job', { ...good(), jobs: [] }, jobId],
  ['an unknown job', { ...good(), jobs: [job(), { ...job(), id: 'job-9' }] }, 'job-9'],
  ['the same job twice', { ...good(), jobs: [job(), job()] }, 'more than once'],
  ['an unknown status', { ...good(), jobs: [{ ...job(), status: 'ok' }] }, 'status'],
  ['a failed job with no reason', { ...good(), jobs: [{ id: jobId, status: 'failed' }] }, 'reason'],
  ['a done job with no output', { ...good(), jobs: [{ id: jobId, status: 'done' }] }, 'output'],
  ['an extra field', { ...good(), extra: 1 }, 'extra'],
  ['the wrong version', { ...good(), version: 2 }, 'version'],
  ['a list', [], 'object'],
  ['text around the JSON', 'Here you go:\n```json\n{}\n```', 'JSON'],
  ['a number JSON does not have', `{"format": NaN}`, 'JSON'],
  ['a repeated key', `{"format": "a", "format": "b"}`, 'twice'],
  ['a file that is too big', ' '.repeat(RESULT_MAX_BYTES + 1), 'too big'],
  ['very deep nesting', '['.repeat(200_000), ''],
];
test.each(envelopes)('refuses %s', (_name, result, says) => {
  const { code, out } = check(result);
  expect(code).toBe(1);
  expect(out).toContain(says);
  expect(out).not.toContain('Traceback');
});

// The app imports with zod and the skill checks in Python. They must agree, or she would be told a
// result is fine and then see the app refuse it.
const lab = sampleLab();
const full = lab.procedures.full;
const table = lab.dataTables[0];
const outputs: [string, unknown, boolean][] = [
  ['the sample', lab, true],
  ['no equipment', { ...lab, equipment: [] }, true],
  ['a cost', { ...lab, costPerGroup: 1.5 }, true],
  ['spaces around a text of the longest length', { ...lab, title: ` ${'x'.repeat(200)}\n` }, true],
  ['a missing field', { ...lab, hazards: undefined }, false],
  ['a claim that it was checked for safety', { ...lab, verified: true }, false],
  ['a title of spaces', { ...lab, title: ' \u00a0\ufeff' }, false],
  ['a title that is too long', { ...lab, title: 'x'.repeat(201) }, false],
  ['a title of 200 emoji', { ...lab, title: '🧪'.repeat(200) }, true],
  ['a title of 201 emoji', { ...lab, title: '🧪'.repeat(201) }, false],
  ['text for a number', { ...lab, studentsPerGroup: '4' }, false],
  ['true for a number', { ...lab, studentsPerGroup: true }, false],
  ['half a student', { ...lab, studentsPerGroup: 2.5 }, false],
  ['a zero amount', { ...lab, materials: [{ ...lab.materials[0], amount: 0 }] }, false],
  ['a unit the app does not know', { ...lab, materials: [{ ...lab.materials[0], unit: 'ml' }] }, false],
  ['null', null, false],
  ['a missing inquiry level', { ...lab, procedures: { full, questionOnly: full } }, false],
  ['a full procedure with no steps', { ...lab, procedures: { ...lab.procedures, full: { ...full, steps: [] } } }, false],
  ['periods the wrong way round', { ...lab, periods: { min: 2, max: 1 } }, false],
  ['a row with a cell missing', { ...lab, dataTables: [table, { ...table, rows: [['5', ''], ['22']] }] }, false],
];
test.each(outputs)('agrees with the app about %s', (_name, output, ok) => {
  const result = { ...good(), jobs: [{ ...job(), output }] };
  const parsed = JSON.parse(JSON.stringify(result));
  const appSays = resultSchema.safeParse(parsed).success && labContentSchema.safeParse(parsed.jobs[0].output).success;
  expect(appSays).toBe(ok);
  expect(check(result).code).toBe(ok ? 0 : 1);
});

test('a problem is named by where it is', () => {
  const output = { ...lab, materials: [lab.materials[0], { ...lab.materials[0], amount: 'some' }] };
  expect(check({ ...good(), jobs: [{ ...job(), output }] }).out).toContain('materials[1].amount');
});

test('later job types can use choices', () => {
  const schema = {
    type: 'array',
    uniqueItems: true,
    items: { anyOf: [{ type: 'object', properties: { kind: { const: 'text' } }, required: ['kind'] }, { enum: [1, null] }] },
  };
  const code = (output: unknown) => check({ ...good(), jobs: [{ ...job(), output }] }, requestFor(schema)).code;
  expect(code([{ kind: 'text' }, 1, null])).toBe(0);
  expect(code([{ kind: 'other' }])).toBe(1);
  expect(code([true])).toBe(1);
  expect(code([1, 1])).toBe(1);
});

test('a rule the checker does not know stops it, instead of passing', () => {
  const { code, out } = check(good(), requestFor({ type: 'object', properties: { a: { format: 'date' } } }));
  expect(code).toBe(2);
  expect(out).toContain('format');
  expect(check(good(), requestFor({}, [{ kind: 'sorted', path: '' }])).code).toBe(2);
});

test('a batch id that could lead to another folder stops it', () => {
  expect(check(sampleResult('../../x', jobId), { ...trialRequest, batchId: '../../x' }).code).toBe(2);
});

test('a request from a newer app stops it', () => {
  const { code, out } = check(good(), { ...trialRequest, version: 2 });
  expect(code).toBe(2);
  expect(out).toContain('newer');
});
