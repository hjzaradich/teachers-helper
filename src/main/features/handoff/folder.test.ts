import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync,
  rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync,
} from 'node:fs';
import { lstat, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESULT_MAX_BYTES, requestSchema, resultFileName, type HandoffRequest } from '../../handoff/formats';
import { trialRequest } from '../../handoff/trial-request';
import { PlainError } from '../../plain-error';
import { attachmentNames, HandoffFolder } from './folder';

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return { ...real, open: vi.fn(real.open), lstat: vi.fn(real.lstat), rm: vi.fn(real.rm) };
});

vi.setConfig({ testTimeout: 30_000 });

const SETTLE = 60;
const NEVER = 3_600_000;

const fail = (code: string) => Object.assign(new Error(code), { code });
/** Root may read everything, so a refusal by the system is played. */
async function refuse(what: 'lstat' | 'open' | 'rm', path: string, code: string): Promise<void> {
  const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const original = real[what] as (...args: unknown[]) => unknown;
  const mocked = vi.mocked({ lstat, open, rm }[what]) as unknown as ReturnType<typeof vi.fn>;
  mocked.mockImplementation((...args: unknown[]) => (args[0] === path ? Promise.reject(fail(code)) : original(...args)));
}
const allowAll = () => [lstat, open, rm].forEach((one) => vi.mocked(one).mockReset());
const hushed = () => vi.spyOn(console, 'error').mockImplementation(() => {});

let base: string;
let dir: string;
let requests: string;
let results: string;
let got: { id: string; text: string }[];
let problems: [string, string][];
let onProblem: (id: string) => void;
let answer: (id: string, bytes: Uint8Array) => Promise<boolean>;
let folder: HandoffFolder;
const made: HandoffFolder[] = [];

const requestFor = (batchId: string): HandoffRequest => ({ ...trialRequest, batchId });
const request = requestFor('b');
const resultOf = (id: string) => join(results, resultFileName(id));
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const texts = () => got.map((one) => one.text);
/** Waits as long as a slow machine needs. Only a real fault takes all of it. */
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 15_000, interval: 5 });
const waiting = (...ids: string[]) => ids.map((id) => ({ id, waiting: true }));
/** Puts a whole file in place at once. */
const put = (id: string, text: string) => {
  const temp = join(base, randomUUID());
  writeFileSync(temp, text);
  renameSync(temp, resultOf(id));
};

function make(times: { settleMs?: number; pollMs?: number } = {}): HandoffFolder {
  const one = new HandoffFolder({
    dir: () => dir,
    onResult: (id, bytes) => {
      got.push({ id, text: Buffer.from(bytes).toString() });
      return answer(id, bytes);
    },
    onProblem: (id, why) => {
      problems.push([id, why]);
      onProblem(id);
    },
    settleMs: SETTLE,
    pollMs: NEVER,
    ...times,
  });
  made.push(one);
  return one;
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'th-handoff-'));
  dir = join(base, 'Claude hand-off');
  requests = join(dir, 'requests');
  results = join(dir, 'results');
  mkdirSync(results, { recursive: true });
  got = [];
  problems = [];
  onProblem = () => {};
  answer = async () => true;
  folder = make();
});
afterEach(() => {
  for (const one of made.splice(0)) one.stop();
  vi.restoreAllMocks();
  allowAll();
  rmSync(base, { recursive: true, force: true });
});

