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
  await completeFirstRun(ctx, PASSCODE, { practice: true });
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
  await completeFirstRun(ctx, PASSCODE, { practice: true });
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
