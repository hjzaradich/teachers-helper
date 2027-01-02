import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Persistence } from './persistence';
import { Snapshots } from './snapshots';

const getBytes = () => Buffer.from('data');
let dir: string;
let vaultPath: string;
let snaps: Snapshots;
let p: Persistence;
let written: string[];
let errors: Error[];
let saved: number;
let failures: number;
let onNextEncrypt: (() => void) | undefined;

const writes = () => written.length;
const failNextEncrypt = () => { failures = 1; };
/** Runs `fn` while a write is in flight: after `getBytes`, before the file is written. */
const duringNextWrite = (fn: () => void) => { onNextEncrypt = fn; };
const onDisk = () => readFileSync(vaultPath, 'utf8');
const snapshotTexts = async () => (await snaps.list()).map((s) => readFileSync(s.path, 'utf8'));

beforeEach(() => {
  vi.useFakeTimers();
  dir = mkdtempSync(join(tmpdir(), 'th-persistence-'));
  vaultPath = join(dir, 'vault.thdb');
  snaps = new Snapshots(join(dir, 'snapshots'), { now: () => new Date('2027-01-04T12:00:00Z') });
  written = []; errors = []; saved = 0; failures = 0; onNextEncrypt = undefined;
  p = new Persistence({
    vaultPath,
    snapshots: snaps,
    encrypt: (bytes) => {
      const hook = onNextEncrypt; onNextEncrypt = undefined; hook?.();
      if (failures > 0) { failures--; throw new Error('disk full'); }
      written.push(Buffer.from(bytes).toString());
      return Buffer.from(bytes);
    },
    onError: (e) => errors.push(e),
    onSaved: () => { saved++; },
  });
});
afterEach(async () => {
  await p.flush().catch(() => {});
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

it('runs a step alone: no save comes before its end, a failed one holds nothing up, and changes are kept', async () => {
  const order: string[] = [];
  const step = p.alone(async () => { order.push('starts'); p.markDirty(getBytes); await Promise.resolve(); order.push(`ends after ${writes()} writes`); throw new Error('no'); });
  const save = p.flush().then(() => order.push('saved'));
  await expect(step).rejects.toThrow('no'); await save;
  expect(order).toEqual(['starts', 'ends after 0 writes', 'saved']); expect(onDisk()).toBe('data');
});

describe('Persistence', () => {
  it('writes once, within 300 ms of the first change', async () => {
    for (let i = 0; i < 5; i++) { p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(20); }
    expect(writes()).toBe(0); await vi.advanceTimersByTimeAsync(200); expect(writes()).toBe(1);
    await p.flush(); expect(writes()).toBe(1); expect(p.pending).toBe(false);   // the file write itself is real I/O, so wait for it
  });

  it('flush writes at once and forces a snapshot when asked', async () => {
    p.markDirty(getBytes); await p.flush({ snapshot: true });
    expect(writes()).toBe(1); expect(await snaps.list()).toHaveLength(1);
  });

  it('a change during a write is saved by a following write', async () => {
    p.markDirty(() => Buffer.from('v1')); await vi.advanceTimersByTimeAsync(300);
    p.markDirty(() => Buffer.from('v2')); await p.flush();
    expect(readFileSync(vaultPath, 'utf8')).toBe('v2');
  });

  it('reports a failed save, stays pending, and succeeds on the next try', async () => {
    failNextEncrypt(); p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(300);
    expect(errors).toHaveLength(1); expect(p.pending).toBe(true);
    await p.flush(); expect(p.pending).toBe(false); expect(existsSync(vaultPath)).toBe(true); expect(saved).toBe(1);
  });

  it('tries again by itself five seconds after a failed save', async () => {
    failNextEncrypt(); p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(300);
    expect(writes()).toBe(0); await vi.advanceTimersByTimeAsync(5000); expect(writes()).toBe(1);
    await p.flush(); expect(p.pending).toBe(false); expect(errors).toHaveLength(1);
  });

  it('flush rejects when the write fails, and nothing is marked saved', async () => {
    failNextEncrypt(); p.markDirty(getBytes);
    await expect(p.flush()).rejects.toThrow(); expect(p.pending).toBe(true);
    expect(saved).toBe(0);
  });

  it('a change during a write is saved by its own timer, with no flush', async () => {
    duringNextWrite(() => p.markDirty(() => Buffer.from('v2')));
    p.markDirty(() => Buffer.from('v1')); await p.flush();
    expect(onDisk()).toBe('v1'); expect(p.pending).toBe(true);
    await vi.advanceTimersByTimeAsync(200); await p.flush();
    expect(written).toEqual(['v1', 'v2']); expect(onDisk()).toBe('v2'); expect(p.pending).toBe(false);
  });

  it('a flush with a snapshot during a write snapshots the newest data', async () => {
    let second: Promise<void> | undefined;
    duringNextWrite(() => { p.markDirty(() => Buffer.from('v2')); second = p.flush({ snapshot: true }); });
    p.markDirty(() => Buffer.from('v1')); await p.flush(); await second;
    expect(onDisk()).toBe('v2'); expect((await snapshotTexts())[0]).toBe('v2');
  });

  it('a flush during a write waits for it and writes nothing more', async () => {
    let savedWhenFlushed: number | undefined;
    let second: Promise<void> | undefined;
    duringNextWrite(() => { second = p.flush().then(() => { savedWhenFlushed = saved; }); });
    p.markDirty(getBytes); await p.flush(); await second;
    expect(savedWhenFlushed).toBe(1); expect(writes()).toBe(1);
  });

  it('two flushes at once write once', async () => {
    p.markDirty(getBytes); await Promise.all([p.flush(), p.flush()]);
    expect(writes()).toBe(1);
  });

  it('a failed write does not bring back older data over a newer change', async () => {
    duringNextWrite(() => p.markDirty(() => Buffer.from('v2')));
    failNextEncrypt(); p.markDirty(() => Buffer.from('v1'));
    await expect(p.flush()).rejects.toThrow('disk full'); expect(p.pending).toBe(true);
    await vi.advanceTimersByTimeAsync(5000); await p.flush();
    expect(written).toEqual(['v2']); expect(onDisk()).toBe('v2');
  });

  it('keeps trying every five seconds, and leaves no timer after it succeeds', async () => {
    failures = 2; p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(200);
    await vi.advanceTimersByTimeAsync(5000); expect(errors).toHaveLength(2);
    await p.flush(); expect(vi.getTimerCount()).toBe(0);
  });

  it('a change after a failed save tries again at once', async () => {
    failNextEncrypt(); p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(200);
    p.markDirty(() => Buffer.from('v2')); await vi.advanceTimersByTimeAsync(0);
    expect(written).toEqual(['v2']);
  });

  it('with nothing unsaved, a forced snapshot comes from the file on disk', async () => {
    await p.flush({ snapshot: true }); expect(await snaps.list()).toEqual([]);   // no data file yet
    writeFileSync(vaultPath, 'from disk');
    await p.flush(); expect(await snaps.list()).toEqual([]);
    await p.flush({ snapshot: true });
    expect(await snapshotTexts()).toEqual(['from disk']); expect(writes()).toBe(0); expect(saved).toBe(0);
  });

  it('a failure after the data file is written is logged, and the save still counts', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(snaps, 'maybeTake').mockRejectedValue(new Error('no snapshot'));
    vi.spyOn(snaps, 'prune').mockRejectedValue(new Error('no prune'));
    p.markDirty(getBytes); await p.flush({ snapshot: true });
    await p.flush({ snapshot: true });
    expect(onDisk()).toBe('data'); expect(saved).toBe(1); expect(p.pending).toBe(false);
    expect(errors).toEqual([]); expect(vi.getTimerCount()).toBe(0); expect(log).toHaveBeenCalledTimes(4);
  });

  it('an onSaved that itself waits for a flush does not stall later saves', async () => {
    const finished: Promise<void>[] = [];
    p = new Persistence({ vaultPath, snapshots: snaps, encrypt: (bytes) => Buffer.from(bytes), onError: (e) => errors.push(e),
      onSaved: () => { const done = p.flush(); finished.push(done); return done; } });
    p.markDirty(getBytes); await p.flush(); await finished[0];
    p.markDirty(() => Buffer.from('v2')); await p.flush(); expect(onDisk()).toBe('v2');
  });

  it('its timers do not keep a finished process alive', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout');
    failNextEncrypt(); p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(200);
    expect(timers.mock.results.map((r) => (r.value as NodeJS.Timeout).hasRef())).toEqual([false, false]);
  });
});
