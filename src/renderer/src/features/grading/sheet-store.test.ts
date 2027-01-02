import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ScoreSheet } from '../../../../shared/contract/grading';
import { SheetStore } from './sheet-store';

const empty = (): ScoreSheet => ({
  assignmentId: 'a',
  classId: 'c',
  title: 'T',
  className: 'C',
  practice: true,
  final: false,
  rubric: { id: 'r', title: 'R', draft: false, criteria: [{ id: 'x', name: 'X', weight: 1, levels: [2, 1].map((p) => ({ id: `x${p}`, points: p, description: '' })) }] },
  entries: [{ student: { id: 'ada', code: 'A', name: 'Ada Test', preferredName: '', practice: true }, status: 'open', late: false, levels: {}, comments: [], percent: null }],
});

interface Call {
  channel: string;
  payload: Record<string, unknown>;
  answer(value?: unknown): Promise<void>;
  fail(message: string): Promise<void>;
}

/** Every call waits until the test answers it. */
function port() {
  const calls: Call[] = [];
  const invoke = (channel: string, payload: unknown) =>
    new Promise((resolve, reject) => {
      const settle = async () => void (await vi.advanceTimersByTimeAsync(0));
      calls.push({
        channel,
        payload: payload as Record<string, unknown>,
        answer: (value) => (resolve(value), settle()),
        fail: (message) => (reject(new Error(message)), settle()),
      });
    });
  const of = (channel: string) => calls.filter((call) => call.channel === channel);
  return { invoke: invoke as never, of };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function opened() {
  const p = port();
  const lost = vi.fn();
  const store = new SheetStore('a', 'c', p.invoke, lost);
  store.open();
  await p.of('scores:get')[0]!.answer(empty());
  return { p, store, lost, entry: () => store.view().sheet!.entries[0]! };
}
const failures = (store: SheetStore) => store.view().failed.map(({ say }) => say('Ada Test'));
const level = (levelId: string | null) => ({ kind: 'level', studentId: 'ada', criterionId: 'x', levelId }) as const;

it('shows a choice at once, and an older answer does not take it back', async () => {
  const { p, store, entry } = await opened();
  store.refresh();
  store.change(level('x2'));
  store.change(level('x1'));
  expect(entry().levels).toEqual({ x: 'x1' });
  await p.of('scores:get')[1]!.answer(empty());
  expect(entry().levels).toEqual({ x: 'x1' });
  await p.of('scores:setLevel')[0]!.answer();
  expect(entry().levels).toEqual({ x: 'x1' });
  await p.of('scores:setLevel')[1]!.answer();
  expect(entry()).toMatchObject({ levels: { x: 'x1' }, status: 'scored', percent: 50 });
});

it('puts a choice back, with a sentence, if it cannot be saved', async () => {
  const { p, store, entry, lost } = await opened();
  store.change(level('x2'));
  await p.of('scores:setLevel')[0]!.fail('The disk is full.');
  expect(entry().levels).toEqual({});
  const sentence = 'The change for Ada Test was not saved. The disk is full.';
  expect(failures(store)).toEqual([sentence]);
  expect(lost).not.toHaveBeenCalled();
  // Saving something else does not take the sentence away. Saving the same thing does.
  store.change({ kind: 'late', studentId: 'ada', late: true });
  await p.of('scores:setLate')[0]!.answer();
  expect(failures(store)).toEqual([sentence]);
  store.change(level('x2'));
  expect(failures(store)).toEqual([sentence]);
  await p.of('scores:setLevel')[1]!.answer();
  expect(failures(store)).toEqual([]);

  store.change(level('x1'));
  await p.of('scores:setLevel')[2]!.fail('No.');
  store.dismiss(store.view().failed[0]!.key);
  expect(failures(store)).toEqual([]);

  store.change(level('x1'));
  store.close();
  await p.of('scores:setLevel')[3]!.fail('Locked.');
  const [student, say] = lost.mock.calls[0]!;
  expect(student).toMatchObject({ id: 'ada', code: 'A' });
  expect(say('Ada Test')).toBe('The change for Ada Test was not saved. Locked.');
});

const saves = (p: ReturnType<typeof port>) => p.of('scores:saveComment');

it('makes one comment however fast she types, and later saves wait for its id', async () => {
  const { p, store } = await opened();
  const key = store.addComment('ada', 'x');
  expect(saves(p)).toHaveLength(0);
  store.type(key, 'G');
  await vi.advanceTimersByTimeAsync(800);
  store.type(key, 'Good');
  store.flush();
  store.type(key, 'Good work');
  await vi.advanceTimersByTimeAsync(800);
  expect(saves(p).map((c) => c.payload.id)).toEqual([null]);
  await saves(p)[0]!.answer({ id: 'u1' });
  await saves(p)[1]!.answer({ id: 'u1' });
  await saves(p)[2]!.answer({ id: 'u1' });
  expect(saves(p).map((c) => [c.payload.id, c.payload.text])).toEqual([[null, 'G'], ['u1', 'Good'], ['u1', 'Good work']]);
  expect(store.view().comments).toMatchObject([{ id: 'u1', text: 'Good work' }]);
});

it('does not show a new comment twice when the sheet is read before its id is back', async () => {
  const { p, store } = await opened();
  store.addComment('ada', null, { commentId: 'b', text: 'Add a control.' });
  expect(saves(p)[0]!.payload).toMatchObject({ id: null, commentId: 'b', text: 'Add a control.' });
  const stored = empty();
  stored.entries[0]!.comments = [{ id: 'u1', criterionId: null, commentId: 'b', kind: 'next-step', topic: 'Controls', text: 'Add a control.' }];
  store.refresh();
  await p.of('scores:get')[1]!.answer(stored);
  expect(store.view().comments).toHaveLength(1);
  await saves(p)[0]!.answer({ id: 'u1' });
  // The screen reads again when told that the comments changed.
  store.refresh();
  await p.of('scores:get')[2]!.answer(stored);
  expect(store.view().comments).toMatchObject([{ id: 'u1', kind: 'next-step', topic: 'Controls' }]);
});

it('deletes an emptied comment, and starts another row if she types again', async () => {
  const { p, store } = await opened();
  const key = store.addComment('ada', null);
  store.type(key, 'Good');
  store.flush();
  await saves(p)[0]!.answer({ id: 'u1' });
  store.type(key, '');
  store.flush();
  await saves(p)[1]!.answer({ id: 'u1' });
  store.type(key, 'Again');
  store.flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(saves(p)[2]!.payload.id).toBeNull();
});

it('keeps the words of a comment that cannot be saved, and tries again', async () => {
  const { p, store } = await opened();
  const key = store.addComment('ada', null);
  store.type(key, 'Good');
  store.flush();
  await saves(p)[0]!.fail('The disk is full.');
  expect(store.view().comments).toMatchObject([{ text: 'Good', error: 'The disk is full.' }]);
  store.flush();
  await vi.advanceTimersByTimeAsync(0);
  await saves(p)[1]!.answer({ id: 'u1' });
  expect(store.view().comments).toMatchObject([{ id: 'u1', error: null }]);
});

it('deletes a comment after what is on its way, and brings it back if that fails', async () => {
  const { p, store } = await opened();
  const key = store.addComment('ada', null);
  store.type(key, 'Good');
  store.flush();
  store.deleteComment(key);
  expect(store.view().comments).toEqual([]);
  expect(p.of('scores:deleteComment')).toHaveLength(0);
  await saves(p)[0]!.answer({ id: 'u1' });
  expect(p.of('scores:deleteComment')[0]!.payload).toEqual({ id: 'u1' });
  await p.of('scores:deleteComment')[0]!.fail('No.');
  expect(store.view().comments).toMatchObject([{ id: 'u1', text: 'Good' }]);
  expect(failures(store)).toEqual([expect.stringContaining('was not deleted')]);
});

it('shows an emptied comment again, and says so, if it cannot be deleted', async () => {
  const { p, store } = await opened();
  const key = store.addComment('ada', null);
  store.type(key, 'Good');
  store.flush();
  await saves(p)[0]!.answer({ id: 'u1' });
  store.type(key, '');
  store.leaveComment(key);
  expect(store.view().comments).toEqual([]);
  await saves(p)[1]!.fail('The disk is full.');
  expect(store.view().comments).toMatchObject([{ id: 'u1', text: '', error: 'The disk is full.' }]);
  expect(failures(store)).toEqual(['The emptied comment for Ada Test is not deleted yet. The disk is full.']);
  store.flush();
  await vi.advanceTimersByTimeAsync(0);
  await saves(p)[2]!.answer({ id: 'u1' });
  expect(store.view().comments).toEqual([]);
  expect(failures(store)).toEqual([]);
});

const finals = (p: ReturnType<typeof port>) => p.of('scores:setFinal');

it('names the student only where the sentence is shown', async () => {
  const { p, store } = await opened();
  store.change(level('x2'));
  await p.of('scores:setLevel')[0]!.fail('No.');
  const [failure] = store.view().failed;
  expect(failure!.studentId).toBe('ada');
  expect(failure!.say('A')).toBe('The change for A was not saved. No.');
});

it('asks for Final only after what is typed and on its way is stored', async () => {
  const { p, store } = await opened();
  const key = store.addComment('ada', null);
  store.type(key, 'Good');
  store.change(level('x2'));
  const asked = store.markFinal();
  expect(store.view().locked).toBe(true);
  expect(saves(p)[0]!.payload.text).toBe('Good');
  expect(finals(p)).toHaveLength(0);
  await p.of('scores:setLevel')[0]!.answer();
  expect(finals(p)).toHaveLength(0);
  await saves(p)[0]!.answer({ id: 'u1' });
  expect(finals(p)[0]!.payload).toEqual({ assignmentId: 'a', classId: 'c', final: true });
  await finals(p)[0]!.answer();
  expect(await asked).toBeNull();
  expect(store.view().sheet!.final).toBe(true);

  // Nothing changes while it is final.
  store.change(level('x1'));
  store.addComment('ada', 'x', { commentId: 'b', text: 'No' });
  store.deleteComment(key);
  await vi.advanceTimersByTimeAsync(800);
  expect(p.of('scores:setLevel')).toHaveLength(1);
  expect(saves(p)).toHaveLength(1);
  expect(store.view().comments).toMatchObject([{ text: 'Good' }]);

  const reopened = store.reopen();
  await finals(p)[1]!.answer();
  await reopened;
  expect(finals(p)[1]!.payload.final).toBe(false);
  expect(store.view().locked).toBe(false);
});

it('does not ask for Final if a write fails, and says why', async () => {
  const { p, store } = await opened();
  store.change(level('x2'));
  const first = store.markFinal();
  await p.of('scores:setLevel')[0]!.fail('The disk is full.');
  expect((await first)!.say('A')).toBe('Not marked as final. The change for A was not saved. The disk is full.');

  const key = store.addComment('ada', null);
  store.type(key, 'Good');
  const second = store.markFinal();
  await saves(p)[0]!.fail('Still full.');
  expect((await second)!.say('A')).toBe('Not marked as final. A comment for A was not saved. Still full.');

  // A comment that failed before is tried again first.
  const third = store.markFinal();
  await saves(p)[1]!.answer({ id: 'u1' });
  expect(finals(p)).toHaveLength(1);
  await finals(p)[0]!.fail('2 students are still to score.');
  expect((await third)!.say('A')).toBe('2 students are still to score.');
  expect(store.view().locked).toBe(false);
});
