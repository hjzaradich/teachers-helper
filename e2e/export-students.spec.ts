// Students, rubrics and work samples in the export, with the practice class.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { completeFirstRun, expect, goTo, test, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const PRACTICE = 'Practice class: these students are made up.';

const exportsIn = (dir: string) => readdirSync(dir).filter((name) => name.startsWith("Teacher's Helper export"));
const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(path.join(dir, name)).isFile());

/** First run does not wait for the practice class, and an export before it is there has no students. */
async function startWithPractice(ctx: { app: ElectronApplication; page: Page }) {
  await completeFirstRun(ctx, PASSCODE, { practice: true });
  await expect.poll(() => ctx.page.evaluate(async () => (await (window as any).th.invoke('practice:status')).loaded)).toBe(true);
}

async function startExport(app: ElectronApplication, page: Page, dir: string) {
  await app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d; }, dir);
  await goTo(page, 'Settings');
  await page.getByLabel('Passcode', { exact: true }).fill(PASSCODE);
  await page.getByRole('button', { name: 'Choose folder and export' }).click();
}

test('the export has a page for each student, the rubrics, and the work samples as ordinary files', async ({
  launchApp, documentsDir,
}) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await startWithPractice(ctx);
  await goTo(page, 'Settings');
  await expect(page.getByText('It holds your student records: names, notes, scores, family contacts and work samples.')).toBeVisible();
  await startExport(app, page, documentsDir);
  await expect(page.getByRole('button', { name: 'Show in Finder' })).toBeVisible();

  const folder = path.join(documentsDir, exportsIn(documentsDir)[0]!);
  const files = filesIn(folder);
  const read = (name: string) => readFileSync(path.join(folder, name), 'utf8');
  const classes: { id: string; students: number }[] = await page.evaluate(() => (window as any).th.invoke('classes:list'));
  const pages = files.filter((name) => name.startsWith('students'));
  expect(pages).toHaveLength(classes.reduce((sum, { students }) => sum + students, 0));
  for (const each of pages) expect(read(each)).toContain(PRACTICE);
  const samples = files.filter((name) => name.startsWith('work samples'));
  expect(samples.length).toBeGreaterThan(0);
  for (const each of samples) expect([...readFileSync(path.join(folder, each)).subarray(0, 2)]).toEqual([0xff, 0xd8]);
  expect(files.filter((name) => name.startsWith('rubrics')).length).toBeGreaterThan(0);
  const readme = read('README.txt');
  for (const part of ['students/', 'rubrics/', 'work samples/']) expect(readme).toContain(`\n${part}  -  `);
  expect(readme).not.toContain('could not be read');
});

test('a lock in the middle ends the export, leaves nothing, and says so after the unlock', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await startWithPractice(ctx);
  // Each work sample waits until the test lets it be read.
  await app.evaluate(() => {
    const g = globalThis as any;
    const fs = process.getBuiltinModule('node:fs/promises') as any;
    const real = fs.readFile;
    g.held = [];
    fs.readFile = async (file: unknown, ...rest: unknown[]) => {
      if (/attachments.*\.tha$/.test(String(file)) && !String(file).includes('.thumb.')) {
        await new Promise<void>((go) => g.held.push(go));
      }
      return real(file, ...rest);
    };
    g.letGo = () => {
      fs.readFile = real;
      for (const go of g.held) go();
    };
  });
  await startExport(app, page, documentsDir);
  await expect.poll(() => app.evaluate(() => (globalThis as any).held.length)).toBeGreaterThan(0);
  expect(exportsIn(documentsDir)).toHaveLength(1);
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  // The lock does not wait for the export.
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  await app.evaluate(() => (globalThis as any).letGo());
  await expect.poll(() => exportsIn(documentsDir)).toEqual([]);
  await unlock(page, PASSCODE);
  await expect(
    page.getByText('The app locked before the export was finished. The export was ended, and nothing of it was left in the folder.'),
  ).toBeVisible();
});

test('what became of an export is said on another screen too, for as long as it matters', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp();
  const { app, page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  // An export that ends when the test says so.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('export:all');
    ipcMain.handle('export:all', () => new Promise((answer) => ((globalThis as any).answerExport = answer)));
  });
  const endsWith = async (value: object) => {
    await startExport(app, page, documentsDir);
    await expect.poll(() => app.evaluate(() => typeof (globalThis as any).answerExport)).toBe('function');
    await goTo(page, 'Today');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await app.evaluate((_, answer) => {
      (globalThis as any).answerExport({ ok: true, value: answer });
      delete (globalThis as any).answerExport;
    }, value);
  };
  const finished = page.getByText('The export is finished. It is in the folder you chose, and it is not encrypted.');
  const failed = page.getByText('The export could not be written.');
  const locked = page.getByText('The app locked before the export was finished.');
  const leftBehind = page.getByText('The export was not finished, and what was written could not be removed.');

  await endsWith({ ok: false, reason: 'left-behind' });
  await expect(leftBehind).toBeVisible();
  await goTo(page, 'Settings');
  await expect(page.getByRole('button', { name: 'Choose folder and export' })).toBeVisible();
  await expect(leftBehind).toBeVisible();
  for (const [value, text] of [
    [{ ok: false, reason: 'write-failed' }, failed],
    [{ ok: false, reason: 'locked' }, locked],
    [{ ok: true, path: documentsDir, fileCount: 1 }, finished],
  ] as const) {
    await endsWith(value);
    await expect(text).toBeVisible();
    await expect(leftBehind).toHaveCount(0);
    await goTo(page, 'Settings');
    await expect(text).toHaveCount(0);
  }
});
