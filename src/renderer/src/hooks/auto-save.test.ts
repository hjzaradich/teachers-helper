import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autoSaver, SAVE_MS } from './auto-save';

let saved: string[];
let errors: (string | null)[];
let refuse: string | null;
const save = vi.fn(async (text: string) => {
  if (refuse) throw new Error(refuse);
  saved.push(text);
});
const make = () => autoSaver((message) => errors.push(message));

beforeEach(() => {
  vi.useFakeTimers();
  saved = [];
  errors = [];
  refuse = null;
  save.mockClear();
});
afterEach(() => vi.useRealTimers());

const wait = (ms = SAVE_MS) => vi.advanceTimersByTimeAsync(ms);

describe('autoSaver', () => {
  it('saves 800 ms after the first unsaved letter, not after the last', async () => {
    const saver = make();
    saver.change('a', save);
    await wait(500);
    saver.change('ab', save);
    await wait(299);
    expect(saved).toEqual([]);
    await wait(1);
    expect(saved).toEqual(['ab']);
    saver.change('abc', save);
    await wait();
    expect(saved).toEqual(['ab', 'abc']);
  });

  it('saves at once when flushed, as when the field is left or goes off the page, and only what is new', async () => {
    const saver = make();
    saver.flush();
    saver.change('a', save);
    saver.flush();
    saver.flush();
    await wait(5000);
    expect(saved).toEqual(['a']);
  });

  it('sends saves in the order typed, without waiting for one to finish', () => {
    const sent: string[] = [];
    const never = (text: string) => (sent.push(text), new Promise<never>(() => {}));
    const saver = make();
    saver.change('one', never);
    saver.flush();
    saver.change('two', never);
    saver.flush();
    expect(sent).toEqual(['one', 'two']);
  });

  it('sends what is unsaved to where it was typed', async () => {
    const other = vi.fn(async () => {});
    const saver = make();
    saver.change('for the first', save);
    saver.flush();
    saver.change('for the second', other);
    await wait();
    expect(other.mock.calls).toEqual([['for the second']]);
    expect(saved).toEqual(['for the first']);
  });

  it('says why a save failed, keeps the text, and tries it again when flushed', async () => {
    const saver = make();
    refuse = 'Too long.';
    saver.change('a', save);
    await wait();
    expect(errors).toEqual(['Too long.']);
    await wait(5000);
    expect(save).toHaveBeenCalledTimes(1);
    refuse = null;
    saver.flush();
    await wait();
    expect(saved).toEqual(['a']);
    expect(errors.at(-1)).toBeNull();
  });

  it('never puts the text of a failed save over something typed since', async () => {
    let fail: (error: Error) => void = () => {};
    const slow = () => new Promise((_resolve, reject) => (fail = reject));
    const saver = make();
    saver.change('old', slow);
    saver.flush();
    saver.change('new', save);
    saver.flush();
    fail(new Error('Too late.'));
    await wait();
    saver.flush();
    await wait();
    expect(saved).toEqual(['new']);
    expect(errors).not.toContain('Too late.');
  });
});
