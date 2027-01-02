import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UtilityProcess } from 'electron';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeProcess } from './fake-index-process';
import { LibraryIndex, type IndexedFile } from './index-client';
import type { ToWorker } from './index-worker';

// Ends as soon as it is so. A busy machine can take seconds for what is a moment elsewhere.
const SOON = { timeout: 10_000, interval: 5 };
vi.setConfig({ testTimeout: 30_000 });

let root: string;
let cache: string;
let started: FakeProcess[];
let index: LibraryIndex | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'th-index-'));
  cache = join(root, 'library-index');
  started = [];
});
afterEach(() => {
  index?.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** A new index, as after a restart of the app. */
function open(onAsk: (message: ToWorker, self: FakeProcess) => 'hold' | void = () => {}, timeoutMs?: number): LibraryIndex {
  index?.stop();
  started = [];
  index = new LibraryIndex({
    dir: cache,
    timeoutMs,
    fork: () => {
      const process = new FakeProcess(onAsk);
      started.push(process);
      return process as unknown as UtilityProcess;
    },
  });
  return index;
}

function put(name: string, text: string, key = name): IndexedFile {
  writeFileSync(join(root, name), text);
  return asListed(name, key);
}
function asListed(name: string, key = name): IndexedFile {
  const { size, mtimeMs } = statSync(join(root, name));
  return { key, path: join(root, name), name, bytes: size, modifiedMs: Math.trunc(mtimeMs) };
}
const allRead = (i: LibraryIndex) => vi.waitFor(() => expect(i.remaining()).toBe(0), SOON);
const keys = async (i: LibraryIndex, query: string) => (await i.search(query, 99)).hits.map(({ key }) => key);
const reads = () => started.flatMap((p) => p.read());
const kept = () => readdirSync(cache);

it('goes on after a file that hangs or ends the process', async () => {
  const files = [put('1 hangs.txt', 'osmosis'), put('2 ends it.txt', 'osmosis'), put('3 fine.txt', 'osmosis')];
  const onAsk = (message: ToWorker, self: FakeProcess) => {
    if (message.do !== 'read') return;
    if (message.file.key.startsWith('1')) return 'hold' as const;
    if (!message.file.key.startsWith('2')) return;
    // Ends once it has noted the first file. Unlike a real process, this one would go on writing after its end,
    // at the same time and to the same place as the next one.
    void vi.waitFor(() => expect(kept().filter((name) => name.endsWith('.json'))).toHaveLength(1), SOON).then(() => self.exit());
    return 'hold' as const;
  };
  const first = open(onAsk, 500); // long enough for the files that do not hang, also on a busy machine
  first.update(files);
  expect(first.remaining()).toBe(3);
  await allRead(first);
  expect(started).toHaveLength(3);
  expect(started[0].ended).toBe(true);
  expect((await first.search('osmosis', 9)).hits).toEqual([{ key: '3 fine.txt', snippet: 'osmosis' }]);
  expect(await keys(first, 'hangs')).toEqual(['1 hangs.txt']);
  await vi.waitFor(() => expect(kept()).toHaveLength(3), SOON);

  // After a restart of the app it does not try them again, until one changes.
  const second = open();
  second.update(files);
  await allRead(second);
  expect(reads()).toEqual([]);
  appendFileSync(files[0].path, ' again');
  second.update([asListed('1 hangs.txt'), files[1], files[2]]);
  await allRead(second);
  expect(reads()).toEqual(['1 hangs.txt']);
  expect(await keys(second, 'osmosis')).toEqual(['1 hangs.txt', '3 fine.txt']);
});

it('reads a file once, and again only when its size or time changes', async () => {
  const files = [put('a.txt', 'osmosis'), put('b.txt', 'mitosis')];
  open().update(files);
  await allRead(index!);
  index!.update(files);
  expect(index!.remaining()).toBe(0);
  const messages = started[0].asked.length;
  index!.update(files);
  expect(started[0].asked).toHaveLength(messages);

  open().update(files);
  await allRead(index!);
  expect(reads()).toEqual([]);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);

  index!.update([files[0], { ...put('b.txt', 'meiosis'), modifiedMs: files[1].modifiedMs + 5 }]);
  await allRead(index!);
  expect(reads()).toEqual(['b.txt']);
  expect(await keys(index!, 'mitosis')).toEqual([]);
  expect(await keys(index!, 'meiosis')).toEqual(['b.txt']);
});

it('finds a renamed file by its new name without reading it again, unless its type is another', async () => {
  const file = put('old.txt', '<b>osmosis</b>', 'id');
  open().update([file]);
  await allRead(index!);
  renameSync(file.path, join(root, 'new.txt'));
  index!.update([asListed('new.txt', 'id')]);
  expect(index!.remaining()).toBe(0);
  expect(await keys(index!, 'old')).toEqual([]);
  expect((await index!.search('new', 9)).hits).toEqual([{ key: 'id', snippet: null }]);
  expect((await index!.search('osmosis', 9)).hits).toEqual([{ key: 'id', snippet: '<b>osmosis</b>' }]);
  expect(reads()).toEqual(['id']);

  renameSync(join(root, 'new.txt'), join(root, 'new.html'));
  index!.update([asListed('new.html', 'id')]);
  await allRead(index!);
  expect((await index!.search('osmosis', 9)).hits).toEqual([{ key: 'id', snippet: 'osmosis' }]);
});

it('forgets a file that is gone, also one removed while it is being read or while the app was closed', async () => {
  const files = [put('a.txt', 'osmosis'), put('b.txt', 'osmosis'), put('c.txt', 'osmosis')];
  open((message) => {
    // Gone from the library just after the worker was asked to read it.
    if (message.do === 'read' && message.file.key === 'b.txt') setImmediate(() => index!.update([files[0], files[2]]));
  }).update(files);
  await allRead(index!);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt', 'c.txt']);
  await vi.waitFor(() => expect(kept()).toHaveLength(2), SOON);
  index!.update([files[0]]);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);
  await vi.waitFor(() => expect(kept()).toHaveLength(1), SOON);

  writeFileSync(join(cache, `${kept()[0]}.tmp`), 'half');
  writeFileSync(join(cache, 'not ours.txt'), '');
  open().update([files[1]]);
  await allRead(index!);
  await vi.waitFor(() => expect(kept()).toHaveLength(2), SOON);
  expect(kept()).toContain('not ours.txt');
});

