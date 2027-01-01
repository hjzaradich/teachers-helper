import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';
import type { VaultState } from '../shared/types';
import { keepBackups } from './backup-schedule';
import type { BackupResult } from './vault/backup';

const info = { id: 'TH-backup-2027-01-04T070000', createdAt: '2027-01-04T07:00:00.000Z', appVersion: '0.1.0', bytes: 1 };
const made: BackupResult = { ok: true, info };
const failed: BackupResult = { ok: false, error: 'no' };

class FakeVault extends EventEmitter<{ changed: [string[]]; state: [VaultState] }> {
  state = (): VaultState => 'unlocked';
  saveForCopy = vi.fn(async (): Promise<'saved' | 'behind' | 'unusable'> => 'saved');
}

let vault: FakeVault;
let told: string[];
let schedule: ReturnType<typeof keepBackups>;
const run = vi.fn();
const dueToday = vi.fn();

beforeEach(() => {
  vault = new FakeVault();
  told = [];
  run.mockReset().mockResolvedValue(made);
  dueToday.mockReset().mockResolvedValue(false);
  schedule = keepBackups({
    vault: vault as unknown as Parameters<typeof keepBackups>[0]['vault'],
    backups: { run, dueToday, status: () => ({ lastOkAt: null, lastError: null }), settled: async () => {} },
    tellChanged: () => told.push('changed'),
    tellFailed: () => told.push('failed'),
  });
});

const change = () => vault.emit('changed', ['task']);
const reasons = () => run.mock.calls.map(([reason]) => reason);

it('counts a change made during a backup for the next one', async () => {
  change();
  run.mockImplementationOnce(async () => {
    change();
    return made;
  });
  await schedule.backUp('manual');
  expect(schedule.hasNewChanges()).toBe(true);
  await schedule.finishBackups();
  expect(reasons()).toEqual(['manual', 'quit']);
  expect(schedule.hasNewChanges()).toBe(false);
});

it('makes no backup at a quit when nothing has changed since the last one', async () => {
  change();
  await schedule.backUp('manual');
  await schedule.finishBackups();
  expect(reasons()).toEqual(['manual']);
});

it('tries the changes again after a backup that failed, and says that it failed', async () => {
  change();
  run.mockResolvedValueOnce(failed);
  await schedule.backUp('manual');
  expect(told).toEqual(['changed', 'failed']);
  expect(schedule.hasNewChanges()).toBe(true);
});

it('says when a backup lacks the latest changes, and keeps them for the next one', async () => {
  vault.saveForCopy.mockResolvedValueOnce('behind');
  await expect(schedule.backUp('manual')).resolves.toMatchObject({ ok: true, lacksLatest: true });
  expect(schedule.hasNewChanges()).toBe(true);
});

it('makes the daily backup after an unlock, and a quit waits for it', async () => {
  dueToday.mockResolvedValue(true);
  let end = () => {};
  run.mockImplementationOnce(() => new Promise((done) => (end = () => done(made))));
  vault.emit('state', 'unlocked');
  // Only queued: whoever else listens for the unlock goes first.
  expect(dueToday).not.toHaveBeenCalled();
  let finished = false;
  const finishing = schedule.finishBackups().then(() => (finished = true));
  await vi.waitFor(() => expect(reasons()).toEqual(['daily']));
  expect(finished).toBe(false);
  end();
  await finishing;
});

it('waits at a quit for work that is held, and backs up after it even if it failed', async () => {
  let fail = () => {};
  const work = schedule.holdQuit(new Promise<void>((_done, reject) => (fail = () => reject(new Error('no')))));
  change();
  const finishing = schedule.finishBackups();
  await new Promise(setImmediate);
  expect(run).not.toHaveBeenCalled();
  fail();
  await expect(work).rejects.toThrow('no');
  await finishing;
  expect(reasons()).toEqual(['quit']);
});

it('says that something may have changed after the check at an unlock, also when no backup is due', async () => {
  vault.emit('state', 'unlocked');
  await schedule.finishBackups();
  expect(told).toEqual(['changed']);
  expect(reasons()).toEqual([]);
});

it('says so once for the check and again after the backup', async () => {
  dueToday.mockResolvedValue(true);
  run.mockImplementationOnce(async () => {
    expect(told).toEqual(['changed']);
    return made;
  });
  vault.emit('state', 'unlocked');
  await schedule.finishBackups();
  expect(told).toEqual(['changed', 'changed']);
});

it('says so at once for a newly chosen folder, and again after its check', async () => {
  schedule.backupDirChosen();
  expect(told).toEqual(['changed']);
  await schedule.finishBackups();
  expect(told).toEqual(['changed', 'changed']);
});
