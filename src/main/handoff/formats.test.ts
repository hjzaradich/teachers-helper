import { expect, test } from 'vitest';
import { sampleResult } from './fixtures';
import { requestSchema, resultSchema } from './formats';
import { trialRequest } from './trial-request';

test('the sample request in the trial kit is the one this code makes', async () => {
  const text = `${JSON.stringify(trialRequest, null, 2)}\n`;
  // After a wanted change, `npx vitest run src/main/handoff -u` rewrites the file.
  await expect(text).toMatchFileSnapshot(
    `../../../trial-kit/Claude hand-off/requests/${trialRequest.batchId}/request.json`,
  );
});

test('the sample request meets the request format', () => {
  expect(requestSchema.parse(trialRequest)).toEqual(trialRequest);
});

test.each(['../escape', 'a/b', 'UPPER', '', '-leading', 'a'.repeat(65)])(
  'a batch id that is not safe as a file name is refused: %j',
  (batchId) => {
    expect(requestSchema.safeParse({ ...trialRequest, batchId }).success).toBe(false);
  },
);

test('two jobs in a request cannot share an id', () => {
  const [job] = trialRequest.jobs;
  expect(requestSchema.safeParse({ ...trialRequest, jobs: [job, job] }).success).toBe(false);
});

test.each(['../x.pdf', '/etc/passwd', 'files/../../x', 'files\\x', 'x.pdf', 'files/..', 'files/a\nb'])(
  'an attachment outside the batch folder’s files is refused: %j',
  (path) => {
    const jobs = [{ ...trialRequest.jobs[0], attachments: [path] }];
    expect(requestSchema.safeParse({ ...trialRequest, jobs }).success).toBe(false);
  },
);

test('a result holds finished and failed jobs, and nothing unknown', () => {
  const result = sampleResult('b', 'job-1');
  expect(resultSchema.safeParse(result).success).toBe(true);
  const failed = { id: 'job-2', status: 'failed', reason: 'The attached file is empty.' };
  expect(resultSchema.safeParse({ ...result, jobs: [...result.jobs, failed] }).success).toBe(true);
  expect(resultSchema.safeParse({ ...result, run: 'rm' }).success).toBe(false);
  expect(resultSchema.safeParse({ ...result, version: 2 }).success).toBe(false);
});