it('reads a file again that changed while it was being read', async () => {
  const before = put('a.txt', 'osmosis');
  let changed = false;
  open((message) => {
    if (message.do !== 'read' || changed) return;
    changed = true;
    index!.update([{ ...put('a.txt', 'mitosis now'), modifiedMs: before.modifiedMs + 5 }]);
  }).update([before]);
  await allRead(index!);
  expect(reads()).toEqual(['a.txt', 'a.txt']);
  expect(await keys(index!, 'mitosis')).toEqual(['a.txt']);
});

it('reads a damaged cache file again', async () => {
  const file = put('a.txt', 'osmosis');
  open().update([file]);
  await allRead(index!);
  const path = join(cache, kept()[0]);
  for (const damage of [readFileSync(path, 'utf8').slice(0, 30), 'null', '{"stamp":1}']) {
    writeFileSync(path, damage);
    open().update([file]);
    await allRead(index!);
    expect(reads()).toEqual(['a.txt']);
    expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);
  }
});

it('still searches when the cache cannot be written, and says so once without the contents', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  writeFileSync(cache, 'a file where the folder should be');
  open().update([put('a.txt', 'osmosis'), put('b.txt', 'osmosis too')]);
  await allRead(index!);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt', 'b.txt']);
  expect(log.mock.calls).toEqual([['The library index could not be saved:', expect.stringMatching(/^E[A-Z]+$/)]]);
});

it('finds by name only what it cannot or does not read', async () => {
  mkdirSync(join(root, 'Cells.key'));
  const big = { ...put('big.txt', 'osmosis'), bytes: 200 * 1024 * 1024 + 1 };
  const files = [asListed('Cells.key'), put('photo.png', 'osmosis'), put('broken.pdf', 'osmosis'), big];
  open().update(files);
  await allRead(index!);
  expect(await keys(index!, 'osmosis')).toEqual([]);
  expect(await keys(index!, 'cells')).toEqual(['Cells.key']);
  open().update(files);
  await allRead(index!);
  expect(reads()).toEqual([]);
});

