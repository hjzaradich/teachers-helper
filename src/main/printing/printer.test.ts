import type { BrowserWindow } from 'electron';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { html } from './html';
import { pdfName, Printer } from './printer';

const electron = vi.hoisted(() => ({
  windows: [] as { options: { show: boolean }; destroyed: boolean }[],
  load: async () => {},
  printed: [true, ''] as [boolean, string],
  save: vi.fn(),
}));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  protocol: {},
  dialog: { showSaveDialog: electron.save },
  BrowserWindow: class {
    destroyed = false;
    webContents = {
      on() {},
      setWindowOpenHandler() {},
      printToPDF: async () => Buffer.from('%PDF'),
      print: (_options: unknown, done: (...result: [boolean, string]) => void) => done(...electron.printed),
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
  electron.printed = [true, ''];
  electron.save.mockReset();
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

  it('leaves a good file alone when the new one cannot be written', async () => {
    const filePath = path.join(dir, 'mine.pdf');
    writeFileSync(filePath, 'good');
    mkdirSync(`${filePath}.tmp`); // makes the write fail
    electron.save.mockResolvedValue({ canceled: false, filePath });
    await expect(printer.output(doc, 'file')).rejects.toThrow('The PDF could not be saved. Choose another folder, or try again.');
    expect(readFileSync(filePath, 'utf8')).toBe('good');
    expect(readdirSync(dir)).toContain('mine.pdf');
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