describe('attachmentNames', () => {
  const passes = (names: string[]) =>
    requestSchema.safeParse({
      ...trialRequest,
      jobs: [{ ...trialRequest.jobs[0], attachments: names.map((name) => `files/${name}`) }],
    }).success;

  it.each([
    ['an ordinary name', 'Cell lab.docx', 'Cell lab.docx'],
    ['an emoji', '🧬 DNA.pdf', '🧬 DNA.pdf'],
    ['a slash', 'a/b\\c.pdf', 'a-b-c.pdf'],
    ['a way out of the folder', '../../x.pdf', '-..-x.pdf'],
    ['only dots', '..', 'file'],
    ['nothing', '', 'file'],
    ['a hidden file', '.notes.txt', 'notes.txt'],
    ['control characters', 'a\nb\u0000.txt', 'a-b-.txt'],
    ['text that runs backwards', 'lab\u202efdp.exe', 'lab-fdp.exe'],
    ['half a character', 'a\ud83e.txt', 'a-.txt'],
  ])('makes %s safe', (_, wanted, name) => {
    expect(attachmentNames([wanted])).toEqual([name]);
    expect(passes([name])).toBe(true);
  });

  it('shortens a long name without cutting a character, and keeps its ending', () => {
    for (const long of ['x'.repeat(250) + '.docx', '👩‍🔬'.repeat(30) + '.docx', 'é'.repeat(250) + '.docx']) {
      const [name] = attachmentNames([long]) as [string];
      expect(Buffer.byteLength(name)).toBeLessThanOrEqual(200);
      expect(Buffer.byteLength(name)).toBeGreaterThan(180);
      expect(name.endsWith('.docx')).toBe(true);
      expect(long.startsWith(name.slice(0, -5))).toBe(true);
      expect(name.slice(0, -5)).not.toMatch(/(👩|\u200d)$/u);
      expect(passes([name])).toBe(true);
    }
  });

  it('tells equal names apart, without regard to case or to how an accent is stored', () => {
    expect(attachmentNames(['name.docx', 'name.docx', 'NAME.docx', 'name (2).docx'])).toEqual([
      'name.docx', 'name (2).docx', 'NAME (3).docx', 'name (2) (2).docx',
    ]);
    expect(attachmentNames(['é.pdf', 'e\u0301.pdf'])).toEqual(['é.pdf', 'é (2).pdf']);
    const long = attachmentNames(['x'.repeat(250) + '.pdf', 'x'.repeat(250) + '.pdf']);
    expect(long[1]).toMatch(/x \(2\)\.pdf$/);
    expect(Buffer.byteLength(long[1]!)).toBeLessThanOrEqual(200);
    expect(passes(long)).toBe(true);
  });

  it('leaves names alone that it has made itself', () => {
    const names = attachmentNames(['a b.docx', 'a b.docx', 'x '.repeat(200) + '.pdf', '. .', '👩‍🔬'.repeat(90)]);
    expect(attachmentNames(names)).toEqual(names);
  });
});