it('tries a file again that the disk did not give, but not at every update', async () => {
  const file = put('a.txt', 'osmosis');
  renameSync(file.path, join(root, 'b.txt'));
  open().update([file]);
  await allRead(index!);
  index!.update([file]);
  expect(index!.remaining()).toBe(0);
  expect(existsSync(cache)).toBe(false);
  // Moved: it is at its new place.
  index!.update([asListed('b.txt', 'a.txt')]);
  await allRead(index!);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);

  // The drive is back after a while.
  const other = put('c.txt', 'mitosis');
  renameSync(other.path, join(root, 'away'));
  open().update([other]);
  await allRead(index!);
  renameSync(join(root, 'away'), other.path);
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
  index!.update([other]);
  expect(index!.remaining()).toBe(1);
  await allRead(index!);
  expect(await keys(index!, 'mitosis')).toEqual(['c.txt']);
});

it('keeps what it read of a file that is missing, does not look for one it never read, and reads that once it is back', async () => {
  const [known, fresh] = [put('a.txt', 'osmosis'), put('b.txt', 'mitosis')];
  open().update([known]);
  await allRead(index!);
  // After a restart, with the drive unplugged.
  renameSync(known.path, join(root, 'away a'));
  renameSync(fresh.path, join(root, 'away b'));
  const missing = [known, fresh].map((file) => ({ ...file, missing: true }));
  open().update(missing);
  await allRead(index!);
  index!.update(missing);
  expect(index!.remaining()).toBe(0);
  expect(reads()).toEqual([]);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);
  expect(await keys(index!, 'b.txt')).toEqual(['b.txt']);
  // Plugged in a moment later: no wait of a minute.
  renameSync(join(root, 'away a'), known.path);
  renameSync(join(root, 'away b'), fresh.path);
  index!.update([known, fresh]);
  expect(index!.remaining()).toBe(1);
  await allRead(index!);
  expect(reads()).toEqual(['b.txt']);
  expect(await keys(index!, 'mitosis')).toEqual(['b.txt']);
});

it('tries a file again at once when a drive that was pulled out while it was read is back', async () => {
  const file = put('a.txt', 'osmosis');
  renameSync(file.path, join(root, 'away'));
  open().update([file]);
  await allRead(index!);
  index!.update([{ ...file, missing: true }]);
  renameSync(join(root, 'away'), file.path);
  index!.update([file]);
  await allRead(index!);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);
});

it('loads what was kept before it reads anything new', async () => {
  const old = put('old.txt', 'osmosis');
  open().update([old]);
  await allRead(index!);
  // The new one comes first in the list, and hangs.
  open((message) => (message.do === 'read' ? 'hold' : undefined)).update([put('new.txt', 'osmosis'), old]);
  await vi.waitFor(() => expect(index!.remaining()).toBe(1), SOON);
  expect(await keys(index!, 'osmosis')).toEqual(['old.txt']);
});

it.each([
  ['ends at once', true],
  ['cannot be made', false],
])('does not start a process for ever that %s', async (_, starts) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  let forks = 0;
  index = new LibraryIndex({
    dir: cache,
    fork: () => {
      forks++;
      if (!starts) throw new Error('no');
      const process = new FakeProcess(() => 'hold');
      setImmediate(() => process.exit());
      return process as unknown as UtilityProcess;
    },
  });
  const file = put('a.txt', 'osmosis');
  index.update([file]);
  await allRead(index);
  expect((await index.search('a.txt', 9)).hits).toEqual([{ key: 'a.txt', snippet: null }]);
  index.update([file, put('b.txt', 'osmosis')]);
  expect(index.remaining()).toBe(0);
  expect(index.isDown()).toBe(true);
  expect(index.notRead()).toBe(0);
  expect((await index.search('b', 9)).incomplete).toBe(false);
  expect(await keys(index, 'b')).toEqual(['b.txt']);
  expect(forks).toBe(3);
  expect(log).toHaveBeenCalledTimes(1);
});

