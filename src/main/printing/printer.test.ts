import type { BrowserWindow } from 'electron';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlainError } from '../plain-error';
import { BACKUP_LIMIT_MS } from '../vault/backup';
import { html } from './html';
import { pdfName, Printer } from './printer';

const electron = vi.hoisted(() => ({
  windows: [] as { options: { show: boolean }; destroyed: boolean }[],
  load: async () => {},
  pdf: async () => Buffer.from('%PDF'),
  printed: [true, ''] as [boolean, string] | null, // null while the print window is open
  save: vi.fn(),
  print: vi.fn(),
}));

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return { ...real, rename: vi.fn(real.rename) };
});

vi.mock('electron', () => ({
  app: { isPackaged: true },
  protocol: {},
  dialog: { showSaveDialog: electron.save },
  BrowserWindow: class {
    destroyed = false;
    webContents = {
      on() {},
      setWindowOpenHandler() {},
      printToPDF: () => electron.pdf(),
      print: (options: unknown, done: (...result: [boolean, string]) => void) => {
        electron.print(options);
        if (electron.printed) done(...electron.printed);
      },
    };
    constructor(readonly options: { show: boolean }) {
      electron.windows.push(this);
    }
    loadURL = () => electron.load();
    destroy = () => (this.destroyed = true);
  },
}));

const FAILED = 'Printing did not work. Please try again.';
const doc = { title: 'Enzyme lab', body: html`<h1>Enzyme lab</h1>` };
const mainWindow = {} as BrowserWindow;
const held: Promise<unknown>[] = [];
const holdQuit = <T>(work: Promise<T>) => {
  held.push(work);
  return work;
};
const printer = new Printer({ mainWindow: () => mainWindow, holdQuit });

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'th-print-'));
  electron.windows.length = 0;
  electron.load = async () => {};
  electron.pdf = async () => Buffer.from('%PDF');
  electron.printed = [true, ''];
  electron.save.mockReset();
  electron.print.mockReset();
  held.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const allDestroyed = () => electron.windows.length > 0 && electron.windows.every((win) => win.destroyed);

it('prints from a hidden window, which is gone afterwards', async () => {
  await expect(printer.output(doc, 'printer')).resolves.toEqual({ savedAs: null });
  expect(electron.windows.map((win) => win.options.show)).toEqual([false]);
  expect(allDestroyed()).toBe(true);
});

it('tells the print window about the paper', async () => {
  await printer.output({ ...doc, landscape: true }, 'printer');
  expect(electron.print).toHaveBeenCalledWith({ pageSize: 'Letter', landscape: true });
});

it('does not call it a failure when she closes the print window', async () => {
  electron.printed = [false, 'Print job canceled'];
  await expect(printer.output(doc, 'printer')).resolves.toEqual({ savedAs: null });
});

it('says so when printing fails, and still removes the window', async () => {
  electron.printed = [false, 'Invalid printer settings'];
  await expect(printer.output(doc, 'printer')).rejects.toThrow(FAILED);
  electron.load = async () => Promise.reject(new Error('ERR_FAILED'));
  await expect(printer.pdf(doc)).rejects.toThrow(FAILED);
  expect(electron.windows).toHaveLength(2);
  expect(allDestroyed()).toBe(true);
});

describe('a PDF that never finishes', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  it.each(['load', 'pdf'] as const)('fails after ten seconds when the %s hangs, and its window goes', async (step) => {
    electron[step] = () => new Promise<never>(() => {});
    let error: unknown;
    void printer.pdf(doc).catch((reason) => (error = reason));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(error).toBeUndefined();
    expect(allDestroyed()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toEqual(new PlainError(FAILED));
    expect(allDestroyed()).toBe(true);
  });

  it('leaves a quit time for its backup, and writes no file', async () => {
    electron.save.mockResolvedValue({ canceled: false, filePath: path.join(dir, 'mine.pdf') });
    electron.pdf = () => new Promise<never>(() => {});
    const saving = expect(printer.output(doc, 'file')).rejects.toThrow(FAILED);
    while (held.length === 0) await new Promise(setImmediate);
    let released = false;
    void held[0]!.catch(() => (released = true));
    await vi.advanceTimersByTimeAsync(BACKUP_LIMIT_MS - 5_000);
    expect(released).toBe(true);
    await saving;
    expect(readdirSync(dir)).toEqual([]);
  });

  it('does not hurry a print window that stays open', async () => {
    electron.printed = null;
    let ended = false;
    void printer.output(doc, 'printer').finally(() => (ended = true));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(electron.print).toHaveBeenCalledOnce();
    expect(ended).toBe(false);
  });
});

