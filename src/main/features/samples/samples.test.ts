import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcInvoke, IpcReply } from '../../../shared/ipc-contract';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { Attachments } from '../../vault/attachments';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { registerSamples } from '.';
import { readSampleBytes } from './samples';
import { makeLockedPdf, makePdf } from './testing';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners, system, thumbnails, opened } = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(),
  system: { isMac: false },
  thumbnails: { from: [] as string[] },
  /** Every PDF the reader was asked to open. */
  opened: [] as { destroyed: boolean }[],
}));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  nativeImage: {
    createThumbnailFromPath: async (path: string) => {
      thumbnails.from.push(path);
      return { toJPEG: () => Buffer.from([0xff, 0xd8, 0xff, 9]) };
    },
  },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));
vi.mock('unpdf', async (importOriginal) => {
  const real = await importOriginal<typeof import('unpdf')>();
  return {
    ...real,
    getResolvedPDFJS: async () => {
      const reader = await real.getResolvedPDFJS();
      const getDocument = (...args: Parameters<typeof reader.getDocument>) => {
        const task = reader.getDocument(...args);
        opened.push(task);
        return task;
      };
      return { ...reader, getDocument };
    },
  };
});
vi.mock('../../platform', () => ({
  isWindows: false,
  get isMac() {
    return system.isMac;
  },
}));

const MB = 1024 * 1024;
/** The head of a JPEG, as a camera writes it: first a note of its own, which holds a small picture, then the size. */
const jpegHead = (width: number, height: number) => {
  const size = (w: number, h: number) => [0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0];
  const small = [0xff, 0xd8, ...size(9000, 9000)];
  return Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, small.length + 2, ...small, 0xff, ...size(width, height)]);
};
const jpeg = (size = 200, width = 2000, height = 1500) => {
  const head = jpegHead(width, height);
  return Buffer.concat([head, Buffer.alloc(size - head.length, 7)]);
};
const AT = '2027-01-08T15:00:00.000Z';

let root: string;
let dir: string;
let vault: Vault;
let attachments: Attachments;
let steps: string[];
let logged: ReturnType<typeof vi.spyOn>;

const ask = async <K extends keyof IpcInvoke>(channel: K, payload: IpcInvoke[K][0]) =>
  (await listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload)) as IpcReply<IpcInvoke[K][1]>;
const value = async <K extends keyof IpcInvoke>(channel: K, payload: IpcInvoke[K][0]) => {
  const reply = await ask(channel, payload);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
};

const files = () => {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
};
const rows = () => vault.read((db) => db.all<{ id: string }>('SELECT id FROM sample')).length;

type Added = IpcInvoke['samples:add'][0];
const sample = (over: Partial<Added> = {}): Added => ({
  studentId: 'ana', assignmentId: null, title: 'Osmosis report', type: 'image/jpeg', bytes: jpeg(), thumb: jpeg(50), ...over,
});