it('starts the process again when it ends with nothing to do', async () => {
  const file = put('a.txt', 'osmosis');
  open().update([file]);
  await allRead(index!);
  started[0].exit();
  expect(started).toHaveLength(2);
  expect(index!.remaining()).toBe(1); // until its text has been loaded again
  await allRead(index!);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);
  expect(reads()).toEqual(['a.txt']);
});

it('answers every search: by name within two seconds if the process is busy, at once if it ends or is stopped', async () => {
  const files = [put('a.txt', 'osmosis'), put('osmosis.txt', '')];
  open((message) => (message.do === 'search' ? 'hold' : undefined)).update(files);
  await allRead(index!);
  const byName = { hits: [{ key: 'osmosis.txt', snippet: null }], incomplete: true };

  vi.useFakeTimers();
  let answer: unknown;
  void index!.search('osmosis', 9).then((hits) => (answer = hits));
  await vi.advanceTimersByTimeAsync(1000);
  expect(answer).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1000);
  expect(answer).toEqual(byName);
  vi.useRealTimers();

  const whenItEnds = index!.search('osmosis', 9);
  started[0].exit();
  expect(await whenItEnds).toEqual(byName);
  await allRead(index!);
  const whenStopped = index!.search('osmosis', 9);
  index!.stop();
  // Nothing will come of asking again.
  const last = { ...byName, incomplete: false };
  expect(await whenStopped).toEqual(last);
  expect(await index!.search('osmosis', 9)).toEqual(last);
});

it('says that an answer is incomplete until all text is back after a restart', async () => {
  let holding = false;
  open((message) => (holding && message.do === 'load' && message.file.key === 'b.txt' ? 'hold' : undefined));
  index!.update([put('a.txt', 'osmosis'), put('b.txt', 'osmosis')]);
  await allRead(index!);
  expect(await index!.search('osmosis', 9)).toMatchObject({ hits: { length: 2 }, incomplete: false });
  holding = true;
  started[0].exit();
  expect(await index!.search('osmosis', 9)).toEqual({ hits: [], incomplete: true });
  await vi.waitFor(() => expect(index!.remaining()).toBe(1), SOON);
  expect(await index!.search('osmosis', 9)).toMatchObject({ hits: [{ key: 'a.txt' }], incomplete: true });
  holding = false;
  started[1].exit();
  await allRead(index!);
  expect(await index!.search('osmosis', 9)).toMatchObject({ hits: { length: 2 }, incomplete: false });
});

it('counts the files that were never read because the disk did not give them, and no others', async () => {
  const gone = put('gone.txt', 'osmosis');
  renameSync(gone.path, join(root, 'away'));
  const neverThere = { ...put('b.txt', 'x'), missing: true };
  open().update([gone, neverThere, { ...neverThere, key: 'photo', path: join(root, 'photo.png') }, put('broken.pdf', 'x'), put('a.txt', 'x')]);
  await allRead(index!);
  expect(index!.notRead()).toBe(2);
  renameSync(join(root, 'away'), gone.path);
  index!.update([{ ...gone, missing: true }]);
  index!.update([gone]);
  await allRead(index!);
  expect(index!.notRead()).toBe(0);
});

it('ends the process with stop, and starts no other', async () => {
  open((message) => (message.do === 'read' ? 'hold' : undefined)).update([put('a.txt', 'osmosis')]);
  await vi.waitFor(() => expect(reads()).toEqual(['a.txt']), SOON);
  index!.stop();
  expect(started[0].ended).toBe(true);
  expect(index!.remaining()).toBe(0);
  await new Promise((resolve) => setTimeout(resolve, 20));
  index!.update([put('b.txt', 'osmosis')]);
  expect(started).toHaveLength(1);
});

it('starts no process for an empty library', () => {
  open().update([]);
  expect(started).toHaveLength(0);
});

