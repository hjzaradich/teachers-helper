import { expect, it, vi } from 'vitest';
import { RESULT_MAX_BYTES } from '../../../../../main/handoff/formats';
import { pastedResult, readResult } from '../../../../../main/handoff/read-result';
import { MAX_ANSWER_BYTES, textOfAnswer } from './answer-file';

/** What the main process says of a file that was dropped. */
const read = async (...parts: BlobPart[]) => {
  const result = readResult(pastedResult(await textOfAnswer(new Blob(parts))), () => []);
  return result.ok ? 'ok' : result.why;
};
const result = (note: string) =>
  JSON.stringify({ format: 'teachers-helper/result', version: 1, batchId: 'b1', jobs: [{ id: 'j1', status: 'failed', reason: note }] }, null, 2);

it('has the limit of the main process', () => expect(MAX_ANSWER_BYTES).toBe(RESULT_MAX_BYTES));

it('hands over an answer as it is, also with code blocks in its texts or a byte order mark', async () => {
  const text = result('Use\n```\nthis\n```\nand é.');
  expect(await textOfAnswer(new Blob([text]))).toBe(text);
  expect(await read(text)).toBe('ok');
  expect(await read('\uFEFF', text)).toBe('ok');
  expect(await read('Here it is:\n```json\n', text, '\n```\n')).toBe('ok');
});

it('reads no more than it takes to see that a file is too big', async () => {
  const slice = vi.spyOn(Blob.prototype, 'slice');
  // Of two and three bytes for each letter, so that the cut falls inside one.
  for (const letter of ['x', 'é', '€']) expect(await read(letter.repeat(RESULT_MAX_BYTES + 5))).toBe('too-big');
  expect(await read('\uFEFF', 'x'.repeat(RESULT_MAX_BYTES - 2))).toBe('too-big');
  expect(await read(' '.repeat(RESULT_MAX_BYTES))).toBe('not-json');
  expect(slice.mock.calls.every(([from, to]) => from === 0 && to === RESULT_MAX_BYTES + 1)).toBe(true);
});

it('does not guess at bytes that are no text', async () => {
  const [start, end] = result('a|b').split('|') as [string, string];
  expect(await read(start, new Uint8Array([0xff]), end)).toBe('not-json');
});