describe('send', () => {
  let sheet: string;
  beforeEach(() => {
    sheet = join(base, 'my sheet.docx');
    writeFileSync(sheet, Buffer.alloc(5_000_000, 'sheet'));
  });

  it('shows a batch only when it is whole', async () => {
    mkdirSync(requests);
    const seen: string[][] = [];
    const spy = setInterval(() => {
      for (const name of readdirSync(requests).filter((one) => !one.startsWith('.'))) {
        seen.push(readdirSync(join(requests, name)).sort());
      }
    }, 1);
    await folder.send(request, [{ name: 'sheet.docx', from: sheet }]);
    await sleep(10);
    clearInterval(spy);
    const whole = ['READ ME.txt', 'files', 'request.json'];
    for (const names of seen) expect(names).toEqual(whole);
    expect(readdirSync(requests)).toEqual(['b']);
    expect(readdirSync(join(requests, 'b')).sort()).toEqual(whole);
    expect(readFileSync(join(requests, 'b', 'files', 'sheet.docx')).equals(readFileSync(sheet))).toBe(true);
    expect(requestSchema.parse(JSON.parse(readFileSync(join(requests, 'b', 'request.json'), 'utf8')))).toEqual(request);
  });

  it('says in the batch what to do with it', async () => {
    await folder.send(request, []);
    expect(readdirSync(join(requests, 'b')).sort()).toEqual(['READ ME.txt', 'request.json']);
    const text = readFileSync(join(requests, 'b', 'READ ME.txt'), 'utf8');
    expect(text).toContain("Do my Teacher's Helper requests.");
    expect(text).toContain('Please do not put anything about students in here.');
  });

  it('makes requests and results, but not a hand-off folder that is gone', async () => {
    rmSync(results, { recursive: true });
    await folder.send(request, []);
    expect(readdirSync(dir).sort()).toEqual(['requests', 'results']);
    rmSync(dir, { recursive: true });
    await expect(folder.send(requestFor('c'), [])).rejects.toThrow('is not there');
    expect(existsSync(dir)).toBe(false);
  });

  it('copies what a link leads to, as an ordinary file that can be changed', async () => {
    chmodSync(sheet, 0o444);
    symlinkSync(sheet, join(base, 'link'));
    await folder.send(request, [{ name: 'sheet.docx', from: join(base, 'link') }]);
    const copy = lstatSync(join(requests, 'b', 'files', 'sheet.docx'));
    expect(copy.isFile()).toBe(true);
    expect(copy.mode & 0o600).toBe(0o600);
  });

  it('leaves nothing behind when a file is gone', async () => {
    const sending = folder.send(request, [{ name: 'sheet.docx', from: sheet }, { name: 'a', from: '/gone' }]);
    await expect(sending).rejects.toThrow('“a” could not be read');
    await expect(sending).rejects.toBeInstanceOf(PlainError);
    expect(readdirSync(requests)).toEqual([]);
  });

  it('refuses a folder in place of a file, and a pipe without waiting for it', async () => {
    const pipe = join(base, 'pipe');
    execFileSync('mkfifo', [pipe]);
    for (const from of [base, pipe]) {
      await expect(folder.send(request, [{ name: 'a', from }])).rejects.toThrow('could not be read');
    }
    expect(readdirSync(requests)).toEqual([]);
  });

  it('refuses a batch that is there already, and leaves that one as it is', async () => {
    mkdirSync(join(requests, 'b'), { recursive: true });
    await expect(folder.send(request, [])).rejects.toBeInstanceOf(PlainError);
    expect(readdirSync(requests)).toEqual(['b']);
    expect(readdirSync(join(requests, 'b'))).toEqual([]);
  });

  it('writes nothing for an id or a name that could lead elsewhere', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const id of ['../out', '', 'a/b', '.b']) {
      await expect(folder.send(requestFor(id), [])).rejects.toBeInstanceOf(PlainError);
    }
    for (const name of ['../out', '..', 'a/b', '']) {
      await expect(folder.send(request, [{ name, from: sheet }])).rejects.toBeInstanceOf(PlainError);
    }
    expect(log).toHaveBeenCalled();
    expect(readdirSync(dir).filter((name) => name !== 'requests')).toEqual(['results']);
    expect(existsSync(requests) ? readdirSync(requests) : []).toEqual([]);
  });

  it('says so in plain words when something is in the way, and logs no path', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    writeFileSync(requests, 'a file in the way');
    await expect(folder.send(request, [])).rejects.toBeInstanceOf(PlainError);
    expect(readFileSync(requests, 'utf8')).toBe('a file in the way');
    expect(JSON.stringify(log.mock.calls)).not.toContain(base);
  });

  it('removes what a crash left, and nothing else', async () => {
    mkdirSync(join(requests, '.old.part', 'files'), { recursive: true });
    writeFileSync(join(requests, '.old.part', 'files', 'x'), 'x');
    writeFileSync(join(requests, '.DS_Store'), 'x');
    mkdirSync(join(requests, '.Not ours.part'));
    await folder.send(request, []);
    expect(readdirSync(requests).sort()).toEqual(['.DS_Store', '.Not ours.part', 'b']);
  });

  it.each(['requests', 'results'])('writes and deletes nothing through a link in place of %s', async (name) => {
    hushed();
    const other = join(base, 'other');
    mkdirSync(join(other, '.old.part'), { recursive: true });
    rmSync(join(dir, name), { recursive: true, force: true });
    symlinkSync(other, join(dir, name));
    await expect(folder.send(request, [])).rejects.toBeInstanceOf(PlainError);
    expect(readdirSync(other)).toEqual(['.old.part']);
    expect(existsSync(join(requests, 'b'))).toBe(false);
  });

  it('works in a folder she chose that is itself a link', async () => {
    const real = join(base, 'real');
    renameSync(dir, real);
    symlinkSync(real, dir);
    await folder.send(request, []);
    expect(existsSync(join(real, 'requests', 'b', 'request.json'))).toBe(true);
    put('b', 'one');
    folder.watch(waiting('b'));
    await folder.lookNow();
    expect(texts()).toEqual(['one']);
    expect(await folder.clear('b', [], sha(resultOf('b')))).toBe('cleared');
    expect(readdirSync(join(real, 'requests'))).toEqual([]);
  });

  it('is not held up by something left from another batch', async () => {
    const log = hushed();
    const left = join(requests, '.old.part');
    mkdirSync(left, { recursive: true });
    await refuse('rm', left, 'EACCES');
    await folder.send(request, []);
    expect(readdirSync(requests).sort()).toEqual(['.old.part', 'b']);
    expect(JSON.stringify(log.mock.calls)).toContain('EACCES');
    expect(JSON.stringify(log.mock.calls)).not.toContain(base);
  });

  it('answers in plain words when it cannot even tell which folder it is', async () => {
    hushed();
    folder = new HandoffFolder({
      dir: () => { throw new Error('no settings'); },
      onResult: async () => true,
      onProblem: () => {},
    });
    await expect(folder.send(request, [])).rejects.toBeInstanceOf(PlainError);
    await expect(folder.clear('b', [], null)).rejects.toBeInstanceOf(PlainError);
  });

  it('sends two at the same time', async () => {
    await Promise.all(['b', 'c', 'd'].map((id) => folder.send(requestFor(id), [{ name: 'a', from: sheet }])));
    expect(readdirSync(requests).sort()).toEqual(['b', 'c', 'd']);
  });
});