it.each(['ends', 'hangs'])('keeps the text of a file if the process %s while loading it', async (how) => {
  const files = [put('a.txt', 'osmosis'), put('b.txt', 'osmosis')];
  open().update(files);
  await allRead(index!);
  let once = false;
  open((message, self) => {
    if (message.do !== 'load' || message.file.key !== 'b.txt' || once) return;
    once = true;
    if (how === 'ends') setImmediate(() => self.exit());
    return 'hold';
  }, 500).update(files);
  await allRead(index!);
  expect(started).toHaveLength(2);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt', 'b.txt']);
  open().update(files);
  await allRead(index!);
  expect(reads()).toEqual([]);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt', 'b.txt']);
});

it('stops starting a process that ends at every load, and spoils nothing', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const files = ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((name) => put(name, 'osmosis'));
  open().update(files);
  await allRead(index!);
  open((message, self) => {
    if (message.do === 'load') setImmediate(() => self.exit());
    return message.do === 'load' ? 'hold' : undefined;
  }).update(files);
  await allRead(index!);
  expect(started).toHaveLength(3);
  open().update(files);
  await allRead(index!);
  expect(reads()).toEqual([]);
  expect(await keys(index!, 'osmosis')).toHaveLength(4);
});

it('starts a process again each time if the one before lasted a minute', async () => {
  const file = put('a.txt', 'osmosis');
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  open().update([file]);
  for (let i = 0; i < 5; i++) {
    await allRead(index!);
    now += 60_000;
    started[i].exit();
  }
  expect(started).toHaveLength(6);
  await allRead(index!);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);
});

it('tries a file again that took too long because it had to be downloaded', async () => {
  const file = put('a.txt', 'osmosis');
  const slow = (message: ToWorker, self: FakeProcess) => {
    if (message.do !== 'read') return;
    setImmediate(() => self.say({ is: 'reading', key: message.file.key, away: true }));
    return 'hold' as const;
  };
  open(slow, 500).update([file]);
  await allRead(index!);
  expect(await keys(index!, 'a.txt')).toEqual(['a.txt']);
  index!.update([file]);
  expect(index!.remaining()).toBe(0);
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
  index!.update([file]);
  expect(index!.remaining()).toBe(1);

  open().update([file]);
  await allRead(index!);
  expect(reads()).toEqual(['a.txt']);
  expect(await keys(index!, 'osmosis')).toEqual(['a.txt']);
});

it('sees before reading whether a file is on the disk', async () => {
  // A file with a size but nothing in it takes no room, like one that is still in iCloud.
  closeSync(openSync(join(root, 'away.txt'), 'w'));
  truncateSync(join(root, 'away.txt'), 100_000);
  open().update([asListed('away.txt'), put('here.txt', 'osmosis'), put('empty.txt', '')]);
  await allRead(index!);
  expect(started[0].said.filter((m) => m.is === 'reading')).toEqual([
    { is: 'reading', key: 'away.txt', away: true },
    { is: 'reading', key: 'here.txt', away: false },
    { is: 'reading', key: 'empty.txt', away: false },
  ]);
});

