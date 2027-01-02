import type { ElectronApplication } from '@playwright/test';
import { completeFirstRun, expect, lastPdfText, test } from './fixtures';

const INCH = 72;

const printSample = (app: ElectronApplication, landscape = false) =>
  app.evaluate((_, l) => (globalThis as any).__thTest.printSample(l), landscape);

// Each page's size in inches.
async function lastPdfPages(app: ElectronApplication): Promise<number[][]> {
  const { getDocumentProxy } = await import('unpdf');
  const base64: string = await app.evaluate(() => (globalThis as any).__thTest.pdfs.at(-1).base64);
  const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(base64, 'base64')));
  const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
  return pages.map(({ view: [left, top, right, bottom] }) => [(right - left) / INCH, (bottom - top) / INCH]);
}

test('a document becomes a PDF, with text as it was typed and a number on each page', async ({ launchApp }) => {
  const { app } = await launchApp();
  expect(await printSample(app)).toEqual({ savedAs: null });
  const text = await lastPdfText(app);
  expect(text).toContain('Café & <b>');
  expect(text).toContain('Page 1 of 2');
  expect(text).toContain('Page 2 of 2');
  expect(await lastPdfPages(app)).toEqual([[8.5, 11], [8.5, 11]]);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test('a document can be on its side', async ({ launchApp }) => {
  const { app } = await launchApp();
  await printSample(app, true);
  expect((await lastPdfPages(app))[0]).toEqual([11, 8.5]);
});

test('the window it is drawn in is as shut in as the main one, and runs no scripts', async ({ launchApp }) => {
  const { app } = await launchApp();
  await app.evaluate(({ app, BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows()[0]!;
    app.once('browser-window-created', (_event, win) => {
      const { webContents } = win;
      const { preload, sandbox, contextIsolation, nodeIntegration, javascript } = (webContents as any).getLastWebPreferences();
      (globalThis as any).__printWindow = {
        prefs: { preload, sandbox, contextIsolation, nodeIntegration, javascript },
        behindNetworkBlock: webContents.session === main.webContents.session,
        visible: win.isVisible(),
      };
      webContents.once('did-finish-load', () => {
        (globalThis as any).__printWindow.guarded = webContents.listenerCount('will-frame-navigate') > 0;
      });
    });
  });
  await printSample(app);
  expect(await app.evaluate(() => (globalThis as any).__printWindow)).toEqual({
    prefs: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
    behindNetworkBlock: true,
    visible: false,
    guarded: true,
  });
});

test('a page that crashes is reported, and its window goes', async ({ launchApp }) => {
  const { app } = await launchApp();
  await app.evaluate(({ app }) => {
    app.once('browser-window-created', (_event, { webContents }) => {
      webContents.once('dom-ready', () => webContents.forcefullyCrashRenderer());
    });
  });
  await expect(printSample(app)).rejects.toThrow('Printing did not work. Please try again.');
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test('a print that never ends holds up neither a lock nor a quit', async ({ launchApp }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, 'correct horse');
  await app.evaluate(({ app }) => {
    app.once('browser-window-created', (_event, { webContents }) => {
      webContents.printToPDF = () => new Promise(() => {});
    });
    void (globalThis as any).__thTest.printSample();
  });
  // With the hidden one of quick capture.
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(3);
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  const ended = new Promise((done) => app.process().once('exit', (code) => done(code)));
  await app.evaluate(({ app }) => app.quit());
  expect(await ended).toBe(0);
});
