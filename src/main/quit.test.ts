import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { VaultState } from '../shared/types';
import { SafeQuit } from './quit';
import { SaveStatus } from './save-status';

const LIMIT_MS = 15_000;
const NOT_SAVED = "Your latest changes are not saved yet. Teacher's Helper will keep trying.";
const never = () => new Promise<void>(() => {});

let state: VaultState;
let events: string[];
let warnings: (string | null)[];
let saveStatus: SaveStatus;
let safeQuit: SafeQuit;
const lock = vi.fn();
const finishBackups = vi.fn();
const abandonRestore = vi.fn();
const leftReading = vi.fn();

// Asks as the app does. True if the app may go.
function askToQuit(): boolean {
  let allowed = true;
  safeQuit.beforeQuit({ preventDefault: () => (allowed = false) });
  return allowed;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state = 'unlocked';
  events = [];
  warnings = [];
  saveStatus = new SaveStatus((warning) => warnings.push(warning));
  lock.mockReset().mockImplementation(async () => {
    state = 'locked';
    events.push('locked');
  });
  abandonRestore.mockReset();
  leftReading.mockReset().mockReturnValue(false);
  finishBackups.mockReset().mockImplementation(async () => void events.push('backed up'));
  safeQuit = new SafeQuit({
    vault: { lock, state: () => state },
    backups: { replaced: async () => void events.push('replaced'), abandonRestore, leftReading },
    saveStatus,
    finishBackups,
    limitMs: () => LIMIT_MS,
    open: () => events.push('open'),
    hideWindow: () => events.push('hide'),
    quit: () => events.push(askToQuit() ? 'gone' : 'held back'),
    killAtQuit: () => events.push('kill'),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('locks, backs up and then quits, once however often it is asked', async () => {
  expect(askToQuit()).toBe(false);
  expect(askToQuit()).toBe(false);
  expect(safeQuit.isQuitting()).toBe(true);
  expect(safeQuit.isReady()).toBe(false);
  await vi.runAllTimersAsync();
  expect(events).toEqual(['locked', 'backed up', 'gone']);
  expect(safeQuit.isReady()).toBe(true);
});

it('abandons a restore that is still reading, before it waits for anything', () => {
  lock.mockImplementation(never);
  askToQuit();
  expect(abandonRestore).toHaveBeenCalledTimes(1);
});

it('makes sure the process ends if a read of the backup folder never did', async () => {
  leftReading.mockReturnValue(true);
  askToQuit();
  await vi.runAllTimersAsync();
  expect(events).toEqual(['locked', 'backed up', 'kill', 'gone']);
});

it('calls the quit off when the lock fails, and can be asked again', async () => {
  lock.mockRejectedValueOnce(new Error('disk full'));
  askToQuit();
  await vi.runAllTimersAsync();
  expect(events).toEqual(['open']);
  expect(warnings).toEqual([`${NOT_SAVED} It did not close, so that nothing is lost.`]);
  expect(safeQuit.isQuitting()).toBe(false);
  askToQuit();
  await vi.runAllTimersAsync();
  expect(events).toEqual(['open', 'locked', 'backed up', 'gone']);
});

it('waits for a backup that hangs only until the limit, with the window hidden', async () => {
  finishBackups.mockImplementation(never);
  askToQuit();
  await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);
  expect(events).toEqual(['locked', 'hide']);
  await vi.advanceTimersByTimeAsync(1);
  expect(events).toEqual(['locked', 'hide', 'replaced', 'kill', 'gone']);
});

it('takes the time of a slow lock off the limit', async () => {
  lock.mockImplementation(() => new Promise<void>((done) => setTimeout(() => ((state = 'locked'), done()), 10_000)));
  finishBackups.mockImplementation(never);
  askToQuit();
  await vi.advanceTimersByTimeAsync(LIMIT_MS);
  expect(events.at(-1)).toBe('gone');
});

it('does not wait for ever for a lock behind a restore that hangs', async () => {
  state = 'locked';
  lock.mockImplementation(never);
  askToQuit();
  await vi.advanceTimersByTimeAsync(LIMIT_MS);
  expect(events.at(-1)).toBe('gone');
});

it('never gives up on a lock while the data is open', async () => {
  lock.mockImplementation(never);
  askToQuit();
  await vi.advanceTimersByTimeAsync(LIMIT_MS * 10);
  expect(events).toEqual([]);
});

it('keeps the warning after a failed lock until a lock works, if the data file was not the reason', async () => {
  lock.mockRejectedValueOnce(new Error('keys file'));
  await expect(safeQuit.lockVault()).resolves.toBe(false);
  expect(warnings).toEqual([`${NOT_SAVED} It did not lock, so your data is still open.`]);
  saveStatus.saved();
  expect(saveStatus.hasProblem()).toBe(true);
  saveStatus.locked();
  expect(saveStatus.hasProblem()).toBe(false);
  expect(warnings.at(-1)).toBeNull();
});

it('drops the warning at the next save if the data file was the reason', async () => {
  const error = new Error('disk full');
  saveStatus.saveFailed(error);
  lock.mockRejectedValueOnce(error);
  await safeQuit.lockVault();
  saveStatus.saved();
  expect(warnings.at(-1)).toBeNull();
  // What was refused is forgotten with it.
  saveStatus.saveFailed(new Error('again'));
  expect(warnings.at(-1)).toBe(NOT_SAVED);
});