it('reads what it never tried before it tries slow downloads again, and tries those less and less often', async () => {
  // Real steps of the worker, but a clock that is turned by hand.
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  const settle = async (until: () => boolean) => {
    const giveUpAt = performance.now() + 20_000; // not turned by hand
    while (!until() && performance.now() < giveUpAt) await new Promise((resolve) => setImmediate(resolve));
    expect(until()).toBe(true);
  };
  const tries: { key: string; minute: number }[] = [];
  const begin = Date.now();
  const hang = (message: ToWorker, self: FakeProcess) => {
    if (message.do !== 'read') return;
    tries.push({ key: message.file.key, minute: (Date.now() - begin) / 60_000 });
    if (!message.file.key.startsWith('away')) return;
    setImmediate(() => self.say({ is: 'reading', key: message.file.key, away: true }));
    return 'hold' as const;
  };
  const isReady = (p?: FakeProcess) => !!p && p.said.some((m) => m.is === 'ready');
  const isAway = (p?: FakeProcess) => !!p && p.said.some((m) => m.is === 'reading' && m.key.startsWith('away'));
  /** An update every minute, also while files are being tried. */
  const run = async (files: IndexedFile[], minutes: number) => {
    for (let half = 0; half < minutes * 2; half++) {
      if (half % 2 === 0) index!.update(files);
      // A process that is still starting must not see the clock turned, or it counts as one that hangs.
      await settle(() => isReady(started.at(-1)) && (index!.remaining() === 0 || isAway(started.at(-1))));
      await vi.advanceTimersByTimeAsync(30_000);
    }
  };

  const away = Array.from({ length: 5 }, (_, i) => put(`away ${i}.txt`, 'osmosis'));
  const local = put('local.txt', 'osmosis');
  open(hang);
  await run([...away, local], 10);
  const firstLocal = tries.findIndex(({ key }) => key === 'local.txt');
  expect(firstLocal).toBe(5); // after one try of each, not behind the second tries
  expect(await keys(index!, 'osmosis')).toEqual(['local.txt']);

  open(hang);
  tries.length = 0;
  const one = [put('away alone.txt', 'osmosis')];
  const start = (Date.now() - begin) / 60_000;
  await run(one, 360);
  const times = tries.map(({ minute }) => minute - start);
  const waits = times.slice(1).map((time, i) => Math.round(time - times[i]));
  // Each is the wait, the half minute it took, and the time until the next update.
  expect(waits).toEqual([2, 3, 5, 9, 17, 33, 61, 61, 61, 61]);
  expect(started).toHaveLength(tries.length + 1);
});