beforeEach(async () => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-samples-'));
  const paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  dir = paths.attachmentsDir;
  vault = new Vault(paths, { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  await vault.create('correct horse', 'AAAAAAAAAAAAAAAAAAAAAAAA');
  attachments = new Attachments({ dir });
  vault.write((db) => {
    for (const [id, code] of [['ana', 'S-01'], ['bo', 'S-02']]) {
      db.run('INSERT INTO student(id, code, name, sort_name, created_at) VALUES(?, ?, ?, ?, ?)', [id, code, id, id, AT]);
      db.run("INSERT INTO class(id, name, position, created_at) VALUES(?, 'P', 0, ?)", [`class-${id}`, AT]);
      db.run('INSERT INTO enrolment(class_id, student_id) VALUES(?, ?)', [`class-${id}`, id]);
      db.run("INSERT INTO assignment(id, title, day, created_at) VALUES(?, 'Lab', '2027-01-05', ?)", [`lab-${id}`, AT]);
      db.run('INSERT INTO assignment_class(assignment_id, class_id) VALUES(?, ?)', [`lab-${id}`, `class-${id}`]);
    }
  }, ['student']);
  steps = [];
  const flush = vault.flush.bind(vault);
  vi.spyOn(vault, 'flush').mockImplementation(async () => {
    await flush();
    steps.push('flushed');
  });
  const remove = attachments.remove.bind(attachments);
  vi.spyOn(attachments, 'remove').mockImplementation(async (ids) => {
    steps.push('files removed');
    await remove(ids);
  });
  system.isMac = false;
  thumbnails.from = [];
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  registerSamples({
    vault,
    attachments,
    clock: { now: () => new Date('2027-01-08T15:00:00') },
    holdQuit: (work: Promise<unknown>) => work,
  } as unknown as FeatureContext);
});

afterEach(async () => {
  await vault.lock();
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('samples:add', () => {
  it('keeps an encrypted copy and its thumbnail, and lists the newest first', async () => {
    const { id } = await value('samples:add', sample({ title: ' Osmosis report ' }));
    const pdf = makePdf({ pages: 50 });
    const second = await value('samples:add', sample({ type: 'application/pdf', bytes: pdf, assignmentId: 'lab-ana' }));

    expect(await value('samples:list', { studentId: 'ana' })).toEqual([
      { id: second.id, studentId: 'ana', assignmentId: 'lab-ana', title: 'Osmosis report', type: 'application/pdf', day: '2027-01-08' },
      { id, studentId: 'ana', assignmentId: null, title: 'Osmosis report', type: 'image/jpeg', day: '2027-01-08' },
    ]);
    expect(await value('samples:list', { studentId: 'bo' })).toEqual([]);
    expect(Buffer.from(await value('samples:bytes', { id }))).toEqual(jpeg());
    expect(Buffer.from((await value('samples:thumb', { id }))!)).toEqual(jpeg(50));
    expect(await readSampleBytes({ vault, attachments }, second.id)).toEqual(pdf);
    for (const name of files()) expect(readFileSync(join(dir, name)).includes('%PDF')).toBe(false);
  });

  it.each([
    ['text that says it is a picture', { bytes: Buffer.from('only text') }],
    ['text that says it is a PDF', { type: 'application/pdf' as const, bytes: Buffer.from('only text') }],
    ['a PDF that says it is a picture', { bytes: makePdf() }],
    ['a picture that says it is a PDF', { type: 'application/pdf' as const }],
    ['nothing', { bytes: Buffer.alloc(0) }],
    ['a picture that is too wide', { bytes: jpeg(200, 2001, 100) }],
    ['a picture that is too high', { bytes: jpeg(200, 100, 2001) }],
    ['a picture that ends before its size', { bytes: jpeg().subarray(0, 24) }],
    ['a picture without a size', { bytes: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 7)]) }],
    ['a PDF that is damaged', { type: 'application/pdf' as const, bytes: Buffer.from('%PDF-1.4 and no more') }],
    ['a thumbnail that is no JPEG', { thumb: Buffer.from('only text') }],
    ['a thumbnail that is too large', { thumb: jpeg(MB + 1) }],
  ])('refuses %s', async (_, over) => {
    expect((await ask('samples:add', sample(over))).ok).toBe(false);
    expect([files(), rows()]).toEqual([[], 0]);
  });

  it('refuses what is over the limits, in words', async () => {
    expect(await ask('samples:add', sample({ bytes: jpeg(10 * MB + 1) }))).toMatchObject({
      message: 'This file is larger than 10 MB. Make a smaller copy, and add that.',
    });
    expect(await ask('samples:add', sample({ type: 'application/pdf', bytes: makePdf({ pages: 51 }) }))).toMatchObject({
      message: 'That PDF has 51 pages. Save a copy with 50 or fewer, and add that.',
    });
    expect(await ask('samples:add', sample({ type: 'application/pdf', bytes: makeLockedPdf() }))).toMatchObject({
      message: 'That PDF is locked with a password. Save a copy without one, and add that.',
    });
    // The reader lets go of each, also of one it could not open.
    expect(opened.slice(-2).map(({ destroyed }) => destroyed)).toEqual([true, true]);
    expect([files(), rows()]).toEqual([[], 0]);
    expect((await ask('samples:add', sample({ bytes: jpeg(10 * MB) }))).ok).toBe(true);
  });

  it('refuses a student who is gone and an assignment of somebody else', async () => {
    expect((await ask('samples:add', sample({ studentId: 'nobody' }))).ok).toBe(false);
    expect((await ask('samples:add', sample({ assignmentId: 'lab-bo' }))).ok).toBe(false);
    expect([files(), rows()]).toEqual([[], 0]);
  });

  it('removes the files if the row cannot be written, and logs no name or path', async () => {
    vi.spyOn(vault, 'write').mockImplementation(() => {
      throw new Error(`Osmosis report ${dir}`);
    });
    expect(await ask('samples:add', sample())).toMatchObject({ ok: false });
    expect(files()).toEqual([]);
    const log = inspect(logged.mock.calls);
    expect(log).not.toContain('Osmosis');
    expect(log).not.toContain(root);
  });

  it('removes the files if the app locked while they were written', async () => {
    const write = attachments.write.bind(attachments);
    vi.spyOn(attachments, 'write').mockImplementation(async (id, part, ...rest) => {
      await write(id, part, ...rest);
      if (part === 'thumb') await vault.lock();
    });
    expect(await ask('samples:add', sample())).toEqual({ ok: false, message: "Teacher's Helper is locked." });
    expect(files()).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
    await vault.unlock('correct horse');
    expect(rows()).toBe(0);
  });

  it('removes the first file if the second cannot be written', async () => {
    const write = attachments.write.bind(attachments);
    vi.spyOn(attachments, 'write').mockImplementation(async (id, part, ...rest) => {
      if (part === 'thumb') throw Object.assign(new Error(dir), { code: 'ENOSPC' });
      await write(id, part, ...rest);
    });
    expect((await ask('samples:add', sample())).ok).toBe(false);
    expect([files(), rows()]).toEqual([[], 0]);
    expect(logged.mock.calls).toEqual([['samples:add failed', 'ENOSPC']]);
  });

  it('says what went wrong first, also if the files cannot be removed again', async () => {
    vi.spyOn(attachments, 'write').mockRejectedValue(Object.assign(new Error(dir), { code: 'ENOSPC' }));
    vi.spyOn(attachments, 'remove').mockRejectedValue(Object.assign(new Error(dir), { code: 'EPERM' }));
    expect((await ask('samples:add', sample())).ok).toBe(false);
    expect(logged.mock.calls).toEqual([
      ['The files of a work sample could not be removed', 'EPERM'],
      ['samples:add failed', 'ENOSPC'],
    ]);
  });

  it('writes one sample at a time, each with its row before the next', async () => {
    const before: number[] = [];
    const write = attachments.write.bind(attachments);
    vi.spyOn(attachments, 'write').mockImplementation((id, part, ...rest) => {
      if (part === 'file') before.push(rows());
      return write(id, part, ...rest);
    });
    await Promise.all([value('samples:add', sample()), ask('samples:add', sample({ thumb: jpeg(MB + 1) })), value('samples:add', sample())]);
    expect(before).toEqual([0, 1]);
  });
});