describe('looking for results', () => {
  it('passes on a file that is there when it starts to watch', async () => {
    put('b', 'one');
    folder.watch([{ id: 'b', waiting: false }]);
    await until(() => got.length === 1);
    expect(got).toEqual([{ id: 'b', text: 'one' }]);
  });

  it('hears of a new file without a look being asked for', async () => {
    folder.watch([{ id: 'b', waiting: false }]);
    await folder.lookNow();
    put('b', 'one');
    await until(() => got.length === 1);
  });

  it('waits for a file that is still being written', async () => {
    folder = make({ settleMs: 1500 });
    folder.watch(waiting('b'));
    await folder.lookNow();
    appendFileSync(resultOf('b'), 'half');
    await sleep(100);
    expect(got).toEqual([]);
    appendFileSync(resultOf('b'), ' and half');
    await until(() => got.length === 1);
    expect(texts()).toEqual(['half and half']);
  });

  it('follows no link and reads no giant, and says so once', async () => {
    const secret = join(base, 'secret.json');
    writeFileSync(secret, 'secret');
    symlinkSync(secret, resultOf('b'));
    writeFileSync(resultOf('c'), '');
    truncateSync(resultOf('c'), 3e9);
    mkdirSync(resultOf('d'));
    folder.watch(waiting('b', 'c', 'd'));
    for (let n = 0; n < 3; n++) await folder.lookNow();
    expect(got).toEqual([]);
    expect(problems.sort()).toEqual([['b', 'unreadable'], ['c', 'too-big'], ['d', 'unreadable']]);

    truncateSync(resultOf('c'), 2e9);                        // another version
    await folder.lookNow();
    expect(problems.filter(([id]) => id === 'c')).toHaveLength(2);
    put('c', 'good');
    await folder.lookNow();
    expect(texts()).toEqual(['good']);
  });

  it('does not wait for a pipe', async () => {
    execFileSync('mkfifo', [resultOf('b')]);
    folder.watch(waiting('b'));
    await folder.lookNow();
    expect(problems).toEqual([['b', 'unreadable']]);
  });

  it('takes a file of just the size that is allowed, and not one byte more', async () => {
    put('b', 'x'.repeat(RESULT_MAX_BYTES));
    put('c', 'x'.repeat(RESULT_MAX_BYTES + 1));
    folder.watch(waiting('b', 'c'));
    await folder.lookNow();
    expect(got.map((one) => [one.id, one.text.length])).toEqual([['b', RESULT_MAX_BYTES]]);
    expect(problems).toEqual([['c', 'too-big']]);
  });

  it('reads no more than was measured when the file grows meanwhile, and takes it once it is whole', async () => {
    const { open: real } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let asked = 0;
    vi.mocked(open).mockImplementationOnce(async (...args) => {
      const file = await real(...args);
      const read = file.read.bind(file) as (...rest: unknown[]) => Promise<{ bytesRead: number; buffer: Buffer }>;
      file.read = ((buffer: Buffer, offset: number, length: number, position: number) => {
        appendFileSync(resultOf('b'), ' and more');
        asked += length;
        return read(buffer, offset, length, position);
      }) as unknown as typeof file.read;
      return file;
    });
    put('b', 'some');
    folder.watch(waiting('b'));
    await until(() => got.length === 1);
    expect(asked).toBe(4);
    expect(texts()).toEqual(['some and more']);
  });

  it('passes the same bytes on once, and a second version as well', async () => {
    put('b', 'one');
    folder.watch(waiting('b'));
    await folder.lookNow();
    put('b', 'one');
    utimesSync(resultOf('b'), 1, 1);
    await folder.lookNow();
    expect(texts()).toEqual(['one']);
    put('b', 'two');
    await folder.lookNow();
    expect(texts()).toEqual(['one', 'two']);
  });

  it('passes a version on again when another has been there since, good or bad', async () => {
    folder.watch(waiting('b'));
    for (const text of ['one', 'two', 'one', 'x'.repeat(RESULT_MAX_BYTES + 1), 'one']) {
      put('b', text);
      await folder.lookNow();
    }
    expect(texts()).toEqual(['one', 'two', 'one', 'one']);
    expect(problems).toEqual([['b', 'too-big']]);
  });

  it('offers a result again until it is taken', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const answers = [async () => false, () => Promise.reject(new Error('locked')), async () => true];
    answer = () => answers.shift()!();
    put('b', 'one');
    folder = make({ pollMs: 20 });
    folder.watch(waiting('b'));
    await until(() => got.length === 3);
    await folder.lookNow();
    await folder.lookNow();
    expect(texts()).toEqual(['one', 'one', 'one']);
  });

  it('touches only batches in the list, by their exact name', async () => {
    put('c', 'not in the list');
    writeFileSync(join(results, 'result-b (1).json'), 'x');
    writeFileSync(join(results, '.result-b.json.icloud'), 'x');
    writeFileSync(join(dir, 'x.json'), 'outside');
    folder.watch(waiting('b', '/../../x', '../x'));
    await folder.lookNow();
    expect(got).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('never has two looks at once, and one asked for during another sees what is there by then', async () => {
    let inside = 0;
    let most = 0;
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    answer = async () => {
      most = Math.max(most, ++inside);
      await held;
      inside--;
      return true;
    };
    put('b', 'one');
    folder.watch(waiting('b'));
    await until(() => got.length === 1);
    const looks = [folder.lookNow(), folder.lookNow()];
    put('b', 'two');
    put('c', 'three');
    folder.watch(waiting('b', 'c'));
    await sleep(SETTLE * 3);
    expect(got).toHaveLength(1);
    letGo();
    await Promise.all(looks);
    expect(texts()).toEqual(['one', 'two', 'three']);
    expect(most).toBe(1);
  });

  it('leaves out a batch that is taken from the list during a look', async () => {
    put('b', 'one');
    put('c', 'two');
    answer = async () => {
      folder.watch(waiting('b'));
      return true;
    };
    folder.watch(waiting('b', 'c'));
    await folder.lookNow();
    expect(texts()).toEqual(['one']);
  });

  it.each([true, false])('is quiet while the folder is gone and goes on when it is back (waiting: %s)', async (is) => {
    const log = vi.spyOn(console, 'error');
    folder = make({ pollMs: 20 });
    folder.watch([{ id: 'b', waiting: is }]);
    await folder.lookNow();
    rmSync(dir, { recursive: true });
    await folder.lookNow();
    await sleep(60);
    expect(problems).toEqual([]);
    mkdirSync(results, { recursive: true });
    put('b', 'one');
    await until(() => got.length === 1);
    expect(log).not.toHaveBeenCalled();
  });

  it('hears of changes again in a folder that was removed and made anew', async () => {
    folder.watch(waiting('b'));
    await folder.lookNow();
    rmSync(results, { recursive: true });
    await folder.lookNow();
    mkdirSync(results);
    await folder.lookNow();
    put('b', 'one');                                         // nothing polls here, so only a live watcher can tell
    await until(() => got.length === 1);
  });

  it('notices a folder that was replaced when nothing is waiting', async () => {
    folder = make({ pollMs: 20 });
    folder.watch([{ id: 'b', waiting: false }]);
    await folder.lookNow();
    // The old folder lives on elsewhere, so its watcher hears of nothing.
    const fresh = join(base, 'fresh');
    mkdirSync(join(fresh, 'results'), { recursive: true });
    writeFileSync(join(fresh, 'results', resultFileName('b')), 'one');
    renameSync(dir, join(base, 'old'));
    renameSync(fresh, dir);
    await until(() => got.length === 1);
  });

  it('does not look through a link in place of results', async () => {
    const other = join(base, 'other');
    put('b', 'one');
    renameSync(results, other);
    symlinkSync(other, results);
    folder.watch(waiting('b'));
    await folder.lookNow();
    writeFileSync(join(other, resultFileName('b')), 'two');
    await sleep(SETTLE * 3);
    expect(got).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('tells no problem of a version that has gone by then', async () => {
    folder = make({ settleMs: 1000 });
    symlinkSync(base, resultOf('b'));
    put('c', 'old');
    await refuse('open', resultOf('c'), 'EACCES');
    folder.watch(waiting('b', 'c'));
    await sleep(100);
    rmSync(resultOf('b'));
    put('b', 'one');
    put('c', 'new');
    await folder.lookNow();
    allowAll();
    await folder.lookNow();
    await until(() => got.length === 2);
    // The new version of c can have been refused as well, but the old one is never told of.
    expect(problems.filter(([id]) => id === 'b')).toEqual([]);
    expect(problems.length).toBeLessThanOrEqual(1);
    expect(texts().sort()).toEqual(['new', 'one']);
  });

  it('goes on with the others when a problem cannot be told, and tells it again', async () => {
    hushed();
    writeFileSync(resultOf('b'), '');
    truncateSync(resultOf('b'), 3e9);
    put('c', 'one');
    onProblem = () => {
      onProblem = () => {};
      throw new Error('locked');
    };
    folder.watch(waiting('b', 'c'));
    for (let n = 0; n < 3; n++) await folder.lookNow();
    expect(texts()).toEqual(['one']);
    expect(problems).toEqual([['b', 'too-big'], ['b', 'too-big']]);
  });

  it('passes nothing on after stop', async () => {
    put('b', 'one');
    const look = (folder.watch(waiting('b')), folder.lookNow());
    await sleep(SETTLE / 3);
    folder.stop();
    await look;
    put('b', 'two');
    await folder.lookNow();
    await sleep(SETTLE * 3);
    expect(got).toEqual([]);
  });

  it('leaves no timer and no watcher after stop', async () => {
    const count = (kind: string) => process.getActiveResourcesInfo().filter((one) => one === kind).length;
    const timers = count('Timeout');
    const watchers = count('FSEventWrap');
    folder = make({ settleMs: NEVER, pollMs: NEVER });
    put('b', 'one');
    folder.watch(waiting('b'));
    // Not `until`, which has timers of its own.
    while (count('Timeout') < timers + 2 || count('FSEventWrap') < watchers + 1) await sleep(5);
    folder.stop();
    expect(count('Timeout')).toBe(timers);
    await folder.lookNow();
    while (count('FSEventWrap') > watchers) await sleep(5);
    expect(count('Timeout')).toBe(timers);
  });

  it('offers a result again after stop, because other data may be open by then', async () => {
    put('b', 'one');
    folder.watch(waiting('b'));
    await folder.lookNow();
    folder.stop();
    folder.watch(waiting('b'));
    await folder.lookNow();
    expect(texts()).toEqual(['one', 'one']);
  });

  it('can watch again after stop, and then waits in full for a file to settle', async () => {
    folder = make({ settleMs: 1500 });
    appendFileSync(resultOf('b'), 'half');
    folder.watch(waiting('b'));
    await sleep(50);
    folder.stop();
    folder.watch(waiting('b'));
    await sleep(50);
    appendFileSync(resultOf('b'), ' and half');
    await until(() => got.length === 1);
    expect(texts()).toEqual(['half and half']);
  });
});

describe('has', () => {
  it('knows a request that is there, one that is not, and a folder that is away', async () => {
    expect(await folder.has('b')).toBe(false);
    await folder.send(request, []);
    expect([await folder.has('b'), await folder.has('c')]).toEqual([true, false]);
    renameSync(dir, join(base, 'away'));
    expect(await folder.has('b')).toBe('away');
  });

  it('does not take a request it cannot reach for one that is not there', async () => {
    await folder.send(request, []);
    await refuse('lstat', join(requests, 'b'), 'EACCES');
    await expect(folder.has('b')).rejects.toThrow();
    await expect(folder.has('../b')).rejects.toThrow();
  });
});

describe('clear', () => {
  beforeEach(async () => {
    const sheet = join(base, 'sheet');
    writeFileSync(sheet, 'x');
    await folder.send(request, [{ name: 'sheet.docx', from: sheet }]);
    put('b', 'one');
  });

  it('removes a batch and its result', async () => {
    await folder.clear('b', ['sheet.docx'], sha(resultOf('b')));
    expect(readdirSync(requests)).toEqual([]);
    expect(readdirSync(results)).toEqual([]);
    expect(await folder.clear('b', ['sheet.docx'], null)).toBe('cleared');
  });

  it('removes what Finder leaves in a folder she has looked into', async () => {
    writeFileSync(join(requests, 'b', '.DS_Store'), 'x');
    writeFileSync(join(requests, 'b', 'files', '.DS_Store'), 'x');
    expect(await folder.clear('b', ['sheet.docx'], null)).toBe('cleared');
    expect(readdirSync(requests)).toEqual([]);
  });

  it.each(['requests', 'results'])('deletes nothing through a link in place of %s', async (name) => {
    hushed();
    const read = sha(resultOf('b'));
    const other = join(base, 'other');
    renameSync(join(dir, name), other);
    symlinkSync(other, join(dir, name));
    await expect(folder.clear('b', ['sheet.docx'], read)).rejects.toBeInstanceOf(PlainError);
    expect(existsSync(join(requests, 'b', 'request.json'))).toBe(true);
    expect(existsSync(resultOf('b'))).toBe(true);
  });

  it.each(['EACCES', 'EIO'])('does not take a request it cannot reach for one that is gone: %s', async (code) => {
    hushed();
    for (const path of [requests, join(requests, 'b'), join(requests, 'b', 'request.json')]) {
      await refuse('lstat', path, code);
      await expect(folder.clear('b', ['sheet.docx'], sha(resultOf('b')))).rejects.toBeInstanceOf(PlainError);
      expect(existsSync(join(requests, 'b', 'request.json'))).toBe(true);
      expect(existsSync(resultOf('b'))).toBe(true);
    }
    allowAll();
    expect(await folder.clear('b', ['sheet.docx'], sha(resultOf('b')))).toBe('cleared');
    expect(existsSync(resultOf('b'))).toBe(false);
  });

  it('is not done while the result cannot be read', async () => {
    hushed();
    const read = sha(resultOf('b'));
    for (const what of ['lstat', 'open'] as const) {
      await refuse(what, resultOf('b'), 'EACCES');
      await expect(folder.clear('b', ['sheet.docx'], read)).rejects.toBeInstanceOf(PlainError);
      allowAll();
    }
    expect(await folder.clear('b', ['sheet.docx'], read)).toBe('cleared');
    expect(existsSync(resultOf('b'))).toBe(false);
  });

  it('is not done while the result is being written', async () => {
    hushed();
    const read = sha(resultOf('b'));
    const { open: real } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(open).mockImplementationOnce((...args) => {
      appendFileSync(resultOf('b'), ' and more');
      return real(...args);
    });
    await expect(folder.clear('b', ['sheet.docx'], read)).rejects.toBeInstanceOf(PlainError);
    expect(readFileSync(resultOf('b'), 'utf8')).toBe('one and more');
  });

  it('clears only what is its own', async () => {
    writeFileSync(join(requests, 'b', 'my notes.txt'), 'x');
    await folder.clear('b', ['sheet.docx'], sha(resultOf('b')));
    expect(readdirSync(join(requests, 'b'))).toEqual(['my notes.txt']);
    expect(existsSync(resultOf('b'))).toBe(false);
  });

  it('keeps a file that somebody else put beside the copies', async () => {
    writeFileSync(join(requests, 'b', 'files', 'hers.docx'), 'x');
    await folder.clear('b', ['sheet.docx', '../../../hers', 'not there'], null);
    expect(readdirSync(join(requests, 'b'))).toEqual(['files']);
    expect(readdirSync(join(requests, 'b', 'files'))).toEqual(['hers.docx']);
  });

  it('leaves a result that was not read, or is not the one that was', async () => {
    const read = sha(resultOf('b'));
    await folder.clear('b', ['sheet.docx'], null);
    expect(existsSync(resultOf('b'))).toBe(true);
    put('b', 'two');
    await folder.clear('b', ['sheet.docx'], read);
    expect(readFileSync(resultOf('b'), 'utf8')).toBe('two');
  });

  it('goes through no link', async () => {
    const other = join(base, 'other');
    renameSync(join(requests, 'b'), other);
    symlinkSync(other, join(requests, 'b'));
    const kept = join(base, 'kept.json');
    renameSync(resultOf('b'), kept);
    symlinkSync(kept, resultOf('b'));
    hushed();
    await expect(folder.clear('b', ['sheet.docx'], sha(kept))).rejects.toBeInstanceOf(PlainError);
    expect(readdirSync(other).sort()).toEqual(['READ ME.txt', 'files', 'request.json']);
    expect(existsSync(kept)).toBe(true);
  });

  it.each([
    ['the batch is a link', () => {
      renameSync(join(requests, 'b'), join(base, 'other'));
      symlinkSync(join(base, 'other'), join(requests, 'b'));
    }],
    ['request.json is a link', () => {
      renameSync(join(requests, 'b', 'request.json'), join(base, 'other.json'));
      symlinkSync(join(base, 'other.json'), join(requests, 'b', 'request.json'));
    }],
    ['request.json is a folder', () => {
      rmSync(join(requests, 'b', 'request.json'));
      mkdirSync(join(requests, 'b', 'request.json'));
    }],
  ])('keeps the result when the request stays, because %s', async (_, change) => {
    hushed();
    change();
    await expect(folder.clear('b', ['sheet.docx'], sha(resultOf('b')))).rejects.toBeInstanceOf(PlainError);
    expect(existsSync(join(requests, 'b', 'request.json'))).toBe(true);
    expect(existsSync(resultOf('b'))).toBe(true);
  });

  it('says that the hand-off folder is away, and touches nothing', async () => {
    const away = join(base, 'away');
    renameSync(dir, away);
    expect(await folder.clear('b', ['sheet.docx'], 'x')).toBe('away');
    expect(existsSync(dir)).toBe(false);
    renameSync(away, dir);
    expect(await folder.clear('b', ['sheet.docx'], sha(resultOf('b')))).toBe('cleared');
    rmSync(requests, { recursive: true });
    rmSync(results, { recursive: true });
    expect(await folder.clear('b', ['sheet.docx'], 'x')).toBe('cleared');
  });

  it('refuses an id that could lead elsewhere', async () => {
    await expect(folder.clear('../requests/b', [], null)).rejects.toThrow();
    expect(existsSync(join(requests, 'b', 'request.json'))).toBe(true);
  });
});