describe('textOf', () => {
  it('gives the text of a file as it was written, before all others are read', async () => {
    const files = Array.from({ length: 20 }, (_, i) => put(`${i}.txt`, 'osmosis'));
    const wanted = put('wanted.txt', 'Le caf\u00e9\u2019s \u201cOsmosis\u201d\n\n  Step 1:\tMIX');
    open().update([...files, wanted]);
    expect(await index!.textOf('wanted.txt', 100)).toEqual({ text: 'Le caf\u00e9\u2019s \u201cOsmosis\u201d\n\n  Step 1:\tMIX', complete: true });
    expect(reads().indexOf('wanted.txt')).toBeLessThan(2);
    await allRead(index!);
  });

  it('gives the beginning of a long one', async () => {
    open().update([put('long.txt', 'word '.repeat(10_000))]);
    const answer = await index!.textOf('long.txt', 20_000);
    expect(answer).toMatchObject({ complete: false });
    expect((answer as { text: string }).text.length).toBeLessThanOrEqual(20_000);
    expect((answer as { text: string }).text.length).toBeGreaterThan(19_990);
  });

  it('gives null for what has no text: a locked PDF, a picture and an empty file', async () => {
    writeFileSync(join(root, 'locked.pdf'), readFileSync(join(__dirname, 'samples', 'locked.pdf')));
    const files = [asListed('locked.pdf'), put('a.png', 'x'), put('empty.txt', ' \n')];
    for (let start = 0; start < 2; start++) {
      open().update(files);
      for (const { key } of files) expect(await index!.textOf(key, 100), key).toBeNull();
    }
    expect(reads()).toEqual([]);
  });

  it('does not say that a file has no text when reading it was given up, also after a restart', async () => {
    const files = [put('ends.txt', 'osmosis'), put('hangs.txt', 'osmosis')];
    open((message, self) => {
      if (message.do !== 'read') return;
      if (message.file.key === 'hangs.txt') return 'hold';
      setImmediate(() => self.exit());
    }, 50).update(files);
    for (const { key } of files) expect(await index!.textOf(key, 100), key).toBe('gaveUp');
    // Each is written under another name first.
    await vi.waitFor(() => expect(kept().filter((name) => name.endsWith('.json'))).toHaveLength(2), SOON);
    open().update(files);
    for (const { key } of files) expect(await index!.textOf(key, 100), key).toBe('gaveUp');
    expect(reads()).toEqual([]);
  });

  it('does not say so either of a file that is too large to look into', async () => {
    writeFileSync(join(root, 'huge.txt'), '');
    truncateSync(join(root, 'huge.txt'), 201 * 1024 * 1024);
    writeFileSync(join(root, 'huge inside.docx'), zipSync({ 'word/document.xml': new Uint8Array(101 * 1024 * 1024) }, { level: 1 }));
    const files = [asListed('huge.txt'), asListed('huge inside.docx')];
    open().update(files);
    for (const { key } of files) expect(await index!.textOf(key, 100), key).toBe('gaveUp');
    expect(reads()).toEqual(['huge inside.docx']);
    await vi.waitFor(() => expect(kept()).toHaveLength(1));
    open().update(files);
    for (const { key } of files) expect(await index!.textOf(key, 100), key).toBe('gaveUp');
    expect(reads()).toEqual([]);
  });

  it('takes what was kept before such files were marked, and tries again those that gave nothing', async () => {
    const files = [put('a.txt', 'osmosis'), put('b.txt', 'mitosis')];
    open().update(files);
    await allRead(index!);
    await vi.waitFor(() => expect(kept()).toHaveLength(2));
    index!.stop();
    for (const name of kept()) {
      const { stamp, text } = JSON.parse(readFileSync(join(cache, name), 'utf8')) as { stamp: string; text: string };
      writeFileSync(join(cache, name), JSON.stringify({ stamp, text: text === 'mitosis' ? null : text }));
    }
    open().update(files);
    expect(await index!.textOf('a.txt', 100)).toEqual({ text: 'osmosis', complete: true });
    expect(await index!.textOf('b.txt', 100)).toEqual({ text: 'mitosis', complete: true });
    expect(reads()).toEqual(['b.txt']);
  });

  it('says so when the disk does not give the file, and asks the disk again each time', async () => {
    const file = put('a.txt', 'osmosis');
    rmSync(file.path);
    open().update([file]);
    expect(await index!.textOf('a.txt', 100)).toBe('unreachable');
    writeFileSync(file.path, 'osmosis');
    expect(await index!.textOf('a.txt', 100)).toEqual({ text: 'osmosis', complete: true });
  });

  it('waits only so long, and the file is still read', async () => {
    let go = () => {};
    open((message, self) => {
      if (message.do !== 'load') return;
      go = () => self.say({ is: 'file', key: 'a.txt', result: 'unread' });
      return 'hold';
    }).update([put('a.txt', 'osmosis')]);
    expect(await index!.textOf('a.txt', 100, 50)).toBe('busy');
    await vi.waitFor(() => expect(started[0].asked.some((m) => m.do === 'load')).toBe(true));
    go();
    expect(await index!.textOf('a.txt', 100)).toEqual({ text: 'osmosis', complete: true });
  });

  it('asks again after the process ended before it could answer', async () => {
    open((message, self) => {
      if (message.do === 'text' && started.length === 1) return void setImmediate(() => self.exit());
    }).update([put('a.txt', 'osmosis')]);
    await allRead(index!);
    started[0].postMessage = (message) => {
      started[0].asked.push(message);
      if (message.do === 'text') setImmediate(() => started[0].exit());
    };
    expect(await index!.textOf('a.txt', 100)).toEqual({ text: 'osmosis', complete: true });
    expect(started).toHaveLength(2);
  });

  it('answers at once for a file it does not know, once it is stopped, and when the process is given up', async () => {
    const file = put('a.txt', 'osmosis');
    open().update([file]);
    expect(await index!.textOf('no', 100)).toBe('gone');
    const waiting = index!.textOf('a.txt', 100);
    index!.stop();
    expect(await waiting).toBe('down');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open((_, self) => void setImmediate(() => self.exit())).update([file]);
    expect(await index!.textOf('a.txt', 100)).toBe('down');
    expect(index!.isDown()).toBe(true);
  });

  it('knows whether what it was told of a file still holds', () => {
    const file = put('a.txt', 'osmosis');
    open().update([file]);
    expect(index!.isUpToDate(file)).toBe(true);
    expect(index!.isUpToDate({ ...file, bytes: 1 })).toBe(false);
    expect(index!.isUpToDate({ ...file, key: 'no' })).toBe(false);
    index!.update([{ ...file, missing: true }]);
    expect(index!.isUpToDate(file)).toBe(false);
  });
});
