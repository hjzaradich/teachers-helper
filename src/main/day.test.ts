import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateRecoveryCode } from './crypto/recovery-code';
import { DayWatch } from './day';
import { resolvePaths } from './paths';
import { addTask, listTasks } from './repos/tasks';
import { Vault } from './vault/vault';

let now: Date;
let locked: boolean;
let days: string[];
let watch: DayWatch;
const tick = () => vi.advanceTimersByTime(1000);

beforeEach(() => {
  vi.useFakeTimers();
  now = new Date(2027, 0, 4, 7, 0);
  locked = false;
  days = [];
  watch = new DayWatch({ now: () => now, isUnlocked: () => !locked, pollMs: 1000 });
  watch.onDay((today) => days.push(today));
  watch.start();
});
afterEach(() => {
  watch.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('tells of the day at every unlock and once at midnight, but not while locked', () => {
  watch.unlocked(); expect(days).toEqual(['2027-01-04']);
  now = new Date(2027, 0, 5, 0, 1); tick(); tick(); expect(days).toEqual(['2027-01-04', '2027-01-05']);
  locked = true; now = new Date(2027, 0, 6, 7, 0); tick(); expect(days).toHaveLength(2);
  locked = false; watch.unlocked(); expect(days.at(-1)).toBe('2027-01-06'); expect(days).toHaveLength(3);
});

it('tells again at a second unlock on the same day', () => {
  watch.unlocked(); watch.unlocked();
  expect(days).toEqual(['2027-01-04', '2027-01-04']);
});

it('looks at once when asked, and no more once stopped', () => {
  watch.unlocked();
  now = new Date(2027, 0, 5, 7, 0); watch.look(); watch.look();
  expect(days).toEqual(['2027-01-04', '2027-01-05']);
  watch.stop(); now = new Date(2027, 0, 6, 7, 0); tick();
  expect(days).toHaveLength(2);
});

it('goes on to the next listener after one that throws', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const order: string[] = [];
  watch.onDay(() => { order.push('faulty'); throw new Error('no'); });
  watch.onDay((today) => order.push(today));
  watch.unlocked(); tick();
  expect(order).toEqual(['faulty', '2027-01-04']);
  expect(log).toHaveBeenCalledOnce();
});

it('lets a listener write to the vault during the unlock, before anyone told later looks', async () => {
  vi.useRealTimers();
  const dir = mkdtempSync(join(tmpdir(), 'th-day-'));
  const vault = new Vault(resolvePaths(dir, dir), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  const seen: string[][] = [];
  watch.onDay((today) => vault.write((db) => addTask(db, { title: today }, now), ['task']));
  vault.on('state', (state) => state === 'unlocked' && watch.unlocked());
  vault.on('state', (state) => state === 'unlocked' && seen.push(vault.read(listTasks).map((task) => task.title)));
  try {
    await vault.create('correct horse', generateRecoveryCode());
    await vault.lock();
    now = new Date(2027, 0, 5, 7, 0);
    await vault.unlock('correct horse');
    expect(seen).toEqual([['2027-01-04'], ['2027-01-04', '2027-01-05']]);
    await vault.lock();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