describe('saving as PDF', () => {
  it('writes the file she chose, over the app’s own window', async () => {
    const filePath = path.join(dir, 'mine.pdf');
    writeFileSync(filePath, 'old');
    electron.save.mockResolvedValue({ canceled: false, filePath });
    await expect(printer.output(doc, 'file')).resolves.toEqual({ savedAs: filePath });
    expect(readFileSync(filePath, 'utf8')).toBe('%PDF');
    expect(electron.save).toHaveBeenCalledWith(mainWindow, expect.objectContaining({ defaultPath: 'Enzyme lab.pdf' }));
    expect(held).toHaveLength(1);
  });

  it('writes nothing if she cancels', async () => {
    electron.save.mockResolvedValue({ canceled: true, filePath: '' });
    await expect(printer.output(doc, 'file')).resolves.toEqual({ savedAs: null });
    expect(electron.windows).toEqual([]);
    expect(held).toEqual([]);
  });

  it('holds up a quit from the moment she has chosen until the file is there', async () => {
    const filePath = path.join(dir, 'mine.pdf');
    electron.save.mockResolvedValue({ canceled: false, filePath });
    let loaded = () => {};
    electron.load = () => new Promise<void>((done) => (loaded = done));
    const saving = printer.output(doc, 'file');
    await vi.waitFor(() => expect(electron.windows).toHaveLength(1));
    expect(held).toHaveLength(1);
    loaded();
    await held[0];
    expect(readFileSync(filePath, 'utf8')).toBe('%PDF');
    await saving;
  });

  it('leaves a good file alone when the new one cannot be written, and logs no name', async () => {
    const filePath = path.join(dir, 'Enzyme lab.pdf');
    writeFileSync(filePath, 'good');
    vi.mocked(rename).mockRejectedValueOnce(
      Object.assign(new Error(`EACCES: permission denied, rename '${filePath}'`), { code: 'EACCES', dest: filePath }),
    );
    electron.save.mockResolvedValue({ canceled: false, filePath });
    await expect(printer.output(doc, 'file')).rejects.toThrow('The PDF could not be saved. Choose another folder, or try again.');
    expect(readFileSync(filePath, 'utf8')).toBe('good');
    expect(readdirSync(dir)).toEqual(['Enzyme lab.pdf']);
    expect(vi.mocked(console.error).mock.calls).toEqual([['A PDF could not be saved:', 'EACCES']]);
  });

  it.each([
    ['notes', 'notes.pdf'],
    ['v1.2', 'v1.2.pdf'],
    ['Notes.PDF', 'Notes.PDF'],
  ])('saves %s as %s', async (typed, name) => {
    electron.save.mockResolvedValue({ canceled: false, filePath: path.join(dir, typed) });
    await expect(printer.output(doc, 'file')).resolves.toEqual({ savedAs: path.join(dir, name) });
    expect(readdirSync(dir)).toEqual([name]);
  });

  it('does not add .pdf where that would replace a file she was not asked about', async () => {
    writeFileSync(path.join(dir, 'notes.pdf'), 'hers');
    electron.save.mockResolvedValue({ canceled: false, filePath: path.join(dir, 'notes') });
    await expect(printer.output(doc, 'file')).resolves.toEqual({ savedAs: path.join(dir, 'notes') });
    expect(readFileSync(path.join(dir, 'notes.pdf'), 'utf8')).toBe('hers');
  });
});

describe('saving another file', () => {
  const file = { title: 'Lab/report: Period 3', extension: 'csv', kind: 'scores file', bytes: Buffer.from('Name,Percent') } as const;

  it('writes the bytes, and holds up a quit meanwhile', async () => {
    electron.save.mockResolvedValue({ canceled: false, filePath: path.join(dir, 'scores') });
    await expect(printer.saveFile(file)).resolves.toEqual({ savedAs: path.join(dir, 'scores.csv') });
    expect(readFileSync(path.join(dir, 'scores.csv'), 'utf8')).toBe('Name,Percent');
    expect(electron.save).toHaveBeenCalledWith(mainWindow, {
      defaultPath: 'Lab report Period 3.csv',
      filters: [{ name: 'scores file', extensions: ['csv'] }],
    });
    expect(held).toHaveLength(1);
    expect(electron.windows).toEqual([]);
  });

  it('says what could not be saved, and logs no name', async () => {
    vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error('EACCES'), { code: 'EACCES' }));
    electron.save.mockResolvedValue({ canceled: false, filePath: path.join(dir, 'scores.csv') });
    await expect(printer.saveFile(file)).rejects.toThrow('The scores file could not be saved. Choose another folder, or try again.');
    expect(vi.mocked(console.error).mock.calls).toEqual([['A scores file could not be saved:', 'EACCES']]);
  });
});

describe('pdfName', () => {
  it.each([
    ['Café lab', 'Café lab.pdf'],
    ['DNA/RNA: what\\is "it"?*<>|', 'DNA RNA what is it.pdf'],
    ['line\none\u0000', 'line one.pdf'],
    ['..hidden. ', 'hidden.pdf'],
    ['???', 'Document.pdf'],
  ])('%j becomes %s', (title, name) => expect(pdfName(title)).toBe(name));

  it('keeps a long title short enough for a file name, and whole characters', () => {
    const name = pdfName('👩🏽‍🔬'.repeat(300));
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(240);
    expect(name).toMatch(/^(👩🏽‍🔬)+\.pdf$/u);
  });
});