describe('a sample that is there', () => {
  let id: string;
  beforeEach(async () => {
    ({ id } = await value('samples:add', sample()));
  });
  const only = async () => (await value('samples:list', { studentId: 'ana' }))[0];

  it('takes a new title and assignment', async () => {
    await value('samples:update', { id, title: ' Cell model ', assignmentId: 'lab-ana' });
    expect(await only()).toMatchObject({ title: 'Cell model', assignmentId: 'lab-ana' });
    expect(await ask('samples:update', { id, title: '  ', assignmentId: null })).toEqual({ ok: false, message: 'Type a title.' });
    expect((await ask('samples:update', { id, title: 'x'.repeat(201), assignmentId: null })).ok).toBe(false);
    expect((await ask('samples:update', { id, title: 'Cell model', assignmentId: 'lab-bo' })).ok).toBe(false);
    expect(await only()).toMatchObject({ title: 'Cell model', assignmentId: 'lab-ana' });
  });

  it('keeps an assignment that is no longer of a class of theirs', async () => {
    await value('samples:update', { id, title: 'Cell model', assignmentId: 'lab-ana' });
    vault.write((db) => db.run("DELETE FROM class WHERE id = 'class-ana'"), ['class']);
    await value('samples:update', { id, title: 'Cell', assignmentId: 'lab-ana' });
    expect(await only()).toMatchObject({ title: 'Cell', assignmentId: 'lab-ana' });
  });

  it('is deleted with both files, once the row is gone from the disk', async () => {
    steps = [];
    await value('samples:delete', { id });
    expect([files(), rows()]).toEqual([[], 0]);
    expect(steps).toEqual(['flushed', 'files removed']);
    // What a field still sends for one that has just been deleted is nothing to tell her about.
    await value('samples:update', { id, title: 'Too late', assignmentId: null });
    expect((await ask('samples:bytes', { id })).ok).toBe(false);
  });

  it('gets a thumbnail if it has none, or a damaged one', async () => {
    const thumb = join(dir, `${id}.thumb.tha`);
    rmSync(thumb);
    expect(await value('samples:thumb', { id })).toBeNull();
    writeFileSync(thumb, 'damaged');
    expect(await value('samples:thumb', { id })).toBeNull();

    expect((await ask('samples:setThumb', { id, thumb: Buffer.from('only text') })).ok).toBe(false);
    await value('samples:setThumb', { id, thumb: jpeg(60) });
    expect(Buffer.from((await value('samples:thumb', { id }))!)).toEqual(jpeg(60));
    expect((await ask('samples:setThumb', { id: 'nothing', thumb: jpeg() })).ok).toBe(false);
  });

  it('leaves no thumbnail if it is deleted while one is written', async () => {
    const write = attachments.write.bind(attachments);
    vi.spyOn(attachments, 'write').mockImplementation(async (...args) => {
      await value('samples:delete', { id });
      await write(...args);
    });
    await ask('samples:setThumb', { id, thumb: jpeg() });
    expect(files()).toEqual([]);
  });

  it('says so if its file is damaged or gone', async () => {
    const message = 'This work sample could not be opened.';
    writeFileSync(join(dir, `${id}.tha`), 'damaged');
    expect(await ask('samples:bytes', { id })).toEqual({ ok: false, message });
    rmSync(join(dir, `${id}.tha`));
    expect(await ask('samples:bytes', { id })).toEqual({ ok: false, message });
  });
});

describe('samples:readHeic', () => {
  const put = (bytes: Buffer) => {
    mkdirSync(join(root, 'desk'), { recursive: true });
    const path = join(root, 'desk', 'photo.heic');
    writeFileSync(path, bytes);
    return path;
  };
  const heic = () => put(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40)]));

  it('is refused anywhere but on a Mac', async () => {
    expect(await ask('samples:readHeic', { path: heic() })).toEqual({
      ok: false,
      message: 'HEIC photos can only be read on a Mac. Save the photo as a JPEG, and add that.',
    });
    expect(thumbnails.from).toEqual([]);
  });

  it('gives a JPEG on a Mac, and only of a HEIC file', async () => {
    system.isMac = true;
    const path = heic();
    expect([...(await value('samples:readHeic', { path }))]).toEqual([0xff, 0xd8, 0xff, 9]);
    expect(thumbnails.from).toEqual([path]);
    expect((await ask('samples:readHeic', { path: put(Buffer.from('a text that is long enough')) })).ok).toBe(false);
    expect((await ask('samples:readHeic', { path: join(root, 'not there') })).ok).toBe(false);
    expect(thumbnails.from).toEqual([path]);
    expect(inspect(logged.mock.calls)).not.toContain(root);
  });
});
