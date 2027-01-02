import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SAVE_MS } from '../../../hooks/auto-save';
import { draftSaver } from './draft-saver';

let answers: { resolve(): void; reject(error: Error): void }[];
const save = vi.fn<(edit: unknown) => Promise<void>>(() => new Promise((resolve, reject) => void answers.push({ resolve, reject })));
const onError = vi.fn();
const onLost = vi.fn();
const edit = (content: unknown) => ({ content, leftOut: [] });
const start = () => {
  const saver = draftSaver('d1', save, onError, onLost);
  saver.enter();
  return saver;
};
/** What has become of a promise by now. */
const now = async (promise: Promise<unknown>) => {
  await vi.advanceTimersByTimeAsync(0);
  return Promise.race([promise.then(() => 'done', (error: Error) => error.message), Promise.resolve('waiting')]);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  answers = [];
});
afterEach(() => void vi.useRealTimers());

it('has nothing to wait for before anything is typed', async () => {
  const saver = start();
  expect(saver.isSettled()).toBe(true);
  await saver.settle();
  expect(save).not.toHaveBeenCalled();
});

it('saves after a while, and at once when it is to settle', async () => {
  const saver = start();
  saver.change(edit('a'));
  vi.advanceTimersByTime(SAVE_MS);
  expect(save).toHaveBeenLastCalledWith(edit('a'));
  saver.change(edit('ab'));
  const settled = saver.settle();
  expect(save).toHaveBeenLastCalledWith(edit('ab'));
  answers[0]!.resolve();
  expect(await now(settled)).toBe('waiting');
  expect(saver.isSettled()).toBe(false);
  answers[1]!.resolve();
  await settled;
  expect(saver.isSettled()).toBe(true);
});

it('does not settle on a save that failed, and tries it again the next time', async () => {
  const saver = start();
  saver.change(edit('a'));
  vi.advanceTimersByTime(SAVE_MS);
  const first = saver.settle(); // the save is on its way already
  answers[0]!.reject(new Error('No.'));
  await expect(first).rejects.toThrow('No.');
  expect(saver.isSettled()).toBe(false);
  expect(onError).toHaveBeenLastCalledWith('No.');
  const second = saver.settle();
  expect(save).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenLastCalledWith(edit('a'));
  answers[1]!.resolve();
  await second;
  expect(onError).toHaveBeenLastCalledWith(null);
});

it('does not mind an older save that failed, and waits for what is typed meanwhile', async () => {
  const saver = start();
  saver.change(edit('a'));
  saver.flush();
  saver.change(edit('ab'));
  const settled = saver.settle();
  answers[0]!.reject(new Error('No.'));
  saver.change(edit('abc'));
  answers[1]!.resolve();
  expect(await now(settled)).toBe('waiting');
  expect(save).toHaveBeenLastCalledWith(edit('abc'));
  answers[2]!.resolve();
  await settled;
  expect(onError).not.toHaveBeenCalledWith('No.');
});

it('sends what is left when the page goes, and says so if that is lost', async () => {
  const saver = start();
  saver.change(edit('a'));
  saver.leave();
  expect(save).toHaveBeenCalledOnce();
  answers[0]!.reject(new Error('Locked.'));
  await vi.advanceTimersByTimeAsync(0);
  expect(onLost).toHaveBeenCalledWith('Locked.');
});
